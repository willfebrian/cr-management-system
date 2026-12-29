import { SapGateway } from "./sap-gateway.mjs";
import { ReadOnlyGuard } from "./read-only-guard.mjs";
import { createSapClientForServer, buildSapConnectionFromEnv, SapRfcClient } from "./sap-client-factory.mjs";
import { getTransportRequestTarget } from "./transport-request-targets.mjs";
import { normalizeRfcReadTable } from "./ddic-normalizer.mjs";
import { XMLParser } from "fast-xml-parser";
import { sensitivePolicy } from "../../config/sensitive-data-policy.mjs";
import { smartFormBuilderProperties } from "./smartform-builder-tree.mjs";
import https from "node:https";
import { readFile } from "node:fs/promises";
import { X509Certificate } from "node:crypto";
import { XMLValidator } from "fast-xml-parser";

const versions = {
  PROG: "REPS", REPS: "REPS", FUNC: "FUNC", METH: "METH", CLAS: "CLSD", CLSD: "CLSD",
  CPUB: "CPUB", CPRO: "CPRO", CPRI: "CPRI", DYNP: "DYNP", CUAD: "CUAD", REPT: "REPT",
  TABL: "TABD", TABD: "TABD", TABT: "TABT", INDX: "INDX", DTEL: "DTED", DTED: "DTED",
  DOMA: "DOMD", DOMD: "DOMD", SHLP: "SHLD", SHLD: "SHLD", VIEW: "VIED", VIED: "VIED",
  ENQU: "ENQD", ENQD: "ENQD", TTYP: "TTYD", TTYD: "TTYD", MSAG: "MESS", MESS: "MESS"
};
const sourceTables = { REPS: "REPOS_TAB", FUNC: "UINCL_TAB", METH: "REPOS_TAB", CLSD: "PSOURCE", CPUB: "PSOURCE", CPRO: "PSOURCE", CPRI: "PSOURCE" };
const transactionTables = { TSTC: ["TCODE", "PGMNA", "DYPNO", "CINFO"], TSTCT: ["TCODE", "SPRSL", "TTEXT"], TSTCP: ["TCODE", "PARAM"], TSTCC: ["TCODE", "S_WEBGUI", "S_WIN32", "S_PLATIN"] };
const readTables = new Set(["E070", "E070CREATE", "E071", "E071K", "TADIR", "STXFADM", ...Object.keys(transactionTables)]);
const readers = [...new Set(Object.values(versions))].map(type => `SVRS_GET_VERSION_${type}_40`);
const allowed = ["RFC_READ_TABLE", "DDIF_FIELDINFO_GET", "SVRS_GET_VERSION_DIRECTORY_46", ...readers, "SVRS_GET_VERSION_XML", "ZRFC_CR_SMARTFORM_READ"];
const ignoredFields = new Set(["AS4USER", "AS4DATE", "AS4TIME", "AS4LOCAL", "AS4VERS", "VERSNO", "UNAME", "UDATE", "UTIME"]);
const keyFields = ["FIELDNAME", "POSITION", "KEYFIELD", "PARAMETER", "PPOSITION", "SCONAME", "CMPNAME", "METHODNAME", "SPRSL", "DDLANGUAGE", "MSGNR", "ARBGB", "DOMVALUE_L", "DOMVALUE_H", "DYNNR", "FNUM", "FCODE", "TCODE", "NAME", "LANGU", "ID", "KEY"];
const labels = { PGMNA: "Program", DYPNO: "Screen number", TTEXT: "Description", PARAM: "Transaction parameters", CINFO: "Transaction attributes", S_WEBGUI: "SAP GUI for HTML", S_WIN32: "SAP GUI for Windows", S_PLATIN: "SAP GUI for Java", ROLLNAME: "Data element", DOMNAME: "Domain", DATATYPE: "Data type", LENG: "Length", DECIMALS: "Decimals", KEYFLAG: "Key field", DDTEXT: "Description" };

function valueText(value) {
  return typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "").trimEnd();
}

function quote(value) { return `'${String(value).replaceAll("'", "''")}'`; }
function keyText(value) { return String(value ?? "").trimEnd(); }
function isMissing(error) { return ["NO_ENTRY", "NOT_FOUND", "FU_NOT_FOUND", "FUNCTION_NOT_FOUND", "NO_VERSION", "CALL_FUNCTION_NOT_ACTIVE"].includes(error?.key || error?.code); }

function requestKey(value) {
  const key = String(value || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(key)) throw new Error("Invalid SAP transport number.");
  return key;
}

export function createObjectChangeReader(targetSystem, env = process.env) {
  const target = getTransportRequestTarget(targetSystem, env);
  const sourceServer = target.connectionPrefix ? `SAP_${target.code}` : target.server;
  // Map database-configured development aliases to the same narrowly scoped read policy.
  const policyServer = sourceServer === "SAP_DEV_NC" ? "SAP_DEV_NC" : "SAP_DEV_AIX";
  const client = target.connectionPrefix
    ? new SapRfcClient({ serverName: policyServer, connection: buildSapConnectionFromEnv(target.connectionPrefix, env), envPrefix: target.connectionPrefix })
    : createSapClientForServer(sourceServer, env);
  const clients = { [policyServer]: client };
  const allowlist = Object.fromEntries([policyServer, "SAP_QA", "SAP_PRD"].map(server => [server, allowed]));
  const guard = new ReadOnlyGuard({ allowedRfc: allowlist, abapSourceConfigTables: new Set(readTables) });
  const gateway = new SapGateway({ clients, guard, timeoutMs: 18000 });
  const call = async (server, rfcName, params) => {
    if (rfcName === "RFC_READ_TABLE" && !readTables.has(params.QUERY_TABLE)) throw new Error("Object review table is not allowed.");
    if (!clients[server]) clients[server] = createSapClientForServer(server, env);
    return gateway.call({ server, rfcName, params, agentName: "sap_abap_technical_agent", userQuestion: "Read transport object change review" });
  };
  const readTransportedRow = async (server, table, fields, conditions) => {
    if (!conditions.length || conditions.some(condition => condition.length > 72)) throw new Error("The customizing key cannot be represented safely by the SAP table reader.");
    if (!clients[server]) clients[server] = createSapClientForServer(server, env);
    guard.abapSourceConfigTables.add(table);
    try {
      const result = await gateway.call({ server, rfcName: "RFC_READ_TABLE", params: { QUERY_TABLE: table, DELIMITER: "", FIELDS: fields.map(FIELDNAME => ({ FIELDNAME })), OPTIONS: conditions.map(TEXT => ({ TEXT })), ROWCOUNT: 2 }, agentName: "sap_abap_technical_agent", userQuestion: "Read one exact table row selected by a verified CTS key" });
      return normalizeRfcReadTable(result).rows;
    } finally { if (!readTables.has(table)) guard.abapSourceConfigTables.delete(table); }
  };
  const clientNumber = server => (clients[server] || createSapClientForServer(server, env)).connection.client;
  return { call, readTransportedRow, clientNumber, readQaSmartForm: name => readQaSmartForm(name, env), server: policyServer, system: target.code };
}

export async function readQaSmartForm(name, env = process.env) {
  if (!/^(?:\/[A-Z0-9_]+\/)?[A-Z0-9_]+$/.test(name)) throw new Error("Invalid Smart Form name.");
  if (!env.SAP_QA_SMARTFORM_HTTPS_URL || !env.SAP_QA_SMARTFORM_CERT_FILE || !env.SAP_QA_USER || !env.SAP_QA_PASSWORD) {
    return { incomplete: "The QA Smart Form HTTPS connection is not configured." };
  }
  let endpoint, certificate, fingerprint;
  try {
    endpoint = new URL(env.SAP_QA_SMARTFORM_HTTPS_URL);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) throw new Error("Invalid endpoint");
    certificate = await readFile(env.SAP_QA_SMARTFORM_CERT_FILE);
    fingerprint = new X509Certificate(certificate).fingerprint256;
  } catch {
    return { incomplete: "The QA Smart Form HTTPS endpoint or trusted certificate is invalid." };
  }
  const url = new URL(`/sap/bc/smart_forms/sfform/${encodeURIComponent(name)}.xml`, endpoint);
  url.searchParams.set("sap-client", env.SAP_QA_CLIENT || "320");
  url.searchParams.set("sap-language", "EN");
  return new Promise(resolve => {
    const req = https.get(url, {
      ca: certificate,
      rejectUnauthorized: true,
      checkServerIdentity(_host, cert) {
        if (cert.fingerprint256 !== fingerprint) return new Error("QA SSL certificate fingerprint mismatch.");
      },
      headers: { Authorization: `Basic ${Buffer.from(`${env.SAP_QA_USER}:${env.SAP_QA_PASSWORD}`).toString("base64")}`, Accept: "application/xml,text/xml" },
      timeout: 18000
    }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        resolve({ incomplete: `QA Smart Form HTTPS request returned HTTP ${res.statusCode}.` });
        return;
      }
      const chunks = [];
      let size = 0;
      res.on("data", chunk => {
        size += chunk.length;
        if (size > 4000000) {
          resolve({ incomplete: "QA Smart Form XML exceeds the comparison limit." });
          req.destroy();
        } else chunks.push(chunk);
      });
      res.on("error", () => resolve({ incomplete: "QA Smart Form HTTPS response was interrupted." }));
      res.on("end", () => {
        const formXml = Buffer.concat(chunks).toString("utf8");
        const valid = !/<!DOCTYPE|<!ENTITY/i.test(formXml) && /urn:sap-com:SmartForms:2000:internal-structure/i.test(formXml) && XMLValidator.validate(formXml) === true;
        resolve(valid ? { formXml } : { incomplete: "QA did not return a valid Smart Form XML definition." });
      });
    });
    req.on("timeout", () => req.destroy(new Error("QA HTTPS timeout")));
    req.on("error", () => resolve({ incomplete: "Unable to read the QA Smart Form over verified HTTPS." }));
  });
}

async function readTable(reader, server, table, fields, where, limit = 100, skip = 0) {
  const result = await reader.call(server, "RFC_READ_TABLE", { QUERY_TABLE: table, DELIMITER: "|", FIELDS: fields.map(FIELDNAME => ({ FIELDNAME })), OPTIONS: where.map(TEXT => ({ TEXT })), ROWCOUNT: limit, ROWSKIPS: skip });
  return normalizeRfcReadTable(result).rows;
}

export async function validateTransportObject(reader, input) {
  const parent = requestKey(input.trkorr), task = requestKey(input.task);
  const pgmid = String(input.pgmid || "").trim().toUpperCase();
  const objectType = String(input.objectType || "").trim().toUpperCase();
  const objectName = keyText(input.objectName);
  if (!/^[A-Z0-9]{1,4}$/.test(pgmid) || !/^[A-Z0-9]{1,4}$/.test(objectType) || !objectName || objectName.length > 120 || /[\x00-\x1f]/.test(objectName)) throw new Error("Invalid SAP object identifier.");
  const tasks = await readTable(reader, reader.server, "E070", ["TRKORR", "STRKORR"], [`TRKORR = ${quote(task)}`], 1);
  if (!tasks.length || (task !== parent && tasks[0].STRKORR !== parent)) throw new Error("The task does not belong to the selected transport.");
  for (let skip = 0; skip < 50000; skip += 500) {
    const rows = await readTable(reader, reader.server, "E071", ["PGMID", "OBJECT", "OBJ_NAME", "OBJFUNC"], [`TRKORR = ${quote(task)}`, `AND PGMID = ${quote(pgmid)} AND OBJECT = ${quote(objectType)}`], 500, skip);
    const object = rows.find(row => keyText(row.OBJ_NAME) === objectName);
    if (object) return { parent, task, pgmid, objectType, objectName, objectFunction: object.OBJFUNC };
    if (rows.length < 500) break;
  }
  throw new Error("The object is not listed in the live SAP transport task.");
}

function versionMetadata(row, number, system, label) {
  return { label, system, version: number, transport: row?.KORRNUM || undefined, date: row?.DATUM || undefined };
}

async function directory(reader, server, type, name) {
  try {
    const result = await reader.call(server, "SVRS_GET_VERSION_DIRECTORY_46", { OBJTYPE: type, OBJNAME: name, LVERSNO_LIST: [], VERSION_LIST: [] });
    return { rows: result.VERSION_LIST || [], numbers: (result.LVERSNO_LIST || []).map(row => row.VERSNO) };
  } catch (error) { if (isMissing(error)) return { rows: [], numbers: [] }; throw error; }
}

export function chooseHistoricalVersion(directory, parent, task, relatedTasks = [], startedAt) {
  const transportFamily = new Set([parent, task, ...relatedTasks]);
  return directory.rows.filter(row => {
    if (!/^\d{5}$/.test(row.VERSNO) || Number(row.VERSNO) <= 0 || Number(row.VERSNO) >= 99998 || transportFamily.has(row.KORRNUM) || row.VERSMODE === "U") return false;
    const timestamp = `${row.DATUM || ""}${row.ZEIT || ""}`;
    // A backup without an independent transport number must predate this request.
    if (row.VERSMODE === "S" || !/^[A-Z0-9]{10}$/.test(row.KORRNUM || "")) return Boolean(startedAt && timestamp.length === 14 && timestamp < startedAt);
    return true;
  })
    .sort((a, b) => Number(b.VERSNO) - Number(a.VERSNO))[0];
}

async function transportContext(reader, object) {
  const relatedTasks = [];
  for (let skip = 0; ; skip += 500) {
    const rows = await readTable(reader, reader.server, "E070", ["TRKORR"], [`STRKORR = ${quote(object.parent)}`], 500, skip);
    relatedTasks.push(...rows.map(row => row.TRKORR));
    if (rows.length < 500) break;
  }
  const creation = await readTable(reader, reader.server, "E070CREATE", ["CRE_DATE", "CRE_TIME"], [`TRKORR = ${quote(object.parent)}`], 1);
  const startedAt = creation[0]?.CRE_DATE && creation[0]?.CRE_TIME ? `${creation[0].CRE_DATE}${creation[0].CRE_TIME}` : undefined;
  return { relatedTasks, startedAt };
}

const versionAliases = Object.fromEntries(Object.entries(versions).map(([type, version]) => [type, Object.keys(versions).filter(key => versions[key] === version)]));

async function firstTransportEvidence(reader, object, context, entries) {
  if (object.objectType === "TABU" || object.objectFunction === "D" || !context.startedAt) return false;
  const family = new Set([object.parent, object.task, ...context.relatedTasks]);
  const types = versionAliases[object.objectType] || [object.objectType];
  // Full object names are kept intact for method and screen subobjects; use a prefix only for an RFC filter that cannot hold the name.
  const exact = `OBJ_NAME = ${quote(object.objectName)}`;
  const filter = exact.length <= 72 ? exact : `OBJ_NAME LIKE ${quote(object.objectName.slice(0, 45) + "%")}`;
  let found = false;
  for (let skip = 0; ; skip += 500) {
    const rows = await readTable(reader, reader.server, "E071", ["TRKORR", "OBJECT", "OBJ_NAME"], [filter], 500, skip);
    for (const row of rows) {
      if (keyText(row.OBJ_NAME) !== object.objectName || !types.includes(row.OBJECT)) continue;
      if (!family.has(row.TRKORR)) return false;
      found = true;
    }
    if (rows.length < 500) break;
  }
  if (!found) return false;
  if (entries?.rows.some(row => Number(row.VERSNO) > 0 && Number(row.VERSNO) < 99998 && `${row.DATUM || ""}${row.ZEIT || ""}`.length === 14 && `${row.DATUM}${row.ZEIT}` < context.startedAt)) return false;
  // A repository object's registered creation date distinguishes a first transport from an existing local/imported object.
  const rootType = object.pgmid === "R3TR" ? object.objectType : ({ REPS: "PROG", TABD: "TABL", DTED: "DTEL", DOMD: "DOMA", SHLD: "SHLP", VIED: "VIEW", ENQD: "ENQU", TTYD: "TTYP", CLSD: "CLAS" })[object.objectType];
  if (rootType && `AND OBJ_NAME = ${quote(object.objectName)}`.length <= 72) {
    const rows = await readTable(reader, reader.server, "TADIR", ["CREATED_ON", "KORRNUM"], [`PGMID = 'R3TR' AND OBJECT = ${quote(rootType)}`, `AND OBJ_NAME = ${quote(object.objectName)}`], 1);
    const row = rows[0];
    const active = entries?.rows.find(version => version.VERSNO === "00000");
    if (row?.CREATED_ON && row.CREATED_ON !== "00000000" && (row.CREATED_ON >= context.startedAt.slice(0, 8) || (family.has(active?.KORRNUM) && row.CREATED_ON === active?.DATUM))) return true;
    if (row?.CREATED_ON && row.CREATED_ON !== "00000000") return false;
  }
  // A first system backup made in the request together with a currently bound active version proves a first recorded transport version.
  if (!entries) return false;
  const active = entries.rows.find(row => row.VERSNO === "00000");
  const history = entries.rows.filter(row => Number(row.VERSNO) > 0 && Number(row.VERSNO) < 99998);
  return family.has(active?.KORRNUM) && history.every(row => {
    const timestamp = `${row.DATUM || ""}${row.ZEIT || ""}`;
    return row.VERSMODE === "S" && (family.has(row.KORRNUM) || (!row.KORRNUM && timestamp.length === 14 && timestamp >= context.startedAt));
  });
}

async function versionPayload(reader, server, type, name, number) {
  const result = await reader.call(server, `SVRS_GET_VERSION_${type}_40`, { OBJECT_NAME: name, VERSNO: number });
  const sourceTable = sourceTables[type];
  const source = sourceTable && Array.isArray(result[sourceTable]) ? result[sourceTable].map(row => typeof row === "string" ? row.trimEnd() : valueText(row.LINE ?? row.TEXT ?? Object.values(row)[0])) : undefined;
  const tables = Object.fromEntries(Object.entries(result).filter(([key, rows]) => Array.isArray(rows) && key !== sourceTable && !/^(VSMODI|PSMODI|TRDIR|PTRDIR)/.test(key)));
  return { source, tables };
}

// Hirschberg's algorithm keeps line comparison memory linear in the smaller source.
function lcsLengths(a, b) {
  let previous = new Uint32Array(b.length + 1);
  for (const line of a) {
    const current = new Uint32Array(b.length + 1);
    for (let j = 1; j <= b.length; j++) current[j] = line === b[j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], current[j - 1]);
    previous = current;
  }
  return previous;
}

function matchingLines(a, b, ai = 0, bi = 0) {
  if (!a.length || !b.length) return [];
  if (a.length === 1) { const index = b.indexOf(a[0]); return index < 0 ? [] : [[ai, bi + index]]; }
  const middle = Math.floor(a.length / 2);
  const left = lcsLengths(a.slice(0, middle), b);
  const right = lcsLengths(a.slice(middle).reverse(), [...b].reverse());
  let split = 0;
  for (let i = 1; i <= b.length; i++) if (left[i] + right[b.length - i] > left[split] + right[b.length - split]) split = i;
  return [...matchingLines(a.slice(0, middle), b.slice(0, split), ai, bi), ...matchingLines(a.slice(middle), b.slice(split), ai + middle, bi + split)];
}

// Myers finds exact line matches efficiently when edits are sparse across a large source.
function sparseMatchingLines(a, b, offset) {
  const maxDistance = Math.min(a.length + b.length, 2048);
  const trace = [];
  let previous = new Int32Array(3);
  for (let distance = 0; distance <= maxDistance; distance++) {
    const current = new Int32Array(2 * distance + 3);
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const index = diagonal + distance + 1;
      let x = diagonal === -distance || (diagonal !== distance && previous[index - 2] < previous[index]) ? previous[index] : previous[index - 2] + 1;
      let y = x - diagonal;
      while (x < a.length && y < b.length && a[x] === b[y]) { x++; y++; }
      current[index] = x;
      if (x >= a.length && y >= b.length) {
        const matches = [];
        for (let step = distance; step > 0; step--) {
          const prior = trace[step - 1];
          const k = x - y;
          const i = k + step + 1;
          const down = k === -step || (k !== step && prior[i - 2] < prior[i]);
          const previousK = down ? k + 1 : k - 1;
          const previousX = prior[previousK + step];
          const previousY = previousX - previousK;
          while (x > previousX && y > previousY) { matches.push([--x + offset, --y + offset]); }
          x = previousX; y = previousY;
        }
        while (x > 0 && y > 0) matches.push([--x + offset, --y + offset]);
        return matches.reverse();
      }
    }
    trace.push(current);
    previous = current;
  }
  return undefined;
}

export function compareSource(before, after) {
  let prefix = 0, suffix = 0;
  while (prefix < Math.min(before.length, after.length) && before[prefix] === after[prefix]) prefix++;
  while (suffix < Math.min(before.length, after.length) - prefix && before[before.length - suffix - 1] === after[after.length - suffix - 1]) suffix++;
  const a = before.slice(prefix, before.length - suffix), b = after.slice(prefix, after.length - suffix);
  const changedMatches = !a.length || !b.length ? [] : a.length * b.length > 25000000
    ? sparseMatchingLines(a, b, prefix) ?? matchingLines(a, b, prefix, prefix)
    : matchingLines(a, b, prefix, prefix);
  const matches = [...Array.from({ length: prefix }, (_, index) => [index, index]), ...changedMatches, ...Array.from({ length: suffix }, (_, index) => [before.length - suffix + index, after.length - suffix + index])];
  const all = []; let i = 0, j = 0, added = 0, removed = 0;
  for (const [a, b] of [...matches, [before.length, after.length]]) {
    while (i < a) { all.push({ kind: "removed", before: i + 1, text: before[i++] }); removed++; }
    while (j < b) { all.push({ kind: "added", after: j + 1, text: after[j++] }); added++; }
    if (i < before.length) all.push({ kind: "context", before: i + 1, after: j + 1, text: before[i++] }), j++;
  }
  const interesting = new Set();
  all.forEach((line, index) => { if (line.kind !== "context") for (let k = Math.max(0, index - 3); k <= Math.min(all.length - 1, index + 3); k++) interesting.add(k); });
  const lines = [];
  let last = -1;
  for (const index of [...interesting].sort((left, right) => left - right)) {
    if (last >= 0 && index > last + 1) lines.push({ kind: "context", text: `… ${index - last - 1} unchanged lines …` });
    lines.push(all[index]);
    last = index;
  }
  return { added, removed, lines };
}

function rowMap(tables) {
  const values = new Map();
  for (const [table, rows] of Object.entries(tables || {})) {
    const seen = new Map();
    for (const row of rows) {
      const identity = row.__TRANSPORT_KEY !== undefined ? valueText(row.__TRANSPORT_KEY) : keyFields.filter(key => row[key] !== undefined && valueText(row[key]) !== "").map(key => valueText(row[key])).join(" / ");
      const occurrence = (seen.get(identity) || 0) + 1;
      seen.set(identity, occurrence);
      const section = `${table}${identity ? ` · ${identity}` : ""}${occurrence > 1 ? ` #${occurrence}` : ""}`;
      for (const [property, value] of Object.entries(row)) {
        if ((row.__TRANSPORT_KEY === undefined && ignoredFields.has(property)) || property === "__TRANSPORT_KEY") continue;
        const key = `${section}\0${property}`;
        values.set(key, { section, property: labels[property] || property, value: valueText(value) });
      }
    }
  }
  return values;
}

export function compareProperties(before, after, includeCurrent = false) {
  const a = rowMap(before), b = rowMap(after), keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].flatMap(key => {
    const previous = a.get(key), current = b.get(key);
    if (!includeCurrent && previous?.value === current?.value) return [];
    const { section, property } = current || previous;
    return [{ section, property, before: previous?.value ?? null, after: current?.value ?? null }];
  });
}

export function formProperties(xml) {
  if (xml.length > 4000000) throw new Error("Smart Form XML exceeds the comparison limit.");
  const parser = new XMLParser({ ignoreAttributes: false, preserveOrder: true, removeNSPrefix: true, parseTagValue: false, processEntities: false });
  const parsed = parser.parse(xml);
  const smartFormRoot = parsed.find(node => Array.isArray(node.SMARTFORM));
  if (smartFormRoot) {
    const builderProperties = smartFormBuilderProperties(smartFormRoot);
    if (builderProperties) return builderProperties;
  }
  const properties = new Map();
  function visit(nodes, parent) {
    const counts = new Map();
    for (const node of nodes) {
      const tag = Object.keys(node).find(key => key !== ":@" && key !== "#text");
      if (!tag || /^\?/.test(tag) || /^(CREATED|CHANGED|LAST|AUTHOR|TIMESTAMP|VERSION|IDREF|ID)$/i.test(tag)) continue;
      const children = node[tag] || [];
      const attributes = node[":@"] || {};
      const nameNode = children.find(child => Object.keys(child).some(key => /^(NAME|NODE_NAME)$/i.test(key)));
      const name = attributes["@_name"] || attributes["@_NAME"] || (nameNode ? Object.values(nameNode)[0]?.[0]?.["#text"] : undefined);
      const identity = name ? `${tag}: ${name}` : tag;
      const count = (counts.get(identity) || 0) + 1;
      counts.set(identity, count);
      const section = parent ? `${parent} / ${identity}${count > 1 ? ` [${count}]` : ""}` : identity;
      for (const [key, value] of Object.entries(attributes)) {
        if (/^@_(?:id|idref|xmlns|created|changed|timestamp)$/i.test(key)) continue;
        properties.set(`${section}\0${key}`, { section, property: key.replace(/^@_/, ""), value: valueText(value) });
      }
      for (const child of children) if (child["#text"] !== undefined) {
        properties.set(`${section}\0Text`, { section, property: "Text", value: valueText(child["#text"]) });
      }
      visit(children, section);
    }
  }
  visit(parsed, "");
  return properties;
}

export function compareForms(beforeXml, afterXml, includeCurrent = false) {
  const before = beforeXml ? formProperties(beforeXml) : new Map();
  const after = afterXml ? formProperties(afterXml) : new Map();
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
    const a = before.get(key), b = after.get(key);
    if (!includeCurrent && a?.value === b?.value) return [];
    const { section, property, nodeType, nodeCaption } = b || a;
    return [{ section, property, before: a?.value ?? null, after: b?.value ?? null, ...(nodeType ? { nodeType, nodeCaption } : {}) }];
  });
}

async function currentProperties(reader, server, object) {
  if (object.objectType === "TRAN") {
    const tables = {};
    for (const [table, fields] of Object.entries(transactionTables)) tables[table] = await readTable(reader, server, table, fields, [`TCODE = ${quote(object.objectName)}`], 100);
    return { tables };
  }
  if (object.objectType === "SSFO") {
    if (server === "SAP_QA" && reader.readQaSmartForm) return reader.readQaSmartForm(object.objectName);
    try {
      const result = await reader.call(server, "ZRFC_CR_SMARTFORM_READ", { IV_FORMNAME: object.objectName });
      if (result.EV_SUCCESS !== "X" || !result.EV_XML?.length) return { tables: {}, incomplete: result.EV_MESSAGE || "Smart Form definition is empty." };
      return { formXml: Buffer.isBuffer(result.EV_XML) ? result.EV_XML.toString("utf8") : String(result.EV_XML) };
    } catch (error) {
      if (!isMissing(error) && !/RFC_NOT_AUTHORIZED|NOT_AUTHORIZED/.test(error?.key || "")) throw error;
      const rows = await readTable(reader, server, "STXFADM", ["FORMNAME"], [`FORMNAME = ${quote(object.objectName)}`], 1);
      return { tables: { STXFADM: rows }, incomplete: "The read-only Smart Form XML reader is not available on this SAP system." };
    }
  }
  if (object.objectType === "TABU") return readCustomizingRows(reader, server, object);
  return null;
}

async function genericXml(reader, server, type, name, number) {
  const result = await reader.call(server, "SVRS_GET_VERSION_XML", { IV_OBJNAME: name, IV_OBJTYPE: type, IV_VERSNO: number });
  const payload = result.EV_XML_DATA;
  return payload?.length ? Buffer.from(payload).toString("utf8") : undefined;
}

async function readCustomizingRows(reader, server, object) {
  const table = object.objectName;
  if (!/^(?:\/[A-Z0-9_]+\/)?[A-Z][A-Z0-9_]*$/.test(table) || table.length > 30) throw new Error("Invalid transported table name.");
  if (sensitivePolicy.denied_tables.includes(table)) return { tables: {}, incomplete: "SAP data policy does not permit reading this transported table." };
  const keys = await readTable(reader, reader.server, "E071K", ["PGMID", "OBJECT", "OBJNAME", "TABKEY"], [`TRKORR = ${quote(object.task)}`, `AND OBJNAME = ${quote(table)}`], 101);
  const incomplete = message => ({ tables: { E071K: [{ KEY_COUNT: keys.length }] }, incomplete: message });
  if (!keys.length) return incomplete("No exact CTS table keys were returned for this object.");
  if (keys.length > 100 || keys.some(row => !row.TABKEY || row.TABKEY.includes("*"))) return incomplete("Generic or large CTS key sets cannot be compared as individual table records.");
  const definition = await reader.call(server, "DDIF_FIELDINFO_GET", { TABNAME: table, LANGU: "E", DFIES_TAB: [] });
  const allFields = (definition.DFIES_TAB || []).filter(field => field.FIELDNAME && !field.FIELDNAME.startsWith("."));
  const isSensitive = field => sensitivePolicy.sensitive_field_patterns.some(pattern => field.FIELDNAME.includes(pattern));
  if (allFields.some(field => field.KEYFLAG === "X" && isSensitive(field))) return { tables: {}, incomplete: "SAP data policy does not permit displaying the sensitive transport key." };
  const fields = allFields.filter(field => !isSensitive(field));
  const keyFields = fields.filter(field => field.KEYFLAG === "X");
  const supportedKeys = new Set(["CHAR", "NUMC", "CLNT", "LANG", "CUKY", "UNIT", "DATS", "TIMS", "ACCP"]);
  if (!keyFields.length || keyFields.some(field => !supportedKeys.has(field.DATATYPE) || !Number(field.LENG))) return incomplete("The table has a non-character or unsupported key format.");
  if (fields.some(field => ["RAW", "LRAW", "LCHR", "STRING", "XSTRING", "RAWSTRING"].includes(field.DATATYPE) || Number(field.OUTPUTLEN || field.LENG) > 400)) return incomplete("The table contains fields that need a dedicated binary or long-text reader.");
  const chunks = []; let chunk = [], width = 0;
  for (const field of fields) {
    const length = Number(field.OUTPUTLEN || field.LENG) + 1;
    if (width + length > 400 && chunk.length) { chunks.push(chunk); chunk = []; width = 0; }
    chunk.push(field.FIELDNAME); width += length;
  }
  if (chunk.length) chunks.push(chunk);
  const records = [];
  const uniqueKeys = [...new Set(keys.map(row => row.TABKEY))];
  for (const rawKey of uniqueKeys) {
    const keyLength = keyFields.reduce((sum, field) => sum + Number(field.LENG), 0);
    if (keyLength > 120 || rawKey.length > keyLength) return incomplete("The stored transport key does not match the active DDIC key definition.");
    const packed = rawKey.padEnd(keyLength, " ");
    let offset = 0;
    const conditions = keyFields.map((field, index) => {
      const value = packed.slice(offset, offset + Number(field.LENG));
      offset += Number(field.LENG);
      const key = field.DATATYPE === "CLNT" ? reader.clientNumber(server) : value;
      return `${index ? "AND " : ""}${field.FIELDNAME} = ${quote(key)}`;
    });
    if (conditions.some(condition => condition.length > 72)) return incomplete("A transport key exceeds the RFC filter length.");
    let record = null;
    for (const fieldNames of chunks) {
      const rows = await reader.readTransportedRow(server, table, fieldNames, conditions);
      if (rows.length > 1) return incomplete("The current key resolves to more than one table entry.");
      if (!rows.length) { record = null; break; }
      record = { ...record, ...rows[0] };
    }
    if (record) { delete record.MANDT; records.push({ ...record, __TRANSPORT_KEY: rawKey }); }
  }
  return { tables: { [table]: records }, coveredKeys: uniqueKeys, omittedSensitiveFields: allFields.length - fields.length };
}

export async function readObjectChange(reader, input, snapshot) {
  const object = await validateTransportObject(reader, input);
  const baseline = input.baseline || "sap";
  if (!["sap", "snapshot", "QA", "PRD"].includes(baseline)) throw new Error("Invalid comparison baseline.");
  const type = versions[object.objectType];
  const kind = sourceTables[type] ? "source" : object.objectType === "SSFO" ? "form" : object.objectType === "TABU" ? "customizing" : "properties";
  const base = { baseline, kind };
  const active = { label: "Active development version", system: reader.system };
  let after, before, beforeVersion, entries, baselineIssue;
  const context = baseline === "sap" ? await transportContext(reader, object) : { relatedTasks: [], startedAt: undefined };
  if (type) {
    entries = await directory(reader, reader.server, type, object.objectName);
    if (!entries.numbers.includes("99998")) {
      if (object.objectFunction !== "D") {
        if (baseline === "sap" && await firstTransportEvidence(reader, object, context, entries)) return { ...base, status: "new", summary: "New Object", message: "SAP repository and transport history confirm the new object. Its active version content is unavailable." };
        return { ...base, status: "baseline_unavailable", summary: "Active version unavailable", message: "SAP did not return an active version for this object." };
      }
      active.label = "Deleted in transport";
      after = { source: sourceTables[type] ? [] : undefined, tables: {} };
    } else {
      Object.assign(active, versionMetadata(entries.rows.find(row => row.VERSNO === "00000"), "99998", reader.system, "Active development version"));
      after = await versionPayload(reader, reader.server, type, object.objectName, "99998");
    }
    if (baseline === "sap") {
      const previous = chooseHistoricalVersion(entries, object.parent, object.task, context.relatedTasks, context.startedAt);
      if (previous) {
        beforeVersion = versionMetadata(previous, previous.VERSNO, reader.system, "Previous SAP version");
        before = await versionPayload(reader, reader.server, type, object.objectName, previous.VERSNO);
      }
    } else if (baseline === "QA" || baseline === "PRD") {
      const entries = await directory(reader, `SAP_${baseline}`, type, object.objectName);
      if (entries.numbers.includes("99998")) {
        beforeVersion = versionMetadata(entries.rows.find(row => row.VERSNO === "00000"), "99998", baseline, "Target system active version");
        before = await versionPayload(reader, `SAP_${baseline}`, type, object.objectName, "99998");
      }
    }
  } else {
    after = await currentProperties(reader, reader.server, object);
    if (!after) {
      try {
        entries = await directory(reader, reader.server, object.objectType, object.objectName);
        if (entries.numbers.includes("99998")) {
          const currentXml = await genericXml(reader, reader.server, object.objectType, object.objectName, "99998");
          if (currentXml) {
            const previous = baseline === "sap" ? chooseHistoricalVersion(entries, object.parent, object.task, context.relatedTasks, context.startedAt) : undefined;
            const beforeXml = previous ? await genericXml(reader, reader.server, object.objectType, object.objectName, previous.VERSNO) : undefined;
            const isNew = !beforeXml && baseline === "sap" && await firstTransportEvidence(reader, object, context, entries);
            const properties = compareForms(beforeXml, currentXml, !beforeXml);
            return { ...base, after: { ...active, version: "99998" }, before: previous && beforeXml ? versionMetadata(previous, previous.VERSNO, reader.system, "Previous SAP version") : undefined, status: isNew ? "new" : !beforeXml ? "baseline_unavailable" : properties.length ? "changed" : "unchanged", summary: isNew ? "New Object" : !beforeXml ? "Baseline unavailable" : properties.length ? `${properties.length} properties changed` : "No changes detected", properties };
          }
        }
      } catch (error) { if (!isMissing(error)) throw error; }
      if (baseline === "sap" && await firstTransportEvidence(reader, object, context, entries)) return { ...base, status: "new", summary: "New Object", message: "SAP repository and transport history confirm the new object. A definition reader is not available for this object type." };
      return { ...base, status: "unsupported", summary: "Unsupported object type", message: "SAP did not return a versioned definition for this object type." };
    }
    if ((baseline === "QA" || baseline === "PRD") && !after.incomplete) {
      before = await currentProperties(reader, `SAP_${baseline}`, object);
      if (before?.incomplete) { baselineIssue = before.incomplete; before = undefined; }
      if (before) beforeVersion = { label: "Target system active definition", system: baseline };
    }
  }
  if ((baseline === "snapshot" || (baseline === "sap" && !type && !before)) && snapshot?.payload && !after.incomplete) {
    before = snapshot.payload;
    if (object.objectType === "TABU") {
      if (!after.coveredKeys.every(key => before.coveredKeys?.includes(key))) {
        return { ...base, baseline: "snapshot", after: active, status: "baseline_unavailable", summary: "Baseline unavailable", message: "The previous release snapshot does not cover all keys in this transport.", properties: compareProperties({}, after.tables, true), currentSnapshot: after };
      }
      before = { ...before, tables: { [object.objectName]: (before.tables[object.objectName] || []).filter(row => after.coveredKeys.includes(row.__TRANSPORT_KEY)) } };
    }
    beforeVersion = { label: "Previous release snapshot", system: reader.system, transport: snapshot.trkorr, date: snapshot.capturedAt };
    base.baseline = "snapshot";
  }
  if (!before && !after.incomplete && baseline === "sap" && await firstTransportEvidence(reader, object, context, entries)) {
    const diff = after.source !== undefined ? compareSource([], after.source) : {};
    const properties = after.formXml ? compareForms(null, after.formXml, true) : compareProperties({}, after.tables, true);
    return { ...base, ...diff, after: active, status: "new", summary: "New Object", message: "First recorded transport of this object; no earlier comparison version was found.", properties, currentSnapshot: after };
  }
  if (after.incomplete || !before) return { ...base, after: active, status: "baseline_unavailable", summary: "Baseline unavailable", message: [after.incomplete || baselineIssue || "No previous definition was returned for the selected comparison baseline.", after.omittedSensitiveFields ? "Sensitive fields were excluded according to SAP data policy." : ""].filter(Boolean).join(" "), properties: after.formXml ? compareForms(null, after.formXml, true) : compareProperties({}, after.tables, true), currentSnapshot: after.incomplete ? undefined : after };
  if (after.formXml || before.formXml) {
    if (!after.formXml || !before.formXml) return { ...base, before: beforeVersion, after: active, status: "baseline_unavailable", summary: "Baseline unavailable", message: "The previous snapshot does not contain a complete Smart Form definition.", currentSnapshot: after };
    const properties = compareForms(before.formXml, after.formXml);
    const changedNodes = new Set(properties.map(property => property.section)).size;
    return { ...base, before: beforeVersion, after: active, status: changedNodes ? "changed" : "unchanged", summary: changedNodes ? `${changedNodes} form nodes changed` : "No changes detected", properties, currentSnapshot: after };
  }
  const diff = after.source !== undefined && before.source !== undefined ? compareSource(before.source, after.source) : {};
  const properties = compareProperties(before.tables, after.tables);
  const changed = Boolean(diff.added || diff.removed || properties.length);
  const summary = diff.added !== undefined && (diff.added || diff.removed) ? `+${diff.added} / −${diff.removed} lines${properties.length ? ` · ${properties.length} properties` : ""}` : properties.length ? `${properties.length} properties changed` : "No changes detected";
  return { ...base, ...diff, properties, before: beforeVersion, after: active, status: changed ? "changed" : "unchanged", summary, message: after.omittedSensitiveFields ? "Sensitive fields were excluded according to SAP data policy." : undefined, currentSnapshot: after };
}
