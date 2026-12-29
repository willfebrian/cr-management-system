import "dotenv/config";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { ensureSapNwRfcSdkOnPath } from "../mcp/sap/sap-sdk-path.mjs";
import { buildSapConnectionFromPrefixes } from "../mcp/sap/sap-client-factory.mjs";
import { AuditLogger } from "../mcp/sap/audit-logger.mjs";

const target = process.argv.find(arg => arg.startsWith("--target="))?.split("=")[1];
if (!["DEV_AIX", "DEV_NC"].includes(target) || !process.argv.includes("--apply-local-smartform-reader")) throw new Error("An explicit development target and --apply-local-smartform-reader are required.");
const name = "ZRFC_CR_SMARTFORM_READ";
const pool = "ZFRFC";
const lines = fs.readFileSync(new URL("../sap/abap/zrfc_cr_smartform_read/ZRFC_CR_SMARTFORM_READ.abap", import.meta.url), "utf8").trimEnd().split(/\r?\n/);
const audit = new AuditLogger();
const hash = createHash("sha256").update(lines.join("\n")).digest("hex");
const { connection } = buildSapConnectionFromPrefixes([`SAP_${target}`], process.env);
ensureSapNwRfcSdkOnPath();
const { Client } = await import("node-rfc");
const client = new Client(connection);
const action = { server: `SAP_${target}`, object_name: name, action: "create_local_read_only_smartform_reader", source_hash: hash };

try {
  await client.open();
  const group = await client.call("RFC_READ_TABLE", { QUERY_TABLE: "TADIR", DELIMITER: "|", FIELDS: [{ FIELDNAME: "DEVCLASS" }], OPTIONS: [{ TEXT: "PGMID = 'R3TR' AND OBJECT = 'FUGR'" }, { TEXT: `AND OBJ_NAME = '${pool}'` }], ROWCOUNT: 1 });
  if (group.DATA?.[0]?.WA.trim() !== "$TMP") throw new Error("The existing function group is not a local object.");
  const findFunction = () => client.call("RFC_READ_TABLE", { QUERY_TABLE: "TFDIR", DELIMITER: "|", FIELDS: [{ FIELDNAME: "PNAME" }, { FIELDNAME: "INCLUDE" }], OPTIONS: [{ TEXT: `FUNCNAME = '${name}'` }], ROWCOUNT: 1 });
  const exists = (await findFunction()).DATA.length > 0;
  if (exists && !process.argv.includes("--activate-existing")) throw new Error("The RFC already exists; use --activate-existing only after checking the new source.");
  const syntax = await client.call("ZRFC_SOURCE_SYNTAX_CHECK", { IV_PROGRAM: "ZCR_SF_SYNTAX", IV_GLOBAL_PROGRAM: "", IT_SOURCE: ["REPORT ZCR_SF_SYNTAX.", "DATA: IV_FORMNAME TYPE TDSFNAME, EV_SUCCESS TYPE CHAR1,", " EV_MESSAGE TYPE STRING, EV_XML TYPE XSTRING.", ...lines.slice(1, -1)].map(LINE => ({ LINE })) });
  if (syntax.EV_SUCCESS !== "X") throw new Error(`ABAP syntax check failed at line ${syntax.EV_ERROR_LINE}: ${syntax.EV_ERROR_MESSAGE}`);
  audit.write({ ...action, status: "started" });
  if (!exists) await client.call("RPY_FUNCTIONMODULE_INSERT", {
    FUNCNAME: name, FUNCTION_POOL: pool, SHORT_TEXT: "Read active Smart Form definition", REMOTE_CALL: "R", REMOTE_BASXML_SUPPORTED: "", UPDATE_TASK: "", INTERFACE_GLOBAL: "",
    SUPPRESS_CORR_CHECK: "X", CORRNUM: "", SOURCE: lines.slice(1, -1).map(LINE => ({ LINE })),
    IMPORT_PARAMETER: [{ PARAMETER: "IV_FORMNAME", TYP: "TDSFNAME" }], EXPORT_PARAMETER: [{ PARAMETER: "EV_SUCCESS", TYP: "CHAR1" }, { PARAMETER: "EV_MESSAGE", TYP: "STRING" }, { PARAMETER: "EV_XML", TYP: "XSTRING" }],
    TABLES_PARAMETER: [], CHANGING_PARAMETER: [], EXCEPTION_LIST: [], PARAMETER_DOCU: []
  });
  const found = await findFunction();
  const [program, suffix] = String(found.DATA?.[0]?.WA || "").split("|").map(value => value.trim());
  if (program !== `SAPL${pool}` || !suffix) throw new Error("The created RFC could not be verified in the expected function group.");
  const include = `L${pool}U${suffix}`;
  const actual = await client.call("RPY_PROGRAM_READ", { PROGRAM_NAME: include, ONLY_SOURCE: "X", WITH_INCLUDELIST: "", WITH_LOWERCASE: "X", SOURCE: [], SOURCE_EXTENDED: [], INCLUDE_TAB: [], TEXTELEMENTS: [] });
  const source = (actual.SOURCE?.length ? actual.SOURCE : actual.SOURCE_EXTENDED || []).map(row => String(row.LINE).trimEnd());
  const expectedBody = lines.slice(1, -1).filter(line => line.trim() && !line.trim().startsWith("*")).map(line => line.trim());
  const actualBody = source.filter(line => line.trim() && !line.trim().startsWith("*") && !/^\s*(FUNCTION|ENDFUNCTION)\b/i.test(line)).map(line => line.trim());
  if (expectedBody.join("\n").toUpperCase() !== actualBody.join("\n").toUpperCase()) throw new Error("The active RFC body differs from the expected source.");
  if (exists) {
    const update = await client.call("Z_RFC_PROGRAM_UPDATE", { IV_PROGRAM_NAME: include, IV_PACKAGE: "$TMP", IV_CORRNUMBER: "", IT_SOURCE: source.map(LINE => ({ LINE })), IT_TEXTPOOL: [], IT_TITLES: [], IT_STATUSES: [], IT_FUNCTIONS: [] });
    if (update.EV_SUCCESS !== "X") throw new Error(`Exact include activation failed: ${update.EV_MESSAGE}`);
    const reread = await client.call("RPY_PROGRAM_READ", { PROGRAM_NAME: include, ONLY_SOURCE: "X", WITH_INCLUDELIST: "", WITH_LOWERCASE: "X", SOURCE: [], SOURCE_EXTENDED: [], INCLUDE_TAB: [], TEXTELEMENTS: [] });
    const verified = (reread.SOURCE?.length ? reread.SOURCE : reread.SOURCE_EXTENDED || []).map(row => String(row.LINE).trimEnd());
    if (verified.join("\n") !== source.join("\n")) throw new Error("The new include source changed during activation.");
  }
  const result = await client.call(name, { IV_FORMNAME: "ZFIF_ARCONFIRM" });
  if (result.EV_SUCCESS !== "X" || !result.EV_XML?.length) throw new Error(`RFC source was created but XML verification failed: ${result.EV_MESSAGE || "empty XML"}`);
  audit.write({ ...action, status: "success", include, xml_bytes: result.EV_XML.length });
  console.log(JSON.stringify({ target, include, sourceVerified: true, xmlBytes: result.EV_XML.length }));
} catch (error) {
  audit.write({ ...action, status: "failed", error_code: error.key || error.code || error.name });
  console.log(JSON.stringify({ target, error: error.key || error.code || error.message }));
  process.exitCode = 1;
} finally {
  if (client.alive) await client.close();
}
