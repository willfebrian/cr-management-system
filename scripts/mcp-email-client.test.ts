import assert from "node:assert/strict";
import test from "node:test";
import { searchOutlookEmail } from "../src/client/api.js";

test("Fetch Email uses only the authenticated MCP-backed application endpoint", async () => {
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return new Response(JSON.stringify({ rows: [] }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  try {
    await searchOutlookEmail("PI/PO change", 2, 15000);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(urls, ["/api/outlook/search-email?q=PI%2FPO+change&limit=2&maxChars=15000"]);
});

test("retries once on raw proxy 504/524 HTML timeout and fires onRetry", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const retryAttempts: number[] = [];
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response("<html>524 A timeout occurred</html>", {
        status: 524,
        headers: { "content-type": "text/html" }
      });
    }
    return new Response(JSON.stringify({
      rows: [{
        receivedAt: "2026-12-15T01:41:00Z",
        senderName: "Sender",
        senderEmail: "sender@example.test",
        to: "william@example.test",
        subject: "ZGLT0",
        body: "Recovered on retry"
      }]
    }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  try {
    const res = await searchOutlookEmail("ZGLT0", 5, 15000, undefined, {
      onRetry: (attempt) => retryAttempts.push(attempt),
      retryDelayMs: 0
    });
    assert.equal(calls, 2);
    assert.deepEqual(retryAttempts, [1]);
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].body, "Recovered on retry");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("does not retry when server already returned JSON EMAIL_TIMEOUT", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const retryAttempts: number[] = [];
  const serverMessage = "Server email lambat merespons. Silakan coba lagi sebentar.";
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      ok: false,
      code: "EMAIL_TIMEOUT",
      retryable: true,
      message: serverMessage
    }), {
      status: 504,
      headers: { "content-type": "application/json" }
    });
  };

  try {
    await assert.rejects(
      searchOutlookEmail("ZGLT0", 5, 15000, undefined, {
        onRetry: (attempt) => retryAttempts.push(attempt),
        retryDelayMs: 0
      }),
      (err: unknown) => err instanceof Error && err.message === serverMessage
    );
    assert.equal(calls, 1);
    assert.deepEqual(retryAttempts, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("throws friendly timeout message when proxy 504 persists after retry", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("<html>504 Gateway Time-out</html>", {
      status: 504,
      headers: { "content-type": "text/html" }
    });
  };

  try {
    await assert.rejects(
      searchOutlookEmail("ZGLT0", 5, 15000, undefined, { retryDelayMs: 0 }),
      (err: unknown) =>
        err instanceof Error &&
        err.message === "Server email lambat merespons. Silakan coba lagi sebentar." &&
        !/Request failed: 504/.test(err.message)
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
