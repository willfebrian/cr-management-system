import { createDecipheriv, createHash } from "node:crypto";
import { Pool as PgPool, type Pool, type PoolClient } from "pg";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { listUserPermissions, replaceUserPermissions } from "./permissionRepository.js";
import {
  ADMIN_PRESET,
  normalizePermissions,
  PERMISSION_CATALOG,
  REGULAR_USER_PRESET,
  SPV_ABAP_PERMISSIONS,
  USER_ROLE_LOCKED_PERMISSIONS,
  type PermissionKey
} from "../../shared/permissions.js";

const USER_DISALLOWED_PERMISSIONS = [
  ...new Set([
    ...USER_ROLE_LOCKED_PERMISSIONS,
    ...PERMISSION_CATALOG.filter((d) => "adminOnly" in d && d.adminOnly).map((d) => d.key),
    "master_data.view",
    "settings.general",
    "settings.ai"
  ])
];

export type OidcTokenProvider = {
  getAccessToken: (forceRefresh?: boolean) => Promise<string | null>;
};

export type OidcPosition = {
  name: string;
  code?: string;
};

export type OidcPrincipal = {
  sub: string;
  username: string;
  displayName: string;
  email: string;
  department: string;
  departments: string[];
  positions: OidcPosition[];
  roles: string[];
  oidcPosition: string;
  moduleClues?: string[];
  accessToken: string;
  refreshToken: string;
  expiresAt: Date | null;
  mustChangePassword: boolean;
};

export class OidcUnavailableError extends Error {
  constructor(message = "Central OIDC service is unavailable") {
    super(message);
    this.name = "OidcUnavailableError";
  }
}

export class OidcPasswordChangeError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "OidcPasswordChangeError";
    this.status = status;
  }
}

type FetchLike = typeof fetch;

type OidcRuntimeDeps = {
  fetchFn?: FetchLike;
  issuer?: string;
  clientId?: string;
  query?: (sql: string, params: unknown[]) => Promise<{ rows: any[] }>;
  pool?: Pick<Pool, "connect" | "query">;
};

const EXPIRY_SKEW_MS = 60_000;
const DEFAULT_TTL_MS = 15 * 60_000;
const USER_MCP_TOKEN_TTL_MS = 5 * 60_000;
const refreshLocks = new Map<string, Promise<string | null>>();
const userMcpTokenCache = new Map<string, { token: string; expiresAt: number }>();
let dashboardDbPool: PgPool | null = null;
let dashboardDbPoolUrl = "";

function getDashboardDbPool(dbUrl: string): PgPool {
  if (!dashboardDbPool || dashboardDbPoolUrl !== dbUrl) {
    dashboardDbPool = new PgPool({ connectionString: dbUrl, connectionTimeoutMillis: 5000 });
    dashboardDbPoolUrl = dbUrl;
  }
  return dashboardDbPool;
}

export async function resolveUserMcpToken(
  oidcSub: string | undefined | null,
  serviceName = "email",
  options: { forceRefresh?: boolean; dashboardDbUrl?: string; dashboardEncryptionKey?: string } = {}
): Promise<string | null> {
  const sub = String(oidcSub || "").trim();
  const cleanService = serviceName.trim().toLowerCase().replace(/^mcp[-_]/, "");
  if (!sub || !cleanService) return null;

  const cacheKey = `${sub}:${cleanService}`;
  if (!options.forceRefresh) {
    const cached = userMcpTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.token;
    }
  } else {
    userMcpTokenCache.delete(cacheKey);
  }

  const dbUrl = (options.dashboardDbUrl ?? config.oidc.dashboardDbUrl ?? "").trim();
  const encKeyHex = (options.dashboardEncryptionKey ?? config.oidc.dashboardEncryptionKey ?? "").trim();
  if (!dbUrl || !encKeyHex) return null;

  try {
    const db = getDashboardDbPool(dbUrl);
    const { rows } = await db.query<{
      token_ciphertext: Buffer | string;
      token_iv: Buffer | string;
      token_auth_tag: Buffer | string;
    }>(
      `SELECT token_ciphertext, token_iv, token_auth_tag
         FROM api_clients
        WHERE owner_user_id = $1
          AND (LOWER(name) LIKE $2 OR LOWER(name) LIKE $3)
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > (now() AT TIME ZONE 'utc'))
        ORDER BY created_at DESC
        LIMIT 1`,
      [sub, `mcp-${cleanService}%`, `${cleanService}%`]
    );
    const row = rows[0];
    if (!row?.token_ciphertext || !row?.token_iv || !row?.token_auth_tag) return null;

    const toBuf = (val: Buffer | string) => (Buffer.isBuffer(val) ? val : Buffer.from(val, "hex"));
    const decipher = createDecipheriv("aes-256-gcm", Buffer.from(encKeyHex, "hex"), toBuf(row.token_iv));
    decipher.setAuthTag(toBuf(row.token_auth_tag));
    const token = Buffer.concat([decipher.update(toBuf(row.token_ciphertext)), decipher.final()]).toString("utf8").trim();
    if (!token) return null;

    userMcpTokenCache.set(cacheKey, { token, expiresAt: Date.now() + USER_MCP_TOKEN_TTL_MS });
    return token;
  } catch (error) {
    console.warn(`[OIDC] Failed to resolve personal MCP token for ${sub}/${cleanService}:`, error instanceof Error ? error.message : String(error));
    return null;
  }
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function resolveIssuer(override?: string): string {
  return (override ?? config.oidc.issuer ?? "").trim().replace(/\/+$/, "");
}

function resolveClientId(override?: string): string {
  return (override ?? config.oidc.clientId ?? "").trim();
}

function extractAllPositions(userInfo: Record<string, any>): OidcPosition[] {
  let raw = userInfo?.positions ?? userInfo?.position ?? [];
  if (!Array.isArray(raw)) {
    raw = raw && typeof raw === "object" ? [raw] : typeof raw === "string" ? [raw] : [];
  }
  const results: OidcPosition[] = [];
  for (const pos of raw) {
    if (pos && typeof pos === "object") {
      const name = String(pos.name || pos.title || pos.positionName || "").trim();
      const code = String(pos.code || pos.positionCode || "").trim();
      if (name || code) {
        results.push({ name, ...(code ? { code } : {}) });
      }
    } else if (typeof pos === "string" && pos.trim()) {
      results.push({ name: pos.trim() });
    }
  }
  return results;
}

function extractRoles(userInfo: Record<string, any>): string[] {
  let raw = userInfo?.roles ?? userInfo?.rawRole ?? userInfo?.role ?? [];
  if (!Array.isArray(raw)) {
    raw = raw ? [raw] : [];
  }
  const results: string[] = [];
  for (const r of raw) {
    if (r && typeof r === "object") {
      const code = String(r.code || r.name || r.key || "").trim().toLowerCase();
      if (code) results.push(code);
    } else if (typeof r === "string" && r.trim()) {
      results.push(r.trim().toLowerCase());
    }
  }
  return results;
}

function extractDepartments(userInfo: Record<string, any>): string[] {
  const raw = userInfo?.department ?? userInfo?.departments;
  const results: string[] = [];
  const pushVal = (val: unknown) => {
    if (typeof val === "string" && val.trim()) results.push(val.trim());
  };
  if (Array.isArray(raw)) {
    for (const d of raw) {
      if (d && typeof d === "object") pushVal(d.name || d.deptName);
      else pushVal(d);
    }
  } else if (raw && typeof raw === "object") {
    pushVal(raw.name || raw.deptName);
  } else {
    pushVal(raw);
  }
  return results;
}

function extractRefreshTokenFromResponse(resp: Response, body: Record<string, any>): string {
  const headersAny = resp.headers as unknown as {
    getSetCookie?: () => string[];
    get: (name: string) => string | null;
  };
  const setCookies: string[] =
    typeof headersAny.getSetCookie === "function"
      ? headersAny.getSetCookie()
      : headersAny.get("set-cookie")
        ? [headersAny.get("set-cookie") as string]
        : [];

  for (const cookieStr of setCookies) {
    const firstPart = cookieStr.split(";")[0]?.trim() || "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if ((name === "refresh_token" || name === "refreshToken") && val) {
        return val;
      }
    }
  }

  return String(body?.refreshToken || body?.refresh_token || "").trim();
}

export function computeOidcExpiresAt(accessToken: string, expiresIn?: number | string | null): Date {
  try {
    const parts = accessToken.split(".");
    if (parts.length === 3 && parts[1]) {
      const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
      const payload = JSON.parse(payloadJson) as { exp?: number };
      if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
        return new Date(payload.exp * 1000);
      }
    }
  } catch {
    // Fallback to expiresIn or default TTL
  }
  const numericExpiresIn = Number(expiresIn);
  if (Number.isFinite(numericExpiresIn) && numericExpiresIn > 0) {
    return new Date(Date.now() + numericExpiresIn * 1000);
  }
  return new Date(Date.now() + DEFAULT_TTL_MS);
}

async function postOidcLogin(
  fetchFn: FetchLike,
  issuer: string,
  clientId: string,
  username: string,
  password: string
): Promise<Response> {
  const payload: Record<string, string> = { username, password };
  if (clientId) {
    payload.clientCode = clientId;
  }

  let resp: Response;
  try {
    resp = await fetchFn(`${issuer}/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000)
    });
  } catch (error) {
    throw new OidcUnavailableError(
      `Central OIDC server unreachable: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  if ((resp.status === 400 || resp.status === 401) && payload.clientCode) {
    try {
      const retryResp = await fetchFn(`${issuer}/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(10_000)
      });
      if (retryResp.ok) {
        return retryResp;
      }
      return retryResp;
    } catch (error) {
      throw new OidcUnavailableError(
        `Central OIDC server unreachable: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  return resp;
}

function extractJwtOrgUnitClues(accessToken: string): string[] {
  try {
    const parts = accessToken.split(".");
    if (parts.length !== 3 || !parts[1]) return [];
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, any>;
    const orgUnits = Array.isArray(payload?.org_units) ? payload.org_units : [];
    const clues: string[] = [];
    for (const unit of orgUnits) {
      if (!unit || typeof unit !== "object") continue;
      for (const field of [unit.division, unit.position, unit.department]) {
        if (typeof field === "string" && field.trim()) clues.push(field.trim());
      }
    }
    return clues;
  } catch {
    return [];
  }
}

export function extractUserModuleCodes(clues: string[], knownModuleCodes: string[]): string[] {
  const normalizedKnown = knownModuleCodes
    .map((code) => String(code || "").trim().toUpperCase())
    .filter(Boolean);
  if (!clues.length || !normalizedKnown.length) return [];

  const matched = new Set<string>();
  for (const rawClue of clues) {
    const upperClue = String(rawClue || "").trim().toUpperCase();
    if (!upperClue) continue;
    for (const code of normalizedKnown) {
      const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`);
      if (pattern.test(upperClue)) {
        matched.add(code);
      }
    }
  }
  return [...matched];
}

export async function authenticateOidc(
  username: string,
  password: string,
  deps: OidcRuntimeDeps = {}
): Promise<OidcPrincipal | null> {
  const issuer = resolveIssuer(deps.issuer);
  if (!issuer) {
    throw new OidcUnavailableError("Central OIDC issuer is not configured.");
  }
  const clientId = resolveClientId(deps.clientId);
  const fetchFn = deps.fetchFn ?? fetch;

  const resp = await postOidcLogin(fetchFn, issuer, clientId, username, password);

  if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
    return null;
  }
  if (!resp.ok) {
    throw new OidcUnavailableError(`Central OIDC returned HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as Record<string, any>;
  const accessToken = String(data?.accessToken || "").trim();
  if (!accessToken) {
    throw new OidcUnavailableError("Central OIDC response did not include an accessToken.");
  }

  const refreshToken = extractRefreshTokenFromResponse(resp, data);
  const userInfo = (data?.user && typeof data.user === "object" ? data.user : {}) as Record<string, any>;
  const positions = extractAllPositions(userInfo);
  const roles = extractRoles(userInfo);
  const departments = extractDepartments(userInfo);
  const moduleClues = [
    ...positions.map((p) => p.name),
    ...extractJwtOrgUnitClues(accessToken)
  ];
  const displayName = String(
    userInfo.displayName || userInfo.display_name || userInfo.fullName || userInfo.name || username
  ).trim();
  const resolvedUsername = String(userInfo.username || username).trim();

  return {
    sub: String(userInfo.id || userInfo.sub || resolvedUsername),
    username: resolvedUsername,
    displayName,
    email: String(userInfo.email || "").trim(),
    department: departments[0] || "",
    departments,
    positions,
    roles,
    oidcPosition: positions[0]?.name || "",
    moduleClues,
    accessToken,
    refreshToken,
    expiresAt: computeOidcExpiresAt(accessToken, data?.expiresIn),
    mustChangePassword: Boolean(userInfo.mustChangePassword ?? userInfo.must_change_password ?? false)
  };
}

export function findSpvSapAbapPosition(
  principal: Pick<OidcPrincipal, "positions" | "oidcPosition">
): string {
  const positions = principal.positions?.length
    ? principal.positions
    : principal.oidcPosition
      ? [{ name: principal.oidcPosition }]
      : [];
  const match = positions.find((p) => p.name.toUpperCase().includes("SPV SAP ABAP"));
  return match?.name || "";
}

export function isSpvSapAbapPrincipal(
  principal: Pick<OidcPrincipal, "positions" | "oidcPosition">
): boolean {
  return Boolean(findSpvSapAbapPosition(principal));
}

export function isAuthorizedAbapUser(
  principal: Pick<OidcPrincipal, "username" | "positions" | "roles" | "oidcPosition">
): { allowed: boolean; role: "ADMIN" | "USER"; position: string } {
  const usernameUpper = String(principal.username || "").trim().toUpperCase();
  const positions = principal.positions?.length
    ? principal.positions
    : principal.oidcPosition
      ? [{ name: principal.oidcPosition }]
      : [];
  const rolesLower = (principal.roles || []).map((r) => String(r).toLowerCase());
  const primaryPosition = positions[0]?.name || principal.oidcPosition || "";

  if (usernameUpper === "TRSTDEV" || usernameUpper === "SUPERADMIN") {
    return {
      allowed: true,
      role: "ADMIN",
      position: primaryPosition || "SAP ABAP SUPER ADMIN"
    };
  }

  const isNonSap = (name: string) => {
    const upper = name.toUpperCase();
    return upper.includes("NON SAP") || upper.includes("NON-SAP");
  };

  for (const pos of positions) {
    const upper = pos.name.toUpperCase();
    if (upper.includes("SUPER ADMIN") && !isNonSap(pos.name)) {
      return { allowed: true, role: "ADMIN", position: pos.name };
    }
  }

  const hasNonSapPos = positions.some((p) => isNonSap(p.name));
  if (!hasNonSapPos && rolesLower.some((r) => r === "superadmin" || r === "super_admin")) {
    return {
      allowed: true,
      role: "ADMIN",
      position: primaryPosition || "SAP ABAP SUPER ADMIN"
    };
  }

  const spvAbapPosition = findSpvSapAbapPosition(principal);
  if (spvAbapPosition) {
    return { allowed: true, role: "USER", position: spvAbapPosition };
  }

  for (const pos of positions) {
    if (pos.name.toUpperCase().includes("ABAP")) {
      return { allowed: true, role: "USER", position: pos.name };
    }
  }

  return {
    allowed: true,
    role: "USER",
    position: primaryPosition
  };
}

export type SyncedOidcUser = {
  id: number;
  username: string;
  role: "ADMIN" | "USER";
  is_active: boolean;
  mustChangePassword: boolean;
  must_change_password: boolean;
  lastLoginAt: string | null;
  last_login_at: string | null;
  displayName: string;
  oidcPosition: string;
  email: string;
  department: string;
  authSource: string;
  oidcModules: string[];
  isReminder: boolean;
  permissions: PermissionKey[];
};

export async function syncOidcUser(
  principal: OidcPrincipal,
  mappedRole: "ADMIN" | "USER",
  deps: { dbPool?: Pick<Pool, "connect"> } = {}
): Promise<SyncedOidcUser> {
  const normalizedUsername = principal.username.trim().toUpperCase();
  const effectiveRole: "ADMIN" | "USER" = normalizedUsername === "TRSTDEV" ? "ADMIN" : mappedRole;
  const spvAbapPosition = findSpvSapAbapPosition(principal);
  const isSpvAbap = Boolean(spvAbapPosition);
  const effectivePosition =
    (effectiveRole === "USER" && spvAbapPosition) ||
    principal.oidcPosition ||
    principal.positions[0]?.name ||
    "";
  const dbPool = deps.dbPool ?? pool;
  const client: PoolClient = await dbPool.connect();

  try {
    await client.query("BEGIN");

    let knownModuleCodes: string[] = [];
    try {
      const modRes = await client.query<{ code: string }>(
        `SELECT code FROM module_master WHERE is_active = true ORDER BY code`
      );
      knownModuleCodes = (modRes.rows || []).map((row) => String(row.code || "").trim().toUpperCase()).filter(Boolean);
    } catch {
      knownModuleCodes = [];
    }
    const clueList = [
      ...(principal.moduleClues || []),
      ...principal.positions.map((p) => p.name),
      effectivePosition
    ].filter(Boolean);
    const oidcModules = extractUserModuleCodes(clueList, knownModuleCodes);
    const oidcModulesJson = JSON.stringify(oidcModules);

    const existingRes = await client.query(
      `SELECT id, username, role, is_active, deleted_at, oidc_position
         FROM app_users
        WHERE username = $1
        LIMIT 1`,
      [normalizedUsername]
    );

    let userRow: any;
    const existing = existingRes.rows[0];

    if (!existing) {
      const insertRes = await client.query(
        `INSERT INTO app_users (
           username,
           password_hash,
           role,
           is_active,
           must_change_password,
           oidc_sub,
           oidc_position,
           display_name,
           email,
           department,
           auth_source,
           oidc_modules
         )
         VALUES ($1, '', $2, true, $3, $4, $5, $6, $7, $8, 'oidc', $9::jsonb)
         RETURNING id, username, role, is_active, must_change_password, last_login_at,
                   display_name, oidc_position, email, department, auth_source, oidc_modules, person_id`,
        [
          normalizedUsername,
          effectiveRole,
          principal.mustChangePassword,
          principal.sub,
          effectivePosition,
          principal.displayName || normalizedUsername,
          principal.email || null,
          principal.department || null,
          oidcModulesJson
        ]
      );
      userRow = insertRes.rows[0];

      await client.query(
        `INSERT INTO app_user_usernames (normalized_username, display_username, user_id, is_current)
         VALUES ($1, $2, $3, true)
         ON CONFLICT (normalized_username) DO NOTHING`,
        [normalizedUsername, normalizedUsername, userRow.id]
      );

      const preset = effectiveRole === "ADMIN"
        ? normalizePermissions([...ADMIN_PRESET, "transport.create", "transport.release"], "ADMIN")
        : isSpvAbap
          ? normalizePermissions([...REGULAR_USER_PRESET, ...SPV_ABAP_PERMISSIONS], "USER")
          : REGULAR_USER_PRESET;
      await replaceUserPermissions(client, Number(userRow.id), preset);
    } else if (existing.deleted_at) {
      // Soft-deleted users remain inactive and are not resurrected automatically
      userRow = {
        ...existing,
        is_active: false,
        must_change_password: false,
        last_login_at: null,
        display_name: principal.displayName || normalizedUsername,
        oidc_position: effectivePosition,
        email: principal.email || null,
        department: principal.department || null,
        auth_source: "oidc",
        oidc_modules: oidcModules
      };
    } else {
      const updateRes = await client.query(
        `UPDATE app_users
            SET role = $2,
                must_change_password = $3,
                oidc_sub = $4,
                oidc_position = $5,
                display_name = $6,
                email = $7,
                department = $8,
                auth_source = 'oidc',
                oidc_modules = $9::jsonb,
                updated_at = now()
          WHERE id = $1
          RETURNING id, username, role, is_active, must_change_password, last_login_at,
                    display_name, oidc_position, email, department, auth_source, oidc_modules, person_id`,
        [
          existing.id,
          effectiveRole,
          principal.mustChangePassword,
          principal.sub,
          effectivePosition,
          principal.displayName || normalizedUsername,
          principal.email || null,
          principal.department || null,
          oidcModulesJson
        ]
      );
      userRow = updateRes.rows[0];

      if (effectiveRole === "ADMIN") {
        await client.query(
          `INSERT INTO app_user_permissions (user_id, permission_key)
           VALUES ($1, 'transport.create'), ($1, 'transport.release'), ($1, 'issue.cr_references'), ($1, 'issue.glpi_references'), ($1, 'issue.view')
           ON CONFLICT (user_id, permission_key) DO NOTHING`,
          [userRow.id]
        );
      } else {
        await client.query(
          `DELETE FROM app_user_permissions
            WHERE user_id = $1
              AND permission_key = ANY($2::text[])`,
          [userRow.id, USER_DISALLOWED_PERMISSIONS]
        );
        if (isSpvAbap) {
          const spvGrants = normalizePermissions(SPV_ABAP_PERMISSIONS, "USER");
          await client.query(
            `INSERT INTO app_user_permissions (user_id, permission_key)
             SELECT $1, unnest($2::text[])
             ON CONFLICT (user_id, permission_key) DO NOTHING`,
            [userRow.id, spvGrants]
          );
        } else if (String(existing.oidc_position || "").toUpperCase().includes("SPV SAP ABAP")) {
          await client.query(
            `DELETE FROM app_user_permissions
              WHERE user_id = $1
                AND permission_key = ANY($2::text[])`,
            [userRow.id, [...SPV_ABAP_PERMISSIONS]]
          );
        }
      }
    }

    if (!existing?.deleted_at && !userRow.person_id && principal.email) {
      try {
        const personMatch = await client.query<{ id: number }>(
          `SELECT p.id
             FROM issue_people p
            WHERE lower(trim(coalesce(p.email, ''))) = lower(trim($1))
              AND p.is_active = true
              AND NOT EXISTS (
                SELECT 1 FROM app_users other
                 WHERE other.person_id = p.id
                   AND other.id <> $2
              )
            ORDER BY p.id
            LIMIT 1`,
          [principal.email, userRow.id]
        );
        const matchedPersonId = personMatch.rows[0]?.id;
        if (matchedPersonId) {
          await client.query(
            `UPDATE app_users
                SET person_id = $1,
                    updated_at = now()
              WHERE id = $2
                AND person_id IS NULL`,
            [matchedPersonId, userRow.id]
          );
          userRow.person_id = matchedPersonId;
        }
      } catch {
        // Ignore if issue_people lookup fails in isolated unit-test mocks
      }
    }

    const reminderRes = await client.query(
      `SELECT coalesce(p.is_reminder, false) AS "isReminder"
         FROM app_users u
         LEFT JOIN issue_people p ON p.id = u.person_id
        WHERE u.id = $1`,
      [userRow.id]
    );

    const permissions = await listUserPermissions(Number(userRow.id), (sql, params) =>
      client.query(sql, params)
    );

    await client.query("COMMIT");

    return {
      id: Number(userRow.id),
      username: userRow.username,
      role: userRow.role,
      is_active: Boolean(userRow.is_active),
      mustChangePassword: Boolean(userRow.must_change_password),
      must_change_password: Boolean(userRow.must_change_password),
      lastLoginAt: userRow.last_login_at ?? null,
      last_login_at: userRow.last_login_at ?? null,
      displayName: userRow.display_name || userRow.username,
      oidcPosition: userRow.oidc_position || "",
      email: userRow.email || "",
      department: userRow.department || "",
      authSource: userRow.auth_source || "oidc",
      oidcModules: Array.isArray(userRow.oidc_modules) ? userRow.oidc_modules : oidcModules,
      isReminder: Boolean(reminderRes.rows[0]?.isReminder),
      permissions
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function storeOidcSessionTokens(
  sessionToken: string,
  tokens: { accessToken: string; refreshToken: string; expiresAt: Date | null },
  queryFn: (sql: string, params: unknown[]) => Promise<unknown> = (sql, params) => pool.query(sql, params)
): Promise<void> {
  if (!sessionToken || !tokens.accessToken) return;
  await queryFn(
    `UPDATE app_user_sessions
        SET oidc_access_token = $1,
            oidc_refresh_token = $2,
            oidc_expires_at = $3
      WHERE token_hash = $4`,
    [tokens.accessToken, tokens.refreshToken || null, tokens.expiresAt, tokenHash(sessionToken)]
  );
}

export async function getValidOidcAccessToken(
  sessionToken: string | undefined,
  options: { forceRefresh?: boolean } = {},
  deps: OidcRuntimeDeps = {}
): Promise<string | null> {
  if (!sessionToken) return null;
  const hash = tokenHash(sessionToken);

  const existingLock = refreshLocks.get(hash);
  if (existingLock) {
    return existingLock;
  }

  const run = async (): Promise<string | null> => {
    const query = deps.query ?? ((sql: string, params: unknown[]) => pool.query(sql, params));
    const fetchFn = deps.fetchFn ?? fetch;
    const issuer = resolveIssuer(deps.issuer);

    const result = await query(
      `SELECT s.oidc_access_token, s.oidc_refresh_token, s.oidc_expires_at
         FROM app_user_sessions s
         JOIN app_users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
          AND u.is_active = true
          AND u.deleted_at IS NULL
        LIMIT 1`,
      [hash]
    );

    const row = result.rows[0];
    if (!row || !row.oidc_access_token) {
      return null;
    }

    const expiresAtMs = row.oidc_expires_at ? new Date(row.oidc_expires_at).getTime() : 0;
    if (!options.forceRefresh && expiresAtMs - EXPIRY_SKEW_MS > Date.now()) {
      return String(row.oidc_access_token);
    }

    if (!issuer || !row.oidc_refresh_token) {
      return null;
    }

    const currentRefreshToken = String(row.oidc_refresh_token);
    let resp: Response;
    try {
      resp = await fetchFn(`${issuer}/v1/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `refresh_token=${currentRefreshToken}`
        },
        body: JSON.stringify({
          refreshToken: currentRefreshToken,
          refresh_token: currentRefreshToken
        }),
        signal: AbortSignal.timeout(8_000)
      });
    } catch {
      return null;
    }

    if (resp.status === 200) {
      const data = (await resp.json()) as Record<string, any>;
      const newAccessToken = String(data?.accessToken || "").trim();
      if (!newAccessToken) {
        return null;
      }
      const newRefreshToken = extractRefreshTokenFromResponse(resp, data) || currentRefreshToken;
      const newExpiresAt = computeOidcExpiresAt(newAccessToken, data?.expiresIn);
      await query(
        `UPDATE app_user_sessions
            SET oidc_access_token = $1,
                oidc_refresh_token = $2,
                oidc_expires_at = $3
          WHERE token_hash = $4`,
        [newAccessToken, newRefreshToken, newExpiresAt, hash]
      );
      return newAccessToken;
    }

    if (resp.status === 401 || resp.status === 403) {
      await query(
        `UPDATE app_user_sessions
            SET oidc_access_token = NULL,
                oidc_refresh_token = NULL,
                oidc_expires_at = NULL
          WHERE token_hash = $1`,
        [hash]
      );
    }

    return null;
  };

  const promise = run().finally(() => {
    if (refreshLocks.get(hash) === promise) {
      refreshLocks.delete(hash);
    }
  });
  refreshLocks.set(hash, promise);
  return promise;
}

export async function getUserMcpEmailToken(
  sessionToken: string | undefined,
  options: { forceRefresh?: boolean } = {},
  deps: OidcRuntimeDeps = {}
): Promise<string | null> {
  if (!sessionToken) return null;
  const query = deps.query ?? ((sql: string, params: unknown[]) => pool.query(sql, params));
  const result = await query(
    `SELECT u.oidc_sub
       FROM app_user_sessions s
       JOIN app_users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND u.is_active = true
        AND u.deleted_at IS NULL
      LIMIT 1`,
    [tokenHash(sessionToken)]
  );
  const oidcSub = result.rows[0]?.oidc_sub;
  if (oidcSub) {
    const personalToken = await resolveUserMcpToken(String(oidcSub), "email", { forceRefresh: options.forceRefresh });
    if (personalToken) return personalToken;
  }
  return getValidOidcAccessToken(sessionToken, options, deps);
}

export function createOidcTokenProvider(sessionToken: string | undefined): OidcTokenProvider {
  return {
    getAccessToken: (forceRefresh = false) => getUserMcpEmailToken(sessionToken, { forceRefresh })
  };
}

export function createOidcTokenProviderForSub(oidcSub: string | null | undefined): OidcTokenProvider | undefined {
  const cleanSub = String(oidcSub || "").trim();
  if (!cleanSub) return undefined;
  return {
    getAccessToken: (forceRefresh = false) => resolveUserMcpToken(cleanSub, "email", { forceRefresh })
  };
}

export async function changeOidcPassword(
  username: string,
  currentPassword: string,
  newPassword: string,
  deps: OidcRuntimeDeps = {}
): Promise<void> {
  const issuer = resolveIssuer(deps.issuer);
  if (!issuer) {
    throw new OidcUnavailableError("Central OIDC issuer is not configured.");
  }
  const clientId = resolveClientId(deps.clientId);
  const fetchFn = deps.fetchFn ?? fetch;

  const loginResp = await postOidcLogin(fetchFn, issuer, clientId, username, currentPassword);
  if (loginResp.status === 400 || loginResp.status === 401 || loginResp.status === 403) {
    throw new OidcPasswordChangeError("Password saat ini salah", 400);
  }
  if (!loginResp.ok) {
    throw new OidcUnavailableError(`Central OIDC returned HTTP ${loginResp.status}`);
  }

  const loginData = (await loginResp.json()) as Record<string, any>;
  const accessToken = String(loginData?.accessToken || "").trim();
  if (!accessToken) {
    throw new OidcUnavailableError("Central OIDC response did not include an accessToken.");
  }

  let changeResp: Response;
  try {
    changeResp = await fetchFn(`${issuer}/v1/auth/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ currentPassword, newPassword }),
      signal: AbortSignal.timeout(10_000)
    });
  } catch (error) {
    throw new OidcUnavailableError(
      `Central OIDC server unreachable: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  if (changeResp.status >= 500) {
    throw new OidcUnavailableError(`Central OIDC returned HTTP ${changeResp.status}`);
  }

  if (!changeResp.ok) {
    let message = "Password gagal diganti di Central OIDC";
    try {
      const errBody = (await changeResp.json()) as Record<string, any>;
      if (errBody?.message) message = String(errBody.message);
      else if (errBody?.detail) message = String(errBody.detail);
    } catch {
      // ignore JSON parse errors
    }
    throw new OidcPasswordChangeError(message, changeResp.status);
  }
}

export async function logoutOidc(
  sessionToken: string | undefined,
  deps: OidcRuntimeDeps = {}
): Promise<void> {
  const issuer = resolveIssuer(deps.issuer);
  if (!issuer || !sessionToken) return;

  const query = deps.query ?? ((sql: string, params: unknown[]) => pool.query(sql, params));
  const fetchFn = deps.fetchFn ?? fetch;

  let accessToken = "";
  let refreshToken = "";
  try {
    const res = await query(
      `SELECT oidc_access_token, oidc_refresh_token
         FROM app_user_sessions
        WHERE token_hash = $1
        LIMIT 1`,
      [tokenHash(sessionToken)]
    );
    accessToken = String(res.rows[0]?.oidc_access_token || "");
    refreshToken = String(res.rows[0]?.oidc_refresh_token || "");
  } catch {
    // ignore DB errors on best-effort logout
  }

  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (refreshToken) headers.Cookie = `refresh_token=${refreshToken}`;

  try {
    await fetchFn(`${issuer}/v1/auth/logout`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(5_000)
    });
  } catch {
    // Best-effort upstream logout; local session revocation still proceeds.
  }
}
