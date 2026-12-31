import { Router, type Request, type Response } from "express";
import { hasPermission } from "../../shared/permissions.js";
import { userFromId, userFromOidcSub, type AuthUser } from "../auth/authService.js";
import {
  createGatewayVerifier,
  GatewayAssertionError,
  GATEWAY_CONNECTION_NAME,
  GATEWAY_HEADER,
  GATEWAY_PROBE_SUBJECT,
  type GatewayIdentity
} from "../auth/mcpGatewayAuth.js";
import { requireAuth, requirePermission } from "../auth/middleware.js";
import { config } from "../config.js";
import { assertDatabaseConfigured } from "../db/pool.js";
import {
  deleteUserMcpToken,
  findActiveMcpTokenByRaw,
  listMcpAuditLogs,
  listUserMcpTokens,
  recordMcpAuditLog,
  touchMcpTokenUsage,
  updateUserMcpToken,
  upsertUserMcpToken,
  type McpPermissionMode,
  type McpTokenRecord
} from "../db/mcpRepository.js";
import {
  canUserWriteMcp,
  executeMcpTool,
  getAvailableMcpTools,
  McpPermissionError
} from "../services/mcpService.js";

export const mcpRoutes = Router();
let verifyGatewayAssertion: ReturnType<typeof createGatewayVerifier> | undefined;

function jsonRpcOk(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function jsonRpcErr(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function extractClientApp(req: Request): string {
  return String(req.get("X-Client-App") || req.get("User-Agent") || "External MCP Client").slice(0, 100);
}

function extractClientIp(req: Request): string {
  const xff = String(req.get("X-Forwarded-For") || "");
  const first = xff ? xff.split(",")[0].trim() : "";
  return (first || req.ip || "").slice(0, 64);
}

async function authenticateMcpBearer(req: Request): Promise<{ token: McpTokenRecord; user: AuthUser }> {
  const auth = req.get("Authorization") || "";
  if (!auth.toLowerCase().startsWith("bearer ")) {
    throw Object.assign(new Error("Missing Bearer MCP token."), { status: 401 });
  }
  const raw = auth.slice(7).trim();
  if (!raw) {
    throw Object.assign(new Error("Empty Bearer MCP token."), { status: 401 });
  }
  const token = await findActiveMcpTokenByRaw(raw);
  if (!token) {
    throw Object.assign(new Error("Invalid or revoked MCP token."), { status: 401 });
  }
  const user = await userFromId(token.userId);
  if (!user) {
    throw Object.assign(new Error("MCP token owner no longer exists or is inactive."), { status: 401 });
  }
  if (!hasPermission(user.permissions, "mcp.access")) {
    throw Object.assign(new Error("User does not have MCP Access permission."), { status: 403 });
  }
  return { token, user };
}

/** Streamable HTTP MCP endpoint for Gateway assertions and per-user Bearer tokens. */
mcpRoutes.post("/", async (req: Request, res: Response) => {
  try {
    await assertDatabaseConfigured();
    const assertion = req.get(GATEWAY_HEADER);
    let gateway: GatewayIdentity | undefined;
    let token: McpTokenRecord | undefined;
    let user: AuthUser | undefined;
    if (assertion !== undefined) {
      if (!config.oidc.enabled || !config.oidc.issuer) throw new GatewayAssertionError();
      verifyGatewayAssertion ??= createGatewayVerifier({
        issuerUrl: config.oidc.issuer,
        serverName: config.oidc.gatewayServerName
      });
      gateway = await verifyGatewayAssertion(assertion);
    } else {
      ({ token, user } = await authenticateMcpBearer(req));
    }

    const body = req.body;
    if (!body || typeof body !== "object") {
      res.status(400).json(jsonRpcErr(null, -32700, "Parse error"));
      return;
    }

    const method = typeof body.method === "string" ? body.method : "";
    const reqId = body.id;
    const params = (body.params && typeof body.params === "object" ? body.params : {}) as Record<string, any>;
    if (gateway && method === "tools/call" && (
      typeof params.name !== "string" || !params.name || gateway.tool !== params.name
    )) {
      throw new GatewayAssertionError("MCP Gateway assertion does not authorize this tool.");
    }
    if (gateway && gateway.subject !== GATEWAY_PROBE_SUBJECT &&
      (method === "initialize" || method === "tools/list" || method === "tools/call")) {
      user = await userFromOidcSub(gateway.subject);
    }
    const mode: McpPermissionMode = gateway?.mode ?? token?.permissionMode ?? "read";

    if (method === "initialize") {
      const modulesText = user?.oidcModules?.length ? user.oidcModules.join(",") : "ALL";
      const effectiveMode = mode === "write" && user && canUserWriteMcp(user) ? "write" : "read";
      res.json(
        jsonRpcOk(reqId, {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "cr-management-mcp", version: "1.0.0" },
          instructions: user ? `Connected as ${user.username} (role=${user.role}, modules=${modulesText}, effective_mode=${effectiveMode}). Before creating, updating, or filling any Issue fields (issueName, problemAnalysis, impactAnalysis, DEV/QA/PRD participants like dev_tester/qa_tester/evaluators/approver, or timeline dates), ALWAYS call ai_get_instructions first to read the organization's extraction rules from Settings, and inspect GLPI (glpi_get_ticket) and emails (email_search) before asking the user for missing fields.` : undefined
        })
      );
      return;
    }

    if (method.startsWith("notifications/")) {
      res.status(202).end();
      return;
    }

    if (method === "ping") {
      res.json(jsonRpcOk(reqId, {}));
      return;
    }

    if (method === "tools/list") {
      const tools = (user ? getAvailableMcpTools(user, mode) : []).map(({ name, description, inputSchema }) => ({
        name,
        description,
        inputSchema
      }));
      res.json(jsonRpcOk(reqId, { tools }));
      return;
    }

    if (method === "tools/call") {
      if (!user) {
        res.json(jsonRpcOk(reqId, {
          content: [{
            type: "text",
            text: "Akun Anda belum dikenal di CR Management. Masuk ke CR Management satu kali, lalu coba lagi."
          }],
          isError: true
        }));
        return;
      }
      const toolName = String(params.name || "");
      const argumentsObj = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, any>;
      const clientApp = extractClientApp(req);
      const clientIp = extractClientIp(req);
      let argsSummary = "{}";
      try {
        argsSummary = JSON.stringify(argumentsObj).slice(0, 500);
      } catch {
        argsSummary = "{}";
      }

      const audit = {
        userId: user.id,
        username: user.username,
        tokenId: token?.id ?? null,
        tokenName: token?.name ?? GATEWAY_CONNECTION_NAME,
        clientApp,
        clientIp,
        toolName,
        permissionMode: mode,
        argumentsSummary: argsSummary
      };
      const started = Date.now();
      try {
        const result = await executeMcpTool(
          { user, tokenMode: mode, clientIp },
          toolName,
          argumentsObj
        );
        const durationMs = Date.now() - started;
        await Promise.all([
          token && touchMcpTokenUsage(token.id, toolName),
          recordMcpAuditLog({
            ...audit,
            status: "SUCCESS",
            resultSummary: "OK",
            durationMs
          })
        ]);
        res.json(
          jsonRpcOk(reqId, {
            content: [{ type: "text", text: JSON.stringify(result) }],
            isError: false
          })
        );
        return;
      } catch (err) {
        const durationMs = Date.now() - started;
        const message = err instanceof Error ? err.message : String(err);
        const isDenied = err instanceof McpPermissionError;
        await recordMcpAuditLog({
          ...audit,
          status: isDenied ? "DENIED" : "ERROR",
          resultSummary: message.slice(0, 500),
          durationMs
        }).catch(() => {});
        res.json(
          jsonRpcOk(reqId, {
            content: [{ type: "text", text: `${isDenied ? "Permission denied" : "Error"}: ${message}` }],
            isError: true
          })
        );
        return;
      }
    }

    res.json(jsonRpcErr(reqId, -32601, `Method not found: ${method}`));
  } catch (err: any) {
    const status = Number(err?.status) || 500;
    res.status(status).json({ ok: false, message: err?.message || "MCP authentication failed." });
  }
});

mcpRoutes.delete("/", (_req, res) => {
  res.json({ status: "closed" });
});

// --- Management endpoints (browser session auth + mcp.access) ---
mcpRoutes.get("/tokens", requireAuth, requirePermission("mcp.access"), async (req, res, next) => {
  try {
    await assertDatabaseConfigured();
    const user = req.authUser!;
    const tokens = await listUserMcpTokens(user.id);
    const activeMode: McpPermissionMode = tokens[0]?.permission_mode || "read";
    res.json({
      username: user.username,
      role: user.role,
      oidcModules: user.oidcModules || [],
      can_write_mode: canUserWriteMcp(user),
      tokens,
      availableToolCount: getAvailableMcpTools(user, activeMode).length
    });
  } catch (err) {
    next(err);
  }
});

mcpRoutes.post("/tokens", requireAuth, requirePermission("mcp.access"), async (req, res, next) => {
  try {
    await assertDatabaseConfigured();
    const user = req.authUser!;
    const mode = String(req.body?.permission_mode || "read").trim().toLowerCase();
    if (mode !== "read" && mode !== "write") {
      res.status(400).json({ ok: false, message: "permission_mode must be 'read' or 'write'." });
      return;
    }
    if (mode === "write" && !canUserWriteMcp(user)) {
      res.status(403).json({ ok: false, message: "Your account has no write permissions to enable Write mode." });
      return;
    }
    const created = await upsertUserMcpToken({
      userId: user.id,
      username: user.username,
      name: String(req.body?.name || "External AI Client"),
      permissionMode: mode
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

mcpRoutes.patch("/tokens/:id", requireAuth, requirePermission("mcp.access"), async (req, res, next) => {
  try {
    await assertDatabaseConfigured();
    const user = req.authUser!;
    const tokenId = Number(req.params.id);
    if (!Number.isInteger(tokenId) || tokenId <= 0) {
      res.status(400).json({ ok: false, message: "Invalid token ID." });
      return;
    }
    let permissionMode: McpPermissionMode | undefined;
    if (req.body?.permission_mode !== undefined) {
      const mode = String(req.body.permission_mode).trim().toLowerCase();
      if (mode !== "read" && mode !== "write") {
        res.status(400).json({ ok: false, message: "permission_mode must be 'read' or 'write'." });
        return;
      }
      if (mode === "write" && !canUserWriteMcp(user)) {
        res.status(403).json({ ok: false, message: "Your account has no write permissions to enable Write mode." });
        return;
      }
      permissionMode = mode;
    }
    const updated = await updateUserMcpToken(tokenId, user.id, {
      name: typeof req.body?.name === "string" ? req.body.name : undefined,
      permissionMode,
      isActive: req.body?.is_active !== undefined ? Boolean(req.body.is_active) : undefined
    });
    if (!updated) {
      res.status(404).json({ ok: false, message: "MCP token not found." });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

mcpRoutes.delete("/tokens/:id", requireAuth, requirePermission("mcp.access"), async (req, res, next) => {
  try {
    await assertDatabaseConfigured();
    const tokenId = Number(req.params.id);
    const deleted = await deleteUserMcpToken(tokenId, req.authUser!.id);
    if (!deleted) {
      res.status(404).json({ ok: false, message: "MCP token not found." });
      return;
    }
    res.json({ status: "deleted", id: tokenId });
  } catch (err) {
    next(err);
  }
});

mcpRoutes.get("/tools", requireAuth, requirePermission("mcp.access"), async (req, res, next) => {
  try {
    await assertDatabaseConfigured();
    const user = req.authUser!;
    const tokens = await listUserMcpTokens(user.id);
    const mode: McpPermissionMode = tokens[0]?.permission_mode || "read";
    res.json({
      mode,
      tools: getAvailableMcpTools(user, mode).map(({ name, description, mode: toolMode }) => ({
        name,
        description,
        mode: toolMode
      }))
    });
  } catch (err) {
    next(err);
  }
});

mcpRoutes.get("/logs", requireAuth, requirePermission("mcp.access"), async (req, res, next) => {
  try {
    await assertDatabaseConfigured();
    const user = req.authUser!;
    const isAdmin = user.role === "ADMIN";
    const scope = isAdmin && req.query.scope === "all" ? "all" : "mine";
    const filterUser = typeof req.query.filter_user === "string" ? req.query.filter_user : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    res.json(
      await listMcpAuditLogs({
        username: user.username,
        isAdmin,
        scope,
        filterUser,
        limit
      })
    );
  } catch (err) {
    next(err);
  }
});
