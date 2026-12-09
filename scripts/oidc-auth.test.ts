import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  authenticateOidc,
  changeOidcPassword,
  createOidcTokenProvider,
  getValidOidcAccessToken,
  isAuthorizedAbapUser,
  logoutOidc,
  OidcPasswordChangeError,
  OidcUnavailableError,
  syncOidcUser,
  type OidcPrincipal
} from "../src/server/auth/oidcService.js";
import { ADMIN_PRESET, normalizePermissions, REGULAR_USER_PRESET } from "../src/shared/permissions.js";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function makePrincipal(overrides: Partial<OidcPrincipal> = {}): OidcPrincipal {
  return {
    sub: "u-123",
    username: "ABAPDEV1",
    displayName: "ABAP Dev One",
    email: "abapdev1@example.com",
    department: "IT",
    departments: ["IT"],
    positions: [{ name: "STAFF SAP ABAP" }],
    roles: ["user"],
    oidcPosition: "STAFF SAP ABAP",
    accessToken: "access-1",
    refreshToken: "refresh-1",
    expiresAt: new Date(Date.now() + 900_000),
    mustChangePassword: false,
    ...overrides
  };
}

test("isAuthorizedAbapUser maps TRSTDEV/SUPERADMIN, SUPER ADMIN, SPV SAP ABAP, ABAP, and non-ABAP", () => {
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "TRSTDEV", positions: [], roles: [], oidcPosition: "" })),
    { allowed: true, role: "ADMIN", position: "SAP ABAP SUPER ADMIN" }
  );
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "SUPERADMIN", positions: [], roles: [], oidcPosition: "" })),
    { allowed: true, role: "ADMIN", position: "SAP ABAP SUPER ADMIN" }
  );
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "ALICE", positions: [{ name: "SAP ABAP SUPER ADMIN" }] })),
    { allowed: true, role: "ADMIN", position: "SAP ABAP SUPER ADMIN" }
  );
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "BOB", positions: [{ name: "SPV SAP ABAP" }] })),
    { allowed: true, role: "ADMIN", position: "SPV SAP ABAP" }
  );
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "CHARLIE", positions: [{ name: "STAFF SAP ABAP" }] })),
    { allowed: true, role: "USER", position: "STAFF SAP ABAP" }
  );
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "DAVE", positions: [{ name: "STAFF NON SAP" }], roles: ["superadmin"] })),
    { allowed: true, role: "USER", position: "STAFF NON SAP" }
  );
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "EVE", positions: [{ name: "NON-SAP SUPER ADMIN" }], roles: ["superadmin"] })),
    { allowed: true, role: "USER", position: "NON-SAP SUPER ADMIN" }
  );
  assert.deepEqual(
    isAuthorizedAbapUser(makePrincipal({ username: "FRANK", positions: [{ name: "STAFF SAP MM" }], roles: [] })),
    { allowed: true, role: "USER", position: "STAFF SAP MM" }
  );
});

test("authenticateOidc extracts Set-Cookie refreshToken and retries once without clientCode on 400/401", async () => {
  const calls: Array<{ url: string; body: any }> = [];
  const jwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 600 });

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "{}"));
    calls.push({ url: String(input), body });
    if (calls.length === 1) {
      return new Response(JSON.stringify({ message: "Unknown clientCode" }), { status: 400 });
    }
    const headers = new Headers({
      "Content-Type": "application/json",
      "Set-Cookie": "refresh_token=cookie-rt-123; Path=/; HttpOnly"
    });
    return new Response(
      JSON.stringify({
        accessToken: jwt,
        user: {
          id: "sub-99",
          username: "dev1",
          displayName: "Dev One",
          email: "dev1@corp.local",
          department: { name: "IT SAP" },
          positions: [{ name: "STAFF SAP ABAP" }],
          roles: ["developer"],
          mustChangePassword: true
        }
      }),
      { status: 200, headers }
    );
  }) as typeof fetch;

  const principal = await authenticateOidc("dev1", "secret", {
    fetchFn: mockFetch,
    issuer: "https://oidc.example.com/",
    clientId: "cr-management"
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.clientCode, "cr-management");
  assert.equal("clientCode" in calls[1].body, false);
  assert.ok(principal);
  assert.equal(principal.sub, "sub-99");
  assert.equal(principal.refreshToken, "cookie-rt-123");
  assert.equal(principal.department, "IT SAP");
  assert.equal(principal.mustChangePassword, true);
});

test("authenticateOidc returns null on 401 and throws OidcUnavailableError on 5xx/network", async () => {
  const mock401 = (async () => new Response(null, { status: 401 })) as typeof fetch;
  const res401 = await authenticateOidc("u", "p", { fetchFn: mock401, issuer: "https://oidc.example.com", clientId: "" });
  assert.equal(res401, null);

  const mock503 = (async () => new Response(null, { status: 503 })) as typeof fetch;
  await assert.rejects(
    () => authenticateOidc("u", "p", { fetchFn: mock503, issuer: "https://oidc.example.com", clientId: "" }),
    OidcUnavailableError
  );

  const mockNetErr = (async () => {
    throw new Error("ECONNREFUSED");
  }) as typeof fetch;
  await assert.rejects(
    () => authenticateOidc("u", "p", { fetchFn: mockNetErr, issuer: "https://oidc.example.com", clientId: "" }),
    OidcUnavailableError
  );
});

test("syncOidcUser assigns preset permissions only for newly created users", async () => {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  let userExists = false;

  const fakePool = {
    connect: async () => ({
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.includes("SELECT id, username, role, is_active, deleted_at")) {
          return {
            rows: userExists
              ? [{ id: 42, username: "ABAPDEV1", role: "USER", is_active: true, deleted_at: null }]
              : []
          };
        }
        if (sql.includes("INSERT INTO app_users") || sql.includes("UPDATE app_users")) {
          return {
            rows: [
              {
                id: 42,
                username: "ABAPDEV1",
                role: params[1],
                is_active: true,
                must_change_password: false,
                last_login_at: null,
                display_name: "ABAP Dev One",
                oidc_position: "STAFF SAP ABAP",
                email: "abapdev1@example.com",
                department: "IT",
                auth_source: "oidc"
              }
            ]
          };
        }
        if (sql.includes("isReminder")) {
          return { rows: [{ isReminder: false }] };
        }
        if (sql.includes("SELECT permission_key FROM app_user_permissions")) {
          const insertPermQuery = queries.find((q) => q.sql.includes("INSERT INTO app_user_permissions"));
          const keys = Array.isArray(insertPermQuery?.params?.[1]) ? insertPermQuery.params[1] : REGULAR_USER_PRESET;
          return { rows: keys.map((k: string) => ({ permission_key: k })) };
        }
        return { rows: [] };
      },
      release: () => {}
    })
  } as any;

  // First sync: new user -> should insert permissions
  userExists = false;
  const created = await syncOidcUser(makePrincipal(), "USER", { dbPool: fakePool });
  assert.equal(created.id, 42);
  assert.equal(created.authSource, "oidc");
  assert.ok(queries.some((q) => q.sql.includes("INSERT INTO app_user_permissions")));
  assert.deepEqual(created.permissions, REGULAR_USER_PRESET);

  // Second sync: existing user -> must NOT replace all permissions; syncs ADMIN transport perms
  queries.length = 0;
  userExists = true;
  const updated = await syncOidcUser(makePrincipal(), "ADMIN", { dbPool: fakePool });
  assert.equal(updated.role, "ADMIN");
  assert.equal(queries.some((q) => q.sql.includes("DELETE FROM app_user_permissions")), false);
  assert.ok(queries.some((q) => q.sql.includes("transport.create") && q.sql.includes("transport.release")));

  // Third sync: USER role strips locked/admin-only permissions
  queries.length = 0;
  await syncOidcUser(makePrincipal(), "USER", { dbPool: fakePool });
  assert.ok(queries.some((q) => q.sql.includes("DELETE FROM app_user_permissions")));
  assert.ok(ADMIN_PRESET.length > REGULAR_USER_PRESET.length);
});

test("syncOidcUser auto-links app_users.person_id by email when unlinked and skips when already linked", async () => {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  let currentPersonId: number | null = null;

  const fakePool = {
    connect: async () => ({
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.includes("FROM app_users") && sql.includes("WHERE username")) {
          return { rows: [{ id: 10, username: "ABAPDEV1", role: "USER", is_active: true, deleted_at: null }] };
        }
        if (sql.includes("UPDATE app_users") && sql.includes("SET role =")) {
          return {
            rows: [{
              id: 10,
              username: "ABAPDEV1",
              role: "USER",
              is_active: true,
              must_change_password: false,
              last_login_at: null,
              display_name: "ABAP Dev One",
              oidc_position: "STAFF SAP ABAP",
              email: "abapdev1@example.com",
              department: "IT",
              auth_source: "oidc",
              oidc_modules: [],
              person_id: currentPersonId
            }]
          };
        }
        if (sql.includes("FROM issue_people p")) {
          return { rows: [{ id: 77 }] };
        }
        if (sql.includes("UPDATE app_users") && sql.includes("SET person_id = $1")) {
          currentPersonId = Number(params[0]);
          return { rows: [] };
        }
        if (sql.includes("SELECT coalesce(p.is_reminder")) {
          return { rows: [{ isReminder: currentPersonId === 77 }] };
        }
        if (sql.includes("FROM app_user_permissions")) {
          return { rows: [{ permission_key: "dashboard.view" }] };
        }
        return { rows: [] };
      },
      release: () => {}
    })
  } as any;

  const first = await syncOidcUser(makePrincipal(), "USER", { dbPool: fakePool });
  assert.equal(currentPersonId, 77);
  assert.equal(first.isReminder, true);
  assert.ok(queries.some((q) => q.sql.includes("SET person_id = $1")));

  queries.length = 0;
  await syncOidcUser(makePrincipal(), "USER", { dbPool: fakePool });
  assert.equal(queries.some((q) => q.sql.includes("FROM issue_people p")), false);
});

test("getValidOidcAccessToken refreshes proactively with single-flight lock and persists new tokens", async () => {
  let dbAccess = "old-access";
  let dbRefresh = "old-refresh";
  let dbExpiresAt = new Date(Date.now() + 10_000); // < 60s -> triggers refresh
  let refreshCalls = 0;
  const newJwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 900 });

  const mockQuery = async (sql: string, params: unknown[]) => {
    if (sql.includes("SELECT s.oidc_access_token")) {
      return {
        rows: [
          {
            oidc_access_token: dbAccess,
            oidc_refresh_token: dbRefresh,
            oidc_expires_at: dbExpiresAt
          }
        ]
      };
    }
    if (sql.includes("UPDATE app_user_sessions") && sql.includes("oidc_access_token = $1")) {
      dbAccess = String(params[0]);
      dbRefresh = String(params[1]);
      dbExpiresAt = params[2] as Date;
    }
    return { rows: [] };
  };

  const mockFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    refreshCalls += 1;
    const headers = init?.headers as Record<string, string>;
    assert.equal(headers.Cookie, "refresh_token=old-refresh");
    const body = JSON.parse(String(init?.body || "{}"));
    assert.equal(body.refreshToken, "old-refresh");
    assert.equal(body.refresh_token, "old-refresh");
    return new Response(
      JSON.stringify({ accessToken: newJwt, refreshToken: "new-refresh-2" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  const [t1, t2] = await Promise.all([
    getValidOidcAccessToken("session-abc", {}, { fetchFn: mockFetch, issuer: "https://oidc.example.com", query: mockQuery }),
    getValidOidcAccessToken("session-abc", {}, { fetchFn: mockFetch, issuer: "https://oidc.example.com", query: mockQuery })
  ]);

  assert.equal(refreshCalls, 1);
  assert.equal(t1, newJwt);
  assert.equal(t2, newJwt);
  assert.equal(dbRefresh, "new-refresh-2");

  // Subsequent call should use cached token without calling fetch
  const t3 = await getValidOidcAccessToken("session-abc", {}, { fetchFn: mockFetch, issuer: "https://oidc.example.com", query: mockQuery });
  assert.equal(t3, newJwt);
  assert.equal(refreshCalls, 1);

  const provider = createOidcTokenProvider("session-abc");
  assert.equal(typeof provider.getAccessToken, "function");
});

test("changeOidcPassword and logoutOidc call Central OIDC endpoints", async () => {
  const endpoints: string[] = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    endpoints.push(url);
    if (url.endsWith("/v1/auth/login")) {
      return new Response(JSON.stringify({ accessToken: "temp-token" }), { status: 200 });
    }
    if (url.endsWith("/v1/auth/change-password")) {
      const auth = (init?.headers as Record<string, string>).Authorization;
      assert.equal(auth, "Bearer temp-token");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.endsWith("/v1/auth/logout")) {
      return new Response(null, { status: 200 });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;

  await changeOidcPassword("dev1", "oldpass123", "newpass123", {
    fetchFn: mockFetch,
    issuer: "https://oidc.example.com",
    clientId: ""
  });
  assert.deepEqual(endpoints, [
    "https://oidc.example.com/v1/auth/login",
    "https://oidc.example.com/v1/auth/change-password"
  ]);

  const badLoginFetch = (async () => new Response(null, { status: 401 })) as typeof fetch;
  await assert.rejects(
    () =>
      changeOidcPassword("dev1", "wrong", "newpass123", {
        fetchFn: badLoginFetch,
        issuer: "https://oidc.example.com",
        clientId: ""
      }),
    OidcPasswordChangeError
  );

  await logoutOidc("session-xyz", {
    fetchFn: mockFetch,
    issuer: "https://oidc.example.com",
    query: async () => ({ rows: [{ oidc_access_token: "at", oidc_refresh_token: "rt" }] })
  });
  assert.ok(endpoints.includes("https://oidc.example.com/v1/auth/logout"));
});

test("OIDC migration and schema.sql use ADD COLUMN IF NOT EXISTS with no hardcoded schema names", async () => {
  const [migration, schema] = await Promise.all([
    readFile(new URL("../database/migrations/20261209_oidc_auth.sql", import.meta.url), "utf8"),
    readFile(new URL("../database/schema.sql", import.meta.url), "utf8")
  ]);

  for (const sql of [migration, schema]) {
    for (const col of [
      "oidc_sub",
      "oidc_position",
      "display_name",
      "email",
      "department",
      "auth_source",
      "oidc_access_token",
      "oidc_refresh_token",
      "oidc_expires_at"
    ]) {
      assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS\\s+${col}\\b`, "i"));
    }
    assert.doesNotMatch(sql, /\bcr_management\./i);
    assert.doesNotMatch(sql, /\bpublic\./i);
  }
});
