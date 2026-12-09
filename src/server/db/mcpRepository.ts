import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { pool } from "./pool.js";
import { config } from "../config.js";

export type McpPermissionMode = "read" | "write";
export type McpAuditStatus = "SUCCESS" | "DENIED" | "ERROR";

export type McpTokenRecord = {
  id: number;
  userId: number;
  username: string;
  name: string;
  tokenPrefix: string;
  tokenHash: string;
  tokenEncrypted: string | null;
  permissionMode: McpPermissionMode;
  isActive: boolean;
  lastUsedAt: string | null;
  lastTool: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SerializedMcpToken = {
  id: number;
  username: string;
  name: string;
  token_prefix: string;
  raw_token: string | null;
  permission_mode: McpPermissionMode;
  is_active: boolean;
  last_used_at: string | null;
  last_tool: string | null;
  created_at: string;
  updated_at: string;
};

export type McpAuditLogInput = {
  userId: number | null;
  username: string;
  tokenId: number | null;
  tokenName: string | null;
  clientApp: string | null;
  clientIp: string | null;
  toolName: string;
  permissionMode: McpPermissionMode;
  argumentsSummary: string;
  status: McpAuditStatus;
  resultSummary: string;
  durationMs: number;
};

export type SerializedMcpAuditLog = {
  id: number;
  username: string;
  token_name: string | null;
  client_app: string | null;
  client_ip: string | null;
  tool_name: string;
  permission_mode: string;
  arguments_summary: string | null;
  status: McpAuditStatus;
  result_summary: string | null;
  duration_ms: number | null;
  created_at: string;
};

function getMcpEncryptionKey(): Buffer {
  const secret =
    process.env.DASHBOARD_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    config.auth.cookieName ||
    "cr-management-mcp";
  return createHash("sha256").update(secret).digest();
}

/** Generate a new per-user MCP token with crm_mcp_ prefix. */
export function generateRawMcpToken(): string {
  return `crm_mcp_${randomBytes(32).toString("base64url")}`;
}

/** Build a masked display prefix for a raw MCP token. */
export function buildMcpTokenPrefix(rawToken: string): string {
  return `${rawToken.slice(0, 16)}...${rawToken.slice(-4)}`;
}

/** Compute SHA-256 hex digest of a raw MCP token. */
export function hashMcpToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/** Encrypt a raw MCP token using AES-256-GCM for one-click copy in the UI. */
export function encryptMcpToken(rawToken: string): string {
  const key = getMcpEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(rawToken, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/** Decrypt a stored AES-256-GCM MCP token; returns null on invalid or legacy values. */
export function decryptMcpToken(payload: string | null | undefined): string | null {
  if (!payload || !payload.startsWith("v1:")) return null;
  try {
    const parts = payload.split(":");
    if (parts.length !== 4) return null;
    const [, ivB64, tagB64, cipherB64] = parts;
    const iv = Buffer.from(ivB64, "base64");
    const tag = Buffer.from(tagB64, "base64");
    const encrypted = Buffer.from(cipherB64, "base64");
    const decipher = createDecipheriv("aes-256-gcm", getMcpEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

function mapTokenRow(row: any): McpTokenRecord {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    username: String(row.username),
    name: String(row.name),
    tokenPrefix: String(row.token_prefix),
    tokenHash: String(row.token_hash),
    tokenEncrypted: row.token_encrypted ?? null,
    permissionMode: row.permission_mode === "write" ? "write" : "read",
    isActive: Boolean(row.is_active),
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    lastTool: row.last_tool ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString()
  };
}

/** Serialize an MCP token record for API responses (including decrypted raw_token). */
export function serializeMcpToken(rec: McpTokenRecord, rawOverride?: string): SerializedMcpToken {
  return {
    id: rec.id,
    username: rec.username,
    name: rec.name,
    token_prefix: rec.tokenPrefix,
    raw_token: rawOverride ?? decryptMcpToken(rec.tokenEncrypted),
    permission_mode: rec.permissionMode,
    is_active: rec.isActive,
    last_used_at: rec.lastUsedAt,
    last_tool: rec.lastTool,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt
  };
}

/** List personal MCP tokens belonging to a user. */
export async function listUserMcpTokens(userId: number): Promise<SerializedMcpToken[]> {
  const { rows } = await pool.query(
    `SELECT * FROM mcp_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId]
  );
  return rows.map((row) => serializeMcpToken(mapTokenRow(row)));
}

/** Create or rotate (1-per-user) personal MCP token. */
export async function upsertUserMcpToken(params: {
  userId: number;
  username: string;
  name: string;
  permissionMode: McpPermissionMode;
}): Promise<SerializedMcpToken> {
  const rawToken = generateRawMcpToken();
  const prefix = buildMcpTokenPrefix(rawToken);
  const hash = hashMcpToken(rawToken);
  const encrypted = encryptMcpToken(rawToken);
  const cleanName = params.name.trim().slice(0, 100) || "External AI Client";

  const { rows } = await pool.query(
    `INSERT INTO mcp_tokens (user_id, username, name, token_prefix, token_hash, token_encrypted, permission_mode, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, true, now(), now())
     ON CONFLICT (user_id) DO UPDATE SET
       username = EXCLUDED.username,
       name = EXCLUDED.name,
       token_prefix = EXCLUDED.token_prefix,
       token_hash = EXCLUDED.token_hash,
       token_encrypted = EXCLUDED.token_encrypted,
       permission_mode = EXCLUDED.permission_mode,
       is_active = true,
       last_used_at = NULL,
       last_tool = NULL,
       created_at = now(),
       updated_at = now()
     RETURNING *`,
    [params.userId, params.username, cleanName, prefix, hash, encrypted, params.permissionMode]
  );
  return serializeMcpToken(mapTokenRow(rows[0]), rawToken);
}

/** Update name, permission_mode, or is_active for a user's MCP token. */
export async function updateUserMcpToken(
  tokenId: number,
  userId: number,
  patch: { name?: string; permissionMode?: McpPermissionMode; isActive?: boolean }
): Promise<SerializedMcpToken | null> {
  const sets: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (patch.name !== undefined && patch.name.trim()) {
    sets.push(`name = $${idx++}`);
    params.push(patch.name.trim().slice(0, 100));
  }
  if (patch.permissionMode !== undefined) {
    sets.push(`permission_mode = $${idx++}`);
    params.push(patch.permissionMode);
  }
  if (patch.isActive !== undefined) {
    sets.push(`is_active = $${idx++}`);
    params.push(Boolean(patch.isActive));
  }
  if (sets.length === 0) {
    const existing = await pool.query(`SELECT * FROM mcp_tokens WHERE id = $1 AND user_id = $2`, [tokenId, userId]);
    return existing.rows[0] ? serializeMcpToken(mapTokenRow(existing.rows[0])) : null;
  }

  sets.push("updated_at = now()");
  params.push(tokenId, userId);

  const { rows } = await pool.query(
    `UPDATE mcp_tokens SET ${sets.join(", ")} WHERE id = $${idx++} AND user_id = $${idx} RETURNING *`,
    params
  );
  return rows[0] ? serializeMcpToken(mapTokenRow(rows[0])) : null;
}

/** Revoke (delete) a user's MCP token. */
export async function deleteUserMcpToken(tokenId: number, userId: number): Promise<boolean> {
  const result = await pool.query(`DELETE FROM mcp_tokens WHERE id = $1 AND user_id = $2`, [tokenId, userId]);
  return (result.rowCount ?? 0) > 0;
}

/** Look up an active MCP token by its raw Bearer value. */
export async function findActiveMcpTokenByRaw(rawToken: string): Promise<McpTokenRecord | null> {
  const hash = hashMcpToken(rawToken);
  const { rows } = await pool.query(
    `SELECT * FROM mcp_tokens WHERE token_hash = $1 AND is_active = true LIMIT 1`,
    [hash]
  );
  return rows[0] ? mapTokenRow(rows[0]) : null;
}

/** Update last_used_at and last_tool on an MCP token. */
export async function touchMcpTokenUsage(tokenId: number, toolName: string): Promise<void> {
  await pool.query(
    `UPDATE mcp_tokens SET last_used_at = now(), last_tool = $2, updated_at = now() WHERE id = $1`,
    [tokenId, toolName.slice(0, 100)]
  );
}

/** Record an MCP tool call into mcp_audit_logs. */
export async function recordMcpAuditLog(entry: McpAuditLogInput): Promise<void> {
  await pool.query(
    `INSERT INTO mcp_audit_logs
       (user_id, username, token_id, token_name, client_app, client_ip, tool_name, permission_mode, arguments_summary, status, result_summary, duration_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      entry.userId,
      entry.username,
      entry.tokenId,
      entry.tokenName,
      entry.clientApp ? entry.clientApp.slice(0, 100) : null,
      entry.clientIp ? entry.clientIp.slice(0, 64) : null,
      entry.toolName.slice(0, 100),
      entry.permissionMode,
      entry.argumentsSummary.slice(0, 500),
      entry.status,
      entry.resultSummary.slice(0, 500),
      entry.durationMs
    ]
  );
}

/** List MCP audit logs scoped strictly to the caller unless ADMIN requests scope='all'. */
export async function listMcpAuditLogs(params: {
  username: string;
  isAdmin: boolean;
  scope?: string;
  filterUser?: string;
  limit?: number;
}): Promise<{ is_admin: boolean; available_users: string[]; logs: SerializedMcpAuditLog[] }> {
  const limit = Math.min(Math.max(Number(params.limit) || 50, 1), 200);
  const useAll = params.isAdmin && params.scope === "all";
  const whereClauses: string[] = [];
  const queryParams: unknown[] = [];

  if (useAll) {
    if (params.filterUser && params.filterUser.trim()) {
      queryParams.push(params.filterUser.trim());
      whereClauses.push(`username = $${queryParams.length}`);
    }
  } else {
    queryParams.push(params.username);
    whereClauses.push(`username = $${queryParams.length}`);
  }

  queryParams.push(limit);
  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";
  const { rows } = await pool.query(
    `SELECT id, username, token_name, client_app, client_ip, tool_name, permission_mode,
            arguments_summary, status, result_summary, duration_ms, created_at
     FROM mcp_audit_logs
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${queryParams.length}`,
    queryParams
  );

  let availableUsers: string[] = [];
  if (params.isAdmin) {
    const usersRes = await pool.query<{ username: string }>(
      `SELECT DISTINCT username FROM mcp_audit_logs WHERE username IS NOT NULL ORDER BY username ASC`
    );
    availableUsers = usersRes.rows.map((r) => r.username);
  }

  return {
    is_admin: params.isAdmin,
    available_users: availableUsers,
    logs: rows.map((r) => ({
      id: Number(r.id),
      username: String(r.username),
      token_name: r.token_name ?? null,
      client_app: r.client_app ?? null,
      client_ip: r.client_ip ?? null,
      tool_name: String(r.tool_name),
      permission_mode: String(r.permission_mode),
      arguments_summary: r.arguments_summary ?? null,
      status: r.status as McpAuditStatus,
      result_summary: r.result_summary ?? null,
      duration_ms: r.duration_ms !== null && r.duration_ms !== undefined ? Number(r.duration_ms) : null,
      created_at: new Date(r.created_at).toISOString()
    }))
  };
}
