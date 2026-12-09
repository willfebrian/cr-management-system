import React, { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, Search, ShieldCheck, Trash2, Wrench } from "lucide-react";
import {
  createMcpToken,
  deleteMcpToken,
  listMcpLogs,
  listMcpTokens,
  listMcpTools,
  updateMcpToken,
  type McpAuditLogItem,
  type McpPermissionMode,
  type McpTokenItem,
  type McpToolSummary
} from "../api/mcpApi";
import type { AuthUser } from "../api";
import "../styles/mcp-access.css";

type ClientSnippetTab = "antigravity" | "claude" | "cursor";

export function McpAccessPage({ authUser }: { authUser: AuthUser }) {
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [tokens, setTokens] = useState<McpTokenItem[]>([]);
  const [canWriteMode, setCanWriteMode] = useState(false);
  const [newName, setNewName] = useState("External AI Client");
  const [newMode, setNewMode] = useState<McpPermissionMode>("read");
  const [revealedToken, setRevealedToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [clientTab, setClientTab] = useState<ClientSnippetTab>("antigravity");
  const [tools, setTools] = useState<McpToolSummary[]>([]);
  const [showToolsList, setShowToolsList] = useState(false);
  const [toolFilter, setToolFilter] = useState("");

  const [logs, setLogs] = useState<McpAuditLogItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logScope, setLogScope] = useState<"mine" | "all">("mine");
  const [filterUser, setFilterUser] = useState("");
  const [availableUsers, setAvailableUsers] = useState<string[]>([]);

  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [copiedLabel, setCopiedLabel] = useState("");

  const isAdmin = authUser.role === "ADMIN";
  const mcpEndpoint =
    typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "https://cr.example.local/api/mcp";

  function notify(kind: "success" | "error", text: string) {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }

  async function loadAll(scopeOverride = logScope, userOverride = filterUser) {
    setLoading(true);
    try {
      const [tokRes, logRes, toolRes] = await Promise.all([
        listMcpTokens(),
        listMcpLogs({ scope: scopeOverride, filterUser: userOverride, limit: 50 }),
        listMcpTools()
      ]);
      setTokens(tokRes.tokens || []);
      setCanWriteMode(Boolean(tokRes.can_write_mode));
      if (!tokRes.can_write_mode) setNewMode("read");
      setLogs(logRes.logs || []);
      setAvailableUsers(logRes.available_users || []);
      setTools(toolRes.tools || []);
    } catch (err: any) {
      notify("error", err?.message || "Failed to load MCP Access settings.");
    } finally {
      setLoading(false);
    }
  }

  async function refreshLogs(scopeOverride = logScope, userOverride = filterUser) {
    setLoadingLogs(true);
    try {
      const logRes = await listMcpLogs({ scope: scopeOverride, filterUser: userOverride, limit: 50 });
      setLogs(logRes.logs || []);
      setAvailableUsers(logRes.available_users || []);
    } catch (err: any) {
      notify("error", err?.message || "Failed to load MCP audit logs.");
    } finally {
      setLoadingLogs(false);
    }
  }

  async function refreshTools() {
    try {
      const res = await listMcpTools();
      setTools(res.tools || []);
    } catch {
      // non-fatal
    }
  }

  useEffect(() => {
    void loadAll("mine", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const hadExisting = tokens.length > 0;
      const created = await createMcpToken({
        name: newName.trim() || "External AI Client",
        permission_mode: canWriteMode ? newMode : "read"
      });
      setRevealedToken(created.raw_token || "");
      setTokens([created]);
      await refreshTools();
      notify(
        "success",
        hadExisting
          ? "MCP token regenerated! The previous token is now revoked."
          : "MCP token generated! Copy it or use the client config below."
      );
    } catch (err: any) {
      notify("error", err?.message || "Failed to generate MCP token.");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleMode(tok: McpTokenItem) {
    const nextMode: McpPermissionMode = tok.permission_mode === "write" ? "read" : "write";
    if (nextMode === "write" && !canWriteMode) {
      notify("error", "Your account does not have write permissions.");
      return;
    }
    try {
      const updated = await updateMcpToken(tok.id, { permission_mode: nextMode });
      setTokens((prev) => prev.map((t) => (t.id === tok.id ? updated : t)));
      await refreshTools();
      notify("success", `Token '${tok.name}' switched to ${nextMode.toUpperCase()} mode.`);
    } catch (err: any) {
      notify("error", err?.message || "Failed to update token mode.");
    }
  }

  async function handleToggleActive(tok: McpTokenItem) {
    try {
      const updated = await updateMcpToken(tok.id, { is_active: !tok.is_active });
      setTokens((prev) => prev.map((t) => (t.id === tok.id ? updated : t)));
      notify("success", `Token '${tok.name}' ${updated.is_active ? "activated" : "paused"}.`);
    } catch (err: any) {
      notify("error", err?.message || "Failed to update token status.");
    }
  }

  async function handleDelete(tok: McpTokenItem) {
    try {
      await deleteMcpToken(tok.id);
      setTokens((prev) => prev.filter((t) => t.id !== tok.id));
      setRevealedToken("");
      await refreshTools();
      notify("success", `Token '${tok.name}' revoked.`);
    } catch (err: any) {
      notify("error", err?.message || "Failed to revoke token.");
    }
  }

  async function copyText(txt: string, label: string) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(txt);
      } else {
        const ta = document.createElement("textarea");
        ta.value = txt;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (!ok) throw new Error("Clipboard copy blocked by browser");
      }
      setCopiedLabel(label);
      window.setTimeout(() => setCopiedLabel(""), 2000);
      notify("success", `${label} copied to clipboard.`);
    } catch (err: any) {
      notify("error", `Failed to copy ${label}: ${err?.message || "please copy manually"}`);
    }
  }

  const activeToken = tokens[0] || null;
  const realToken = revealedToken || activeToken?.raw_token || "";
  const maskedToken = activeToken
    ? activeToken.token_prefix.replace(/\.\.\./, "••••••••••••")
    : "<GENERATE_TOKEN_FIRST>";
  const displayToken = showToken && realToken ? realToken : maskedToken;

  const buildSnippets = (tokVal: string): Record<ClientSnippetTab, string> => ({
    antigravity: JSON.stringify(
      {
        mcpServers: {
          "cr-management": {
            serverUrl: mcpEndpoint,
            headers: {
              Authorization: `Bearer ${tokVal}`
            }
          }
        }
      },
      null,
      2
    ),
    claude: JSON.stringify(
      {
        mcpServers: {
          "cr-management": {
            command: "npx",
            args: [
              "-y",
              "mcp-remote",
              mcpEndpoint,
              "--transport",
              "http-only",
              "--header",
              `Authorization: Bearer ${tokVal}`,
              "--header",
              "X-Client-App: Claude Desktop"
            ]
          }
        }
      },
      null,
      2
    ),
    cursor: JSON.stringify(
      {
        mcpServers: {
          "cr-management": {
            url: mcpEndpoint,
            headers: {
              Authorization: `Bearer ${tokVal}`
            }
          }
        }
      },
      null,
      2
    )
  });

  const displaySnippets = buildSnippets(displayToken);
  const copySnippets = buildSnippets(realToken || "<GENERATE_TOKEN_FIRST>");
  const readTools = tools.filter((t) => t.mode === "read");
  const writeTools = tools.filter((t) => t.mode === "write");
  const normalizedToolFilter = toolFilter.trim().toLowerCase();
  const filteredTools = normalizedToolFilter
    ? tools.filter(
        (t) =>
          t.name.toLowerCase().includes(normalizedToolFilter) ||
          t.description.toLowerCase().includes(normalizedToolFilter)
      )
    : tools;

  const formatTs = (iso: string | null) => {
    if (!iso) return "-";
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  };

  if (loading && tokens.length === 0) {
    return (
      <section className="mcp-card">
        <p style={{ margin: 0, color: "var(--color-text-muted)" }}>Loading MCP Access settings...</p>
      </section>
    );
  }

  return (
    <div className="mcp-page">
      {toast ? (
        <div className={`mcp-toast ${toast.kind === "error" ? "mcp-toast--error" : "mcp-toast--success"}`}>
          {toast.text}
        </div>
      ) : null}

      {/* Hero Summary */}
      <section className="mcp-card mcp-hero">
        <div className="mcp-hero__identity">
          <div className="mcp-hero__icon">
            <KeyRound size={20} />
          </div>
          <div>
            <h2 className="mcp-hero__title">Per-User MCP Personal Access</h2>
            <p className="mcp-hero__subtitle">
              Connect external AI assistants (Antigravity, Claude Desktop, Cursor) using your own CR Management permissions, OIDC modules, and OIDC MCP Email.
            </p>
            <div className="mcp-hero__badges">
              <span className={`mcp-pill ${canWriteMode ? "mcp-pill--teal" : "mcp-pill--sky"}`}>
                <ShieldCheck size={13} />
                {authUser.username} · {authUser.role}
              </span>
              {authUser.oidcModules?.length ? (
                <span className="mcp-pill">Modules: {authUser.oidcModules.join(", ")}</span>
              ) : null}
              <span className="mcp-pill">{canWriteMode ? "Read & Write Eligible" : "Read-Only"}</span>
            </div>
          </div>
        </div>

        <div className="mcp-hero__stats">
          <div className="mcp-stat-chip">
            <span className="mcp-stat-chip__label">Token</span>
            <span className="mcp-stat-chip__value">
              {activeToken ? (activeToken.is_active ? "Active" : "Paused") : "None"}
            </span>
          </div>
          <div className="mcp-stat-chip">
            <span className="mcp-stat-chip__label">Tools</span>
            <span className="mcp-stat-chip__value">{tools.length}</span>
          </div>
          <div className="mcp-stat-chip">
            <span className="mcp-stat-chip__label">Recent Calls</span>
            <span className="mcp-stat-chip__value">{logs.length}</span>
          </div>
        </div>
      </section>

      {revealedToken ? (
        <section className="mcp-reveal-banner">
          <div className="mcp-reveal-banner__title">
            <KeyRound size={15} />
            <span>New MCP Token Generated — Copy Now</span>
          </div>
          <div className="mcp-reveal-banner__row">
            <code className="mcp-reveal-banner__code">{revealedToken}</code>
            <button
              type="button"
              className="mcp-btn mcp-btn--primary"
              onClick={() => copyText(revealedToken, "MCP Token")}
            >
              {copiedLabel === "MCP Token" ? <Check size={14} /> : <Copy size={14} />} Copy Token
            </button>
            <button
              type="button"
              className="mcp-btn mcp-btn--ghost"
              onClick={() => setRevealedToken("")}
            >
              Dismiss
            </button>
          </div>
        </section>
      ) : null}

      {/* Main 2-column grid */}
      <div className="mcp-grid">
        {/* Left: Personal Token Management */}
        <section className="mcp-card">
          <div className="mcp-card__header">
            <h3 className="mcp-card__title">
              <KeyRound size={16} />
              <span>Personal MCP Token (1 per user)</span>
            </h3>
          </div>

          <form onSubmit={handleCreate} className="mcp-form-row">
            <input
              type="text"
              className="mcp-input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Connection label (e.g. Antigravity)"
            />
            <select
              className="mcp-select"
              value={canWriteMode ? newMode : "read"}
              onChange={(e) => setNewMode(e.target.value as McpPermissionMode)}
            >
              <option value="read">Read Only</option>
              <option value="write" disabled={!canWriteMode}>
                Read &amp; Write {!canWriteMode ? "(Locked)" : ""}
              </option>
            </select>
            <button type="submit" className="mcp-btn mcp-btn--primary" disabled={creating}>
              {creating ? "Generating..." : tokens.length > 0 ? "↻ Regenerate" : "+ Generate Token"}
            </button>
          </form>

          {tokens.length === 0 ? (
            <div className="mcp-empty">
              No MCP token yet. Generate one above to connect your external AI assistant.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {tokens.map((tok) => (
                <div
                  key={tok.id}
                  className={`mcp-token-box ${tok.is_active ? "" : "mcp-token-box--paused"}`}
                >
                  <div className="mcp-token-box__top">
                    <div>
                      <div className="mcp-token-box__name">{tok.name}</div>
                      <div className="mcp-token-box__prefix">{tok.token_prefix}</div>
                    </div>
                    <div className="mcp-token-box__actions">
                      {realToken ? (
                        <>
                          <button
                            type="button"
                            className="mcp-btn mcp-btn--sm mcp-btn--ghost"
                            onClick={() => copyText(realToken, "MCP Token")}
                          >
                            {copiedLabel === "MCP Token" ? <Check size={12} /> : <Copy size={12} />} Copy
                          </button>
                          <button
                            type="button"
                            className="mcp-btn mcp-btn--sm mcp-btn--ghost"
                            onClick={() => setShowToken((v) => !v)}
                          >
                            {showToken ? <EyeOff size={12} /> : <Eye size={12} />} {showToken ? "Hide" : "Show"}
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        className={`mcp-btn mcp-btn--sm ${
                          tok.permission_mode === "write" ? "mcp-btn--mode-write" : "mcp-btn--mode-read"
                        }`}
                        onClick={() => handleToggleMode(tok)}
                        title="Click to toggle Read Only / Read & Write"
                      >
                        {tok.permission_mode === "write" ? "READ & WRITE" : "READ ONLY"}
                      </button>
                      <button
                        type="button"
                        className={`mcp-btn mcp-btn--sm ${
                          tok.is_active ? "mcp-btn--status-active" : "mcp-btn--status-paused"
                        }`}
                        onClick={() => handleToggleActive(tok)}
                      >
                        <span
                          className={`mcp-status-dot ${tok.is_active ? "mcp-status-dot--on" : "mcp-status-dot--off"}`}
                        />
                        {tok.is_active ? "Active" : "Paused"}
                      </button>
                      <button
                        type="button"
                        className="mcp-btn mcp-btn--sm mcp-btn--danger"
                        onClick={() => handleDelete(tok)}
                      >
                        <Trash2 size={12} /> Revoke
                      </button>
                    </div>
                  </div>
                  <div className="mcp-token-box__meta">
                    Created: {formatTs(tok.created_at)}
                    {tok.last_used_at
                      ? ` · Last used: ${formatTs(tok.last_used_at)} (${tok.last_tool || "-"})`
                      : " · Never used yet"}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Available Tools Summary */}
          <div className="mcp-tools-section">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                <Wrench size={14} />
                <span>
                  Authorized Tools ({tools.length} active: {readTools.length} Read, {writeTools.length} Write)
                </span>
              </div>
              <button
                type="button"
                className="mcp-btn mcp-btn--sm mcp-btn--ghost"
                onClick={() => setShowToolsList((v) => !v)}
              >
                {showToolsList ? "Hide List" : "Show Tools"}
              </button>
            </div>
            {showToolsList ? (
              <div style={{ marginTop: 10 }}>
                <div style={{ position: "relative", marginBottom: 8 }}>
                  <Search
                    size={14}
                    style={{
                      position: "absolute",
                      left: 11,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--color-text-muted)"
                    }}
                  />
                  <input
                    type="text"
                    className="mcp-input"
                    value={toolFilter}
                    onChange={(e) => setToolFilter(e.target.value)}
                    placeholder="Filter tools (e.g. glpi, email, ai, project, cr)..."
                    style={{ width: "100%", paddingLeft: 32, height: 34 }}
                  />
                </div>
                <div className="mcp-tools-list" style={{ marginTop: 0 }}>
                  {filteredTools.length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--color-text-muted)", textAlign: "center", padding: 12 }}>
                      No matching tools.
                    </div>
                  ) : (
                    filteredTools.map((tool) => (
                      <div key={tool.name} className="mcp-tool-item">
                        <span
                          className={`mcp-tool-badge ${
                            tool.mode === "write" ? "mcp-tool-badge--write" : "mcp-tool-badge--read"
                          }`}
                        >
                          {tool.mode}
                        </span>
                        <code style={{ fontWeight: 700 }}>{tool.name}</code>
                        <span style={{ color: "var(--color-text-muted)" }}>— {tool.description}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--color-text-muted)", lineHeight: 1.55 }}>
                Covers Issue CRUD, AI Generate &amp; Auto-Fill, OIDC MCP Email Search &amp; Reminder, GLPI Ticket Lookup, CR Transport (scoped to your modules), Projects, Dashboard, and Master Data.
              </p>
            )}
          </div>
        </section>

        {/* Right: Client Configuration Snippets */}
        <section className="mcp-card">
          <div className="mcp-card__header">
            <h3 className="mcp-card__title">Client Configuration</h3>
            <div className="mcp-segmented" role="tablist">
              <button
                type="button"
                className={`mcp-segmented__item ${clientTab === "antigravity" ? "mcp-segmented__item--active" : ""}`}
                onClick={() => setClientTab("antigravity")}
              >
                Antigravity
              </button>
              <button
                type="button"
                className={`mcp-segmented__item ${clientTab === "claude" ? "mcp-segmented__item--active" : ""}`}
                onClick={() => setClientTab("claude")}
              >
                Claude Desktop
              </button>
              <button
                type="button"
                className={`mcp-segmented__item ${clientTab === "cursor" ? "mcp-segmented__item--active" : ""}`}
                onClick={() => setClientTab("cursor")}
              >
                Cursor / Generic
              </button>
            </div>
          </div>

          <div className="mcp-endpoint-bar">
            <div className="mcp-endpoint-bar__left">
              <span className="mcp-method-badge">POST</span>
              <span className="mcp-endpoint-bar__url" title={mcpEndpoint}>
                {mcpEndpoint}
              </span>
            </div>
            <button
              type="button"
              className="mcp-btn mcp-btn--sm mcp-btn--ghost"
              onClick={() => copyText(mcpEndpoint, "Endpoint URL")}
            >
              {copiedLabel === "Endpoint URL" ? <Check size={12} /> : <Copy size={12} />} Copy URL
            </button>
          </div>

          <div className="mcp-code-window">
            <div className="mcp-code-window__header">
              <span className="mcp-code-window__filename">
                {clientTab === "claude" ? "claude_desktop_config.json" : "mcp_config.json"}
              </span>
              <div className="mcp-code-window__actions">
                {realToken ? (
                  <button
                    type="button"
                    className="mcp-code-window__ghost"
                    onClick={() => setShowToken((v) => !v)}
                  >
                    {showToken ? <EyeOff size={12} /> : <Eye size={12} />} {showToken ? "Hide Token" : "Show Token"}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="mcp-btn mcp-btn--sm mcp-btn--primary"
                  disabled={!realToken}
                  onClick={() => copyText(copySnippets[clientTab], "MCP JSON Config")}
                >
                  {copiedLabel === "MCP JSON Config" ? <Check size={12} /> : <Copy size={12} />} Copy Config
                </button>
              </div>
            </div>
            <pre className="mcp-code-window__pre">{displaySnippets[clientTab]}</pre>
          </div>

          <div style={{ marginTop: 10, fontSize: 12, color: "var(--color-text-muted)" }}>
            Token is masked visually; <strong>Copy Config</strong> automatically copies your real active token.
          </div>
        </section>
      </div>

      {/* Bottom: MCP Audit Log */}
      <section className="mcp-card">
        <div className="mcp-card__header">
          <div>
            <h3 className="mcp-card__title">MCP Audit Log</h3>
            <div style={{ fontSize: 12.5, color: "var(--color-text-muted)", marginTop: 3 }}>
              Every external AI tool call is recorded with user identity, client app, IP, arguments, status, and duration.
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {isAdmin ? (
              <>
                <div className="mcp-segmented">
                  <button
                    type="button"
                    className={`mcp-segmented__item ${logScope === "mine" ? "mcp-segmented__item--active" : ""}`}
                    onClick={() => {
                      setLogScope("mine");
                      setFilterUser("");
                      void refreshLogs("mine", "");
                    }}
                  >
                    My Logs
                  </button>
                  <button
                    type="button"
                    className={`mcp-segmented__item ${logScope === "all" ? "mcp-segmented__item--active" : ""}`}
                    onClick={() => {
                      setLogScope("all");
                      void refreshLogs("all", filterUser);
                    }}
                  >
                    All Users
                  </button>
                </div>
                {logScope === "all" ? (
                  <select
                    className="mcp-select"
                    value={filterUser}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFilterUser(val);
                      void refreshLogs("all", val);
                    }}
                    style={{ height: 32, minWidth: 160, fontSize: 12 }}
                  >
                    <option value="">All Users</option>
                    {availableUsers.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              className="mcp-btn mcp-btn--sm mcp-btn--ghost"
              onClick={() => refreshLogs(logScope, filterUser)}
              disabled={loadingLogs}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </div>

        {logs.length === 0 ? (
          <div className="mcp-empty">No MCP tool calls recorded yet.</div>
        ) : (
          <div className="mcp-table-wrap">
            <table className="mcp-table">
              <thead>
                <tr>
                  <th>Time</th>
                  {isAdmin && logScope === "all" ? <th>User</th> : null}
                  <th>Client / IP</th>
                  <th>Tool</th>
                  <th>Mode</th>
                  <th>Status</th>
                  <th>Duration</th>
                  <th>Arguments / Result</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((row) => {
                  const statusClass =
                    row.status === "SUCCESS"
                      ? "mcp-status-pill--success"
                      : row.status === "DENIED"
                        ? "mcp-status-pill--denied"
                        : "mcp-status-pill--error";
                  return (
                    <tr key={row.id}>
                      <td style={{ whiteSpace: "nowrap", color: "var(--color-text-muted)" }}>
                        {formatTs(row.created_at)}
                      </td>
                      {isAdmin && logScope === "all" ? (
                        <td style={{ fontWeight: 600 }}>{row.username}</td>
                      ) : null}
                      <td>
                        <div>{row.client_app || "-"}</div>
                        <div style={{ fontSize: 11, color: "var(--color-text-muted)", fontFamily: "monospace" }}>
                          {row.client_ip || "-"}
                        </div>
                      </td>
                      <td style={{ fontFamily: "monospace", fontWeight: 600 }}>{row.tool_name}</td>
                      <td style={{ textTransform: "uppercase", fontSize: 11, fontWeight: 600 }}>
                        {row.permission_mode}
                      </td>
                      <td>
                        <span className={`mcp-status-pill ${statusClass}`}>{row.status}</span>
                      </td>
                      <td style={{ whiteSpace: "nowrap", color: "var(--color-text-muted)" }}>
                        {row.duration_ms != null ? `${row.duration_ms} ms` : "-"}
                      </td>
                      <td
                        style={{
                          maxWidth: 320,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontFamily: "monospace",
                          fontSize: 11.5
                        }}
                        title={`${row.arguments_summary || ""}\n${row.result_summary || ""}`}
                      >
                        {row.status === "SUCCESS" ? row.arguments_summary || "{}" : row.result_summary}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
