import { CrModuleFilter } from "../components/crTransport/CrModuleFilter";
import { CrDetailContent } from "../components/crTransport/CrDetailContent";
import type { ProjectReference } from "../../shared/crDocuments";
import { CrDocuments } from "../components/crTransport/CrDocuments";
import "../components/crTransport/cr-detail.css";
import "../components/crTransport/cr-documents.css";
import "../styles/issue-detail.css";
import { can, canOpenView, firstAccessibleView } from "../permissions";
import type { PermissionKey } from "../../shared/permissions";
import { applyCustomStatusColors } from "../utils/tagColors";
import { applyCustomFontSize, getActiveAppearanceKey } from "../utils/fontSize";
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { AlertTriangle, BarChart3, Ban, Calendar, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, ClipboardList, Copy, Database, ExternalLink, FileOutput, FileSearch, FileText, FolderKanban, GitPullRequest, KeyRound, LayoutGrid, Link as LinkIcon, Loader2, LogIn, LogOut, Mail, Moon, MoreVertical, PencilLine, Plus, RefreshCw, Save, Search, ShieldCheck, Sliders, Sparkles, Sun, Tag, Trash2, Unlock, User, Users, X, XCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cancelIssue as cancelIssueRequest, deleteIssue as deleteIssueRequest, downloadCrTransportBatch, downloadCrTransportTemplate, downloadUserCrTemplate, downloadUatTemplate, fetchAdminSettings, fetchAdminPeople, fetchAuthMode, fetchCrDetail, fetchCrList, fetchCrOwnerOptions, fetchDashboard, fetchGlpiPrefillActors, fetchGlpiTicketDetail, fetchIssueDetail, fetchIssueList, fetchIssueTemplate, fetchNextIssueNumber, fetchNextSubIssueNumber, fetchStatusTrend, fetchSystems, fetchSapSystems, fetchValueHelp, registerIssuePeople, saveIssue, syncCr, validateIssuePeople, fetchCurrentUser, fetchIssueReminderPreview, sendIssueReminder, draftIssueReminderWithAi, login, logout, changePassword, searchOutlookEmail, generateAnalysis, type ReminderAction, type IssueReminderInput, type OutlookSearchEmailResult, type AuthUser, type CrFilters, type IssueFilters, type IssuePersonCheck, type IssuePersonRegistration, type IssueSavePayload, type SyncCrOptions, type SyncCrResult, type ValueHelpKind, type GlpiTicketDetail, type AdminPersonRow, type SapSystemRow } from "../api";
import { buildGlpiPrefillSubmission, formatGlpiOpeningDate, submitGlpiPrefill } from "../glpiPrefill";
import { runTemplatePreviewAction } from "../templatePreviewActions";
import { buildTemplateClipboardPayload } from "../templateClipboard";
import { ModalAwareActionDock } from "../components/ModalAwareActionDock";
import { IncompleteGroupCards } from "../components/IncompleteGroupCards";
import { DisplayNameList } from "../components/DisplayNameList";
import { DEFAULT_ISSUE_COLUMNS, IssueColumnMenu, type IssueColumnKey } from "../components/IssueColumnMenu";
import { SummaryStrip } from "../components/SummaryStrip";
import { PaginationControls } from "../components/PaginationControls";
import { ProjectEditor } from "../components/projects/ProjectEditor";
import { ProjectReport } from "../components/projects/ProjectReport";
import { UserManagementWorkspace } from "../components/users/UserManagementWorkspace";
import {IssueModuleSummary} from "../components/modules/IssueModuleSummary";
import {moduleIdsFromModules} from "../components/modules/moduleSelection";
import { DocumentCoverageBadges, ProjectBadge } from "../components/projects/ProjectBadge";
import { AssignProjectDialog, type AssignableIssue } from "../components/projects/AssignProjectDialog";
import { ProjectFilter } from "../components/projects/ProjectFilter";
import {ModuleReportFilters} from "../components/modules/ModuleReportFilters";
import {IssueModulesField} from "../components/modules/IssueModulesField";
import {ModuleBadges} from "../components/modules/ModuleBadges";
import "../styles/modules.css";
import { MasterDataWorkspace } from "./MasterDataWorkspace";
import { AuditLogReport } from "./AuditLogReport";
import { McpAccessPage } from "./McpAccessPage";
import { CrTransportCreate, appendExistingCrLink, getCreatedCrPreview } from "../components/crTransport/CrTransportCreate";
import { CrTransportRelease, nextReleaseRefreshToken } from "../components/crTransport/CrTransportRelease";
import { IssueCrTransportRelease } from "../components/crTransport/IssueCrTransportRelease";
import { getChangeIssueReleaseCandidates, normalizeIssueReleaseLifecycle } from "../components/crTransport/issueReleaseModel";
import { getCrTransportLeaveWarning } from "../components/crTransport/crTransportProgress";
import { TRANSPORT_TARGETS, transportSystemOptionLabel, transportTargetLabel } from "../components/crTransport/transportTarget";
import { UIModal, type ModalType } from "../components/common/UIModal";
import { buildReferenceLookupTrigger, canonicalizeAiParticipantName, createIssueAiFieldPolicy, findExactCrValueHelpRow, hasBlockingIssueDialog } from "../issueAiFormPolicy";
import { fetchProjectDetail } from "../api/projectApi";
import { afterIncompleteSectionRender, expandSection, getActiveIncompleteNavigation, getIncompleteItems, getIssueRowMissingItems, groupIncompleteItems, markIncompleteTarget, type ExpandedIssueSections, type IncompleteItem, type IssueSection } from "../issueIncomplete";
import { getSidebarGroupDestination, nextExpandedSidebarGroup, nextIssuePageRefreshToken, type SidebarGroup } from "../navigation";
import { startReportDbRefresh } from "../reportDbRefresh";
import { downloadReportExcel } from "../api";
import type { CrDetail, CrRequest, DashboardData, IssueDetail, IssueRow, SapSystemConfig, StatusTrendData } from "../../shared/types";
import { AppLoadingScreen, SkeletonDetailLoader, TableDataLoader } from "../components/InteractiveLoaders";
import type { ProjectDetail as ProjectDetailModel, ProjectStatus } from "../../shared/projectTypes";

type View = "dashboard" | "report" | "cr-transport-create" | "cr-transport-release" | "issue-display" | "issue-create" | "issue-change" | "user-management" | "project-report" | "project-create" | "project-change" | "master-data" | "settings" | "audit-log" | "mcp-access";
const VIEW_META: Record<View, { title: string; description: string }> = {
  dashboard: { title: "Dashboard", description: "Monitor CR and Issue activity across connected source systems." },
  report: { title: "CR Transport", description: "Review SAP change requests ordered from the latest CR number." },
  "cr-transport-create": { title: "Create CR Transport", description: "Resolve SAP repository objects and create a controlled Workbench request in DEV NC." },
  "cr-transport-release": { title: "Release CR Transport", description: "Release SAP transport requests (children first, then parent) with test-run validation." },
  "issue-display": { title: "Issue Report", description: "Search Issues and inspect their linked CR transports." },
  "issue-create": { title: "Create Issue", description: "Register a new Issue and its delivery information." },
  "issue-change": { title: "Change Issue", description: "Maintain Issue details, lifecycle, and linked CR transports." },
  "user-management": { title: "User Management", description: "Create accounts and manage application access." },
  "project-report": { title: "Project Report", description: "Group related Issues and CR transports in one delivery view." },
  "project-create": { title: "Create Project", description: "Create a project and group its related Issues." },
  "project-change": { title: "Change Project", description: "Maintain project ownership, scope, and linked Issues." },
  "master-data": { title: "Master Data Workspace", description: "Manage people roles, emails, and group notifications." },
  settings: { title: "System & Appearance Settings", description: "Maintain SAP target systems, AI instructions, Exchange Mail, Appearance Settings, Font Size, and Status Tag Colors." },
  "audit-log": { title: "Audit Log & Activity Report", description: "Audit trail report recording system and user activities." },
  "mcp-access": { title: "MCP Access & AI Integration", description: "Manage your personal MCP token, client configuration, and MCP tool audit log." },
};
const SYNC_RESULT_VISIBLE_MS = 6000;
const DASHBOARD_DB_REFRESH_MS = 60000;
const REPORT_DB_REFRESH_MS = 120000;
const PROJECTS_ENABLED = import.meta.env.VITE_ENABLE_PROJECTS !== "false";
const USER_MANAGEMENT_ENABLED = import.meta.env.VITE_ENABLE_USER_MANAGEMENT !== "false";
type ReminderDraft = Required<Pick<IssueReminderInput, "to" | "cc" | "bcc" | "notes" | "otherAction">> & { actions: ReminderAction[] };
const reminderActionOptions: Array<{ value: ReminderAction; label: string }> = [
  { value: "cr_not_prd", label: "CR has not reached PRD" },
  { value: "progress_update", label: "Request a progress update" },
  { value: "information_or_documents", label: "Waiting for information or documents" },
  { value: "other", label: "Other" }
];

function ReminderEmailFields({ draft, onChange, aiBusy, onDraftWithAi }: { draft: ReminderDraft; onChange: (draft: ReminderDraft) => void; aiBusy?: boolean; onDraftWithAi?: () => void }) {
  const toggleAction = (action: ReminderAction) => onChange({ ...draft, actions: draft.actions.includes(action) ? draft.actions.filter((item) => item !== action) : [...draft.actions, action] });
  const update = (key: keyof ReminderDraft, value: string) => onChange({ ...draft, [key]: value });
  return <div className="reminder-composer">
    <section className="reminder-composer-section">
      <div className="reminder-section-heading"><div><strong>Recipients</strong><span>Review or adjust the email recipients before sending.</span></div></div>
      <div className="reminder-recipient-grid">
        {(["to", "cc", "bcc"] as const).map((field) => <label key={field} className="reminder-recipient-field"><span>{field.toUpperCase()}</span><input className="reminder-form-control" value={draft[field]} onChange={(event) => update(field, event.target.value)} placeholder={field === "bcc" ? "Optional" : "Separate addresses with commas"} /></label>)}
      </div>
    </section>

    <section className="reminder-followup-card">
      <div className="reminder-section-heading"><div><strong>Required Follow-up</strong><span>Select one or more items to include in the reminder.</span></div></div>
      <div className="reminder-action-grid">{reminderActionOptions.map((option) => <label key={option.value} className="reminder-action-option"><input className="reminder-action-checkbox" type="checkbox" checked={draft.actions.includes(option.value)} onChange={() => toggleAction(option.value)} /><span>{option.label}</span></label>)}</div>
      {draft.actions.includes("other") ? <label className="reminder-other-field"><span>Other Follow-up</span><input className="reminder-form-control" value={draft.otherAction} onChange={(event) => update("otherAction", event.target.value)} placeholder="Describe the follow-up required" /></label> : null}
    </section>

    <section className="reminder-composer-section">
      <div className="reminder-notes-heading">
        <div><strong>Notes / Outstanding</strong><span>Optional — add context or generate a draft from the Issue data.</span></div>
        {onDraftWithAi ? <button type="button" className="secondary reminder-ai-button" disabled={aiBusy} onClick={onDraftWithAi}><Sparkles size={15} /> {aiBusy ? "Drafting..." : "Draft with AI"}</button> : null}
      </div>
      <textarea className="reminder-form-control reminder-notes-input" rows={4} value={draft.notes} onChange={(event) => update("notes", event.target.value)} placeholder="Add any additional context for the recipients" />
    </section>
  </div>;
}

function LoginScreen({ onLogin }: { onLogin: (user: AuthUser) => void }) {
  const [username, setUsername] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("cr_saved_usernames") || "[]");
      return saved[0] || "";
    } catch {
      return "";
    }
  });
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [oidcEnabled, setOidcEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAuthMode()
      .then((res) => {
        if (active) setOidcEnabled(Boolean(res?.oidcEnabled));
      })
      .catch(() => {
        if (active) setOidcEnabled(false);
      });
    return () => { active = false; };
  }, []);
  const [savedUsernames, setSavedUsernames] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("cr_saved_usernames") || "[]");
    } catch {
      return [];
    }
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await login(username, password);
      if (username.trim()) {
        const updated = Array.from(new Set([username.trim(), ...savedUsernames]));
        localStorage.setItem("cr_saved_usernames", JSON.stringify(updated));
      }
      onLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function handleRemoveSavedUser(e: React.MouseEvent, userToRemove: string) {
    e.stopPropagation();
    const updated = savedUsernames.filter((u) => u !== userToRemove);
    setSavedUsernames(updated);
    localStorage.setItem("cr_saved_usernames", JSON.stringify(updated));
    if (username === userToRemove) setUsername(updated[0] || "");
  }

  return (
    <div className="auth-screen" style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", boxSizing: "border-box", zIndex: 9999 }}>
      <form className="auth-panel" method="post" action="#" name="loginForm" onSubmit={submit}>
        <div className="brand">
          <Database size={22} />
          <span>CR Management System</span>
        </div>
        <h1>Sign in</h1>
        {oidcEnabled ? (
          <div
            className="oidc-mode-indicator"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "5px 10px",
              marginBottom: "12px",
              borderRadius: "999px",
              background: "var(--color-primary-soft, #e6f4f1)",
              border: "1px solid var(--color-primary, #0f766e)",
              color: "var(--color-primary, #0f766e)",
              fontSize: "0.78rem",
              fontWeight: 600
            }}
          >
            <ShieldCheck size={14} />
            <span>Central OIDC Login</span>
          </div>
        ) : null}

        <label>
          Username
          <input
            id="username"
            name="username"
            autoFocus
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Enter username"
            autoComplete="username"
            list="saved-usernames-list"
          />
          {savedUsernames.length > 0 && (
            <datalist id="saved-usernames-list">
              {savedUsernames.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          )}
        </label>

        {/* Quick Selector Chips for Saved / Recent Logged-In Users */}
        {savedUsernames.length > 0 && (
          <div style={{ marginTop: "-4px", marginBottom: "8px" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--color-text-muted, #64748b)", marginBottom: "4px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span>Recent users:</span>
              <button
                type="button"
                onClick={() => {
                  setSavedUsernames([]);
                  localStorage.removeItem("cr_saved_usernames");
                }}
                style={{ background: "none", border: "none", color: "var(--color-text-muted, #94a3b8)", fontSize: "0.7rem", cursor: "pointer", padding: 0 }}
              >
                Clear history
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {savedUsernames.map((user) => (
                <span
                  key={user}
                  onClick={() => setUsername(user)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "3px 8px",
                    borderRadius: "6px",
                    background: username === user ? "var(--color-primary-soft, #e6f4f1)" : "var(--color-bg-subtle, #f1f5f9)",
                    border: username === user ? "1px solid var(--color-primary, #0f766e)" : "1px solid var(--color-border, #cbd5e1)",
                    color: username === user ? "var(--color-primary, #0f766e)" : "var(--color-text, #334155)",
                    fontSize: "0.75rem",
                    fontWeight: username === user ? "600" : "400",
                    cursor: "pointer",
                    transition: "all 0.15s ease"
                  }}
                >
                  <User size={12} /> {user}
                  <button
                    type="button"
                    onClick={(e) => handleRemoveSavedUser(e, user)}
                    style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", padding: 0, marginLeft: "2px", display: "flex", alignItems: "center" }}
                    title="Remove saved user"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <label>
          Password
          <input
            id="password"
            name="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter password"
            autoComplete="current-password"
          />
        </label>

        {error ? (
          <div className="auth-error" role="alert" style={{ marginTop: "8px", fontSize: "0.85rem", lineHeight: 1.4 }}>
            {error}
          </div>
        ) : null}

        <button className="primary-button" disabled={busy}>
          <LogIn size={17} /> {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </div>
  );
}

function ChangePasswordScreen({ onDone }: { onDone: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("admin");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [oidcEnabled, setOidcEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAuthMode()
      .then((res) => {
        if (active) setOidcEnabled(Boolean(res?.oidcEnabled));
      })
      .catch(() => {
        if (active) setOidcEnabled(false);
      });
    return () => { active = false; };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await changePassword(currentPassword, newPassword); onDone(); } catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setBusy(false); }
  }
  return <div className="auth-screen"><form className="auth-panel" onSubmit={submit}><div className="brand"><Database size={22} /><span>CR Management System</span></div><h1>Change password</h1><p>For security, change the initial password before continuing.</p><label>Current password<input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label><label>New password<input autoFocus type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} /></label>{error ? <div className="auth-error">{error}</div> : null}<button className="primary-button" disabled={busy}><KeyRound size={17} /> {busy ? "Saving..." : "Save password"}</button></form></div>;
}

function LimitedPasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [message, setMessage] = useState("");
  return <form onSubmit={(event) => {
    event.preventDefault();
    void changePassword(current, next).then(() => setMessage("Password changed.")).catch((error) => setMessage(error instanceof Error ? error.message : "Password change failed."));
  }}>
    <label>Current password<input type="password" value={current} onChange={(event) => setCurrent(event.target.value)} required /></label>
    <label>New password<input type="password" value={next} onChange={(event) => setNext(event.target.value)} minLength={8} required /></label>
    <button type="submit">Save password</button>
    {message ? <p role="status">{message}</p> : null}
  </form>;
}

export function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showLimitedPassword, setShowLimitedPassword] = useState(false);
  const [oidcEnabled, setOidcEnabled] = useState(false);
  useEffect(() => { fetchCurrentUser().then((result) => setAuthUser(result.user)).catch(() => setAuthUser(null)).finally(() => setAuthLoading(false)); }, []);
  useEffect(() => { fetchAuthMode().then((res) => setOidcEnabled(Boolean(res?.oidcEnabled))).catch(() => setOidcEnabled(false)); }, []);
  useEffect(() => {
    const refresh = () => { void fetchCurrentUser().then((result) => setAuthUser(result.user)).catch(() => setAuthUser(null)); };
    window.addEventListener("permissions-changed", refresh);
    return () => window.removeEventListener("permissions-changed", refresh);
  }, []);

  // Automatically load and apply appearance settings (font size & tag colors) on startup, login, and page refresh.
  // Wait for auth to settle first — otherwise this fires once with username=undefined (before
  // fetchCurrentUser resolves) and again with the real username, and the two async fetchAdminSettings
  // calls race each other, applying mismatched font sizes out of order and causing visible jumps.
  useEffect(() => {
    if (authLoading) return;
    const username = authUser?.username;
    if (username) {
      localStorage.setItem("last_auth_username", username);
    }
    applyCustomFontSize({}, username);
    applyCustomStatusColors({}, username);

    if (authUser && canOpenView(authUser, "settings")) fetchAdminSettings()
      .then((dbSettings) => {
        // Cache the system settings in local storage so index.html can read them synchronously on next refresh
        // This completely eliminates the layout shift (flicker) on all future page loads!
        localStorage.setItem("system_appearance_settings", JSON.stringify(dbSettings));

        applyCustomFontSize(dbSettings, username, true);
        applyCustomStatusColors(dbSettings, username, true);
      })
      .catch(() => {});
  }, [authLoading, authUser]);

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("app_theme");
    return saved === "dark" ? "dark" : "light";
  });

  useEffect(() => {
    if (theme === "dark") {
      document.body.classList.add("dark-theme");
    } else {
      document.body.classList.remove("dark-theme");
    }
    localStorage.setItem("app_theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  const [view, setView] = useState<View>("dashboard");
  useEffect(() => {
    if (authUser && !canOpenView(authUser, view)) {
      const next = firstAccessibleView(authUser);
      if (next) setView(next as View);
    }
  }, [authUser, view]);
  const workspaceRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    workspaceRef.current?.scrollTo({ top: 0, left: 0 });
  }, [view]);
  const [projectEditorDetail, setProjectEditorDetail] = useState<ProjectDetailModel | null>(null);
  const [projectFormDirty, setProjectFormDirty] = useState(false);
  const [crTransportCreateIncomplete, setCrTransportCreateIncomplete] = useState(false);
  const [crTransportReleaseIncomplete, setCrTransportReleaseIncomplete] = useState(false);
  const [projectSearch, setProjectSearch] = useState("");
  const [projectStatus, setProjectStatus] = useState<ProjectStatus | "all">("all");
  const [projectStatusPopoverOpen, setProjectStatusPopoverOpen] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [systems, setSystems] = useState<SapSystemConfig[]>([]);
  const [trend, setTrend] = useState<StatusTrendData | null>(null);
  const [trendFilters, setTrendFilters] = useState({
    fromPeriod: `${new Date().getFullYear()}-01`,
    toPeriod: currentMonthValue()
  });
  const [requests, setRequests] = useState<CrRequest[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState<CrFilters>({ sapSystemCode: "DEV", status: "all", page: 1, pageSize: 25 });
  const [draftFilters, setDraftFilters] = useState<CrFilters>({ sapSystemCode: "DEV", status: "all", page: 1, pageSize: 25 });
  const [issues, setIssues] = useState<IssueRow[]>([]);
  const [issuePagination, setIssuePagination] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [issueFilters, setIssueFilters] = useState<IssueFilters>({ status: "all", page: 1, pageSize: 25 });
  const [draftIssueFilters, setDraftIssueFilters] = useState<IssueFilters>({ status: "all", page: 1, pageSize: 25 });
  const [selectedIssueId, setSelectedIssueId] = useState<number | null>(null);
  const [selectedBatchIssueIds, setSelectedBatchIssueIds] = useState<Set<number>>(() => new Set());
  const [issueDetail, setIssueDetail] = useState<IssueDetail | null>(null);
  const [loadingIssueDetail, setLoadingIssueDetail] = useState(false);
  const [changeIssueInitialId, setChangeIssueInitialId] = useState<number | null>(null);
  const [changeIssueInitialAction, setChangeIssueInitialAction] = useState<"" | "cancel" | "delete">("");
  const [changeIssueInitialItem, setChangeIssueInitialItem] = useState<IncompleteItem | null>(null);
  const [expandedSidebarGroup, setExpandedSidebarGroup] = useState<SidebarGroup | null>(null);
  const [syncSystems, setSyncSystems] = useState<string[]>(["DEV", "QA", "PRD"]);
  const [syncMode, setSyncMode] = useState<"incremental" | "full_period">("incremental");
  const [lookbackDays, setLookbackDays] = useState(3);
  const [syncFromPeriod, setSyncFromPeriod] = useState(`${new Date().getFullYear()}-01`);
  const [syncToPeriod, setSyncToPeriod] = useState(currentMonthValue());
  const [syncOptions, setSyncOptions] = useState<SyncCrOptions>({
    systemCode: "DEV",
    fromDate: `${new Date().getFullYear()}-01-01`,
    toDate: todayYmd()
  });
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<CrDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [reportReminder, setReportReminder] = useState<{ issueId: number; preview: Awaited<ReturnType<typeof fetchIssueReminderPreview>>; draft: ReminderDraft } | null>(null);
  const [reportReminderSending, setReportReminderSending] = useState(false);
  const [reportReminderAiBusy, setReportReminderAiBusy] = useState(false);

  useEffect(() => {
    if (!reportReminder) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchIssueReminderPreview(reportReminder.issueId, reportReminder.draft).then((preview) => {
        if (cancelled) return;
        setReportReminder((current) => current && current.issueId === reportReminder.issueId && current.draft === reportReminder.draft
          ? { ...current, preview }
          : current);
      }).catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [reportReminder?.issueId, reportReminder?.draft]);
  const [syncResult, setSyncResult] = useState<SyncCrResult | null>(null);
  const [runningSyncSystems, setRunningSyncSystems] = useState<string[]>([]);
  const [syncRefreshToken, setSyncRefreshToken] = useState(0);
  const [issuePageRefreshToken, setIssuePageRefreshToken] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  const [syncPopoverOpen, setSyncPopoverOpen] = useState(false);
  const [formLayoutPopoverOpen, setFormLayoutPopoverOpen] = useState(false);
  const [createFormLayoutStyle, setCreateFormLayoutStyle] = useState<"tabs" | "quick_toggle" | "classic">(() => {
    try {
      const storageKey = getActiveAppearanceKey();
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.create_issue_form_layout) return parsed.create_issue_form_layout;
        if (parsed.issue_form_layout) return parsed.issue_form_layout;
      }
    } catch {}
    return "quick_toggle";
  });

  const [changeFormLayoutStyle, setChangeFormLayoutStyle] = useState<"tabs" | "quick_toggle" | "classic">(() => {
    try {
      const storageKey = getActiveAppearanceKey();
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.change_issue_form_layout) return parsed.change_issue_form_layout;
        if (parsed.issue_form_layout) return parsed.issue_form_layout;
      }
    } catch {}
    return "tabs";
  });

  function updateFormLayoutPref(mode: "create" | "change", pref: "tabs" | "quick_toggle" | "classic") {
    if (mode === "create") setCreateFormLayoutStyle(pref);
    else setChangeFormLayoutStyle(pref);

    try {
      const storageKey = getActiveAppearanceKey();
      const saved = localStorage.getItem(storageKey) || "{}";
      const parsed = JSON.parse(saved);
      if (mode === "create") parsed.create_issue_form_layout = pref;
      else parsed.change_issue_form_layout = pref;
      localStorage.setItem(storageKey, JSON.stringify(parsed));
    } catch {}
  }
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (formLayoutPopoverOpen) {
        const layoutWrappers = document.querySelectorAll(".form-layout-popover-wrapper");
        let inside = false;
        layoutWrappers.forEach((el) => {
          if (el.contains(target)) inside = true;
        });
        if (!inside) setFormLayoutPopoverOpen(false);
      }
      if (syncPopoverOpen) {
        const syncWrappers = document.querySelectorAll(".sync-cr-popover-wrapper");
        let inside = false;
        syncWrappers.forEach((el) => {
          if (el.contains(target)) inside = true;
        });
        if (!inside) setSyncPopoverOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [formLayoutPopoverOpen, syncPopoverOpen]);

  const [periodPopoverOpen, setPeriodPopoverOpen] = useState(false);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const [issuePeriodPopoverOpen, setIssuePeriodPopoverOpen] = useState(false);
  const [issueStatusPopoverOpen, setIssueStatusPopoverOpen] = useState(false);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [visibleIssueColumns, setVisibleIssueColumns] = useState<IssueColumnKey[]>([...DEFAULT_ISSUE_COLUMNS]);
  const [issueFormDirty, setIssueFormDirty] = useState(false);
  const [issueCreateMode, setIssueCreateMode] = useState<"new" | "sub">("new");
  const [nextIssueNo, setNextIssueNo] = useState<number | null>(null);
  const [createCounterModule, setCreateCounterModule] = useState<string>("");
  const [showCreateModuleModal, setShowCreateModuleModal] = useState(false);
  const [baseIssueSearch, setBaseIssueSearch] = useState("");
  const [baseIssueCandidates, setBaseIssueCandidates] = useState<IssueRow[]>([]);
  const [showBaseIssueModal, setShowBaseIssueModal] = useState(false);
  const [loadingBaseIssueCandidates, setLoadingBaseIssueCandidates] = useState(false);
  const [selectedBaseIssue, setSelectedBaseIssue] = useState<IssueRow | null>(null);
  const [nextSubIssueNo, setNextSubIssueNo] = useState<string>("01");
  const reportRequestId = useRef(0);
  const issueRequestId = useRef(0);
  const dashboardViewEffectMountedRef = useRef(false);

  async function loadDashboardData() {
    const [dashboardData, trendData, systemData] = await Promise.all([
      fetchDashboard(),
      fetchStatusTrend(trendFilters),
      fetchSystems()
    ]);
    setDashboard(dashboardData);
    setTrend(trendData);
    setSystems(systemData.rows);
  }

  async function loadReport(nextFilters = filters) {
    const requestId = ++reportRequestId.current;
    setLoading(true);
    try {
      const crData = await fetchCrList(nextFilters);
      if (requestId !== reportRequestId.current) return;
      setRequests(crData.rows);
      setPagination({ page: crData.page, pageSize: crData.pageSize, total: crData.total, totalPages: crData.totalPages });
      if (!crData.rows.some((request) => requestKey(request) === selected)) setSelected("");
    } finally {
      if (requestId === reportRequestId.current) {
        setLoading(false);
      }
    }
  }

  async function loadIssues(nextFilters = issueFilters, options?: { preserveSelection?: boolean }) {
    const requestId = ++issueRequestId.current;
    setLoading(true);
    try {
      const issueData = await fetchIssueList(nextFilters);
      if (requestId !== issueRequestId.current) return;
      setIssues(issueData.rows);
      setIssuePagination({ page: issueData.page, pageSize: issueData.pageSize, total: issueData.total, totalPages: issueData.totalPages });
      if (!options?.preserveSelection && !issueData.rows.some((issue) => issue.id === selectedIssueId)) setSelectedIssueId(null);
    } finally {
      if (requestId === issueRequestId.current) {
        setLoading(false);
      }
    }
  }

  const [masterDataTab, setMasterDataTab] = useState<string>("people");
  const [settingsTab, setSettingsTab] = useState<string>("sap_systems");
  const [userMgmtScope, setUserMgmtScope] = useState<"current" | "archived">("current");
  const [crTargetSystem, setCrTargetSystem] = useState<string>(() => {
    try { return localStorage.getItem("cr_transport_target_system") || "DEV_NC"; }
    catch { return "DEV_NC"; }
  });
  const [sapSystems, setSapSystems] = useState<SapSystemRow[]>([]);
  const [releaseRefreshToken, setReleaseRefreshToken] = useState(0);

  useEffect(() => {
    if (!authUser || !["settings.target_systems", "transport.create", "transport.release"].some((key) => can(authUser, key as PermissionKey))) return;
    fetchSapSystems()
      .then((res) => {
        if (res.rows && res.rows.length > 0) {
          const active = res.rows.filter((s) => s.is_active);
          const systemsToUse = active.length > 0 ? active : res.rows;
          setSapSystems(systemsToUse);
          setCrTargetSystem((prev) => {
            const stored = (() => { try { return localStorage.getItem("cr_transport_target_system"); } catch { return null; } })();
            const candidate = stored || prev;
            if (systemsToUse.some((s) => s.code === candidate)) {
              try { localStorage.setItem("cr_transport_target_system", candidate); } catch {}
              return candidate;
            }
            const fallback = systemsToUse[0].code;
            try { localStorage.setItem("cr_transport_target_system", fallback); } catch {}
            return fallback;
          });
        }
      })
      .catch(() => {});
  }, [authUser?.id, authUser?.permissions.join(",")]);

  useEffect(() => {
    const handleTabChange = (e: Event) => {
      const customEvent = e as CustomEvent<{ mode: string; activeTab: string }>;
      if (customEvent.detail) {
        if (customEvent.detail.mode === "master-data") {
          setMasterDataTab(customEvent.detail.activeTab);
        } else if (customEvent.detail.mode === "settings") {
          setSettingsTab(customEvent.detail.activeTab);
        }
      }
    };
    const handleScopeChange = (e: Event) => {
      const customEvent = e as CustomEvent<"current" | "archived">;
      if (customEvent.detail) {
        setUserMgmtScope(customEvent.detail);
      }
    };
    window.addEventListener("master-data-tab-changed", handleTabChange);
    window.addEventListener("user-management-scope-changed", handleScopeChange);
    return () => {
      window.removeEventListener("master-data-tab-changed", handleTabChange);
      window.removeEventListener("user-management-scope-changed", handleScopeChange);
    };
  }, []);

  async function load(nextFilters = filters) {
    setError("");
    try {
      await Promise.all([
        can(authUser, "dashboard.view") ? loadDashboardData() : Promise.resolve(),
        can(authUser, "transport.view") ? loadReport(nextFilters) : Promise.resolve()
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    subtitle: string;
    type?: ModalType;
    body?: ReactNode;
    confirmText?: string;
    cancelText?: string;
    confirmLoading?: boolean;
    onConfirm: () => void | Promise<void>;
  }>({
    isOpen: false,
    title: "",
    subtitle: "",
    onConfirm: () => {}
  });

  const [metricModal, setMetricModal] = useState<{
    isOpen: boolean;
    title: string;
    kind: "cr" | "issue";
    filters: CrFilters | IssueFilters;
  }>({
    isOpen: false,
    title: "",
    kind: "cr",
    filters: {}
  });

  const [metricModalData, setMetricModalData] = useState<{
    crs: CrRequest[];
    issues: IssueRow[];
    total: number;
    loading: boolean;
    search: string;
  }>({
    crs: [],
    issues: [],
    total: 0,
    loading: false,
    search: ""
  });

  const openMetricPopup = (title: string, kind: "cr" | "issue", filters: CrFilters | IssueFilters) => {
    setMetricModal({ isOpen: true, title, kind, filters });
    setMetricModalData({ crs: [], issues: [], total: 0, loading: true, search: "" });
    if (kind === "cr") {
      fetchCrList({ ...(filters as CrFilters), pageSize: 100 })
        .then((res) => setMetricModalData({ crs: res.rows, issues: [], total: res.total, loading: false, search: "" }))
        .catch(() => setMetricModalData({ crs: [], issues: [], total: 0, loading: false, search: "" }));
    } else {
      fetchIssueList({ ...(filters as IssueFilters), pageSize: 100 })
        .then((res) => setMetricModalData({ crs: [], issues: res.rows, total: res.total, loading: false, search: "" }))
        .catch(() => setMetricModalData({ crs: [], issues: [], total: 0, loading: false, search: "" }));
    }
  };

  async function runSync() {
    const period = resolveMonthPeriod(syncFromPeriod, syncToPeriod);
    const options = { ...syncOptions, systemCodes: syncSystems, syncMode, lookbackDays, ...period };
    const periodText = syncMode === "incremental"
      ? `incremental with ${lookbackDays} day lookback`
      : `period ${options.fromDate} to ${options.toDate}`;

    setConfirmModal({
      isOpen: true,
      title: "Sync SAP CR Data",
      subtitle: `Sync CR ${syncSystems.join(", ")} (${periodText})? Data will be retrieved from SAP and updated in PostgreSQL cache.`,
      type: "primary",
      confirmText: "Sync Now",
      cancelText: "Cancel",
      onConfirm: async () => {
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        setLoading(true);
        setSyncResult(null);
        setRunningSyncSystems(syncSystems);
        setError("");
        showToast("success", "Sync started...");
        try {
          const result = await syncCr(options);
          setSyncResult(result);
          if (!result.ok) {
            showToast("error", result.message || "Sync CR failed for all selected systems.");
            return;
          }
          const confirmedTargets = result.lifecycleResults?.filter((item) => item.evidenceSource === "confirmed").length || 0;
          const orphanText = result.orphanImportsFound
            ? `, orphan recovered ${result.orphanImportsRecovered || 0}/${result.orphanImportsFound}`
            : "";
          showToast("success", `Sync completed: ${result.requestCount} request(s), lifecycle checked for ${confirmedTargets} target(s)${orphanText}.`);
          const resetFilters = { ...filters, page: 1 };
          setFilters(resetFilters);
          setDraftFilters(resetFilters);
          await load(resetFilters);
          await loadIssues(issueFilters);
          if (selected) {
            const key = parseRequestKey(selected);
            await fetchCrDetail(key.trkorr, key.sapSystemCode).then(setDetail);
          }
          if (selectedIssueId) {
            await fetchIssueDetail(selectedIssueId).then(setIssueDetail);
          }
          setSyncRefreshToken((current) => current + 1);
          setReleaseRefreshToken((current) => nextReleaseRefreshToken(current, view, true));
        } catch (err) {
          showToast("error", err instanceof Error ? err.message : String(err));
        } finally {
          setLoading(false);
          setRunningSyncSystems([]);
        }
      }
    });
  }

  function openReportFromTrend(status: string, monthStart: string) {
    if (!navigateTo("report")) return;
    const fromDate = monthStart;
    const toDate = endOfMonth(monthStart);
    const nextFilters = { ...filters, sapSystemCode: "DEV", status, fromDate, toDate, page: 1, pageSize: pagination.pageSize };
    setFilters(nextFilters);
    setDraftFilters(nextFilters);
    loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }

  function openIssueFromTrend(status: string, monthStart: string) {
    if (!navigateTo("issue-display")) return;
    const fromDate = monthStart;
    const toDate = endOfMonth(monthStart);
    const nextFilters = { ...issueFilters, status, fromDate, toDate, page: 1, pageSize: issuePagination.pageSize };
    setIssueFilters(nextFilters);
    setDraftIssueFilters(nextFilters);
    loadIssues(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }

  function openReportFromCrLink(link: { sap_system_code?: string; trkorr: string }) {
    if (!navigateTo("report")) return;
    const sapSystemCode = link.sap_system_code || "DEV";
    const nextFilters = {
      ...filters,
      sapSystemCode,
      status: "all",
      lifecycleStatus: "all",
      q: link.trkorr,
      page: 1,
      pageSize: pagination.pageSize
    };
    setSelected(`${sapSystemCode}:${link.trkorr}`);
    setFilters(nextFilters);
    setDraftFilters(nextFilters);
    loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }

  function openIssueFromCrLink(link: { issue_id?: number | null }) {
    if (!link.issue_id) return;
    const issueId = Number(link.issue_id);
    if (!navigateTo("issue-display")) return;
    setExpandedSidebarGroup("issue");
    setSelectedIssueId(issueId);
    fetchIssueDetail(issueId).then(setIssueDetail).catch((err) => setError(err instanceof Error ? err.message : String(err)));
    loadIssues(issueFilters, { preserveSelection: true }).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }

  function openProject(project: ProjectReference) {
    if (!navigateTo("project-report")) return;
    setSelected("");
    setSelectedIssueId(null);
    setExpandedSidebarGroup("project");
    setProjectStatus("all");
    setProjectSearch(project.key);
  }

  async function openIssueFromProjectLink(issueId: number) {
    if (!navigateTo("issue-display")) return;
    setExpandedSidebarGroup("issue");
    setSelectedIssueId(issueId);
    try {
      await Promise.all([
        fetchIssueDetail(issueId).then(setIssueDetail),
        loadIssues(issueFilters, { preserveSelection: true })
      ]);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    }
  }

  function openIncompleteIssueFromProject(issueId: number, item: IncompleteItem) {
    if (!navigateTo("issue-change")) return;
    setExpandedSidebarGroup("issue");
    setChangeIssueInitialId(issueId);
    setChangeIssueInitialAction("");
    setChangeIssueInitialItem(item);
  }

  async function openProjectEditor(projectId: number) {
    setError("");
    try {
      const project = await fetchProjectDetail(projectId);
      setProjectEditorDetail(project);
      setProjectFormDirty(false);
      if (canOpenView(authUser, "project-change")) setView("project-change");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function navigateTo(nextView: View) {
    if (!canOpenView(authUser, nextView)) return false;
    if (nextView === view && nextView !== "issue-create" && nextView !== "issue-change") return true;
    const commitViewNavigation = () => {
      setIssuePageRefreshToken((current) => nextIssuePageRefreshToken(current, nextView));
      setView(nextView);
    };
    const crTransportWarning = getCrTransportLeaveWarning(
      view,
      crTransportCreateIncomplete,
      crTransportReleaseIncomplete
    );
    if (crTransportWarning) {
      setConfirmModal({
        isOpen: true,
        title: crTransportWarning.title,
        subtitle: crTransportWarning.subtitle,
        type: "warning",
        confirmText: "Leave Page",
        cancelText: "Continue Process",
        onConfirm: () => {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          setCrTransportCreateIncomplete(false);
          setCrTransportReleaseIncomplete(false);
          setIssueFormDirty(false);
          setProjectFormDirty(false);
          commitViewNavigation();
        }
      });
      return false;
    }
    if ((view === "issue-create" || view === "issue-change") && issueFormDirty) {
      setConfirmModal({
        isOpen: true,
        title: "Unsaved Changes",
        subtitle: "Unsaved Issue changes will be lost. Do you want to proceed?",
        type: "warning",
        confirmText: "Proceed",
        cancelText: "Keep Editing",
        onConfirm: () => {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          setIssueFormDirty(false);
          setProjectFormDirty(false);
          commitViewNavigation();
        }
      });
      return false;
    }
    if ((view === "project-create" || view === "project-change") && projectFormDirty) {
      setConfirmModal({
        isOpen: true,
        title: "Unsaved Changes",
        subtitle: "Unsaved Project changes will be lost. Do you want to proceed?",
        type: "warning",
        confirmText: "Proceed",
        cancelText: "Keep Editing",
        onConfirm: () => {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          setIssueFormDirty(false);
          setProjectFormDirty(false);
          commitViewNavigation();
        }
      });
      return false;
    }
    setIssueFormDirty(false);
    setProjectFormDirty(false);
    commitViewNavigation();
    return true;
  }

  function showToast(type: "success" | "error", message: string) {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 4500);
  }

  useEffect(() => { if (authUser) void load(); }, [authUser?.id]);

  useEffect(() => {
    if (view !== "dashboard" || !can(authUser, "dashboard.view")) return;
    if (dashboardViewEffectMountedRef.current) {
      loadDashboardData().catch((err) => setError(err instanceof Error ? err.message : String(err)));
    } else {
      dashboardViewEffectMountedRef.current = true;
    }
    const interval = window.setInterval(() => {
      loadDashboardData().catch((err) => setError(err instanceof Error ? err.message : String(err)));
    }, DASHBOARD_DB_REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [view, trendFilters.fromPeriod, trendFilters.toPeriod, authUser?.permissions.join(",")]);

  useEffect(() => {
    if (view !== "report" || !can(authUser, "transport.view")) return;
    return startReportDbRefresh(() => {
      loadReport(filters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
      if (selected) {
        const key = parseRequestKey(selected);
        fetchCrDetail(key.trkorr, key.sapSystemCode).then(setDetail).catch((err) => setError(err.message));
      }
    }, REPORT_DB_REFRESH_MS);
  }, [view, filters, selected, authUser?.permissions.join(",")]);

  useEffect(() => {
    if (view !== "issue-display") return;
    const interval = window.setInterval(() => {
      loadIssues(issueFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
      if (selectedIssueId) {
        fetchIssueDetail(selectedIssueId).then(setIssueDetail).catch((err) => setError(err.message));
      }
    }, REPORT_DB_REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [view, issueFilters, selectedIssueId]);

  useEffect(() => {
    if (view !== "issue-create") {
      setCreateCounterModule("");
      setShowCreateModuleModal(false);
      return;
    }
    const userModules = authUser?.oidcModules || [];
    if (!createCounterModule) {
      if (issueCreateMode === "new" && userModules.length > 1) {
        setShowCreateModuleModal(true);
        fetchNextIssueNumber(userModules[0]).then((res) => setNextIssueNo(res.issueNo)).catch(() => setNextIssueNo(null));
      } else {
        const autoModule = userModules[0] || "ABAP";
        setCreateCounterModule(autoModule);
        fetchNextIssueNumber(autoModule).then((res) => setNextIssueNo(res.issueNo)).catch(() => setNextIssueNo(null));
      }
    } else {
      fetchNextIssueNumber(createCounterModule).then((res) => setNextIssueNo(res.issueNo)).catch(() => setNextIssueNo(null));
    }
  }, [view, issuePageRefreshToken, issueCreateMode, createCounterModule, authUser?.oidcModules]);

  useEffect(() => {
    if (!showBaseIssueModal) return;
    setLoadingBaseIssueCandidates(true);
    const timer = setTimeout(() => {
      fetchIssueList({ q: baseIssueSearch.trim() || undefined, pageSize: 15 })
        .then((res) => {
          setBaseIssueCandidates(res.rows);
          setLoadingBaseIssueCandidates(false);
        })
        .catch(() => {
          setBaseIssueCandidates([]);
          setLoadingBaseIssueCandidates(false);
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [baseIssueSearch, showBaseIssueModal]);

  async function selectTopBaseIssue(issue: IssueRow) {
    setSelectedBaseIssue(issue);
    setShowBaseIssueModal(false);
    try {
      const res = await fetchNextSubIssueNumber(issue.issue_no);
      setNextSubIssueNo(res.subIssueNo);
    } catch {
      setNextSubIssueNo("01");
    }
  }

  useEffect(() => {
    const enabledCodes = systems.filter((system) => system.enabled).map((system) => system.code);
    if (enabledCodes.length && syncSystems.length === 0) setSyncSystems(enabledCodes);
  }, [systems, syncSystems.length]);

  useEffect(() => {
    if (!syncResult || loading) return;
    const timeout = window.setTimeout(() => setSyncResult(null), SYNC_RESULT_VISIBLE_MS);
    return () => window.clearTimeout(timeout);
  }, [syncResult, loading]);

  useEffect(() => {
    if (view !== "report") return;
    const queryChanged = (draftFilters.q?.trim() || "") !== (filters.q?.trim() || "");
    const nextFilters = {
      ...filters,
      status: draftFilters.status || "all",
      owner: draftFilters.owner?.trim() || undefined,
      moduleCode: draftFilters.moduleCode || undefined,
      lifecycleStatus: draftFilters.lifecycleStatus || "all",
      q: draftFilters.q?.trim() || undefined,
      fromDate: draftFilters.fromDate || undefined,
      toDate: draftFilters.toDate || undefined,
      page: 1,
      pageSize: pagination.pageSize
    };
    if (reportFilterKey(nextFilters) === reportFilterKey(filters)) return;

    const timeout = window.setTimeout(() => {
      setFilters(nextFilters);
      setDraftFilters((current) => ({ ...current, page: 1, pageSize: pagination.pageSize }));
      loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
    }, queryChanged ? 450 : 80);

    return () => window.clearTimeout(timeout);
  }, [draftFilters.status, draftFilters.lifecycleStatus, draftFilters.owner, draftFilters.moduleCode, draftFilters.q, draftFilters.fromDate, draftFilters.toDate, view, pagination.pageSize]);

  useEffect(() => {
    if (view !== "issue-display") return;
    const queryChanged = (draftIssueFilters.q?.trim() || "") !== (issueFilters.q?.trim() || "");
    const nextFilters = {
      ...issueFilters,
      status: draftIssueFilters.status || "all",
      q: draftIssueFilters.q?.trim() || undefined,
      requester: draftIssueFilters.requester?.trim() || undefined,
      abaper: draftIssueFilters.abaper?.trim() || undefined,
      cr: draftIssueFilters.cr?.trim() || undefined,
      glpi: draftIssueFilters.glpi?.trim() || undefined,
      project: draftIssueFilters.project || undefined,
      crHelpdesk: draftIssueFilters.crHelpdesk?.trim() || undefined,
      moduleGroup: draftIssueFilters.moduleGroup,
      moduleIds: draftIssueFilters.moduleIds,
      moduleAssignment: draftIssueFilters.moduleAssignment,
      fromDate: draftIssueFilters.fromDate || undefined,
      toDate: draftIssueFilters.toDate || undefined,
      page: 1,
      pageSize: issuePagination.pageSize
    };
    if (issueFilterKey(nextFilters) === issueFilterKey(issueFilters)) return;

    const timeout = window.setTimeout(() => {
      setIssueFilters(nextFilters);
      setDraftIssueFilters((current) => ({ ...current, page: 1, pageSize: issuePagination.pageSize }));
      loadIssues(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
    }, queryChanged ? 450 : 80);

    return () => window.clearTimeout(timeout);
  }, [draftIssueFilters.status, draftIssueFilters.q, draftIssueFilters.requester, draftIssueFilters.abaper, draftIssueFilters.cr, draftIssueFilters.glpi, draftIssueFilters.crHelpdesk, draftIssueFilters.fromDate, draftIssueFilters.toDate, draftIssueFilters.moduleGroup, draftIssueFilters.moduleIds, draftIssueFilters.moduleAssignment, draftIssueFilters.project, view, issuePagination.pageSize]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      setLoadingDetail(false);
      return;
    }
    setDetail(null);
    setLoadingDetail(true);
    const key = parseRequestKey(selected);
    fetchCrDetail(key.trkorr, key.sapSystemCode)
      .then((res) => {
        setDetail(res);
        setLoadingDetail(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoadingDetail(false);
      });
  }, [selected]);

  useEffect(() => {
    if (!selectedIssueId) {
      setIssueDetail(null);
      setLoadingIssueDetail(false);
      return;
    }
    setIssueDetail(null);
    setLoadingIssueDetail(true);
    fetchIssueDetail(selectedIssueId)
      .then((res) => {
        setIssueDetail(res);
        setLoadingIssueDetail(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoadingIssueDetail(false);
      });
  }, [selectedIssueId]);

  const selectedRequest = useMemo(() => requests.find((request) => requestKey(request) === selected), [requests, selected]);

  if (authLoading) return <AppLoadingScreen />;
  if (!authUser) return <LoginScreen onLogin={(user) => { setAuthUser(user); window.location.reload(); }} />;
  if (authUser.mustChangePassword) return <ChangePasswordScreen onDone={() => window.location.reload()} />;
  if (!firstAccessibleView(authUser)) return <div className="auth-screen"><div className="auth-panel"><h1>Access limited</h1><p>No features are assigned to your account. Contact an administrator for access.</p><button onClick={() => { void logout().finally(() => window.location.reload()); }}>Logout</button><button onClick={() => setShowLimitedPassword(true)}>Change password</button>{showLimitedPassword ? <LimitedPasswordForm /> : null}</div></div>;

  if (!canOpenView(authUser, view)) return <AppLoadingScreen />;

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Database size={22} />
          <span>CR Management System</span>
        </div>
        <div className="sidebar-nav">
        {can(authUser, "dashboard.view") ? <button className={view === "dashboard" ? "active" : ""} onClick={() => { setExpandedSidebarGroup(null); navigateTo("dashboard"); }}>
          <BarChart3 size={18} /> Dashboard
        </button> : null}
        {(can(authUser, "transport.view") || can(authUser, "transport.create") || can(authUser, "transport.release")) ? <div className={`sidebar-group ${view === "report" || view === "cr-transport-create" || view === "cr-transport-release" ? "active" : ""}`}>
          <button
            className={view === "report" || view === "cr-transport-create" || view === "cr-transport-release" ? "active" : ""}
            onClick={() => {
              setExpandedSidebarGroup(prev => nextExpandedSidebarGroup(prev, "cr-transport"));
              navigateTo("report");
            }}
          >
            <FileSearch size={18} /> CR Transport
          </button>
          {expandedSidebarGroup === "cr-transport" ? <div className="sidebar-submenu">
            {can(authUser, "transport.view") ? <button className={view === "report" ? "active" : ""} onClick={() => navigateTo("report")}><FileSearch size={15} /> Report</button> : null}
            {can(authUser, "transport.create") ? <button className={view === "cr-transport-create" ? "active" : ""} onClick={() => navigateTo("cr-transport-create")}><Plus size={15} /> Create</button> : null}
            {can(authUser, "transport.release") ? <button className={view === "cr-transport-release" ? "active" : ""} onClick={() => navigateTo("cr-transport-release")}><Unlock size={15} /> Release</button> : null}
          </div> : null}
        </div> : null}
        {(can(authUser, "issue.view") || can(authUser, "issue.create")) ? <div className={`sidebar-group ${view.startsWith("issue-") ? "active" : ""}`}>
          <button className={view.startsWith("issue-") ? "active" : ""} onClick={() => {
            setExpandedSidebarGroup(prev => nextExpandedSidebarGroup(prev, "issue"));
            setChangeIssueInitialId(null);
            setChangeIssueInitialAction("");
            setChangeIssueInitialItem(null);
            if (navigateTo("issue-display")) {
              loadIssues(issueFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
            }
          }}>
            <ClipboardList size={18} /> Issue
          </button>
          {expandedSidebarGroup === "issue" ? (
            <div className="sidebar-submenu">
              <button className={view === "issue-display" ? "active" : ""} onClick={() => {
                setChangeIssueInitialId(null);
                setChangeIssueInitialAction("");
                setChangeIssueInitialItem(null);
                if (!navigateTo("issue-display")) return;
                loadIssues(issueFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
              }}>
                <FileSearch size={15} /> Report
              </button>
              {can(authUser, "issue.create") ? <button className={view === "issue-create" ? "active" : ""} onClick={() => {
                setChangeIssueInitialId(null);
                setChangeIssueInitialAction("");
                setChangeIssueInitialItem(null);
                navigateTo("issue-create");
              }}><Plus size={15} /> Create</button> : null}
              {view === "issue-change" ? (
                <button className="active" onClick={() => {}}>
                  <PencilLine size={15} /> Change
                </button>
              ) : null}
            </div>
          ) : null}
        </div> : null}
        {PROJECTS_ENABLED && can(authUser, "project.view") ? <div className={`sidebar-group ${view.startsWith("project-") ? "active" : ""}`}>
          <button className={view.startsWith("project-") ? "active" : ""} onClick={() => {
            setExpandedSidebarGroup(prev => nextExpandedSidebarGroup(prev, "project"));
            setProjectEditorDetail(null);
            navigateTo("project-report");
          }}>
            <FolderKanban size={18} /> Project
          </button>
          {expandedSidebarGroup === "project" ? (
            <div className="sidebar-submenu">
              <button className={view === "project-report" ? "active" : ""} onClick={() => navigateTo("project-report")}><FileSearch size={15} /> Report</button>
              {can(authUser, "project.create") ? <button className={view === "project-create" ? "active" : ""} onClick={() => {
                setProjectEditorDetail(null);
                navigateTo("project-create");
              }}><Plus size={15} /> Create</button> : null}
              {view === "project-change" ? (
                <button className="active" onClick={() => {}}>
                  <PencilLine size={15} /> Change
                </button>
              ) : null}
            </div>
          ) : null}
        </div> : null}
        {can(authUser, "master_data.view") ? (
          <div className={`sidebar-group ${view === "master-data" ? "active" : ""}`}>
            <button className={view === "master-data" ? "active" : ""} onClick={() => { setExpandedSidebarGroup(null); navigateTo("master-data"); }}>
              <Database size={18} /> Master Data
            </button>
          </div>
        ) : null}
        {canOpenView(authUser, "settings") ? <div className={`sidebar-group ${view === "settings" ? "active" : ""}`}>
          <button className={view === "settings" ? "active" : ""} onClick={() => { setExpandedSidebarGroup(null); navigateTo("settings"); }}>
            <Sliders size={18} /> Settings
          </button>
        </div> : null}
        {can(authUser, "audit.view") ? <div className={`sidebar-group ${view === "audit-log" ? "active" : ""}`}>
          <button className={view === "audit-log" ? "active" : ""} onClick={() => { setExpandedSidebarGroup(null); navigateTo("audit-log"); }}>
            <ShieldCheck size={18} /> Audit Log
          </button>
        </div> : null}
        {can(authUser, "mcp.access") ? <div className={`sidebar-group ${view === "mcp-access" ? "active" : ""}`}>
          <button className={view === "mcp-access" ? "active" : ""} onClick={() => { setExpandedSidebarGroup(null); navigateTo("mcp-access"); }}>
            <KeyRound size={18} /> MCP Access
          </button>
        </div> : null}
        {USER_MANAGEMENT_ENABLED && can(authUser, "users.view") ? (
          <button className={view === "user-management" ? "active" : ""} onClick={() => { setExpandedSidebarGroup(null); navigateTo("user-management"); }}>
            <Users size={18} /> User Management
          </button>
        ) : null}
        </div>
        <div className="sidebar-footer">
          <button className="sidebar-theme-toggle" type="button" onClick={toggleTheme}>
            {theme === "dark" ? <Sun size={16} color="#fbbf24" /> : <Moon size={16} color="#cbd5e1" />}
            <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
          </button>
          <div className="sidebar-session">
            <span className="sidebar-user" title={authUser.email || authUser.username}>
              {authUser.displayName || authUser.username}
            </span>
            {authUser.oidcPosition ? (
              <span
                className="sidebar-user-position"
                style={{
                  display: "inline-block",
                  width: "fit-content",
                  maxWidth: "100%",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  padding: "1px 6px",
                  borderRadius: "4px",
                  background: "rgba(255, 255, 255, 0.12)",
                  color: "#e2e8f0",
                  fontSize: "10.5px",
                  fontWeight: 600
                }}
                title={authUser.department ? `${authUser.oidcPosition} · ${authUser.department}` : authUser.oidcPosition}
              >
                {authUser.oidcPosition}
              </span>
            ) : null}
            <small>Last login: {authUser.lastLoginAt ? formatDateTime(authUser.lastLoginAt) : "First session"}</small>
          </div>
          <button
            className="logout-button"
            type="button"
            onClick={() => {
              setConfirmModal({
                isOpen: true,
                title: "Sign Out Confirmation",
                subtitle: "Are you sure you want to sign out of CR Management System?",
                type: "warning",
                confirmText: "Yes, Sign Out",
                cancelText: "Cancel",
                onConfirm: async () => {
                  setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                  try {
                    await logout();
                  } finally {
                    window.location.reload();
                  }
                }
              });
            }}
          >
            <LogOut size={16} /> Logout
          </button>
        </div>
      </aside>

      <section className="workspace" ref={workspaceRef}>
        <header className={`topbar report-topbar ${view === "report" || view === "issue-display" ? "report-layout-b" : ""}`}>
          <div className="page-identity">
            <h1>{VIEW_META[view].title}</h1>
            <p className="page-description">{VIEW_META[view].description}</p>
            {view === "dashboard" ? (
              <div className="header-sync">
                <CheckCircle2 size={15} />
                <span>
                  Last successful sync:{" "}
                  {dashboard?.lastSuccessfulSync ? formatDateTime(dashboard.lastSuccessfulSync.finished_at || dashboard.lastSuccessfulSync.started_at) : "No successful sync"}
                </span>
              </div>
            ) : null}
          </div>
          {view === "user-management" && can(authUser, "users.manage") ? (
            <div className="topbar-action-slot" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div style={{ display: "flex", gap: "4px", background: "var(--color-bg-subtle, #f1f5f9)", padding: "4px", borderRadius: "8px", border: "1px solid var(--color-border, #e2e8f0)" }}>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("set-user-management-scope", { detail: "current" }))}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "6px",
                    border: "none",
                    background: userMgmtScope === "current" ? "var(--color-primary, #0f766e)" : "transparent",
                    color: userMgmtScope === "current" ? "#ffffff" : "var(--color-text-muted)",
                    fontWeight: userMgmtScope === "current" ? "700" : "500",
                    fontSize: "0.85rem",
                    cursor: "pointer"
                  }}
                >
                  Users
                </button>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("set-user-management-scope", { detail: "archived" }))}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "6px",
                    border: "none",
                    background: userMgmtScope === "archived" ? "var(--color-primary, #0f766e)" : "transparent",
                    color: userMgmtScope === "archived" ? "#ffffff" : "var(--color-text-muted)",
                    fontWeight: userMgmtScope === "archived" ? "700" : "500",
                    fontSize: "0.85rem",
                    cursor: "pointer"
                  }}
                >
                  Archived Users
                </button>
              </div>
              {!oidcEnabled ? (
                <button
                  type="button"
                  className="primary sync-button"
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "#0f766e", border: "none", color: "#ffffff", padding: "8px 18px", borderRadius: "8px", fontWeight: "600", cursor: "pointer", fontSize: "0.875rem" }}
                  onClick={() => window.dispatchEvent(new CustomEvent("trigger-create-user"))}
                >
                  <Plus size={16} /> <span>Create User</span>
                </button>
              ) : null}
            </div>
          ) : view === "audit-log" ? (
            <div className="topbar-action-slot" style={{ display: "flex", alignItems: "center" }}>
              <button
                type="button"
                className="secondary"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 16px", borderRadius: "8px" }}
                onClick={() => window.dispatchEvent(new CustomEvent("trigger-refresh-audit-log"))}
              >
                <RefreshCw size={14} /> <span>Refresh</span>
              </button>
            </div>
          ) : view === "master-data" ? (
            <div className="topbar-action-slot" style={{ display: "flex", gap: "6px", background: "var(--color-bg-subtle, #f1f5f9)", padding: "4px", borderRadius: "8px", border: "1px solid var(--color-border, #e2e8f0)" }}>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("set-master-data-tab", { detail: "people" }))}
                style={{
                  padding: "6px 14px",
                  borderRadius: "6px",
                  border: "none",
                  background: masterDataTab === "people" ? "var(--color-primary, #0f766e)" : "transparent",
                  color: masterDataTab === "people" ? "#ffffff" : "var(--color-text-muted)",
                  fontWeight: masterDataTab === "people" ? "700" : "500",
                  fontSize: "0.85rem",
                  cursor: "pointer"
                }}
              >
                People Roles
              </button>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("set-master-data-tab", { detail: "group_emails" }))}
                style={{
                  padding: "6px 14px",
                  borderRadius: "6px",
                  border: "none",
                  background: masterDataTab === "group_emails" ? "var(--color-primary, #0f766e)" : "transparent",
                  color: masterDataTab === "group_emails" ? "#ffffff" : "var(--color-text-muted)",
                  fontWeight: masterDataTab === "group_emails" ? "700" : "500",
                  fontSize: "0.85rem",
                  cursor: "pointer"
                }}
              >
                Group Emails
              </button>
              <button type="button" className="module-tab-button" aria-pressed={masterDataTab === "modules"} onClick={() => window.dispatchEvent(new CustomEvent("set-master-data-tab", { detail: "modules" }))}>Modules</button>
            </div>
          ) : view === "settings" ? (
            <div className="topbar-action-slot" style={{ display: "flex", gap: "6px", background: "var(--color-bg-subtle, #f1f5f9)", padding: "4px", borderRadius: "8px", border: "1px solid var(--color-border, #e2e8f0)" }}>
              {(can(authUser, "settings.target_systems") || can(authUser, "settings.general") || can(authUser, "settings.ai") || can(authUser, "settings.templates")) && (
                <>
                  {can(authUser, "settings.target_systems") ? <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("set-settings-tab", { detail: "sap_systems" }))}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "6px",
                      border: "none",
                      background: settingsTab === "sap_systems" ? "var(--color-primary, #0f766e)" : "transparent",
                      color: settingsTab === "sap_systems" ? "#ffffff" : "var(--color-text-muted)",
                      fontWeight: settingsTab === "sap_systems" ? "700" : "500",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    Target Systems
                  </button> : null}
                  {can(authUser, "settings.general") || can(authUser, "settings.ai") || can(authUser, "settings.templates") ? <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("set-settings-tab", { detail: "general_settings" }))}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "6px",
                      border: "none",
                      background: settingsTab === "general_settings" ? "var(--color-primary, #0f766e)" : "transparent",
                      color: settingsTab === "general_settings" ? "#ffffff" : "var(--color-text-muted)",
                      fontWeight: settingsTab === "general_settings" ? "700" : "500",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    General Settings
                  </button> : null}
                  {can(authUser, "settings.ai") ? <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("set-settings-tab", { detail: "ai_instructions" }))}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "6px",
                      border: "none",
                      background: settingsTab === "ai_instructions" ? "var(--color-primary, #0f766e)" : "transparent",
                      color: settingsTab === "ai_instructions" ? "#ffffff" : "var(--color-text-muted)",
                      fontWeight: settingsTab === "ai_instructions" ? "700" : "500",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    AI Instructions
                  </button> : null}
                </>
              )}
              {can(authUser, "settings.appearance") ? <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("set-settings-tab", { detail: "appearance" }))}
                style={{
                  padding: "6px 14px",
                  borderRadius: "6px",
                  border: "none",
                  background: settingsTab === "appearance" ? "var(--color-primary, #0f766e)" : "transparent",
                  color: settingsTab === "appearance" ? "#ffffff" : "var(--color-text-muted)",
                  fontWeight: settingsTab === "appearance" ? "700" : "500",
                  fontSize: "0.85rem",
                  cursor: "pointer"
                }}
              >
                Appearance
              </button> : null}
            </div>
          ) : view === "dashboard" ? (
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              {/* Source Systems Checkboxes */}
              <div style={{ display: "flex", alignItems: "center", gap: "4px", background: "var(--color-bg-elevated, #ffffff)", padding: "3px 6px", borderRadius: "8px", border: "1px solid var(--color-border, #cbd5e1)", height: "34px", boxSizing: "border-box" }}>
                {systems.map((system) => (
                  <label
                    key={system.code}
                    className={`system-check-label ${syncSystems.includes(system.code) ? "is-checked" : ""}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      fontSize: "0.78rem",
                      fontWeight: "600",
                      cursor: system.enabled ? "pointer" : "not-allowed",
                      opacity: system.enabled ? 1 : 0.5
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={syncSystems.includes(system.code)}
                      disabled={!system.enabled}
                      onChange={() => setSyncSystems(toggleSystem(syncSystems, system.code))}
                      style={{ accentColor: "#0f766e", margin: 0 }}
                    />
                    {system.code}
                  </label>
                ))}
              </div>

              {/* Sync Mode Dropdown */}
              <select
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value as "incremental" | "full_period")}
                style={{
                  padding: "4px 8px",
                  borderRadius: "8px",
                  border: "1px solid var(--color-border, #cbd5e1)",
                  background: "var(--color-bg-elevated, #ffffff)",
                  color: "var(--color-text, #111827)",
                  fontSize: "0.825rem",
                  fontWeight: "600",
                  height: "34px",
                  boxSizing: "border-box"
                }}
              >
                <option value="incremental">Incremental Sync</option>
                <option value="full_period">Full Period Sync</option>
              </select>

              {/* Lookback Days or Period Inputs */}
              {syncMode === "incremental" ? (
                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "var(--color-bg-elevated, #ffffff)", padding: "0 8px", borderRadius: "8px", border: "1px solid var(--color-border, #cbd5e1)", height: "34px", boxSizing: "border-box" }}>
                  <span style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>Days:</span>
                  <input
                    type="number"
                    min="0"
                    max="30"
                    value={lookbackDays}
                    onChange={(e) => setLookbackDays(Number(e.target.value || 0))}
                    style={{
                      width: "48px",
                      padding: "2px 4px",
                      border: "none",
                      background: "transparent",
                      fontSize: "0.825rem",
                      fontWeight: "700",
                      color: "#0f766e"
                    }}
                  />
                </div>
              ) : (
                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <input
                    type="month"
                    value={syncFromPeriod}
                    onChange={(e) => setSyncFromPeriod(e.target.value)}
                    style={{ padding: "4px 6px", borderRadius: "8px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem", height: "34px", boxSizing: "border-box" }}
                  />
                  <span style={{ fontSize: "0.75rem", color: "#64748b" }}>to</span>
                  <input
                    type="month"
                    value={syncToPeriod}
                    onChange={(e) => setSyncToPeriod(e.target.value)}
                    style={{ padding: "4px 6px", borderRadius: "8px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem", height: "34px", boxSizing: "border-box" }}
                  />
                </div>
              )}

              {/* Primary Action Button: Sync CR */}
              <button
                type="button"
                className="primary sync-button"
                disabled={!can(authUser, "transport.sync") || loading || syncSystems.length === 0}
                onClick={() => runSync()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  background: "#0f766e",
                  border: "none",
                  color: "#ffffff",
                  padding: "6px 14px",
                  borderRadius: "8px",
                  fontWeight: "600",
                  cursor: loading || syncSystems.length === 0 ? "not-allowed" : "pointer",
                  fontSize: "0.825rem",
                  height: "34px",
                  boxSizing: "border-box"
                }}
              >
                <RefreshCw size={15} className={loading ? "spinner" : ""} />
                <span>{loading ? "Syncing..." : "Sync CR"}</span>
              </button>
            </div>
          ) : view === "cr-transport-create" || view === "cr-transport-release" ? (
            <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              {/* Target System Dropdown to the left of Sync CR button */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "0.825rem", color: "var(--color-text-muted, #64748b)", fontWeight: "600", whiteSpace: "nowrap" }}>Target System</span>
                <select
                  value={crTargetSystem}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCrTargetSystem(val);
                    try { localStorage.setItem("cr_transport_target_system", val); } catch {}
                  }}
                  style={{
                    padding: "4px 10px",
                    borderRadius: "8px",
                    border: "1px solid var(--color-border, #cbd5e1)",
                    background: "var(--color-bg, #ffffff)",
                    color: "var(--color-text, #1e293b)",
                    fontSize: "0.825rem",
                    fontWeight: "600",
                    height: "36px",
                    boxSizing: "border-box",
                    cursor: "pointer"
                  }}
                >
                  {sapSystems.length > 0 ? (
                    sapSystems.map((sys) => (
                      <option key={sys.id || sys.code} value={sys.code}>
                        {transportSystemOptionLabel(sys.code, sys.description)}
                      </option>
                    ))
                  ) : (
                    TRANSPORT_TARGETS.map((target) => (
                      <option key={target.code} value={target.code}>
                        {target.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Sync CR Popover Button */}
              <div
                className="sync-cr-popover-wrapper"
                style={{ position: "relative", display: "inline-block" }}
              >
                <button
                  type="button"
                  className="primary sync-button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    background: "#0f766e",
                    border: "none",
                    color: "#ffffff",
                    padding: "8px 18px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    height: "36px"
                  }}
                  onClick={() => setSyncPopoverOpen((prev) => !prev)}
                >
                  <RefreshCw size={16} className={loading ? "spinner" : ""} />
                  <span>{loading ? "Syncing CR..." : "Sync CR"}</span>
                  <ChevronDown size={14} style={{ opacity: 0.8, transform: syncPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {syncPopoverOpen ? (
                  <div
                    className="sync-cr-popover-menu"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "280px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "12px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.18)",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border, #cbd5e1)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.825rem", fontWeight: "700", color: "var(--color-text, #1e293b)" }}>Sync CR Options</span>
                      <span style={{ fontSize: "0.725rem", color: "var(--color-text-muted, #64748b)" }}>Config & Action</span>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>Target System(s)</label>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {systems.map((system) => (
                          <label
                            key={system.code}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "4px 8px",
                              borderRadius: "6px",
                              border: "1px solid var(--color-border, #cbd5e1)",
                              background: syncSystems.includes(system.code) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                              color: syncSystems.includes(system.code) ? "#0f766e" : "var(--color-text, #334155)",
                              fontSize: "0.75rem",
                              fontWeight: "600",
                              cursor: "pointer"
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={syncSystems.includes(system.code)}
                              onChange={() => setSyncSystems(toggleSystem(syncSystems, system.code))}
                            />
                            <span>{system.code}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>Sync Mode</label>
                      <select
                        value={syncMode}
                        onChange={(e) => setSyncMode(e.target.value as any)}
                        style={{
                          padding: "6px 8px",
                          borderRadius: "6px",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          background: "var(--color-bg, #ffffff)",
                          fontSize: "0.8rem",
                          width: "100%"
                        }}
                      >
                        <option value="incremental">Incremental</option>
                        <option value="full_period">Full by Period</option>
                      </select>
                    </div>

                    {syncMode === "incremental" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>Lookback Days</label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={lookbackDays}
                          onChange={(e) => setLookbackDays(Number(e.target.value || 0))}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid var(--color-border, #cbd5e1)",
                            background: "var(--color-bg, #ffffff)",
                            color: "var(--color-text, #111827)",
                            fontSize: "0.825rem",
                            width: "100%"
                          }}
                        />
                      </div>
                    ) : (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From</label>
                          <input
                            type="month"
                            value={syncFromPeriod}
                            onChange={(e) => setSyncFromPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To</label>
                          <input
                            type="month"
                            value={syncToPeriod}
                            onChange={(e) => setSyncToPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      className="primary"
                      disabled={loading || syncSystems.length === 0}
                      onClick={() => {
                        setSyncPopoverOpen(false);
                        runSync();
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      <RefreshCw size={15} className={loading ? "spinner" : ""} />
                      <span>{loading ? "Syncing..." : "Sync CR Now"}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : view === "report" ? (
            <div className="report-control-layout">
              {/* Sync CR Popover Button */}
              <div
                className="sync-cr-popover-wrapper"
                style={{ position: "relative", display: "inline-block" }}
              >
                <button
                  type="button"
                  className="primary sync-button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    background: "#0f766e",
                    border: "none",
                    color: "#ffffff",
                    padding: "8px 18px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    height: "36px"
                  }}
                  onClick={() => setSyncPopoverOpen((prev) => !prev)}
                >
                  <RefreshCw size={16} className={loading ? "spinner" : ""} />
                  <span>{loading ? "Syncing CR..." : "Sync CR"}</span>
                  <ChevronDown size={14} style={{ opacity: 0.8, transform: syncPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {syncPopoverOpen ? (
                  <div
                    className="sync-cr-popover-menu"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "280px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "14px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)" }}>
                        Sync SAP CR Options
                      </span>
                    </div>

                    {/* Source Systems */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Source Systems
                      </label>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {systems.map((system) => (
                          <label
                            key={system.code}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "4px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--color-border, #cbd5e1)",
                              background: syncSystems.includes(system.code) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                              fontSize: "0.78rem",
                              fontWeight: "600",
                              color: syncSystems.includes(system.code) ? "#0f766e" : "var(--color-text, #334155)",
                              cursor: system.enabled ? "pointer" : "not-allowed",
                              opacity: system.enabled ? 1 : 0.5
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={syncSystems.includes(system.code)}
                              disabled={!system.enabled}
                              onChange={() => setSyncSystems(toggleSystem(syncSystems, system.code))}
                              style={{ accentColor: "#0f766e", margin: 0 }}
                            />
                            {system.code}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Sync Mode */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Sync Mode
                      </label>
                      <select
                        value={syncMode}
                        onChange={(e) => setSyncMode(e.target.value as "incremental" | "full_period")}
                        style={{
                          padding: "6px 10px",
                          borderRadius: "6px",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          background: "var(--color-bg, #ffffff)",
                          color: "var(--color-text, #111827)",
                          fontSize: "0.825rem",
                          width: "100%"
                        }}
                      >
                        <option value="incremental">Incremental</option>
                        <option value="full_period">Full by Period</option>
                      </select>
                    </div>

                    {/* Lookback Days or Period Inputs */}
                    {syncMode === "incremental" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                          Lookback Days
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={lookbackDays}
                          onChange={(e) => setLookbackDays(Number(e.target.value || 0))}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid var(--color-border, #cbd5e1)",
                            background: "var(--color-bg, #ffffff)",
                            color: "var(--color-text, #111827)",
                            fontSize: "0.825rem",
                            width: "100%"
                          }}
                        />
                      </div>
                    ) : (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From</label>
                          <input
                            type="month"
                            value={syncFromPeriod}
                            onChange={(e) => setSyncFromPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To</label>
                          <input
                            type="month"
                            value={syncToPeriod}
                            onChange={(e) => setSyncToPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Sync Action Button */}
                    <button
                      type="button"
                      className="primary"
                      disabled={loading || syncSystems.length === 0}
                      onClick={() => {
                        setSyncPopoverOpen(false);
                        runSync();
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      <RefreshCw size={15} className={loading ? "spinner" : ""} />
                      <span>{loading ? "Syncing..." : "Sync CR Now"}</span>
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="report-table-toolbar">
                <div className="report-filter-group">
              {/* Search Bar */}
              <div className="report-search-field" style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                <Search size={15} style={{ position: "absolute", left: "10px", color: "#64748b", pointerEvents: "none" }} />
                <input
                  aria-label="Search CR transports"
                  type="text"
                  value={draftFilters.q || ""}
                  onChange={(e) => {
                    const nextFilters = { ...draftFilters, q: e.target.value, page: 1 };
                    setDraftFilters(nextFilters);
                    setFilters(nextFilters);
                    loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
                  }}
                  placeholder="Search CR, description..."
                  style={{
                    padding: "6px 12px 6px 32px",
                    borderRadius: "8px",
                    border: "1px solid var(--color-border, #cbd5e1)",
                    background: "var(--color-bg, #ffffff)",
                    fontSize: "0.85rem",
                    width: "200px",
                    height: "36px",
                    boxSizing: "border-box"
                  }}
                />
              </div>



              {/* Custom Modern Status Filter Dropdown */}
              {(() => {
                const statusOptions = [
                  { value: "all", label: "All Status", color: "#64748b" },
                  { value: "outstanding", label: "Outstanding", color: "#ea580c" },
                  { value: "released", label: "Released", color: "#059669" },
                  { value: "pending_qa", label: "Pending to QA", color: "#d97706" },
                  { value: "in_qa", label: "In QA", color: "#2563eb" },
                  { value: "pending_prd", label: "Pending to PRD", color: "#4f46e5" },
                  { value: "in_prd", label: "In PRD", color: "#7c3aed" }
                ];
                const currentStatusVal = draftFilters.lifecycleStatus && draftFilters.lifecycleStatus !== "all"
                  ? draftFilters.lifecycleStatus
                  : draftFilters.status || "all";
                const currentStatusObj = statusOptions.find(o => o.value === currentStatusVal) || statusOptions[0];

                return (
                  <div style={{ position: "relative", display: "inline-block" }}>
                    <button
                      type="button"
                      onClick={() => setStatusPopoverOpen((prev) => !prev)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "8px",
                        padding: "6px 12px",
                        borderRadius: "8px",
                        border: "1px solid var(--color-border, #cbd5e1)",
                        background: "var(--color-bg, #ffffff)",
                        color: "var(--color-text, #1e293b)",
                        fontSize: "0.85rem",
                        fontWeight: "500",
                        height: "36px",
                        cursor: "pointer"
                      }}
                    >
                      <span
                        style={{
                          width: "8px",
                          height: "8px",
                          borderRadius: "50%",
                          backgroundColor: currentStatusObj.color,
                          display: "inline-block"
                        }}
                      />
                      <span>{currentStatusObj.label}</span>
                      <ChevronDown size={14} style={{ opacity: 0.7, transform: statusPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                    </button>

                    {statusPopoverOpen ? (
                      <div
                        style={{
                          position: "absolute",
                          top: "calc(100% + 6px)",
                          left: 0,
                          zIndex: 1000,
                          width: "190px",
                          background: "var(--color-bg-elevated, #ffffff)",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          borderRadius: "12px",
                          boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.18)",
                          padding: "6px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px"
                        }}
                      >
                        {statusOptions.map((opt) => {
                          const isSelected = opt.value === currentStatusVal;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                setStatusPopoverOpen(false);
                                const val = opt.value;
                                const status = ["all", "outstanding", "released"].includes(val) ? val : "all";
                                const lifecycleStatus = val.startsWith("pending_") || val.startsWith("in_") ? val : "all";
                                const nextFilters = { ...draftFilters, status, lifecycleStatus, page: 1 };
                                setDraftFilters(nextFilters);
                                setFilters(nextFilters);
                                loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
                              }}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "8px 10px",
                                borderRadius: "7px",
                                border: "none",
                                background: isSelected ? "var(--color-bg-subtle, #f1f5f9)" : "transparent",
                                cursor: "pointer",
                                fontSize: "0.825rem",
                                fontWeight: isSelected ? "700" : "500",
                                color: isSelected ? "var(--color-primary, #0f766e)" : "var(--color-text, #334155)",
                                textAlign: "left",
                                transition: "background 0.15s ease"
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <span
                                  style={{
                                    width: "8px",
                                    height: "8px",
                                    borderRadius: "50%",
                                    backgroundColor: opt.color,
                                    display: "inline-block"
                                  }}
                                />
                                <span>{opt.label}</span>
                              </div>
                              {isSelected && <CheckCircle2 size={14} color="#0f766e" />}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              {/* 1 Single Period Picker Field Button + Popover */}
              <div style={{ position: "relative", display: "inline-block" }}>
                <button
                  type="button"
                  onClick={() => setPeriodPopoverOpen((prev) => !prev)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "6px 12px",
                    borderRadius: "8px",
                    border: "1px solid var(--color-border, #cbd5e1)",
                    background: (draftFilters.fromDate || draftFilters.toDate) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                    color: (draftFilters.fromDate || draftFilters.toDate) ? "#0f766e" : "var(--color-text, #334155)",
                    fontSize: "0.85rem",
                    fontWeight: "500",
                    height: "36px",
                    cursor: "pointer"
                  }}
                >
                  <Calendar size={15} color={draftFilters.fromDate || draftFilters.toDate ? "#0f766e" : "#64748b"} />
                  <span>
                    {draftFilters.fromDate || draftFilters.toDate
                      ? `${draftFilters.fromDate || "..."} - ${draftFilters.toDate || "..."}`
                      : "Select Period"}
                  </span>
                  <ChevronDown size={14} style={{ opacity: 0.7, transform: periodPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {periodPopoverOpen ? (
                  <div
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "290px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "12px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)" }}>
                        Filter by Period
                      </span>
                      {(draftFilters.fromDate || draftFilters.toDate) && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextFilters = { ...draftFilters, fromDate: "", toDate: "", page: 1 };
                            setDraftFilters(nextFilters);
                            setFilters(nextFilters);
                            setPeriodPopoverOpen(false);
                            loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
                          }}
                          style={{ border: "none", background: "none", color: "#dc2626", fontSize: "0.75rem", fontWeight: "600", cursor: "pointer", padding: 0 }}
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From Date</label>
                        <input
                          type="date"
                          value={draftFilters.fromDate || ""}
                          onChange={(e) => setDraftFilters((prev) => ({ ...prev, fromDate: e.target.value }))}
                          style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.8rem", width: "100%", boxSizing: "border-box" }}
                        />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To Date</label>
                        <input
                          type="date"
                          value={draftFilters.toDate || ""}
                          onChange={(e) => setDraftFilters((prev) => ({ ...prev, toDate: e.target.value }))}
                          style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.8rem", width: "100%", boxSizing: "border-box" }}
                        />
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        onClick={() => {
                          const today = todayYmd();
                          const firstOfMonth = `${today.slice(0, 7)}-01`;
                          setDraftFilters((prev) => ({ ...prev, fromDate: firstOfMonth, toDate: today }));
                        }}
                        style={{ flex: 1, padding: "4px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", background: "var(--color-bg, #ffffff)", fontSize: "0.75rem", cursor: "pointer" }}
                      >
                        This Month
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const today = todayYmd();
                          const d = new Date();
                          d.setDate(d.getDate() - 30);
                          const thirtyDaysAgo = d.toISOString().slice(0, 10);
                          setDraftFilters((prev) => ({ ...prev, fromDate: thirtyDaysAgo, toDate: today }));
                        }}
                        style={{ flex: 1, padding: "4px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", background: "var(--color-bg, #ffffff)", fontSize: "0.75rem", cursor: "pointer" }}
                      >
                        Last 30 Days
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPeriodPopoverOpen(false);
                        const nextFilters = { ...draftFilters, page: 1 };
                        setFilters(nextFilters);
                        loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
                      }}
                      style={{
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      Apply Filter
                    </button>
                  </div>
                ) : null}
              </div>


                </div>
                <div className="report-action-group">
              <button type="button" className="secondary report-export-button" onClick={async () => {
                setExportingReport(true);
                try { await downloadReportExcel("cr", filters); }
                catch (err) { setError(err instanceof Error ? err.message : String(err)); }
                finally { setExportingReport(false); }
              }} disabled={exportingReport || !can(authUser, "transport.export")}><FileOutput size={15} /> {exportingReport ? "Exporting..." : "Export Excel"}</button>

                </div>
              </div>
            </div>
          ) : view === "issue-create" ? (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              {/* Next Issue / Sub-Issue Preview Tag (Clickable when in sub mode) */}
              {issueCreateMode === "sub" ? (
                <button
                  type="button"
                  onClick={() => setShowBaseIssueModal(true)}
                  title="Click to select or change Base Issue"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 14px",
                    borderRadius: "8px",
                    background: selectedBaseIssue ? "#f0fdf4" : "#fffbeb",
                    border: selectedBaseIssue ? "1px solid #bbf7d0" : "1px solid #fde68a",
                    color: selectedBaseIssue ? "#0f766e" : "#b45309",
                    fontSize: "0.825rem",
                    fontWeight: "600",
                    height: "36px",
                    boxSizing: "border-box",
                    cursor: "pointer",
                    transition: "all 0.15s ease"
                  }}
                >
                  <Tag size={14} color={selectedBaseIssue ? "#0f766e" : "#b45309"} />
                  <span>
                    {selectedBaseIssue ? (
                      <>Next sub-issue: <strong>{selectedBaseIssue.issue_no}-{nextSubIssueNo}</strong></>
                    ) : (
                      "Select Base Issue"
                    )}
                  </span>
                  <ChevronDown size={14} style={{ opacity: 0.7 }} />
                </button>
              ) : (
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 14px",
                    borderRadius: "8px",
                    background: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    color: "#0f766e",
                    fontSize: "0.825rem",
                    fontWeight: "600",
                    height: "36px",
                    boxSizing: "border-box"
                  }}
                >
                  <Tag size={14} color="#0f766e" />
                  <span>Next issue preview: <strong>{nextIssueNo || "..."}-01</strong></span>
                  {(authUser?.oidcModules?.length || 0) > 1 ? (
                    <button
                      type="button"
                      onClick={() => setShowCreateModuleModal(true)}
                      style={{
                        marginLeft: "6px",
                        padding: "2px 8px",
                        borderRadius: "6px",
                        border: "1px solid #99f6e4",
                        background: "#ffffff",
                        color: "#0f766e",
                        fontSize: "0.75rem",
                        fontWeight: "600",
                        cursor: "pointer"
                      }}
                    >
                      Ganti Modul
                    </button>
                  ) : null}
                </div>
              )}

              {/* Create Mode Toggle Buttons */}
              <div style={{ display: "inline-flex", alignItems: "center", gap: "3px", background: "var(--color-bg-subtle, #f1f5f9)", padding: "2px", borderRadius: "8px", border: "1px solid var(--color-border, #cbd5e1)", height: "34px", boxSizing: "border-box" }}>
                <button
                  type="button"
                  onClick={() => setIssueCreateMode("new")}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "4px 10px",
                    borderRadius: "6px",
                    border: "none",
                    background: issueCreateMode === "new" ? "#0f766e" : "transparent",
                    color: issueCreateMode === "new" ? "#ffffff" : "var(--color-text-muted, #64748b)",
                    fontSize: "0.825rem",
                    fontWeight: "600",
                    cursor: "pointer",
                    height: "28px",
                    transition: "all 0.15s ease"
                  }}
                >
                  <Plus size={14} /> New Issue
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIssueCreateMode("sub");
                    if (!selectedBaseIssue) {
                      setShowBaseIssueModal(true);
                    }
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "4px 10px",
                    borderRadius: "6px",
                    border: "none",
                    background: issueCreateMode === "sub" ? "#0f766e" : "transparent",
                    color: issueCreateMode === "sub" ? "#ffffff" : "var(--color-text-muted, #64748b)",
                    fontSize: "0.825rem",
                    fontWeight: "600",
                    cursor: "pointer",
                    height: "28px",
                    transition: "all 0.15s ease"
                  }}
                >
                  <Plus size={14} /> Add Sub Issue
                </button>
              </div>

              {/* Form Layout Popover Button */}
              <div
                className="form-layout-popover-wrapper"
                style={{ position: "relative", display: "inline-block" }}
              >
                <button
                  type="button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "var(--color-bg-elevated, #ffffff)",
                    border: "1px solid var(--color-border, #cbd5e1)",
                    color: "var(--color-text, #1e293b)",
                    padding: "4px 10px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.825rem",
                    height: "34px",
                    boxSizing: "border-box"
                  }}
                  onClick={() => setFormLayoutPopoverOpen((prev) => !prev)}
                >
                  <LayoutGrid size={15} color="#0f766e" />
                  <span>Layout</span>
                  <span style={{ fontSize: "0.725rem", color: "#0f766e", background: "#f0fdf4", padding: "1px 6px", borderRadius: "4px", fontWeight: "700" }}>
                    {createFormLayoutStyle === "tabs" ? "Tabs" : createFormLayoutStyle === "quick_toggle" ? "Quick" : "Classic"}
                  </span>
                  <ChevronDown size={13} style={{ opacity: 0.7, transform: formLayoutPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {formLayoutPopoverOpen ? (
                  <div
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "250px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "12px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "8px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ padding: "6px 8px 4px 8px", fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", marginBottom: "4px" }}>
                      Create Layout Preference
                    </div>

                    {[
                      { id: "quick_toggle", name: "⚡ Quick Draft Toggle", badge: "Fast Draft" },
                      { id: "tabs", name: "📑 Tab Stepper", badge: "Structured" },
                      { id: "classic", name: "📄 Classic Continuous", badge: "Legacy" }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          updateFormLayoutPref("create", opt.id as any);
                          setFormLayoutPopoverOpen(false);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "none",
                          background: createFormLayoutStyle === opt.id ? "#f0fdf4" : "transparent",
                          color: createFormLayoutStyle === opt.id ? "#0f766e" : "var(--color-text, #334155)",
                          fontWeight: createFormLayoutStyle === opt.id ? "700" : "500",
                          fontSize: "0.825rem",
                          cursor: "pointer",
                          textAlign: "left"
                        }}
                      >
                        <span>{opt.name}</span>
                        {createFormLayoutStyle === opt.id ? <CheckCircle2 size={14} color="#0f766e" /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Sync CR Popover Button */}
              <div
                className="sync-cr-popover-wrapper"
                style={{ position: "relative", display: "inline-block" }}
              >
                <button
                  type="button"
                  className="primary sync-button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "#0f766e",
                    border: "none",
                    color: "#ffffff",
                    padding: "6px 14px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.825rem",
                    height: "34px",
                    boxSizing: "border-box"
                  }}
                  onClick={() => setSyncPopoverOpen((prev) => !prev)}
                >
                  <RefreshCw size={16} className={loading ? "spinner" : ""} />
                  <span>{loading ? "Syncing CR..." : "Sync CR"}</span>
                  <ChevronDown size={14} style={{ opacity: 0.8, transform: syncPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {syncPopoverOpen ? (
                  <div
                    className="sync-cr-popover-menu"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "280px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "14px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)" }}>
                        Sync SAP CR Options
                      </span>
                    </div>

                    {/* Source Systems */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Source Systems
                      </label>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {systems.map((system) => (
                          <label
                            key={system.code}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "4px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--color-border, #cbd5e1)",
                              background: syncSystems.includes(system.code) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                              fontSize: "0.78rem",
                              fontWeight: "600",
                              color: syncSystems.includes(system.code) ? "#0f766e" : "var(--color-text, #334155)",
                              cursor: system.enabled ? "pointer" : "not-allowed",
                              opacity: system.enabled ? 1 : 0.5
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={syncSystems.includes(system.code)}
                              disabled={!system.enabled}
                              onChange={() => setSyncSystems(toggleSystem(syncSystems, system.code))}
                              style={{ accentColor: "#0f766e", margin: 0 }}
                            />
                            {system.code}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Sync Mode */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Sync Mode
                      </label>
                      <select
                        value={syncMode}
                        onChange={(e) => setSyncMode(e.target.value as "incremental" | "full_period")}
                        style={{
                          padding: "6px 10px",
                          borderRadius: "6px",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          background: "var(--color-bg, #ffffff)",
                          color: "var(--color-text, #111827)",
                          fontSize: "0.825rem",
                          width: "100%"
                        }}
                      >
                        <option value="incremental">Incremental</option>
                        <option value="full_period">Full by Period</option>
                      </select>
                    </div>

                    {/* Lookback Days or Period Inputs */}
                    {syncMode === "incremental" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                          Lookback Days
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={lookbackDays}
                          onChange={(e) => setLookbackDays(Number(e.target.value || 0))}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid var(--color-border, #cbd5e1)",
                            background: "var(--color-bg, #ffffff)",
                            color: "var(--color-text, #111827)",
                            fontSize: "0.825rem",
                            width: "100%"
                          }}
                        />
                      </div>
                    ) : (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From</label>
                          <input
                            type="month"
                            value={syncFromPeriod}
                            onChange={(e) => setSyncFromPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To</label>
                          <input
                            type="month"
                            value={syncToPeriod}
                            onChange={(e) => setSyncToPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Sync Action Button */}
                    <button
                      type="button"
                      className="primary"
                      disabled={loading || syncSystems.length === 0}
                      onClick={() => {
                        setSyncPopoverOpen(false);
                        runSync();
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      <RefreshCw size={15} className={loading ? "spinner" : ""} />
                      <span>{loading ? "Syncing..." : "Sync CR Now"}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : view === "issue-change" ? (
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <IssueSwitcherTopbar
                onSelectIssue={(issueId) => {
                  setChangeIssueInitialId(issueId);
                  setChangeIssueInitialAction("");
                  setChangeIssueInitialItem(null);
                  setSelectedIssueId(issueId);
                  setView("issue-change");
                }}
              />

              {/* Form Layout Popover Button */}
              <div
                className="form-layout-popover-wrapper"
                style={{ position: "relative", display: "inline-block" }}
              >
                <button
                  type="button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "var(--color-bg-elevated, #ffffff)",
                    border: "1px solid var(--color-border, #cbd5e1)",
                    color: "var(--color-text, #1e293b)",
                    padding: "4px 10px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.825rem",
                    height: "34px",
                    boxSizing: "border-box"
                  }}
                  onClick={() => setFormLayoutPopoverOpen((prev) => !prev)}
                >
                  <LayoutGrid size={15} color="#0f766e" />
                  <span>Layout</span>
                  <span style={{ fontSize: "0.725rem", color: "#0f766e", background: "#f0fdf4", padding: "1px 6px", borderRadius: "4px", fontWeight: "700" }}>
                    {changeFormLayoutStyle === "tabs" ? "Tabs" : changeFormLayoutStyle === "quick_toggle" ? "Quick" : "Classic"}
                  </span>
                  <ChevronDown size={13} style={{ opacity: 0.7, transform: formLayoutPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {formLayoutPopoverOpen ? (
                  <div
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "250px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "12px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "8px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ padding: "6px 8px 4px 8px", fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", marginBottom: "4px" }}>
                      Edit Layout Preference
                    </div>

                    {[
                      { id: "quick_toggle", name: "⚡ Quick Draft Toggle", badge: "Fast Draft" },
                      { id: "tabs", name: "📑 Tab Stepper", badge: "Recommended" },
                      { id: "classic", name: "📄 Classic Continuous", badge: "Legacy" }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          updateFormLayoutPref("change", opt.id as any);
                          setFormLayoutPopoverOpen(false);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "none",
                          background: changeFormLayoutStyle === opt.id ? "#f0fdf4" : "transparent",
                          color: changeFormLayoutStyle === opt.id ? "#0f766e" : "var(--color-text, #334155)",
                          fontWeight: changeFormLayoutStyle === opt.id ? "700" : "500",
                          fontSize: "0.825rem",
                          cursor: "pointer",
                          textAlign: "left"
                        }}
                      >
                        <span>{opt.name}</span>
                        {changeFormLayoutStyle === opt.id ? <CheckCircle2 size={14} color="#0f766e" /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Sync CR Popover Button */}
              <div
                className="sync-cr-popover-wrapper"
                style={{ position: "relative", display: "inline-block" }}
              >
                <button
                  type="button"
                  className="primary sync-button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "#0f766e",
                    border: "none",
                    color: "#ffffff",
                    padding: "6px 14px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.825rem",
                    height: "34px",
                    boxSizing: "border-box"
                  }}
                  onClick={() => setSyncPopoverOpen((prev) => !prev)}
                >
                  <RefreshCw size={16} className={loading ? "spinner" : ""} />
                  <span>{loading ? "Syncing CR..." : "Sync CR"}</span>
                  <ChevronDown size={14} style={{ opacity: 0.8, transform: syncPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {syncPopoverOpen ? (
                  <div
                    className="sync-cr-popover-menu"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "280px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "14px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)" }}>
                        Sync SAP CR Options
                      </span>
                    </div>

                    {/* Source Systems */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Source Systems
                      </label>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {systems.map((system) => (
                          <label
                            key={system.code}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "4px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--color-border, #cbd5e1)",
                              background: syncSystems.includes(system.code) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                              fontSize: "0.78rem",
                              fontWeight: "600",
                              color: syncSystems.includes(system.code) ? "#0f766e" : "var(--color-text, #334155)",
                              cursor: system.enabled ? "pointer" : "not-allowed",
                              opacity: system.enabled ? 1 : 0.5
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={syncSystems.includes(system.code)}
                              disabled={!system.enabled}
                              onChange={() => setSyncSystems(toggleSystem(syncSystems, system.code))}
                              style={{ accentColor: "#0f766e", margin: 0 }}
                            />
                            {system.code}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Sync Mode */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Sync Mode
                      </label>
                      <select
                        value={syncMode}
                        onChange={(e) => setSyncMode(e.target.value as "incremental" | "full_period")}
                        style={{
                          padding: "6px 10px",
                          borderRadius: "6px",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          background: "var(--color-bg, #ffffff)",
                          color: "var(--color-text, #111827)",
                          fontSize: "0.825rem",
                          width: "100%"
                        }}
                      >
                        <option value="incremental">Incremental</option>
                        <option value="full_period">Full by Period</option>
                      </select>
                    </div>

                    {syncMode === "incremental" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                          Lookback Days
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={lookbackDays}
                          onChange={(e) => setLookbackDays(Number(e.target.value || 0))}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid var(--color-border, #cbd5e1)",
                            background: "var(--color-bg, #ffffff)",
                            color: "var(--color-text, #111827)",
                            fontSize: "0.825rem",
                            width: "100%"
                          }}
                        />
                      </div>
                    ) : (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From</label>
                          <input
                            type="month"
                            value={syncFromPeriod}
                            onChange={(e) => setSyncFromPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To</label>
                          <input
                            type="month"
                            value={syncToPeriod}
                            onChange={(e) => setSyncToPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Sync Action Button */}
                    <button
                      type="button"
                      className="primary"
                      disabled={loading || syncSystems.length === 0}
                      onClick={() => {
                        setSyncPopoverOpen(false);
                        runSync();
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      <RefreshCw size={15} className={loading ? "spinner" : ""} />
                      <span>{loading ? "Syncing..." : "Sync CR Now"}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : view === "issue-display" ? (
            <div className="report-control-layout">
              {/* Sync CR Popover Button */}
              <div
                className="sync-cr-popover-wrapper"
                style={{ position: "relative", display: "inline-block" }}
              >
                <button
                  type="button"
                  className="primary sync-button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    background: "#0f766e",
                    border: "none",
                    color: "#ffffff",
                    padding: "8px 18px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    height: "36px"
                  }}
                  onClick={() => setSyncPopoverOpen((prev) => !prev)}
                >
                  <RefreshCw size={16} className={loading ? "spinner" : ""} />
                  <span>{loading ? "Syncing CR..." : "Sync CR"}</span>
                  <ChevronDown size={14} style={{ opacity: 0.8, transform: syncPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {syncPopoverOpen ? (
                  <div
                    className="sync-cr-popover-menu"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "280px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "14px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)" }}>
                        Sync SAP CR Options
                      </span>
                    </div>

                    {/* Source Systems */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Source Systems
                      </label>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {systems.map((system) => (
                          <label
                            key={system.code}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "4px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--color-border, #cbd5e1)",
                              background: syncSystems.includes(system.code) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                              fontSize: "0.78rem",
                              fontWeight: "600",
                              color: syncSystems.includes(system.code) ? "#0f766e" : "var(--color-text, #334155)",
                              cursor: system.enabled ? "pointer" : "not-allowed",
                              opacity: system.enabled ? 1 : 0.5
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={syncSystems.includes(system.code)}
                              disabled={!system.enabled}
                              onChange={() => setSyncSystems(toggleSystem(syncSystems, system.code))}
                              style={{ accentColor: "#0f766e", margin: 0 }}
                            />
                            {system.code}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Sync Mode */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Sync Mode
                      </label>
                      <select
                        value={syncMode}
                        onChange={(e) => setSyncMode(e.target.value as "incremental" | "full_period")}
                        style={{
                          padding: "6px 10px",
                          borderRadius: "6px",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          background: "var(--color-bg, #ffffff)",
                          color: "var(--color-text, #111827)",
                          fontSize: "0.825rem",
                          width: "100%"
                        }}
                      >
                        <option value="incremental">Incremental</option>
                        <option value="full_period">Full by Period</option>
                      </select>
                    </div>

                    {/* Lookback Days or Period Inputs */}
                    {syncMode === "incremental" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                          Lookback Days
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={lookbackDays}
                          onChange={(e) => setLookbackDays(Number(e.target.value || 0))}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid var(--color-border, #cbd5e1)",
                            background: "var(--color-bg, #ffffff)",
                            color: "var(--color-text, #111827)",
                            fontSize: "0.825rem",
                            width: "100%"
                          }}
                        />
                      </div>
                    ) : (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From</label>
                          <input
                            type="month"
                            value={syncFromPeriod}
                            onChange={(e) => setSyncFromPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To</label>
                          <input
                            type="month"
                            value={syncToPeriod}
                            onChange={(e) => setSyncToPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Sync Action Button */}
                    <button
                      type="button"
                      className="primary"
                      disabled={loading || syncSystems.length === 0}
                      onClick={() => {
                        setSyncPopoverOpen(false);
                        runSync();
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      <RefreshCw size={15} className={loading ? "spinner" : ""} />
                      <span>{loading ? "Syncing..." : "Sync CR Now"}</span>
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="report-table-toolbar">
                <div className="report-filter-group">
              {/* Search Bar */}
              <div className="report-search-field" style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                <Search size={15} style={{ position: "absolute", left: "10px", color: "#64748b", pointerEvents: "none" }} />
                <input
                  aria-label="Search Issues"
                  type="text"
                  value={draftIssueFilters.q || ""}
                  onChange={(e) => setDraftIssueFilters((prev) => ({ ...prev, q: e.target.value, page: 1 }))}
                  placeholder="Search issue, requester, CR..."
                  style={{
                    padding: "6px 12px 6px 32px",
                    borderRadius: "8px",
                    border: "1px solid var(--color-border, #cbd5e1)",
                    background: "var(--color-bg, #ffffff)",
                    fontSize: "0.85rem",
                    width: "210px",
                    height: "36px",
                    boxSizing: "border-box"
                  }}
                />
              </div>



              <ModuleReportFilters filters={draftIssueFilters} onChange={setDraftIssueFilters}/>
              {can(authUser, "project.view") && <ProjectFilter value={draftIssueFilters.project}
                onChange={project => setDraftIssueFilters(current => ({ ...current, project, page: 1 }))} />}
              {/* Issue Custom Status Filter Dropdown */}
              {(() => {
                const issueStatusOptions = [
                  { value: "all", label: "All Status", color: "#64748b" },
                  { value: "open", label: "Open Issues", color: "#2563eb" },
                  { value: "in_progress", label: "In Progress", color: "#d97706" },
                  { value: "ok", label: "OK Issues", color: "#059669" },
                  { value: "cancelled", label: "Cancelled", color: "#dc2626" }
                ];
                const currentStatusVal = draftIssueFilters.status || "all";
                const currentStatusObj = issueStatusOptions.find(o => o.value === currentStatusVal) || issueStatusOptions[0];

                return (
                  <div style={{ position: "relative", display: "inline-block" }}>
                    <button
                      type="button"
                      onClick={() => setIssueStatusPopoverOpen((prev) => !prev)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "8px",
                        padding: "6px 12px",
                        borderRadius: "8px",
                        border: "1px solid var(--color-border, #cbd5e1)",
                        background: "var(--color-bg, #ffffff)",
                        color: "var(--color-text, #1e293b)",
                        fontSize: "0.85rem",
                        fontWeight: "500",
                        height: "36px",
                        cursor: "pointer"
                      }}
                    >
                      <span
                        style={{
                          width: "8px",
                          height: "8px",
                          borderRadius: "50%",
                          backgroundColor: currentStatusObj.color,
                          display: "inline-block"
                        }}
                      />
                      <span>{currentStatusObj.label}</span>
                      <ChevronDown size={14} style={{ opacity: 0.7, transform: issueStatusPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                    </button>

                    {issueStatusPopoverOpen ? (
                      <div
                        style={{
                          position: "absolute",
                          top: "calc(100% + 6px)",
                          left: 0,
                          zIndex: 1000,
                          width: "180px",
                          background: "var(--color-bg-elevated, #ffffff)",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          borderRadius: "12px",
                          boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.18)",
                          padding: "6px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px"
                        }}
                      >
                        {issueStatusOptions.map((opt) => {
                          const isSelected = opt.value === currentStatusVal;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                setIssueStatusPopoverOpen(false);
                                setDraftIssueFilters((prev) => ({ ...prev, status: opt.value, page: 1 }));
                              }}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "8px 10px",
                                borderRadius: "7px",
                                border: "none",
                                background: isSelected ? "var(--color-bg-subtle, #f1f5f9)" : "transparent",
                                cursor: "pointer",
                                fontSize: "0.825rem",
                                fontWeight: isSelected ? "700" : "500",
                                color: isSelected ? "var(--color-primary, #0f766e)" : "var(--color-text, #334155)",
                                textAlign: "left",
                                transition: "background 0.15s ease"
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <span
                                  style={{
                                    width: "8px",
                                    height: "8px",
                                    borderRadius: "50%",
                                    backgroundColor: opt.color,
                                    display: "inline-block"
                                  }}
                                />
                                <span>{opt.label}</span>
                              </div>
                              {isSelected && <CheckCircle2 size={14} color="#0f766e" />}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              {/* 1 Single Period Picker Field Button + Popover */}
              <div style={{ position: "relative", display: "inline-block" }}>
                <button
                  type="button"
                  onClick={() => setIssuePeriodPopoverOpen((prev) => !prev)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "6px 12px",
                    borderRadius: "8px",
                    border: "1px solid var(--color-border, #cbd5e1)",
                    background: (draftIssueFilters.fromDate || draftIssueFilters.toDate) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                    color: (draftIssueFilters.fromDate || draftIssueFilters.toDate) ? "#0f766e" : "var(--color-text, #334155)",
                    fontSize: "0.85rem",
                    fontWeight: "500",
                    height: "36px",
                    cursor: "pointer"
                  }}
                >
                  <Calendar size={15} color={draftIssueFilters.fromDate || draftIssueFilters.toDate ? "#0f766e" : "#64748b"} />
                  <span>
                    {draftIssueFilters.fromDate || draftIssueFilters.toDate
                      ? `${draftIssueFilters.fromDate || "..."} - ${draftIssueFilters.toDate || "..."}`
                      : "Select Period"}
                  </span>
                  <ChevronDown size={14} style={{ opacity: 0.7, transform: issuePeriodPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {issuePeriodPopoverOpen ? (
                  <div
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "290px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "12px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)" }}>
                        Filter by Period
                      </span>
                      {(draftIssueFilters.fromDate || draftIssueFilters.toDate) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftIssueFilters((prev) => ({ ...prev, fromDate: undefined, toDate: undefined, page: 1 }));
                            setIssuePeriodPopoverOpen(false);
                          }}
                          style={{ border: "none", background: "none", color: "#dc2626", fontSize: "0.75rem", fontWeight: "600", cursor: "pointer", padding: 0 }}
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From Date</label>
                        <input
                          type="date"
                          value={draftIssueFilters.fromDate || ""}
                          onChange={(e) => setDraftIssueFilters((prev) => ({ ...prev, fromDate: e.target.value }))}
                          style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.8rem", width: "100%", boxSizing: "border-box" }}
                        />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To Date</label>
                        <input
                          type="date"
                          value={draftIssueFilters.toDate || ""}
                          onChange={(e) => setDraftIssueFilters((prev) => ({ ...prev, toDate: e.target.value }))}
                          style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.8rem", width: "100%", boxSizing: "border-box" }}
                        />
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        onClick={() => {
                          const today = todayYmd();
                          const firstOfMonth = `${today.slice(0, 7)}-01`;
                          setDraftIssueFilters((prev) => ({ ...prev, fromDate: firstOfMonth, toDate: today }));
                        }}
                        style={{ flex: 1, padding: "4px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", background: "var(--color-bg, #ffffff)", fontSize: "0.75rem", cursor: "pointer" }}
                      >
                        This Month
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const today = todayYmd();
                          const d = new Date();
                          d.setDate(d.getDate() - 30);
                          const thirtyDaysAgo = d.toISOString().slice(0, 10);
                          setDraftIssueFilters((prev) => ({ ...prev, fromDate: thirtyDaysAgo, toDate: today }));
                        }}
                        style={{ flex: 1, padding: "4px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", background: "var(--color-bg, #ffffff)", fontSize: "0.75rem", cursor: "pointer" }}
                      >
                        Last 30 Days
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIssuePeriodPopoverOpen(false);
                        setDraftIssueFilters((prev) => ({ ...prev, page: 1 }));
                      }}
                      style={{
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      Apply Filter
                    </button>
                  </div>
                ) : null}
              </div>


                </div>
                <div className="report-action-group">
              <button type="button" className="secondary report-export-button" onClick={async () => {
                setExportingReport(true);
                try { await downloadReportExcel("issue", issueFilters); }
                catch (err) { setError(err instanceof Error ? err.message : String(err)); }
                finally { setExportingReport(false); }
              }} disabled={exportingReport || !can(authUser, "issue.export")}><FileOutput size={15} /> {exportingReport ? "Exporting..." : "Export Excel"}</button>
              {/* Column Menu Button for Issue */}
              {view === "issue-display" && (
                <IssueColumnMenu
                  open={columnMenuOpen}
                  visibleColumns={visibleIssueColumns}
                  onOpenChange={setColumnMenuOpen}
                  onToggle={(col) => setVisibleIssueColumns((curr) => curr.includes(col) ? curr.filter(c => c !== col) : [...curr, col])}
                />
              )}


                </div>
              </div>
            </div>
          ) : view.startsWith("project-") ? (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              {view === "project-report" ? (
                <>
                  {/* Project Custom Status Filter Dropdown */}
                  {(() => {
                    const projectStatusOptions = [
                      { value: "all", label: "All Statuses", color: "#64748b" },
                      { value: "planned", label: "Planned", color: "#2563eb" },
                      { value: "in_progress", label: "In Progress", color: "#d97706" },
                      { value: "on_hold", label: "On Hold", color: "#6b7280" },
                      { value: "completed", label: "Completed", color: "#059669" },
                      { value: "cancelled", label: "Cancelled", color: "#dc2626" }
                    ];
                    const currentStatusVal = projectStatus || "all";
                    const currentStatusObj = projectStatusOptions.find(o => o.value === currentStatusVal) || projectStatusOptions[0];

                    return (
                      <div style={{ position: "relative", display: "inline-block" }}>
                        <button
                          type="button"
                          onClick={() => setProjectStatusPopoverOpen((prev) => !prev)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "8px",
                            padding: "6px 12px",
                            borderRadius: "8px",
                            border: "1px solid var(--color-border, #cbd5e1)",
                            background: "var(--color-bg, #ffffff)",
                            color: "var(--color-text, #1e293b)",
                            fontSize: "0.85rem",
                            fontWeight: "500",
                            height: "36px",
                            cursor: "pointer"
                          }}
                        >
                          <span
                            style={{
                              width: "8px",
                              height: "8px",
                              borderRadius: "50%",
                              backgroundColor: currentStatusObj.color,
                              display: "inline-block"
                            }}
                          />
                          <span>{currentStatusObj.label}</span>
                          <ChevronDown size={14} style={{ opacity: 0.7, transform: projectStatusPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                        </button>

                        {projectStatusPopoverOpen ? (
                          <div
                            style={{
                              position: "absolute",
                              top: "calc(100% + 6px)",
                              left: 0,
                              zIndex: 1000,
                              width: "190px",
                              background: "var(--color-bg-elevated, #ffffff)",
                              border: "1px solid var(--color-border, #cbd5e1)",
                              borderRadius: "12px",
                              boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.18)",
                              padding: "6px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px"
                            }}
                          >
                            {projectStatusOptions.map((opt) => {
                              const isSelected = opt.value === currentStatusVal;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => {
                                    setProjectStatus(opt.value as ProjectStatus | "all");
                                    setProjectStatusPopoverOpen(false);
                                  }}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "10px",
                                    padding: "8px 10px",
                                    borderRadius: "6px",
                                    border: "none",
                                    background: isSelected ? "var(--color-bg-subtle, #f1f5f9)" : "transparent",
                                    color: isSelected ? "#0f766e" : "var(--color-text, #334155)",
                                    fontWeight: isSelected ? "600" : "400",
                                    fontSize: "0.825rem",
                                    cursor: "pointer",
                                    textAlign: "left",
                                    width: "100%"
                                  }}
                                >
                                  <span
                                    style={{
                                      width: "8px",
                                      height: "8px",
                                      borderRadius: "50%",
                                      backgroundColor: opt.color,
                                      display: "inline-block"
                                    }}
                                  />
                                  <span>{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}

                  {/* Search Bar Input */}
                  <div style={{ position: "relative" }}>
                    <Search size={15} style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)", color: "var(--color-text-muted, #64748b)" }} />
                    <input
                      type="text"
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      placeholder="Search projects..."
                      style={{
                        padding: "6px 12px 6px 32px",
                        borderRadius: "8px",
                        border: "1px solid var(--color-border, #cbd5e1)",
                        background: "var(--color-bg, #ffffff)",
                        fontSize: "0.85rem",
                        width: "200px",
                        height: "36px",
                        boxSizing: "border-box"
                      }}
                    />
                  </div>

                  {/* Create Project Button */}
                  <button
                    type="button"
                    onClick={() => {
                      setProjectEditorDetail(null);
                      navigateTo("project-create");
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "0 14px",
                      height: "36px",
                      borderRadius: "8px",
                      background: "#0f766e",
                      color: "#ffffff",
                      border: "none",
                      fontWeight: "600",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    <Plus size={15} />
                    <span>+ Create Project</span>
                  </button>
                </>
              ) : null}

              {/* Unified Sync CR Popover Button */}
              <div style={{ position: "relative" }}>
                <button
                  type="button"
                  className="primary sync-button"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    background: "#0f766e",
                    border: "none",
                    color: "#ffffff",
                    padding: "8px 18px",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    height: "36px"
                  }}
                  onClick={() => setSyncPopoverOpen((prev) => !prev)}
                >
                  <RefreshCw size={16} className={loading ? "spinner" : ""} />
                  <span>{loading ? "Syncing CR..." : "Sync CR"}</span>
                  <ChevronDown size={14} style={{ opacity: 0.8, transform: syncPopoverOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                </button>

                {syncPopoverOpen ? (
                  <div
                    className="sync-cr-popover-menu"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      right: 0,
                      zIndex: 1000,
                      width: "280px",
                      background: "var(--color-bg-elevated, #ffffff)",
                      border: "1px solid var(--color-border, #cbd5e1)",
                      borderRadius: "14px",
                      boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      textAlign: "left"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--color-border-soft, #e2e8f0)", paddingBottom: "8px" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)" }}>
                        Sync SAP CR Options
                      </span>
                    </div>

                    {/* Source Systems */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Source Systems
                      </label>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {systems.map((system) => (
                          <label
                            key={system.code}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "4px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--color-border, #cbd5e1)",
                              background: syncSystems.includes(system.code) ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                              fontSize: "0.78rem",
                              fontWeight: "600",
                              color: syncSystems.includes(system.code) ? "#0f766e" : "var(--color-text, #334155)",
                              cursor: system.enabled ? "pointer" : "not-allowed",
                              opacity: system.enabled ? 1 : 0.5
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={syncSystems.includes(system.code)}
                              disabled={!system.enabled}
                              onChange={() => setSyncSystems(toggleSystem(syncSystems, system.code))}
                              style={{ accentColor: "#0f766e", margin: 0 }}
                            />
                            {system.code}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Sync Mode */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                        Sync Mode
                      </label>
                      <select
                        value={syncMode}
                        onChange={(e) => setSyncMode(e.target.value as "incremental" | "full_period")}
                        style={{
                          padding: "6px 10px",
                          borderRadius: "6px",
                          border: "1px solid var(--color-border, #cbd5e1)",
                          background: "var(--color-bg, #ffffff)",
                          color: "var(--color-text, #111827)",
                          fontSize: "0.825rem",
                          width: "100%"
                        }}
                      >
                        <option value="incremental">Incremental</option>
                        <option value="full_period">Full by Period</option>
                      </select>
                    </div>

                    {/* Lookback Days or Period Inputs */}
                    {syncMode === "incremental" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>
                          Lookback Days
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={lookbackDays}
                          onChange={(e) => setLookbackDays(Number(e.target.value || 0))}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid var(--color-border, #cbd5e1)",
                            background: "var(--color-bg, #ffffff)",
                            color: "var(--color-text, #111827)",
                            fontSize: "0.825rem",
                            width: "100%"
                          }}
                        />
                      </div>
                    ) : (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>From</label>
                          <input
                            type="month"
                            value={syncFromPeriod}
                            onChange={(e) => setSyncFromPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <label style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--color-text-muted, #64748b)" }}>To</label>
                          <input
                            type="month"
                            value={syncToPeriod}
                            onChange={(e) => setSyncToPeriod(e.target.value)}
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border, #cbd5e1)", fontSize: "0.78rem" }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Sync Action Button */}
                    <button
                      type="button"
                      className="primary"
                      disabled={loading || syncSystems.length === 0}
                      onClick={() => {
                        setSyncPopoverOpen(false);
                        runSync();
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontWeight: "600",
                        fontSize: "0.85rem",
                        cursor: "pointer",
                        marginTop: "4px"
                      }}
                    >
                      <RefreshCw size={15} className={loading ? "spinner" : ""} />
                      <span>{loading ? "Syncing..." : "Sync CR Now"}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </header>

        {error ? <div className="notice">{error}</div> : null}
        {toast ? (
          <div className={`toast ${toast.type}`} role="status">
            {toast.type === "success" ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
            <span>{toast.message}</span>
          </div>
        ) : null}
        {runningSyncSystems.length > 0 || syncResult ? (
          <SyncRunSummary loading={runningSyncSystems.length > 0} systems={runningSyncSystems} result={syncResult} />
        ) : null}

        {view === "user-management" ? <UserManagementWorkspace
          currentUser={authUser}
          onSessionInvalidated={() => {
            setAuthUser(null);
            setView("dashboard");
          }}
        /> : view === "master-data" ? (
          <MasterDataWorkspace mode="master-data" isAdmin={authUser.role === "ADMIN"} username={authUser.username} permissions={authUser.permissions} />
        ) : view === "settings" ? (
          <MasterDataWorkspace mode="settings" isAdmin={authUser.role === "ADMIN"} username={authUser.username} permissions={authUser.permissions} />
        ) : view === "audit-log" ? (
          <AuditLogReport />
        ) : view === "mcp-access" ? (
          <McpAccessPage authUser={authUser} />
        ) : view === "dashboard" ? (
          <Dashboard
            dashboard={dashboard}
            requests={requests}
            trend={trend}
            trendFilters={trendFilters}
            onTrendFilters={setTrendFilters}
            onApplyTrend={() => load()}
            onTrendClick={openReportFromTrend}
            onIssueTrendClick={openIssueFromTrend}
            onMetricClick={openMetricPopup}
            onNavigateView={(v) => navigateTo(v)}
            onOpenChangeIssue={(issueId) => {
              if (!navigateTo("issue-change")) return;
              setExpandedSidebarGroup("issue");
              setChangeIssueInitialId(issueId);
            }}
          />
        ) : view === "cr-transport-create" ? (
          <CrTransportCreate
            targetSystem={crTargetSystem}
            onIncompleteChange={setCrTransportCreateIncomplete}
            onExistingRequestSelected={(requestNo) => openReportFromCrLink({ sap_system_code: "DEV", trkorr: requestNo })}
            onTargetSystemChange={(val) => {
              setCrTargetSystem(val);
              try { localStorage.setItem("cr_transport_target_system", val); } catch {}
            }}
            availableSystems={sapSystems}
            onRequestCreated={() => {
              setSyncRefreshToken((current) => current + 1);
              void Promise.all([
                can(authUser, "transport.view") ? loadReport({ ...filters, page: 1 }) : Promise.resolve(),
                can(authUser, "issue.view") ? loadIssues({ ...issueFilters, page: 1 }) : Promise.resolve()
              ]).catch((err) => setError(err instanceof Error ? err.message : String(err)));
            }}
          />
        ) : view === "cr-transport-release" ? (
          <CrTransportRelease
            targetSystem={crTargetSystem}
            onIncompleteChange={setCrTransportReleaseIncomplete}
            onTargetSystemChange={(val) => {
              setCrTargetSystem(val);
              try { localStorage.setItem("cr_transport_target_system", val); } catch {}
            }}
            availableSystems={sapSystems}
            refreshToken={releaseRefreshToken}
          />
        ) : view === "report" ? (
          <Report
            requests={requests}
            filters={draftFilters}
            pagination={pagination}
            loadingData={loading}
            onFilters={setDraftFilters}
            onPage={(page) => {
              const nextFilters = { ...filters, page };
              setFilters(nextFilters);
              loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
            }}
            onPageSize={(pageSize) => {
              const nextFilters = { ...filters, page: 1, pageSize };
              setFilters(nextFilters);
              setDraftFilters({ ...draftFilters, page: 1, pageSize });
              loadReport(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
            }}
            selected={selected}
            onSelect={setSelected}
            onCloseDetail={() => setSelected("")}
            selectedRequest={selectedRequest}
            detail={detail}
            loadingDetail={loadingDetail}
            onOpenIssue={openIssueFromCrLink}
            canUploadDocuments={can(authUser, "issue.edit")}
            onOpenProject={can(authUser, "project.view") ? openProject : undefined}
          />
        ) : view === "issue-display" ? (
          <IssueDisplay
            accessUser={authUser}
            issues={issues}
            filters={draftIssueFilters}
            visibleIssueColumns={visibleIssueColumns}
            pagination={issuePagination}
            loadingData={loading}
            selectedId={selectedIssueId}
            detail={issueDetail}
            loadingDetail={loadingIssueDetail}
            onFilters={setDraftIssueFilters}
            onSelect={setSelectedIssueId}
            onCloseDetail={() => setSelectedIssueId(null)}
            onOpenProject={can(authUser, "project.view") ? openProject : undefined}
            onProjectAssigned={(issueId, message) => {
              showToast("success", message);
              const failed = (err: unknown) => showToast("error", err instanceof Error ? err.message : String(err));
              if (selectedIssueId === issueId) fetchIssueDetail(issueId).then(setIssueDetail).catch(failed);
              loadIssues(issueFilters, { preserveSelection: true }).catch(failed);
            }}
            onChangeIssue={(issueId, item) => {
              setChangeIssueInitialId(issueId);
              setChangeIssueInitialAction("");
              setChangeIssueInitialItem(item || null);
              navigateTo("issue-change");
            }}
            onIssueAction={(issueId, action) => {
              setChangeIssueInitialId(issueId);
              setChangeIssueInitialAction(action);
              setChangeIssueInitialItem(null);
              navigateTo("issue-change");
            }}
            canSendReminder={can(authUser, "issue.reminder")}
            onSendReminder={async (issueId) => {
              try {
                const preview = await fetchIssueReminderPreview(issueId);
                setReportReminder({ issueId, preview, draft: { to: preview.to.join(", "), cc: preview.cc || "", bcc: preview.bcc || "", notes: preview.notesDraft, actions: preview.actions, otherAction: preview.otherAction } });
              } catch (err) { showToast("error", err instanceof Error ? err.message : String(err)); }
            }}
            onGenerateCrForm={async (issueId) => {
              setError("");
              try {
                await downloadCrTransportTemplate(issueId);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
            onGenerateUserCrForm={async (issueId) => {
              setError("");
              try {
                await downloadUserCrTemplate(issueId);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
            onGenerateUatForm={async (issueId) => {
              setError("");
              try {
                await downloadUatTemplate(issueId);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
            selectedBatchIssueIds={selectedBatchIssueIds}
            onSelectedBatchIssueIdsChange={setSelectedBatchIssueIds}
            onDownloadCrForms={async (issueIds) => {
              setConfirmModal({
                isOpen: true,
                title: "Download CR Transport Forms?",
                subtitle: "A single ZIP file will be created using the latest Issue data.",
                type: "primary",
                confirmText: "Download ZIP",
                cancelText: "Cancel",
                body: <div className="batchDownloadModalBody"><strong>{issueIds.length} Issues selected</strong><span>Each selected Issue will become one CR Transport Form (.docx).</span></div>,
                onConfirm: async () => {
                  setConfirmModal((current) => ({ ...current, confirmLoading: true }));
                  setError("");
                  try {
                    await downloadCrTransportBatch(issueIds);
                    setSelectedBatchIssueIds(new Set());
                    setConfirmModal((current) => ({ ...current, isOpen: false, confirmLoading: false }));
                  } catch (err) {
                    setConfirmModal((current) => ({ ...current, confirmLoading: false }));
                    setError(err instanceof Error ? err.message : String(err));
                  }
                }
              });
            }}
            onPage={(page) => {
              const nextFilters = { ...issueFilters, page };
              setIssueFilters(nextFilters);
              loadIssues(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
            }}
            onPageSize={(pageSize) => {
              const nextFilters = { ...issueFilters, page: 1, pageSize };
              setIssueFilters(nextFilters);
              setDraftIssueFilters({ ...draftIssueFilters, page: 1, pageSize });
              loadIssues(nextFilters).catch((err) => setError(err instanceof Error ? err.message : String(err)));
            }}
            onOpenCr={openReportFromCrLink}
          />
        ) : view === "issue-create" ? (
          <IssueEditor
            key={`issue-create-${issuePageRefreshToken}`}
            mode="create"
            detail={null}
            accessUser={authUser}
            counterModuleCode={createCounterModule || authUser?.oidcModules?.[0] || "ABAP"}
            layoutStyleOverride={createFormLayoutStyle}
            externalCreateMode={issueCreateMode}
            onExternalCreateModeChange={setIssueCreateMode}
            selectedBaseIssue={selectedBaseIssue}
            nextSubIssueNo={nextSubIssueNo}
            crTargetSystem={crTargetSystem}
            onTargetSystemChange={setCrTargetSystem}
            sapSystems={sapSystems}
            onNotify={showToast}
            onDirtyChange={setIssueFormDirty}
            onSave={async (payload) => {
              setError("");
              try {
                const saved = await saveIssue(payload);
                setIssueDetail(saved);
                setSelectedIssueId(saved.issue?.id || null);
                setChangeIssueInitialId(saved.issue?.id || null);
                setChangeIssueInitialAction("");
                setIssueFormDirty(false);
                setSyncRefreshToken((current) => current + 1);
                showToast("success", "Issue saved.");
                setView(canOpenView(authUser, "issue-change") ? "issue-change" : "issue-display");
                await Promise.all([
                  loadIssues({ ...issueFilters, page: 1 }),
                  can(authUser, "dashboard.view") ? loadDashboardData() : Promise.resolve()
                ]);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        ) : view === "project-report" ? (
          <ProjectReport
            q={projectSearch}
            status={projectStatus}
            userRole={authUser.role}
            permissions={authUser.permissions}
            onCreate={() => {
              setProjectEditorDetail(null);
              navigateTo("project-create");
            }}
            onChange={openProjectEditor}
            onOpenIssue={openIssueFromProjectLink}
            onOpenIncompleteItem={openIncompleteIssueFromProject}
            onDeleted={() => {
              showToast("success", "Project deleted.");
              setProjectEditorDetail(null);
              setView("project-report");
            }}
          />
        ) : view === "project-create" ? (
          <ProjectEditor
            mode="create"
            onDirtyChange={setProjectFormDirty}
            onCancel={() => navigateTo("project-report")}
            onSaved={(saved) => {
              setProjectFormDirty(false);
              setProjectEditorDetail(saved);
              showToast("success", "Project created.");
              setView(canOpenView(authUser, "project-change") ? "project-change" : "project-report");
            }}
          />
        ) : view === "project-change" ? (
          projectEditorDetail ? <ProjectEditor
            mode="change"
            detail={projectEditorDetail}
            onDirtyChange={setProjectFormDirty}
            onCancel={() => navigateTo("project-report")}
            onSaved={(saved) => {
              setProjectFormDirty(false);
              setProjectEditorDetail(saved);
              showToast("success", "Project saved.");
            }}
          /> : <ProjectReport
            q={projectSearch}
            status={projectStatus}
            userRole={authUser.role}
            permissions={authUser.permissions}
            onChange={openProjectEditor}
            onOpenIssue={openIssueFromProjectLink}
            onOpenIncompleteItem={openIncompleteIssueFromProject}
            onDeleted={() => {
              showToast("success", "Project deleted.");
              setView("project-report");
            }}
          />
        ) : (
          <ChangeIssue
            key={`issue-change-${issuePageRefreshToken}`}
            initialIssueId={changeIssueInitialId}
            layoutStyleOverride={changeFormLayoutStyle}
            initialAction={changeIssueInitialAction}
            initialIncompleteItem={changeIssueInitialItem}
            refreshToken={syncRefreshToken}
            crTargetSystem={crTargetSystem}
            onTargetSystemChange={setCrTargetSystem}
            sapSystems={sapSystems}
            onNotify={showToast}
            canSendReminder={can(authUser, "issue.reminder")}
            accessUser={authUser}
            onDirtyChange={setIssueFormDirty}
            onSave={async (payload) => {
              setError("");
              try {
                const saved = await saveIssue(payload);
                setIssueDetail(saved);
                setSelectedIssueId(saved.issue?.id || null);
                setChangeIssueInitialId(saved.issue?.id || null);
                setChangeIssueInitialAction("");
                setIssueFormDirty(false);
                setSyncRefreshToken((current) => current + 1);
                showToast("success", "Issue saved.");
                setView(canOpenView(authUser, "issue-change") ? "issue-change" : "issue-display");
                await Promise.all([
                  loadIssues({ ...issueFilters, page: 1 }),
                  can(authUser, "dashboard.view") ? loadDashboardData() : Promise.resolve()
                ]);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
            onCancel={async (id, reason) => {
              setError("");
              try {
                await cancelIssueRequest(id, reason);
                setIssueDetail(null);
                setSelectedIssueId(null);
                setIssueFormDirty(false);
                showToast("success", "Issue cancelled.");
                setView("issue-display");
                await Promise.all([
                  loadIssues({ ...issueFilters, page: 1 }),
                  can(authUser, "dashboard.view") ? loadDashboardData() : Promise.resolve()
                ]);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
            onDelete={async (id) => {
              setError("");
              try {
                await deleteIssueRequest(id);
                setIssueDetail(null);
                setSelectedIssueId(null);
                setIssueFormDirty(false);
                showToast("success", "Issue deleted.");
                setView("issue-display");
                await Promise.all([
                  loadIssues({ ...issueFilters, page: 1 }),
                  can(authUser, "dashboard.view") ? loadDashboardData() : Promise.resolve()
                ]);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        )}
      </section>
      {metricModal.isOpen && (
        <UIModal
          isOpen={metricModal.isOpen}
          onClose={() => setMetricModal(prev => ({ ...prev, isOpen: false }))}
          title={`${metricModal.title} (${metricModalData.total} Data)`}
          subtitle={`Click on any row to open ${metricModal.kind === "cr" ? "CR Transport" : "Issue"} details`}
          type="primary"
          cancelText="Close"
          maxWidth="980px"
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "14px", width: "100%" }}>
            <div style={{ position: "relative", width: "100%" }}>
              <Search size={16} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#64748b" }} />
              <input
                type="text"
                placeholder="Search by number, description, owner/ABAPer..."
                value={metricModalData.search}
                onChange={(e) => setMetricModalData(prev => ({ ...prev, search: e.target.value }))}
                style={{ padding: "9px 12px 9px 36px", borderRadius: "8px", border: "1px solid #cbd5e1", width: "100%", boxSizing: "border-box", fontSize: "0.875rem" }}
              />
            </div>

            {metricModalData.loading ? (
              <TableDataLoader text="Loading data list..." />
            ) : metricModal.kind === "cr" ? (
              <div style={{ overflowY: "auto", maxHeight: "420px", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
                <table className="report-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                  <thead style={{ background: "#f8fafc", position: "sticky", top: 0, zIndex: 1, borderBottom: "1px solid #e2e8f0" }}>
                    <tr>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: "130px" }}>CR NUMBER</th>
                      <th style={{ padding: "10px 14px", textAlign: "left" }}>DESCRIPTION</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: "140px" }}>LINKED ISSUE</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: "130px" }}>OWNER</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: "100px" }}>STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(metricModalData.crs || []).length === 0 ? (
                      <tr><td colSpan={5} style={{ padding: "24px", textAlign: "center", color: "#64748b" }}>No data found.</td></tr>
                    ) : (
                      (metricModalData.crs || [])
                        .filter(c => !metricModalData.search || `${c.trkorr} ${c.description} ${c.owner} ${c.linked_issue_key || ""} ${c.linked_issue_name || ""}`.toLowerCase().includes(metricModalData.search.toLowerCase()))
                        .slice(0, 100)
                        .map((c) => (
                          <tr
                            key={`${c.sap_system_code}-${c.trkorr}`}
                            className="popup-table-row"
                            onClick={() => {
                              setMetricModal(prev => ({ ...prev, isOpen: false }));
                              if (c.linked_issue_id) {
                                setChangeIssueInitialId(c.linked_issue_id);
                                setChangeIssueInitialAction("");
                                setChangeIssueInitialItem(null);
                                navigateTo("issue-change");
                              } else {
                                openReportFromCrLink({ trkorr: c.trkorr, sap_system_code: c.sap_system_code });
                              }
                            }}
                          >
                            <td style={{ padding: "10px 14px", fontWeight: "700", color: "#0f766e" }}>{c.trkorr}</td>
                            <td style={{ padding: "10px 14px", color: "#1e293b" }}>{c.description}</td>
                            <td style={{ padding: "10px 14px", color: c.linked_issue_key ? "#2563eb" : "#94a3b8", fontWeight: c.linked_issue_key ? "600" : "400" }}>{c.linked_issue_key || "-"}</td>
                            <td style={{ padding: "10px 14px", color: "#475569" }}>{c.owner}</td>
                            <td style={{ padding: "10px 14px", textAlign: "center" }}><Status value={c.status_group} /></td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ overflowY: "auto", maxHeight: "420px", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
                <table className="report-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                  <thead style={{ background: "#f8fafc", position: "sticky", top: 0, zIndex: 1, borderBottom: "1px solid #e2e8f0" }}>
                    <tr>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: "120px" }}>ISSUE KEY</th>
                      <th style={{ padding: "10px 14px", textAlign: "left" }}>ISSUE NAME</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: "160px" }}>ABAPER</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: "140px" }}>LINKED CR</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: "120px" }}>STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const filteredIssues = (metricModalData.issues || []).filter((i) => {
                        if (!metricModalData.search) return true;
                        const query = metricModalData.search.toLowerCase();
                        const searchStr = `${i.issue_key} ${i.issue_name} ${i.abaper_name_snapshot || "unassigned"} ${i.primary_cr || ""} ${i.requester_name_snapshot || ""}`.toLowerCase();
                        return searchStr.includes(query);
                      });
                      if (filteredIssues.length === 0) {
                        return <tr><td colSpan={5} style={{ padding: "24px", textAlign: "center", color: "#64748b" }}>No data found.</td></tr>;
                      }
                      return filteredIssues.slice(0, 100).map((i) => (
                        <tr
                          key={i.id}
                          className="popup-table-row"
                          onClick={() => {
                            setMetricModal(prev => ({ ...prev, isOpen: false }));
                            setChangeIssueInitialId(i.id);
                            setChangeIssueInitialAction("");
                            setChangeIssueInitialItem(null);
                            navigateTo("issue-change");
                          }}
                        >
                          <td style={{ padding: "10px 14px", fontWeight: "700", color: "#0f766e" }}>{i.issue_key}</td>
                          <td style={{ padding: "10px 14px", color: "#1e293b" }}>{i.issue_name}</td>
                          <td style={{ padding: "10px 14px", color: "#475569" }}>{i.abaper_name_snapshot || "Unassigned"}</td>
                          <td style={{ padding: "10px 14px", color: "#475569", fontWeight: "600" }}>{i.primary_cr || "-"}</td>
                          <td style={{ padding: "10px 14px", textAlign: "center" }}><Status value={i.issue_status || "open"} /></td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </UIModal>
      )}
      {showBaseIssueModal && (
        <UIModal
          isOpen={showBaseIssueModal}
          onClose={() => setShowBaseIssueModal(false)}
          title="Select Base Issue to Attach Sub-Issue To"
          subtitle="Search and select an existing issue to create a sub-issue under it"
          type="primary"
          cancelText="Cancel"
          maxWidth="620px"
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "14px", width: "100%", padding: "4px 0" }}>
            <div style={{ position: "relative", width: "100%" }}>
              <Search size={16} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#64748b" }} />
              <input
                type="text"
                autoFocus
                placeholder="Search by issue number (e.g. 26032), key, or title..."
                value={baseIssueSearch}
                onChange={(e) => setBaseIssueSearch(e.target.value)}
                style={{ padding: "10px 12px 10px 38px", borderRadius: "8px", border: "1px solid #cbd5e1", width: "100%", boxSizing: "border-box", fontSize: "0.875rem" }}
              />
            </div>

            <div style={{ maxHeight: "340px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
              {baseIssueCandidates.map((issue) => {
                const isSelected = selectedBaseIssue?.id === issue.id;
                return (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => selectTopBaseIssue(issue)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      borderRadius: "8px",
                      border: isSelected ? "2px solid #0f766e" : "1px solid var(--color-border, #e2e8f0)",
                      background: isSelected ? "#f0fdf4" : "var(--color-bg, #ffffff)",
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "all 0.15s ease"
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <strong style={{ color: "#0f766e", fontSize: "0.95rem" }}>{issue.issue_key}</strong>
                        <span style={{ fontSize: "0.75rem", padding: "2px 8px", borderRadius: "12px", background: "var(--color-bg-subtle, #e2e8f0)", color: "#475569" }}>
                          {formatStatusLabel(issue.issue_status)}
                        </span>
                      </div>
                      <span style={{ color: "var(--color-text, #334155)", fontSize: "0.85rem" }}>{issue.issue_name}</span>
                    </div>
                    {isSelected ? <CheckCircle2 size={18} color="#0f766e" /> : null}
                  </button>
                );
              })}
              {baseIssueCandidates.length === 0 ? (
                <div style={{ padding: "24px", textAlign: "center", color: "#64748b", fontSize: "0.875rem" }}>
                  {loadingBaseIssueCandidates ? "Searching issues..." : "No issues found."}
                </div>
              ) : null}
            </div>
          </div>
        </UIModal>
      )}
      <UIModal
        isOpen={Boolean(reportReminder)}
        onClose={() => setReportReminder(null)}
        title="Generate Reminder Email"
        subtitle={reportReminder?.preview.subject}
        type="primary"
        maxWidth="680px"
        confirmText="Send Email"
        cancelText="Close"
        confirmLoading={reportReminderSending}
        confirmDisabled={!reportReminder?.draft.to.trim() || !reportReminder.draft.actions.length || (reportReminder.draft.actions.includes("other") && !reportReminder.draft.otherAction.trim())}
        onConfirm={async () => {
          if (!reportReminder) return;
          setReportReminderSending(true);
          try {
            await sendIssueReminder(reportReminder.issueId, reportReminder.draft);
            showToast("success", "Reminder email sent successfully.");
            setReportReminder(null);
          } catch (err) { showToast("error", err instanceof Error ? err.message : String(err)); }
          finally { setReportReminderSending(false); }
        }}
      >
        {reportReminder ? <div style={{ display: "grid", gap: "14px" }}>
          {reportReminder.preview.skippedRecipients.length ? <div><strong>Skipped:</strong> {reportReminder.preview.skippedRecipients.join(", ")}</div> : null}
          <ReminderEmailFields draft={reportReminder.draft} onChange={(draft) => setReportReminder({ ...reportReminder, draft })} aiBusy={reportReminderAiBusy} onDraftWithAi={async () => {
            setReportReminderAiBusy(true);
            try { const result = await draftIssueReminderWithAi(reportReminder.issueId, reportReminder.draft); setReportReminder((current) => current ? { ...current, draft: { ...current.draft, notes: result.notes } } : current); }
            catch (err) { showToast("error", err instanceof Error ? err.message : String(err)); }
            finally { setReportReminderAiBusy(false); }
          }} />
        </div> : null}
      </UIModal>
      <UIModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
        title={confirmModal.title}
        subtitle={confirmModal.subtitle}
        type={confirmModal.type || "warning"}
        confirmText={confirmModal.confirmText || "Ya, Lanjutkan"}
        cancelText={confirmModal.cancelText || "Batal"}
        confirmLoading={confirmModal.confirmLoading}
        onConfirm={confirmModal.onConfirm}
      >
        {confirmModal.body}
      </UIModal>
        <UIModal
          isOpen={showCreateModuleModal}
          onClose={() => {
            if (!createCounterModule && authUser?.oidcModules?.length) {
              setCreateCounterModule(authUser.oidcModules[0]);
            }
            setShowCreateModuleModal(false);
          }}
          title="Pilih Modul Issue"
          subtitle="Anda terdaftar di beberapa modul. Pilih modul untuk penomoran Issue baru."
          type="info"
          confirmText="Tutup"
          onConfirm={() => {
            if (!createCounterModule && authUser?.oidcModules?.length) {
              setCreateCounterModule(authUser.oidcModules[0]);
            }
            setShowCreateModuleModal(false);
          }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "10px", paddingTop: "6px" }}>
            {(authUser?.oidcModules || []).map((modCode) => {
              const active = createCounterModule === modCode;
              return (
                <button
                  key={modCode}
                  type="button"
                  onClick={() => {
                    setCreateCounterModule(modCode);
                    setShowCreateModuleModal(false);
                  }}
                  style={{
                    padding: "12px 14px",
                    borderRadius: "10px",
                    border: active ? "2px solid #0f766e" : "1px solid #cbd5e1",
                    background: active ? "#f0fdf4" : "#ffffff",
                    color: active ? "#0f766e" : "#0f172a",
                    fontWeight: "700",
                    fontSize: "0.95rem",
                    cursor: "pointer"
                  }}
                >
                  {modCode}
                </button>
              );
            })}
          </div>
        </UIModal>
    </main>
  );
}

function SyncRunSummary({
  loading,
  systems,
  result
}: {
  loading: boolean;
  systems: string[];
  result: SyncCrResult | null;
}) {
  if (loading) {
    return (
      <section className="sync-summary">
        <div>
          <strong>Sync CR running</strong>
          <span>Waiting for SAP response and updating PostgreSQL cache.</span>
        </div>
        <div className="sync-summary-list">
          {systems.map((system) => (
            <span className="sync-summary-chip" key={system}>
              {system}<Status value="running" />
            </span>
          ))}
        </div>
      </section>
    );
  }

  if (!result) return null;
  return (
    <section className="sync-summary">
      <div>
        <strong>Last manual sync result</strong>
        <span>{result.requestCount} CR updated from selected SAP system(s).</span>
      </div>
      <div className="sync-summary-list">
        {result.results.map((item) => (
          <span className="sync-summary-chip" key={`${item.systemCode}-${item.syncRunId}`}>
            {item.systemCode}
            <Status value={item.status} />
            <small>{item.requestCount} CR</small>
            <small>{periodLabel(item.period)}</small>
          </span>
        ))}
        {(result.lifecycleResults || []).map((item) => (
          <span className="sync-summary-chip" key={`lifecycle-${item.targetSystemCode}`}>
            {item.targetSystemCode} lifecycle
            <Status value={item.evidenceSource === "confirmed" ? "success" : "unknown"} />
            <small>{item.evidenceSource === "confirmed" ? `${item.logCount || 0} log` : "Fallback inferred"}</small>
            {item.orphanImportsFound ? <small>{item.orphanImportsRecovered || 0}/{item.orphanImportsFound} orphan recovered</small> : null}
            <small>{periodLabel(item.period)}</small>
          </span>
        ))}
      </div>
    </section>
  );
}

function Dashboard({
  dashboard,
  requests,
  trend,
  trendFilters,
  onTrendFilters,
  onApplyTrend,
  onTrendClick,
  onIssueTrendClick,
  onMetricClick,
  onNavigateView,
  onOpenChangeIssue
}: {
  dashboard: DashboardData | null;
  requests: CrRequest[];
  trend: StatusTrendData | null;
  trendFilters: { fromPeriod: string; toPeriod: string };
  onTrendFilters: (filters: { fromPeriod: string; toPeriod: string }) => void;
  onApplyTrend: () => void;
  onTrendClick: (status: string, monthStart: string) => void;
  onIssueTrendClick: (status: string, monthStart: string) => void;
  onMetricClick?: (title: string, kind: "cr" | "issue", filters: CrFilters | IssueFilters) => void;
  onNavigateView?: (view: View) => void;
  onOpenChangeIssue?: (issueId: number) => void;
}) {
  const outstanding = dashboard?.byStatus.find((row) => row.status_group === "outstanding")?.count || 0;
  const released = dashboard?.byStatus.find((row) => row.status_group === "released")?.count || 0;
  const issueInsights = dashboard?.issueInsights;
  const leaderInsights = dashboard?.leaderInsights;
  const issueStatusCount = (status: string) => issueInsights?.byStatus.find((row) => row.issue_status === status)?.count || 0;
  const issueLifecycleCount = (status: string) => issueInsights?.byLifecycle.find((row) => row.lifecycle_status === status)?.count || 0;

  const getActivityStyle = (type: string) => {
    switch (type?.toLowerCase()) {
      case 'issue':
        return { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe', label: 'ISSUE' };
      case 'project':
        return { bg: '#faf5ff', color: '#7e22ce', border: '#e9d5ff', label: 'PROJECT' };
      case 'sync':
        return { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0', label: 'SYNC' };
      case 'auth':
        return { bg: '#fff7ed', color: '#c2410c', border: '#ffedd5', label: 'AUTH' };
      case 'master_data':
        return { bg: '#ccfbf1', color: '#0f766e', border: '#99f6e4', label: 'MASTER DATA' };
      case 'setting':
        return { bg: '#f1f5f9', color: '#334155', border: '#cbd5e1', label: 'SETTING' };
      default:
        return { bg: '#f3f4f6', color: '#374151', border: '#e5e7eb', label: (type || 'SYSTEM').toUpperCase().replace('_', ' ') };
    }
  };

  const formatRelativeTime = (dateStr?: string) => {
    if (!dateStr) return '';
    try {
      const diffMs = Date.now() - new Date(dateStr).getTime();
      const diffSec = Math.floor(diffMs / 1000);
      if (diffSec < 60) return 'Just now';
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return `${diffMin}m ago`;
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return `${diffHr}h ago`;
      const diffDays = Math.floor(diffHr / 24);
      return `${diffDays}d ago`;
    } catch {
      return dateStr;
    }
  };

  const abaperWorkloadData = leaderInsights?.abaperWorkload || [];
  const topRequestersData = leaderInsights?.topRequesters || [];

  const [requesterFilter, setRequesterFilter] = useState<"open" | "done" | "all">("open");

  const filteredRequesters = topRequestersData
    .map((req) => {
      const issueCount = requesterFilter === "open"
        ? (req.open_count ?? req.count ?? 0)
        : requesterFilter === "done"
        ? (req.done_count ?? 0)
        : (req.total_count ?? req.count ?? 0);
      return { name: req.name, count: issueCount };
    })
    .filter((req) => req.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return (
    <div className="dashboard-grid">
      {/* ABAP Leader Top Metrics */}
      <h2 className="dashboard-section-title" style={{ gridColumn: "1 / -1", margin: "16px 0 4px" }}>
        <span>SAP Transport & CR Overview</span>
      </h2>

      <div className="summary-metrics-bar">
        <Metric label="Outstanding" value={outstanding} onClick={() => onMetricClick?.("Outstanding CR Transports", "cr", { sapSystemCode: "DEV", status: "outstanding" })} />
        <Metric label="Released" value={released} onClick={() => onMetricClick?.("Released CR Transports", "cr", { sapSystemCode: "DEV", status: "released" })} />
        <Metric label="Aging > 14 Days" value={dashboard?.aging?.older_than_14_days || 0} onClick={() => onMetricClick?.("Aging > 14 Days CR Transports", "cr", { sapSystemCode: "DEV", status: "outstanding", agingDays: 14 })} />
        <Metric label="Pending to QA" value={dashboard?.landscape?.pending_qa || 0} onClick={() => onMetricClick?.("Pending to QA CR Transports", "cr", { sapSystemCode: "DEV", status: "all", lifecycleStatus: "pending_qa" })} />
        <Metric label="Pending to PRD" value={dashboard?.landscape?.pending_prd || 0} onClick={() => onMetricClick?.("Pending to PRD CR Transports", "cr", { sapSystemCode: "DEV", status: "all", lifecycleStatus: "pending_prd" })} />
      </div>
      
      <section className="panel chart-panel">
        <div className="panel-heading">
          <div>
            <h2>CR Status Trend</h2>
            <p>{periodRangeLabel(trendFilters)} - Parent CR only</p>
          </div>
          <div className="chart-filters">
            <label>
              From Period
              <input type="month" value={trendFilters.fromPeriod} onChange={(event) => onTrendFilters({ ...trendFilters, fromPeriod: event.target.value })} />
            </label>
            <label>
              To Period
              <input type="month" value={trendFilters.toPeriod} onChange={(event) => onTrendFilters({ ...trendFilters, toPeriod: event.target.value })} />
            </label>
            <button className="secondary" onClick={onApplyTrend}><Search size={15} /> Apply</button>
          </div>
        </div>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={trend?.rows || []}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="month_label" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Legend />
              <Bar dataKey="outstanding" fill="#e0a11b" name="Outstanding" radius={[4, 4, 0, 0]} onClick={(data) => onTrendClick("outstanding", data.payload.month_start)} />
              <Bar dataKey="released" fill="#0f766e" name="Released" radius={[4, 4, 0, 0]} onClick={(data) => onTrendClick("released", data.payload.month_start)} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* ABAPer Leader Workload & Requesters Section */}
      <h2 className="dashboard-section-title" style={{ gridColumn: "1 / -1", margin: "16px 0 4px" }}>ABAP Team & Workload Insights</h2>
      
      <div style={{ gridColumn: "1 / -1", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "1.25rem" }}>
        {/* ABAPer Active Workload Chart */}
        <section className="panel" style={{ margin: 0, display: "flex", flexDirection: "column" }}>
          <div className="panel-heading" style={{ marginBottom: "1rem" }}>
            <div>
              <h2>ABAPer Active Task Load</h2>
              <p>Active issues per developer (Open vs In Progress)</p>
            </div>
          </div>
          <div className="chart-wrap" style={{ flex: 1, display: "flex", alignItems: "center" }}>
            {abaperWorkloadData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={abaperWorkloadData} layout="vertical" margin={{ left: 10, right: 20, top: 10, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="2 2" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} />
                  <YAxis dataKey="name" type="category" width={150} tick={{ fontSize: 12, fill: "var(--color-text)" }} />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="open"
                    stackId="a"
                    fill="#6ee7b7"
                    name="Open"
                    radius={[0, 0, 0, 0]}
                    style={{ cursor: "pointer" }}
                    onClick={(data) => {
                      if (data?.payload?.name) {
                        const name = data.payload.name;
                        onMetricClick?.(`Open Issues for ABAPer: ${name}`, "issue", { abaper: name, status: "open" });
                      }
                    }}
                  />
                  <Bar
                    dataKey="in_progress"
                    stackId="a"
                    fill="#0f766e"
                    name="In Progress"
                    radius={[0, 4, 4, 0]}
                    style={{ cursor: "pointer" }}
                    onClick={(data) => {
                      if (data?.payload?.name) {
                        const name = data.payload.name;
                        onMetricClick?.(`In Progress Issues for ABAPer: ${name}`, "issue", { abaper: name, status: "in_progress" });
                      }
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ padding: "2rem", textAlign: "center", color: "var(--color-text-muted)", width: "100%" }}>No active ABAPer tasks recorded.</div>
            )}
          </div>
        </section>

        {/* Top Requesters List */}
        <section className="panel" style={{ margin: 0, display: "flex", flexDirection: "column" }}>
          <div className="panel-heading" style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <h2>Top Requesters / Functional Leads</h2>
              <p>Highest volume issue submission by requester (Click to view issues)</p>
            </div>
            <div style={{ display: "flex", background: "var(--color-bg-subtle, #f1f5f9)", padding: "3px", borderRadius: "8px", fontSize: "0.75rem", border: "1px solid var(--color-border, #e2e8f0)" }}>
              <button
                type="button"
                onClick={() => setRequesterFilter("open")}
                style={{
                  padding: "4px 12px",
                  borderRadius: "6px",
                  border: "none",
                  background: requesterFilter === "open" ? "var(--color-bg-elevated, #ffffff)" : "transparent",
                  color: requesterFilter === "open" ? "var(--color-primary, #2563eb)" : "var(--color-text-muted)",
                  fontWeight: requesterFilter === "open" ? "700" : "500",
                  cursor: "pointer",
                  boxShadow: requesterFilter === "open" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                  transition: "all 0.15s ease"
                }}
              >
                Open
              </button>
              <button
                type="button"
                onClick={() => setRequesterFilter("done")}
                style={{
                  padding: "4px 12px",
                  borderRadius: "6px",
                  border: "none",
                  background: requesterFilter === "done" ? "var(--color-bg-elevated, #ffffff)" : "transparent",
                  color: requesterFilter === "done" ? "var(--color-primary, #2563eb)" : "var(--color-text-muted)",
                  fontWeight: requesterFilter === "done" ? "700" : "500",
                  cursor: "pointer",
                  boxShadow: requesterFilter === "done" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                  transition: "all 0.15s ease"
                }}
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => setRequesterFilter("all")}
                style={{
                  padding: "4px 12px",
                  borderRadius: "6px",
                  border: "none",
                  background: requesterFilter === "all" ? "var(--color-bg-elevated, #ffffff)" : "transparent",
                  color: requesterFilter === "all" ? "var(--color-primary, #2563eb)" : "var(--color-text-muted)",
                  fontWeight: requesterFilter === "all" ? "700" : "500",
                  cursor: "pointer",
                  boxShadow: requesterFilter === "all" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                  transition: "all 0.15s ease"
                }}
              >
                All
              </button>
            </div>
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-around", gap: "0.75rem", padding: "0.25rem 0 0.5rem" }}>
            {filteredRequesters.length > 0 ? (
              filteredRequesters.map((req, idx) => {
                const maxCount = filteredRequesters[0]?.count || 1;
                const percentage = Math.round((req.count / maxCount) * 100);
                const rankBadgeStyle = idx === 0
                  ? { bg: "#fef3c7", color: "#b45309", border: "#fde68a" }
                  : idx === 1
                  ? { bg: "#f1f5f9", color: "#475569", border: "#cbd5e1" }
                  : idx === 2
                  ? { bg: "#ffedd5", color: "#c2410c", border: "#fed7aa" }
                  : { bg: "#f8fafc", color: "#64748b", border: "#e2e8f0" };

                return (
                  <div
                    key={req.name}
                    onClick={() => {
                      onMetricClick?.(
                        `Issues by Requester: ${req.name} (${requesterFilter.toUpperCase()})`,
                        "issue",
                        {
                          requester: req.name,
                          status: requesterFilter === "done" ? "ok" : requesterFilter === "open" ? "active" : "all"
                        }
                      );
                    }}
                    title="Click to view detailed issues"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                      cursor: "pointer",
                      padding: "4px 6px",
                      borderRadius: "6px",
                      transition: "background 0.15s ease"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.875rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "0.7rem", fontWeight: "700", padding: "2px 7px", borderRadius: "10px", background: rankBadgeStyle.bg, color: rankBadgeStyle.color, border: `1px solid ${rankBadgeStyle.border}` }}>
                          #{idx + 1}
                        </span>
                        <span style={{ fontWeight: "600", color: "var(--color-text-heading)" }}>{req.name}</span>
                      </div>
                      <span style={{ fontWeight: "700", color: "#0f766e", fontSize: "0.85rem", background: "#f0fdfa", padding: "2px 10px", borderRadius: "12px", border: "1px solid #99f6e4" }}>
                        {req.count} {req.count === 1 ? "Issue" : "Issues"} &rarr;
                      </span>
                    </div>
                    <div style={{ background: "var(--color-bg-subtle, #f1f5f9)", height: "8px", borderRadius: "4px", overflow: "hidden" }}>
                      <div style={{ width: `${percentage}%`, height: "100%", background: "linear-gradient(90deg, #6ee7b7, #0f766e)", borderRadius: "4px", transition: "width 0.3s ease" }} />
                    </div>
                  </div>
                );
              })
            ) : (
              <div style={{ padding: "2rem", textAlign: "center", color: "var(--color-text-muted)", margin: "auto" }}>No requester data available for this filter.</div>
            )}
          </div>
        </section>
      </div>

      {/* Issue Overview Section - Responsive Side-by-Side & Horizontal Row Layout */}
      <h2 className="dashboard-section-title" style={{ gridColumn: "1 / -1", margin: "20px 0 12px" }}>Issue Overview</h2>

      {/* Row 1 on Desktop: Workflow Status (Left) & Data Audit (Right) side-by-side */}
      <div className="overview-split-row">
        {/* Left Column: Workflow Status (4 cards) */}
        <div className="overview-split-col-4">
          <div style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)", textTransform: "uppercase", marginBottom: "8px" }}>
            Workflow Status
          </div>
          <div className="summary-metrics-bar-4">
            <Metric label="Open Issues" value={issueStatusCount("open")} onClick={() => onMetricClick?.("Open Issues List", "issue", { status: "open" })} />
            <Metric label="In Progress Issues" value={issueStatusCount("in_progress")} onClick={() => onMetricClick?.("In Progress Issues List", "issue", { status: "in_progress" })} />
            <Metric label="OK Issues" value={issueStatusCount("ok")} onClick={() => onMetricClick?.("OK Issues List", "issue", { status: "ok" })} />
            <Metric label="Cancelled / Excluded" value={issueLifecycleCount("cancelled")} onClick={() => onMetricClick?.("Cancelled / Excluded Issues List", "issue", { status: "cancelled" })} />
          </div>
        </div>

        {/* Right Column: Data Completeness Audit (3 cards) */}
        <div className="overview-split-col-3">
          <div style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)", textTransform: "uppercase", marginBottom: "8px" }}>
            Data Completeness Audit
          </div>
          <div className="summary-metrics-bar-3">
            <Metric label="Complete Issues" value={issueInsights?.completion?.complete || 0} onClick={() => onMetricClick?.("Complete Issues List", "issue", { status: "all", completionStatus: "complete" })} />
            <Metric label="Incomplete Issues" value={issueInsights?.completion?.incomplete || 0} onClick={() => onMetricClick?.("Incomplete Active Issues List", "issue", { status: "all", completionStatus: "incomplete" })} />
            <Metric label="Cancelled / Excluded" value={issueLifecycleCount("cancelled")} onClick={() => onMetricClick?.("Cancelled / Excluded Issues List", "issue", { status: "cancelled" })} />
          </div>
        </div>
      </div>

      {/* Row 2: CR SAP Lifecycle (6 cards spread horizontally to the right) */}
      <div style={{ gridColumn: "1 / -1", marginBottom: "20px" }}>
        <div style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em", color: "var(--color-text-muted, #64748b)", textTransform: "uppercase", marginBottom: "8px" }}>
          CR SAP Lifecycle
        </div>
        <div className="summary-metrics-bar-6">
          <Metric label="No CR Assigned" value={issueLifecycleCount("no_cr")} onClick={() => onMetricClick?.("Issues with No CR Assigned", "issue", { lifecycleStatus: "no_cr" })} />
          <Metric label="CR Created" value={issueLifecycleCount("created")} onClick={() => onMetricClick?.("Issues with CR Created", "issue", { lifecycleStatus: "created" })} />
          <Metric label="CR Released" value={issueLifecycleCount("released")} onClick={() => onMetricClick?.("Issues with CR Released", "issue", { lifecycleStatus: "released" })} />
          <Metric label="CR In QA" value={issueLifecycleCount("in_qa")} onClick={() => onMetricClick?.("Issues with CR In QA", "issue", { lifecycleStatus: "in_qa" })} />
          <Metric label="CR In PRD" value={issueLifecycleCount("in_prd")} onClick={() => onMetricClick?.("Issues with CR In PRD", "issue", { lifecycleStatus: "in_prd" })} />
          <Metric label="Cancelled / Excluded" value={issueLifecycleCount("cancelled")} onClick={() => onMetricClick?.("Cancelled / Excluded Issues List", "issue", { status: "cancelled" })} />
        </div>
      </div>

      <section className="panel chart-panel">
        <div className="panel-heading">
          <div>
            <h2>Issue Status Trend</h2>
            <p>Last 6 months by issue created timestamp</p>
          </div>
        </div>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={issueInsights?.trend || []}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="month_label" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Legend />
              <Bar dataKey="open" fill="#93c5fd" name="Open" radius={[4, 4, 0, 0]} onClick={(data) => onIssueTrendClick("open", data.payload.month_start)} />
              <Bar dataKey="in_progress" fill="#e0a11b" name="In Progress" radius={[4, 4, 0, 0]} onClick={(data) => onIssueTrendClick("in_progress", data.payload.month_start)} />
              <Bar dataKey="ok" fill="#0f766e" name="OK" radius={[4, 4, 0, 0]} onClick={(data) => onIssueTrendClick("ok", data.payload.month_start)} />
              <Bar dataKey="cancelled" fill="#b91c1c" name="Cancelled" radius={[4, 4, 0, 0]} onClick={(data) => onIssueTrendClick("cancelled", data.payload.month_start)} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Recent CR Activity Section */}
      <section className="panel wide">
        <h2>Recent CR Activity</h2>
        <div className="rows">
          {(dashboard?.recentActivity || requests.slice(0, 8)).map((request) => {
            const issueId = request.linked_issue_id || (request as CrRequest).linked_issue_id;
            return (
              <div
                className="row"
                key={`${request.sap_system_code}-${request.trkorr}`}
                onClick={() => {
                  if (issueId) {
                    onOpenChangeIssue?.(issueId);
                  } else {
                    onMetricClick?.(`CR ${request.trkorr}`, "cr", { sapSystemCode: request.sap_system_code, q: request.trkorr });
                  }
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem",
                  cursor: "pointer",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  transition: "all 0.15s ease"
                }}
                title={issueId ? "Click to open in Change Issue" : "Click to view CR detail"}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0, flex: 1 }}>
                  <span style={{ fontWeight: "700", fontSize: "0.875rem", whiteSpace: "nowrap" }}>{request.sap_system_code} - {request.trkorr}</span>
                  <small style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{request.description}</small>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.75rem" }}>
                  {request.requester_name ? (
                    <span title="Requester" style={{ background: "#f1f5f9", color: "#475569", padding: "2px 8px", borderRadius: "12px", border: "1px solid #cbd5e1" }}>
                      Req: <strong>{request.requester_name}</strong>
                    </span>
                  ) : null}
                  {request.abaper_name ? (
                    <span title="ABAPer" style={{ background: "#eff6ff", color: "#1d4ed8", padding: "2px 8px", borderRadius: "12px", border: "1px solid #bfdbfe" }}>
                      ABAP: <strong>{request.abaper_name}</strong>
                    </span>
                  ) : null}
                  {request.tester_name ? (
                    <span title="Tester" style={{ background: "#f0fdf4", color: "#15803d", padding: "2px 8px", borderRadius: "12px", border: "1px solid #bbf7d0" }}>
                      Test: <strong>{request.tester_name}</strong>
                    </span>
                  ) : null}
                  {(request.requester_name || request.abaper_name || request.tester_name) ? (
                    <div style={{ width: "1px", height: "16px", background: "var(--color-border, #cbd5e1)", margin: "0 4px" }} />
                  ) : null}
                  <Status value={request.status_group} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Enhanced Recent Team Activity Stream Section */}
      <section className="panel wide">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <div>
            <h2 style={{ margin: 0 }}>Recent Team Activity Stream</h2>
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--color-text-muted)" }}>Live audit log stream of recent team actions and SAP sync events</p>
          </div>
          {onNavigateView && (
            <button
              onClick={() => onNavigateView("audit-log")}
              style={{ background: "none", border: "none", color: "var(--color-primary, #2563eb)", cursor: "pointer", fontWeight: "600", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "4px" }}
            >
              View Full Audit Log &rarr;
            </button>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
          {leaderInsights?.recentLogs && leaderInsights.recentLogs.length > 0 ? (
            leaderInsights.recentLogs.map((log) => {
              const badge = getActivityStyle(log.activity_type);
              return (
                <div
                  key={log.id}
                  className="activity-stream-row"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "0.75rem 1rem",
                    borderRadius: "8px",
                    background: "var(--surface-subtle, #f8fafc)",
                    border: "1px solid var(--color-border, #e2e8f0)",
                    gap: "1rem"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0, flex: 1 }}>
                    <span
                      style={{
                        minWidth: "115px",
                        width: "115px",
                        padding: "3px 8px",
                        borderRadius: "12px",
                        fontSize: "0.7rem",
                        fontWeight: "700",
                        letterSpacing: "0.5px",
                        background: badge.bg,
                        color: badge.color,
                        border: `1px solid ${badge.border}`,
                        whiteSpace: "nowrap",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        textAlign: "center"
                      }}
                    >
                      {badge.label}
                    </span>
                    <span
                      style={{
                        minWidth: "130px",
                        width: "130px",
                        fontSize: "0.875rem",
                        fontWeight: "600",
                        color: "var(--color-text-heading)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis"
                      }}
                    >
                      {log.username || "System"}
                    </span>
                    <span style={{ flex: 1, fontSize: "0.875rem", color: "var(--color-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {log.description}
                    </span>
                  </div>
                  <small style={{ color: "var(--color-text-muted)", fontSize: "0.75rem", whiteSpace: "nowrap", fontWeight: "500" }}>
                    {formatRelativeTime(log.created_at)}
                  </small>
                </div>
              );
            })
          ) : (
            <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--color-text-muted)" }}>No recent audit activity recorded yet.</div>
          )}
        </div>
      </section>
    </div>
  );
}

function Metric({ label, value, onClick }: { label: string; value: number; onClick?: () => void }) {
  return (
    <section
      className={`metric ${onClick ? "clickable" : ""}`}
      onClick={onClick}
      title={onClick ? `Klik untuk melihat popup data ${label}` : undefined}
    >
      <span>{label}</span>
      <strong>{value}</strong>
    </section>
  );
}

function useResizableColumns<T extends string>(storageKey: string, defaults: Record<T, number>, minimums: Record<T, number>) {
  const [widths, setWidths] = useState<Record<T, number>>(() => {
    if (typeof window === "undefined") return defaults;
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
    } catch {
      return defaults;
    }
  });

  function persist(nextWidths: Record<T, number>) {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(storageKey, JSON.stringify(nextWidths));
  }

  function startResize(column: T, event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = widths[column];

    function onMove(moveEvent: MouseEvent) {
      const nextWidth = Math.max(minimums[column], startWidth + moveEvent.clientX - startX);
      setWidths((current) => {
        const next = { ...current, [column]: nextWidth };
        persist(next);
        return next;
      });
    }

    function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  return {
    widths,
    totalWidth: (Object.values(widths) as number[]).reduce((total, width) => total + Number(width || 0), 0),
    startResize
  };
}

function ResizableHeader<T extends string>({
  label,
  column,
  width,
  align = "left",
  onResize
}: {
  label: string;
  column: T;
  width: number;
  align?: "left" | "center" | "right";
  onResize: (column: T, event: ReactMouseEvent) => void;
}) {
  return (
    <th className="resizable-header" style={{ width, textAlign: align }}>
      <span style={{ display: "block", textAlign: align, width: "100%" }}>{label}</span>
      <button
        className="column-resize-handle"
        type="button"
        aria-label={`Resize ${label || "column"}`}
        onMouseDown={(event) => onResize(column, event)}
      />
    </th>
  );
}

function Report({
  requests,
  filters,
  pagination,
  loadingData,
  onFilters,
  onPage,
  onPageSize,
  selected,
  onSelect,
  onCloseDetail,
  selectedRequest,
  detail,
  loadingDetail,
  onOpenIssue,
  onOpenProject,
  canUploadDocuments
}: {
  requests: CrRequest[];
  filters: CrFilters;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  loadingData?: boolean;
  onFilters: (filters: CrFilters) => void;
  onPage: (page: number) => void;
  onPageSize: (pageSize: number) => void;
  selected: string;
  onSelect: (value: string) => void;
  onCloseDetail: () => void;
  selectedRequest?: CrRequest;
  detail: CrDetail | null;
  loadingDetail?: boolean;
  onOpenIssue: (link: { issue_id?: number | null }) => void;
  onOpenProject?: (project: ProjectReference) => void;
  canUploadDocuments: boolean;
}) {
  const displayRequest = selectedRequest || detail?.request;
  const hasDetail = Boolean(selected && displayRequest);
  const [owners, setOwners] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    fetchCrOwnerOptions()
      .then((res) => { if (active) setOwners(res.rows || []); })
      .catch(() => { if (active) setOwners([]); });
    return () => { active = false; };
  }, []);

  const crColumns = useResizableColumns("cr-report-columns-v2", {
    cr: 144,
    description: 300,
    project: 190,
    documents: 195,
    owner: 120,
    module: 115,
    lifecycle: 140
  }, {
    cr: 110,
    description: 200,
    project: 130,
    documents: 195,
    owner: 90,
    module: 90,
    lifecycle: 120
  });

  function updateFilter(key: keyof CrFilters, value: string) {
    onFilters({ ...filters, [key]: value });
  }

  function updateStatusFilter(value: string) {
    const status = ["all", "outstanding", "released"].includes(value) ? value : "all";
    const lifecycleStatus = value.startsWith("pending_") || value.startsWith("in_") ? value : "all";
    onFilters({ ...filters, status, lifecycleStatus });
  }

  const ownerOptions = useMemo(() => {
    const set = new Set(owners);
    if (filters.owner) set.add(filters.owner.trim().toUpperCase());
    return [...set].filter(Boolean).sort();
  }, [owners, filters.owner]);

  return (
    <>
      <section className="cr-data-workspace">
        <div className="filterbar report-filterbar cr-workspace-filterbar">
          <label className="cr-workspace-filter">Owner
            <select aria-label="Filter CR owner" value={filters.owner || ""} onChange={event => updateFilter("owner", event.target.value)}>
              <option value="">All Owners</option>
              {ownerOptions.map(owner => (
                <option key={owner} value={owner}>{owner}</option>
              ))}
            </select>
          </label>
          <CrModuleFilter value={filters.moduleCode} onChange={value => updateFilter("moduleCode", value)} />
        </div>

      <div className="report-layout detail-closed">
        <section className="table-panel report-table-panel cr-table-panel">
          <div className="table-scroll">
            <table className="record-table cr-record-table" style={{ width: crColumns.totalWidth, minWidth: "100%" }}>
              <colgroup>
                <col style={{ width: crColumns.widths.cr }} />
                <col style={{ width: crColumns.widths.description }} />
                <col style={{ width: crColumns.widths.project }} />
                <col style={{ width: crColumns.widths.owner }} />
                <col style={{ width: crColumns.widths.module }} />
                <col style={{ width: crColumns.widths.documents }} />
                <col style={{ width: crColumns.widths.lifecycle }} />
              </colgroup>
              <thead>
                <tr>
                  <ResizableHeader label="CR" column="cr" width={crColumns.widths.cr} onResize={crColumns.startResize} />
                  <ResizableHeader label="Description" column="description" width={crColumns.widths.description} onResize={crColumns.startResize} />
                  <ResizableHeader label="Project" column="project" width={crColumns.widths.project} onResize={crColumns.startResize} />
                  <ResizableHeader label="Owner" column="owner" width={crColumns.widths.owner} onResize={crColumns.startResize} />
                  <ResizableHeader label="Module" column="module" width={crColumns.widths.module} onResize={crColumns.startResize} />
                  <ResizableHeader label="Documents" column="documents" width={crColumns.widths.documents} onResize={crColumns.startResize} />
                  <ResizableHeader label="Lifecycle" column="lifecycle" width={crColumns.widths.lifecycle} onResize={crColumns.startResize} />
                </tr>
              </thead>
              <tbody>
                {loadingData ? (
                  <tr>
                    <td colSpan={7} style={{ padding: 0 }}>
                      <TableDataLoader text="Loading CR Transport records..." />
                    </td>
                  </tr>
                ) : requests.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: "40px 0", textAlign: "center", color: "#64748b" }}>
                      No parent CR found for the current filter.
                    </td>
                  </tr>
                ) : (
                  requests.map((request) => (
                    <tr key={requestKey(request)} className={selected === requestKey(request) ? "selected" : ""} onClick={() => onSelect(requestKey(request))}>
                      <td>{request.trkorr}</td>
                      <td>{request.description}</td>
                      <td>{request.projects?.length ? request.projects.map(project => <ProjectBadge key={project.id} project={project} onOpen={onOpenProject} />) : "-"}</td>
                      <td>{request.owner || ""}</td>
                      <td title={request.module_name || undefined}>{request.module_code || ""}</td>
                      <td><DocumentCoverageBadges coverage={request.document_coverage} /></td>
                      <td><Status value={displayLifecycleStatus(request.lifecycle_status || request.status_group)} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            pagination={pagination}
            onPage={onPage}
            onPageSize={onPageSize}
          />
        </section>
      </div>

      <UIModal
        isOpen={hasDetail}
        onClose={onCloseDetail}
        title={displayRequest?.trkorr || "CR Detail"}
        titleBadge={displayRequest ? <Status value={displayLifecycleStatusFromDetail(detail, displayRequest.lifecycle_status || displayRequest.status_group)} /> : null}
        subtitle={displayRequest?.description}
        type="primary"
        maxWidth="980px"
        hideFooter
      >
        {loadingDetail ? (
          <SkeletonDetailLoader title="Fetching CR Transport Detail & SAP Objects..." />
        ) : (
        <CrDetailContent
          detail={detail}
          canUploadDocuments={canUploadDocuments}
          onOpenProject={onOpenProject && (project => { onCloseDetail(); onOpenProject(project); })}
          metadata={[
            { label: "Owner", value: displayRequest?.owner || "-" },
            { label: "Module", value: detail?.request?.module_code || displayRequest?.module_code || "" },
            { label: "Target system", value: displayRequest?.target_system || "-" },
            { label: "CR type", value: displayRequest?.function_code || "-" },
            { label: "Last changed", value: formatDate(displayRequest?.changed_date) }
          ]}
          lifecycle={[
            { label: "Created", value: formatIssueTimestamp(detail?.lifecycle.created_at), filled: Boolean(detail?.lifecycle.created_at) },
            { label: "Released", value: formatIssueTimestamp(detail?.lifecycle.released_at), filled: Boolean(detail?.lifecycle.released_at) },
            { label: "In QA", value: detail?.lifecycle.qa_status === "pending" ? "Pending import" : lifecycleLabel(detail?.lifecycle.qa_status, detail?.lifecycle.qa_imported_at), filled: detail?.lifecycle.qa_status === "imported" },
            { label: "In PRD", value: detail?.lifecycle.prd_status === "pending" ? "Pending import" : lifecycleLabel(detail?.lifecycle.prd_status, detail?.lifecycle.prd_imported_at), filled: detail?.lifecycle.prd_status === "imported" }
          ]}
          renderStatus={value => <Status value={value} />}
          issueStatus={link => formatIssueLinkStatus(link.relation_status, link.current_issue_status || link.issue_status_snapshot)}
          taskStatus={task => displayLifecycleStatus(task.lifecycle_status || task.status_group)}
          onOpenIssue={link => { onCloseDetail(); onOpenIssue(link); }}
        />
        )}
      </UIModal>
      </section>
    </>
  );
}

function IssueDisplay({
  accessUser,
  issues,
  filters,
  pagination,
  loadingData,
  selectedId,
  detail,
  loadingDetail,
  onFilters,
  onSelect,
  onCloseDetail,
  onOpenProject,
  onProjectAssigned,
  onChangeIssue,
  onIssueAction,
  canSendReminder = false,
  onSendReminder,
  onGenerateCrForm,
  onGenerateUserCrForm,
  onGenerateUatForm,
  selectedBatchIssueIds,
  onSelectedBatchIssueIdsChange,
  onDownloadCrForms,
  onPage,
  onPageSize,
  onOpenCr,
  visibleIssueColumns = [...DEFAULT_ISSUE_COLUMNS]
}: {
  accessUser?: AuthUser | null;
  issues: IssueRow[];
  filters: IssueFilters;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  loadingData?: boolean;
  selectedId: number | null;
  detail: IssueDetail | null;
  loadingDetail?: boolean;
  onFilters: (filters: IssueFilters) => void;
  onSelect: (value: number) => void;
  onCloseDetail: () => void;
  onOpenProject?: (project: ProjectReference) => void;
  onProjectAssigned: (issueId: number, message: string) => void;
  onChangeIssue: (id: number, item?: IncompleteItem | null) => void;
  onIssueAction: (id: number, action: "cancel" | "delete") => void;
  canSendReminder?: boolean;
  onSendReminder?: (id: number) => void;
  onGenerateCrForm: (id: number) => void;
  onGenerateUserCrForm?: (id: number) => void;
  onGenerateUatForm: (id: number) => void;
  selectedBatchIssueIds: Set<number>;
  onSelectedBatchIssueIdsChange: (ids: Set<number>) => void;
  onDownloadCrForms: (ids: number[]) => Promise<void>;
  onPage: (page: number) => void;
  onPageSize: (pageSize: number) => void;
  onOpenCr: (link: { sap_system_code?: string; trkorr: string }) => void;
  visibleIssueColumns?: IssueColumnKey[];
}) {
  const [detailMenuOpen, setDetailMenuOpen] = useState(false);
  const [rowMenuOpenId, setRowMenuOpenId] = useState<number | null>(null);
  const [rowMenuPos, setRowMenuPos] = useState<{ top: number; right: number } | null>(null);
  const [hoveredCompletionId, setHoveredCompletionId] = useState<number | null>(null);
  const [hoveredCompletionPos, setHoveredCompletionPos] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => {
    function handleOutsideClick() {
      if (rowMenuOpenId !== null) {
        setRowMenuOpenId(null);
        setRowMenuPos(null);
      }
    }
    window.addEventListener("click", handleOutsideClick);
    return () => window.removeEventListener("click", handleOutsideClick);
  }, [rowMenuOpenId]);

  const selectedIssue = issues.find((issue) => issue.id === selectedId) || detail?.issue || null;
  const hasDetail = Boolean(selectedId && selectedIssue);
  const canGenerateCrForm = Boolean(detail?.crLinks?.length);
  const allowed = (key: PermissionKey) => accessUser ? can(accessUser, key) : true;
  const canAssignProject = allowed("project.edit") && allowed("project.view");
  const [assigningIssue, setAssigningIssue] = useState<AssignableIssue | null>(null);
  const assignProject = (issue: IssueRow) => setAssigningIssue({ id: issue.id, key: issue.issue_key, name: issue.issue_name, project: issue.project });
  const detailProject = detail?.issue?.id === selectedIssue?.id ? detail?.issue?.project : selectedIssue?.project;
  const primaryGlpiTicket = detail?.glpi?.find((ticket) => ticket.is_primary)?.ticket_number
    ?? detail?.glpi?.[0]?.ticket_number
    ?? selectedIssue?.primary_glpi_ticket;
  const detailIncompleteItems = detail?.issue?.issue_status !== "cancelled" && detail ? getIncompleteItems(detail) : [];
  const detailIncompleteGroups = groupIncompleteItems(detailIncompleteItems);
  const issueColumns = useResizableColumns("issue-report-columns-v5", {
    documents: 195,
    modules: 170,
    issue: 95,
    name: 300,
    abaper: 165,
    glpi: 100,
    crHelpdesk: 130,
    cr: 125,
    status: 115,
    completeness: 110,
    actions: 90
  }, {
    documents: 195,
    modules: 150,
    issue: 85,
    name: 240,
    abaper: 140,
    glpi: 85,
    crHelpdesk: 110,
    cr: 90,
    status: 100,
    completeness: 85,
    actions: 80
  });
  const issueTableWidth = 42 + visibleIssueColumns.reduce((total, column) => total + issueColumns.widths[column], 0);
  const eligibleIssues = issues.filter((issue) => issue.issue_status !== "cancelled" && Boolean(issue.primary_cr));
  const allPageEligibleSelected = eligibleIssues.length > 0 && eligibleIssues.every((issue) => selectedBatchIssueIds.has(issue.id));

  function toggleBatchIssue(issueId: number, checked: boolean) {
    const next = new Set(selectedBatchIssueIds);
    if (checked) next.add(issueId);
    else next.delete(issueId);
    onSelectedBatchIssueIdsChange(next);
  }

  function togglePageBatchIssues(checked: boolean) {
    const next = new Set(selectedBatchIssueIds);
    for (const issue of eligibleIssues) {
      if (checked) next.add(issue.id);
      else next.delete(issue.id);
    }
    onSelectedBatchIssueIdsChange(next);
  }

  function hasIssueColumn(column: IssueColumnKey) {
    return visibleIssueColumns.includes(column);
  }

  return (
    <section className="issue-report-workspace">
      {selectedBatchIssueIds.size > 0 ? (
        <div className="issue-batch-toolbar">
          <strong>{selectedBatchIssueIds.size} Issues selected</strong>
          <button type="button" className="secondary issue-batch-clear" onClick={() => onSelectedBatchIssueIdsChange(new Set())}>Clear selection</button>
          {allowed("issue.generate_cr_transport_form") ? <button type="button" className="issue-batch-download" onClick={() => void onDownloadCrForms([...selectedBatchIssueIds])}><FileOutput size={15} /> Download CR Forms (.zip)</button> : null}
        </div>
      ) : null}
      <div className="report-layout issue-layout controlled-dual-pane detail-closed">
        <section className="table-panel report-table-panel issue-table-panel">
          <div className="table-scroll">
            <table className="record-table issue-record-table" style={{ width: issueTableWidth, minWidth: "100%" }}>
              <colgroup>
                <col style={{ width: 42 }} />
                <col style={{ width: issueColumns.widths.issue }} />
                <col style={{ width: issueColumns.widths.name }} />
                {hasIssueColumn("modules") ? <col style={{ width: issueColumns.widths.modules }} /> : null}
                <col style={{ width: issueColumns.widths.abaper }} />
                {hasIssueColumn("glpi") ? <col style={{ width: issueColumns.widths.glpi }} /> : null}
                {hasIssueColumn("crHelpdesk") ? <col style={{ width: issueColumns.widths.crHelpdesk }} /> : null}
                <col style={{ width: issueColumns.widths.cr }} />
                {hasIssueColumn("documents") ? <col style={{ width: issueColumns.widths.documents }} /> : null}
                <col style={{ width: issueColumns.widths.status }} />
                <col style={{ width: issueColumns.widths.completeness }} />
                {hasIssueColumn("actions") ? <col style={{ width: issueColumns.widths.actions }} /> : null}
              </colgroup>
              <thead>
                <tr>
                  <th style={{ width: 42, textAlign: "center" }}>
                    <input aria-label="Select eligible Issues" type="checkbox" checked={allPageEligibleSelected} disabled={eligibleIssues.length === 0} onChange={(event) => togglePageBatchIssues(event.target.checked)} />
                  </th>
                  <ResizableHeader label="Issue" column="issue" width={issueColumns.widths.issue} onResize={issueColumns.startResize} />
                  <ResizableHeader label="Name" column="name" width={issueColumns.widths.name} onResize={issueColumns.startResize} />
                  {hasIssueColumn("modules") ? <ResizableHeader label="Modules" column="modules" width={issueColumns.widths.modules} onResize={issueColumns.startResize} /> : null}
                  <ResizableHeader label="ABAPer" column="abaper" width={issueColumns.widths.abaper} onResize={issueColumns.startResize} />
                  {hasIssueColumn("glpi") ? <ResizableHeader label="GLPI" column="glpi" width={issueColumns.widths.glpi} onResize={issueColumns.startResize} /> : null}
                  {hasIssueColumn("crHelpdesk") ? <ResizableHeader label="CR Helpdesk" column="crHelpdesk" width={issueColumns.widths.crHelpdesk} onResize={issueColumns.startResize} /> : null}
                  <ResizableHeader label="CR" column="cr" width={issueColumns.widths.cr} onResize={issueColumns.startResize} />
                  {hasIssueColumn("documents") ? <ResizableHeader label="Documents" column="documents" width={issueColumns.widths.documents} onResize={issueColumns.startResize} /> : null}
                  <ResizableHeader label="Status" column="status" align="center" width={issueColumns.widths.status} onResize={issueColumns.startResize} />
                  <ResizableHeader label="Completion" column="completeness" align="center" width={issueColumns.widths.completeness} onResize={issueColumns.startResize} />
                  {hasIssueColumn("actions") ? <ResizableHeader label="Actions" column="actions" align="center" width={issueColumns.widths.actions} onResize={issueColumns.startResize} /> : null}
                </tr>
              </thead>
              <tbody>
                {loadingData ? (
                  <tr>
                    <td colSpan={visibleIssueColumns.length + 1} style={{ padding: 0 }}>
                      <TableDataLoader text="Loading issue records..." />
                    </td>
                  </tr>
                ) : issues.length === 0 ? (
                  <tr>
                    <td colSpan={visibleIssueColumns.length + 1} style={{ padding: "40px 0", textAlign: "center", color: "#64748b" }}>
                      No issue found for the current filter.
                    </td>
                  </tr>
                ) : (
                  issues.map((issue) => {
                    const isMenuOpen = rowMenuOpenId === issue.id;
                    const rowMissingItems = getIssueRowMissingItems(issue);
                    const selectable = issue.issue_status !== "cancelled" && Boolean(issue.primary_cr);
                    const selectionTitle = issue.issue_status === "cancelled" ? "Issue cancelled" : "CR SAP belum tersedia";

                    return (
                      <tr
                        key={issue.id}
                        className={selectedId === issue.id ? "selected" : ""}
                        onClick={() => onSelect(issue.id)}
                      >
                        <td onClick={(event) => event.stopPropagation()} style={{ textAlign: "center" }}>
                          <input
                            aria-label={`Select eligible Issue ${issue.issue_key}`}
                            type="checkbox"
                            checked={selectedBatchIssueIds.has(issue.id)}
                            disabled={!selectable}
                            title={selectable ? "Select Issue" : selectionTitle}
                            onChange={(event) => toggleBatchIssue(issue.id, event.target.checked)}
                          />
                        </td>
                        <td>{issue.issue_key}</td>
                        <td title={issue.issue_name}>{issue.issue_name}{issue.project && <div className="issue-row-project"><ProjectBadge project={issue.project} onOpen={onOpenProject} /></div>}</td>
                        {hasIssueColumn("modules") ? <td><ModuleBadges modules={issue.modules || []}/></td> : null}
                        <td>{issue.abaper_name_snapshot || "-"}</td>
                        {hasIssueColumn("glpi") ? <td>{formatGlpi(issue.primary_glpi_ticket)}</td> : null}
                        {hasIssueColumn("crHelpdesk") ? <td>{issue.primary_cr_helpdesk_no || "-"}</td> : null}
                        <td>{issue.primary_cr || "-"}</td>
                        {hasIssueColumn("documents") ? <td><DocumentCoverageBadges coverage={issue.document_coverage} /></td> : null}
                        <td style={{ textAlign: "center" }}><Status value={issue.issue_status} /></td>
                        <td className="completeness-cell" style={{ textAlign: "center" }}>
                          {issue.issue_status === "cancelled" ? (
                            <span aria-label="Not applicable">-</span>
                          ) : (
                            <div
                              className="completion-tooltip-target"
                              onMouseEnter={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                setHoveredCompletionId(issue.id);
                                setHoveredCompletionPos({
                                  top: rect.top + rect.height / 2,
                                  right: window.innerWidth - rect.left + 10
                                });
                              }}
                              onMouseLeave={() => {
                                setHoveredCompletionId(null);
                                setHoveredCompletionPos(null);
                              }}
                              style={{ display: "inline-flex", cursor: "pointer" }}
                            >
                              {(issue.missing_data_count || 0) === 0 ? (
                                <CheckCircle2 size={18} className="complete-icon" aria-label="Complete" />
                              ) : (
                                <AlertTriangle size={18} className="warning-icon" aria-label={`${issue.missing_data_count} missing item(s)`} />
                              )}

                              {hoveredCompletionId === issue.id && hoveredCompletionPos && (
                                <div
                                  style={{
                                    position: "fixed",
                                    top: hoveredCompletionPos.top,
                                    right: hoveredCompletionPos.right,
                                    transform: "translateY(-50%)",
                                    zIndex: 999999,
                                    minWidth: "220px",
                                    maxWidth: "280px",
                                    padding: "10px 14px",
                                    borderRadius: "10px",
                                    background: "#ffffff",
                                    border: "1px solid var(--color-border, #cbd5e1)",
                                    boxShadow: "0 12px 28px -6px rgba(15, 23, 42, 0.25)",
                                    fontSize: "0.8rem",
                                    textAlign: "left",
                                    pointerEvents: "none",
                                    lineHeight: 1.4,
                                    color: "#1e293b"
                                  }}
                                >
                                  <div
                                    style={{
                                      position: "absolute",
                                      left: "100%",
                                      top: "50%",
                                      transform: "translateY(-50%)",
                                      borderWidth: "6px",
                                      borderStyle: "solid",
                                      borderColor: "transparent transparent transparent #ffffff"
                                    }}
                                  />
                                  {(issue.missing_data_count || 0) === 0 ? (
                                    <div style={{ color: "#15803d", fontWeight: "600", display: "flex", alignItems: "center", gap: "6px" }}>
                                      <CheckCircle2 size={14} /> All required fields complete
                                    </div>
                                  ) : (
                                    <div>
                                      <div style={{ fontWeight: "700", color: "#b45309", marginBottom: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                                        <AlertTriangle size={14} /> Incomplete Items ({issue.missing_data_count}):
                                      </div>
                                      <ul style={{ margin: 0, paddingLeft: "16px", display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                                        {rowMissingItems.map((itemText, i) => (
                                          <li key={i}>{itemText}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        {hasIssueColumn("actions") ? (
                          <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: "nowrap", textAlign: "center" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                              <button
                                type="button"
                                onClick={() => onChangeIssue(issue.id)}
                                disabled={!allowed("issue.edit")}
                                title="Edit Issue"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  width: "30px",
                                  height: "30px",
                                  borderRadius: "8px",
                                  border: "1px solid var(--color-border, #cbd5e1)",
                                  background: "#ffffff",
                                  color: "#0f766e",
                                  cursor: "pointer",
                                  transition: "all 0.15s ease",
                                  boxShadow: "0 1px 2px rgba(0,0,0,0.04)"
                                }}
                              >
                                <PencilLine size={15} />
                              </button>

                              <div style={{ position: "relative" }}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isMenuOpen) {
                                      setRowMenuOpenId(null);
                                      setRowMenuPos(null);
                                    } else {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      setRowMenuOpenId(issue.id);
                                      setRowMenuPos({
                                        top: rect.bottom + 4,
                                        right: window.innerWidth - rect.right
                                      });
                                    }
                                  }}
                                  title="More Actions"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    width: "30px",
                                    height: "30px",
                                    borderRadius: "8px",
                                    border: "none",
                                    background: "#0f766e",
                                    color: "#ffffff",
                                    cursor: "pointer",
                                    transition: "all 0.15s ease",
                                    boxShadow: "0 1px 3px rgba(15,118,110,0.2)"
                                  }}
                                >
                                  <MoreVertical size={16} />
                                </button>

                                {isMenuOpen && rowMenuPos && (
                                  <div
                                    className="detail-action-menu-list"
                                    style={{
                                      position: "fixed",
                                      top: rowMenuPos.top,
                                      right: rowMenuPos.right,
                                      zIndex: 999999,
                                      textAlign: "left",
                                      minWidth: "240px",
                                      width: "max-content",
                                      boxShadow: "0 12px 28px -6px rgba(15, 23, 42, 0.25)",
                                      border: "1px solid var(--color-border, #cbd5e1)",
                                      background: "var(--color-bg-elevated, #ffffff)"
                                    }}
                                  >
                                    <button
                                      type="button" disabled={!allowed("issue.reminder") || !canSendReminder}
                                      onClick={() => { setRowMenuOpenId(null); setRowMenuPos(null); onSendReminder?.(issue.id); }}
                                    >
                                      <Mail size={14} /> Send Reminder Email
                                    </button>
                                    <button
                                      type="button" disabled={!allowed("issue.edit")}
                                      onClick={() => {
                                        setRowMenuOpenId(null);
                                        setRowMenuPos(null);
                                        onChangeIssue(issue.id);
                                      }}
                                    >
                                      <PencilLine size={14} /> Change Issue
                                    </button>
                                    <button
                                      type="button" disabled={!canAssignProject || issue.issue_status === "cancelled"}
                                      onClick={() => { setRowMenuOpenId(null); setRowMenuPos(null); assignProject(issue); }}
                                    >
                                      <FolderKanban size={14} /> {issue.project ? "Change Project" : "Assign to Project"}
                                    </button>
                                    <button
                                      type="button" disabled={!allowed("issue.generate_cr_transport_form")}
                                      onClick={() => {
                                        setRowMenuOpenId(null);
                                        setRowMenuPos(null);
                                        onGenerateCrForm(issue.id);
                                      }}
                                    >
                                      <FileSearch size={14} /> Generate CR Transport Form
                                    </button>
                                    <button
                                      type="button" disabled={!allowed("issue.generate_cr_user_form")}
                                      onClick={() => {
                                        setRowMenuOpenId(null);
                                        setRowMenuPos(null);
                                        if (onGenerateUserCrForm) {
                                          onGenerateUserCrForm(issue.id);
                                        } else {
                                          onGenerateCrForm(issue.id);
                                        }
                                      }}
                                    >
                                      <FileOutput size={14} /> Generate CR User Form
                                    </button>
                                    <button
                                      type="button" disabled={!allowed("issue.generate_cr_user_form")}
                                      onClick={() => {
                                        setRowMenuOpenId(null);
                                        setRowMenuPos(null);
                                        onGenerateUatForm(issue.id);
                                      }}
                                    >
                                      <ClipboardCheck size={14} /> Generate UAT Form
                                    </button>
                                    <button
                                      type="button" disabled={!allowed("issue.cancel_delete") || issue.issue_status === "cancelled"}
                                      onClick={() => {
                                        setRowMenuOpenId(null);
                                        setRowMenuPos(null);
                                        onIssueAction(issue.id, "cancel");
                                      }}
                                    >
                                      <XCircle size={14} /> Cancel Issue
                                    </button>
                                    <button
                                      type="button" disabled={!allowed("issue.cancel_delete")}
                                      className="danger-menu-item"
                                      onClick={() => {
                                        setRowMenuOpenId(null);
                                        setRowMenuPos(null);
                                        onIssueAction(issue.id, "delete");
                                      }}
                                    >
                                      <X size={14} /> Delete Issue
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            pagination={pagination}
            onPage={onPage}
            onPageSize={onPageSize}
          />
        </section>
      </div>

      {assigningIssue && <AssignProjectDialog
        issue={assigningIssue}
        onClose={() => setAssigningIssue(null)}
        onAssigned={({ issueKey, project, previousProject }) => {
          setAssigningIssue(null);
          onProjectAssigned(assigningIssue.id, project ? `Issue ${issueKey} is now part of ${project.key}.` : `Issue ${issueKey} was removed from ${previousProject?.key || "its Project"}.`);
        }}
      />}
      <UIModal
        isOpen={hasDetail && !assigningIssue}
        onClose={onCloseDetail}
        title={selectedIssue?.issue_key || "Issue Detail"}
        titleBadge={selectedIssue ? <Status value={selectedIssue.issue_status} /> : null}
        subtitle={selectedIssue?.issue_name}
        headerActions={
          selectedIssue ? (
            <div className="detail-action-menu" style={{ position: "relative" }}>
              <button
                className="primary"
                type="button"
                onClick={() => setDetailMenuOpen((current) => !current)}
                style={{ display: "flex", alignItems: "center", gap: "6px", padding: "6px 14px", fontSize: "0.85rem", background: "#0f766e", color: "#ffffff", borderRadius: "8px", border: "none", cursor: "pointer" }}
              >
                <span>Actions</span>
                <ChevronDown size={15} />
              </button>
              {detailMenuOpen && (
                <div className="detail-action-menu-list" style={{ right: 0, top: "100%", marginTop: "4px" }}>
                  {allowed("issue.edit") ? <button type="button" onClick={() => { setDetailMenuOpen(false); onCloseDetail(); onChangeIssue(selectedIssue.id); }}>
                    <PencilLine size={15} /> Change Issue
                  </button> : null}
                  {canAssignProject ? <button type="button" disabled={selectedIssue.issue_status === "cancelled"} onClick={() => { setDetailMenuOpen(false); assignProject({ ...selectedIssue, project: detailProject }); }}>
                    <FolderKanban size={15} /> {detailProject ? "Change Project" : "Assign to Project"}
                  </button> : null}
                  {canGenerateCrForm && (
                    <>
                      {allowed("issue.generate_cr_transport_form") ? <button type="button" onClick={() => { setDetailMenuOpen(false); onGenerateCrForm(selectedIssue.id); }}>
                        <FileSearch size={15} /> Generate CR Transport Form
                      </button> : null}
                      {allowed("issue.generate_cr_user_form") ? <button type="button" onClick={() => { setDetailMenuOpen(false); if (onGenerateUserCrForm) onGenerateUserCrForm(selectedIssue.id); else onGenerateCrForm(selectedIssue.id); }}>
                        <FileOutput size={15} /> Generate CR User Form
                      </button> : null}
                      {allowed("issue.generate_cr_user_form") ? <button type="button" onClick={() => { setDetailMenuOpen(false); onGenerateUatForm(selectedIssue.id); }}>
                        <ClipboardCheck size={15} /> Generate UAT Form
                      </button> : null}
                    </>
                  )}
                  {allowed("issue.reminder") ? <button type="button" disabled={!canSendReminder} onClick={() => { setDetailMenuOpen(false); onSendReminder?.(selectedIssue.id); }}>
                    <Mail size={15} /> Send Reminder Email
                  </button> : null}
                  {allowed("issue.cancel_delete") ? <button type="button" disabled={selectedIssue.issue_status === "cancelled"} onClick={() => { setDetailMenuOpen(false); onIssueAction(selectedIssue.id, "cancel"); }}>
                    <XCircle size={15} /> Cancel Issue
                  </button> : null}
                  {allowed("issue.cancel_delete") ? <button type="button" className="danger-menu-item" onClick={() => { setDetailMenuOpen(false); onIssueAction(selectedIssue.id, "delete"); }}>
                    <X size={15} /> Delete Issue
                  </button> : null}
                </div>
              )}
            </div>
          ) : null
        }
        type="primary"
        maxWidth="980px"
        hideFooter
      >
        {loadingDetail ? (
          <SkeletonDetailLoader title="Fetching Issue Details & Linked CR Transports..." />
        ) : (
          <div className="cr-modal-content-animated" style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div className="issue-detail-split"><div className="issue-detail-main">
{selectedIssue && (detailProject || (canAssignProject && selectedIssue.issue_status !== "cancelled")) && <p className="issue-detail-project">
  {detailProject ? <>Part of <ProjectBadge project={detailProject} onOpen={onOpenProject} /></> : "Not part of a Project"}
  {canAssignProject && selectedIssue.issue_status !== "cancelled" && <button type="button" className="issue-project-change" onClick={() => assignProject({ ...selectedIssue, project: detailProject })}>{detailProject ? "Change" : <><FolderKanban size={14} aria-hidden="true" /> Assign to Project</>}</button>}
</p>}
<IssueModuleSummary modules={detail?.issue?.modules || []}/>
<section className="issue-detail-reference"><small>Email subject</small><p>{detail?.issue?.email_subject || "-"}</p><div className="issue-detail-reference-links"><span>GLPI {primaryGlpiTicket ? <a href={glpiUrl(primaryGlpiTicket)} target="_blank" rel="noreferrer">#{primaryGlpiTicket} <ExternalLink size={12} /></a> : "-"}</span><span>CR Helpdesk <strong>{formatCrHelpdeskNumbers(detail) || selectedIssue?.primary_cr_helpdesk_no || "-"}</strong></span></div></section>            {/* Incomplete Warning if any */}
            {detailIncompleteItems.length ? (
              <details className="issue-detail-incomplete">
                <summary><AlertTriangle size={16} /><strong>Incomplete items</strong><span>{detailIncompleteItems.length} items</span><span className="issue-detail-complete">View items <ChevronDown size={14} /></span></summary>
                <div className="issue-detail-incomplete-items">{detailIncompleteGroups.map(group => <div key={group.section}><strong>{group.title}</strong><div>{group.items.map(item => <button type="button" key={item.id} onClick={() => { if (selectedIssue) { onCloseDetail(); onChangeIssue(selectedIssue.id, item); } }}>{item.label}<ChevronRight size={12} /></button>)}</div></div>)}</div>
              </details>
            ) : null}

            {detail?.issue?.issue_status === "cancelled" ? (
              <section className="issue-cancel-box" style={{ margin: 0, borderRadius: "10px" }}>
                <strong>Cancel Reason</strong>
                <span>{detail.issue.cancelled_reason || "cancelled"}</span>
              </section>
            ) : null}

                <div className="issue-detail-section">
                  <h3 style={{ fontSize: "0.95rem", fontWeight: "700", display: "flex", alignItems: "center", gap: "6px", margin: "0 0 0.85rem 0", color: "var(--color-text-heading)" }}>
                    <Sparkles size={16} color="#0f766e" /> Analysis & Impact
                  </h3>
                  <div className="analysis-block">
                    <span>Problem</span>
                    <p>{detail?.issue?.problem_analysis || "-"}</p>
                    <span>Impact</span>
                    <p>{detail?.issue?.impact_analysis || "-"}</p>
                  </div>
                </div>

                <div className="issue-detail-section">
                  <h3 style={{ fontSize: "0.95rem", fontWeight: "700", display: "flex", alignItems: "center", gap: "6px", margin: "0 0 0.85rem 0", color: "var(--color-text-heading)" }}>
                    <Database size={16} color="#0f766e" /> Linked CR Transports ({detail?.crLinks.length || 0})
                  </h3>
                  <div className="rows">
                    {(detail?.crLinks || []).map((link) => (
                      <button className="row issue-link-row issue-link-button" type="button" key={link.id} onClick={() => { onCloseDetail(); onOpenCr(link); }}>
                        <span className="issue-detail-cr-copy"><strong>{link.trkorr}</strong><small>{link.cr_description_snapshot || "-"}</small></span><ChevronRight size={16} />
                      </button>
                    ))}
                    {detail && detail.crLinks.length === 0 ? <div className="empty" style={{ padding: "12px", textAlign: "center", color: "var(--color-text-muted)", fontSize: "0.85rem" }}>No CR linked.</div> : null}
                  </div>
                </div>

                <details className="issue-detail-participants">
                  <summary><strong>Participants <small>{detail?.participants.length || 0}</small></strong><ChevronRight size={16} /></summary>
                  <div className="rows compact-participants">
                    {participantGroups(detail?.participants || []).map((group) => (
                      <section className="participant-phase" key={group.title}>
                        <strong>{group.title}</strong>
                        {group.roles.map((role) => {
                          const matches = group.participants.filter((participant) => participant.role === role);
                          const showTags = matches.length > 1;
                          return matches.length ? matches.map((participant, index) => (
                            <div className="row participant-row" key={participant.id}>
                              <span className="participant-role-title">{formatParticipantRole(role)}</span>
                              <div className="participant-num-cell">
                                {showTags ? (
                                  <span className={`participant-num-badge ${participant.is_primary ? "primary" : "secondary"}`}>
                                    #{index + 1}
                                  </span>
                                ) : null}
                              </div>
                              <small style={{ fontWeight: participant.is_primary ? 600 : 400, color: "var(--color-text)" }}>
                                {participant.full_name || participant.person_name_snapshot}{participant.nickname ? ` (${participant.nickname})` : ""}
                              </small>
                              <small style={{ textAlign: "right", color: "var(--color-text-muted)" }}>
                                {participant.department || "-"}
                              </small>
                            </div>
                          )) : (
                            <div className="row participant-row empty-participant" key={role}>
                              <span className="participant-role-title">{formatParticipantRole(role)}</span>
                              <div className="participant-num-cell" />
                              <small style={{ color: "var(--color-text-muted)" }}>-</small>
                              <small style={{ textAlign: "right", color: "var(--color-text-muted)" }}>-</small>
                            </div>
                          );
                        })}
                      </section>
                    ))}
                    {detail && detail.participants.length === 0 ? <div className="empty" style={{ padding: "12px", textAlign: "center", color: "var(--color-text-muted)", fontSize: "0.85rem" }}>No participants cached.</div> : null}
                  </div>
                </details>
</div><aside className="issue-detail-sidebar">
<section className="issue-detail-assignment"><h3>Assignment</h3><div className="issue-detail-assignment-grid">
<div><small>Requester</small><DisplayNameList value={selectedIssue?.requester_name_snapshot} /></div>
<div><small>ABAPer</small><DisplayNameList value={selectedIssue?.abaper_name_snapshot} /></div>
<div className="issue-detail-created"><small>Created</small><strong>{formatIssueTimestamp(selectedIssue?.create_issue_date)}</strong></div>
</div></section>                <details className="issue-detail-history" open>
                  <summary><strong>Issue history</strong><ChevronDown size={16} /></summary>
                  <div className="issue-timeline">
                    {issueTimelineEvents(detail).map((event) => (
                      <div className={`timeline-event ${event.date ? "filled" : "missing"}`} key={`${event.source}-${event.label}`}>
                        <span className="timeline-dot" />
                        <div>
                          <strong>{event.label}</strong>
                          <small>{event.date ? formatIssueTimestamp(event.date, event.time) : "Pending"}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                </details>

                <details className="issue-detail-history" open>
                  <summary><strong>Transport lifecycle</strong><ChevronDown size={16} /></summary>
                  <div className="issue-timeline cr-lifecycle-timeline">
                    {issueCrLifecycleEvents(detail).map((event) => (
                      <div className={`timeline-event ${event.date ? "filled" : "missing"}`} key={`${event.source}-${event.label}`}>
                        <span className="timeline-dot" />
                        <div>
                          <strong>{event.label}</strong>
                          <small>{event.date ? formatIssueTimestamp(event.date, event.time) : "Pending import"}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                </details></aside>
                {detail?.issue && <div className="issue-detail-documents">
                  <CrDocuments key={detail.issue.id} issueId={detail.issue.id} transports={detail.crLinks} canUpload={allowed("issue.edit")} onOpenProject={onOpenProject} />
                </div>}
            </div>
          </div>
        )}
      </UIModal>
    </section>
  );
}
function IssueSwitcherTopbar({ onSelectIssue }: { onSelectIssue: (issueId: number) => void }) {
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<IssueRow[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      setCandidates([]);
      setOpen(false);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const rows = await fetchIssueCandidates({ q: query.trim() });
        setCandidates(rows);
        setOpen(true);
      } catch {
        setCandidates([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <div ref={containerRef} style={{ position: "relative", display: "inline-block" }}>
      <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
        <FileSearch size={15} style={{ position: "absolute", left: "10px", color: "#0f766e", pointerEvents: "none" }} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => { if (candidates.length) setOpen(true); }}
          placeholder="Switch Issue (Type Issue #, GLPI, CR...)"
          style={{
            padding: "6px 28px 6px 32px",
            borderRadius: "8px",
            border: "1px solid var(--color-border, #cbd5e1)",
            background: "var(--color-bg, #ffffff)",
            fontSize: "0.85rem",
            width: "280px",
            height: "36px",
            boxSizing: "border-box"
          }}
        />
        {query ? (
          <button
            type="button"
            onClick={() => { setQuery(""); setCandidates([]); setOpen(false); }}
            style={{ position: "absolute", right: "8px", border: "none", background: "transparent", color: "#64748b", cursor: "pointer", padding: "2px", display: "flex", alignItems: "center" }}
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            zIndex: 1000,
            width: "380px",
            maxHeight: "340px",
            overflowY: "auto",
            background: "var(--color-bg-elevated, #ffffff)",
            border: "1px solid var(--color-border, #cbd5e1)",
            borderRadius: "12px",
            boxShadow: "0 14px 35px -6px rgba(15, 23, 42, 0.2)",
            padding: "6px",
            display: "flex",
            flexDirection: "column",
            gap: "4px"
          }}
        >
          {loading ? (
            <div style={{ padding: "12px", textAlign: "center", color: "#64748b", fontSize: "0.825rem" }}>
              Searching issues...
            </div>
          ) : candidates.length === 0 ? (
            <div style={{ padding: "12px", textAlign: "center", color: "#64748b", fontSize: "0.825rem" }}>
              No matching issue found.
            </div>
          ) : (
            candidates.map((issue) => (
              <button
                key={issue.id}
                type="button"
                onClick={() => {
                  onSelectIssue(issue.id);
                  setOpen(false);
                  setQuery("");
                }}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "none",
                  background: "transparent",
                  textAlign: "left",
                  cursor: "pointer",
                  transition: "background 0.15s ease"
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "#f1f5f9")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  <strong style={{ color: "#0f766e", fontSize: "0.85rem" }}>{issue.issue_key}</strong>
                  <Status value={issue.issue_status} />
                </div>
                <span style={{ color: "#1e293b", fontSize: "0.825rem", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {issue.issue_name}
                </span>
                <small style={{ color: "#64748b", fontSize: "0.75rem" }}>
                  {[issue.primary_cr, issue.primary_cr_helpdesk_no, issue.primary_glpi_ticket ? `GLPI:${issue.primary_glpi_ticket}` : ""].filter(Boolean).join(" • ")}
                </small>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

type FieldBadgeType = "required" | "optional" | "auto-filled" | "ai-powered";

function FieldLabel({
  label,
  badge,
  badges,
  icon
}: {
  label: string;
  badge?: FieldBadgeType;
  badges?: FieldBadgeType[];
  icon?: React.ReactNode;
}) {
  const badgeList: FieldBadgeType[] = badges || (badge ? [badge] : []);

  return (
    <div className="micro-card-field-label" style={{ display: "flex", alignItems: "center", justifyContent: "flex-start", gap: "8px", width: "100%", marginBottom: "4px" }}>
      <span className="micro-card-field-title" style={{ fontSize: "0.825rem", fontWeight: "600", color: "var(--color-text, #1e293b)", display: "inline-flex", alignItems: "center", gap: "5px" }}>
        {icon}
        {label}
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
        {badgeList.map((b, i) => {
          if (b === "required") {
            return (
              <span key={i} className="field-badge required" style={{ fontSize: "0.68rem", fontWeight: "700", padding: "1px 6px", borderRadius: "999px", background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca" }}>
                Required *
              </span>
            );
          }
          if (b === "optional") {
            return (
              <span key={i} className="field-badge optional" style={{ fontSize: "0.68rem", fontWeight: "600", padding: "1px 6px", borderRadius: "999px", background: "#f8fafc", color: "#64748b", border: "1px solid #cbd5e1" }}>
                Optional
              </span>
            );
          }
          if (b === "auto-filled") {
            return (
              <span key={i} className="field-badge auto-filled" style={{ fontSize: "0.68rem", fontWeight: "700", padding: "1px 6px", borderRadius: "999px", background: "#f0fdf4", color: "#0f766e", border: "1px solid #bbf7d0", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                <CheckCircle2 size={10} color="#0f766e" /> Auto-filled
              </span>
            );
          }
          if (b === "ai-powered") {
            return (
              <span key={i} className="field-badge ai-powered" style={{ fontSize: "0.68rem", fontWeight: "700", padding: "1px 6px", borderRadius: "999px", background: "#f3e8ff", color: "#7c3aed", border: "1px solid #ddd6fe", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                <Sparkles size={10} color="#7c3aed" /> AI Powered
              </span>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}

function IssueEditor({
  mode,
  detail,
  initialAction = "",
  navigationRequest,
  externalCreateMode,
  onExternalCreateModeChange,
  selectedBaseIssue,
  nextSubIssueNo = "01",
  layoutStyleOverride,
  crTargetSystem: externalCrTargetSystem,
  onTargetSystemChange,
  sapSystems,
  onNotify,
  onSave,
  onCancel,
  onDelete,
  onCrReleased,
  onDirtyChange,
  canSendReminder = false,
  accessUser,
  counterModuleCode
}: {
  mode: "create" | "change";
  detail: IssueDetail | null;
  initialAction?: "" | "cancel" | "delete";
  navigationRequest?: { sequence: number; item: IncompleteItem } | null;
  externalCreateMode?: "new" | "sub";
  onExternalCreateModeChange?: (mode: "new" | "sub") => void;
  selectedBaseIssue?: IssueRow | null;
  nextSubIssueNo?: string;
  layoutStyleOverride?: "tabs" | "quick_toggle" | "classic";
  crTargetSystem?: string;
  onTargetSystemChange?: (val: string) => void;
  sapSystems?: SapSystemRow[];
  onNotify?: (type: "success" | "error", message: string) => void;
  onSave: (payload: IssueSavePayload) => Promise<void>;
  onCancel?: (id: number, reason: string) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
  onCrReleased?: () => void | Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
  canSendReminder?: boolean;
  accessUser?: AuthUser | null;
  counterModuleCode?: string;
}) {
  const [form, setForm] = useState<IssueSavePayload>(() => issueFormFromDetail(detail));
  const initialFormRef = useRef<IssueSavePayload>(issueFormFromDetail(detail));
  const moduleIssueIdRef = useRef(detail?.issue?.id);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState<"" | "cancel" | "delete">("");
  const [cancelReason, setCancelReason] = useState(detail?.issue?.cancelled_reason || "");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [actionDialog, setActionDialog] = useState<"" | "cancel" | "delete">("");
  const [nextIssueNo, setNextIssueNo] = useState<number | null>(null);
  const [internalCreateMode, setInternalCreateMode] = useState<"new" | "sub">("new");
  const createMode = externalCreateMode ?? internalCreateMode;
  const setCreateMode = (m: "new" | "sub") => {
    setInternalCreateMode(m);
    onExternalCreateModeChange?.(m);
  };
  const [baseIssueSearch, setBaseIssueSearch] = useState("");
  const [baseIssueCandidates, setBaseIssueCandidates] = useState<IssueRow[]>([]);
  const [showBaseIssueCandidates, setShowBaseIssueCandidates] = useState(false);
  const [crPreview, setCrPreview] = useState<Record<string, { description?: string; status?: string; system?: string }>>({});
  const [glpiPreview, setGlpiPreview] = useState<Record<string, { title?: string; openedAt?: string; status?: string; notFound?: boolean; lookupFailed?: boolean }>>({});
  const [expandedPhases, setExpandedPhases] = useState<ExpandedIssueSections>({ initiation: true, dev: true, qa: true, prd: true });
  const [fetchingEmail, setFetchingEmail] = useState(false);
  const [retryingEmail, setRetryingEmail] = useState(false);
  const [emailMailboxTarget, setEmailMailboxTarget] = useState<"auto" | "personal" | "corporate">("auto");
  const [fetchedEmailContext, setFetchedEmailContext] = useState<string | null>(null);
  const [fetchingGlpi, setFetchingGlpi] = useState(false);
  const [fetchedGlpiContext, setFetchedGlpiContext] = useState<GlpiTicketDetail | null>(null);
  const fetchedGlpiTicketRef = useRef<number | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [showAiOverwriteModal, setShowAiOverwriteModal] = useState(false);
  const [crTargetSystemState, setCrTargetSystemState] = useState<string>(() => {
    try { return localStorage.getItem("cr_transport_target_system") || "DEV_NC"; } catch { return "DEV_NC"; }
  });
  const crTargetSystem = externalCrTargetSystem ?? crTargetSystemState;
  const setCrTargetSystem = (val: string) => {
    onTargetSystemChange?.(val);
    setCrTargetSystemState(val);
    try { localStorage.setItem("cr_transport_target_system", val); } catch {}
  };
  const [createCrModalOpen, setCreateCrModalOpen] = useState(false);
  const [releaseCrModalOpen, setReleaseCrModalOpen] = useState(false);
  const [releaseCrBusy, setReleaseCrBusy] = useState(false);
  const [releaseCrCandidates, setReleaseCrCandidates] = useState<ReturnType<typeof getChangeIssueReleaseCandidates>>([]);
  const [releasedIssueCrRequests, setReleasedIssueCrRequests] = useState<Set<string>>(() => new Set());
  const releaseIssueIdRef = useRef<number | null>(detail?.issue?.id ?? null);
  const [aiOverwriteSelections, setAiOverwriteSelections] = useState<Record<string, boolean>>({});
  const [internalLayoutStyle, setInternalLayoutStyle] = useState<"tabs" | "quick_toggle" | "classic">(() => {
    try {
      const storageKey = getActiveAppearanceKey();
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.issue_form_layout) return parsed.issue_form_layout;
      }
    } catch {}
    return "tabs";
  });
  const layoutStyle = layoutStyleOverride ?? internalLayoutStyle;
  const [editorTab, setEditorTab] = useState<"basic" | "team" | "timeline">("basic");
  const [internalNav, setInternalNav] = useState<{ sequence: number; item: IncompleteItem } | null>(null);
  const effectiveNav = getActiveIncompleteNavigation(internalNav, navigationRequest);
  const [isQuickMode, setIsQuickMode] = useState<boolean>(() => mode === "create");
  const incompleteItems = detail?.issue && detail.issue.issue_status !== "cancelled" ? getIncompleteItems(detail) : [];
  const incompleteGroups = groupIncompleteItems(incompleteItems);

  function saveLayoutPref(pref: "tabs" | "quick_toggle" | "classic") {
    try {
      const storageKey = getActiveAppearanceKey();
      const saved = localStorage.getItem(storageKey) || "{}";
      const parsed = JSON.parse(saved);
      parsed.issue_form_layout = pref;
      localStorage.setItem(storageKey, JSON.stringify(parsed));
    } catch {}
  }

  useEffect(() => {
    if (mode === "create" && createMode === "sub" && selectedBaseIssue) {
      setForm((prev) => ({
        ...prev,
        createMode: "sub",
        issueNo: selectedBaseIssue.issue_no,
        subIssueNo: nextSubIssueNo
      }));
    }
  }, [mode, createMode, selectedBaseIssue, nextSubIssueNo]);

  async function handleFetchGlpiContent(ticketNoOverride?: number | string) {
    const firstTicket = (form.glpiTickets || "").split(/[,;\s]+/)[0] || "";
    const rawNo = ticketNoOverride ?? firstTicket;
    const ticketNo = Number(String(rawNo || "").replace(/[^\d]/g, ""));
    if (!ticketNo) {
      onNotify?.("error", "Please enter a valid GLPI Ticket Number first.");
      setFetchedGlpiContext(null);
      return;
    }
    setFetchingGlpi(true);
    try {
      const res = await fetchGlpiTicketDetail(ticketNo);
      if (!res.ok || !res.ticket) {
        setFetchedGlpiContext(null);
        onNotify?.("error", `GLPI Ticket #${ticketNo} not found in GLPI database.`);
        return;
      }
      setFetchedGlpiContext(res.ticket);

      // Auto fill issue name if empty
      if (!form.issueName?.trim() && res.ticket.title) {
        update("issueName", res.ticket.title);
      }

      onNotify?.("success", `Fetched GLPI Ticket #${ticketNo} details & context successfully! AI Analysis is enabled.`);
    } catch (err) {
      setFetchedGlpiContext(null);
      const msg = err instanceof Error ? err.message : String(err);
      onNotify?.("error", `Failed to fetch GLPI Ticket #${ticketNo}: ${msg}`);
    } finally {
      setFetchingGlpi(false);
    }
  }

  // Auto-fetch GLPI ticket detail when GLPI number is present or changed
  const primaryGlpiNo = (form.glpiTickets || "").split(/[,;\s]+/)[0] || "";
  useEffect(() => {
    if (primaryGlpiNo) {
      const num = Number(String(primaryGlpiNo).replace(/[^\d]/g, ""));
      if (num && fetchedGlpiTicketRef.current !== num) {
        fetchedGlpiTicketRef.current = num;
        handleFetchGlpiContent(num);
      }
    } else {
      fetchedGlpiTicketRef.current = null;
      setFetchedGlpiContext(null);
    }
  }, [primaryGlpiNo]);

  async function handleFetchEmailContent(subjectOverride?: string) {
    const targetSubject = subjectOverride ?? form.emailSubject;
    if (!targetSubject?.trim()) {
      onNotify?.("error", "Please enter an Email Subject first.");
      setFetchedEmailContext(null);
      return;
    }
    setFetchingEmail(true);
    setRetryingEmail(false);
    try {
      const mailboxArg = emailMailboxTarget === "auto" ? undefined : emailMailboxTarget;
      const res = await searchOutlookEmail(targetSubject, undefined, undefined, mailboxArg, {
        onRetry: () => setRetryingEmail(true)
      });
      if (!res.rows || res.rows.length === 0) {
        setFetchedEmailContext(null);
        onNotify?.("error", `No Outlook email found matching subject "${targetSubject}"`);
        return;
      }
      
      // Combine all matching emails into structured context for AI
      const combinedContext = res.rows.map((m) => 
        `Subject: ${m.subject}\nFrom: ${m.senderName} <${m.senderEmail}>\nReceived: ${m.receivedAt}\nTo: ${m.to}\n\n${m.body.trim()}`
      ).join("\n\n========================================\n\n");
      
      setFetchedEmailContext(combinedContext);
      const mailboxLabel = emailMailboxTarget === "personal" ? "Personal Mailbox" : emailMailboxTarget === "corporate" ? "Company Mailbox" : "Gateway (Auto)";
      onNotify?.("success", `Fetched ${res.rows.length} email(s) via ${mailboxLabel} as AI context. AI Analysis is now enabled!`);
    } catch (err) {
      setFetchedEmailContext(null);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith("Sesi ") || msg.startsWith("Server email ")) {
        onNotify?.("error", msg);
      } else {
        onNotify?.("error", `Failed to fetch email from Outlook: ${msg}`);
      }
    } finally {
      setRetryingEmail(false);
      setFetchingEmail(false);
    }
  }

  // No longer auto-fetch email on edit — user must click "Fetch Email" manually to save AI tokens

  function getExistingFormFields() {
    const list: Array<{ key: string; label: string; currentValue: string; category: "Analysis" | "People" | "Timeline" }> = [];
    
    if (aiFieldPolicy.canUpdateCoreField() && form.issueName?.trim()) {
      list.push({ key: "issueName", label: "Issue Name", currentValue: form.issueName.trim(), category: "Analysis" });
    }
    // Only include Request Description in AI generation list when currently EMPTY (prevents overwriting existing descriptions)
    const currentReqDesc = form.requestDescription?.trim() || primaryCr?.cr_description_snapshot?.trim() || "";
    if (aiFieldPolicy.canUpdateCoreField() && !currentReqDesc) {
      list.push({
        key: "requestDescription",
        label: "Request Description (CR SAP)",
        currentValue: "",
        category: "Analysis"
      });
    }

    if (aiFieldPolicy.canUpdateCoreField() && form.problemAnalysis?.trim()) {
      list.push({ key: "problemAnalysis", label: "Problem Analysis", currentValue: form.problemAnalysis.trim(), category: "Analysis" });
    }
    if (aiFieldPolicy.canUpdateCoreField() && form.impactAnalysis?.trim()) {
      list.push({ key: "impactAnalysis", label: "Impact Analysis", currentValue: form.impactAnalysis.trim(), category: "Analysis" });
    }

    const participantLabels: Record<string, string> = {
      requester: "Requester Name",
      abaper: "ABAPer Name",
      dev_tester: "DEV Tester",
      dev_evaluator: "DEV Evaluator",
      qa_transporter: "QA Transporter",
      qa_tester: "QA Tester",
      qa_evaluator: "QA Evaluator",
      prd_requester: "PRD Requester",
      prd_evaluator: "PRD Evaluator",
      approval: "PRD Approver",
      executor: "PRD Transporter"
    };

    for (const [role, label] of Object.entries(participantLabels)) {
      if (!aiFieldPolicy.canUpdateParticipant(role)) continue;
      const val = role === "requester"
        ? form.requesterNames?.trim()
        : role === "abaper"
          ? form.abaperNames?.trim()
          : form.participants?.[role]?.trim();
      if (val) {
        list.push({ key: `participant:${role}`, label, currentValue: val, category: "People" });
      }
    }

    const timelineLabels: Record<string, string> = {
      dev_tested_date: "DEV Testing Date",
      dev_evaluated_date: "DEV Evaluation Date",
      qa_tested_date: "QA Testing Date",
      qa_evaluated_date: "QA Evaluation Date",
      prd_requested_date: "PRD Request Date",
      prd_evaluated_date: "PRD Evaluation Date",
      approval_date: "PRD Approval Date"
    };

    if (form.timeline) {
      for (const [tKey, label] of Object.entries(timelineLabels)) {
        if (!aiFieldPolicy.canUpdateTimeline(tKey)) continue;
        const val = form.timeline[tKey]?.trim();
        if (val) {
          list.push({ key: `timeline:${tKey}`, label, currentValue: val, category: "Timeline" });
        }
      }
    }

    return list;
  }

  async function executeAiGeneration(selections: Record<string, boolean>) {
    let combinedContext = "";
    if (fetchedEmailContext) {
      combinedContext += `=== OUTLOOK EMAIL CONTEXT ===\n${fetchedEmailContext}\n\n`;
    }
    if (fetchedGlpiContext) {
      combinedContext += `=== GLPI TICKET #${fetchedGlpiContext.ticketNumber} CONTEXT ===\n`;
      combinedContext += `Title: ${fetchedGlpiContext.title}\nOpened Date: ${fetchedGlpiContext.date}\nDescription:\n${fetchedGlpiContext.content}\n\n`;
      if (fetchedGlpiContext.technicians?.length) {
        combinedContext += `Technicians: ${fetchedGlpiContext.technicians.map((t) => t.fullName).join(", ")}\n`;
      }
      if (fetchedGlpiContext.requesters?.length) {
        combinedContext += `Requesters: ${fetchedGlpiContext.requesters.map((r) => r.fullName).join(", ")}\n`;
      }
      if (fetchedGlpiContext.followups?.length) {
        combinedContext += `\nFollowup / Discussion History:\n${fetchedGlpiContext.followups.map((f) => `[${f.date}] ${f.author}: ${f.content}`).join("\n")}\n`;
      }
      if (fetchedGlpiContext.solutions?.length) {
        combinedContext += `\nSolution:\n${fetchedGlpiContext.solutions.map((s) => `[${s.date}] ${s.solver}: ${s.content}`).join("\n")}\n`;
      }
    }

    if (!combinedContext.trim()) {
      onNotify?.("error", "No context available. Please fetch Email or GLPI content first.");
      return;
    }

    // Fetch Master Data People directory to include in AI context for accurate name & role matching
    let peopleDirectory: AdminPersonRow[] = [];
    try {
      const peopleRes = await fetchAdminPeople();
      peopleDirectory = peopleRes.rows || [];
      if (peopleRes.rows?.length) {
        const activePeopleStr = peopleRes.rows
          .filter((p) => p.is_active)
          .map((p) => {
            const name = p.full_name?.trim() || "";
            const roles = [
              p.is_requester && "Requester",
              p.is_abaper && "ABAPer",
              p.is_tester && "DEV/QA Tester",
              p.is_evaluator && "DEV/QA/PRD Evaluator",
              p.is_approver && "PRD Approver",
              p.is_transporter && "QA/PRD Transporter"
            ].filter(Boolean).join(", ");
            return `• Full Name: "${name}"${p.nickname ? ` | Nickname: "${p.nickname}"` : ""} | Email: ${p.email || "N/A"} | Dept: ${p.department || "N/A"}${roles ? ` | System Roles: [${roles}]` : ""}`;
          })
          .join("\n");
        if (activePeopleStr) {
          combinedContext = `=== MASTER DATA PEOPLE DIRECTORY (RETURN ONLY THE EXACT FULL NAME, NEVER APPEND A NICKNAME IN PARENTHESES) ===\n${activePeopleStr}\n\n` + combinedContext;
        }
      }
    } catch (err) {
      console.warn("Could not fetch admin people for AI context:", err);
    }

    setGeneratingAi(true);
    try {
      const result = await generateAnalysis(combinedContext, form.emailSubject, form.issueName);
      
      let updatedCount = 0;
      
      const canUpdateName = aiFieldPolicy.canUpdateCoreField() && (selections.issueName !== false || !form.issueName?.trim());
      if (canUpdateName && result.issueName) {
        update("issueName", result.issueName);
        updatedCount++;
      }

      const currentReqDesc = form.requestDescription?.trim() || primaryCr?.cr_description_snapshot?.trim() || "";
      const canUpdateRequestDescription = aiFieldPolicy.canUpdateCoreField() && !currentReqDesc && (selections.requestDescription !== false);
      if (canUpdateRequestDescription && result.requestDescription) {
        update("requestDescription", result.requestDescription);
        updatedCount++;
      }
      
      const canUpdateProblem = aiFieldPolicy.canUpdateCoreField() && (selections.problemAnalysis !== false || !form.problemAnalysis?.trim());
      if (canUpdateProblem && result.problemAnalysis) {
        update("problemAnalysis", result.problemAnalysis);
        updatedCount++;
      }
      
      const canUpdateImpact = aiFieldPolicy.canUpdateCoreField() && (selections.impactAnalysis !== false || !form.impactAnalysis?.trim());
      if (canUpdateImpact && result.impactAnalysis) {
        update("impactAnalysis", result.impactAnalysis);
        updatedCount++;
      }

      // Auto-fill participant fields
      if (result.participants) {
        const roleAliases: Record<string, string> = {
          prd_approver: "approval",
          approver: "approval",
          prd_transporter: "executor",
          prd_executor: "executor",
          transporter: "executor"
        };
        for (const [rawRole, nameVal] of Object.entries(result.participants)) {
          const role = roleAliases[rawRole.toLowerCase()] || rawRole;
          if (aiFieldPolicy.canUpdateParticipant(role) && nameVal && nameVal.trim() && nameVal.trim().toUpperCase() !== "N/A") {
            const fullName = canonicalizeAiParticipantName(nameVal, peopleDirectory);
            const existingVal = role === "requester"
              ? form.requesterNames?.trim()
              : role === "abaper"
                ? form.abaperNames?.trim()
                : form.participants?.[role]?.trim();
            const canOverwrite = !existingVal || selections[`participant:${role}`] !== false;
            if (canOverwrite) {
              if (role === "requester") update("requesterNames", fullName);
              else if (role === "abaper") update("abaperNames", fullName);
              else updateParticipant(role, fullName);
              updatedCount++;
            }
          }
        }
      }

      // Auto-fill timeline date fields
      if (result.timeline) {
        for (const [tKey, dateVal] of Object.entries(result.timeline)) {
          if (aiFieldPolicy.canUpdateTimeline(tKey) && dateVal && dateVal.trim() && dateVal.trim().toUpperCase() !== "N/A") {
            const existingVal = form.timeline?.[tKey]?.trim();
            const canOverwrite = !existingVal || selections[`timeline:${tKey}`] !== false;
            if (canOverwrite) {
              const formattedDate = toDatetimeInput(dateVal.trim()) || dateVal.trim();
              updateTimeline(tKey, formattedDate);
              updatedCount++;
            }
          }
        }
      }

      if (updatedCount > 0) {
        const providerLabel = result.providerUsed ? ` using ${result.providerUsed}` : "";
        onNotify?.("success", `Generated & filled AI data${providerLabel} for ${updatedCount} field(s) successfully!`);
      } else {
        onNotify?.("error", "AI generation completed. No new changes were made to selected fields.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify?.("error", `AI Generation Error: ${msg}`);
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleGenerateAiAnalysis() {
    if (!fetchedEmailContext && !fetchedGlpiContext) {
      onNotify?.("error", "Please fetch Outlook Email or GLPI Ticket context first before using AI Analysis.");
      return;
    }
    
    const existingFields = getExistingFormFields();

    if (existingFields.length > 0) {
      const initialSelections: Record<string, boolean> = {};
      for (const field of existingFields) {
        initialSelections[field.key] = false;
      }
      setAiOverwriteSelections(initialSelections);
      setShowAiOverwriteModal(true);
      return;
    }

    await executeAiGeneration({});
  }

  const [templatePreview, setTemplatePreview] = useState<{
    title: string;
    body: string;
    bodyHtml?: string;
    previewHtml?: string;
    requesterGlpiUserIds?: number[];
    abaperGlpiUserIds?: number[];
    warning?: string;
    failed?: boolean;
  } | null>(null);
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [reminderPreview, setReminderPreview] = useState<Awaited<ReturnType<typeof fetchIssueReminderPreview>> | null>(null);
  const [reminderDraft, setReminderDraft] = useState<ReminderDraft>({ to: "", cc: "", bcc: "", notes: "", actions: ["cr_not_prd"], otherAction: "" });
  const [reminderSending, setReminderSending] = useState(false);
  const [reminderAiBusy, setReminderAiBusy] = useState(false);
  const previousDetailIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!detail?.issue?.id || !reminderPreview) return;
    let cancelled = false;
    const issueId = detail.issue.id;
    const timer = window.setTimeout(() => {
      void fetchIssueReminderPreview(issueId, reminderDraft).then((preview) => {
        if (cancelled) return;
        setReminderPreview(preview);
        setTemplatePreview((current) => current?.title === "Generate Reminder Email"
          ? { ...current, body: preview.body, previewHtml: preview.previewHtml }
          : current);
      }).catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detail?.issue?.id, reminderDraft]);

  async function copyTemplateToClipboard(notify = true) {
    if (!templatePreview) return;
    const clipboardPayload = buildTemplateClipboardPayload(templatePreview);
    try {
      if (clipboardPayload.html) {
        const blobHtml = new Blob([clipboardPayload.html], { type: "text/html" });
        const blobText = new Blob([clipboardPayload.text], { type: "text/plain" });
        const item = new ClipboardItem({ "text/html": blobHtml, "text/plain": blobText });
        await navigator.clipboard.write([item]);
      } else {
        await navigator.clipboard.writeText(clipboardPayload.text);
      }
      setCopiedTemplate(true);
      if (notify) onNotify?.("success", "Template copied to clipboard!");
      setTimeout(() => setCopiedTemplate(false), 2500);
    } catch {
      try {
        await navigator.clipboard.writeText(clipboardPayload.text);
        setCopiedTemplate(true);
        if (notify) onNotify?.("success", "Template text copied to clipboard!");
        setTimeout(() => setCopiedTemplate(false), 2500);
      } catch {
        if (notify) onNotify?.("error", "Could not copy automatically. Please copy manually.");
      }
    }
  }

  const [templateBusy, setTemplateBusy] = useState<"" | "email" | "ticket" | "reminder" | "uat" | "cr-transport" | "cr-user">("");
  const [generateMenuOpen, setGenerateMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [missingPeople, setMissingPeople] = useState<IssuePersonCheck[]>([]);
  const [newPeople, setNewPeople] = useState<IssuePersonRegistration[]>([]);
  const [pendingSavePayload, setPendingSavePayload] = useState<IssueSavePayload | null>(null);

  useEffect(() => {
    // Clear fetched context when switching issues, but preserve it across a save
    // response for the same issue so the linked GLPI ticket remains visible.
    const nextDetailId = detail?.issue?.id ?? null;
    if (previousDetailIdRef.current !== nextDetailId) {
      setFetchedGlpiContext(null);
      setFetchedEmailContext(null);
      fetchedGlpiTicketRef.current = null;
    }
    previousDetailIdRef.current = nextDetailId;
    if (nextDetailId && detail?.glpi?.length && fetchedGlpiTicketRef.current === null) {
      const ticketNo = Number(detail.glpi[0]?.ticket_number || 0);
      if (ticketNo) {
        fetchedGlpiTicketRef.current = ticketNo;
        void fetchGlpiTicketDetail(ticketNo).then((result) => {
          if (result.ok && result.ticket) setFetchedGlpiContext(result.ticket);
        }).catch(() => undefined);
      }
    }

    const nextForm = issueFormFromDetail(detail);
    const preservedModuleIds = moduleIssueIdRef.current === detail?.issue?.id && JSON.stringify(form.moduleIds) !== JSON.stringify(initialFormRef.current.moduleIds) ? form.moduleIds : nextForm.moduleIds;
    moduleIssueIdRef.current = detail?.issue?.id;
    initialFormRef.current = nextForm;
    setForm({...nextForm, moduleIds: preservedModuleIds});
    setCreateMode("new");
    setBaseIssueSearch("");
    setBaseIssueCandidates([]);
    setShowBaseIssueCandidates(false);
    setCrPreview({});
    setGlpiPreview({});
    setCancelReason(detail?.issue?.cancelled_reason || "");
    setDeleteConfirm("");
    setActionDialog("");
    setTemplatePreview(null);
    setGenerateMenuOpen(false);
    setMoreMenuOpen(false);
    onDirtyChange?.(false);
  }, [detail, mode]);

  useEffect(() => {
    if (mode === "change" && detail?.issue && initialAction) setActionDialog(initialAction);
  }, [mode, detail?.issue?.id, initialAction]);

  useEffect(() => {
    onDirtyChange?.(JSON.stringify(form) !== JSON.stringify(initialFormRef.current));
  }, [form, onDirtyChange]);

  useEffect(() => {
    if (mode !== "create") return;
    fetchNextIssueNumber(counterModuleCode).then((result) => setNextIssueNo(result.issueNo)).catch(() => setNextIssueNo(null));
  }, [mode, counterModuleCode]);

  useEffect(() => {
    if (mode !== "create" || createMode !== "sub" || !baseIssueSearch.trim()) {
      setBaseIssueCandidates([]);
      return;
    }
    const timeout = window.setTimeout(() => {
      fetchIssueCandidates({ q: baseIssueSearch })
        .then((rows) => setBaseIssueCandidates(rows))
        .catch(() => setBaseIssueCandidates([]));
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [mode, createMode, baseIssueSearch]);

  function update<K extends keyof IssueSavePayload>(key: K, value: IssueSavePayload[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateParticipant(role: string, value: string) {
    setForm((current) => ({ ...current, participants: { ...(current.participants || {}), [role]: value } }));
  }

  function updateTimeline(key: string, value: string) {
    setForm((current) => ({ ...current, timeline: { ...(current.timeline || {}), [key]: value } }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isCancelled) return;
    const payload = {
      ...form,
      createMode: mode === "create" ? createMode : undefined,
      counterModuleCode: mode === "create" && createMode === "new" ? (counterModuleCode || "ABAP") : form.counterModuleCode,
      issueNo: mode === "create" && createMode === "new" ? undefined : form.issueNo
    };
    setSaving(true);
    try {
      const validation = await validateIssuePeople(peopleChecksFromIssuePayload(payload));
      if (validation.missing.length) {
        setMissingPeople(validation.missing);
        setNewPeople(validation.missing.map((person) => ({
          fullName: person.mode === "full_name" ? person.name : "",
          nickname: person.mode === "nickname" ? person.name : "",
          department: "IT"
        })));
        setPendingSavePayload(payload);
        return;
      }
      await onSave(payload);
    } finally {
      setSaving(false);
    }
  }

  async function registerMissingPeopleAndSave() {
    if (!pendingSavePayload) return;
    if (newPeople.some((person) => !person.fullName?.trim() || !person.nickname?.trim() || !person.department?.trim())) return;
    setSaving(true);
    try {
      await registerIssuePeople(newPeople);
      setMissingPeople([]);
      setNewPeople([]);
      const payload = pendingSavePayload;
      setPendingSavePayload(null);
      await onSave(payload);
    } finally {
      setSaving(false);
    }
  }

  function updateNewPerson(index: number, key: keyof IssuePersonRegistration, value: string) {
    setNewPeople((current) => current.map((person, rowIndex) => rowIndex === index ? { ...person, [key]: value } : person));
  }

  async function selectBaseIssue(issue: IssueRow) {
    setBaseIssueSearch(issue.issue_key);
    setShowBaseIssueCandidates(false);
    try {
      const next = await fetchNextSubIssueNumber(issue.issue_no, issue.counter_module_code);
      setForm((current) => ({
        ...current,
        createMode: "sub",
        counterModuleCode: issue.counter_module_code,
        issueNo: issue.issue_no,
        subIssueNo: next.subIssueNo
      }));
    } catch {
      setForm((current) => ({ ...current, createMode: "sub", counterModuleCode: issue.counter_module_code, issueNo: issue.issue_no, subIssueNo: "01" }));
    }
  }

  const primaryCr = detail?.crLinks[0];
  const crTokens = splitTokenValues(form.crLinks);
  const crLookupKey = crTokens.join("|");
  const glpiTokens = splitTokenValues(form.glpiTickets).filter((token) => /^\d+$/.test(token));
  const glpiLookupKey = buildReferenceLookupTrigger(glpiTokens, detail?.issue?.id);
  const hasSavedGlpiNo = Boolean(detail?.glpi?.length);
  const hasSavedCrLink = Boolean(detail?.crLinks?.length);
  const hasCrAssigned = crTokens.length > 0;
  const primaryLifecycle = primaryCr?.lifecycle_status;
  const qaReady = Boolean(primaryCr?.qa_import_date || ["in_qa", "pending_prd", "in_prd"].includes(primaryLifecycle || ""));
  const prdReady = Boolean(primaryCr?.prd_import_date || primaryLifecycle === "in_prd");
  const displayedIssueNo = mode === "create" && createMode === "new" ? nextIssueNo || "" : form.issueNo || "";
  const displayedSubIssueNo = form.subIssueNo || "01";
  const issueKey = detail?.issue?.issue_key || [displayedIssueNo, displayedSubIssueNo].filter(Boolean).join("-");
  const isCancelled = (detail?.issue?.issue_status || form.sourceIssueStatus) === "cancelled";
  const formDisabled = mode === "change" && isCancelled;
  const canIssue = (key: PermissionKey) => can(accessUser, key);
  const devDisabled = isCancelled || !hasCrAssigned;
  const qaDisabled = isCancelled || !qaReady;
  const prdRequestDisabled = isCancelled || !qaReady;
  const prdTransportDisabled = isCancelled || !prdReady;
  const aiFieldPolicy = createIssueAiFieldPolicy({ formDisabled, devDisabled, qaDisabled, prdRequestDisabled, prdTransportDisabled });
  const detailCrMap = new Map((detail?.crLinks || []).map((link) => [link.trkorr, {
    description: link.cr_description_snapshot,
    status: normalizeIssueReleaseLifecycle(link.lifecycle_status || link.status_group),
    system: link.sap_system_code
  }]));
  const eligibleIssueReleaseCandidates = getChangeIssueReleaseCandidates(mode, detail?.crLinks || [])
    .filter((candidate) => !releasedIssueCrRequests.has(candidate.trkorr));

  useEffect(() => {
    const issueId = detail?.issue?.id ?? null;
    if (releaseIssueIdRef.current === issueId) return;
    releaseIssueIdRef.current = issueId;
    setReleasedIssueCrRequests(new Set());
  }, [detail?.issue?.id]);

  function openIssueReleaseModal() {
    setReleaseCrCandidates(eligibleIssueReleaseCandidates);
    setReleaseCrModalOpen(true);
  }

  function previewForCr(trkorr: string) {
    return crPreview[trkorr] || detailCrMap.get(trkorr);
  }

  useEffect(() => {
    if (!glpiTokens.length) return;
    const missing = glpiTokens.filter((token) => !glpiPreview[token] || glpiPreview[token].lookupFailed);
    if (!missing.length) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      Promise.all(missing.map(async (token) => {
        try {
          const result = await fetchValueHelp("glpi", token);
          const row = result.rows.find((item) => String(item.ticket_number || "") === token);
          return {
            token,
            preview: row ? {
              title: String(row.title || ""),
              openedAt: row.opened_at ? String(row.opened_at) : "",
              status: row.status ? String(row.status) : ""
            } : { notFound: true }
          };
        } catch {
          return { token, preview: { lookupFailed: true } };
        }
      })).then((items) => {
        if (cancelled) return;
        setGlpiPreview((current) => {
          const next = { ...current };
          for (const item of items) next[item.token] = item.preview;
          return next;
        });
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [glpiLookupKey]);

  useEffect(() => {
    if (!crLookupKey) return;
    const missing = crTokens.filter((token) => !crPreview[token] && !detailCrMap.has(token));
    if (!missing.length) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      Promise.all(missing.map(async (token) => {
        try {
          const result = await fetchValueHelp("cr", token);
          const row = findExactCrValueHelpRow(token, result.rows);
          if (!row) return null;
          return {
            token,
            preview: {
              description: String(row.description || ""),
              status: String(row.status_group || ""),
              system: String(row.sap_system_code || "")
            }
          };
        } catch {
          return null;
        }
      })).then((items) => {
        if (cancelled) return;
        setCrPreview((current) => {
          const next = { ...current };
          for (const item of items) {
            if (item) next[item.token] = item.preview;
          }
          return next;
        });
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [crLookupKey]);

  useEffect(() => {
    setExpandedPhases({
      initiation: true,
      dev: hasCrAssigned,
      qa: qaReady,
      prd: prdReady
    });
  }, [detail?.issue?.id, hasCrAssigned, qaReady, prdReady]);

  useEffect(() => {
    if (!effectiveNav) return;
    setExpandedPhases((current) => expandSection(current, effectiveNav.item.section));

    const section = effectiveNav.item.section;
    const targetId = effectiveNav.item.targetId;
    if (layoutStyle === "tabs") {
      if (["dev", "qa", "prd"].includes(section)) {
        setEditorTab("timeline");
      } else if (["issue-requesters", "issue-abapers", "issue-glpi", "issue-cr"].includes(targetId)) {
        setEditorTab("team");
      } else {
        setEditorTab("basic");
      }
    }

    let cancelled = false;
    let attempts = 0;

    const tryNavigate = () => {
      if (cancelled) return;
      const target = document.querySelector<HTMLElement>(`[data-incomplete-target="${targetId}"]`);
      if (target) {
        markIncompleteTarget(target);
        target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        const focusTarget = target.matches("input, select, textarea, button")
          ? target
          : target.querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)");
        if (focusTarget) {
          setTimeout(() => {
            if (!cancelled) {
              focusTarget.focus({ preventScroll: true });
            }
          }, 250);
        }
      } else if (attempts < 15) {
        attempts++;
        setTimeout(tryNavigate, 60);
      }
    };

    const timer = setTimeout(tryNavigate, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [effectiveNav, layoutStyle]);

  function togglePhase(phase: IssueSection) {
    setExpandedPhases((current) => ({ ...current, [phase]: !current[phase] }));
  }

  async function cancelCurrentIssue() {
    if (!detail?.issue || !onCancel) return;
    const reason = cancelReason.trim();
    if (!reason) return;
    setActionBusy("cancel");
    try {
      await onCancel(detail.issue.id, reason);
      setActionDialog("");
    } finally {
      setActionBusy("");
    }
  }

  async function deleteCurrentIssue() {
    if (!detail?.issue || !onDelete || deleteConfirm.trim() !== detail.issue.issue_key) return;
    setActionBusy("delete");
    try {
      await onDelete(detail.issue.id);
      setActionDialog("");
    } finally {
      setActionBusy("");
    }
  }

  async function generateTemplate(kind: "email" | "ticket" | "reminder") {
    if (!detail?.issue?.id) {
      setTemplatePreview({
        title: kind === "email" ? "Generate Confirmation Email" : "Generate GLPI Ticket Template",
        body: "Save issue terlebih dahulu sebelum generate template."
      });
      return;
    }
    setTemplateBusy(kind);
    try {
      if (kind === "reminder") {
        const preview = await fetchIssueReminderPreview(detail.issue.id);
        setReminderPreview(preview);
        setReminderDraft({ to: preview.to.join(", "), cc: preview.cc || "", bcc: preview.bcc || "", notes: preview.notesDraft, actions: preview.actions, otherAction: preview.otherAction });
        setTemplatePreview({ title: "Generate Reminder Email", body: preview.body, previewHtml: preview.previewHtml });
      } else if (kind === "ticket") {
        const [preview, actors] = await Promise.all([
          fetchIssueTemplate(detail.issue.id, kind),
          canIssue("issue.create_glpi_ticket")
            ? fetchGlpiPrefillActors(detail.issue.id).catch(() => ({
                warning: "GLPI user lookup failed. Assign the requester and technician manually in GLPI."
              }))
            : undefined
        ]);
        setTemplatePreview({ ...preview, ...actors });
      } else {
        setTemplatePreview(await fetchIssueTemplate(detail.issue.id, kind));
      }
    } catch (err) {
      setTemplatePreview({
        title: kind === "reminder" ? "Generate Reminder Email" : kind === "email" ? "Generate Confirmation Email" : "Generate GLPI Ticket Template",
        body: err instanceof Error ? err.message : String(err),
        failed: true
      });
    } finally {
      setTemplateBusy("");
    }
  }

  async function generateCrTransportTemplate() {
    if (!detail?.issue?.id) {
      setTemplatePreview({
        title: "Generate CR Transport Form",
        body: "Save issue terlebih dahulu sebelum generate CR Transport Form."
      });
      return;
    }
    setTemplateBusy("cr-transport");
    try {
      await downloadCrTransportTemplate(detail.issue.id);
    } catch (err) {
      setTemplatePreview({
        title: "Generate CR Transport Form",
        body: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setTemplateBusy("");
    }
  }

  async function generateUserCrTemplate() {
    if (!detail?.issue?.id) {
      setTemplatePreview({
        title: "Generate CR User Form",
        body: "Save issue terlebih dahulu sebelum generate CR User Form."
      });
      return;
    }
    setTemplateBusy("cr-user");
    try {
      await downloadUserCrTemplate(detail.issue.id);
    } catch (err) {
      setTemplatePreview({
        title: "Generate CR User Form",
        body: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setTemplateBusy("");
    }
  }

  async function generateUatTemplate() {
    if (!detail?.issue?.id) {
      setTemplatePreview({
        title: "Generate UAT Form",
        body: "Save issue terlebih dahulu sebelum generate UAT Form."
      });
      return;
    }
    setTemplateBusy("uat");
    try {
      await downloadUatTemplate(detail.issue.id);
    } catch (err) {
      setTemplatePreview({
        title: "Generate UAT Form",
        body: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setTemplateBusy("");
    }
  }

  if (mode === "change" && !detail?.issue) {
    return <section className="panel issue-editor-panel"><h2>Change Issue</h2><p className="empty">Pilih issue dari menu Report terlebih dahulu.</p></section>;
  }

  return (
    <>
      <form className="issue-editor-panel" onSubmit={submit}>

      {/* Change Issue Top Summary Bar with AI Context Controls beside Status */}
      {mode === "change" && detail?.issue ? (
        <section className="panel issue-change-summary" style={{ marginBottom: "14px" }}>
          <div className="change-summary-main" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0, flex: 1 }}>
              <strong style={{ fontSize: "1.1rem" }}>{detail.issue.issue_key}</strong>
              <span style={{ fontSize: "0.95rem", color: "var(--color-text-muted)" }}>{detail.issue.issue_name}</span>
              <ModuleBadges modules={detail.issue.modules || []}/>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "4px 8px",
                  background: "var(--color-bg-subtle, #f8fafc)",
                  border: "1px solid var(--color-border-soft, #e2e8f0)",
                  borderRadius: "10px"
                }}
              >
                <span className={`context-status-pill ${fetchedEmailContext ? "active" : "inactive"}`} title={fetchedEmailContext ? "Email context fetched & ready" : "No email context fetched"}>
                  {fetchedEmailContext ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                  {fetchedEmailContext ? "Email Context" : "No Email"}
                </span>

                <span className={`context-status-pill ${fetchedGlpiContext ? "active" : "inactive"}`} title={fetchedGlpiContext ? `GLPI #${fetchedGlpiContext.ticketNumber} context fetched` : "No GLPI context fetched"}>
                  {fetchedGlpiContext ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                  {fetchedGlpiContext ? `GLPI #${fetchedGlpiContext.ticketNumber}` : "No GLPI"}
                </span>

                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); handleGenerateAiAnalysis(); }}
                  disabled={formDisabled || (!fetchedEmailContext && !fetchedGlpiContext) || generatingAi}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                    padding: "0.4rem 0.8rem",
                    borderRadius: "8px",
                    background: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "var(--color-bg-subtle, #e5e7eb)" : "linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)",
                    color: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "var(--color-text-muted, #9ca3af)" : "#ffffff",
                    border: "none",
                    cursor: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "not-allowed" : "pointer",
                    fontSize: "0.785rem",
                    fontWeight: "600",
                    boxShadow: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "none" : "0 2px 8px rgba(99, 102, 241, 0.3)",
                    transition: "all 0.2s"
                  }}
                  title={(!fetchedEmailContext && !fetchedGlpiContext) ? "Fetch Outlook Email or GLPI Ticket context first to enable AI generation" : "Generate Problem & Impact Analysis using OpenRouter AI"}
                >
                  {generatingAi ? <Loader2 className="spinner" size={13} /> : <Sparkles size={13} />}
                  {generatingAi ? "Generating..." : "Generate AI"}
                </button>
              </div>

              {/* Vertical Separator between AI Context and Issue Status */}
              <div style={{ width: "1px", height: "24px", background: "var(--color-border, #cbd5e1)", margin: "0 2px" }} />

              <Status value={detail.issue.issue_status} />
            </div>
          </div>

          {incompleteItems.length ? (
            <details className="change-summary-details">
              <summary>{incompleteItems.length} incomplete item(s)</summary>
              <IncompleteGroupCards groups={incompleteGroups} onItemClick={(item) => {
                setInternalNav((prev) => ({ sequence: (prev?.sequence || 0) + 1, item }));
              }} />
            </details>
          ) : null}
        </section>
      ) : null}

      {/* Standalone AI Context & Generator Bar (Visible ONLY in Create Mode) */}
      {mode === "create" && (
        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          padding: "10px 16px",
          marginBottom: "14px",
          background: "var(--color-bg-elevated, #ffffff)",
          border: "1px solid var(--color-border, #cbd5e1)",
          borderRadius: "12px",
          boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "0.85rem", fontWeight: "700", color: "#0f766e", display: "flex", alignItems: "center", gap: "6px" }}>
              <Sparkles size={16} /> AI Context &amp; Generator
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span className={`context-status-pill ${fetchedEmailContext ? "active" : "inactive"}`} title={fetchedEmailContext ? "Email context fetched & ready" : "No email context fetched"}>
              {fetchedEmailContext ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
              {fetchedEmailContext ? "Email Context" : "No Email"}
            </span>

            <span className={`context-status-pill ${fetchedGlpiContext ? "active" : "inactive"}`} title={fetchedGlpiContext ? `GLPI #${fetchedGlpiContext.ticketNumber} context fetched` : "No GLPI context fetched"}>
              {fetchedGlpiContext ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
              {fetchedGlpiContext ? `GLPI #${fetchedGlpiContext.ticketNumber}` : "No GLPI"}
            </span>

            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleGenerateAiAnalysis(); }}
              disabled={formDisabled || (!fetchedEmailContext && !fetchedGlpiContext) || generatingAi}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.375rem",
                padding: "0.55rem 0.9rem",
                borderRadius: "8px",
                background: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "var(--color-bg-subtle, #e5e7eb)" : "linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)",
                color: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "var(--color-text-muted, #9ca3af)" : "#ffffff",
                border: "none",
                cursor: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "not-allowed" : "pointer",
                fontSize: "0.8125rem",
                fontWeight: "600",
                boxShadow: ((!fetchedEmailContext && !fetchedGlpiContext) || formDisabled || generatingAi) ? "none" : "0 2px 8px rgba(99, 102, 241, 0.3)",
                transition: "all 0.2s"
              }}
              title={(!fetchedEmailContext && !fetchedGlpiContext) ? "Fetch Outlook Email or GLPI Ticket context first to enable AI generation" : "Generate Problem & Impact Analysis using OpenRouter AI"}
            >
              {generatingAi ? <Loader2 className="spinner" size={14} /> : <Sparkles size={14} />}
              {generatingAi ? "Generating..." : "Generate AI"}
            </button>
          </div>
        </div>
      )}

      {/* Quick Create Mode Navigation Bar (Identical design & position to Tab Stepper) */}
      {layoutStyle === "quick_toggle" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", marginBottom: "16px" }}>
          {[
            { active: isQuickMode, onClick: () => setIsQuickMode(true), icon: "⚡", label: "Quick Draft (Issue, Problem & Stakeholders)" },
            { active: !isQuickMode, onClick: () => setIsQuickMode(false), icon: "📄", label: "Full Detailed Form (Full Lifecycle & Processing)" }
          ].map((modeItem, idx) => (
            <button
              key={idx}
              type="button"
              className={`editor-nav-button ${modeItem.active ? "is-active" : ""}`}
              onClick={modeItem.onClick}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                padding: "10px 14px",
                borderRadius: "10px",
                fontWeight: modeItem.active ? "700" : "600",
                fontSize: "0.85rem",
                cursor: "pointer",
                transition: "all 0.15s ease"
              }}
            >
              <span>{modeItem.icon}</span>
              <span>{modeItem.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Option B: 3-Tab Streamlined Navigation Bar */}
      {layoutStyle === "tabs" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", marginBottom: "16px" }}>
          {[
            { id: "basic", label: "1. Issue & Problem Analysis", icon: "📝" },
            { id: "team", label: "2. Stakeholders & References", icon: "👥" },
            { id: "timeline", label: "3. SAP CR & Lifecycle", icon: "🚀" }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`editor-nav-button ${editorTab === tab.id ? "is-active" : ""}`}
              onClick={() => setEditorTab(tab.id as any)}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                padding: "10px 14px",
                borderRadius: "10px",
                fontWeight: editorTab === tab.id ? "700" : "600",
                fontSize: "0.85rem",
                cursor: "pointer",
                transition: "all 0.15s ease"
              }}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Option B - Tab 1: Issue & Problem Analysis (Shown in Classic, Quick Mode, or Tab 1) */}
      {(layoutStyle === "classic" || (layoutStyle === "quick_toggle" && !isQuickMode) || (layoutStyle === "tabs" && editorTab === "basic") || (layoutStyle === "quick_toggle" && isQuickMode)) && (
      <section className="panel editor-section issue-phase-card">
        <div className="phase-title phase-toggle" style={{ cursor: "default", display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
          <button type="button" onClick={() => togglePhase("initiation")} style={{ display: "flex", alignItems: "flex-start", background: "none", border: "none", padding: 0, margin: 0, textAlign: "left", cursor: "pointer", color: "inherit", font: "inherit" }}>
            <ChevronDown size={18} style={{ marginTop: "0.25rem", marginRight: "0.75rem", transform: expandedPhases.initiation ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform 0.2s" }} />
            <div>
              <h2 style={{ margin: "0 0 0.25rem 0" }}>Issue &amp; Problem Analysis</h2>
              <p style={{ margin: 0 }}>Core issue details, email context, and AI-powered problem analysis.</p>
            </div>
          </button>
          <span className="phase-title-actions" style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginLeft: "auto" }}>
            <button type="button" onClick={() => togglePhase("initiation")} className="phase-chevron" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-muted)", fontSize: "0.8125rem", fontWeight: "600" }}>
              {expandedPhases.initiation ? "Hide" : "Show"}
            </button>
          </span>
        </div>
        {expandedPhases.initiation ? (
          <div className="issue-initiation-layout">
          <div className="issue-initiation-column issue-initiation-main" style={{ flex: 1 }}>
            <div className="initiation-section micro-card">
              <h3>
                <span className="micro-card-icon-badge"><FileText size={16} /></span>
                Issue Information
              </h3>
              <div className="initiation-pair">
                <label>
                  <FieldLabel label="Issue No." badge="auto-filled" />
                  <input className="readonly-input" value={displayedIssueNo} onChange={(event) => update("issueNo", event.target.value)} placeholder="Auto" readOnly={mode === "create"} disabled={formDisabled} />
                </label>
                <label>
                  <FieldLabel label="Sub Issue" badge="auto-filled" />
                  <input className={mode === "create" ? "readonly-input" : ""} value={displayedSubIssueNo} onChange={(event) => update("subIssueNo", event.target.value)} readOnly={mode === "create"} disabled={formDisabled} />
                </label>
              </div>
              <IssueModulesField key={detail?.issue?.id || "new"} ids={form.moduleIds || []} storedModules={detail?.issue?.modules || []} onChange={ids => update("moduleIds", ids)} disabled={formDisabled} />
              <label data-incomplete-target="issue-name">
                <FieldLabel label="Issue Name" badges={["required", "ai-powered"]} />
                <input value={form.issueName || ""} onChange={(event) => update("issueName", event.target.value)} required disabled={formDisabled} />
              </label>
              <div className="initiation-pair">
                <label>
                  <FieldLabel label="Status" badge="auto-filled" />
                  <select value={form.sourceIssueStatus || "open"} onChange={(event) => update("sourceIssueStatus", event.target.value)} disabled={formDisabled}>
                    <option value="open">Open</option>
                    <option value="ok">OK</option>
                    {isCancelled ? <option value="cancelled">Cancelled</option> : null}
                  </select>
                </label>
                <div className="incomplete-target" data-incomplete-target="issue-created-on">
                  <TimestampInput label="Created On" value={form.createIssueDate} onChange={(value) => update("createIssueDate", value)} disabled={formDisabled} />
                </div>
              </div>
              <label>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <FieldLabel label="Email Subject" badge="required" />
                  <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "0.75rem", color: "var(--color-text-muted, #64748b)" }}>
                    <span>Mailbox:</span>
                    <select
                      value={emailMailboxTarget}
                      onChange={(e) => setEmailMailboxTarget(e.target.value as "auto" | "personal" | "corporate")}
                      disabled={formDisabled || fetchingEmail}
                      style={{
                        padding: "2px 6px",
                        fontSize: "0.75rem",
                        borderRadius: "4px",
                        border: "1px solid var(--color-border, #cbd5e1)",
                        background: "var(--color-bg, #ffffff)",
                        color: "var(--color-text, #1f2937)",
                        cursor: "pointer"
                      }}
                      title="Select mailbox target or keep Auto (Personal first, then Company fallback)"
                    >
                      <option value="auto">⚡ Auto (Personal ➔ Company)</option>
                      <option value="corporate">🏢 Company / Shared</option>
                      <option value="personal">👤 Personal Mailbox</option>
                    </select>
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.25rem", alignItems: "center" }}>
                  <input
                    value={form.emailSubject || ""}
                    onChange={(event) => update("emailSubject", event.target.value)}
                    placeholder="Email subject"
                    disabled={formDisabled}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    onClick={() => handleFetchEmailContent()}
                    disabled={formDisabled || fetchingEmail || !form.emailSubject?.trim()}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.375rem",
                      padding: "0.5rem 0.875rem",
                      borderRadius: "6px",
                      background: "#0f766e",
                      color: "white",
                      border: "none",
                      cursor: (formDisabled || fetchingEmail || !form.emailSubject?.trim()) ? "not-allowed" : "pointer",
                      fontSize: "0.8125rem",
                      fontWeight: "600",
                      whiteSpace: "nowrap",
                      transition: "all 0.2s",
                      opacity: (formDisabled || fetchingEmail || !form.emailSubject?.trim()) ? 0.6 : 1,
                      height: "38px"
                    }}
                    title="Fetch email content from Outlook Desktop / MCP Email"
                  >
                    {fetchingEmail ? <Loader2 className="spinner" size={14} /> : <Mail size={14} />}
                    {fetchingEmail ? (retryingEmail ? "Retrying..." : "Fetching...") : "Fetch Email"}
                  </button>
                </div>
              </label>
            </div>
          </div>

          <div className="issue-initiation-column issue-initiation-reference" style={{ flex: 1 }}>
            <div className="initiation-section micro-card">
              <h3>
                <span className="micro-card-icon-badge" style={{ background: "#f3e8ff", color: "#7c3aed" }}><Sparkles size={16} /></span>
                Analysis &amp; Problem Statement
              </h3>
              <label>
                <FieldLabel label="Problem Analysis" badge="ai-powered" />
                <textarea value={form.problemAnalysis || ""} onChange={(event) => update("problemAnalysis", event.target.value)} rows={6} disabled={formDisabled} />
              </label>
              <label>
                <FieldLabel label="Impact Analysis" badge="ai-powered" />
                <textarea value={form.impactAnalysis || ""} onChange={(event) => update("impactAnalysis", event.target.value)} rows={6} disabled={formDisabled} />
              </label>
            </div>
          </div>
          </div>
        ) : null}
      </section>
      )}

      {/* Option B - Tab 2: Stakeholders & References (Shown in Classic, Quick Mode, or Tab 2) */}
      {(layoutStyle === "classic" || (layoutStyle === "quick_toggle" && !isQuickMode) || (layoutStyle === "tabs" && editorTab === "team") || (layoutStyle === "quick_toggle" && isQuickMode)) && (
      <section className="panel editor-section issue-phase-card">
        <div className="phase-title phase-toggle" style={{ cursor: "default", display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <Users size={20} style={{ marginRight: "0.75rem", color: "#0f766e" }} />
            <div>
              <h2 style={{ margin: "0 0 0.25rem 0" }}>Stakeholders &amp; References</h2>
              <p style={{ margin: 0 }}>Team assignments, requesters, ABAPers, GLPI tickets, and external references.</p>
            </div>
          </div>
        </div>
        <div className="issue-initiation-layout" style={{ marginTop: "16px" }}>
          <div className="issue-initiation-column issue-initiation-main" style={{ flex: 1 }}>
            <div className="initiation-section micro-card">
              <h3>
                <span className="micro-card-icon-badge" style={{ background: "#f0fdf4", color: "#0f766e" }}><Users size={16} /></span>
                Key Stakeholders &amp; Team
              </h3>
              <div className="repeatable-row-field" data-incomplete-target="issue-requesters">
                <MultiValueHelpField label={<FieldLabel label="Requester" badges={["required", "ai-powered"]} />} kind="people" role="requester" personMode="full_name" value={form.requesterNames || ""} onChange={(value) => update("requesterNames", value)} placeholder="Full name" disabled={formDisabled} />
              </div>
              <div className="repeatable-row-field" data-incomplete-target="issue-abapers">
                <MultiValueHelpField label={<FieldLabel label="ABAPer / Developer" badges={["required", "ai-powered"]} />} kind="people" role="abaper" personMode="full_name" value={form.abaperNames || ""} onChange={(value) => update("abaperNames", value)} placeholder="Full name" disabled={formDisabled} />
              </div>
              {isCancelled ? (
                <section className="issue-cancel-card">
                  <small>Cancel Reason</small>
                  <strong>{form.cancelledReason || detail?.issue?.cancelled_reason || "-"}</strong>
                </section>
              ) : null}
            </div>
          </div>

          <div className="issue-initiation-column issue-initiation-reference" style={{ flex: 1 }}>
            <div className="initiation-section micro-card">
              <h3>
                <span className="micro-card-icon-badge" style={{ background: "#eff6ff", color: "#2563eb" }}><LinkIcon size={16} /></span>
                External References &amp; System Tickets
              </h3>
              <div className="initiation-pair reference-pair">
                <div className="reference-field-group" data-incomplete-target="issue-glpi">
                  <ValueHelpField label={<FieldLabel label="CR Helpdesk No." badge="optional" />} kind="cr-helpdesk" value={form.crHelpdeskNumbers || ""} onChange={(value) => update("crHelpdeskNumbers", value)} placeholder="CR Helpdesk No." disabled={formDisabled || !canIssue("issue.helpdesk_references")} />
                </div>
                <div className="reference-field-group">
                  <ValueHelpField
                    label={<FieldLabel label="GLPI No." badge="optional" />}
                    kind="glpi"
                    value={form.glpiTickets || ""}
                    onChange={(value) => update("glpiTickets", value)}
                    onSelectRow={(row) => {
                      const ticket = String(row.ticket_number || "");
                      if (!ticket) return;
                      setGlpiPreview((current) => ({
                        ...current,
                        [ticket]: {
                          title: String(row.title || ""),
                          openedAt: row.opened_at ? String(row.opened_at) : "",
                          status: row.status ? String(row.status) : ""
                        }
                      }));
                    }}
                    placeholder="16095; 16096"
                    disabled={formDisabled || !canIssue("issue.glpi_references")}
                  />
                  {glpiTokens.length ? (
                    <div className="reference-hints">
                      {glpiTokens.map((ticket) => {
                        const preview = glpiPreview[ticket];
                        const fetched = fetchedGlpiContext && String(fetchedGlpiContext.ticketNumber) === ticket ? fetchedGlpiContext : null;
                        const title = preview?.title || fetched?.title || `GLPI ticket #${ticket}`;
                        const openedAt = preview?.openedAt || fetched?.date || "";
                        const status = String(preview?.status || fetched?.status || "");
                        const meta = [formatValueHelpDate(openedAt), formatGlpiStatus(status)].filter(Boolean).join(" - ");
                        return (
                          <div className={`reference-hint glpi-reference-hint ${preview?.notFound ? "muted" : ""}`} key={ticket}>
                            <div>
                              <strong>{preview?.notFound && !fetched ? "Ticket not found" : title}</strong>
                              {preview?.lookupFailed && !fetched ? <small>GLPI lookup failed</small> : null}
                              {meta ? <small>{meta}</small> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="incomplete-target" data-incomplete-target="issue-cr">
                <div style={{ display: "flex", alignItems: "flex-end", gap: "8px" }}>
                  <div style={{ flex: 1 }}>
                    <ValueHelpField
                      label={<FieldLabel label="CR SAP No." badge="optional" />}
                      kind="cr"
                      value={form.crLinks || ""}
                      onChange={(value) => update("crLinks", value.toUpperCase())}
                      onSelectRow={(row) => {
                        const trkorr = String(row.trkorr || "");
                        if (!trkorr) return;
                        setCrPreview((current) => ({
                          ...current,
                          [trkorr]: {
                            description: String(row.description || ""),
                            status: String(row.status_group || ""),
                            system: String(row.sap_system_code || "")
                          }
                        }));
                      }}
                      placeholder="TRDK..."
                      disabled={formDisabled || !canIssue("issue.cr_references")}
                    />
                  </div>
                  {!form.crLinks?.trim() && !formDisabled && canIssue("transport.create") && canIssue("issue.cr_references") ? (
                    <button
                      type="button"
                      className="primary"
                      onClick={() => setCreateCrModalOpen(true)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        height: "38px",
                        padding: "0 14px",
                        borderRadius: "8px",
                        background: "#0f766e",
                        color: "#ffffff",
                        border: "none",
                        fontWeight: "600",
                        fontSize: "0.825rem",
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                        marginBottom: "1px"
                      }}
                    >
                            <Plus size={15} />
                            <span>Create CR</span>
                    </button>
                  ) : null}
                  {eligibleIssueReleaseCandidates.length > 0 && !formDisabled && canIssue("transport.release") ? (
                    <button
                      type="button"
                      className="primary issue-release-cr-button"
                      onClick={openIssueReleaseModal}
                    >
                      <Unlock size={15} />
                      <span>Release CR</span>
                    </button>
                  ) : null}
                </div>
              </div>
              {crTokens.length ? (
                <div className="reference-hints">
                  {crTokens.map((trkorr) => {
                    const preview = previewForCr(trkorr);
                    const description = preview?.description || "Description will appear after the CR is cached/selected.";
                    const status = preview?.status ? formatStatusLabel(preview.status) : "Status unknown";
                    return (
                      <div className="reference-hint cr-reference-hint" key={trkorr}>
                        <div>
                          <strong>{description}</strong>
                        </div>
                        <em>{status}</em>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>
      )}

      {detail?.issue && (layoutStyle === "classic" || layoutStyle === "quick_toggle" || editorTab === "team") && (
        <CrDocuments key={detail.issue.id} issueId={detail.issue.id} transports={detail.crLinks} canUpload={canIssue("issue.edit")} />
      )}

      {/* DEV Processing Section */}
      {(layoutStyle === "classic" || (layoutStyle === "quick_toggle" && !isQuickMode) || (layoutStyle === "tabs" && editorTab === "timeline")) && (
      <section className={`panel editor-section issue-phase-card ${hasCrAssigned ? "" : "phase-muted"}`}>
        <button className="phase-title phase-toggle" type="button" onClick={() => togglePhase("dev")}>
          <ChevronDown size={18} />
          <div>
            <h2>DEV Processing</h2>
            <p>Testing and evaluation in the DEV system.</p>
          </div>
          <span className="phase-title-actions">
            <span className={`phase-badge ${isCancelled ? "cancelled" : hasCrAssigned ? "active" : "waiting"}`}>{isCancelled ? "Cancelled" : hasCrAssigned ? "Ready" : "Waiting CR"}</span>
            <span className="phase-chevron">{expandedPhases.dev ? "Hide" : "Show"}</span>
          </span>
        </button>
        {expandedPhases.dev ? (
          <div className="phase-pair-grid">
            <ValueHelpField label={<FieldLabel label="DEV Tester" badge="ai-powered" />} kind="people" role="tester" personMode="full_name" value={form.participants?.dev_tester || ""} onChange={(value) => updateParticipant("dev_tester", value)} placeholder="Full name" disabled={devDisabled} incompleteTarget="issue-dev-tester" />
            <TimestampInput label={<FieldLabel label="Testing Date" badge="auto-filled" />} value={form.timeline?.dev_tested_date} onChange={(value) => updateTimeline("dev_tested_date", value)} disabled={devDisabled} incompleteTarget="issue-dev-testing-date" />
            <ValueHelpField label={<FieldLabel label="DEV Evaluator" badge="ai-powered" />} kind="people" role="evaluator" personMode="full_name" value={form.participants?.dev_evaluator || ""} onChange={(value) => updateParticipant("dev_evaluator", value)} placeholder="Full name" disabled={devDisabled} incompleteTarget="issue-dev-evaluator" />
            <TimestampInput label={<FieldLabel label="Evaluation Date" badge="auto-filled" />} value={form.timeline?.dev_evaluated_date} onChange={(value) => updateTimeline("dev_evaluated_date", value)} disabled={devDisabled} incompleteTarget="issue-dev-evaluation-date" />
          </div>
        ) : null}
      </section>
      )}

      {/* QA Processing Section */}
      {(layoutStyle === "classic" || (layoutStyle === "quick_toggle" && !isQuickMode) || (layoutStyle === "tabs" && editorTab === "timeline")) && (
      <section className={`panel editor-section issue-phase-card ${qaReady ? "" : "phase-muted"}`}>
        <button className="phase-title phase-toggle" type="button" onClick={() => togglePhase("qa")}>
          <ChevronDown size={18} />
          <div>
            <h2>QA Processing</h2>
            <p>Testing and evaluation in the QA system.</p>
          </div>
          <span className="phase-title-actions">
            <span className={`phase-badge ${isCancelled ? "cancelled" : qaReady ? "active" : "waiting"}`}>{isCancelled ? "Cancelled" : qaReady ? "In QA" : "Not yet in QA"}</span>
            <span className="phase-chevron">{expandedPhases.qa ? "Hide" : "Show"}</span>
          </span>
        </button>
        {expandedPhases.qa ? (
          <div className="phase-pair-grid">
            <ValueHelpField label={<FieldLabel label="QA Transporter" badge="ai-powered" />} kind="people" role="transporter" personMode="full_name" value={form.participants?.qa_transporter || ""} onChange={(value) => updateParticipant("qa_transporter", value)} placeholder="Full name" disabled={qaDisabled} incompleteTarget="issue-qa-transporter" />
            <label><FieldLabel label="Transport Date" badge="auto-filled" /><input className="readonly-input" value={formatIssueTimestamp(primaryCr?.qa_import_date, primaryCr?.qa_import_time)} readOnly /></label>
            <ValueHelpField label={<FieldLabel label="QA Tester" badge="ai-powered" />} kind="people" role="tester" personMode="full_name" value={form.participants?.qa_tester || ""} onChange={(value) => updateParticipant("qa_tester", value)} placeholder="Full name" disabled={qaDisabled} incompleteTarget="issue-qa-tester" />
            <TimestampInput label={<FieldLabel label="Testing Date" badge="auto-filled" />} value={form.timeline?.qa_tested_date} onChange={(value) => updateTimeline("qa_tested_date", value)} disabled={qaDisabled} incompleteTarget="issue-qa-testing-date" />
            <ValueHelpField label={<FieldLabel label="QA Evaluator" badge="ai-powered" />} kind="people" role="evaluator" personMode="full_name" value={form.participants?.qa_evaluator || ""} onChange={(value) => updateParticipant("qa_evaluator", value)} placeholder="Full name" disabled={qaDisabled} incompleteTarget="issue-qa-evaluator" />
            <TimestampInput label={<FieldLabel label="Evaluation Date" badge="auto-filled" />} value={form.timeline?.qa_evaluated_date} onChange={(value) => updateTimeline("qa_evaluated_date", value)} disabled={qaDisabled} incompleteTarget="issue-qa-evaluation-date" />
          </div>
        ) : null}
      </section>
      )}

      {/* PRD Processing Section */}
      {(layoutStyle === "classic" || (layoutStyle === "quick_toggle" && !isQuickMode) || (layoutStyle === "tabs" && editorTab === "timeline")) && (
      <section className={`panel editor-section issue-phase-card ${prdReady ? "" : "phase-muted"}`}>
        <button className="phase-title phase-toggle" type="button" onClick={() => togglePhase("prd")}>
          <ChevronDown size={18} />
          <div>
            <h2>PRD Processing</h2>
            <p>PRD request, evaluation, approval, and transport execution.</p>
          </div>
          <span className="phase-title-actions">
            <span className={`phase-badge ${isCancelled ? "cancelled" : prdReady ? "active" : "waiting"}`}>{isCancelled ? "Cancelled" : prdReady ? "In PRD" : "Not yet in PRD"}</span>
            <span className="phase-chevron">{expandedPhases.prd ? "Hide" : "Show"}</span>
          </span>
        </button>
        {expandedPhases.prd ? (
          <div className="phase-pair-grid">
            <ValueHelpField label={<FieldLabel label="PRD Requester" badge="ai-powered" />} kind="people" role="requester" personMode="full_name" value={form.participants?.prd_requester || ""} onChange={(value) => updateParticipant("prd_requester", value)} placeholder="Full name" disabled={prdRequestDisabled} incompleteTarget="issue-prd-requester" />
            <TimestampInput label={<FieldLabel label="Request Date" badge="auto-filled" />} value={form.timeline?.prd_requested_date} onChange={(value) => updateTimeline("prd_requested_date", value)} disabled={prdRequestDisabled} incompleteTarget="issue-prd-request-date" />
            <ValueHelpField label={<FieldLabel label="PRD Evaluator" badge="ai-powered" />} kind="people" role="evaluator" personMode="full_name" value={form.participants?.prd_evaluator || ""} onChange={(value) => updateParticipant("prd_evaluator", value)} placeholder="Full name" disabled={prdRequestDisabled} incompleteTarget="issue-prd-evaluator" />
            <TimestampInput label={<FieldLabel label="Evaluation Date" badge="auto-filled" />} value={form.timeline?.prd_evaluated_date} onChange={(value) => updateTimeline("prd_evaluated_date", value)} disabled={prdRequestDisabled} incompleteTarget="issue-prd-evaluation-date" />
            <ValueHelpField label={<FieldLabel label="Approver" badge="ai-powered" />} kind="people" role="approver" personMode="full_name" value={form.participants?.approval || ""} onChange={(value) => updateParticipant("approval", value)} placeholder="Full name" disabled={prdRequestDisabled} incompleteTarget="issue-approver" />
            <TimestampInput label={<FieldLabel label="Approval Date" badge="auto-filled" />} value={form.timeline?.approval_date} onChange={(value) => updateTimeline("approval_date", value)} disabled={prdRequestDisabled} incompleteTarget="issue-approval-date" />
            <ValueHelpField label={<FieldLabel label="PRD Transporter" badge="ai-powered" />} kind="people" role="transporter" personMode="full_name" value={form.participants?.executor || ""} onChange={(value) => updateParticipant("executor", value)} placeholder="Full name" disabled={prdTransportDisabled} incompleteTarget="issue-prd-transporter" />
            <label><FieldLabel label="Transport Date" badge="auto-filled" /><input className="readonly-input" value={formatIssueTimestamp(primaryCr?.prd_import_date, primaryCr?.prd_import_time)} readOnly /></label>
          </div>
        ) : null}
      </section>
      )}


      <div className="editor-safe-space" aria-hidden="true" />
      <div className="issue-save-bar">
        <ModalAwareActionDock modalOpen={hasBlockingIssueDialog({
          hasTemplatePreview: Boolean(templatePreview),
          actionDialog,
          missingPeopleCount: missingPeople.length,
          showAiOverwriteModal
        })}>
          {mode === "change" ? (
            <>
              <div className="sticky-action-menu">
                <button className="secondary" type="button" onClick={() => {
                  setGenerateMenuOpen((current) => !current);
                  setMoreMenuOpen(false);
                }} disabled={templateBusy !== "" || !detail?.issue?.id}>
                  <FileOutput size={16} /> {templateBusy ? "Generating..." : "Generate"} <ChevronDown size={14} />
                </button>
                {generateMenuOpen ? (
                  <div className="sticky-action-menu-list">
                    {canIssue("issue.generate_glpi_template") ? <button type="button" onClick={() => {
                      setGenerateMenuOpen(false);
                      generateTemplate("ticket");
                    }}><FileOutput size={15} /> GLPI Ticket Template</button> : null}
                    {hasSavedCrLink && hasSavedGlpiNo && canIssue("issue.generate_email") ? (
                      <button type="button" onClick={() => {
                        setGenerateMenuOpen(false);
                        generateTemplate("email");
                      }}><FileOutput size={15} /> Confirmation Email</button>
                    ) : null}
                    {canSendReminder && canIssue("issue.reminder") ? <button type="button" onClick={() => { setGenerateMenuOpen(false); generateTemplate("reminder"); }}><Mail size={15} /> Reminder Email</button> : null}
                    {hasSavedCrLink ? (
                      <>
                        {canIssue("issue.generate_cr_transport_form") ? <button type="button" onClick={() => {
                          setGenerateMenuOpen(false);
                          generateCrTransportTemplate();
                        }}><FileOutput size={15} /> CR Transport Form</button> : null}
                        {canIssue("issue.generate_cr_user_form") ? <button type="button" onClick={() => {
                          setGenerateMenuOpen(false);
                          generateUserCrTemplate();
                        }}><FileOutput size={15} /> CR User Form</button> : null}
                        {canIssue("issue.generate_cr_user_form") ? <button type="button" onClick={() => {
                          setGenerateMenuOpen(false);
                          generateUatTemplate();
                        }}><ClipboardCheck size={15} /> UAT Form</button> : null}
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
          {mode === "change" && detail?.issue ? (
            <div className="sticky-action-menu">
              <button className="secondary" type="button" onClick={() => {
                setMoreMenuOpen((current) => !current);
                setGenerateMenuOpen(false);
              }}><MoreVertical size={16} /> More <ChevronDown size={14} /></button>
              {moreMenuOpen ? (
                <div className="sticky-action-menu-list">
                  {!isCancelled && canIssue("issue.cancel_delete") ? (
                    <button type="button" onClick={() => {
                      setMoreMenuOpen(false);
                      setActionDialog("cancel");
                    }}><Ban size={15} /> Cancel Issue</button>
                  ) : null}
                  {canIssue("issue.cancel_delete") ? <button className="danger-menu-item" type="button" onClick={() => {
                    setMoreMenuOpen(false);
                    setActionDialog("delete");
                  }}><Trash2 size={15} /> Delete Issue</button> : null}
                </div>
              ) : null}
              {isCancelled ? <span className="readonly-note">Read-Only</span> : null}
            </div>
          ) : null}
          {!isCancelled ? (
            <button
              className="primary"
              type="submit"
              disabled={saving}
              style={{
                height: "36px",
                padding: "0 18px",
                borderRadius: "8px",
                fontWeight: "600",
                fontSize: "0.875rem",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                background: "#0f766e",
                color: "#ffffff",
                border: "none",
                cursor: saving ? "not-allowed" : "pointer"
              }}
            >
              <Save size={16} className={saving ? "spinner" : ""} />
              <span>{saving ? "Saving..." : "Save Issue"}</span>
            </button>
          ) : null}
        </ModalAwareActionDock>
      </div>
      {templatePreview ? (
        <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setTemplatePreview(null); }}>
          <section className="modal-card template-preview-modal" role="dialog" aria-modal="true" aria-labelledby="template-preview-title" style={{ width: "90%", maxWidth: "680px", padding: "24px", borderRadius: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
              <h2 id="template-preview-title" style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700 }}>{templatePreview.title}</h2>
              <button type="button" onClick={() => { setTemplatePreview(null); setReminderPreview(null); }} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-muted)" }}>
                <X size={18} />
              </button>
            </div>

            {reminderPreview ? (
              <div className="template-preview-recipients">
                {reminderPreview.skippedRecipients.length ? <p><strong>Skipped:</strong> {reminderPreview.skippedRecipients.join(", ")}</p> : null}
                <ReminderEmailFields draft={reminderDraft} onChange={setReminderDraft} aiBusy={reminderAiBusy} onDraftWithAi={async () => {
                  if (!detail?.issue?.id) return;
                  setReminderAiBusy(true);
                  try { const result = await draftIssueReminderWithAi(detail.issue.id, reminderDraft); setReminderDraft((current) => ({ ...current, notes: result.notes })); }
                  catch (err) { onNotify?.("error", err instanceof Error ? err.message : String(err)); }
                  finally { setReminderAiBusy(false); }
                }} />
              </div>
            ) : null}

            {!reminderPreview && (templatePreview.previewHtml || templatePreview.bodyHtml) ? (
              <div className="template-preview-body" dangerouslySetInnerHTML={{ __html: templatePreview.previewHtml || templatePreview.bodyHtml || "" }} />
            ) : (
              <pre className="template-preview-body" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{templatePreview.body}</pre>
            )}

            {templatePreview.warning ? <p role="status">{templatePreview.warning}</p> : null}
            <div className="modal-actions" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "10px", marginTop: "20px", flexWrap: "wrap" }}>
              {reminderPreview ? <button type="button" className="primary" disabled={reminderSending || !reminderDraft.to.trim() || !reminderDraft.actions.length || (reminderDraft.actions.includes("other") && !reminderDraft.otherAction.trim())} onClick={async () => {
                if (!detail?.issue?.id) return;
                setReminderSending(true);
                try { await sendIssueReminder(detail.issue.id, reminderDraft); onNotify?.("success", "Reminder email sent successfully."); setTemplatePreview(null); setReminderPreview(null); }
                catch (err) { onNotify?.("error", err instanceof Error ? err.message : String(err)); }
                finally { setReminderSending(false); }
              }}><Mail size={15} /> {reminderSending ? "Sending..." : "Send Email"}</button> : null}
              <button type="button" className="secondary" disabled={templatePreview.failed} onClick={() => void runTemplatePreviewAction("copy", {
                copy: () => copyTemplateToClipboard(true),
                openGlpi: () => undefined
              })} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {copiedTemplate ? <CheckCircle2 size={15} color="#10b981" /> : <Copy size={15} />}
                <span>{copiedTemplate ? "Copied!" : "Copy Template"}</span>
              </button>

              {!templatePreview.failed && templatePreview.title.includes("GLPI") && canIssue("issue.create_glpi_ticket") && canIssue("issue.generate_glpi_template") && (
                <button
                  type="button"
                  className="primary"
                  style={{ display: "inline-flex", alignItems: "center", gap: "8px", background: "#0f766e", color: "white", padding: "8px 16px", borderRadius: "8px", fontWeight: 600, border: "none", cursor: "pointer" }}
                  onClick={() => {
                    if (!detail?.issue || !templatePreview) return;
                    const currentIssue = detail.issue;
                    const currentTemplate = templatePreview;
                    void runTemplatePreviewAction("open-glpi", {
                      copy: () => copyTemplateToClipboard(false),
                      openGlpi: () => {
                        submitGlpiPrefill(window, buildGlpiPrefillSubmission({
                          title: `Issue no: ${issueKey} (${currentIssue.issue_name})`,
                          descriptionHtml: currentTemplate.bodyHtml || currentTemplate.body,
                          openedAt: formatGlpiOpeningDate(),
                          requesterGlpiUserIds: currentTemplate.requesterGlpiUserIds || [],
                          abaperGlpiUserIds: currentTemplate.abaperGlpiUserIds || []
                        }));
                        onNotify?.("success", "GLPI preview opened. Review the pre-filled form before clicking Add.");
                      }
                    });
                  }}
                >
                  <ExternalLink size={15} />
                  <span>Create Ticket in GLPI</span>
                </button>
              )}

              <button type="button" className="secondary" onClick={() => setTemplatePreview(null)}>
                <X size={15} /> Close
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {actionDialog ? (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="issue-action-title">
            {actionDialog === "cancel" ? (
              <>
                <h2 id="issue-action-title">Cancel Issue {issueKey}</h2>
                <p>Issue will be marked as cancelled and all linked CR SAP numbers will be detached. The issue history will remain available.</p>
                <label>Cancel Reason
                  <textarea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Reason for cancelling this issue" rows={4} autoFocus />
                </label>
                <div className="modal-actions">
                  <button type="button" className="secondary" onClick={() => setActionDialog("")}><X size={15} /> Close</button>
                  <button type="button" className="danger-secondary" disabled={!cancelReason.trim() || actionBusy === "cancel"} onClick={cancelCurrentIssue}>
                    <Ban size={15} /> {actionBusy === "cancel" ? "Cancelling" : "Confirm Cancel"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id="issue-action-title">Delete Issue {issueKey}</h2>
                <p>This will permanently delete the issue from the database. Type the full issue number to confirm.</p>
                <label>Confirmation
                  <input value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} placeholder={issueKey} autoFocus />
                </label>
                <div className="modal-actions">
                  <button type="button" className="secondary" onClick={() => setActionDialog("")}><X size={15} /> Close</button>
                  <button type="button" className="danger" disabled={deleteConfirm.trim() !== issueKey || actionBusy === "delete"} onClick={deleteCurrentIssue}>
                    <Trash2 size={15} /> {actionBusy === "delete" ? "Deleting" : "Confirm Delete"}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}
      {missingPeople.length ? (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card people-registration-modal" role="dialog" aria-modal="true" aria-labelledby="people-registration-title">
            <h2 id="people-registration-title">Complete People Master Data</h2>
            <p>The following names are not fully registered in the database. Please complete person details before saving.</p>
            <div className="people-registration-list">
              {missingPeople.map((person, index) => (
                <div className="people-registration-row" key={`${person.mode}-${person.name}-${index}`}>
                  <strong>{person.name}</strong>
                  <small>{person.mode === "full_name" ? "Expected as full name" : "Expected as nickname"}</small>
                  <label>Full Name
                    <input value={newPeople[index]?.fullName || ""} onChange={(event) => updateNewPerson(index, "fullName", event.target.value)} required />
                  </label>
                  <label>Nickname
                    <input value={newPeople[index]?.nickname || ""} onChange={(event) => updateNewPerson(index, "nickname", event.target.value)} required />
                  </label>
                  <label>Department
                    <input value={newPeople[index]?.department || ""} onChange={(event) => updateNewPerson(index, "department", event.target.value)} required />
                  </label>
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => {
                setMissingPeople([]);
                setNewPeople([]);
                setPendingSavePayload(null);
              }}><X size={15} /> Cancel</button>
              <button type="button" className="primary" disabled={saving || newPeople.some((person) => !person.fullName?.trim() || !person.nickname?.trim() || !person.department?.trim())} onClick={registerMissingPeopleAndSave}>
                <Save size={15} /> {saving ? "Saving" : "Save People and Issue"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
      </form>
      <UIModal
        isOpen={showAiOverwriteModal}
        onClose={() => setShowAiOverwriteModal(false)}
        title="Replace Existing Content?"
        subtitle="The following fields already contain data. Uncheck any field you want AI to KEEP without replacing:"
        type="purple"
        confirmText="Generate AI"
        cancelText="Cancel"
        confirmDisabled={generatingAi}
        onConfirm={async () => {
          setShowAiOverwriteModal(false);
          await executeAiGeneration(aiOverwriteSelections);
        }}
      >
        {(() => {
          const fields = getExistingFormFields();
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", maxHeight: "360px", overflowY: "auto", paddingRight: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <span style={{ fontSize: "0.75rem", color: "var(--color-text-muted, #64748b)" }}>
                  Select fields to replace with AI suggestions:
                </span>
                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      const all: Record<string, boolean> = {};
                      fields.forEach((f) => { all[f.key] = true; });
                      setAiOverwriteSelections(all);
                    }}
                    style={{ border: "none", background: "none", color: "#6366f1", fontSize: "0.75rem", fontWeight: "600", cursor: "pointer", padding: 0 }}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const none: Record<string, boolean> = {};
                      fields.forEach((f) => { none[f.key] = false; });
                      setAiOverwriteSelections(none);
                    }}
                    style={{ border: "none", background: "none", color: "#dc2626", fontSize: "0.75rem", fontWeight: "600", cursor: "pointer", padding: 0 }}
                  >
                    Deselect All
                  </button>
                </div>
              </div>

              {fields.map((field) => {
                const isChecked = Boolean(aiOverwriteSelections[field.key]);
                const categoryColor = field.category === "Analysis" ? "#6366f1" : field.category === "People" ? "#0f766e" : "#d97706";

                return (
                  <label
                    key={field.key}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.85rem",
                      cursor: "pointer",
                      fontSize: "0.85rem",
                      color: "var(--color-text, #1f2937)",
                      background: isChecked ? "var(--color-bg-subtle, #f8fafc)" : "var(--color-bg, #ffffff)",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      border: isChecked ? "1px solid #c7d2fe" : "1px solid var(--color-border, #e2e8f0)",
                      transition: "all 0.15s ease"
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => setAiOverwriteSelections((prev) => ({ ...prev, [field.key]: e.target.checked }))}
                      style={{ margin: 0, width: "1.1rem", height: "1.1rem", accentColor: "#6366f1", flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: 600 }}>Replace {field.label}</span>
                        <span
                          style={{
                            fontSize: "0.7rem",
                            padding: "1px 6px",
                            borderRadius: "4px",
                            background: `${categoryColor}15`,
                            color: categoryColor,
                            fontWeight: 600
                          }}
                        >
                          {field.category}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: "0.75rem",
                          color: "var(--color-text-muted, #6b7280)",
                          fontStyle: "italic",
                          marginTop: "2px",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis"
                        }}
                      >
                        Current: "{field.currentValue.length > 55 ? `${field.currentValue.slice(0, 55)}...` : field.currentValue}"
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          );
        })()}
      </UIModal>
      <UIModal
        isOpen={createCrModalOpen}
        onClose={() => setCreateCrModalOpen(false)}
        title="Create CR Transport"
        subtitle="Resolve SAP repository objects and create a controlled Workbench request."
        maxWidth="920px"
        hideFooter={true}
        headerActions={
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 10px",
              borderRadius: "6px",
              background: "#ecfdf5",
              color: "#0f766e",
              border: "1px solid #a7f3d0",
              fontWeight: "600",
              fontSize: "0.8rem",
              marginRight: "4px"
            }}
          >
            <Database size={13} />
            <span>{sapSystems?.find((s) => s.code === crTargetSystem)?.description || sapSystems?.find((s) => s.code === crTargetSystem)?.code || transportTargetLabel(crTargetSystem)}</span>
          </span>
        }
      >
        <CrTransportCreate
          initialDescription={form.requestDescription}
          targetSystem={crTargetSystem}
          onTargetSystemChange={setCrTargetSystem}
          availableSystems={sapSystems}
          isModal={true}
          onExistingRequestSelected={(requestNo) => {
            setForm((current) => ({ ...current, crLinks: appendExistingCrLink(current.crLinks || "", requestNo) }));
            setCreateCrModalOpen(false);
            onNotify?.("success", `Existing CR ${requestNo} was added to this Issue. Save the Issue to keep the link.`);
          }}
          onRequestCreated={(requestNo, _taskNo, response) => {
            update("crLinks", requestNo);
            const preview = getCreatedCrPreview(response);
            if (preview) {
              setCrPreview((current) => ({ ...current, [requestNo]: preview }));
            }
            setCreateCrModalOpen(false);
            onNotify?.(
              response.syncCompleted ? "success" : "error",
              response.syncCompleted
                ? `Created, synced, and linked CR Transport ${requestNo}`
                : `Created and linked CR Transport ${requestNo}, but CR sync failed: ${response.syncMessage || "Unknown sync error"}`
            );
          }}
        />
      </UIModal>
      <UIModal
        isOpen={releaseCrModalOpen}
        onClose={() => {
          if (releaseCrBusy) {
            onNotify?.("error", "The CR operation is still in progress. Wait for it to finish before closing this dialog.");
            return;
          }
          setReleaseCrModalOpen(false);
        }}
        title="Release CR Transport"
        subtitle="Test and release the Created CR transports linked to this Issue."
        maxWidth="920px"
        hideFooter={true}
        headerActions={
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 10px",
              borderRadius: "6px",
              background: "#ecfdf5",
              color: "#0f766e",
              border: "1px solid #a7f3d0",
              fontWeight: "600",
              fontSize: "0.8rem",
              marginRight: "4px"
            }}
          >
            <Database size={13} />
            <span>{(() => {
              const target = releaseCrCandidates[0]?.targetSystem || crTargetSystem;
              const configured = sapSystems?.find((system) => system.code === target);
              return configured?.description || transportTargetLabel(target);
            })()}</span>
          </span>
        }
      >
        <IssueCrTransportRelease
          candidates={releaseCrCandidates}
          targetLabel={(() => {
            const target = releaseCrCandidates[0]?.targetSystem || crTargetSystem;
            const configured = sapSystems?.find((system) => system.code === target);
            return transportSystemOptionLabel(target, configured?.description);
          })()}
          targetLabels={Object.fromEntries(
            [...new Set(releaseCrCandidates.map((candidate) => candidate.targetSystem).filter(Boolean))]
              .map((target) => {
                const code = String(target);
                const configured = sapSystems?.find((system) => system.code === code);
                return [code, transportSystemOptionLabel(code, configured?.description)];
              })
          )}
          onBusyChange={setReleaseCrBusy}
          onReleased={async (requests) => {
            setReleasedIssueCrRequests((current) => new Set([...current, ...requests]));
            onNotify?.("success", `${requests.length === 1 ? requests[0] : `${requests.length} CR transports`} released successfully.`);
            await onCrReleased?.();
          }}
        />
      </UIModal>
    </>
  );
}

function ChangeIssue({
  initialIssueId,
  initialAction = "",
  initialIncompleteItem = null,
  refreshToken = 0,
  layoutStyleOverride,
  crTargetSystem,
  onTargetSystemChange,
  sapSystems,
  onSave,
  onCancel,
  onDelete,
  onNotify,
  onDirtyChange,
  canSendReminder = false,
  accessUser
}: {
  initialIssueId?: number | null;
  initialAction?: "" | "cancel" | "delete";
  initialIncompleteItem?: IncompleteItem | null;
  refreshToken?: number;
  layoutStyleOverride?: "tabs" | "quick_toggle" | "classic";
  crTargetSystem?: string;
  onTargetSystemChange?: (val: string) => void;
  sapSystems?: SapSystemRow[];
  onSave: (payload: IssueSavePayload) => Promise<void>;
  onCancel: (id: number, reason: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onNotify: (type: "success" | "error", message: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  canSendReminder?: boolean;
  accessUser?: AuthUser | null;
}) {
  const [selection, setSelection] = useState({ q: "", glpi: "", crHelpdesk: "", cr: "" });
  const [candidates, setCandidates] = useState<IssueRow[]>([]);
  const [changeDetail, setChangeDetail] = useState<IssueDetail | null>(null);
  const [showCandidates, setShowCandidates] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [navigationRequest, setNavigationRequest] = useState<{ sequence: number; item: IncompleteItem } | null>(null);
  const loadedInitialIssueId = useRef<number | null>(null);
  const searchKey = `${selection.q.trim()}|${selection.glpi.trim()}|${selection.crHelpdesk.trim()}|${selection.cr.trim()}`;

  useEffect(() => {
    if (!initialIssueId) return;
    if (loadedInitialIssueId.current === initialIssueId && changeDetail?.issue?.id === initialIssueId) return;
    loadedInitialIssueId.current = initialIssueId;
    setSearching(true);
    fetchIssueDetail(initialIssueId)
      .then((nextDetail) => {
        setChangeDetail(nextDetail);
        setSelection({
          q: nextDetail.issue?.issue_key || "",
          glpi: nextDetail.issue?.primary_glpi_ticket ? String(nextDetail.issue.primary_glpi_ticket) : "",
          crHelpdesk: nextDetail.issue?.primary_cr_helpdesk_no || "",
          cr: nextDetail.issue?.primary_cr || ""
        });
        setCandidates([]);
        setShowCandidates(false);
        setSearched(false);
      })
      .catch((err) => onNotify("error", err instanceof Error ? err.message : String(err)))
      .finally(() => setSearching(false));
  }, [initialIssueId, onNotify]);

  useEffect(() => {
    if (!initialIncompleteItem) {
      setNavigationRequest(null);
      return;
    }
    if (!initialIssueId || changeDetail?.issue?.id !== initialIssueId) return;
    setNavigationRequest((current) => ({ sequence: (current?.sequence || 0) + 1, item: initialIncompleteItem }));
  }, [changeDetail?.issue?.id, initialIncompleteItem, initialIssueId]);

  useEffect(() => {
    if (!refreshToken || !changeDetail?.issue?.id) return;
    fetchIssueDetail(changeDetail.issue.id)
      .then(setChangeDetail)
      .catch((err) => onNotify("error", err instanceof Error ? err.message : String(err)));
  }, [refreshToken]);

  useEffect(() => {
    if (!selection.q.trim() && !selection.glpi.trim() && !selection.crHelpdesk.trim() && !selection.cr.trim()) {
      setCandidates([]);
      return;
    }
    const timeout = window.setTimeout(() => {
      fetchIssueCandidates(selection)
        .then((rows) => setCandidates(rows))
        .catch(() => setCandidates([]));
    }, 450);
    return () => window.clearTimeout(timeout);
  }, [searchKey]);

  function updateSelection(key: keyof typeof selection, value: string) {
    setSelection((current) => ({ ...current, [key]: key === "cr" ? value.toUpperCase() : value }));
    setShowCandidates(true);
  }

  async function search(event?: FormEvent) {
    event?.preventDefault();
    setSearched(true);
    setShowCandidates(true);
    if (!selection.q.trim() && !selection.glpi.trim() && !selection.crHelpdesk.trim() && !selection.cr.trim()) {
      onNotify("error", "Please enter at least Issue key, CR Helpdesk, CR SAP, GLPI, or description before searching.");
      setCandidates([]);
      return;
    }
    setSearching(true);
    try {
      const rows = await fetchIssueCandidates(selection);
      setCandidates(rows);
      if (!rows.length) {
        onNotify("error", "No matching issue found.");
        return;
      }
      await openIssue(rows[0]);
      if (rows.length > 1) onNotify("success", `${rows.length} issues found. First issue displayed; select another candidate if needed.`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  }

  async function openIssue(issue: IssueRow) {
    const nextDetail = await fetchIssueDetail(issue.id);
    setChangeDetail(nextDetail);
    setShowCandidates(false);
  }

  const missing = changeDetail?.issue && changeDetail.issue.issue_status !== "cancelled" ? getIncompleteItems(changeDetail) : [];
  const missingGroups = groupIncompleteItems(missing);

  function navigateToIncompleteItem(item: IncompleteItem) {
    setNavigationRequest((current) => ({ sequence: (current?.sequence || 0) + 1, item }));
  }

  return (
    <div className="issue-change-layout">
      {changeDetail ? (
        <IssueEditor
          mode="change"
          detail={changeDetail}
          accessUser={accessUser}
          layoutStyleOverride={layoutStyleOverride}
          initialAction={initialAction}
          navigationRequest={navigationRequest}
          crTargetSystem={crTargetSystem}
          onTargetSystemChange={onTargetSystemChange}
          sapSystems={sapSystems}
          onNotify={onNotify}
          onSave={onSave}
          onCancel={onCancel}
          onDelete={onDelete}
          onCrReleased={async () => {
            if (!changeDetail.issue?.id) return;
            const refreshed = await fetchIssueDetail(changeDetail.issue.id);
            setChangeDetail(refreshed);
          }}
          onDirtyChange={onDirtyChange}
          canSendReminder={canSendReminder}
        />
      ) : searching ? (
        <section className="panel issue-editor-panel" style={{ display: "flex", alignItems: "center", gap: "10px", padding: "30px" }}>
          <Loader2 className="spinner" size={20} color="var(--color-primary)" />
          <span>Loading issue details...</span>
        </section>
      ) : (
        <section className="panel issue-editor-panel" style={{ padding: "30px" }}>
          <h2>Change Issue</h2>
          <p className="empty">Pilih issue dari menu Report terlebih dahulu.</p>
        </section>
      )}
    </div>
  );
}

function ValueHelpField({
  label,
  kind,
  value,
  onChange,
  placeholder,
  disabled = false,
  onSelectRow,
  personMode = "full_name",
  incompleteTarget,
  role
}: {
  label: React.ReactNode | string;
  kind: ValueHelpKind;
  personMode?: "full_name" | "nickname";
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  onSelectRow?: (row: Record<string, unknown>) => void;
  incompleteTarget?: string;
  role?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => setQuery(value), [value]);

  useEffect(() => {
    if (!open) return;
    const timeout = window.setTimeout(() => {
      fetchValueHelp(kind, lastToken(query), { role })
        .then((result) => setRows(result.rows))
        .catch(() => setRows([]));
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [open, query, kind, role]);

  function choose(row: Record<string, unknown>) {
    const selected = valueHelpValue(kind, row, personMode);
    onChange(appendToken(value, selected));
    onSelectRow?.(row);
    setOpen(false);
  }

  return (
    <label
      className="value-help-field"
      data-incomplete-target={incompleteTarget}
      onBlurCapture={(event) => {
        const nextFocus = event.relatedTarget as Node | null;
        if (!nextFocus || !event.currentTarget.contains(nextFocus)) setOpen(false);
      }}
    >
      {label}
      <input
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onFocus={() => {
          if (!disabled) setOpen(true);
        }}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
        onChange={(event) => {
          if (disabled) return;
          setQuery(event.target.value);
          onChange(event.target.value);
          setOpen(true);
        }}
      />
      {open ? (
        <div className="value-help-menu">
          {rows.map((row, index) => (
            <button type="button" key={index} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(row)}>
              <strong>{valueHelpValue(kind, row, personMode)}</strong>
              <small>{valueHelpDescription(kind, row)}</small>
            </button>
          ))}
          {rows.length === 0 ? <span>No value found</span> : null}
        </div>
      ) : null}
    </label>
  );
}

function TimestampInput({
  label,
  value,
  onChange,
  disabled = false,
  incompleteTarget
}: {
  label: React.ReactNode | string;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  incompleteTarget?: string;
}) {
  const [editing, setEditing] = useState(false);
  const inputValue = toDatetimeInput(value);

  if (disabled) {
    return (
      <label className="timestamp-field" data-incomplete-target={incompleteTarget}>
        {label}
        <input className="readonly-input" value={formatIssueTimestamp(value)} disabled />
      </label>
    );
  }

  return (
    <label className={`timestamp-field ${editing ? "is-editing" : ""}`} data-incomplete-target={incompleteTarget}>
      {label}
      {editing ? (
        <input
          type="datetime-local"
          value={inputValue}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => setEditing(false)}
          autoFocus
        />
      ) : (
        <button type="button" className="timestamp-display-input" onClick={() => setEditing(true)}>
          <span>{formatIssueTimestamp(value)}</span>
        </button>
      )}
    </label>
  );
}

function MultiValueHelpField({
  label,
  kind,
  personMode = "full_name",
  value,
  onChange,
  placeholder,
  disabled = false,
  role
}: {
  label: React.ReactNode | string;
  kind: ValueHelpKind;
  personMode?: "full_name" | "nickname";
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  role?: string;
}) {
  const rows = value ? value.split(/[;,]/).map((item) => item.trim()) : [];
  const visibleRows = rows.length ? rows : [""];

  function commit(nextRows: string[]) {
    onChange(nextRows.map((item) => item.trim()).filter(Boolean).join("; "));
  }

  function updateRow(index: number, nextValue: string) {
    const nextRows = [...visibleRows];
    nextRows[index] = nextValue;
    commit(nextRows);
  }

  function removeRow(index: number) {
    commit(visibleRows.filter((_, rowIndex) => rowIndex !== index));
  }

  function addRow() {
    onChange(value.trim() ? `${value.replace(/\s*$/, "")}; ` : "");
  }

  return (
    <div className="multi-value-field">
      <div className="multi-value-heading">
        <span>{label}</span>
        <button type="button" className="mini-action" onClick={addRow} disabled={disabled}><Plus size={14} /> Add</button>
      </div>
      {visibleRows.map((rowValue, index) => (
        <div className="multi-value-row" key={`multi-row-${index}`}>
          <ValueHelpField
            label={index === 0 ? "" : `Person #${index + 1}`}
            kind={kind}
            role={role}
            personMode={personMode}
            value={rowValue}
            onChange={(nextValue) => updateRow(index, nextValue)}
            placeholder={placeholder}
            disabled={disabled}
          />
          <button type="button" className="icon-action" onClick={() => removeRow(index)} disabled={disabled || visibleRows.length === 1}>-</button>
        </div>
      ))}
    </div>
  );
}

async function fetchIssueCandidates(selection: { q?: string; glpi?: string; crHelpdesk?: string; cr?: string }) {
  const result = await fetchIssueList({
    status: "all",
    q: selection.q?.trim() || undefined,
    glpi: selection.glpi?.trim() || undefined,
    crHelpdesk: selection.crHelpdesk?.trim() || undefined,
    cr: selection.cr?.trim() || undefined,
    page: 1,
    pageSize: 8
  });
  return result.rows;
}

function Status({ value }: { value?: string }) {
  return <span className={`status ${value || "unknown"}`}>{formatStatusLabel(value)}</span>;
}

function formatIssueLinkStatus(relationStatus: string, issueStatus?: string) {
  if (relationStatus === "cancelled") return "cancelled";
  if (relationStatus === "deleted") return "deleted";
  if (relationStatus === "replaced") return "replaced";
  return issueStatus || "active";
}

function requestKey(request: CrRequest) {
  return `${request.sap_system_code}:${request.trkorr}`;
}

function parseRequestKey(value: string) {
  const [sapSystemCode, ...rest] = value.split(":");
  return {
    sapSystemCode: sapSystemCode || "DEV",
    trkorr: rest.join(":")
  };
}

function systemLabel(system: SapSystemConfig) {
  return `${system.code} - ${system.server || "-"} - ${"TRSTDEV"}`;
}

function toggleSystem(current: string[], code: string) {
  if (current.includes(code)) {
    return current.length === 1 ? current : current.filter((item) => item !== code);
  }
  return [...current, code];
}

function formatDate(value?: string) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString();
}

function lifecycleLabel(status?: string, value?: string) {
  if (status === "imported") return formatIssueTimestamp(value);
  if (status === "failed") return "Failed";
  return "-";
}

function formatStatusLabel(value?: string) {
  switch (value) {
    case "created":
      return "Created";
    case "ok":
      return "OK";
    case "in_progress":
      return "In Progress";
    case "open":
      return "Open";
    case "cancelled":
      return "Cancelled";
    case "active":
      return "Active";
    case "deleted":
      return "Deleted";
    case "replaced":
      return "Replaced";
    case "pending_qa":
      return "Pending to QA";
    case "in_qa":
      return "In QA";
    case "pending_prd":
      return "Pending to PRD";
    case "in_prd":
      return "In PRD";
    case "outstanding":
      return "Outstanding";
    case "released":
      return "Released";
    default:
      if (!value) return "Unknown";
      return value
        .replace(/_/g, " ")
        .replace(/\b\w/g, (char) => char.toUpperCase());
  }
}

function displayLifecycleStatus(value?: string) {
  switch (value) {
    case "in_prd":
      return "in_prd";
    case "pending_prd":
    case "in_qa":
      return "in_qa";
    case "pending_qa":
    case "released":
      return "released";
    case "outstanding":
    case "created":
      return "created";
    default:
      return value || "unknown";
  }
}

function displayLifecycleStatusFromDetail(detail: CrDetail | null, fallback?: string) {
  if (detail?.lifecycle.prd_status === "imported") return "in_prd";
  if (detail?.lifecycle.qa_status === "imported") return "in_qa";
  if (detail?.lifecycle.released_at) return "released";
  if (detail?.lifecycle.created_at) return "created";
  return displayLifecycleStatus(fallback);
}

function formatDateTime(value?: string) {
  const date = parseAppTimestamp(value);
  return date ? date.toLocaleString() : "-";
}

function formatIssueTimestamp(value?: string, time?: string) {
  if (!value) return "-";
  const date = parseAppTimestamp(value, time || "08:00:00");
  return date ? date.toLocaleString() : "-";
}

function pageText(pagination: { page: number; pageSize: number; total: number }) {
  if (!pagination.total) return "Showing 0 of 0";
  const start = (pagination.page - 1) * pagination.pageSize + 1;
  const end = Math.min(pagination.page * pagination.pageSize, pagination.total);
  return `Showing ${start}-${end} of ${pagination.total}`;
}

function reportFilterKey(value: CrFilters) {
  return [
    value.status || "all",
    value.lifecycleStatus || "all",
    value.owner || "",
    value.moduleCode || "",
    value.q?.trim() || "",
    value.fromDate || "",
    value.toDate || "",
    value.pageSize || 25
  ].join("|");
}

function issueFilterKey(value: IssueFilters) {
  return [
    value.status || "all",
    value.q?.trim() || "",
    value.requester?.trim() || "",
    value.abaper?.trim() || "",
    value.cr?.trim() || "",
    value.glpi?.trim() || "",
    value.crHelpdesk?.trim() || "",
    value.fromDate || "",
    value.toDate || "",
    value.pageSize || 25,
    value.moduleGroup || "",
    [...(value.moduleIds || [])].sort((a,b)=>a-b).join(","),
    value.moduleAssignment || "",
    value.project || ""
  ].join("|");
}

function GlpiMetaCard({ value }: { value?: number }) {
  if (!value) {
    return <span>GLPI<strong>-</strong></span>;
  }
  return (
    <a
      className="glpi-meta-card"
      href={glpiUrl(value)}
      target="_blank"
      rel="noreferrer"
    >
      GLPI<strong>{value}</strong>
    </a>
  );
}

function glpiUrl(value: number) {
  return `https://itsm.trst.co.id/front/ticket.form.php?id=${value}`;
}

function formatGlpi(value?: number) {
  if (!value) return "-";
  return String(value);
}

function formatGlpiStatus(value?: string) {
  if (!value) return "";
  const labels: Record<string, string> = {
    "1": "New",
    "2": "Processing",
    "3": "Planned",
    "4": "Pending",
    "5": "Solved",
    "6": "Closed"
  };
  return labels[value] || value;
}

function formatCrHelpdeskNumbers(detail: IssueDetail | null) {
  return detail?.crHelpdeskNumbers?.map((item) => item.cr_helpdesk_no)?.join("; ") || "";
}

function issueFormFromDetail(detail: IssueDetail | null): IssueSavePayload {
  const issue = detail?.issue;
  const participants = Object.fromEntries(
    PARTICIPANT_GROUPS.flatMap((group) => group.roles).map((role) => [
      role,
      (detail?.participants || [])
        .filter((participant) => participant.role === role)
        .map((participant) => participant.full_name || participant.nickname || participant.person_name_snapshot)
        .join("; ") || ""
    ])
  ) as Record<string, string>;

  return {
    moduleIds: moduleIdsFromModules(issue?.modules),
    id: issue?.id,
    issueNo: issue?.issue_no,
    subIssueNo: issue?.sub_issue_no || "01",
    issueName: issue?.issue_name || "",
    requestDescription: detail?.crLinks?.[0]?.cr_description_snapshot || issue?.primary_cr_description || "",
    requesterNames: participants.requester || issue?.requester_name_snapshot || "",
    abaperNames: participants.abaper || issue?.abaper_name_snapshot || "",
    problemAnalysis: issue?.problem_analysis || "",
    impactAnalysis: issue?.impact_analysis || "",
    emailSubject: issue?.email_subject || "",
    createIssueDate: toDatetimeInput(issue?.create_issue_date) || currentDatetimeInput(),
    sourceIssueStatus: issue?.source_issue_status || (issue?.issue_status === "cancelled" ? "cancelled" : "open"),
    cancelledDate: toDatetimeInput(issue?.cancelled_date) || "",
    cancelledReason: issue?.cancelled_reason || "",
    glpiTickets: detail?.glpi?.map((ticket) => ticket.ticket_number)?.join("; ") || "",
    crHelpdeskNumbers: detail?.crHelpdeskNumbers?.map((item) => item.cr_helpdesk_no)?.join("; ") || "",
    crLinks: detail?.crLinks?.map((link) => link.trkorr)?.join("; ") || "",
    participants,
    timeline: {
      dev_tested_date: toDatetimeInput(readTimelineDate(detail?.devTimeline, "dev_tested_date")),
      dev_evaluated_date: toDatetimeInput(readTimelineDate(detail?.devTimeline, "dev_evaluated_date")),
      qa_tested_date: toDatetimeInput(readTimelineDate(detail?.qaTimeline, "qa_tested_date")),
      qa_evaluated_date: toDatetimeInput(readTimelineDate(detail?.qaTimeline, "qa_evaluated_date")),
      prd_requested_date: toDatetimeInput(readTimelineDate(detail?.prdTimeline, "prd_requested_date")),
      prd_evaluated_date: toDatetimeInput(readTimelineDate(detail?.prdTimeline, "prd_evaluated_date")),
      approval_date: toDatetimeInput(readTimelineDate(detail?.prdTimeline, "approval_date"))
    }
  };
}

function valueHelpValue(kind: ValueHelpKind, row: Record<string, unknown>, personMode: "full_name" | "nickname" = "full_name") {
  if (kind === "glpi") return String(row.ticket_number || "");
  if (kind === "cr-helpdesk") return String(row.cr_helpdesk_no || "");
  if (kind === "cr") return String(row.trkorr || "");
  return String(personMode === "nickname" ? row.nickname || row.full_name || "" : row.full_name || row.nickname || "");
}

function valueHelpDescription(kind: ValueHelpKind, row: Record<string, unknown>) {
  if (kind === "glpi") return [row.title, formatValueHelpDate(row.opened_at), row.status ? `status ${row.status}` : ""].filter(Boolean).join(" - ") || "GLPI ticket";
  if (kind === "cr-helpdesk") return "CR Helpdesk No.";
  if (kind === "cr") return [row.sap_system_code, row.status_group, row.description].filter(Boolean).join(" - ");
  return [row.nickname, row.department, row.email].filter(Boolean).join(" - ");
}

function formatValueHelpDate(value: unknown) {
  if (!value) return "";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function splitTokenValues(value?: string) {
  return (value || "")
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function peopleChecksFromIssuePayload(payload: IssueSavePayload): IssuePersonCheck[] {
  const checks: IssuePersonCheck[] = [
    ...splitTokenValues(payload.requesterNames).map((name) => ({ name, mode: "full_name" as const })),
    ...splitTokenValues(payload.abaperNames).map((name) => ({ name, mode: "full_name" as const }))
  ];
  for (const group of PARTICIPANT_GROUPS) {
    for (const role of group.roles) {
      if (role === "requester" || role === "abaper") continue;
      checks.push(...splitTokenValues(payload.participants?.[role]).map((name) => ({ name, mode: "full_name" as const })));
    }
  }
  const seen = new Set<string>();
  return checks.filter((person) => {
    const key = `${person.mode}:${person.name.toUpperCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function lastToken(value: string) {
  return value.split(/[;,]/).pop()?.trim() || "";
}

function appendToken(current: string, selected: string) {
  const parts = current.split(/([;,])/);
  let lastTextIndex = parts.length - 1;
  while (lastTextIndex >= 0 && /^[;,]$/.test(parts[lastTextIndex])) lastTextIndex -= 1;
  if (lastTextIndex < 0) return selected;
  parts[lastTextIndex] = selected;
  return parts.join("").replace(/\s*$/, "");
}

function isoDate(value?: string) {
  if (!value) return "";
  return value.slice(0, 10);
}

function toDatetimeInput(value?: string) {
  if (!value) return "";
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!match) return "";
  return `${match[1]}T${match[2] || "08"}:${match[3] || "00"}`;
}

function currentDatetimeInput() {
  const date = new Date();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function readTimelineDate(value: Record<string, unknown> | null | undefined, key: string) {
  const raw = value?.[key];
  return typeof raw === "string" ? raw : undefined;
}

const PARTICIPANT_GROUPS = [
  { title: "Issue Initiation", roles: ["requester", "abaper"] },
  { title: "DEV Phase", roles: ["dev_tester", "dev_evaluator"] },
  { title: "QA Phase", roles: ["qa_transporter", "qa_tester", "qa_evaluator"] },
  { title: "PRD Phase", roles: ["prd_requester", "prd_evaluator", "approval", "executor"] }
] as const;

type IssueTimelineEvent = {
  source: string;
  label: string;
  date?: string;
  time?: string;
  order: number;
};

function formatParticipantRole(value: string) {
  const labels: Record<string, string> = {
    requester: "Requester",
    abaper: "ABAPer",
    dev_tester: "DEV Tester",
    dev_evaluator: "DEV Evaluator",
    qa_transporter: "QA Transporter",
    qa_tester: "QA Tester",
    qa_evaluator: "QA Evaluator",
    prd_requester: "PRD Requester",
    prd_evaluator: "PRD Evaluator",
    approval: "Approval",
    executor: "PRD Transporter"
  };
  return labels[value] || value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function participantGroups(participants: IssueDetail["participants"]) {
  const rank = new Map<string, number>();
  PARTICIPANT_GROUPS.forEach((group) => group.roles.forEach((role, index) => rank.set(role, index)));
  return PARTICIPANT_GROUPS.map((group) => ({
    title: group.title,
    roles: [...group.roles],
    participants: participants
      .filter((participant) => (group.roles as readonly string[]).includes(participant.role))
      .sort((left, right) => (rank.get(left.role) || 0) - (rank.get(right.role) || 0) || Number(right.is_primary) - Number(left.is_primary))
  }));
}

function missingIssueData(detail: IssueDetail) {
  const missing: string[] = [];
  const issue = detail.issue;
  if (!issue) return ["Issue header"];
  if (!issue.issue_name) missing.push("Issue name");
  if (!issue.requester_name_snapshot) missing.push("Requester");
  if (!issue.abaper_name_snapshot) missing.push("ABAPer");
  if (!issue.create_issue_date) missing.push("Created date");
  if (!detail.glpi.length) missing.push("GLPI ticket");
  if (!detail.crLinks.length) missing.push("CR link");

  for (const group of PARTICIPANT_GROUPS) {
    for (const role of group.roles) {
      if (!detail.participants.some((participant) => participant.role === role)) missing.push(`Participant: ${formatParticipantRole(role)}`);
    }
  }

  const timelineChecks: Array<[string, string | undefined]> = [
    ["Timeline: DEV Tested", readTimelineDate(detail.devTimeline, "dev_tested_date")],
    ["Timeline: DEV Evaluated", readTimelineDate(detail.devTimeline, "dev_evaluated_date")],
    ["Timeline: QA Tested", readTimelineDate(detail.qaTimeline, "qa_tested_date")],
    ["Timeline: QA Evaluated", readTimelineDate(detail.qaTimeline, "qa_evaluated_date")],
    ["Timeline: PRD Requested", readTimelineDate(detail.prdTimeline, "prd_requested_date")],
    ["Timeline: PRD Evaluated", readTimelineDate(detail.prdTimeline, "prd_evaluated_date")],
    ["Timeline: Approval", readTimelineDate(detail.prdTimeline, "approval_date")]
  ];
  for (const [label, value] of timelineChecks) {
    if (!value) missing.push(label);
  }
  return missing;
}

function issueTimelineEvents(detail: IssueDetail | null) {
  if (detail?.issue?.issue_status === "cancelled") {
    const cancelDate = detail.issue.cancelled_date || latestActivityDate(detail) || detail.issue.create_issue_date;
    const lastActivity = latestIssueActivityBefore(detail, cancelDate, ["Issue Created", "Issue Cancelled"]);
    const events: IssueTimelineEvent[] = [
      { source: "Issue", label: "Issue Created", date: detail.issue.create_issue_date, order: 2 }
    ];
    if (lastActivity?.date && lastActivity.date !== detail.issue.create_issue_date && lastActivity.date !== cancelDate) {
      events.push(lastActivity);
    }
    events.push({ source: "Issue", label: "Issue Cancelled", date: cancelDate, order: 99 });
    return events;
  }
  return [
    { source: "Issue", label: "Issue Created", date: detail?.issue?.create_issue_date, order: 2 },
    { source: "Issue", label: "DEV Tested", date: readTimelineDate(detail?.devTimeline, "dev_tested_date"), order: 3 },
    { source: "Issue", label: "DEV Evaluated", date: readTimelineDate(detail?.devTimeline, "dev_evaluated_date"), order: 4 },
    { source: "Issue", label: "QA Tested", date: readTimelineDate(detail?.qaTimeline, "qa_tested_date"), order: 7 },
    { source: "Issue", label: "QA Evaluated", date: readTimelineDate(detail?.qaTimeline, "qa_evaluated_date"), order: 8 },
    { source: "Issue", label: "PRD Requested", date: readTimelineDate(detail?.prdTimeline, "prd_requested_date"), order: 9 },
    { source: "Issue", label: "PRD Evaluated", date: readTimelineDate(detail?.prdTimeline, "prd_evaluated_date"), order: 10 },
    { source: "Issue", label: "Approval", date: readTimelineDate(detail?.prdTimeline, "approval_date"), order: 11 }
  ];
}

function issueCrLifecycleEvents(detail: IssueDetail | null) {
  const primaryCr = detail?.crLinks?.find((link) => link.is_primary) || detail?.crLinks?.[0];
  return [
    { source: "CR", label: "Created", date: timelineDate(primaryCr?.sap_created_at), time: timelineClock(primaryCr?.sap_created_at), order: 1 },
    { source: "CR", label: "Released", date: timelineDate(primaryCr?.sap_released_at), time: timelineClock(primaryCr?.sap_released_at), order: 5 },
    { source: "CR", label: "In QA", date: primaryCr?.qa_import_date, time: primaryCr?.qa_import_time, order: 6 },
    { source: "CR", label: "In PRD", date: primaryCr?.prd_import_date, time: primaryCr?.prd_import_time, order: 12 }
  ];
}

function latestActivityDate(detail: IssueDetail) {
  return latestDatedEvent(allIssueActivityEvents(detail))?.date;
}

function latestActivityBefore(detail: IssueDetail, maxDate?: string, excludeLabels: string[] = []) {
  const maxTime = maxDate ? new Date(maxDate).getTime() : Number.POSITIVE_INFINITY;
  return latestDatedEvent(allIssueActivityEvents(detail).filter((event) => {
    if (!event.date || excludeLabels.includes(event.label)) return false;
    return new Date(event.date).getTime() <= maxTime;
  }));
}

function latestIssueActivityBefore(detail: IssueDetail, maxDate?: string, excludeLabels: string[] = []) {
  const maxTime = maxDate ? new Date(maxDate).getTime() : Number.POSITIVE_INFINITY;
  return latestDatedEvent(issueOnlyActivityEvents(detail).filter((event) => {
    if (!event.date || excludeLabels.includes(event.label)) return false;
    return new Date(event.date).getTime() <= maxTime;
  }));
}

function latestDatedEvent(events: IssueTimelineEvent[]) {
  return events
    .filter((event) => event.date)
    .sort((left, right) => timelineTime(right) - timelineTime(left) || right.order - left.order)[0];
}

function allIssueActivityEvents(detail: IssueDetail) {
  const primaryCr = detail.crLinks.find((link) => link.is_primary) || detail.crLinks[0];
  return [
    { source: "CR", label: "CR Created", date: timelineDate(primaryCr?.sap_created_at), time: timelineClock(primaryCr?.sap_created_at), order: 1 },
    { source: "Issue", label: "Issue Created", date: detail.issue?.create_issue_date, order: 2 },
    { source: "Issue", label: "DEV Tested", date: readTimelineDate(detail.devTimeline, "dev_tested_date"), order: 3 },
    { source: "Issue", label: "DEV Evaluated", date: readTimelineDate(detail.devTimeline, "dev_evaluated_date"), order: 4 },
    { source: "CR", label: "CR Released", date: timelineDate(primaryCr?.sap_released_at), time: timelineClock(primaryCr?.sap_released_at), order: 5 },
    { source: "CR", label: "In QA", date: primaryCr?.qa_import_date, time: primaryCr?.qa_import_time, order: 6 },
    { source: "Issue", label: "QA Tested", date: readTimelineDate(detail.qaTimeline, "qa_tested_date"), order: 7 },
    { source: "Issue", label: "QA Evaluated", date: readTimelineDate(detail.qaTimeline, "qa_evaluated_date"), order: 8 },
    { source: "Issue", label: "PRD Requested", date: readTimelineDate(detail.prdTimeline, "prd_requested_date"), order: 9 },
    { source: "Issue", label: "PRD Evaluated", date: readTimelineDate(detail.prdTimeline, "prd_evaluated_date"), order: 10 },
    { source: "Issue", label: "Approval", date: readTimelineDate(detail.prdTimeline, "approval_date"), order: 11 },
    { source: "CR", label: "In PRD", date: primaryCr?.prd_import_date, time: primaryCr?.prd_import_time, order: 12 },
    { source: "Issue", label: "Issue Cancelled", date: detail.issue?.cancelled_date, order: 99 }
  ];
}

function issueOnlyActivityEvents(detail: IssueDetail) {
  return [
    { source: "Issue", label: "Issue Created", date: detail.issue?.create_issue_date, order: 2 },
    { source: "Issue", label: "DEV Tested", date: readTimelineDate(detail.devTimeline, "dev_tested_date"), order: 3 },
    { source: "Issue", label: "DEV Evaluated", date: readTimelineDate(detail.devTimeline, "dev_evaluated_date"), order: 4 },
    { source: "Issue", label: "QA Tested", date: readTimelineDate(detail.qaTimeline, "qa_tested_date"), order: 7 },
    { source: "Issue", label: "QA Evaluated", date: readTimelineDate(detail.qaTimeline, "qa_evaluated_date"), order: 8 },
    { source: "Issue", label: "PRD Requested", date: readTimelineDate(detail.prdTimeline, "prd_requested_date"), order: 9 },
    { source: "Issue", label: "PRD Evaluated", date: readTimelineDate(detail.prdTimeline, "prd_evaluated_date"), order: 10 },
    { source: "Issue", label: "Approval", date: readTimelineDate(detail.prdTimeline, "approval_date"), order: 11 },
    { source: "Issue", label: "Issue Cancelled", date: detail.issue?.cancelled_date, order: 99 }
  ];
}

function sortTimelineEvents(events: IssueTimelineEvent[]) {
  return [...events].sort((left, right) => {
    const leftHasDate = Boolean(left.date);
    const rightHasDate = Boolean(right.date);
    if (leftHasDate !== rightHasDate) return leftHasDate ? -1 : 1;
    return timelineTime(left) - timelineTime(right) || left.order - right.order;
  });
}

function timelineTime(event: IssueTimelineEvent) {
  if (!event.date) return Number.POSITIVE_INFINITY;
  return parseAppTimestamp(event.date, event.time)?.getTime() ?? Number.POSITIVE_INFINITY;
}

function normalizeTimelineTime(value?: string) {
  if (!value) return "00:00:00";
  const match = value.match(/^(\d{2}):?(\d{2})?:?(\d{2})?/);
  if (!match) return "00:00:00";
  return `${match[1] || "00"}:${match[2] || "00"}:${match[3] || "00"}`;
}

function timelineDate(value?: string) {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = parseAppTimestamp(value);
  if (!date) return value.slice(0, 10);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function timelineClock(value?: string) {
  if (!value || !/[T ]/.test(value)) return undefined;
  const date = parseAppTimestamp(value);
  if (!date) return undefined;
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
}

function parseAppTimestamp(value?: string, fallbackTime?: string) {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  let candidate = raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    candidate = `${raw}T${normalizeTimelineTime(fallbackTime)}`;
  } else if (/^\d{4}-\d{2}-\d{2}\s/.test(raw)) {
    candidate = raw.replace(" ", "T");
  }
  candidate = candidate.replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(candidate);
  return Number.isNaN(date.getTime()) ? null : date;
}

function todayYmd() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveMonthPeriod(fromPeriod: string, toPeriod: string) {
  return {
    fromDate: `${fromPeriod}-01`,
    toDate: endOfMonth(`${toPeriod}-01`)
  };
}

function endOfMonth(monthStart: string) {
  const { year, month } = parseMonthValue(monthStart.slice(0, 7));
  const date = new Date(year, month, 0);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function currentMonthValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function parseMonthValue(value: string) {
  const [year, month] = value.split("-").map(Number);
  return {
    year: Number.isFinite(year) ? year : new Date().getFullYear(),
    month: Number.isFinite(month) ? month : 1
  };
}

function periodRangeLabel(filters: { fromPeriod: string; toPeriod: string }) {
  return `${formatMonthValue(filters.fromPeriod)} - ${formatMonthValue(filters.toPeriod)}`;
}

function periodLabel(period?: { fromDate?: string; toDate?: string; periodType?: string }) {
  if (!period?.fromDate || !period?.toDate) return "-";
  return `${formatDate(period.fromDate)} - ${formatDate(period.toDate)}`;
}

function syncModeLabel(mode?: string, lookbackDays?: number | null) {
  if (mode === "incremental") return `Incremental${lookbackDays !== null && lookbackDays !== undefined ? `, ${lookbackDays} day lookback` : ""}`;
  if (mode === "full_period") return "Full by period";
  return mode || "Sync";
}

function formatMonthValue(value: string) {
  const { year, month } = parseMonthValue(value);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function completionWidth(value: number, total: number) {
  if (!total || value <= 0) return 0;
  return Math.max(6, Math.round((value / total) * 100));
}

function issueLifecycleLabel(value: string) {
  switch (value) {
    case "no_cr":
      return "No CR assigned";
    case "created":
      return "Created";
    case "released":
      return "Released";
    case "in_qa":
      return "In QA";
    case "in_prd":
      return "In PRD";
    case "cancelled":
      return "Cancelled";
    default:
      return "Unknown";
  }
}
