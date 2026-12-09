import { useEffect, useState, type FormEvent } from "react";
import { ADMIN_PRESET, REGULAR_USER_PRESET, PERMISSION_CATALOG, USER_ROLE_LOCKED_PERMISSIONS, normalizePermissions, type PermissionKey } from "../../../shared/permissions";
import { UserPermissionsPanel } from "./UserPermissionsPanel";
import type {
  CreateManagedUserPayload,
  ManagedUser,
  RestoreManagedUserPayload,
  UpdateManagedUserProfilePayload,
  UserRole
} from "../../../shared/userManagementTypes";

export type UserEditorMode = "create" | "edit" | "restore";
export type UserEditorPayload =
  | CreateManagedUserPayload
  | UpdateManagedUserProfilePayload
  | RestoreManagedUserPayload;

type Props = {
  open: boolean;
  mode: UserEditorMode;
  user?: ManagedUser | null;
  roleLocked?: boolean;
  oidcEnabled?: boolean;
  busy?: boolean;
  error?: string;
  onClose(): void;
  onSubmit(payload: UserEditorPayload): void | Promise<void>;
};

export function UserEditorDialog({
  open,
  mode,
  user,
  roleLocked = false,
  oidcEnabled = false,
  busy = false,
  error = "",
  onClose,
  onSubmit
}: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("USER");
  const [isActive, setIsActive] = useState(true);
  const [permissions, setPermissions] = useState<PermissionKey[]>(REGULAR_USER_PRESET);

  useEffect(() => {
    if (!open) return;
    setUsername(user?.username ?? "");
    setPassword("");
    setRole(user?.role ?? "USER");
    setIsActive(user?.isActive ?? true);
    setPermissions(mode === "create" ? REGULAR_USER_PRESET : mode === "restore" ? (user?.role === "ADMIN" ? ADMIN_PRESET : REGULAR_USER_PRESET) : (user?.permissions || []));
  }, [open, user, mode]);

  if (!open) return null;
  const title = mode === "create" ? "Create User" : mode === "restore" ? "Restore User" : "Edit User";

  function submit(event: FormEvent) {
    event.preventDefault();
    const changedSensitive = ["transport.create", "transport.release", "users.manage", "issue.cr_references", "issue.glpi_references"]
      .some((key) => Boolean(user?.permissions.includes(key as PermissionKey)) !== permissions.includes(key as PermissionKey));
    if (changedSensitive && !window.confirm("Confirm the requested sensitive permission changes?")) return;
    if (mode === "edit") {
      void onSubmit({ username, role, permissions });
    } else if (mode === "restore") {
      void onSubmit({ password, role, isActive, permissions });
    } else {
      void onSubmit({ username, password, role, isActive, permissions });
    }
  }

  return <div className="dialog-backdrop" role="presentation">
    <section className="user-dialog user-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="user-editor-title">
      <header><h2 id="user-editor-title">{title}</h2></header>
      <form onSubmit={submit}>
        <div className="user-editor__body">
        <div className="user-editor__fields">
        {mode !== "restore" && <label>
          Username
          <input
            value={username}
            disabled={oidcEnabled && mode === "edit"}
            onChange={(event) => setUsername(event.target.value)}
            required
            autoFocus={!(oidcEnabled && mode === "edit")}
          />
        </label>}
        {mode !== "edit" && <label>
          Initial password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            required
            autoFocus={mode === "restore"}
          />
        </label>}
        <label>
          Role
          <select
            value={role}
            disabled={roleLocked || (oidcEnabled && mode === "edit")}
            onChange={(event) => {
              const nextRole = event.target.value as UserRole;
              setRole(nextRole);
              const retained = permissions.filter((key) => nextRole === "ADMIN"
                || (!USER_ROLE_LOCKED_PERMISSIONS.includes(key) && !PERMISSION_CATALOG.find((item) => item.key === key && "adminOnly" in item && item.adminOnly)));
              setPermissions(normalizePermissions(retained, nextRole));
            }}
          >
            <option value="USER">USER</option>
            <option value="ADMIN">ADMIN</option>
          </select>
        </label>
        {oidcEnabled && mode === "edit" && (
          <p className="user-detail__protection-note" style={{ margin: "4px 0 0", gridColumn: "1 / -1" }}>
            Username, role, and password are managed by Central OIDC and synced on login. You can manage application permissions here.
          </p>
        )}
        {mode !== "edit" && <label className="user-dialog__check">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          Active after {mode === "restore" ? "restore" : "creation"}
        </label>}
        </div>
        <div className="user-editor__permissions-heading">
          <h3>Permissions <span>{permissions.length} selected</span></h3>
          <div className="user-permissions__presets">
          <button type="button" className="button" disabled={busy} onClick={() => setPermissions(role === "ADMIN" ? ADMIN_PRESET : REGULAR_USER_PRESET)}>Use role preset</button>
          <button type="button" className="button" disabled={busy} onClick={() => setPermissions([])}>Clear all</button>
          </div>
        </div>
        <UserPermissionsPanel role={role} value={permissions} onChange={setPermissions}
          disabled={busy} disabledPermissions={role === "USER" ? USER_ROLE_LOCKED_PERMISSIONS : []} />
        {error && <p role="alert" className="user-dialog__error">{error}</p>}
        </div>
        <footer>
          <button type="button" className="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="button button--primary" disabled={busy}>
            {busy ? "Saving…" : mode === "edit" ? "Save Changes" : title}
          </button>
        </footer>
      </form>
    </section>
  </div>;
}
