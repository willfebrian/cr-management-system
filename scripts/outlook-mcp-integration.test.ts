import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { createOutlookRoutes } from "../src/server/routes/outlookRoutes.js";
import { McpEmailError, EMAIL_TIMEOUT_MESSAGE } from "../src/server/services/mcpEmailService.js";
import {
  OIDC_SESSION_REQUIRED_AUTO_MESSAGE,
  searchConfiguredMcpEmails,
  sendConfiguredMcpEmail,
  testConfiguredMcpEmail
} from "../src/server/services/outlookService.js";

const rawConfig = JSON.stringify({
  mcpServers: {
    mail: { type: "http", url: "http://mail.example.test/mcp", headers: { Authorization: "Bearer test" } }
  }
});

function rpcResponse(result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
    headers: { "content-type": "application/json" }
  });
}

function emailFetch(): typeof fetch {
  return async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "mail", version: "1" } });
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.params.name === "search_emails") {
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify([{ messageId: "uid:1" }]) }] });
    }
    return rpcResponse({ content: [{ type: "text", text: JSON.stringify({
      messageId: "uid:1", receivedAt: "2026-08-26", senderName: "A", senderEmail: "a@example.com",
      to: "it@example.com", subject: "Target subject", body: "abcdef"
    }) }] });
  };
}

test("uses stored MCP and limit settings for Outlook email extraction", async () => {
  const rows = await searchConfiguredMcpEmails("Target subject", undefined, undefined, {
    loadSettings: async () => ({
      outlook_mcp_config: rawConfig,
      outlook_max_email_count: "2",
      outlook_max_body_chars: "4"
    }),
    fetchImpl: emailFetch()
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].body, "abcd");
});

test("connection testing discovers tools without requiring saved configuration", async () => {
  const result = await testConfiguredMcpEmail(rawConfig, emailFetch());

  assert.deepEqual(result, {
    ok: true,
    serverName: "mail",
    tools: ["search_emails", "read_email"]
  });
});

test("reports a missing MCP Email configuration", async () => {
  await assert.rejects(
    searchConfiguredMcpEmails("Target subject", 2, 1000, {
      loadSettings: async () => ({}),
      fetchImpl: emailFetch()
    }),
    /MCP Email is not configured/i
  );
});

test("uses the configured MCP Email server to send a reminder", async () => {
  const result = await sendConfiguredMcpEmail({ to: "requester@example.test", subject: "Reminder", body: "Outstanding" }, {
    loadSettings: async () => ({ outlook_mcp_config: rawConfig }),
    fetchImpl: async (_input, init) => {
      const request = JSON.parse(String(init?.body || "{}"));
      if (request.method === "initialize") return rpcResponse({});
      if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "send_email" }] });
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ status: "sent", messageId: "message-99" }) }] });
    }
  });
  assert.equal(result.messageId, "message-99");
});

test("outlookRoutes sets Cache-Control: no-store and maps McpEmailError to HTTP status and JSON", async () => {
  let mode: "ok" | "oidc" | "timeout" = "ok";
  const app = express();
  app.use((req, _res, next) => {
    (req as any).authUser = { id: 1, username: "TRST-WILLIAM", role: "USER", permissions: ["issue.view"] };
    (req as any).authToken = "session-token";
    next();
  });
  app.use(
    "/api/outlook",
    createOutlookRoutes({
      searchOutlookEmails: async () => {
        if (mode === "oidc") {
          throw new McpEmailError(OIDC_SESSION_REQUIRED_AUTO_MESSAGE, {
            status: 401,
            code: "OIDC_SESSION_REQUIRED"
          });
        }
        if (mode === "timeout") {
          throw new McpEmailError(EMAIL_TIMEOUT_MESSAGE, {
            status: 504,
            code: "EMAIL_TIMEOUT",
            retryable: true
          });
        }
        return [];
      }
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const okResp = await fetch(`${baseUrl}/api/outlook/search-email?q=ZGLT0`);
    assert.equal(okResp.status, 200);
    assert.equal(okResp.headers.get("cache-control"), "no-store");

    mode = "oidc";
    const oidcResp = await fetch(`${baseUrl}/api/outlook/search-email?q=ZGLT0`);
    assert.equal(oidcResp.status, 401);
    assert.equal(oidcResp.headers.get("cache-control"), "no-store");
    assert.deepEqual(await oidcResp.json(), {
      ok: false,
      code: "OIDC_SESSION_REQUIRED",
      retryable: false,
      message: OIDC_SESSION_REQUIRED_AUTO_MESSAGE
    });

    mode = "timeout";
    const timeoutResp = await fetch(`${baseUrl}/api/outlook/search-email?q=ZGLT0`);
    assert.equal(timeoutResp.status, 504);
    assert.equal(timeoutResp.headers.get("cache-control"), "no-store");
    assert.deepEqual(await timeoutResp.json(), {
      ok: false,
      code: "EMAIL_TIMEOUT",
      retryable: true,
      message: EMAIL_TIMEOUT_MESSAGE
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
