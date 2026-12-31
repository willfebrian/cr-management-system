import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT, type JWTPayload } from "jose";
import { GATEWAY_HEADER, GATEWAY_PROBE_SUBJECT } from "../src/server/auth/mcpGatewayAuth.js";
import { config } from "../src/server/config.js";
import { hashMcpToken } from "../src/server/db/mcpRepository.js";
import { pool } from "../src/server/db/pool.js";
import { mcpRoutes } from "../src/server/routes/mcpRoutes.js";
import { MCP_TOOLS } from "../src/server/services/mcpService.js";
import { REGULAR_USER_PRESET } from "../src/shared/permissions.js";

test("MCP Gateway assertions through the HTTP endpoint", async (t) => {
  const keys = await generateKeyPair("RS256");
  const unrelated = await generateKeyPair("RS256");
  const jwk = { ...await exportJWK(keys.publicKey), kid: "gateway-key", alg: "RS256" };
  const issuer = "http://dashboard-backend:4000";
  const rawBearer = "crm_mcp_gateway_regression";
  const readTool = "issue_status_options";
  const eligibleUser = { id: 7, username: "REAL_USER", role: "USER", oidcSub: "linked-user", active: true };
  const users = [
    eligibleUser,
    { ...eligibleUser, id: 8, oidcSub: "inactive", active: false },
    { ...eligibleUser, id: 9, oidcSub: "deleted", deleted: true },
    { ...eligibleUser, id: 10, oidcSub: "duplicate" },
    { ...eligibleUser, id: 11, oidcSub: "duplicate" },
    { ...eligibleUser, id: 12, oidcSub: "no-access" }
  ];
  const audit: unknown[][] = [];
  const tokenUsage: unknown[][] = [];
  let tokenLookups = 0;
  let discoveryStatus = 503;
  let discoveredIssuer = issuer;
  let jwksStatus = 503;
  let discoveryRequests = 0;

  t.mock.method(pool, "query", async (sql: string, params: unknown[] = []) => {
    if (sql.includes("FROM app_users u")) {
      assert.match(sql, /u\.is_active = true AND u\.deleted_at IS NULL/);
      const bySubject = sql.includes("WHERE u.oidc_sub = $1");
      return {
        rows: users.filter((user) => user.active && !user.deleted &&
          (bySubject ? user.oidcSub : user.id) === params[0])
      };
    }
    if (sql.includes("FROM app_user_permissions")) {
      const permissions = params[0] === 12 ? ["issue.view"] : REGULAR_USER_PRESET;
      return { rows: permissions.map((permission_key) => ({ permission_key })) };
    }
    if (sql.includes("SELECT * FROM mcp_tokens")) {
      tokenLookups++;
      assert.equal(params[0], hashMcpToken(rawBearer));
      return {
        rows: [{
          id: 95, user_id: 7, name: "Old token", permission_mode: "read", is_active: true,
          created_at: new Date(), updated_at: new Date()
        }]
      };
    }
    if (sql.includes("UPDATE mcp_tokens")) {
      tokenUsage.push(params);
      return { rows: [] };
    }
    if (sql.includes("INSERT INTO mcp_audit_logs")) {
      audit.push(params);
      return { rows: [] };
    }
    if (sql.includes("WITH issue_rows AS")) return { rows: [{ issue_status: "open" }] };
    assert.fail(`Unexpected SQL: ${sql}`);
  });

  const app = express();
  app.use(express.json());
  app.get("/v1/auth/.well-known/openid-configuration", (_req, res) => {
    discoveryRequests++;
    res.status(discoveryStatus).json({ issuer: discoveredIssuer, jwks_uri: `${issuer}/must-not-be-used` });
  });
  app.get("/v1/auth/jwks", (_req, res) => res.status(jwksStatus).json({ keys: [jwk] }));
  app.use("/api/mcp", mcpRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  config.databaseUrl = "postgres://unused-in-test/unused";
  Object.assign(config.oidc, { enabled: true, issuer: base, gatewayServerName: "mcp-cr-management" });

  function claims(overrides: JWTPayload): JWTPayload {
    const now = Math.floor(new Date().getTime() / 1000);
    return {
      iss: issuer, aud: "mcp-cr-management-trst", sub: eligibleUser.oidcSub,
      jti: randomUUID(), iat: now, exp: now + 60, access_level: "read",
      ...overrides
    };
  }

  function sign(overrides: JWTPayload = {}, key = keys.privateKey, kid = jwk.kid) {
    return new SignJWT(claims(overrides)).setProtectedHeader({ alg: "RS256", kid }).sign(key);
  }

  async function rpc(method: string, assertion?: string, tool?: string, bearer = false) {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (assertion !== undefined) headers.set(GATEWAY_HEADER, assertion);
    if (bearer) headers.set("Authorization", `Bearer ${rawBearer}`);
    const response = await fetch(`${base}/api/mcp`, {
      method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { name: tool } })
    });
    return { status: response.status, body: response.status === 202 ? undefined : await response.json() };
  }

  const signedPing = await sign();
  config.oidc.enabled = false;
  assert.equal((await rpc("ping", signedPing, undefined, true)).status, 401);
  config.oidc.enabled = true;

  assert.equal((await rpc("ping", signedPing)).status, 503);
  discoveryStatus = 200;
  assert.equal((await rpc("ping", signedPing)).status, 503);
  jwksStatus = 200;

  const now = Math.floor(Date.now() / 1000);
  for (const invalid of [
    "",
    "malformed",
    await sign({}, unrelated.privateKey),
    await sign({}, keys.privateKey, "unknown-kid"),
    await sign({ iss: base }),
    await sign({ aud: "wrong-server" }),
    await sign({ iat: now - 80, exp: now - 20 }),
    await sign({ iat: now, exp: now + 61 }),
    await sign({ iat: now + 30, exp: now + 60 }),
    await sign({ sub: undefined }),
    await sign({ sub: "" }),
    await sign({ jti: undefined }),
    new UnsecuredJWT(claims({})).encode()
  ]) {
    assert.equal((await rpc("ping", invalid, undefined, true)).status, 401);
  }
  assert.equal(tokenLookups, 0);
  assert.equal(discoveryRequests, 2);

  const probe = await sign({ sub: GATEWAY_PROBE_SUBJECT });
  assert.equal((await rpc("initialize", probe)).status, 200);
  assert.equal((await rpc("ping", probe)).status, 200);
  assert.equal((await rpc("notifications/initialized", probe)).status, 202);

  for (const sub of ["unknown", "inactive", "deleted", "duplicate", GATEWAY_PROBE_SUBJECT]) {
    assert.deepEqual((await rpc("tools/list", await sign({ sub }))).body.result.tools, []);
    const denied = await rpc("tools/call", await sign({ sub, tool: readTool }), readTool);
    assert.equal(denied.body.result.isError, true);
    assert.match(denied.body.result.content[0].text, /Masuk ke CR Management satu kali/);
  }

  const noAccess = await sign({ sub: "no-access", tool: readTool });
  assert.equal((await rpc("initialize", noAccess)).status, 200);
  assert.deepEqual((await rpc("tools/list", noAccess)).body.result.tools, []);
  assert.match((await rpc("tools/call", noAccess, readTool)).body.result.content[0].text, /mcp\.access/);
  assert.equal((await rpc("tools/call", signedPing, readTool, true)).status, 401);
  assert.equal((await rpc("tools/call", await sign({ tool: "issue_list" }), readTool, true)).status, 401);

  const listed = (await rpc("tools/list", signedPing)).body.result.tools.map(({ name }: { name: string }) => name);
  assert.ok(listed.includes(readTool));
  for (const { name } of MCP_TOOLS.filter(({ mode }) => mode === "write")) {
    assert.ok(!listed.includes(name));
    const denied = await rpc("tools/call", await sign({ tool: name }), name);
    assert.match(denied.body.result.content[0].text, /requires a 'write' MCP token/);
  }
  const writeList = await rpc("tools/list", await sign({ access_level: "write" }));
  assert.ok(writeList.body.result.tools.some(({ name }: { name: string }) => name === "issue_create"));
  const writeTool = "cr_release";
  const deniedWrite = await rpc("tools/call", await sign({ tool: writeTool, access_level: "admin" }), writeTool);
  assert.match(deniedWrite.body.result.content[0].text, /lacks permission/);

  const success = await rpc("tools/call", await sign({ tool: readTool }), readTool);
  assert.equal(success.body.result.isError, false);
  assert.deepEqual(audit.at(-1)?.slice(0, 4), [7, "REAL_USER", null, "MCP Gateway"]);
  assert.deepEqual(audit.at(-1)?.slice(6, 11), [readTool, "read", "{}", "SUCCESS", "OK"]);
  assert.deepEqual(tokenUsage, []);

  const bearer = await rpc("tools/call", undefined, readTool, true);
  assert.equal(bearer.body.result.isError, false);
  assert.equal(tokenLookups, 1);
  assert.deepEqual(audit.at(-1)?.slice(0, 4), [7, "REAL_USER", 95, "Old token"]);
  assert.deepEqual(tokenUsage, [[95, readTool]]);

  const realNow = Date.now;
  t.mock.method(Date, "now", () => realNow() + 5 * 60_000 + 1_000);
  discoveredIssuer = "http://new-dashboard-backend:4000";
  assert.equal((await rpc("ping", await sign({ iss: discoveredIssuer }))).status, 200);
  assert.equal((await rpc("ping", await sign())).status, 401);
  assert.equal(discoveryRequests, 3);
});
