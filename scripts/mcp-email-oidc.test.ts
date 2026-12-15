import assert from "node:assert/strict";
import test from "node:test";
import { parseMcpEmailConfig } from "../src/server/services/mcpEmailConfig.js";
import { McpEmailError, searchMcpEmails, sendMcpEmail } from "../src/server/services/mcpEmailService.js";
import { searchConfiguredMcpEmails, sendConfiguredMcpEmail } from "../src/server/services/outlookService.js";
import type { OidcTokenProvider } from "../src/server/auth/oidcService.js";

const baseMcpConfig = parseMcpEmailConfig(
  JSON.stringify({
    mcpServers: {
      mail: {
        type: "http",
        url: "http://local-mcp.example.test/mcp",
        headers: { Authorization: "Bearer local-static-secret" }
      }
    }
  })
);

function rpcResponse(result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

function headerValue(headers: HeadersInit | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return found?.[1];
  }
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry?.[1];
}

test("injects OIDC Bearer token on MCP requests and overrides static Authorization header", async () => {
  const seenAuthHeaders: Array<string | undefined> = [];
  const provider: OidcTokenProvider = {
    getAccessToken: async () => "oidc-user-token-123"
  };

  const fakeFetch: typeof fetch = async (_input, init) => {
    seenAuthHeaders.push(headerValue(init?.headers, "authorization"));
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") {
      return rpcResponse({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "mail", version: "1" } });
    }
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") {
      return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }, { name: "send_email" }] });
    }
    if (request.params?.name === "search_emails") {
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [{ messageId: "m1" }] }) }] });
    }
    if (request.params?.name === "read_email") {
      return rpcResponse({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              messageId: "m1",
              receivedAt: "2026-12-09T09:00:00Z",
              from: "Alice <alice@example.test>",
              to: "bob@example.test",
              subject: "Test OIDC",
              body: "Hello"
            })
          }
        ]
      });
    }
    return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ status: "sent", messageId: "sent-1" }) }] });
  };

  const emails = await searchMcpEmails(baseMcpConfig, "Test OIDC", {
    maxResults: 5,
    maxBodyChars: 1000,
    fetchImpl: fakeFetch,
    oidcTokenProvider: provider
  });
  assert.equal(emails.length, 1);
  assert.equal(emails[0].subject, "Test OIDC");

  const sent = await sendMcpEmail(
    baseMcpConfig,
    { to: "bob@example.test", subject: "Hi", body: "Body" },
    { fetchImpl: fakeFetch, oidcTokenProvider: provider }
  );
  assert.equal(sent.messageId, "sent-1");

  assert.ok(seenAuthHeaders.length >= 6);
  for (const auth of seenAuthHeaders) {
    assert.equal(auth, "Bearer oidc-user-token-123");
  }
});

test("retries once with forceRefresh=true on HTTP 401 and succeeds with refreshed token", async () => {
  const forceRefreshCalls: Array<boolean | undefined> = [];
  const seenTokens: Array<string | undefined> = [];
  let currentToken = "expired-token";
  let failedOnce = false;

  const provider: OidcTokenProvider = {
    getAccessToken: async (forceRefresh) => {
      forceRefreshCalls.push(forceRefresh);
      if (forceRefresh) {
        currentToken = "refreshed-token";
      }
      return currentToken;
    }
  };

  const fakeFetch: typeof fetch = async (_input, init) => {
    const auth = headerValue(init?.headers, "authorization");
    seenTokens.push(auth);
    const request = JSON.parse(String(init?.body || "{}"));

    if (request.method === "tools/list" && !failedOnce) {
      failedOnce = true;
      return new Response("Unauthorized", { status: 401 });
    }
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "send_email" }] });
    return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ status: "sent", messageId: "retry-ok" }) }] });
  };

  const result = await sendMcpEmail(
    baseMcpConfig,
    { to: "bob@example.test", subject: "Retry", body: "Works" },
    { fetchImpl: fakeFetch, oidcTokenProvider: provider }
  );

  assert.equal(result.messageId, "retry-ok");
  assert.ok(forceRefreshCalls.includes(true));
  assert.ok(seenTokens.includes("Bearer expired-token"));
  assert.ok(seenTokens.includes("Bearer refreshed-token"));
});

test("throws Bahasa Indonesia session-expired error if 401 refresh returns null or retry still returns 401", async () => {
  const nullRefreshProvider: OidcTokenProvider = {
    getAccessToken: async (forceRefresh) => (forceRefresh ? null : "initial-token")
  };

  let fetchCount = 0;
  const always401Fetch: typeof fetch = async () => {
    fetchCount += 1;
    return new Response("Unauthorized", { status: 401 });
  };

  await assert.rejects(
    sendMcpEmail(
      baseMcpConfig,
      { to: "bob@example.test", subject: "Fail", body: "Null refresh" },
      { fetchImpl: always401Fetch, oidcTokenProvider: nullRefreshProvider }
    ),
    (err: unknown) =>
      err instanceof McpEmailError &&
      err.status === 401 &&
      err.code === "OIDC_SESSION_EXPIRED" &&
      /Sesi OIDC Anda telah berakhir\. Silakan logout lalu login kembali\./.test(err.message)
  );
  assert.equal(fetchCount, 1);

  fetchCount = 0;
  const validRefreshProvider: OidcTokenProvider = {
    getAccessToken: async (forceRefresh) => (forceRefresh ? "refreshed-still-401" : "initial-token")
  };

  await assert.rejects(
    sendMcpEmail(
      baseMcpConfig,
      { to: "bob@example.test", subject: "Fail", body: "Retry 401" },
      { fetchImpl: always401Fetch, oidcTokenProvider: validRefreshProvider }
    ),
    (err: unknown) =>
      err instanceof McpEmailError &&
      err.status === 401 &&
      err.code === "OIDC_SESSION_EXPIRED" &&
      /Sesi OIDC Anda telah berakhir\. Silakan logout lalu login kembali\./.test(err.message)
  );
  // Initial request + exactly 1 retry
  assert.equal(fetchCount, 2);
});

test("auto mode falls back to corporate when personal search returns 0 results", async () => {
  const toolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.method === "tools/call") {
      toolCalls.push(request.params);
      if (request.params.name === "search_emails") {
        if (request.params.arguments.mailbox === "personal") {
          return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [] }) }] });
        }
        return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [{ messageId: "corp-1" }] }) }] });
      }
      return rpcResponse({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              messageId: "corp-1",
              receivedAt: "2026-12-09T10:00:00Z",
              from: "corp@example.test",
              to: "team@example.test",
              subject: "Corporate Hit",
              body: "Found in corporate"
            })
          }
        ]
      });
    }
    throw new Error(`Unexpected method ${request.method}`);
  };

  const rows = await searchMcpEmails(baseMcpConfig, "Corporate Hit", {
    maxResults: 5,
    maxBodyChars: 1000,
    fetchImpl: fakeFetch
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].subject, "Corporate Hit");
  assert.deepEqual(toolCalls, [
    { name: "search_emails", arguments: { query: "Corporate Hit", maxResults: 5, unreadOnly: false, mailbox: "personal" } },
    { name: "search_emails", arguments: { query: "Corporate Hit", maxResults: 5, unreadOnly: false, mailbox: "corporate" } },
    { name: "read_email", arguments: { messageId: "corp-1", mailbox: "corporate" } }
  ]);
});

test("outlookService uses local app_settings.outlook_mcp_config when OIDC is disabled, and gateway + OIDC token when enabled", async () => {
  const localRawConfig = JSON.stringify({
    mcpServers: {
      mail: {
        type: "http",
        url: "http://local-only.example.test/mcp",
        headers: { Authorization: "Bearer local-db-token" }
      }
    }
  });

  const requests: Array<{ url: string; auth?: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), auth: headerValue(init?.headers, "authorization") });
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") {
      return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }, { name: "send_email" }] });
    }
    if (request.params?.name === "search_emails") {
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [] }) }] });
    }
    return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ status: "sent", messageId: "ok" }) }] });
  };

  // 1. Local mode (OIDC disabled): ignores oidcTokenProvider and gatewayUrl, uses outlook_mcp_config
  await searchConfiguredMcpEmails("Subject", 5, 1000, "corporate", {
    loadSettings: async () => ({ outlook_mcp_config: localRawConfig }),
    fetchImpl: fakeFetch,
    oidcConfig: { enabled: false, gatewayUrl: "https://gateway.example.test" },
    oidcTokenProvider: { getAccessToken: async () => "should-not-be-used" }
  });
  assert.ok(requests.length > 0);
  for (const req of requests) {
    assert.equal(req.url, "http://local-only.example.test/mcp");
    assert.equal(req.auth, "Bearer local-db-token");
  }

  // 2. OIDC mode enabled with gatewayUrl: routes to ${gatewayUrl}/mcp-email with user OIDC token even without outlook_mcp_config
  requests.length = 0;
  await sendConfiguredMcpEmail(
    { to: "user@example.test", subject: "OIDC Send", body: "Body" },
    {
      loadSettings: async () => ({}),
      fetchImpl: fakeFetch,
      oidcConfig: { enabled: true, gatewayUrl: "https://gateway.example.test/" },
      oidcTokenProvider: { getAccessToken: async () => "oidc-gateway-token" }
    }
  );
  assert.ok(requests.length > 0);
  for (const req of requests) {
    assert.equal(req.url, "https://gateway.example.test/mcp-email");
    assert.equal(req.auth, "Bearer oidc-gateway-token");
  }
});

test("throws OIDC_SESSION_REQUIRED for auto and personal modes when OIDC token is missing, but allows corporate fallback", async () => {
  const localRawConfig = JSON.stringify({
    mcpServers: {
      mail: {
        type: "http",
        url: "http://corporate-only.example.test/mcp",
        headers: { Authorization: "Bearer corporate-static-token" }
      }
    }
  });
  const missingTokenProvider: OidcTokenProvider = {
    getAccessToken: async () => null
  };
  let fetchCalled = false;
  const fakeFetch: typeof fetch = async (_input, init) => {
    fetchCalled = true;
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") {
      return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    }
    return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [] }) }] });
  };

  await assert.rejects(
    searchConfiguredMcpEmails("ZGLT0", 5, 1000, undefined, {
      loadSettings: async () => ({ outlook_mcp_config: localRawConfig }),
      fetchImpl: fakeFetch,
      oidcConfig: { enabled: true, gatewayUrl: "https://gateway.example.test" },
      oidcTokenProvider: missingTokenProvider
    }),
    (err: unknown) =>
      err instanceof McpEmailError &&
      err.status === 401 &&
      err.code === "OIDC_SESSION_REQUIRED" &&
      /logout lalu login ulang/i.test(err.message) &&
      /Company \/ Shared/i.test(err.message)
  );
  assert.equal(fetchCalled, false);

  await assert.rejects(
    searchConfiguredMcpEmails("ZGLT0", 5, 1000, "personal", {
      loadSettings: async () => ({ outlook_mcp_config: localRawConfig }),
      fetchImpl: fakeFetch,
      oidcConfig: { enabled: true, gatewayUrl: "https://gateway.example.test" },
      oidcTokenProvider: missingTokenProvider
    }),
    (err: unknown) =>
      err instanceof McpEmailError &&
      err.status === 401 &&
      err.code === "OIDC_SESSION_REQUIRED" &&
      /logout lalu login ulang/i.test(err.message)
  );
  assert.equal(fetchCalled, false);

  const corpRows = await searchConfiguredMcpEmails("ZGLT0", 5, 1000, "corporate", {
    loadSettings: async () => ({ outlook_mcp_config: localRawConfig }),
    fetchImpl: fakeFetch,
    oidcConfig: { enabled: true, gatewayUrl: "https://gateway.example.test" },
    oidcTokenProvider: missingTokenProvider
  });
  assert.deepEqual(corpRows, []);
  assert.equal(fetchCalled, true);
});
