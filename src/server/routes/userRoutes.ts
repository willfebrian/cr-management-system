import { Router, type NextFunction, type Request, type Response } from "express";
import { PERMISSION_CATALOG, type PermissionKey } from "../../shared/permissions";
import { requireAdmin, requirePermission } from "../auth/middleware";
import type {
  ManagedUserListFilters,
  ManagementActor,
  UserRole
} from "../../shared/userManagementTypes";
import {
  archiveManagedUser,
  assignManagedUserPerson,
  createManagedUser,
  getManagedUserAudit,
  listManagedUsers,
  listManagedUserPersonOptions,
  resetManagedUserPassword,
  restoreManagedUser,
  revokeManagedUserSessions,
  setManagedUserStatus,
  unassignManagedUserPerson,
  updateManagedUserProfile,
  updateManagedUserPermissions
} from "../users/userManagementService";
import { UserManagementError } from "../users/userManagementDomain";
import { recordActivityLog } from "../db/auditRepository.js";
import { config } from "../config.js";

type UserManagementService = {
  listManagedUsers: typeof listManagedUsers;
  listManagedUserPersonOptions: typeof listManagedUserPersonOptions;
  assignManagedUserPerson: typeof assignManagedUserPerson;
  unassignManagedUserPerson: typeof unassignManagedUserPerson;
  getManagedUserAudit: typeof getManagedUserAudit;
  createManagedUser: typeof createManagedUser;
  updateManagedUserProfile: typeof updateManagedUserProfile;
  setManagedUserStatus: typeof setManagedUserStatus;
  resetManagedUserPassword: typeof resetManagedUserPassword;
  revokeManagedUserSessions: typeof revokeManagedUserSessions;
  archiveManagedUser: typeof archiveManagedUser;
  restoreManagedUser: typeof restoreManagedUser;
  updateManagedUserPermissions: typeof updateManagedUserPermissions;
};

const defaultService: UserManagementService = {
  listManagedUsers,
  listManagedUserPersonOptions,
  assignManagedUserPerson,
  unassignManagedUserPerson,
  getManagedUserAudit,
  createManagedUser,
  updateManagedUserProfile,
  setManagedUserStatus,
  resetManagedUserPassword,
  revokeManagedUserSessions,
  archiveManagedUser,
  restoreManagedUser,
  updateManagedUserPermissions
};

function actorFrom(req: Request): ManagementActor {
  const user = req.authUser!;
  return { id: user.id, username: user.username, role: user.role, permissions: user.permissions };
}

function parseUserId(req: Request): number {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new UserManagementError("User ID tidak valid");
  }
  return userId;
}

function optionalInteger(value: unknown, field: string): number | undefined {
  if (value == null || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new UserManagementError(`${field} tidak valid`);
  }
  return parsed;
}

function parseFilters(req: Request): ManagedUserListFilters {
  const role = req.query.role;
  const status = req.query.status;
  const scope = req.query.scope;
  if (role != null && role !== "ADMIN" && role !== "USER") {
    throw new UserManagementError("Role filter tidak valid");
  }
  if (status != null && status !== "active" && status !== "inactive") {
    throw new UserManagementError("Status filter tidak valid");
  }
  if (scope != null && scope !== "current" && scope !== "archived") {
    throw new UserManagementError("Scope filter tidak valid");
  }
  const permission = req.query.permission == null ? undefined : String(req.query.permission);
  if (permission && !PERMISSION_CATALOG.some((entry) => entry.key === permission)) {
    throw new UserManagementError("Permission filter is invalid");
  }
  return {
    permission: permission as PermissionKey | undefined,
    q: req.query.q == null ? undefined : String(req.query.q),
    role: role as UserRole | undefined,
    status: status as "active" | "inactive" | undefined,
    scope: scope as "current" | "archived" | undefined,
    page: optionalInteger(req.query.page, "Page"),
    pageSize: optionalInteger(req.query.pageSize, "Page size")
  };
}

function handleError(error: unknown, res: Response, next: NextFunction): void {
  if (error instanceof UserManagementError) {
    res.status(error.statusCode).json({
      message: error.message,
      code: error.code,
      ...error.details
    });
    return;
  }
  next(error);
}

type AsyncHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) => Promise<void>;

function route(handler: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch((error) => handleError(error, res, next));
  };
}

export function createUserRoutes(
  service: UserManagementService = defaultService,
  options?: { isOidcEnabled?: () => boolean }
): Router {
  const isOidcEnabled = options?.isOidcEnabled ?? (() => (service === defaultService ? config.oidc.enabled : false));
  const router = Router();
  router.use(requireAdmin);
  router.use((req, res, next) => requirePermission(req.method === "GET" ? "users.view" : "users.manage")(req, res, next));

  router.get("/", route(async (req, res) => {
    res.json(await service.listManagedUsers(parseFilters(req), actorFrom(req)));
  }));

  router.get("/person-options", route(async (req, res) => {
    const rows = await service.listManagedUserPersonOptions(
      String(req.query.q ?? ""),
      actorFrom(req)
    );
    res.json({ rows });
  }));

  router.put("/:id/person", route(async (req, res) => {
    const personId = optionalInteger(req.body?.personId, "Person ID");
    if (personId == null) throw new UserManagementError("Person ID wajib diisi");
    const user = await service.assignManagedUserPerson(
      parseUserId(req), personId, actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "assign_user_person",
      username: actor.username,
      userId: actor.id,
      description: `Assigned person ID ${personId} to user "${user.username}"`,
      ipAddress: req.ip
    });
    res.json({ user });
  }));

  router.delete("/:id/person", route(async (req, res) => {
    const user = await service.unassignManagedUserPerson(
      parseUserId(req), actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "unassign_user_person",
      username: actor.username,
      userId: actor.id,
      description: `Unassigned person from user "${user.username}"`,
      ipAddress: req.ip
    });
    res.json({ user });
  }));

  router.get("/:id/audit", route(async (req, res) => {
    const audit = await service.getManagedUserAudit(parseUserId(req), actorFrom(req));
    res.json({ audit });
  }));

  router.put("/:id/permissions", route(async (req, res) => {
    if (!Array.isArray(req.body?.permissions)) throw new UserManagementError("Permissions must be an array");
    const user = await service.updateManagedUserPermissions(
      parseUserId(req), req.body.permissions, actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "admin",
      action: "update_user_permissions",
      username: actor.username,
      userId: actor.id,
      description: `Updated permissions for user "${user.username}"`,
      ipAddress: req.ip
    });
    res.json({ user });
  }));

  router.post("/", route(async (req, res) => {
    if (isOidcEnabled()) {
      res.status(403).json({ message: "Users are provisioned automatically via Central OIDC." });
      return;
    }
    const role = req.body?.role;
    const isActive = req.body?.isActive;
    if (role !== "ADMIN" && role !== "USER") {
      throw new UserManagementError("Role tidak valid");
    }
    if (isActive != null && typeof isActive !== "boolean") {
      throw new UserManagementError("Status tidak valid");
    }
    const user = await service.createManagedUser(
      {
        username: String(req.body?.username ?? ""),
        password: String(req.body?.password ?? ""),
        role,
        isActive,
        permissions: req.body?.permissions
      },
      actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "create_user",
      username: actor.username,
      userId: actor.id,
      description: `Created new user "${user.username}" (Role: ${user.role})`,
      ipAddress: req.ip
    });
    res.status(201).json({ user });
  }));

  router.patch("/:id/profile", route(async (req, res) => {
    const role = req.body?.role;
    if (role != null && role !== "ADMIN" && role !== "USER") {
      throw new UserManagementError("Role tidak valid");
    }
    const user = await service.updateManagedUserProfile(
      parseUserId(req),
      {
        username: req.body?.username == null ? undefined : String(req.body.username),
        role,
        permissions: req.body?.permissions
      },
      actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "update_user_profile",
      username: actor.username,
      userId: actor.id,
      description: `Updated profile for user "${user.username}"`,
      ipAddress: req.ip
    });
    res.json({ user });
  }));

  router.patch("/:id/status", route(async (req, res) => {
    if (typeof req.body?.isActive !== "boolean") {
      throw new UserManagementError("Status tidak valid");
    }
    const user = await service.setManagedUserStatus(
      parseUserId(req),
      req.body.isActive,
      actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "update_user_status",
      username: actor.username,
      userId: actor.id,
      description: `Changed user "${user.username}" status to ${req.body.isActive ? "Active" : "Inactive"}`,
      ipAddress: req.ip
    });
    res.json({ user });
  }));

  router.patch("/:id/password", route(async (req, res) => {
    if (isOidcEnabled()) {
      res.status(403).json({ message: "Password reset is managed by Central OIDC." });
      return;
    }
    await service.resetManagedUserPassword(
      parseUserId(req),
      String(req.body?.password ?? ""),
      actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "reset_user_password",
      username: actor.username,
      userId: actor.id,
      description: `Reset password for user ID ${req.params.id}`,
      ipAddress: req.ip
    });
    res.json({ ok: true });
  }));

  router.post("/:id/revoke-sessions", route(async (req, res) => {
    await service.revokeManagedUserSessions(parseUserId(req), actorFrom(req));
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "revoke_user_sessions",
      username: actor.username,
      userId: actor.id,
      description: `Revoked all active sessions for user ID ${req.params.id}`,
      ipAddress: req.ip
    });
    res.json({ ok: true });
  }));

  router.delete("/:id", route(async (req, res) => {
    const reason = String(req.body?.reason ?? "");
    await service.archiveManagedUser(
      parseUserId(req),
      reason,
      actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "delete_user",
      username: actor.username,
      userId: actor.id,
      description: `Archived/Deleted user ID ${req.params.id}${reason ? ` (Reason: ${reason})` : ""}`,
      ipAddress: req.ip
    });
    res.json({ ok: true });
  }));

  router.post("/:id/restore", route(async (req, res) => {
    const role = req.body?.role;
    if (role !== "ADMIN" && role !== "USER") {
      throw new UserManagementError("Role tidak valid");
    }
    if (typeof req.body?.isActive !== "boolean") {
      throw new UserManagementError("Status tidak valid");
    }
    const user = await service.restoreManagedUser(
      parseUserId(req),
      {
        password: String(req.body?.password ?? ""),
        role,
        isActive: req.body.isActive,
        permissions: req.body?.permissions
      },
      actorFrom(req)
    );
    const actor = actorFrom(req);
    await recordActivityLog({
      activityType: "master_data",
      action: "restore_user",
      username: actor.username,
      userId: actor.id,
      description: `Restored archived user "${user.username}"`,
      ipAddress: req.ip
    });
    res.json({ user });
  }));

  return router;
}

export const userRoutes = createUserRoutes();
