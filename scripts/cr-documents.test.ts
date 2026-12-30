import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { CR_DOCUMENT_KINDS, groupCrDocuments, type CrDocument } from "../src/shared/crDocuments.js";

const document = (id: string, kind: CrDocument["kind"]): CrDocument => ({
  id, kind, filename: `${id}.pdf`, mediaType: "application/pdf", sizeBytes: 1, uploadedBy: "tester", createdAt: "2026-12-29T00:00:00Z",
  project: null, projectWide: false, crCount: 1
});

test("groups documents by type and keeps missing types visible", () => {
  const groups = groupCrDocuments([document("a", "uat"), document("b", "cr_user"), document("c", "uat")]);
  assert.deepEqual(groups.map(group => [group.label, group.documents.map(item => item.id)]), [
    ["CR User", ["b"]], ["CR Transport", []], ["UAT", ["a", "c"]]
  ]);
});

test("documents without a type are listed last instead of being hidden", () => {
  const groups = groupCrDocuments([document("old", null)]);
  assert.deepEqual(groups.at(-1), { kind: null, label: "Type not assigned", documents: [document("old", null)] });
});

test("the database accepts every document type the app offers", () => {
  const schema = fs.readFileSync(new URL("../database/schema.sql", import.meta.url), "utf8");
  const constraint = schema.match(/ADD CONSTRAINT cr_documents_document_kind_check\s+CHECK \(document_kind IN \(([^)]+)\)\)/);
  assert.ok(constraint);
  assert.deepEqual([...constraint[1].matchAll(/'(\w+)'/g)].map(match => match[1]).sort(), Object.keys(CR_DOCUMENT_KINDS).sort());
});
