import assert from "node:assert/strict";
import test from "node:test";
import {
  ADMIN_PRESET,
  REGULAR_USER_PRESET,
  SPV_ABAP_PERMISSIONS,
  USER_ROLE_LOCKED_PERMISSIONS,
  hasPermission,
  normalizePermissions
} from "../src/shared/permissions";

test("presetsOmitTransportMutations", () => {
  for (const preset of [ADMIN_PRESET, REGULAR_USER_PRESET]) {
    assert.equal(preset.includes("transport.create"), false);
    assert.equal(preset.includes("transport.release"), false);
  }
});

test("referencePresetsMatchRole", () => {
  assert.equal(REGULAR_USER_PRESET.includes("issue.helpdesk_references"), true);
  assert.equal(ADMIN_PRESET.includes("issue.helpdesk_references"), true);
  assert.equal(REGULAR_USER_PRESET.includes("issue.cr_references"), false);
  assert.equal(REGULAR_USER_PRESET.includes("issue.glpi_references"), false);
  assert.equal(ADMIN_PRESET.includes("issue.cr_references"), true);
  assert.equal(ADMIN_PRESET.includes("issue.glpi_references"), true);
});

test("issueOutputGrantsAreIndependent", () => {
  const keys = normalizePermissions(["issue.generate_email"], "USER");
  assert.equal(hasPermission(keys, "issue.generate_email"), true);
  assert.equal(hasPermission(keys, "issue.generate_glpi_template"), false);
  assert.equal(hasPermission(keys, "issue.reminder"), false);
  const glpiKeys = normalizePermissions(["issue.create_glpi_ticket"], "USER");
  assert.equal(hasPermission(glpiKeys, "issue.generate_glpi_template"), true);
});

test("dependentIssueActionAddsView", () => {
  assert.deepEqual(normalizePermissions(["issue.edit"], "USER"), ["issue.view", "issue.edit"]);
});

test("transportActionsAreIndependent", () => {
  const keys = normalizePermissions(["transport.create"], "USER");
  assert.equal(hasPermission(keys, "transport.create"), true);
  assert.equal(hasPermission(keys, "transport.release"), false);
  assert.equal(hasPermission(keys, "transport.view"), false);
});

test("userCannotHoldManagementGrant", () => {
  assert.throws(() => normalizePermissions(["users.manage"], "USER"));
  assert.throws(() => normalizePermissions(["users.view"], "USER"));
  assert.throws(() => normalizePermissions(["master_data.modules"], "USER"));
});

test("nonAdminCanHoldReferenceAndSpvGrants", () => {
  assert.deepEqual(normalizePermissions(["issue.cr_references"], "USER"), ["issue.view", "issue.cr_references"]);
  assert.deepEqual(normalizePermissions(["issue.glpi_references"], "USER"), ["issue.view", "issue.glpi_references"]);
  assert.deepEqual(SPV_ABAP_PERMISSIONS, [
    "transport.create",
    "transport.release",
    "issue.cr_references",
    "issue.glpi_references"
  ]);
  assert.equal(USER_ROLE_LOCKED_PERMISSIONS.includes("transport.create"), false);
  assert.equal(USER_ROLE_LOCKED_PERMISSIONS.includes("transport.release"), false);
});

test("unknownPermissionIsRejected", () => {
  assert.throws(() => normalizePermissions(["issue.unknown"], "ADMIN"));
});

test("regular baseline omits email and ticket actions", () => {
  assert.equal(REGULAR_USER_PRESET.length, 17);
  assert.equal(REGULAR_USER_PRESET.includes("mcp.access"), true);
  for (const key of ["issue.generate_email", "issue.generate_glpi_template", "issue.create_glpi_ticket", "issue.reminder"] as const) {
    assert.equal(REGULAR_USER_PRESET.includes(key), false);
  }
});
