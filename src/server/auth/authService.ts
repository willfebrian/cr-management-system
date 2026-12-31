import { createHash, randomBytes, scrypt as nodeScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Request } from "express";
import { pool } from "../db/pool";
import { listUserPermissions } from "./permissionRepository.js";
import type { PermissionKey } from "../../shared/permissions.js";
import { config } from "../config";
const scrypt = promisify(nodeScrypt);
export type AuthUser = {
  id: number;
  username: string;
  role: "ADMIN" | "USER";
  mustChangePassword: boolean;
  lastLoginAt?: string | null;
  isReminder: boolean;
  permissions: PermissionKey[];
  displayName?: string | null;
  oidcPosition?: string | null;
  email?: string | null;
  department?: string | null;
  authSource?: string | null;
  oidcSub?: string | null;
  oidcModules?: string[];
};
export function normalizeAuthUserRow<T extends Record<string, any>>(row: T): T & AuthUser {
  const rawModules = row.oidcModules ?? row.oidc_modules;
  return {
    ...row,
    id: Number(row.id),
    mustChangePassword: row.mustChangePassword ?? row.must_change_password,
    lastLoginAt: row.lastLoginAt ?? row.last_login_at ?? null,
    isReminder: Boolean(row.isReminder ?? row.is_reminder),
    permissions: row.permissions ?? [],
    displayName: row.displayName ?? row.display_name ?? null,
    oidcPosition: row.oidcPosition ?? row.oidc_position ?? null,
    email: row.email ?? null,
    department: row.department ?? null,
    authSource: row.authSource ?? row.auth_source ?? null,
    oidcSub: row.oidcSub ?? row.oidc_sub ?? null,
    oidcModules: Array.isArray(rawModules) ? rawModules.map((m) => String(m).trim().toUpperCase()).filter(Boolean) : []
  } as T & AuthUser;
}
const normalize = (value: string) => value.trim().toUpperCase();
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export async function hashPassword(password: string) { const salt = randomBytes(16).toString("hex"); const key = (await scrypt(password, salt, 64)) as Buffer; return `scrypt$${salt}$${key.toString("hex")}`; }
export async function verifyPassword(password: string, stored: string) { const [, salt, expectedHex] = (stored || "").split("$"); if (!salt || !expectedHex) return false; const actual = (await scrypt(password, salt, 64)) as Buffer; const expected = Buffer.from(expectedHex, "hex"); return actual.length === expected.length && timingSafeEqual(actual, expected); }
export async function findUser(username: string) { const result = await pool.query("SELECT u.id, u.username, u.password_hash, u.role, u.is_active, u.must_change_password, u.last_login_at, u.display_name, u.oidc_position, u.email, u.department, u.auth_source, u.oidc_sub, u.oidc_modules, coalesce(p.is_reminder, false) AS \"isReminder\" FROM app_users u LEFT JOIN issue_people p ON p.id = u.person_id WHERE u.username = $1 AND u.deleted_at IS NULL", [normalize(username)]); const row = result.rows[0]; return row ? { ...normalizeAuthUserRow(row), permissions: await listUserPermissions(Number(row.id)) } as (AuthUser & { password_hash: string; is_active: boolean; last_login_at?: string | null }) : undefined; }
export async function createSession(userId: number, req: Request, oidcTokens?: { accessToken: string; refreshToken: string; expiresAt: Date | null }) { const token = randomBytes(32).toString("hex"); await pool.query("INSERT INTO app_user_sessions (user_id, token_hash, expires_at, user_agent, ip_address, oidc_access_token, oidc_refresh_token, oidc_expires_at) VALUES ($1, $2, CASE WHEN $3::boolean THEN 'infinity'::timestamptz ELSE LEAST(now() + make_interval(hours => $4), now() + make_interval(hours => $5)) END, $6, $7, $8, $9, $10)", [userId, tokenHash(token), config.auth.sessionPersistent, config.auth.sessionIdleHours, config.auth.sessionMaxLifetimeHours, req.get("user-agent") || null, req.ip, oidcTokens?.accessToken || null, oidcTokens?.refreshToken || null, oidcTokens?.expiresAt || null]); return token; }
type AuthLookupDependencies = {
  query: (sql: string, params: unknown[]) => Promise<{ rows: any[] }>;
  loadPermissions: (userId: number) => Promise<PermissionKey[]>;
};

export async function userFromToken(
  token: string | undefined,
  dependencies: AuthLookupDependencies = {
    query: (sql, params) => pool.query(sql, params),
    loadPermissions: listUserPermissions
  }
): Promise<AuthUser | undefined> {
  if (!token) return undefined;
  const result = await dependencies.query(`SELECT u.id, u.username, u.role, u.must_change_password AS "mustChangePassword", u.last_login_at AS "lastLoginAt", u.display_name AS "displayName", u.oidc_position AS "oidcPosition", u.email, u.department, u.auth_source AS "authSource", u.oidc_sub AS "oidcSub", u.oidc_modules AS "oidcModules", coalesce(p.is_reminder, false) AS "isReminder" FROM app_user_sessions s JOIN app_users u ON u.id = s.user_id LEFT JOIN issue_people p ON p.id = u.person_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.is_active = true AND u.deleted_at IS NULL`, [tokenHash(token)]);
  const row = result.rows[0];
  if (!row) return undefined;
  return { ...normalizeAuthUserRow(row), permissions: await dependencies.loadPermissions(Number(row.id)) };
}
export async function userFromId(userId: number): Promise<AuthUser | undefined> {
  if (!Number.isInteger(userId) || userId <= 0) return undefined;
  return lookupActiveUser("u.id", userId);
}

export async function userFromOidcSub(sub: string): Promise<AuthUser | undefined> {
  if (!sub.trim()) return undefined;
  return lookupActiveUser("u.oidc_sub", sub);
}

async function lookupActiveUser(column: "u.id" | "u.oidc_sub", value: number | string): Promise<AuthUser | undefined> {
  const result = await pool.query(`SELECT u.id, u.username, u.role, u.must_change_password AS "mustChangePassword", u.last_login_at AS "lastLoginAt", u.display_name AS "displayName", u.oidc_position AS "oidcPosition", u.email, u.department, u.auth_source AS "authSource", u.oidc_sub AS "oidcSub", u.oidc_modules AS "oidcModules", coalesce(p.is_reminder, false) AS "isReminder" FROM app_users u LEFT JOIN issue_people p ON p.id = u.person_id WHERE ${column} = $1 AND u.is_active = true AND u.deleted_at IS NULL LIMIT 2`, [value]);
  if (result.rows.length !== 1) return undefined;
  const [row] = result.rows;
  return { ...normalizeAuthUserRow(row), permissions: await listUserPermissions(Number(row.id)) };
}
export async function refreshSession(token: string | undefined) { if (!token) return undefined; const result = await pool.query(`UPDATE app_user_sessions s SET last_seen_at = now(), expires_at = CASE WHEN $2::boolean THEN 'infinity'::timestamptz ELSE LEAST(now() + make_interval(hours => $3), s.created_at + make_interval(hours => $4)) END FROM app_users u WHERE s.user_id = u.id AND s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.is_active = true AND u.deleted_at IS NULL RETURNING s.expires_at`, [tokenHash(token), config.auth.sessionPersistent, config.auth.sessionIdleHours, config.auth.sessionMaxLifetimeHours]); return result.rows[0]?.expires_at as Date | undefined; }
export function sessionCookie(token: string, maxAge: number) { return `${config.auth.cookieName}=${token}; Path=/; Max-Age=${Math.max(0, Math.floor(maxAge))}; HttpOnly; SameSite=Lax${config.auth.cookieSecure ? "; Secure" : ""}`; }
export async function revokeToken(token: string | undefined) { if (token) await pool.query("UPDATE app_user_sessions SET revoked_at = now(), oidc_access_token = NULL, oidc_refresh_token = NULL, oidc_expires_at = NULL WHERE token_hash = $1 AND revoked_at IS NULL", [tokenHash(token)]); }
export async function setPassword(userId: number, password: string) { await pool.query("UPDATE app_users SET password_hash = $1, must_change_password = false, password_changed_at = now(), updated_at = now() WHERE id = $2", [await hashPassword(password), userId]); }
export function cookieToken(req: Request) { const header = req.get("cookie") || ""; return header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${config.auth.cookieName}=`))?.split("=").slice(1).join("="); }
