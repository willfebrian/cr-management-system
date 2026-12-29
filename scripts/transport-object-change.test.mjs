import test from "node:test";
import assert from "node:assert/strict";
import { chooseHistoricalVersion, compareSource, compareProperties, compareForms, readObjectChange, validateTransportObject } from "../mcp/sap/transport-object-change.mjs";

test("selects the most recent historical version outside the current transport and active identifiers", () => {
  const rows = [{ VERSNO: "00000" }, { VERSNO: "99999" }, { VERSNO: "00007", KORRNUM: "TRDK900002" }, { VERSNO: "00005", KORRNUM: "TRDK800001" }, { VERSNO: "00006", KORRNUM: "TRDK800002" }];
  assert.equal(chooseHistoricalVersion({ rows }, "TRDK900001", "TRDK900002").VERSNO, "00006");
});

test("excludes current-request unbound system backups and temporary user versions", () => {
  const rows = [
    { VERSNO: "00006", KORRNUM: "", VERSMODE: "S", DATUM: "20261222", ZEIT: "154725" },
    { VERSNO: "00005", KORRNUM: "", VERSMODE: "U", DATUM: "20261221", ZEIT: "100000" },
    { VERSNO: "00004", KORRNUM: "TRDK900003", VERSMODE: "", DATUM: "20261221", ZEIT: "100000" },
    { VERSNO: "00003", KORRNUM: "TRDK800001", VERSMODE: "", DATUM: "20261220", ZEIT: "100000" }
  ];
  assert.equal(chooseHistoricalVersion({ rows }, "TRDK900001", "TRDK900002", ["TRDK900003"], "20261222154725").VERSNO, "00003");
  assert.equal(chooseHistoricalVersion({ rows: rows.slice(0, 2) }, "TRDK900001", "TRDK900002", [], "20261222154725"), undefined);
  assert.equal(chooseHistoricalVersion({ rows: [{ ...rows[0], KORRNUM: "LOCAL", VERSMODE: "" }] }, "TRDK900001", "TRDK900002", [], "20261222154725"), undefined);
});

test("source comparison retains correct line numbers and counts insertions and removals", () => {
  const result = compareSource(["a", "b", "c"], ["a", "x", "y", "c"]);
  assert.equal(result.added, 2);
  assert.equal(result.removed, 1);
  assert.deepEqual(result.lines.filter(line => line.kind !== "context"), [
    { kind: "removed", before: 2, text: "b" }, { kind: "added", after: 2, text: "x" }, { kind: "added", after: 3, text: "y" }
  ]);
  assert.deepEqual(compareSource(["a"], ["a"]), { added: 0, removed: 0, lines: [] });
});

test("large mostly unchanged ABAP source is compared without building an oversized matrix", () => {
  const before = Array.from({ length: 10000 }, (_, index) => `line ${index}`);
  const after = [...before.slice(0, 5000), "inserted line", ...before.slice(5000)];
  const result = compareSource(before, after);
  assert.equal(result.added, 1);
  assert.equal(result.removed, 0);
});

test("large ABAP source with distant changes retains exact counts and line numbers", () => {
  const before = Array.from({ length: 8500 }, (_, index) => `line ${index}`);
  const after = [...before];
  after.splice(7500, 1, "changed late");
  after.splice(1000, 1, "changed early", "inserted early");
  const result = compareSource(before, after);
  assert.equal(result.added, 3);
  assert.equal(result.removed, 2);
  assert.deepEqual(result.lines.filter(line => line.kind !== "context"), [
    { kind: "removed", before: 1001, text: "line 1000" },
    { kind: "added", after: 1001, text: "changed early" },
    { kind: "added", after: 1002, text: "inserted early" },
    { kind: "removed", before: 7501, text: "line 7500" },
    { kind: "added", after: 7502, text: "changed late" }
  ]);
});

test("compares dictionary fields by stable identity and ignores repository administrative metadata", () => {
  const before = { DD03V_TAB: [{ FIELDNAME: "A", LENG: "10", AS4DATE: "20250101" }] };
  const after = { DD03V_TAB: [{ FIELDNAME: "A", LENG: "20", AS4DATE: "20261222" }] };
  assert.deepEqual(compareProperties(before, after), [{ section: "DD03V_TAB · A", property: "Length", before: "10", after: "20" }]);
});

test("Smart Form comparison identifies the changed named node and property", () => {
  const a = '<FORM><PAGE name="FIRST"><WINDOW name="MAIN"><TEXT>Old</TEXT></WINDOW></PAGE></FORM>';
  const b = '<FORM><PAGE name="FIRST"><WINDOW name="MAIN"><TEXT>New</TEXT></WINDOW></PAGE></FORM>';
  const changes = compareForms(a, b);
  assert.equal(changes.length, 1);
  assert.match(changes[0].section, /FIRST.*MAIN.*TEXT/);
  assert.equal(changes[0].before, "Old");
  assert.equal(changes[0].after, "New");
});

test("a changed form caption is a property edit rather than a replacement of the whole subtree", () => {
  const before = '<SMARTFORM><HEADER><CAPTION>Old</CAPTION><FORMNAME>ZFORM</FORMNAME></HEADER></SMARTFORM>';
  const after = '<SMARTFORM><HEADER><CAPTION>New</CAPTION><FORMNAME>ZFORM</FORMNAME></HEADER></SMARTFORM>';
  const changes = compareForms(before, after);
  assert.equal(changes.length, 1);
  assert.match(changes[0].section, /HEADER \/ CAPTION/);
});

const sapForm = `<SMARTFORM><HEADER><FORMNAME>ZFORM</FORMNAME><CAPTION>Example</CAPTION><LASTDATE>20261222</LASTDATE></HEADER>
<INTERFACE><item><IOTYPE>I</IOTYPE><NAME>IV_ORDER</NAME><TYPENAME>VBELN</TYPENAME></item></INTERFACE>
<GDATA><item><NAME>LV_TOTAL</NAME><TYPENAME>DEC</TYPENAME></item></GDATA>
<VARHEADER><item><PAGEFORMAT>DINA4</PAGEFORMAT><PAGETREE><NODE><NODETYPE>RP</NODETYPE><SUCC><item><NODE><NODETYPE>PA</NODETYPE><OBJ><PAGE><NAME><INAME>FIRST</INAME></NAME><CAPTION>First Page</CAPTION></PAGE></OBJ><SUCC><item><NODE><NODETYPE>WI</NODETYPE><OBJ><WINDOW><NAME><INAME>MAIN</INAME></NAME><CAPTION>Main Window</CAPTION><PROC_CTRL><NODE><NODETYPE>RC</NODETYPE><SUCC><item><NODE><NODETYPE>SE</NODETYPE><OBJ><SECTION><NAME><INAME>ITEMS</INAME></NAME><CAPTION>Items</CAPTION><SECTTYPE>C</SECTTYPE></SECTION></OBJ><SUCC><item><NODE><NODETYPE>TI</NODETYPE><OBJ><TEXT><NAME><INAME>TOTAL</INAME></NAME><CAPTION>Old caption</CAPTION><TEXT>Order Total</TEXT></TEXT></OBJ></NODE></item></SUCC></NODE></item></SUCC></NODE></PROC_CTRL></WINDOW></OBJ></NODE></item></SUCC></NODE></item></SUCC></NODE></PAGETREE></item></VARHEADER></SMARTFORM>`;

test("SAP Form Builder hierarchy uses technical node names through page and window controls", () => {
  const properties = compareForms(null, sapForm, true);
  const sections = new Set(properties.map(property => property.section));
  assert.ok(sections.has("Global Settings / Form Attributes"));
  assert.ok(sections.has("Global Settings / Form Interface / Import / IV_ORDER"));
  assert.ok(sections.has("Global Settings / Global Definitions / Global Data"));
  assert.ok(sections.has("Pages and Windows / FIRST / MAIN / ITEMS / TOTAL"));
  assert.ok(properties.some(property => property.section.endsWith("/ ITEMS") && property.nodeType === "Table"));
  assert.ok(properties.every(property => !/\b(?:PAGETREE|PROC_CTRL|SUCC|OBJ)\b/.test(property.section)));
  assert.deepEqual(compareForms(sapForm, sapForm), []);
});

test("a change to a named SAP text node identifies exactly its Form Builder location", () => {
  const changes = compareForms(sapForm, sapForm.replace("Old caption", "New caption").replace("20261222", "20261223"));
  assert.deepEqual(changes, [{ section: "Pages and Windows / FIRST / MAIN / ITEMS / TOTAL", property: "Description", before: "Old caption", after: "New caption", nodeType: "Text", nodeCaption: "New caption" }]);
});

const input = { trkorr: "TRDK900001", task: "TRDK900002", pgmid: "LIMU", objectType: "REPS", objectName: "ZTEST", targetSystem: "DEV_AIX" };
function tableResult(params, rows) {
  return { DELIMITER: "|", FIELDS: params.FIELDS, DATA: rows.map(row => ({ WA: params.FIELDS.map(field => row[field.FIELDNAME] || "").join("|") })) };
}
function fakeReader({ belongs = true } = {}) {
  return { system: "DEV_AIX", server: "SAP_DEV_AIX", call: async (_server, rfc, params) => {
    if (rfc === "RFC_READ_TABLE" && params.QUERY_TABLE === "E070") return tableResult(params, [{ TRKORR: input.task, STRKORR: belongs ? input.trkorr : "TRDK999999" }]);
    if (rfc === "RFC_READ_TABLE" && params.QUERY_TABLE === "E070CREATE") return tableResult(params, [{ CRE_DATE: "20261222", CRE_TIME: "154725" }]);
    if (rfc === "RFC_READ_TABLE" && params.QUERY_TABLE === "E071") return tableResult(params, [{ PGMID: "LIMU", OBJECT: "REPS", OBJ_NAME: "ZTEST" }]);
    if (rfc === "SVRS_GET_VERSION_DIRECTORY_46") return { LVERSNO_LIST: [{ VERSNO: "99998" }, { VERSNO: "00001" }], VERSION_LIST: [{ VERSNO: "00000", KORRNUM: input.task }, { VERSNO: "00001", KORRNUM: "TRDK800001" }] };
    if (rfc === "SVRS_GET_VERSION_REPS_40") return { REPOS_TAB: [{ LINE: params.VERSNO === "99998" ? "new" : "old" }] };
    throw new Error(`Unexpected call ${rfc}`);
  } };
}

test("reads versions only for live objects belonging to the selected transport", async () => {
  await assert.rejects(validateTransportObject(fakeReader({ belongs: false }), input), /does not belong/);
  const result = await readObjectChange(fakeReader(), input);
  assert.equal(result.status, "changed");
  assert.equal(result.before.version, "00001");
  assert.equal(result.after.version, "99998");
  assert.equal(result.added, 1);
  assert.equal(result.removed, 1);
});

test("new table shows its complete current definition, ignoring the system backup in its first CR", async () => {
  const request = { ...input, pgmid: "R3TR", objectType: "TABL", objectName: "ZTMAP_SHIFT" };
  const reader = { system: "DEV_AIX", server: "SAP_DEV_AIX", call: async (_server, rfc, params) => {
    if (rfc === "RFC_READ_TABLE") {
      if (params.QUERY_TABLE === "E070") return tableResult(params, [{ TRKORR: input.task, STRKORR: input.trkorr }]);
      if (params.QUERY_TABLE === "E070CREATE") return tableResult(params, [{ CRE_DATE: "20261222", CRE_TIME: "154725" }]);
      if (params.QUERY_TABLE === "E071") return tableResult(params, [{ TRKORR: input.task, PGMID: "R3TR", OBJECT: "TABL", OBJ_NAME: "ZTMAP_SHIFT" }]);
      if (params.QUERY_TABLE === "TADIR") return tableResult(params, [{ CREATED_ON: "20261222" }]);
    }
    if (rfc === "SVRS_GET_VERSION_DIRECTORY_46") return { LVERSNO_LIST: [{ VERSNO: "99998" }, { VERSNO: "00001" }], VERSION_LIST: [{ VERSNO: "00000", KORRNUM: input.task }, { VERSNO: "00001", KORRNUM: "", VERSMODE: "S", DATUM: "20261222", ZEIT: "154725" }] };
    if (rfc === "SVRS_GET_VERSION_TABD_40" && params.VERSNO === "99998") return { DD03V_TAB: [{ FIELDNAME: "SHIFT", LENG: "10" }] };
    throw new Error(`Unexpected request ${rfc} ${params.VERSNO}`);
  } };
  const result = await readObjectChange(reader, request);
  assert.equal(result.status, "new");
  assert.equal(result.summary, "New Object");
  assert.equal(result.before, undefined);
  assert.ok(result.properties.every(property => property.before === null));
  assert.ok(result.properties.some(property => property.after === "SHIFT"));
});

test("first transported TCode is new only when its repository creation evidence matches the CR", async () => {
  const request = { ...input, pgmid: "R3TR", objectType: "TRAN", objectName: "ZTEST" };
  const reader = (createdOn) => ({ system: "DEV_AIX", server: "SAP_DEV_AIX", call: async (_server, _rfc, params) => {
    if (params.QUERY_TABLE === "E070") return tableResult(params, [{ TRKORR: input.task, STRKORR: input.trkorr }]);
    if (params.QUERY_TABLE === "E070CREATE") return tableResult(params, [{ CRE_DATE: "20261222", CRE_TIME: "154725" }]);
    if (params.QUERY_TABLE === "E071") return tableResult(params, [{ TRKORR: input.task, PGMID: "R3TR", OBJECT: "TRAN", OBJ_NAME: "ZTEST" }]);
    if (params.QUERY_TABLE === "TADIR") return tableResult(params, [{ CREATED_ON: createdOn }]);
    if (params.QUERY_TABLE === "TSTC") return tableResult(params, [{ TCODE: "ZTEST", PGMNA: "ZNEW", DYPNO: "1000" }]);
    return tableResult(params, []);
  } });
  const newlyCreated = await readObjectChange(reader("20261222"), request);
  assert.equal(newlyCreated.status, "new");
  assert.equal((await readObjectChange(reader("20190101"), request)).status, "baseline_unavailable");
});

test("uses a saved non-versioned transaction baseline and reports property differences", async () => {
  const transaction = { ...input, pgmid: "R3TR", objectType: "TRAN", objectName: "ZTEST" };
  const reader = { system: "DEV_AIX", server: "SAP_DEV_AIX", call: async (_server, _rfc, params) => {
    if (params.QUERY_TABLE === "E070") return tableResult(params, [{ TRKORR: input.task, STRKORR: input.trkorr }]);
    if (params.QUERY_TABLE === "E071") return tableResult(params, [{ PGMID: "R3TR", OBJECT: "TRAN", OBJ_NAME: "ZTEST" }]);
    if (params.QUERY_TABLE === "TSTC") return tableResult(params, [{ TCODE: "ZTEST", PGMNA: "ZNEW", DYPNO: "1000", CINFO: "8" }]);
    return tableResult(params, []);
  } };
  const unavailable = await readObjectChange(reader, transaction);
  assert.equal(unavailable.status, "baseline_unavailable");
  assert.ok(unavailable.currentSnapshot);
  const result = await readObjectChange(reader, transaction, { trkorr: "TRDK800001", capturedAt: "2026-12-21", payload: { tables: { TSTC: [{ TCODE: "ZTEST", PGMNA: "ZOLD", DYPNO: "1000", CINFO: "8" }] } } });
  assert.equal(result.baseline, "snapshot");
  assert.equal(result.status, "changed");
  assert.deepEqual(result.properties, [{ section: "TSTC · ZTEST", property: "Program", before: "ZOLD", after: "ZNEW" }]);
});
