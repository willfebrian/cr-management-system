import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { extractUserModuleCodes } from "../src/server/auth/oidcService.js";
import { nextIssueNo, normalizeCounterModuleCode } from "../src/server/db/issueRepository.js";

test("extractUserModuleCodes detects single and multiple modules from OIDC positions and org_units", () => {
  const known = ["ABAP", "BASIS", "FICO", "HCM", "MM", "PM", "PP", "QM", "SD", "WM", "OLAP", "IT-INVENTORY"];

  assert.deepEqual(extractUserModuleCodes(["STAFF SAP ABAP"], known), ["ABAP"]);
  assert.deepEqual(
    extractUserModuleCodes(["STAFF SAP ABAP", "SAP PP", "SAP-QM", "STAFF SAP QM"], known),
    ["ABAP", "PP", "QM"]
  );
  assert.deepEqual(extractUserModuleCodes(["STAFF IT-INVENTORY"], known), ["IT-INVENTORY"]);
  assert.deepEqual(extractUserModuleCodes(["STAFF NON SAP"], known), []);
});

test("nextIssueNo scopes counter queries by counter_module_code", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const fakeClient = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      const mod = params[2];
      return { rows: [{ max_issue_no: mod === "ABAP" ? 26065 : 26000 }] };
    }
  } as any;

  assert.equal(normalizeCounterModuleCode(" pp "), "PP");
  assert.equal(normalizeCounterModuleCode(""), "ABAP");
  assert.equal(await nextIssueNo(fakeClient, "abap"), 26066);
  assert.equal(await nextIssueNo(fakeClient, "pp"), 26001);
  assert.match(calls[0].sql, /counter_module_code = \$3/);
  assert.equal(calls[0].params[2], "ABAP");
  assert.equal(calls[1].params[2], "PP");
});

test("issue module counter migration is idempotent and has no hardcoded schema names", async () => {
  const migration = await readFile(
    new URL("../database/migrations/20261209_issue_module_counter.sql", import.meta.url),
    "utf8"
  );
  assert.match(migration, /ADD COLUMN IF NOT EXISTS oidc_modules/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS counter_module_code/);
  assert.match(migration, /SET counter_module_code = 'ABAP'/);
  assert.match(migration, /issue_headers_counter_module_issue_no_sub_key/);
  assert.doesNotMatch(migration, /\b(cr_management|public)\./i);
});
