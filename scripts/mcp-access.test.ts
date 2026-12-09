import assert from "node:assert/strict";
import test from "node:test";
import type { AuthUser } from "../src/server/auth/authService.js";
import {
  buildMcpTokenPrefix,
  decryptMcpToken,
  encryptMcpToken,
  generateRawMcpToken,
  hashMcpToken
} from "../src/server/db/mcpRepository.js";
import {
  canUserWriteMcp,
  executeMcpTool,
  getAvailableMcpTools,
  McpPermissionError,
  resolveUserCrModuleScope
} from "../src/server/services/mcpService.js";
import { REGULAR_USER_PRESET } from "../src/shared/permissions.js";

function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 10,
    username: "TRST-BUDI",
    role: "USER",
    mustChangePassword: false,
    isReminder: false,
    permissions: [...REGULAR_USER_PRESET],
    oidcSub: "sub-budi-123",
    oidcModules: ["ABAP"],
    ...overrides
  };
}

test("MCP token generation, hashing, and AES-256-GCM round-trip", () => {
  const raw = generateRawMcpToken();
  assert.ok(raw.startsWith("crm_mcp_"));
  const prefix = buildMcpTokenPrefix(raw);
  assert.ok(prefix.includes("..."));
  const hash1 = hashMcpToken(raw);
  const hash2 = hashMcpToken(raw);
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);

  const enc = encryptMcpToken(raw);
  assert.ok(enc.startsWith("v1:"));
  assert.equal(decryptMcpToken(enc), raw);
  assert.equal(decryptMcpToken("invalid"), null);
});

test("MCP Double-Lock: read token hides and blocks write tools", async () => {
  const user = makeUser();
  const readTools = getAvailableMcpTools(user, "read");
  assert.ok(readTools.some((t) => t.name === "issue_list"));
  assert.ok(readTools.some((t) => t.name === "email_search"));
  assert.ok(readTools.some((t) => t.name === "glpi_search"));
  assert.ok(readTools.some((t) => t.name === "ai_get_instructions"));
  assert.ok(readTools.some((t) => t.name === "issue_ai_generate"));
  assert.ok(!readTools.some((t) => t.name === "issue_create"));
  assert.ok(!readTools.some((t) => t.name === "issue_ai_fill"));

  await assert.rejects(
    () => executeMcpTool({ user, tokenMode: "read" }, "issue_create", { issueName: "Test" }),
    McpPermissionError
  );
});

test("MCP Double-Lock: USER with write token cannot access locked SAP transport tools", async () => {
  const user = makeUser();
  assert.equal(canUserWriteMcp(user), true);
  const writeTools = getAvailableMcpTools(user, "write");
  assert.ok(writeTools.some((t) => t.name === "issue_create"));
  assert.ok(writeTools.some((t) => t.name === "issue_update"));
  assert.ok(writeTools.some((t) => t.name === "issue_ai_fill"));
  assert.ok(!writeTools.some((t) => t.name === "cr_create"));
  assert.ok(!writeTools.some((t) => t.name === "cr_release"));
  assert.ok(!writeTools.some((t) => t.name === "cr_sync"));

  await assert.rejects(
    () => executeMcpTool({ user, tokenMode: "write" }, "cr_create", { confirm_create: true }),
    McpPermissionError
  );
});

test("MCP Double-Lock: user without mcp.access gets zero tools", async () => {
  const user = makeUser({ permissions: ["issue.view", "dashboard.view"] });
  assert.equal(canUserWriteMcp(user), false);
  assert.equal(getAvailableMcpTools(user, "read").length, 0);
  await assert.rejects(
    () => executeMcpTool({ user, tokenMode: "read" }, "issue_list", {}),
    McpPermissionError
  );
});

test("MCP module scoping: ADMIN is unscoped, USER is scoped to oidcModules", () => {
  const admin = makeUser({ role: "ADMIN", oidcModules: ["ABAP"] });
  const regular = makeUser({ role: "USER", oidcModules: ["pp", "qm"] });
  assert.equal(resolveUserCrModuleScope(admin), undefined);
  assert.deepEqual(resolveUserCrModuleScope(regular), ["PP", "QM"]);
});

test("MCP project tools: options available in read mode and project_delete blocks non-ADMIN", async () => {
  const user = makeUser({
    permissions: [...REGULAR_USER_PRESET, "project.cancel_delete"]
  });
  const readTools = getAvailableMcpTools(user, "read");
  assert.ok(readTools.some((t) => t.name === "project_issue_options"));
  assert.ok(readTools.some((t) => t.name === "project_owner_options"));

  await assert.rejects(
    () => executeMcpTool({ user, tokenMode: "write" }, "project_delete", { projectId: 1, confirm_delete: true }),
    McpPermissionError
  );
});
