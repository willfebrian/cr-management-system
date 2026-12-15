import { config } from "../config.js";
import { createOidcTokenProvider, type OidcTokenProvider } from "../auth/oidcService.js";
import { pool } from "../db/pool.js";
import { parseMcpEmailConfig, type McpEmailConfig } from "./mcpEmailConfig.js";
import {
  discoverMcpEmailServer,
  McpEmailError,
  searchMcpEmails,
  sendMcpEmail,
  type McpEmailSendInput,
  type McpEmailSendResult,
  type OutlookEmailMatch
} from "./mcpEmailService.js";

export type { OutlookEmailMatch } from "./mcpEmailService.js";

export const OIDC_SESSION_REQUIRED_PERSONAL_MESSAGE =
  "Sesi login Anda belum memiliki token OIDC untuk mengakses mailbox pribadi. Silakan logout lalu login ulang.";
export const OIDC_SESSION_REQUIRED_AUTO_MESSAGE =
  "Sesi login Anda belum memiliki token OIDC untuk mengakses mailbox pribadi. Silakan logout lalu login ulang, atau pilih mailbox Company / Shared.";

type OutlookSettings = Record<string, string>;

type OutlookMcpDependencies = {
  loadSettings?: () => Promise<OutlookSettings>;
  fetchImpl?: typeof fetch;
  sessionToken?: string;
  oidcTokenProvider?: OidcTokenProvider;
  oidcConfig?: { enabled: boolean; gatewayUrl: string };
  maxTimeoutRetries?: number;
  retryDelayMs?: number;
};

async function loadOutlookSettings(): Promise<OutlookSettings> {
  const { rows } = await pool.query<{ setting_key: string; setting_value: string }>(
    `SELECT setting_key, setting_value
     FROM app_settings
     WHERE setting_key IN ('outlook_mcp_config', 'outlook_max_email_count', 'outlook_max_body_chars')`
  );
  return rows.reduce((settings, row) => {
    settings[row.setting_key] = row.setting_value;
    return settings;
  }, {} as OutlookSettings);
}

function positiveInteger(value: number | undefined, configured: string | undefined, fallback: number) {
  const candidate = value ?? Number.parseInt(configured || "", 10);
  return Number.isFinite(candidate) && candidate > 0 ? Math.floor(candidate) : fallback;
}

async function resolveMcpRuntimeConfig(
  settings: OutlookSettings,
  dependencies: OutlookMcpDependencies,
  options: { mailbox?: "personal" | "corporate"; requireOidcWhenUserContext?: boolean } = {}
): Promise<{ mcpConfig: McpEmailConfig; oidcTokenProvider?: OidcTokenProvider }> {
  const oidc = dependencies.oidcConfig ?? config.oidc;
  const rawConfig = settings.outlook_mcp_config;

  if (oidc?.enabled) {
    const provider =
      dependencies.oidcTokenProvider ??
      (dependencies.sessionToken ? createOidcTokenProvider(dependencies.sessionToken) : undefined);
    const token = provider ? await provider.getAccessToken() : null;
    if (provider && token) {
      const gatewayUrl = String(oidc.gatewayUrl || "").trim().replace(/\/+$/, "");
      if (gatewayUrl) {
        return {
          mcpConfig: {
            servers: [
              {
                name: "mcp-email-gateway",
                type: "http",
                url: `${gatewayUrl}/mcp-email`,
                headers: {}
              }
            ]
          },
          oidcTokenProvider: provider
        };
      }
      if (rawConfig?.trim()) {
        return {
          mcpConfig: parseMcpEmailConfig(rawConfig),
          oidcTokenProvider: provider
        };
      }
    }
    if (provider && !token) {
      if (options.requireOidcWhenUserContext && options.mailbox !== "corporate") {
        throw new McpEmailError(
          options.mailbox === "personal"
            ? OIDC_SESSION_REQUIRED_PERSONAL_MESSAGE
            : OIDC_SESSION_REQUIRED_AUTO_MESSAGE,
          { status: 401, code: "OIDC_SESSION_REQUIRED" }
        );
      }
      if (!rawConfig?.trim() && String(oidc.gatewayUrl || "").trim()) {
        throw new McpEmailError(OIDC_SESSION_REQUIRED_PERSONAL_MESSAGE, {
          status: 401,
          code: "OIDC_SESSION_REQUIRED"
        });
      }
    }
  }

  if (!rawConfig?.trim()) {
    throw new Error("MCP Email is not configured. Configure it in Settings > General Settings.");
  }
  return {
    mcpConfig: parseMcpEmailConfig(rawConfig),
    oidcTokenProvider: undefined
  };
}

export async function searchConfiguredMcpEmails(
  querySubject: string,
  limit?: number,
  maxChars?: number,
  mailboxOrDependencies?: "personal" | "corporate" | OutlookMcpDependencies,
  dependencies: OutlookMcpDependencies = {}
): Promise<OutlookEmailMatch[]> {
  if (!querySubject?.trim()) return [];
  const isDepsObject = typeof mailboxOrDependencies === "object" && mailboxOrDependencies !== null;
  const mailbox = isDepsObject ? undefined : mailboxOrDependencies;
  const resolvedDeps = isDepsObject ? mailboxOrDependencies : dependencies;
  const settings = await (resolvedDeps.loadSettings || loadOutlookSettings)();
  const { mcpConfig, oidcTokenProvider } = await resolveMcpRuntimeConfig(settings, resolvedDeps, {
    mailbox,
    requireOidcWhenUserContext: true
  });

  return searchMcpEmails(mcpConfig, querySubject, {
    maxResults: positiveInteger(limit, settings.outlook_max_email_count, 5),
    maxBodyChars: positiveInteger(maxChars, settings.outlook_max_body_chars, 15000),
    mailbox,
    fetchImpl: resolvedDeps.fetchImpl,
    oidcTokenProvider,
    maxTimeoutRetries: resolvedDeps.maxTimeoutRetries,
    retryDelayMs: resolvedDeps.retryDelayMs
  });
}

export async function searchOutlookEmails(
  querySubject: string,
  limit?: number,
  maxChars?: number,
  mailbox?: "personal" | "corporate",
  sessionToken?: string
): Promise<OutlookEmailMatch[]> {
  return searchConfiguredMcpEmails(querySubject, limit, maxChars, mailbox, { sessionToken });
}

export async function sendConfiguredMcpEmail(
  input: McpEmailSendInput,
  dependencies: OutlookMcpDependencies = {}
): Promise<McpEmailSendResult> {
  const settings = await (dependencies.loadSettings || loadOutlookSettings)();
  const { mcpConfig, oidcTokenProvider } = await resolveMcpRuntimeConfig(settings, dependencies);
  return sendMcpEmail(mcpConfig, input, {
    fetchImpl: dependencies.fetchImpl,
    oidcTokenProvider
  });
}

export async function testConfiguredMcpEmail(
  rawConfig: string,
  fetchImpl: typeof fetch = fetch,
  options: { sessionToken?: string; oidcTokenProvider?: OidcTokenProvider } = {}
) {
  let mcpConfig: McpEmailConfig;
  let oidcTokenProvider = options.oidcTokenProvider;
  if (config.oidc.enabled || options.oidcTokenProvider) {
    const resolved = await resolveMcpRuntimeConfig(
      { outlook_mcp_config: rawConfig },
      { fetchImpl, sessionToken: options.sessionToken, oidcTokenProvider: options.oidcTokenProvider }
    );
    mcpConfig = resolved.mcpConfig;
    oidcTokenProvider = resolved.oidcTokenProvider;
  } else {
    mcpConfig = parseMcpEmailConfig(rawConfig);
  }
  const result = await discoverMcpEmailServer(mcpConfig, fetchImpl, oidcTokenProvider);
  return {
    ok: true as const,
    serverName: result.server.name,
    tools: result.tools.filter((name) => name === "search_emails" || name === "read_email")
  };
}
