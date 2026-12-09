import { Router } from "express";
import { config } from "../config";
import { createSession, findUser, revokeToken, sessionCookie, setPassword, verifyPassword } from "../auth/authService";
import {
  authenticateOidc,
  changeOidcPassword,
  isAuthorizedAbapUser,
  logoutOidc,
  OidcPasswordChangeError,
  OidcUnavailableError,
  syncOidcUser
} from "../auth/oidcService";
import { sessionCookieMaxAgeSeconds } from "../auth/sessionPolicy";
import { requireAuth } from "../auth/middleware";
import { pool } from "../db/pool";
export const authRoutes = Router();
export const publicUser = (user: any) => ({
  id: user.id,
  username: user.username,
  role: user.role,
  mustChangePassword: user.must_change_password ?? user.mustChangePassword,
  lastLoginAt: user.last_login_at ?? user.lastLoginAt ?? null,
  isReminder: Boolean(user.isReminder ?? user.is_reminder),
  permissions: user.permissions ?? [],
  displayName: user.displayName ?? user.display_name ?? null,
  oidcPosition: user.oidcPosition ?? user.oidc_position ?? null,
  email: user.email ?? null,
  department: user.department ?? null,
  authSource: user.authSource ?? user.auth_source ?? null,
  oidcModules: Array.isArray(user.oidcModules ?? user.oidc_modules) ? (user.oidcModules ?? user.oidc_modules) : []
});
import { recordActivityLog } from "../db/auditRepository.js";

authRoutes.get("/mode", (_req, res) => res.json({ oidcEnabled: config.oidc.enabled }));
authRoutes.get("/me", requireAuth, (req, res) => res.json({ user: req.authUser }));
authRoutes.post("/login", async (req, res, next) => {
  try {
    const usernameInput = String(req.body?.username || "");
    const password = String(req.body?.password || "");

    if (config.oidc.enabled) {
      let principal;
      try {
        principal = await authenticateOidc(usernameInput, password);
      } catch (error) {
        if (error instanceof OidcUnavailableError) {
          return res.status(503).json({ message: "Layanan autentikasi Central OIDC tidak dapat dijangkau." });
        }
        throw error;
      }

      if (!principal) {
        await recordActivityLog({
          activityType: "auth",
          action: "login_failed",
          username: usernameInput || "unknown",
          description: `Failed OIDC login attempt for username "${usernameInput}"`,
          ipAddress: req.ip
        });
        return res.status(401).json({ message: "Username atau password salah" });
      }

      const authz = isAuthorizedAbapUser(principal);
      if (!authz.allowed) {
        await recordActivityLog({
          activityType: "auth",
          action: "login_failed",
          username: principal.username,
          description: `OIDC login rejected for non-ABAP user "${principal.username}" (${authz.position || "no position"})`,
          ipAddress: req.ip
        });
        return res.status(403).json({ message: "Akses ditolak: hanya pengguna SAP ABAP yang diizinkan masuk." });
      }

      const syncedUser = await syncOidcUser(principal, authz.role);
      if (!syncedUser.is_active) {
        await recordActivityLog({
          activityType: "auth",
          action: "login_failed",
          username: syncedUser.username,
          userId: syncedUser.id,
          description: `Failed OIDC login attempt for inactive user "${syncedUser.username}"`,
          ipAddress: req.ip
        });
        return res.status(401).json({ message: "Akun pengguna tidak aktif" });
      }

      const token = await createSession(syncedUser.id, req, {
        accessToken: principal.accessToken,
        refreshToken: principal.refreshToken,
        expiresAt: principal.expiresAt
      });
      const loginResult = await pool.query("UPDATE app_users SET last_login_at = now() WHERE id = $1 RETURNING last_login_at", [syncedUser.id]);
      res.setHeader("Set-Cookie", sessionCookie(token, sessionCookieMaxAgeSeconds(config.auth)));
      await recordActivityLog({
        activityType: "auth",
        action: "login",
        username: syncedUser.username,
        userId: syncedUser.id,
        description: `User "${syncedUser.username}" logged in via Central OIDC`,
        ipAddress: req.ip
      });
      return res.json({ user: publicUser({ ...syncedUser, last_login_at: loginResult.rows[0]?.last_login_at }) });
    }

    const user = await findUser(usernameInput);
    if (!user || !user.is_active || !(await verifyPassword(password, user.password_hash))) {
      await recordActivityLog({
        activityType: "auth",
        action: "login_failed",
        username: usernameInput || "unknown",
        description: `Failed login attempt for username "${usernameInput}"`,
        ipAddress: req.ip
      });
      return res.status(401).json({ message: "Username atau password salah" });
    }
    const token = await createSession(user.id, req);
    const loginResult = await pool.query("UPDATE app_users SET last_login_at = now() WHERE id = $1 RETURNING last_login_at", [user.id]);
    res.setHeader("Set-Cookie", sessionCookie(token, sessionCookieMaxAgeSeconds(config.auth)));
    await recordActivityLog({
      activityType: "auth",
      action: "login",
      username: user.username,
      userId: user.id,
      description: `User "${user.username}" logged in successfully`,
      ipAddress: req.ip
    });
    res.json({ user: publicUser({ ...user, last_login_at: loginResult.rows[0]?.last_login_at }) });
  } catch (error) {
    next(error);
  }
});

authRoutes.post("/logout", requireAuth, async (req, res, next) => {
  try {
    await recordActivityLog({
      activityType: "auth",
      action: "logout",
      username: req.authUser?.username || "unknown",
      userId: req.authUser?.id || null,
      description: `User "${req.authUser?.username}" logged out`,
      ipAddress: req.ip
    });
    if (config.oidc.enabled) {
      await logoutOidc(req.authToken);
    }
    await revokeToken(req.authToken);
    res.setHeader("Set-Cookie", sessionCookie("", 0));
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

authRoutes.post("/change-password", requireAuth, async (req, res, next) => {
  try {
    const nextPassword = String(req.body?.newPassword || "");
    if (nextPassword.length < 8) return res.status(400).json({ message: "Password minimal 8 karakter" });
    const currentPassword = String(req.body?.currentPassword || "");

    if (config.oidc.enabled || req.authUser?.authSource === "oidc") {
      try {
        await changeOidcPassword(req.authUser!.username, currentPassword, nextPassword);
      } catch (error) {
        if (error instanceof OidcUnavailableError) {
          return res.status(503).json({ message: "Layanan autentikasi Central OIDC tidak dapat dijangkau." });
        }
        if (error instanceof OidcPasswordChangeError) {
          return res.status(error.status).json({ message: error.message });
        }
        throw error;
      }
      await pool.query(
        "UPDATE app_users SET must_change_password = false, password_changed_at = now(), updated_at = now() WHERE id = $1",
        [req.authUser!.id]
      );
      await recordActivityLog({
        activityType: "auth",
        action: "change_password",
        username: req.authUser?.username || "unknown",
        userId: req.authUser?.id || null,
        description: `User "${req.authUser?.username}" changed their OIDC password`,
        ipAddress: req.ip
      });
      return res.json({ ok: true });
    }

    const user = await findUser(req.authUser!.username);
    if (!user || !(await verifyPassword(currentPassword, user.password_hash))) return res.status(400).json({ message: "Password saat ini salah" });
    await setPassword(user.id, nextPassword);
    await recordActivityLog({
      activityType: "auth",
      action: "change_password",
      username: req.authUser?.username || "unknown",
      userId: req.authUser?.id || null,
      description: `User "${req.authUser?.username}" changed their password`,
      ipAddress: req.ip
    });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
