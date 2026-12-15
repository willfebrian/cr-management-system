import type { McpEmailConfig, McpEmailServerConfig } from "./mcpEmailConfig.js";
import type { OidcTokenProvider } from "../auth/oidcService.js";

const REQUIRED_EMAIL_TOOLS = ["search_emails", "read_email"] as const;
const REQUIRED_SEND_EMAIL_TOOLS = ["send_email"] as const;
export const OIDC_SESSION_EXPIRED_MESSAGE = "Sesi OIDC Anda telah berakhir. Silakan logout lalu login kembali.";
export const EMAIL_TIMEOUT_MESSAGE = "Server email lambat merespons. Silakan coba lagi sebentar.";

export type McpEmailErrorCode =
  | "OIDC_SESSION_REQUIRED"
  | "OIDC_SESSION_EXPIRED"
  | "EMAIL_TIMEOUT"
  | "EMAIL_UPSTREAM_ERROR";

export class McpEmailError extends Error {
  readonly status: number;
  readonly code: McpEmailErrorCode;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { status: number; code: McpEmailErrorCode; retryable?: boolean }
  ) {
    super(message);
    this.name = "McpEmailError";
    this.status = options.status;
    this.code = options.code;
    this.retryable = Boolean(options.retryable);
  }
}

const RETRYABLE_TIMEOUT_HTTP_STATUSES = new Set([408, 502, 504, 524]);
const TIMEOUT_MESSAGE_PATTERN = /timeout|timed out|aborted|socket hang up|other side closed|terminated|gateway error|client disconnected|upstream.*abort/i;
const TIMEOUT_ERROR_CODES = new Set([
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "ETIMEDOUT",
  "ECONNRESET",
  "EPIPE"
]);

function isTimeoutNetworkError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  if (err.name === "AbortError" || err.name === "TimeoutError") return true;
  if (typeof err.code === "string" && TIMEOUT_ERROR_CODES.has(err.code)) return true;
  if (typeof err.message === "string" && TIMEOUT_MESSAGE_PATTERN.test(err.message)) return true;
  if (err.cause && typeof err.cause === "object") {
    const cause = err.cause as { name?: unknown; code?: unknown; message?: unknown };
    if (cause.name === "AbortError" || cause.name === "TimeoutError") return true;
    if (typeof cause.code === "string" && TIMEOUT_ERROR_CODES.has(cause.code)) return true;
    if (typeof cause.message === "string" && TIMEOUT_MESSAGE_PATTERN.test(cause.message)) return true;
  }
  return false;
}

function isTimeoutMcpError(error: unknown): error is McpEmailError {
  return error instanceof McpEmailError && error.code === "EMAIL_TIMEOUT";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeoutRetry<T>(
  fn: () => Promise<T>,
  options: { maxRetries: number; retryDelayMs: number }
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (isTimeoutMcpError(error) && attempt < options.maxRetries) {
        attempt += 1;
        if (options.retryDelayMs > 0) {
          await sleep(options.retryDelayMs);
        }
        continue;
      }
      throw error;
    }
  }
}

export type McpEmailConnectionResult = {
  server: McpEmailServerConfig;
  tools: string[];
};

export type OutlookEmailMatch = {
  receivedAt: string;
  senderName: string;
  senderEmail: string;
  to: string;
  subject: string;
  body: string;
};

export type McpEmailSendInput = { to: string; cc?: string; bcc?: string; subject: string; body: string; bodyHtml?: string };
export type McpEmailSendResult = { status: string; messageId?: string; to: string; cc?: string; subject: string };

type JsonRpcResponse = {
  result?: any;
  error?: { code?: number; message?: string };
};

class McpHttpClient {
  private requestId = 0;
  private sessionId = "";

  constructor(
    readonly server: McpEmailServerConfig,
    private readonly fetchImpl: typeof fetch,
    private readonly oidcTokenProvider?: OidcTokenProvider
  ) {}

  async initialize() {
    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "cr-management-system", version: "0.1.0" }
    });
    await this.notify("notifications/initialized", {});
  }

  async request(method: string, params: Record<string, unknown>) {
    const response = await this.post({
      jsonrpc: "2.0",
      id: ++this.requestId,
      method,
      params
    });
    if (response.error) {
      const errorMessage = String(response.error.message || "Unknown JSON-RPC error");
      if (TIMEOUT_MESSAGE_PATTERN.test(errorMessage)) {
        throw new McpEmailError(EMAIL_TIMEOUT_MESSAGE, { status: 504, code: "EMAIL_TIMEOUT", retryable: true });
      }
      throw new Error(`MCP ${method} failed: ${errorMessage}`);
    }
    return response.result;
  }

  private async notify(method: string, params: Record<string, unknown>) {
    await this.post({ jsonrpc: "2.0", method, params }, false);
  }

  private buildHeaders(token?: string | null): Record<string, string> {
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(this.server.headers)) {
      if (token && key.toLowerCase() === "authorization") continue;
      headers[key] = value;
    }
    headers.Accept = "application/json, text/event-stream";
    headers["Content-Type"] = "application/json";
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  private async sendPost(payload: Record<string, unknown>, token?: string | null): Promise<Response> {
    try {
      return await this.fetchImpl(this.server.url, {
        method: "POST",
        headers: this.buildHeaders(token),
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (isTimeoutNetworkError(error)) {
        throw new McpEmailError(EMAIL_TIMEOUT_MESSAGE, { status: 504, code: "EMAIL_TIMEOUT", retryable: true });
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not connect to MCP server "${this.server.name}": ${message}`);
    }
  }

  private async post(payload: Record<string, unknown>, expectJson = true): Promise<JsonRpcResponse> {
    const token = this.oidcTokenProvider ? await this.oidcTokenProvider.getAccessToken() : null;
    let response = await this.sendPost(payload, token);

    if (response.status === 401 && this.oidcTokenProvider) {
      const refreshedToken = await this.oidcTokenProvider.getAccessToken(true);
      if (!refreshedToken) {
        throw new McpEmailError(OIDC_SESSION_EXPIRED_MESSAGE, { status: 401, code: "OIDC_SESSION_EXPIRED" });
      }
      response = await this.sendPost(payload, refreshedToken);
      if (response.status === 401) {
        throw new McpEmailError(OIDC_SESSION_EXPIRED_MESSAGE, { status: 401, code: "OIDC_SESSION_EXPIRED" });
      }
    }

    const nextSessionId = response.headers.get("mcp-session-id");
    if (nextSessionId) this.sessionId = nextSessionId;
    if (!response.ok) {
      if (RETRYABLE_TIMEOUT_HTTP_STATUSES.has(response.status)) {
        throw new McpEmailError(EMAIL_TIMEOUT_MESSAGE, { status: 504, code: "EMAIL_TIMEOUT", retryable: true });
      }
      throw new Error(`MCP server "${this.server.name}" returned HTTP ${response.status}.`);
    }
    if (!expectJson || response.status === 202 || response.status === 204) return {};

    const text = await response.text();
    if (!text.trim()) return {};
    try {
      if ((response.headers.get("content-type") || "").includes("text/event-stream")) {
        const dataLines = text.split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .filter(Boolean);
        if (!dataLines.length) throw new Error("No JSON data event received");
        return JSON.parse(dataLines[dataLines.length - 1]);
      }
      return JSON.parse(text);
    } catch {
      throw new Error(`MCP server "${this.server.name}" returned an invalid JSON-RPC response.`);
    }
  }
}

type McpToolDefinition = { name: string; inputSchema?: { properties?: Record<string, unknown> } };

async function connectMcpEmailServer(
  config: McpEmailConfig,
  fetchImpl: typeof fetch,
  requiredTools: readonly string[] = REQUIRED_EMAIL_TOOLS,
  oidcTokenProvider?: OidcTokenProvider
) {
  const failures: string[] = [];
  let timeoutFailures = 0;
  let lastTimeoutError: McpEmailError | null = null;
  for (const server of config.servers) {
    try {
      const client = new McpHttpClient(server, fetchImpl, oidcTokenProvider);
      try {
        await client.initialize();
      } catch (error) {
        // Legacy MCP endpoints can expose tools without the initialize handshake.
        if (!(error instanceof Error) || !/method not found/i.test(error.message)) throw error;
      }
      const list = await client.request("tools/list", {});
      const toolDefinitions: McpToolDefinition[] = Array.isArray(list?.tools)
        ? list.tools.filter((tool: any) => typeof tool?.name === "string")
        : [];
      const tools = toolDefinitions.map((tool) => tool.name);
      const missing = requiredTools.filter((name) => !tools.includes(name));
      if (missing.length) {
        failures.push(`${server.name}: missing ${missing.join(", ")}`);
        continue;
      }
      return { client, server, tools, toolDefinitions };
    } catch (error) {
      if (
        error instanceof McpEmailError &&
        (error.code === "OIDC_SESSION_EXPIRED" || error.code === "OIDC_SESSION_REQUIRED")
      ) {
        throw error;
      }
      if (isTimeoutMcpError(error)) {
        timeoutFailures += 1;
        lastTimeoutError = error;
      }
      failures.push(`${server.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (timeoutFailures > 0 && timeoutFailures === config.servers.length && lastTimeoutError) {
    throw lastTimeoutError;
  }
  throw new Error(`No configured MCP server exposes ${requiredTools.join(" and ")}. ${failures.join("; ")}`);
}

export async function discoverMcpEmailServer(
  config: McpEmailConfig,
  fetchImpl: typeof fetch = fetch,
  oidcTokenProvider?: OidcTokenProvider
): Promise<McpEmailConnectionResult> {
  const { server, tools } = await connectMcpEmailServer(config, fetchImpl, REQUIRED_EMAIL_TOOLS, oidcTokenProvider);
  return { server, tools };
}

function toolPayload(result: any, toolName: string): any {
  if (result?.isError) {
    const message = result?.content?.find((entry: any) => entry?.type === "text")?.text;
    if (typeof message === "string" && TIMEOUT_MESSAGE_PATTERN.test(message)) {
      throw new McpEmailError(EMAIL_TIMEOUT_MESSAGE, { status: 504, code: "EMAIL_TIMEOUT", retryable: true });
    }
    throw new Error(`MCP tool ${toolName} failed${message ? `: ${message}` : "."}`);
  }
  if (result?.structuredContent !== undefined) return result.structuredContent;
  const text = result?.content?.find((entry: any) => entry?.type === "text")?.text;
  if (typeof text !== "string") {
    throw new Error(`MCP tool ${toolName} did not return JSON content.`);
  }
  try {
    return JSON.parse(text);
  } catch {
    if (text.includes("Kredensial email pribadi Anda belum dikonfigurasi") || /personal.*belum dikonfigurasi/i.test(text)) {
      throw new Error("PERSONAL_NOT_CONFIGURED: " + text);
    }
    // Jika format teks bukan JSON valid, periksa apakah Gateway mengembalikan pesan string langsung
    throw new Error(`MCP tool ${toolName} returned invalid JSON content: ${text.slice(0, 200)}`);
  }
}

function searchRows(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  for (const key of ["emails", "rows", "results", "messages"]) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

function messageId(row: any): string {
  const value = row?.messageId ?? row?.message_id ?? row?.id ?? row?.uid;
  return value === undefined || value === null ? "" : String(value);
}

function stringValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(stringValue).filter(Boolean).join(", ");
  if (value && typeof value === "object") {
    const candidate = value as Record<string, unknown>;
    const val = candidate.email ?? candidate.address ?? candidate.name;
    if (val !== undefined && val !== null) return stringValue(val);
    return "";
  }
  return value === undefined || value === null ? "" : String(value);
}

function parseEmailAddress(raw: unknown): { name: string; email: string } {
  let str = stringValue(raw);
  if (!str) return { name: "", email: "" };
  str = str.replace(/\\"/g, '"').trim();
  const match = str.match(/^(?:["']?(.*?)["']?\s*)?<([^>]+)>$/);
  if (match) {
    return { name: match[1]?.trim() || "", email: match[2]?.trim() || "" };
  }
  if (str.includes("@")) {
    return { name: "", email: str.trim() };
  }
  return { name: str.trim(), email: "" };
}

function normalizeEmail(payload: any, maxBodyChars: number): OutlookEmailMatch {
  const email = payload?.email && typeof payload.email === "object" ? payload.email : payload;
  if (!email || typeof email !== "object") {
    throw new Error("MCP read_email returned an invalid email object.");
  }
  const from = email.from;
  const parsedFrom = parseEmailAddress(from);
  const senderName = stringValue((email.senderName ?? email.sender_name ?? (typeof from === "object" ? from?.name : "")) || parsedFrom.name);
  const senderEmail = stringValue((email.senderEmail ?? email.sender_email ?? (typeof from === "object" ? (from?.email ?? from?.address) : "")) || parsedFrom.email);
  const body = stringValue(email.body ?? email.text ?? email.content);
  return {
    receivedAt: stringValue(email.receivedAt ?? email.received_at ?? email.date ?? email.receivedDate),
    senderName,
    senderEmail,
    to: stringValue(email.to ?? email.recipients),
    subject: stringValue(email.subject),
    body: body.slice(0, maxBodyChars)
  };
}

export async function searchMcpEmails(
  config: McpEmailConfig,
  subject: string,
  options: {
    maxResults: number;
    maxBodyChars: number;
    fetchImpl?: typeof fetch;
    mailbox?: "personal" | "corporate";
    oidcTokenProvider?: OidcTokenProvider;
    maxTimeoutRetries?: number;
    retryDelayMs?: number;
  }
): Promise<OutlookEmailMatch[]> {
  if (!subject.trim()) return [];
  const maxRetries = Math.max(0, Math.floor(options.maxTimeoutRetries ?? 1));
  const retryDelayMs = Math.max(0, Math.floor(options.retryDelayMs ?? 3000));
  const { client } = await connectMcpEmailServer(config, options.fetchImpl || fetch, REQUIRED_EMAIL_TOOLS, options.oidcTokenProvider);

  const executeSearch = async (mailboxTarget?: "personal" | "corporate") => {
    const searchArgs: Record<string, unknown> = {
      query: subject.trim(),
      maxResults: options.maxResults,
      unreadOnly: false
    };
    if (mailboxTarget) {
      searchArgs.mailbox = mailboxTarget;
    }
    return withTimeoutRetry(async () => {
      const searchResult = await client.request("tools/call", {
        name: "search_emails",
        arguments: searchArgs
      });
      const parsedPayload = toolPayload(searchResult, "search_emails");
      if (typeof parsedPayload === "string" && parsedPayload.includes("Kredensial email pribadi Anda belum dikonfigurasi")) {
        throw new Error("PERSONAL_NOT_CONFIGURED: " + parsedPayload);
      }
      return searchRows(parsedPayload);
    }, { maxRetries, retryDelayMs });
  };

  let summaries: any[] = [];
  let effectiveMailbox: "personal" | "corporate" | undefined = options.mailbox;

  if (options.mailbox) {
    summaries = await executeSearch(options.mailbox);
  } else {
    // Dynamic Auto Fallback: try personal first, fallback to corporate if personal is not configured or errors
    try {
      summaries = await executeSearch("personal");
      effectiveMailbox = "personal";
    } catch (err) {
      if (err instanceof McpEmailError) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes("PERSONAL_NOT_CONFIGURED") ||
        /personal.*belum dikonfigurasi/i.test(msg) ||
        msg.includes("invalid JSON content") ||
        msg.includes("search_emails failed")
      ) {
        // Fallback otomatis ke corporate jika personal gagal/belum dikonfigurasi/kembalikan error
        summaries = await executeSearch("corporate");
        effectiveMailbox = "corporate";
      } else {
        throw err;
      }
    }
    if (summaries.length === 0 && effectiveMailbox === "personal") {
      summaries = await executeSearch("corporate");
      effectiveMailbox = "corporate";
    }
  }

  const ids = summaries.map(messageId).filter(Boolean).slice(0, options.maxResults);
  if (summaries.length && !ids.length) {
    throw new Error("MCP search_emails results did not include messageId values.");
  }

  // Read sequentially because Exchange 2007 IMAP serializes INBOX locks per user,
  // and parallel read_email calls can queue past the upstream 60s timeout.
  const emails: OutlookEmailMatch[] = [];
  for (const id of ids) {
    const readArgs: Record<string, unknown> = { messageId: id };
    if (effectiveMailbox) {
      readArgs.mailbox = effectiveMailbox;
    }
    try {
      const email = await withTimeoutRetry(async () => {
        const readResult = await client.request("tools/call", {
          name: "read_email",
          arguments: readArgs
        });
        return normalizeEmail(toolPayload(readResult, "read_email"), options.maxBodyChars);
      }, { maxRetries, retryDelayMs });
      emails.push(email);
    } catch (err) {
      if (err instanceof McpEmailError) {
        throw err;
      }
      if (!options.mailbox && effectiveMailbox === "personal") {
        // Jika read pada personal gagal, coba read pada corporate
        const fallbackEmail = await withTimeoutRetry(async () => {
          const fallbackReadResult = await client.request("tools/call", {
            name: "read_email",
            arguments: { messageId: id, mailbox: "corporate" }
          });
          return normalizeEmail(toolPayload(fallbackReadResult, "read_email"), options.maxBodyChars);
        }, { maxRetries, retryDelayMs });
        emails.push(fallbackEmail);
        continue;
      }
      throw err;
    }
  }
  return emails;
}

export async function sendMcpEmail(
  config: McpEmailConfig,
  input: McpEmailSendInput,
  options: { fetchImpl?: typeof fetch; oidcTokenProvider?: OidcTokenProvider } = {}
): Promise<McpEmailSendResult> {
  if (!input.to.trim()) throw new Error("At least one To recipient is required.");
  if (!input.subject.trim()) throw new Error("Email subject is required.");
  if (!input.body.trim()) throw new Error("Email body is required.");
  const { client, toolDefinitions } = await connectMcpEmailServer(config, options.fetchImpl || fetch, REQUIRED_SEND_EMAIL_TOOLS, options.oidcTokenProvider);
  const inputProperties = toolDefinitions.find((tool) => tool.name === "send_email")?.inputSchema?.properties || {};
  const htmlField = ["htmlBody", "bodyHtml", "html"].find((field) => field in inputProperties);
  const result = await client.request("tools/call", {
    name: "send_email",
    arguments: {
      to: input.to,
      ...(input.cc?.trim() ? { cc: input.cc.trim() } : {}),
      ...(input.bcc?.trim() ? { bcc: input.bcc.trim() } : {}),
      subject: input.subject,
      body: input.body,
      ...(htmlField && input.bodyHtml?.trim() ? { [htmlField]: input.bodyHtml } : {})
    }
  });
  const payload = toolPayload(result, "send_email");
  return {
    status: stringValue(payload?.status || "sent"),
    messageId: stringValue(payload?.messageId ?? payload?.message_id) || undefined,
    to: input.to,
    ...(input.cc?.trim() ? { cc: input.cc.trim() } : {}),
    subject: input.subject
  };
}
