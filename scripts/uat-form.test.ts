import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { extractRunText, readZipEntries } from "../src/server/templates/crTransportTemplateService.js";
import { buildUatValues, renderUatDocument } from "../src/server/templates/uatFormService.js";
import { DOCX_TEMPLATE_KINDS } from "../src/shared/docxTemplateTypes.js";
import type { CrDetail, IssueDetail } from "../src/shared/types.js";

const person = (role: string, full_name: string) => ({ role, full_name });
const detail = (participants: Array<{ role: string; full_name: string }>, issue = {}) => ({
  issue: { id: 1, issue_key: "PP-26001-01", issue_name: "Update ZLABEL & <HU>", modules: [{ code: "PP", name: "Production Planning" }], ...issue },
  crLinks: [{ trkorr: "TRDK900001", is_primary: true }], glpi: [{ ticket_number: 77, is_primary: true }],
  participants, qaTimeline: { qa_tested_date: "2026-12-05" }
}) as unknown as IssueDetail;
const cr = { request: null, objects: [
  { object_type: "TRAN", object_name: "ZLABEL" }, { object_type: "TRAN", object_name: "ZLABEL" }, { object_type: "PROG", object_name: "ZREPORT" }
] } as unknown as CrDetail;
const template = () => fs.readFileSync(new URL("../templates/uat/uat.docx", import.meta.url));
const xmlOf = (docx: Buffer) => readZipEntries(docx).find((entry) => entry.name === "word/document.xml")!.data.toString("utf8");

test("IT names fill Prepared by, business names fill Approved by, without repeating anyone", () => {
  const values = buildUatValues(detail([
    person("abaper", "Dev One"), person("dev_evaluator", "Eva"), person("qa_evaluator", "EVA"),
    person("requester", "Key User"), person("dev_tester", "Dev One"), person("qa_tester", "Tester")
  ]), cr);
  assert.deepEqual([1, 2, 3].map((n) => [values[`[Prepared By ${n}]`], values[`[Prepared Team ${n}]`]]), [["Dev One", "SAP ABAP"], ["Eva", "SAP PP"], ["", ""]]);
  assert.deepEqual([1, 2, 3, 4].map((n) => values[`[Approved By ${n}]`]), ["Key User", "Tester", "", ""]);
  assert.equal(values["[Transaction Code]"], "ZLABEL");
  assert.equal(values["[QA Tested Date (DD.MM.YYYY)]"], "05.12.2026");
});

test("the default form has every placeholder filled and keeps special characters valid", () => {
  const values = buildUatValues(detail([person("abaper", "Dev One")]), cr);
  const xml = xmlOf(renderUatDocument(template(), values));
  assert.doesNotMatch(extractRunText(xml), /\[[A-Z][^\]]*\]/);
  assert.match(xml, /Update ZLABEL &amp; &lt;HU&gt;/);
  assert.match(extractRunText(xml), /TRDK900001/);
});

test("an Issue without CR or people still produces a blank form", () => {
  const empty = { ...detail([], { modules: [] }), crLinks: [], glpi: [], qaTimeline: null } as unknown as IssueDetail;
  assert.doesNotMatch(extractRunText(xmlOf(renderUatDocument(template(), buildUatValues(empty, null)))), /\[[A-Z][^\]]*\]|undefined|null/);
});

test("the default form carries no password field", () => {
  assert.doesNotMatch(extractRunText(xmlOf(template())), /password/i);
});

test("database checks accept every template kind in schema and migration", () => {
  for (const file of ["../database/schema.sql", "../database/migrations/20261229_uat_form_template.sql"]) {
    const sql = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    const checks = [...sql.matchAll(/ADD CONSTRAINT docx_template_(?:versions|assignments)_kind_check\s+CHECK \(kind IN \(([^)]*)\)/g)];
    assert.equal(checks.length, 2);
    for (const [, kinds] of checks) assert.deepEqual(kinds.replace(/'/g, "").split(","), [...DOCX_TEMPLATE_KINDS]);
  }
});
