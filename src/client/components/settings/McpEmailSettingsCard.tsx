import { useEffect, useState } from "react";
import { Activity, Loader2, Mail, ShieldCheck } from "lucide-react";
import { fetchAuthMode } from "../../api";

export type McpConnectionStatus = {
  type: "idle" | "success" | "error";
  message: string;
};

export function validateMcpEmailConfigJson(raw: string): string | null {
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return `MCP configuration must be valid JSON${error instanceof Error ? `: ${error.message}` : "."}`;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return "MCP configuration must be a JSON object.";
  }
  const entries = parsed.mcpServers && typeof parsed.mcpServers === "object"
    ? Object.entries(parsed.mcpServers)
    : [];
  if (!entries.length) return "MCP configuration must contain at least one server in mcpServers.";
  for (const [name, rawServer] of entries) {
    const server = rawServer as any;
    if (!server || typeof server !== "object" || server.type !== "http") {
      return `MCP server "${name}" must use HTTP transport.`;
    }
    if (typeof server.url !== "string" || !server.url.trim()) {
      return `MCP server "${name}" must define a URL.`;
    }
    try {
      const url = new URL(server.url);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return `MCP server "${name}" must use an HTTP or HTTPS URL.`;
      }
    } catch {
      return `MCP server "${name}" URL is invalid.`;
    }
  }
  return null;
}

export function McpEmailSettingsCard({
  configJson,
  maxEmails,
  maxBodyChars,
  validationError,
  connectionStatus,
  testing,
  oidcEnabled: oidcEnabledOverride,
  onConfigChange,
  onMaxEmailsChange,
  onMaxBodyCharsChange,
  onTestConnection
}: {
  configJson: string;
  maxEmails: string;
  maxBodyChars: string;
  validationError: string;
  connectionStatus: McpConnectionStatus;
  testing: boolean;
  oidcEnabled?: boolean;
  onConfigChange: (value: string) => void;
  onMaxEmailsChange: (value: string) => void;
  onMaxBodyCharsChange: (value: string) => void;
  onTestConnection: () => void;
}) {
  const [detectedOidc, setDetectedOidc] = useState(false);

  useEffect(() => {
    if (oidcEnabledOverride !== undefined || typeof window === "undefined") return;
    let active = true;
    fetchAuthMode()
      .then((res) => {
        if (active) setDetectedOidc(Boolean(res?.oidcEnabled));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [oidcEnabledOverride]);

  const oidcActive = oidcEnabledOverride ?? detectedOidc;

  return (
    <section className="mcp-email-settings-card">
      <div className="mcp-email-settings-heading">
        <div className="mcp-email-settings-icon"><Mail size={20} /></div>
        <div>
          <h4>Outlook Mail Extraction Configuration</h4>
          <p>Connect an MCP Email server to search and read emails for AI context.</p>
        </div>
      </div>

      <div className="mcp-email-settings-grid">
        <div className="mcp-email-settings-pane mcp-email-settings-json-pane">
          {oidcActive ? (
            <div
              style={{
                padding: "16px",
                borderRadius: "10px",
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                color: "#0f766e",
                display: "flex",
                flexDirection: "column",
                gap: "8px"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "0.9rem" }}>
                <ShieldCheck size={18} />
                <span>Terkelola Otomatis via Central OIDC</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.5, color: "#115e59" }}>
                Koneksi dan token MCP Email otomatis memakai sesi Central OIDC masing-masing user yang login. Konfigurasi JSON manual tidak diperlukan saat mode OIDC aktif.
              </p>
            </div>
          ) : (
            <>
              <label htmlFor="outlook-mcp-config">MCP CONFIGURATION (JSON)</label>
              <textarea
                id="outlook-mcp-config"
                value={configJson}
                onChange={(event) => onConfigChange(event.target.value)}
                spellCheck={false}
                aria-invalid={Boolean(validationError)}
                aria-describedby={validationError ? "outlook-mcp-config-error" : "outlook-mcp-config-help"}
              />
              {validationError ? (
                <small id="outlook-mcp-config-error" className="mcp-email-settings-error" role="alert">{validationError}</small>
              ) : (
                <small id="outlook-mcp-config-help">JSON is validated automatically. Authorization is masked after saving.</small>
              )}
            </>
          )}
        </div>

        <div className="mcp-email-settings-pane mcp-email-settings-options">
          <div className="mcp-email-settings-field">
            <label htmlFor="outlook-max-email-count">MAXIMUM EMAILS TO FETCH</label>
            <input
              id="outlook-max-email-count"
              type="number"
              min={1}
              max={50}
              value={maxEmails}
              onChange={(event) => onMaxEmailsChange(event.target.value)}
            />
            <small>Maximum results returned by MCP email search.</small>
          </div>

          <div className="mcp-email-settings-field">
            <label htmlFor="outlook-max-body-chars">MAXIMUM CHARACTERS PER BODY</label>
            <input
              id="outlook-max-body-chars"
              type="number"
              min={1000}
              max={100000}
              step={1000}
              value={maxBodyChars}
              onChange={(event) => onMaxBodyCharsChange(event.target.value)}
            />
            <small>Truncates long message bodies before AI analysis.</small>
          </div>

          <button
            type="button"
            className="mcp-email-settings-test"
            onClick={onTestConnection}
            disabled={testing || (!oidcActive && Boolean(validationError))}
          >
            {testing ? <Loader2 size={14} className="spinner" /> : <Activity size={14} />}
            {testing ? "Testing MCP Connection..." : "Test MCP Connection"}
          </button>

          {connectionStatus.message ? (
            <div className={`mcp-email-settings-status is-${connectionStatus.type}`} role="status">
              {connectionStatus.type === "success" ? "● " : connectionStatus.type === "error" ? "⚠ " : ""}
              {connectionStatus.message}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
