import { hasPermission, type PermissionKey } from "../../shared/permissions.js";
import type { AuthUser } from "../auth/authService.js";
import { createOidcTokenProviderForSub } from "../auth/oidcService.js";
import { recordActivityLog } from "../db/auditRepository.js";
import {
  getCrDetailForSystem,
  getDashboard,
  getDashboardStatusTrend,
  listCrOwners,
  listCrRequests
} from "../db/crRepository.js";
import { getGlpiTicketDetailFromMaria, searchGlpiTicketsFromMaria } from "../db/glpiMariaRepository.js";
import {
  cancelIssue,
  deleteIssue,
  getIssueDashboardInsights,
  getIssueDetail,
  getIssueStatusOptions,
  getLeaderDashboardInsights,
  getNextIssueNumber,
  getNextSubIssueNumber,
  listIssues,
  saveIssue,
  searchIssueCrHelpdesk,
  searchIssueCrLinks,
  searchIssuePeople,
  validateIssuePeople,
  type IssueSavePayload
} from "../db/issueRepository.js";
import type { McpPermissionMode } from "../db/mcpRepository.js";
import { listModules } from "../db/moduleRepository.js";
import { pool } from "../db/pool.js";
import {
  cancelProject,
  deleteProject,
  getProjectDetail,
  listProjects,
  saveProject,
  searchProjectIssueOptions,
  searchProjectOwners
} from "../db/projectRepository.js";
import { getSapCrSystem, listSapCrSystems } from "../config.js";
import { executeRelease, testRunRelease } from "../sap/transportReleaseService.js";
import {
  createTransportRequest,
  normalizeTargetSystem,
  preflightTransportRequest,
  resolveTransportObject
} from "../sap/transportRequestService.js";
import { loadReleaseCandidateSnapshot } from "../routes/transportReleaseRoutes.js";
import {
  normalizeLookbackDays,
  normalizeSyncMode,
  normalizeSystemCodes,
  runCrSync,
  syncCreatedTransportRequest
} from "../sync/crSyncRunner.js";
import { createdTransportSyncPlan, shouldQueueTransportCreateSync, transportCreateSyncOptions } from "../sync/transportRequestSync.js";
import { getProjectCrTransportReadiness } from "../templates/projectCrTransportService.js";
import { buildIssueTemplatePreview, type IssueTemplateKind } from "../templates/issueTemplateService.js";
import { generateAnalysisFromEmail } from "./aiService.js";
import { resolveGlpiPrefillActors } from "./glpiPrefillActorService.js";
import { draftIssueReminderWithAi, previewIssueReminder, sendIssueReminder } from "./issueReminderService.js";
import { searchConfiguredMcpEmails } from "./outlookService.js";

export class McpPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpPermissionError";
  }
}

export type McpToolContext = {
  user: AuthUser;
  tokenMode: McpPermissionMode;
  clientIp?: string | null;
};

export type McpToolDefinition = {
  name: string;
  description: string;
  mode: "read" | "write";
  requiredPermissions: PermissionKey[];
  anyOfPermissions?: PermissionKey[];
  inputSchema: Record<string, unknown>;
  handler: (ctx: McpToolContext, args: Record<string, any>) => Promise<unknown>;
};

const WRITE_CAPABLE_PERMISSIONS: PermissionKey[] = [
  "issue.create",
  "issue.edit",
  "issue.cancel_delete",
  "issue.reminder",
  "project.create",
  "project.edit",
  "project.cancel_delete",
  "transport.sync",
  "transport.create",
  "transport.release"
];

/** Return true if the user holds at least one write-capable permission. */
export function canUserWriteMcp(user: AuthUser): boolean {
  return WRITE_CAPABLE_PERMISSIONS.some((perm) => hasPermission(user.permissions, perm));
}

/** Resolve module scope for non-ADMIN CR transport queries. */
export function resolveUserCrModuleScope(user: AuthUser): string[] | undefined {
  if (user.role === "ADMIN") return undefined;
  const modules = (user.oidcModules || []).map((m) => String(m).trim().toUpperCase()).filter(Boolean);
  return modules.length ? modules : undefined;
}

function isToolAuthorized(user: AuthUser, tokenMode: McpPermissionMode, tool: McpToolDefinition): boolean {
  if (!hasPermission(user.permissions, "mcp.access")) return false;
  if (tool.mode === "write" && tokenMode !== "write") return false;
  if (!tool.requiredPermissions.every((perm) => hasPermission(user.permissions, perm))) return false;
  if (tool.anyOfPermissions?.length) {
    return tool.anyOfPermissions.some((perm) => hasPermission(user.permissions, perm));
  }
  return true;
}

function textOrUndef(val: unknown): string | undefined {
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

function numberOrUndef(val: unknown): number | undefined {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function buildIssueSavePayloadFromDetail(detail: any): IssueSavePayload {
  const issue = detail.issue;
  const participants: Record<string, string | undefined> = {};
  const bySource = new Map<string, string[]>();
  for (const p of detail.participants || []) {
    const key = String(p.source_field || "").trim();
    const name = String(p.full_name || p.person_name_snapshot || "").trim();
    if (!key || !name) continue;
    const list = bySource.get(key) || [];
    if (!list.includes(name)) list.push(name);
    bySource.set(key, list);
  }
  for (const [k, v] of bySource.entries()) {
    participants[k] = v.join(", ");
  }

  const dev = detail.devTimeline || {};
  const qa = detail.qaTimeline || {};
  const prd = detail.prdTimeline || {};
  const timeline: Record<string, string | undefined> = {
    dev_tested_date: dev.dev_tested_date || undefined,
    dev_evaluated_date: dev.dev_evaluated_date || undefined,
    qa_tested_date: qa.qa_tested_date || undefined,
    qa_evaluated_date: qa.qa_evaluated_date || undefined,
    prd_requested_date: prd.prd_requested_date || undefined,
    prd_evaluated_date: prd.prd_evaluated_date || undefined,
    approval_date: prd.approval_date || undefined
  };

  const moduleIds = Array.isArray(issue.modules)
    ? issue.modules.map((m: any) => Number(m.id ?? m.module_id)).filter((id: number) => Number.isInteger(id) && id > 0)
    : undefined;

  return {
    id: Number(issue.id),
    moduleIds,
    counterModuleCode: issue.counter_module_code || undefined,
    issueNo: issue.issue_no,
    subIssueNo: issue.sub_issue_no,
    issueName: issue.issue_name,
    requesterNames: issue.requester_name_snapshot || undefined,
    abaperNames: issue.abaper_name_snapshot || undefined,
    problemAnalysis: issue.problem_analysis || undefined,
    impactAnalysis: issue.impact_analysis || undefined,
    emailSubject: issue.email_subject || undefined,
    createIssueDate: issue.create_issue_date || undefined,
    sourceIssueStatus: issue.source_issue_status || issue.issue_status || "open",
    cancelledDate: issue.cancelled_date || undefined,
    cancelledReason: issue.cancelled_reason || undefined,
    crHelpdeskNumbers: (detail.crHelpdeskNumbers || []).map((r: any) => r.cr_helpdesk_no).filter(Boolean).join(", ") || undefined,
    glpiTickets: (detail.glpi || []).map((r: any) => r.ticket_number).filter(Boolean).join(", ") || undefined,
    crLinks: (detail.crLinks || []).map((r: any) => r.trkorr).filter(Boolean).join(", ") || undefined,
    participants,
    timeline
  };
}

const TIMELINE_ALIASES: Record<string, string> = {
  devTestedDate: "dev_tested_date",
  devEvaluatedDate: "dev_evaluated_date",
  qaTestedDate: "qa_tested_date",
  qaEvaluatedDate: "qa_evaluated_date",
  prdRequestedDate: "prd_requested_date",
  prdEvaluatedDate: "prd_evaluated_date",
  approvalDate: "approval_date"
};

function normalizeTimelineInput(raw: Record<string, any> | undefined): Record<string, string | undefined> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = TIMELINE_ALIASES[k] || k;
    out[key] = v === undefined || v === null ? undefined : String(v);
  }
  return out;
}

const PARTICIPANTS_SCHEMA = {
  type: "object",
  description: "Participant nicknames/names in Master People (issue_people).",
  properties: {
    dev_tester: { type: "string" },
    dev_evaluator: { type: "string" },
    qa_transporter: { type: "string" },
    qa_tester: { type: "string" },
    qa_evaluator: { type: "string" },
    prd_requester: { type: "string" },
    prd_evaluator: { type: "string" },
    approval: { type: "string", description: "PRD Approver" },
    executor: { type: "string", description: "PRD Transporter" }
  }
};

const TIMELINE_SCHEMA = {
  type: "object",
  description: "Timeline dates in YYYY-MM-DD or YYYY-MM-DD HH:MM:SS format.",
  properties: {
    dev_tested_date: { type: "string" },
    dev_evaluated_date: { type: "string" },
    qa_tested_date: { type: "string" },
    qa_evaluated_date: { type: "string" },
    prd_requested_date: { type: "string" },
    prd_evaluated_date: { type: "string" },
    approval_date: { type: "string" }
  }
};

async function resolveActorInfo(user: AuthUser) {
  let actorName = user.displayName || user.username || "User";
  let actorNickname = user.username || "User";
  let actorDept = user.department || "IT";
  try {
    const personRes = await pool.query(
      `SELECT p.full_name, p.nickname, p.department
       FROM app_users u
       JOIN issue_people p ON p.id = u.person_id
       WHERE u.id = $1
       UNION ALL
       SELECT full_name, nickname, department
       FROM issue_people
       WHERE lower(email) = lower($2) OR lower(nickname) = lower($2)
       LIMIT 1`,
      [user.id, user.username]
    );
    if (personRes.rows.length > 0) {
      actorName = personRes.rows[0].full_name || personRes.rows[0].nickname || actorName;
      actorNickname = personRes.rows[0].nickname || personRes.rows[0].full_name || actorNickname;
      actorDept = personRes.rows[0].department || actorDept;
    }
  } catch {
    // fallback to authUser attributes
  }
  return { name: actorName, nickname: actorNickname, department: actorDept, username: user.username };
}

async function resolveAiContextInput(ctx: McpToolContext, args: Record<string, any>) {
  let emailContext = textOrUndef(args.emailContext) || "";
  let emailSubject = textOrUndef(args.emailSubject) || "";
  let issueName = textOrUndef(args.issueName) || "";
  const fetchedSources: Record<string, unknown> = {};

  const emailQuery = textOrUndef(args.emailQuery);
  if (!emailContext && emailQuery) {
    const mailbox = args.mailbox === "personal" || args.mailbox === "corporate" ? args.mailbox : undefined;
    const oidcTokenProvider = createOidcTokenProviderForSub(ctx.user.oidcSub);
    const matches = await searchConfiguredMcpEmails(emailQuery, 3, 15000, mailbox, { oidcTokenProvider });
    fetchedSources.emailMatches = matches.map((m) => ({
      subject: m.subject,
      senderName: m.senderName,
      senderEmail: m.senderEmail,
      receivedAt: m.receivedAt
    }));
    if (matches.length === 0) {
      throw new Error(`No emails found matching query "${emailQuery}".`);
    }
    const primary = matches[0];
    if (!emailSubject) emailSubject = primary.subject || "";
    emailContext = matches
      .map((m) => `Subject: ${m.subject}\nFrom: ${m.senderName} <${m.senderEmail}>\nDate: ${m.receivedAt || "-"}\n\n${m.body || ""}`)
      .join("\n\n---\n\n");
  }

  const glpiTicketId = numberOrUndef(args.glpiTicketId);
  if (glpiTicketId) {
    const ticket = await getGlpiTicketDetailFromMaria(glpiTicketId);
    if (!ticket) {
      throw new Error(`GLPI Ticket #${glpiTicketId} not found.`);
    }
    fetchedSources.glpiTicket = { ticketNumber: ticket.ticketNumber, title: ticket.title, status: ticket.status };
    if (!issueName && ticket.title) issueName = ticket.title;
    if (!emailSubject && ticket.title) emailSubject = ticket.title;
    const reqNames = (ticket.requesters || []).map((r) => r.fullName || r.username).filter(Boolean).join(", ") || "-";
    const techNames = (ticket.technicians || []).map((t) => t.fullName || t.username).filter(Boolean).join(", ") || "-";
    const observerNames = (ticket.observers || []).map((o) => o.fullName || o.username).filter(Boolean).join(", ") || "-";
    const followupsText = (ticket.followups || [])
      .map((f) => `[${f.date || "-"}] ${f.author || "User"}: ${f.content || ""}`)
      .join("\n");
    const solutionsText = (ticket.solutions || [])
      .map((s) => `[${s.date || "-"}] ${s.solver || "User"}: ${s.content || ""}`)
      .join("\n");
    const glpiBlock = [
      `GLPI Ticket #${ticket.ticketNumber}: ${ticket.title || ""}`,
      `Status: ${ticket.status ?? "-"} | Created: ${ticket.date || "-"} | Solved: ${ticket.solvedate || "-"} | Closed: ${ticket.closedate || "-"}`,
      `Requester: ${reqNames}`,
      `Assigned Technician: ${techNames}`,
      `Observers: ${observerNames}`,
      `Description:\n${ticket.content || ""}`,
      followupsText ? `Followups:\n${followupsText}` : "",
      solutionsText ? `Solutions:\n${solutionsText}` : ""
    ]
      .filter(Boolean)
      .join("\n");
    emailContext = emailContext ? `${emailContext}\n\n=== GLPI TICKET ===\n${glpiBlock}` : glpiBlock;
  }

  if (!emailContext.trim()) {
    throw new Error("Provide at least one of emailContext, emailQuery, or glpiTicketId.");
  }

  return { emailContext, emailSubject, issueName, fetchedSources };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  // --- ISSUE READ ---
  {
    name: "issue_list",
    description: "Search and list Issues with filters (q, status, lifecycleStatus, completionStatus, requester, abaper, cr, glpi, crHelpdesk, fromDate, toDate, page, pageSize).",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Search keyword across issue key, name, requester, ABAPer, CR, or GLPI" },
        status: { type: "string" },
        lifecycleStatus: { type: "string" },
        completionStatus: { type: "string" },
        requester: { type: "string" },
        abaper: { type: "string" },
        cr: { type: "string" },
        glpi: { type: "string" },
        crHelpdesk: { type: "string" },
        fromDate: { type: "string", description: "YYYY-MM-DD" },
        toDate: { type: "string", description: "YYYY-MM-DD" },
        page: { type: "integer" },
        pageSize: { type: "integer" }
      }
    },
    handler: async (_ctx, args) => listIssues({
      q: textOrUndef(args.q),
      status: textOrUndef(args.status),
      lifecycleStatus: textOrUndef(args.lifecycleStatus),
      completionStatus: textOrUndef(args.completionStatus),
      requester: textOrUndef(args.requester),
      abaper: textOrUndef(args.abaper),
      cr: textOrUndef(args.cr),
      glpi: textOrUndef(args.glpi),
      crHelpdesk: textOrUndef(args.crHelpdesk),
      fromDate: textOrUndef(args.fromDate),
      toDate: textOrUndef(args.toDate),
      page: numberOrUndef(args.page) || 1,
      pageSize: Math.min(numberOrUndef(args.pageSize) || 25, 100)
    })
  },
  {
    name: "issue_get",
    description: "Get full detail of a single Issue by ID, including linked CR transports, GLPI tickets, timelines, and participants.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: { issueId: { type: "integer", description: "Issue ID" } },
      required: ["issueId"]
    },
    handler: async (_ctx, args) => {
      const detail = await getIssueDetail(Number(args.issueId));
      if (!detail?.issue) throw new Error(`Issue ${args.issueId} not found.`);
      return detail;
    }
  },
  {
    name: "issue_next_number",
    description: "Get the next available Issue number for a module (auto-detects user's OIDC module if single module).",
    mode: "read",
    requiredPermissions: ["issue.create"],
    inputSchema: {
      type: "object",
      properties: { moduleCode: { type: "string", description: "Optional module code (e.g. ABAP, SD, MM)" } }
    },
    handler: async (ctx, args) => {
      const requested = textOrUndef(args.moduleCode);
      const userModules = ctx.user.oidcModules || [];
      const effective = requested || (userModules.length === 1 ? userModules[0] : "ABAP");
      return getNextIssueNumber(effective);
    }
  },
  {
    name: "issue_next_sub_number",
    description: "Get the next sub-issue number for an existing issueNo.",
    mode: "read",
    requiredPermissions: ["issue.create"],
    inputSchema: {
      type: "object",
      properties: {
        issueNo: { type: "integer" },
        moduleCode: { type: "string" }
      },
      required: ["issueNo"]
    },
    handler: async (_ctx, args) => getNextSubIssueNumber(Number(args.issueNo), textOrUndef(args.moduleCode))
  },
  {
    name: "issue_status_options",
    description: "List available Issue status options.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: { type: "object", properties: {} },
    handler: async () => ({ rows: await getIssueStatusOptions() })
  },
  {
    name: "issue_validate_people",
    description: "Validate whether requester/ABAPer/tester/evaluator names exist in Master Data issue_people.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: {
        people: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              mode: { type: "string", enum: ["full_name", "nickname"] }
            },
            required: ["name"]
          }
        }
      },
      required: ["people"]
    },
    handler: async (_ctx, args) => validateIssuePeople(Array.isArray(args.people) ? args.people : [])
  },

  // --- ISSUE WRITE ---
  {
    name: "issue_create",
    description: "Create a new Issue (or sub-issue). Auto-detects counterModuleCode if user has 1 OIDC module; if user has multiple modules, pass counterModuleCode.",
    mode: "write",
    requiredPermissions: ["issue.create"],
    inputSchema: {
      type: "object",
      properties: {
        issueName: { type: "string", description: "Required Issue title" },
        counterModuleCode: { type: "string", description: "Module counter code (required if user belongs to multiple modules)" },
        moduleIds: { type: "array", items: { type: "integer" } },
        createMode: { type: "string", enum: ["new", "sub"] },
        issueNo: { type: "integer", description: "Required only when createMode is 'sub'" },
        requesterNames: { type: "string" },
        abaperNames: { type: "string" },
        problemAnalysis: { type: "string" },
        impactAnalysis: { type: "string" },
        emailSubject: { type: "string" },
        createIssueDate: { type: "string", description: "YYYY-MM-DD" },
        crHelpdeskNumbers: { type: "string" },
        glpiTickets: { type: "string" },
        crLinks: { type: "string" },
        participants: PARTICIPANTS_SCHEMA,
        timeline: TIMELINE_SCHEMA
      },
      required: ["issueName"]
    },
    handler: async (ctx, args) => {
      const userModules = ctx.user.oidcModules || [];
      let counterModuleCode = textOrUndef(args.counterModuleCode);
      if (!counterModuleCode && args.createMode !== "sub") {
        if (userModules.length === 1) {
          counterModuleCode = userModules[0];
        } else if (userModules.length > 1) {
          throw new Error(
            `Multiple modules assigned to your account (${userModules.join(", ")}). Please specify counterModuleCode.`
          );
        }
      }
      const result = await saveIssue(
        {
          issueName: String(args.issueName),
          counterModuleCode,
          moduleIds: Array.isArray(args.moduleIds) ? args.moduleIds.map(Number) : undefined,
          createMode: args.createMode === "sub" ? "sub" : "new",
          issueNo: args.issueNo,
          requesterNames: textOrUndef(args.requesterNames),
          abaperNames: textOrUndef(args.abaperNames),
          problemAnalysis: textOrUndef(args.problemAnalysis),
          impactAnalysis: textOrUndef(args.impactAnalysis),
          emailSubject: textOrUndef(args.emailSubject),
          createIssueDate: textOrUndef(args.createIssueDate),
          crHelpdeskNumbers: textOrUndef(args.crHelpdeskNumbers),
          glpiTickets: textOrUndef(args.glpiTickets),
          crLinks: textOrUndef(args.crLinks),
          participants: args.participants,
          timeline: normalizeTimelineInput(args.timeline)
        },
        ctx.user
      );
      const issueKey = result.issue?.issue_key || `${result.issue?.issue_no}-${result.issue?.sub_issue_no}`;
      await recordActivityLog({
        activityType: "issue",
        action: "create_issue",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Created issue ${issueKey} ("${args.issueName}") via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },
  {
    name: "issue_update",
    description: "Safely update an existing Issue (partial update: unspecified fields, CR links, GLPI, and participants are preserved).",
    mode: "write",
    requiredPermissions: ["issue.edit"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer" },
        issueName: { type: "string" },
        moduleIds: { type: "array", items: { type: "integer" } },
        requesterNames: { type: "string" },
        abaperNames: { type: "string" },
        problemAnalysis: { type: "string" },
        impactAnalysis: { type: "string" },
        emailSubject: { type: "string" },
        createIssueDate: { type: "string" },
        sourceIssueStatus: { type: "string" },
        crHelpdeskNumbers: { type: "string" },
        glpiTickets: { type: "string" },
        crLinks: { type: "string" },
        participants: PARTICIPANTS_SCHEMA,
        timeline: TIMELINE_SCHEMA
      },
      required: ["issueId"]
    },
    handler: async (ctx, args) => {
      const id = Number(args.issueId);
      const detail = await getIssueDetail(id);
      if (!detail?.issue) throw new Error(`Issue ${id} not found.`);
      const base = buildIssueSavePayloadFromDetail(detail);
      const normalizedTimeline = normalizeTimelineInput(args.timeline);
      const merged: IssueSavePayload = {
        ...base,
        id,
        issueName: args.issueName !== undefined ? String(args.issueName) : base.issueName,
        moduleIds: args.moduleIds !== undefined ? (Array.isArray(args.moduleIds) ? args.moduleIds.map(Number) : []) : base.moduleIds,
        requesterNames: args.requesterNames !== undefined ? textOrUndef(args.requesterNames) : base.requesterNames,
        abaperNames: args.abaperNames !== undefined ? textOrUndef(args.abaperNames) : base.abaperNames,
        problemAnalysis: args.problemAnalysis !== undefined ? String(args.problemAnalysis || "") : base.problemAnalysis,
        impactAnalysis: args.impactAnalysis !== undefined ? String(args.impactAnalysis || "") : base.impactAnalysis,
        emailSubject: args.emailSubject !== undefined ? String(args.emailSubject || "") : base.emailSubject,
        createIssueDate: args.createIssueDate !== undefined ? textOrUndef(args.createIssueDate) : base.createIssueDate,
        sourceIssueStatus: args.sourceIssueStatus !== undefined ? textOrUndef(args.sourceIssueStatus) : base.sourceIssueStatus,
        crHelpdeskNumbers: args.crHelpdeskNumbers !== undefined ? textOrUndef(args.crHelpdeskNumbers) : base.crHelpdeskNumbers,
        glpiTickets: args.glpiTickets !== undefined ? textOrUndef(args.glpiTickets) : base.glpiTickets,
        crLinks: args.crLinks !== undefined ? textOrUndef(args.crLinks) : base.crLinks,
        participants: args.participants ? { ...(base.participants || {}), ...args.participants } : base.participants,
        timeline: normalizedTimeline ? { ...(base.timeline || {}), ...normalizedTimeline } : base.timeline
      };
      const result = await saveIssue(merged, ctx.user);
      const issueKey = result.issue?.issue_key || `ID ${id}`;
      await recordActivityLog({
        activityType: "issue",
        action: "update_issue",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Updated issue ${issueKey} via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },
  {
    name: "issue_cancel",
    description: "Cancel an Issue with a reason.",
    mode: "write",
    requiredPermissions: ["issue.cancel_delete"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer" },
        reason: { type: "string" }
      },
      required: ["issueId"]
    },
    handler: async (ctx, args) => {
      const id = Number(args.issueId);
      const reason = String(args.reason || "");
      const result = await cancelIssue(id, reason);
      await recordActivityLog({
        activityType: "issue",
        action: "cancel_issue",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Cancelled issue ID ${id}${reason ? ` (Reason: ${reason})` : ""} via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },
  {
    name: "issue_delete",
    description: "Permanently delete an Issue. Requires confirm_delete: true.",
    mode: "write",
    requiredPermissions: ["issue.cancel_delete"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer" },
        confirm_delete: { type: "boolean", description: "Must be true to confirm permanent deletion" }
      },
      required: ["issueId", "confirm_delete"]
    },
    handler: async (ctx, args) => {
      if (args.confirm_delete !== true) {
        throw new Error("Deletion aborted: confirm_delete must be true.");
      }
      const id = Number(args.issueId);
      const result = await deleteIssue(id);
      await recordActivityLog({
        activityType: "issue",
        action: "delete_issue",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Deleted issue ID ${id} via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },

  // --- EMAIL & GLPI ---
  {
    name: "email_search",
    description: "Search emails from the user's connected OIDC MCP Email (personal or corporate mailbox) to gather Issue context.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Search subject or keyword" },
        mailbox: { type: "string", enum: ["personal", "corporate"] },
        limit: { type: "integer" },
        maxChars: { type: "integer" }
      },
      required: ["q"]
    },
    handler: async (ctx, args) => {
      const mailbox = args.mailbox === "personal" || args.mailbox === "corporate" ? args.mailbox : undefined;
      const oidcTokenProvider = createOidcTokenProviderForSub(ctx.user.oidcSub);
      const rows = await searchConfiguredMcpEmails(
        String(args.q || ""),
        numberOrUndef(args.limit),
        numberOrUndef(args.maxChars),
        mailbox,
        { oidcTokenProvider }
      );
      return { rows };
    }
  },
  {
    name: "glpi_search",
    description: "Search GLPI tickets from MariaDB by ticket ID or title keyword.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: { q: { type: "string" } }
    },
    handler: async (_ctx, args) => ({ rows: await searchGlpiTicketsFromMaria(String(args.q || "")) })
  },
  {
    name: "glpi_get_ticket",
    description: "Fetch full GLPI ticket detail (title, requester, assignedTo, contentText, status) by ticket ID.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: { ticketId: { type: "integer" } },
      required: ["ticketId"]
    },
    handler: async (_ctx, args) => {
      const detail = await getGlpiTicketDetailFromMaria(Number(args.ticketId));
      if (!detail) throw new Error(`GLPI Ticket #${args.ticketId} not found.`);
      return { ok: true, ticket: detail };
    }
  },
  {
    name: "glpi_prefill_actors",
    description: "Resolve GLPI prefill requester/technician actors for a given Issue ID.",
    mode: "read",
    requiredPermissions: ["issue.create_glpi_ticket"],
    inputSchema: {
      type: "object",
      properties: { issueId: { type: "integer" } },
      required: ["issueId"]
    },
    handler: async (_ctx, args) => resolveGlpiPrefillActors(Number(args.issueId))
  },

  // --- AI GENERATE & AUTO-FILL ---
  {
    name: "ai_get_instructions",
    description: "Read the configured AI prompt instructions from Settings (Email/General, GLPI, Issue Name/CR Description, Problem Analysis, Impact Analysis) so you follow organization formatting rules.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: { type: "object", properties: {} },
    handler: async () => {
      const { rows } = await pool.query<{ setting_key: string; setting_value: string }>(
        `SELECT setting_key, setting_value
         FROM app_settings
         WHERE setting_key IN (
           'ai_instruction_email',
           'ai_instruction_glpi',
           'ai_instruction_issue_name',
           'ai_instruction_problem',
           'ai_instruction_impact'
         )`
      );
      const map = rows.reduce((acc, r) => {
        acc[r.setting_key] = r.setting_value || "";
        return acc;
      }, {} as Record<string, string>);
      return {
        generalEmailInstruction: map.ai_instruction_email || "",
        glpiInstruction: map.ai_instruction_glpi || "",
        issueNameInstruction: map.ai_instruction_issue_name || "",
        problemAnalysisInstruction: map.ai_instruction_problem || "",
        impactAnalysisInstruction: map.ai_instruction_impact || ""
      };
    }
  },
  {
    name: "issue_ai_generate",
    description: "Generate structured Issue analysis (issueName, requestDescription, problemAnalysis, impactAnalysis, participants, timeline) from emailContext, emailQuery, or glpiTicketId without saving.",
    mode: "read",
    requiredPermissions: ["issue.edit"],
    inputSchema: {
      type: "object",
      properties: {
        emailContext: { type: "string", description: "Raw email or ticket text" },
        emailQuery: { type: "string", description: "Auto-fetch emails matching this query via user's OIDC MCP Email" },
        mailbox: { type: "string", enum: ["personal", "corporate"] },
        glpiTicketId: { type: "integer", description: "Auto-fetch GLPI ticket content and include it" },
        emailSubject: { type: "string" },
        issueName: { type: "string" }
      }
    },
    handler: async (ctx, args) => {
      const resolved = await resolveAiContextInput(ctx, args);
      const analysis = await generateAnalysisFromEmail(resolved.emailContext, resolved.emailSubject, resolved.issueName);
      return { ...analysis, sources: resolved.fetchedSources };
    }
  },
  {
    name: "issue_ai_fill",
    description: "Run AI analysis from emailContext/emailQuery/glpiTicketId and automatically fill fields on an existing Issue (safe merge; preserves non-empty fields unless overwriteExisting: true).",
    mode: "write",
    requiredPermissions: ["issue.edit"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer", description: "Target existing Issue ID" },
        emailContext: { type: "string" },
        emailQuery: { type: "string" },
        mailbox: { type: "string", enum: ["personal", "corporate"] },
        glpiTicketId: { type: "integer" },
        emailSubject: { type: "string" },
        overwriteExisting: { type: "boolean", description: "Default false: only fills empty fields" }
      },
      required: ["issueId"]
    },
    handler: async (ctx, args) => {
      const id = Number(args.issueId);
      const detail = await getIssueDetail(id);
      if (!detail?.issue) throw new Error(`Issue ${id} not found.`);
      const base = buildIssueSavePayloadFromDetail(detail);
      const resolved = await resolveAiContextInput(ctx, {
        ...args,
        emailSubject: textOrUndef(args.emailSubject) || base.emailSubject,
        issueName: base.issueName
      });
      const ai = await generateAnalysisFromEmail(resolved.emailContext, resolved.emailSubject, base.issueName);
      const overwrite = args.overwriteExisting === true;
      const pick = (nextVal: string | undefined, prevVal: string | undefined) =>
        overwrite ? (nextVal || prevVal) : (prevVal || nextVal);

      const mergedParticipants = { ...(base.participants || {}) };
      if (ai.participants) {
        for (const [k, v] of Object.entries(ai.participants)) {
          if (!v) continue;
          if (overwrite || !mergedParticipants[k]) mergedParticipants[k] = v;
        }
      }
      const mergedTimeline = { ...(base.timeline || {}) };
      if (ai.timeline) {
        for (const [k, v] of Object.entries(ai.timeline)) {
          if (!v) continue;
          if (overwrite || !mergedTimeline[k]) mergedTimeline[k] = v;
        }
      }

      const saved = await saveIssue(
        {
          ...base,
          id,
          issueName: pick(ai.issueName, base.issueName) || base.issueName,
          problemAnalysis: pick(ai.problemAnalysis, base.problemAnalysis),
          impactAnalysis: pick(ai.impactAnalysis, base.impactAnalysis),
          emailSubject: pick(resolved.emailSubject, base.emailSubject),
          participants: mergedParticipants,
          timeline: mergedTimeline
        },
        ctx.user
      );
      await recordActivityLog({
        activityType: "issue",
        action: "ai_fill_issue",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Auto-filled Issue ${saved.issue?.issue_key || id} using AI (${ai.providerUsed || "AI"}) via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return { saved, generated: ai, sources: resolved.fetchedSources };
    }
  },
  {
    name: "issue_reminder_ai_draft",
    description: "Draft concise Bahasa Indonesia reminder notes for an Issue using AI (read-only, does not send email).",
    mode: "read",
    requiredPermissions: ["issue.reminder"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer" },
        notes: { type: "string" },
        actions: { type: "array", items: { type: "string" } },
        otherAction: { type: "string" }
      },
      required: ["issueId"]
    },
    handler: async (ctx, args) => draftIssueReminderWithAi(Number(args.issueId), {
      notes: textOrUndef(args.notes),
      actions: Array.isArray(args.actions) ? args.actions : undefined,
      otherAction: textOrUndef(args.otherAction)
    }, ctx.user)
  },

  // --- TEMPLATES & REMINDER ---
  {
    name: "issue_preview_template",
    description: "Preview formatted template for an Issue (kind: 'email', 'ticket', or 'reminder').",
    mode: "read",
    requiredPermissions: ["issue.view"],
    anyOfPermissions: ["issue.generate_email", "issue.generate_glpi_template", "issue.reminder"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer" },
        kind: { type: "string", enum: ["email", "ticket", "reminder"] }
      },
      required: ["issueId", "kind"]
    },
    handler: async (ctx, args) => {
      const kind = String(args.kind || "") as IssueTemplateKind;
      if (kind !== "email" && kind !== "ticket" && kind !== "reminder") {
        throw new Error("kind must be 'email', 'ticket', or 'reminder'.");
      }
      const requiredKey: PermissionKey =
        kind === "email"
          ? "issue.generate_email"
          : kind === "ticket"
            ? "issue.generate_glpi_template"
            : "issue.reminder";
      if (!hasPermission(ctx.user.permissions, requiredKey)) {
        throw new McpPermissionError(`Permission '${requiredKey}' required for template kind '${kind}'.`);
      }
      const actorInfo = await resolveActorInfo(ctx.user);
      return buildIssueTemplatePreview(Number(args.issueId), kind, actorInfo);
    }
  },
  {
    name: "issue_preview_reminder",
    description: "Preview reminder email recipients (to, cc, bcc), subject, and body without sending.",
    mode: "read",
    requiredPermissions: ["issue.reminder"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer" },
        to: { type: "string" },
        cc: { type: "string" },
        bcc: { type: "string" },
        notes: { type: "string" },
        actions: { type: "array", items: { type: "string" } },
        otherAction: { type: "string" }
      },
      required: ["issueId"]
    },
    handler: async (ctx, args) => previewIssueReminder(Number(args.issueId), ctx.user, {
      to: args.to !== undefined ? String(args.to) : undefined,
      cc: args.cc !== undefined ? String(args.cc) : undefined,
      bcc: args.bcc !== undefined ? String(args.bcc) : undefined,
      notes: textOrUndef(args.notes),
      actions: Array.isArray(args.actions) ? args.actions : undefined,
      otherAction: textOrUndef(args.otherAction)
    })
  },
  {
    name: "issue_send_reminder",
    description: "Send Issue reminder email via user's OIDC MCP Email. Always preview first and require confirm_send: true.",
    mode: "write",
    requiredPermissions: ["issue.reminder"],
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "integer" },
        to: { type: "string" },
        cc: { type: "string" },
        bcc: { type: "string" },
        notes: { type: "string" },
        actions: { type: "array", items: { type: "string" } },
        otherAction: { type: "string" },
        confirm_send: { type: "boolean", description: "Must be true to actually send email" }
      },
      required: ["issueId", "confirm_send"]
    },
    handler: async (ctx, args) => {
      if (args.confirm_send !== true) {
        throw new Error("Send aborted: confirm_send must be true.");
      }
      const oidcTokenProvider = createOidcTokenProviderForSub(ctx.user.oidcSub);
      return sendIssueReminder(
        Number(args.issueId),
        {
          to: args.to !== undefined ? String(args.to) : undefined,
          cc: args.cc !== undefined ? String(args.cc) : undefined,
          bcc: args.bcc !== undefined ? String(args.bcc) : undefined,
          notes: textOrUndef(args.notes),
          actions: Array.isArray(args.actions) ? args.actions : undefined,
          otherAction: textOrUndef(args.otherAction)
        },
        ctx.user,
        undefined,
        oidcTokenProvider
      );
    }
  },

  // --- CR TRANSPORT & SAP ---
  {
    name: "cr_list",
    description: "List SAP CR Transports (automatically scoped to user's OIDC modules for non-ADMIN users).",
    mode: "read",
    requiredPermissions: ["transport.view"],
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        status: { type: "string" },
        lifecycleStatus: { type: "string" },
        agingDays: { type: "integer" },
        sapSystemCode: { type: "string" },
        owner: { type: "string" },
        moduleCode: { type: "string" },
        fromDate: { type: "string" },
        toDate: { type: "string" },
        page: { type: "integer" },
        pageSize: { type: "integer" }
      }
    },
    handler: async (ctx, args) => listCrRequests({
      q: textOrUndef(args.q),
      status: textOrUndef(args.status),
      lifecycleStatus: textOrUndef(args.lifecycleStatus),
      agingDays: numberOrUndef(args.agingDays),
      sapSystemCode: textOrUndef(args.sapSystemCode),
      owner: textOrUndef(args.owner),
      moduleCode: textOrUndef(args.moduleCode),
      allowedModuleCodes: resolveUserCrModuleScope(ctx.user),
      fromDate: textOrUndef(args.fromDate),
      toDate: textOrUndef(args.toDate),
      page: numberOrUndef(args.page) || 1,
      pageSize: Math.min(numberOrUndef(args.pageSize) || 20, 100)
    })
  },
  {
    name: "cr_get_detail",
    description: "Get full detail of a CR Transport (objects, tasks, lifecycle) by trkorr.",
    mode: "read",
    requiredPermissions: ["transport.view"],
    inputSchema: {
      type: "object",
      properties: {
        trkorr: { type: "string" },
        sapSystemCode: { type: "string" }
      },
      required: ["trkorr"]
    },
    handler: async (_ctx, args) => {
      const system = getSapCrSystem(textOrUndef(args.sapSystemCode));
      const trkorr = String(args.trkorr || "").trim().toUpperCase();
      return getCrDetailForSystem(trkorr, system.code);
    }
  },
  {
    name: "cr_owners",
    description: "List CR Transport owners within user's module scope.",
    mode: "read",
    requiredPermissions: ["transport.view"],
    inputSchema: { type: "object", properties: {} },
    handler: async (ctx) => ({ rows: await listCrOwners(resolveUserCrModuleScope(ctx.user)) })
  },
  {
    name: "cr_modules",
    description: "List SAP modules available for CR filtering within user's module scope.",
    mode: "read",
    requiredPermissions: ["transport.view"],
    inputSchema: { type: "object", properties: {} },
    handler: async (ctx) => {
      const all = await listModules({ group: "SAP" });
      const scope = resolveUserCrModuleScope(ctx.user);
      return { rows: scope ? all.filter((m) => scope.includes(String(m.code).trim().toUpperCase())) : all, scoped: Boolean(scope) };
    }
  },
  {
    name: "cr_search_links",
    description: "Search CR Transport numbers for linking to an Issue.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: { q: { type: "string" } }
    },
    handler: async (_ctx, args) => ({ rows: await searchIssueCrLinks(String(args.q || "")) })
  },
  {
    name: "cr_search_helpdesk",
    description: "Search existing CR Helpdesk numbers.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: { q: { type: "string" } }
    },
    handler: async (_ctx, args) => ({ rows: await searchIssueCrHelpdesk(String(args.q || "")) })
  },
  {
    name: "cr_systems",
    description: "List configured SAP CR target systems.",
    mode: "read",
    requiredPermissions: ["transport.view"],
    inputSchema: { type: "object", properties: {} },
    handler: async () => ({ rows: listSapCrSystems() })
  },
  {
    name: "cr_resolve_sap_object",
    description: "Search/resolve SAP repository objects (TADIR) for creating a Transport Request.",
    mode: "read",
    requiredPermissions: ["transport.create"],
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        targetSystem: { type: "string" }
      },
      required: ["query"]
    },
    handler: async (_ctx, args) => resolveTransportObject(String(args.query || ""), textOrUndef(args.targetSystem))
  },
  {
    name: "cr_create_preflight",
    description: "Run preflight validation before creating an SAP Transport Request.",
    mode: "read",
    requiredPermissions: ["transport.create"],
    inputSchema: {
      type: "object",
      properties: {
        targetSystem: { type: "string" },
        description: { type: "string" },
        objects: { type: "array", items: { type: "object" } }
      }
    },
    handler: async (_ctx, args) => preflightTransportRequest({
      targetSystem: textOrUndef(args.targetSystem),
      description: String(args.description || ""),
      objects: Array.isArray(args.objects) ? args.objects : []
    })
  },
  {
    name: "cr_create",
    description: "Create a new SAP Transport Request and sync it to local DB. Run cr_create_preflight first and set confirm_create: true.",
    mode: "write",
    requiredPermissions: ["transport.create"],
    inputSchema: {
      type: "object",
      properties: {
        targetSystem: { type: "string" },
        description: { type: "string" },
        objects: { type: "array", items: { type: "object" } },
        confirm_create: { type: "boolean" }
      },
      required: ["confirm_create"]
    },
    handler: async (ctx, args) => {
      if (args.confirm_create !== true) {
        throw new Error("Create transport aborted: confirm_create must be true.");
      }
      const result = await createTransportRequest({
        targetSystem: textOrUndef(args.targetSystem),
        description: String(args.description || ""),
        objects: Array.isArray(args.objects) ? args.objects : []
      });
      const targetSystem = normalizeTargetSystem(textOrUndef(args.targetSystem));
      const syncPlan = createdTransportSyncPlan(targetSystem, result);
      let syncedCr: unknown = undefined;
      if (syncPlan) {
        try {
          const syncRes = await syncCreatedTransportRequest(syncPlan.trkorr, syncPlan.sourceSystemCode);
          syncedCr = syncRes.cr;
        } catch {
          // non-fatal; transport was created in SAP
        }
      }
      await recordActivityLog({
        activityType: "admin",
        action: "create_sap_transport_request",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Created SAP transport request ${String(result.request || "")} on ${targetSystem} via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return { ...result, targetSystem, cr: syncedCr };
    }
  },
  {
    name: "cr_release_candidates",
    description: "List modifiable parent CR Transports eligible for release.",
    mode: "read",
    requiredPermissions: ["transport.release"],
    inputSchema: {
      type: "object",
      properties: {
        targetSystem: { type: "string" },
        q: { type: "string" },
        limit: { type: "integer" }
      }
    },
    handler: async (_ctx, args) => {
      const targetSystem = normalizeTargetSystem(textOrUndef(args.targetSystem) || "DEV_AIX");
      const limit = Math.min(Math.max(numberOrUndef(args.limit) || 50, 1), 200);
      return loadReleaseCandidateSnapshot(targetSystem, limit, String(args.q || ""));
    }
  },
  {
    name: "cr_release_test_run",
    description: "Run SAP RFC test-run check before releasing a Transport Request.",
    mode: "read",
    requiredPermissions: ["transport.release"],
    inputSchema: {
      type: "object",
      properties: {
        trkorr: { type: "string" },
        targetSystem: { type: "string" }
      },
      required: ["trkorr"]
    },
    handler: async (_ctx, args) => {
      const trkorr = String(args.trkorr || "").trim().toUpperCase();
      const targetSystem = normalizeTargetSystem(textOrUndef(args.targetSystem) || "DEV_AIX");
      return testRunRelease(trkorr, targetSystem);
    }
  },
  {
    name: "cr_release",
    description: "Release an SAP Transport Request (children first, then parent). Run cr_release_test_run first and set confirm_release: true.",
    mode: "write",
    requiredPermissions: ["transport.release"],
    inputSchema: {
      type: "object",
      properties: {
        trkorr: { type: "string" },
        targetSystem: { type: "string" },
        confirm_release: { type: "boolean" }
      },
      required: ["trkorr", "confirm_release"]
    },
    handler: async (ctx, args) => {
      if (args.confirm_release !== true) {
        throw new Error("Release aborted: confirm_release must be true.");
      }
      const trkorr = String(args.trkorr || "").trim().toUpperCase();
      const targetSystem = normalizeTargetSystem(textOrUndef(args.targetSystem) || "DEV_AIX");
      const result = await executeRelease(trkorr, targetSystem);
      await recordActivityLog({
        activityType: "admin",
        action: "release_sap_transport_request",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Released SAP transport request ${trkorr} on ${targetSystem} via MCP: ${result.message}`,
        ipAddress: ctx.clientIp || undefined
      });
      if (result.ok && shouldQueueTransportCreateSync(targetSystem, result as unknown as Record<string, unknown>)) {
        void runCrSync(transportCreateSyncOptions()).catch(() => {});
      }
      return result;
    }
  },
  {
    name: "cr_sync",
    description: "Trigger SAP CR Transport sync from SAP systems (DEV, QA, PRD).",
    mode: "write",
    requiredPermissions: ["transport.sync"],
    inputSchema: {
      type: "object",
      properties: {
        systemCodes: { type: "array", items: { type: "string" } },
        syncMode: { type: "string", enum: ["incremental", "full"] },
        lookbackDays: { type: "integer" }
      }
    },
    handler: async (ctx, args) => {
      const systemCodes = normalizeSystemCodes(args.systemCodes);
      const result = await runCrSync({
        systemCodes,
        rowCount: 5000,
        syncMode: normalizeSyncMode(args.syncMode),
        lookbackDays: normalizeLookbackDays(args.lookbackDays)
      });
      await recordActivityLog({
        activityType: "sync",
        action: "sync_cr",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Executed SAP CR sync for [${systemCodes.join(", ")}] via MCP (Requests: ${result.requestCount || 0})`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },

  // --- DASHBOARD, PROJECTS & MASTER DATA ---
  {
    name: "dashboard_summary",
    description: "Get overall Dashboard KPIs, Issue insights, and Leader insights.",
    mode: "read",
    requiredPermissions: ["dashboard.view"],
    inputSchema: { type: "object", properties: {} },
    handler: async () => {
      const [dashboard, issueInsights, leaderInsights] = await Promise.all([
        getDashboard(),
        getIssueDashboardInsights(),
        getLeaderDashboardInsights()
      ]);
      return { ...dashboard, issueInsights, leaderInsights };
    }
  },
  {
    name: "dashboard_status_trend",
    description: "Get monthly CR/Issue status trend between fromPeriod and toPeriod (YYYY-MM).",
    mode: "read",
    requiredPermissions: ["dashboard.view"],
    inputSchema: {
      type: "object",
      properties: {
        fromPeriod: { type: "string" },
        toPeriod: { type: "string" }
      }
    },
    handler: async (_ctx, args) => getDashboardStatusTrend({
      fromPeriod: textOrUndef(args.fromPeriod),
      toPeriod: textOrUndef(args.toPeriod)
    })
  },
  {
    name: "project_list",
    description: "List Projects with optional search and status filter.",
    mode: "read",
    requiredPermissions: ["project.view"],
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        status: { type: "string" },
        page: { type: "integer" },
        pageSize: { type: "integer" }
      }
    },
    handler: async (_ctx, args) => listProjects({
      q: textOrUndef(args.q),
      status: (textOrUndef(args.status) as any) || "all",
      page: numberOrUndef(args.page) || 1,
      pageSize: numberOrUndef(args.pageSize) || 25
    })
  },
  {
    name: "project_get",
    description: "Get Project detail and linked Issues by project ID.",
    mode: "read",
    requiredPermissions: ["project.view"],
    inputSchema: {
      type: "object",
      properties: { projectId: { type: "integer" } },
      required: ["projectId"]
    },
    handler: async (_ctx, args) => getProjectDetail(Number(args.projectId))
  },
  {
    name: "project_cr_readiness",
    description: "Check Project CR transport document readiness.",
    mode: "read",
    requiredPermissions: ["project.documents"],
    inputSchema: {
      type: "object",
      properties: { projectId: { type: "integer" } },
      required: ["projectId"]
    },
    handler: async (_ctx, args) => getProjectCrTransportReadiness(Number(args.projectId))
  },
  {
    name: "project_issue_options",
    description: "Search available Issues that can be linked to a Project.",
    mode: "read",
    requiredPermissions: ["project.view"],
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        excludeProjectId: { type: "integer", description: "Optional project ID to include its currently linked issues" }
      }
    },
    handler: async (_ctx, args) => ({
      rows: await searchProjectIssueOptions(String(args.q || ""), numberOrUndef(args.excludeProjectId))
    })
  },
  {
    name: "project_owner_options",
    description: "Search valid Project owner persons (ownerPersonId) for creating or updating a Project.",
    mode: "read",
    requiredPermissions: ["project.view"],
    inputSchema: {
      type: "object",
      properties: { q: { type: "string" } }
    },
    handler: async (_ctx, args) => ({
      rows: await searchProjectOwners(String(args.q || ""))
    })
  },
  {
    name: "project_create",
    description: "Create a new Project.",
    mode: "write",
    requiredPermissions: ["project.create"],
    inputSchema: {
      type: "object",
      properties: {
        projectName: { type: "string" },
        description: { type: "string" },
        ownerPersonId: { type: "integer" },
        projectStatus: { type: "string" },
        issueIds: { type: "array", items: { type: "integer" } }
      },
      required: ["projectName", "ownerPersonId"]
    },
    handler: async (ctx, args) => {
      const result = await saveProject(args as any, ctx.user);
      await recordActivityLog({
        activityType: "project",
        action: "create_project",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Created project "${result.project?.projectName || args.projectName}" (ID: ${result.project?.id}) via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },
  {
    name: "project_update",
    description: "Safely update an existing Project (preserves unspecified fields and linked Issues).",
    mode: "write",
    requiredPermissions: ["project.edit"],
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "integer" },
        projectName: { type: "string" },
        description: { type: "string" },
        ownerPersonId: { type: "integer" },
        projectStatus: { type: "string" },
        issueIds: { type: "array", items: { type: "integer" } }
      },
      required: ["projectId"]
    },
    handler: async (ctx, args) => {
      const id = Number(args.projectId);
      const existing = await getProjectDetail(id);
      const merged = {
        id,
        projectName: args.projectName !== undefined ? String(args.projectName) : existing.project.projectName,
        description: args.description !== undefined ? String(args.description) : existing.project.description,
        ownerPersonId: args.ownerPersonId !== undefined ? Number(args.ownerPersonId) : existing.project.ownerPersonId,
        projectStatus: args.projectStatus !== undefined ? String(args.projectStatus) : existing.project.projectStatus,
        issueIds: args.issueIds !== undefined ? args.issueIds.map(Number) : existing.issues.map((i) => Number(i.issueId)).filter((n) => Number.isInteger(n) && n > 0)
      };
      const result = await saveProject(merged as any, ctx.user);
      await recordActivityLog({
        activityType: "project",
        action: "update_project",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Updated project "${result.project?.projectName || ""}" (ID: ${id}) via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },
  {
    name: "project_cancel",
    description: "Cancel a Project with a reason.",
    mode: "write",
    requiredPermissions: ["project.cancel_delete"],
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "integer" },
        reason: { type: "string" }
      },
      required: ["projectId"]
    },
    handler: async (ctx, args) => {
      const id = Number(args.projectId);
      const reason = String(args.reason || "");
      const result = await cancelProject(id, reason, ctx.user);
      await recordActivityLog({
        activityType: "project",
        action: "cancel_project",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Cancelled project ID ${id}${reason ? ` (Reason: ${reason})` : ""} via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },
  {
    name: "project_delete",
    description: "Permanently delete a Project (ADMIN only). Requires confirm_delete: true.",
    mode: "write",
    requiredPermissions: ["project.cancel_delete"],
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "integer" },
        confirm_delete: { type: "boolean", description: "Must be true to confirm permanent deletion" }
      },
      required: ["projectId", "confirm_delete"]
    },
    handler: async (ctx, args) => {
      if (ctx.user.role !== "ADMIN") {
        throw new McpPermissionError("Administrator role required for project_delete.");
      }
      if (args.confirm_delete !== true) {
        throw new Error("Deletion aborted: confirm_delete must be true.");
      }
      const id = Number(args.projectId);
      const result = await deleteProject(id, ctx.user);
      await recordActivityLog({
        activityType: "project",
        action: "delete_project",
        username: ctx.user.username,
        userId: ctx.user.id,
        description: `Deleted project ID ${id} via MCP`,
        ipAddress: ctx.clientIp || undefined
      });
      return result;
    }
  },
  {
    name: "master_people_search",
    description: "Search people in Master Data (requester, abaper, tester, evaluator, etc.).",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        role: { type: "string" }
      }
    },
    handler: async (_ctx, args) => ({ rows: await searchIssuePeople(String(args.q || ""), textOrUndef(args.role)) })
  },
  {
    name: "master_modules_list",
    description: "List all active SAP and NON-SAP modules.",
    mode: "read",
    requiredPermissions: ["issue.view"],
    inputSchema: {
      type: "object",
      properties: { group: { type: "string", enum: ["SAP", "NON-SAP"] } }
    },
    handler: async (_ctx, args) => ({ rows: await listModules({ group: textOrUndef(args.group) as any }) })
  }
];

const TOOL_MAP = new Map<string, McpToolDefinition>(MCP_TOOLS.map((t) => [t.name, t]));

/** Return public MCP tool descriptors authorized for this user and token mode. */
export function getAvailableMcpTools(user: AuthUser, tokenMode: McpPermissionMode) {
  return MCP_TOOLS.filter((tool) => isToolAuthorized(user, tokenMode, tool)).map((tool) => ({
    name: tool.name,
    description: tool.description,
    mode: tool.mode,
    inputSchema: tool.inputSchema
  }));
}

/** Execute an MCP tool call after enforcing Double-Lock RBAC + token mode checks. */
export async function executeMcpTool(
  ctx: McpToolContext,
  toolName: string,
  argumentsObj: Record<string, any>
): Promise<unknown> {
  const tool = TOOL_MAP.get(toolName);
  if (!tool) {
    throw new Error(`Unknown MCP tool: ${toolName}`);
  }
  if (!hasPermission(ctx.user.permissions, "mcp.access")) {
    throw new McpPermissionError("User does not have 'mcp.access' permission.");
  }
  if (tool.mode === "write" && ctx.tokenMode !== "write") {
    throw new McpPermissionError(`Tool '${toolName}' requires a 'write' MCP token.`);
  }
  if (!isToolAuthorized(ctx.user, ctx.tokenMode, tool)) {
    throw new McpPermissionError(`User '${ctx.user.username}' lacks permission for tool '${toolName}'.`);
  }
  return tool.handler(ctx, argumentsObj || {});
}
