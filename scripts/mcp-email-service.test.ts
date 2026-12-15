import assert from "node:assert/strict";
import test from "node:test";
import { parseMcpEmailConfig } from "../src/server/services/mcpEmailConfig.js";
import {
  discoverMcpEmailServer,
  McpEmailError,
  searchMcpEmails,
  sendMcpEmail
} from "../src/server/services/mcpEmailService.js";

const config = parseMcpEmailConfig(JSON.stringify({
  mcpServers: {
    mail: {
      type: "http",
      url: "http://mail.example.test/mcp",
      headers: { Authorization: "Bearer test-secret" }
    }
  }
}));

function rpcResponse(result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

test("discovers required email tools without searching the mailbox", async () => {
  const methods: string[] = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    methods.push(request.method);
    if (request.method === "initialize") {
      return rpcResponse({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "mail", version: "1" } });
    }
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") {
      return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    }
    throw new Error(`Unexpected method ${request.method}`);
  };

  const result = await discoverMcpEmailServer(config, fakeFetch);

  assert.equal(result.server.name, "mail");
  assert.deepEqual(result.tools, ["search_emails", "read_email"]);
  assert.deepEqual(methods, ["initialize", "notifications/initialized", "tools/list"]);
});

test("searches by subject, reads each message, and truncates the normalized body", async () => {
  const toolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") {
      return rpcResponse({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "mail", version: "1" } });
    }
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") {
      return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    }
    if (request.method === "tools/call") {
      toolCalls.push(request.params);
      if (request.params.name === "search_emails") {
        return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [{ messageId: "uid:42", subject: "PI/PO change" }] }) }] });
      }
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({
        messageId: "uid:42",
        receivedAt: "2026-08-25T08:00:00Z",
        from: { name: "Requester One", email: "requester@example.com" },
        to: ["it@example.com"],
        subject: "PI/PO change",
        body: "123456789"
      }) }] });
    }
    throw new Error(`Unexpected method ${request.method}`);
  };

  const rows = await searchMcpEmails(config, "PI/PO change", {
    maxResults: 2,
    maxBodyChars: 5,
    fetchImpl: fakeFetch
  });

  assert.deepEqual(toolCalls, [
    { name: "search_emails", arguments: { query: "PI/PO change", maxResults: 2, unreadOnly: false, mailbox: "personal" } },
    { name: "read_email", arguments: { messageId: "uid:42", mailbox: "personal" } }
  ]);
  assert.deepEqual(rows, [{
    receivedAt: "2026-08-25T08:00:00Z",
    senderName: "Requester One",
    senderEmail: "requester@example.com",
    to: "it@example.com",
    subject: "PI/PO change",
    body: "12345"
  }]);
});

test("rejects an MCP server that does not expose the required email tools", async () => {
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "rag", version: "1" } });
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    return rpcResponse({ tools: [{ name: "rag_search" }] });
  };

  await assert.rejects(
    discoverMcpEmailServer(config, fakeFetch),
    /search_emails.*read_email/i
  );
});

test("sends one email with multiple To recipients and optional CC", async () => {
  const toolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "send_email" }] });
    toolCalls.push(request.params);
    return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ status: "sent", messageId: "message-42" }) }] });
  };

  const result = await sendMcpEmail(config, {
    to: "requester@example.test,abaper@example.test",
    cc: "sap-abap@example.test",
    subject: "Test",
    body: "Hello World"
  }, { fetchImpl: fakeFetch });

  assert.deepEqual(toolCalls, [{ name: "send_email", arguments: {
    to: "requester@example.test,abaper@example.test", cc: "sap-abap@example.test", subject: "Test", body: "Hello World"
  } }]);
  assert.deepEqual(result, { status: "sent", messageId: "message-42", to: "requester@example.test,abaper@example.test", cc: "sap-abap@example.test", subject: "Test" });
});

test("discovers legacy MCP tools when initialize is not implemented", async () => {
  const methods: string[] = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    methods.push(request.method);
    if (request.method === "initialize") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found" } }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    throw new Error(`Unexpected method ${request.method}`);
  };

  const result = await discoverMcpEmailServer(config, fakeFetch);

  assert.deepEqual(result.tools, ["search_emails", "read_email"]);
  assert.deepEqual(methods, ["initialize", "tools/list"]);
});

test("uses the MCP HTML body field when the connected send_email schema supports it", async () => {
  const toolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "send_email", inputSchema: {
      properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" }, htmlBody: { type: "string" } }
    } }] });
    toolCalls.push(request.params);
    return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ status: "sent" }) }] });
  };

  await sendMcpEmail(config, {
    to: "requester@example.test",
    subject: "Reminder",
    body: "Plain text fallback",
    bodyHtml: "<p><strong>Formatted reminder</strong></p>"
  }, { fetchImpl: fakeFetch });

  assert.deepEqual(toolCalls, [{ name: "send_email", arguments: {
    to: "requester@example.test",
    subject: "Reminder",
    body: "Plain text fallback",
    htmlBody: "<p><strong>Formatted reminder</strong></p>"
  } }]);
});

test("auto-retries search_emails once on HTTP 504 and succeeds on retry", async () => {
  const searchAttempts: string[] = [];
  let searchCount = 0;
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.params?.name === "search_emails") {
      searchCount += 1;
      searchAttempts.push(String(request.params.arguments.mailbox || ""));
      if (searchCount === 1) {
        return new Response("<html>504 Gateway Time-out</html>", { status: 504 });
      }
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [{ messageId: "uid:10" }] }) }] });
    }
    return rpcResponse({
      content: [{
        type: "text",
        text: JSON.stringify({
          messageId: "uid:10",
          receivedAt: "2026-12-15T01:41:00Z",
          from: "Requester <req@example.test>",
          to: "william@example.test",
          subject: "Enhancement Program ZGLT0",
          body: "Email body"
        })
      }]
    });
  };

  const rows = await searchMcpEmails(config, "Enhancement Program ZGLT0", {
    maxResults: 5,
    maxBodyChars: 1000,
    fetchImpl: fakeFetch,
    retryDelayMs: 0
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].subject, "Enhancement Program ZGLT0");
  assert.deepEqual(searchAttempts, ["personal", "personal"]);
});

test("auto-retries search_emails on network timeout and MCP tool timeout error", async () => {
  let networkCount = 0;
  const networkTimeoutFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.params?.name === "search_emails") {
      networkCount += 1;
      if (networkCount === 1) {
        const err = new Error("fetch failed");
        (err as any).cause = { code: "UND_ERR_HEADERS_TIMEOUT", message: "Headers Timeout Error" };
        throw err;
      }
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [] }) }] });
    }
    throw new Error(`Unexpected tool ${request.params?.name}`);
  };

  const netRows = await searchMcpEmails(config, "ZGLT0", {
    maxResults: 5,
    maxBodyChars: 1000,
    mailbox: "personal",
    fetchImpl: networkTimeoutFetch,
    retryDelayMs: 0
  });
  assert.deepEqual(netRows, []);
  assert.equal(networkCount, 2);

  let toolErrCount = 0;
  const mcpToolTimeoutFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.params?.name === "search_emails") {
      toolErrCount += 1;
      if (toolErrCount === 1) {
        return rpcResponse({ isError: true, content: [{ type: "text", text: "[Gateway Error]: Upstream timeout" }] });
      }
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [] }) }] });
    }
    throw new Error(`Unexpected tool ${request.params?.name}`);
  };

  const toolRows = await searchMcpEmails(config, "ZGLT0", {
    maxResults: 5,
    maxBodyChars: 1000,
    mailbox: "personal",
    fetchImpl: mcpToolTimeoutFetch,
    retryDelayMs: 0
  });
  assert.deepEqual(toolRows, []);
  assert.equal(toolErrCount, 2);
});

test("throws EMAIL_TIMEOUT without falling back to corporate in auto mode when retries are exhausted", async () => {
  const searchedMailboxes: string[] = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.params?.name === "search_emails") {
      searchedMailboxes.push(String(request.params.arguments.mailbox || ""));
      return new Response("Gateway Timeout", { status: 504 });
    }
    throw new Error(`Unexpected tool ${request.params?.name}`);
  };

  await assert.rejects(
    searchMcpEmails(config, "Enhancement Program ZGLT0", {
      maxResults: 5,
      maxBodyChars: 1000,
      fetchImpl: fakeFetch,
      maxTimeoutRetries: 1,
      retryDelayMs: 0
    }),
    (err: unknown) => {
      assert.ok(err instanceof McpEmailError);
      assert.equal(err.status, 504);
      assert.equal(err.code, "EMAIL_TIMEOUT");
      assert.equal(err.retryable, true);
      return true;
    }
  );
  assert.deepEqual(searchedMailboxes, ["personal", "personal"]);
});

test("executes read_email sequentially, retries once on timeout, and does not fall back to corporate on timeout", async () => {
  const events: string[] = [];
  let inFlightReads = 0;
  let maxConcurrentReads = 0;
  let secondReadCount = 0;

  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.params?.name === "search_emails") {
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [{ messageId: "m1" }, { messageId: "m2" }] }) }] });
    }
    if (request.params?.name === "read_email") {
      const id = String(request.params.arguments.messageId);
      const mailbox = String(request.params.arguments.mailbox);
      inFlightReads += 1;
      maxConcurrentReads = Math.max(maxConcurrentReads, inFlightReads);
      events.push(`start:${id}:${mailbox}`);
      try {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (id === "m2") {
          secondReadCount += 1;
          if (secondReadCount === 1) {
            return new Response("Gateway Timeout", { status: 504 });
          }
        }
        return rpcResponse({
          content: [{
            type: "text",
            text: JSON.stringify({
              messageId: id,
              receivedAt: "2026-12-15T01:41:00Z",
              from: "a@example.test",
              to: "b@example.test",
              subject: `Subject ${id}`,
              body: `Body ${id}`
            })
          }]
        });
      } finally {
        events.push(`end:${id}:${mailbox}`);
        inFlightReads -= 1;
      }
    }
    throw new Error(`Unexpected tool ${request.params?.name}`);
  };

  const rows = await searchMcpEmails(config, "ZGLT0", {
    maxResults: 5,
    maxBodyChars: 1000,
    fetchImpl: fakeFetch,
    retryDelayMs: 0
  });

  assert.equal(maxConcurrentReads, 1);
  assert.equal(rows.length, 2);
  assert.deepEqual(events, [
    "start:m1:personal",
    "end:m1:personal",
    "start:m2:personal",
    "end:m2:personal",
    "start:m2:personal",
    "end:m2:personal"
  ]);

  const persistentTimeoutFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "search_emails" }, { name: "read_email" }] });
    if (request.params?.name === "search_emails") {
      return rpcResponse({ content: [{ type: "text", text: JSON.stringify({ emails: [{ messageId: "m1" }] }) }] });
    }
    if (request.params?.name === "read_email") {
      assert.equal(request.params.arguments.mailbox, "personal");
      return new Response("Gateway Timeout", { status: 504 });
    }
    throw new Error(`Unexpected tool ${request.params?.name}`);
  };

  await assert.rejects(
    searchMcpEmails(config, "ZGLT0", {
      maxResults: 5,
      maxBodyChars: 1000,
      fetchImpl: persistentTimeoutFetch,
      retryDelayMs: 0
    }),
    (err: unknown) => err instanceof McpEmailError && err.code === "EMAIL_TIMEOUT"
  );
});

test("sendMcpEmail does not retry on HTTP 504", async () => {
  let sendAttempts = 0;
  const fakeFetch: typeof fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body || "{}"));
    if (request.method === "initialize") return rpcResponse({});
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.method === "tools/list") return rpcResponse({ tools: [{ name: "send_email" }] });
    if (request.params?.name === "send_email") {
      sendAttempts += 1;
      return new Response("Gateway Timeout", { status: 504 });
    }
    throw new Error(`Unexpected tool ${request.params?.name}`);
  };

  await assert.rejects(
    sendMcpEmail(config, { to: "user@example.test", subject: "Test", body: "Hello" }, { fetchImpl: fakeFetch }),
    (err: unknown) => err instanceof McpEmailError && err.code === "EMAIL_TIMEOUT" && err.status === 504
  );
  assert.equal(sendAttempts, 1);
});
