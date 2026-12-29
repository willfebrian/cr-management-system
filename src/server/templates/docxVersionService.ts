import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "../db/pool.js";
import { DOCX_TEMPLATE_KINDS, type DocxTemplateKind, type DocxTemplateVersion } from "../../shared/docxTemplateTypes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const files = {
  single: ["cr_transport/cr_transport.docx", "cr_transport_custom.docx"],
  project: ["cr_transport_project/cr_transport_project.docx", "project_cr_transport_custom.docx"],
  user: ["cr_user/cr_user.docx", "cr_user_custom.docx"],
  uat: ["uat/uat.docx", "uat_custom.docx"]
} as const;
export class DocxVersionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function templateKind(value: unknown): DocxTemplateKind {
  if (!DOCX_TEMPLATE_KINDS.includes(value as DocxTemplateKind)) throw new DocxVersionError(400, "Invalid template type.");
  return value as DocxTemplateKind;
}
export function effectiveDate(value: unknown): string {
  if (typeof value !== "string" || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new DocxVersionError(400, "Provide a valid effective date with an explicit timezone.");
  }
  return new Date(value).toISOString();
}
export function chooseTemplate<T extends { effectiveFrom: string | null; enabled: boolean; deletedAt: string | null; version: number }>(versions: T[], sourceDate: string): T | undefined {
  const time = Date.parse(sourceDate);
  return versions.filter(v => v.version > 0 && v.enabled && !v.deletedAt && v.effectiveFrom && Date.parse(v.effectiveFrom) <= time)
    .sort((a,b) => Date.parse(b.effectiveFrom!) - Date.parse(a.effectiveFrom!))[0] || versions.find(v => v.version === 0);
}
const hash = (content: Buffer) => createHash("sha256").update(content).digest("hex");
async function seed(client: PoolClient, kind: DocxTemplateKind) {
  const existing = await client.query("SELECT id FROM docx_template_versions WHERE kind=$1 AND version=0", [kind]);
  if (existing.rowCount) return;
  const content = fs.readFileSync(path.join(root, "templates", files[kind][0]));
  await client.query(`INSERT INTO docx_template_versions(kind,version,filename,content,checksum,uploaded_by)
    VALUES($1,0,$2,$3,$4,'System')`, [kind,path.basename(files[kind][0]),content,hash(content)]);
  const legacy = path.join(root,"uploads","templates",files[kind][1]);
  if (fs.existsSync(legacy)) {
    const data = fs.readFileSync(legacy);
    await client.query(`INSERT INTO docx_template_versions(kind,version,filename,content,checksum,effective_from,uploaded_by,notes)
      VALUES($1,1,$2,$3,$4,'1900-01-01T00:00:00Z','Legacy import','Imported existing custom template; prior generation history is unavailable.')`,
      [kind,path.basename(legacy),data,hash(data)]);
  }
}
export async function templateTransaction<T>(kind: DocxTemplateKind, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize selection, first-generation assignments and schedule changes across server processes.
    await client.query("SELECT pg_advisory_xact_lock(674201, $1)", [DOCX_TEMPLATE_KINDS.indexOf(kind)]);
    await seed(client,kind);
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") throw new DocxVersionError(409,"Another non-deleted version already uses this effective date. Reload and choose a different date.");
    throw error;
  } finally { client.release(); }
}
export async function initializeDocxVersions() {
  for (const kind of DOCX_TEMPLATE_KINDS) await templateTransaction(kind, async () => {});
}
async function audit(client: PoolClient, actor: string, action: string, kind: DocxTemplateKind, metadata: unknown) {
  await client.query(`INSERT INTO activity_logs(activity_type,action,username,description,metadata)
    VALUES('setting',$1,$2,$3,$4)`, [action,actor,`${action} for ${kind} document template`,JSON.stringify(metadata)]);
}
export async function listTemplateVersions(kind: DocxTemplateKind): Promise<DocxTemplateVersion[]> {
  return templateTransaction(kind,async client => {
    const {rows} = await client.query(`SELECT v.id::int, v.kind, v.version, v.filename,
      v.effective_from AS "effectiveFrom", v.enabled, v.deleted_at AS "deletedAt", v.notes,
      v.uploaded_by AS "uploadedBy", v.uploaded_at AS "uploadedAt", v.updated_at AS "updatedAt",
      octet_length(v.content) AS "sizeBytes", count(a.id)::int AS "savedCount"
      FROM docx_template_versions v LEFT JOIN docx_template_assignments a ON a.template_version_id=v.id
      WHERE v.kind=$1 GROUP BY v.id ORDER BY v.version DESC`,[kind]);
    const normalized = rows.map(row => ({...row, effectiveFrom: row.effectiveFrom?.toISOString() || null,
      deletedAt: row.deletedAt?.toISOString() || null, uploadedAt: row.uploadedAt.toISOString(),updatedAt:row.updatedAt.toISOString(),coverageUntil:null}));
    const enabled = normalized.filter(v=>v.version>0 && v.enabled && !v.deletedAt).sort((a,b)=>a.effectiveFrom!.localeCompare(b.effectiveFrom!));
    enabled.forEach((v,i)=> {v.coverageUntil=enabled[i+1]?.effectiveFrom || null;});
    return normalized;
  });
}
export async function validateDocx(content: Buffer) {
  if (content.length === 0 || content.length > 8*1024*1024) throw new DocxVersionError(400,"Template must be between 1 byte and 8 MB.");
  try {
    const {readZipEntries} = await import("./crTransportTemplateService.js");
    const entries=readZipEntries(content);
    if (!entries.some(e=>e.name==="word/document.xml") || !entries.some(e=>e.name==="[Content_Types].xml")) throw new Error();
    if (entries.some(e=>e.name.endsWith("vbaProject.bin"))) throw new Error();
  } catch { throw new DocxVersionError(400,"Invalid DOCX template. Upload a valid Word document without macros."); }
}
export async function uploadTemplateVersion(kind: DocxTemplateKind, input: {contentBase64?: unknown; filename?: unknown; effectiveFrom?: unknown; notes?: unknown}, actor: string) {
  const at=effectiveDate(input.effectiveFrom);
  if (typeof input.filename!=="string" || !input.filename.toLowerCase().endsWith(".docx")) throw new DocxVersionError(400,"A .docx filename is required.");
  if (typeof input.contentBase64!=="string") throw new DocxVersionError(400,"Missing file content.");
  const encoded=input.contentBase64.replace(/^data:.*?;base64,/, "");
  if (encoded.length>12*1024*1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new DocxVersionError(400,"Invalid file content or file too large.");
  const content=Buffer.from(encoded,"base64"); await validateDocx(content);
  return templateTransaction(kind,async client=> {
    const {rows}=await client.query(`INSERT INTO docx_template_versions(kind,version,filename,content,checksum,effective_from,uploaded_by,notes)
      SELECT $1,coalesce(max(version),0)+1,$2,$3,$4,$5,$6,$7 FROM docx_template_versions WHERE kind=$1 RETURNING id::int,version`,
      [kind,path.basename(input.filename as string),content,hash(content),at,actor,typeof input.notes==="string"?input.notes.slice(0,4000):""]);
    await audit(client,actor,"upload_docx_template",kind,{...rows[0],effectiveFrom:at});
    return rows[0];
  });
}
export async function updateTemplateVersion(kind: DocxTemplateKind,id: number,input: {effectiveFrom?: unknown; enabled?: unknown; expectedUpdatedAt?: unknown},actor: string,remove=false) {
  return templateTransaction(kind,async client=> {
    const {rows}=await client.query("SELECT * FROM docx_template_versions WHERE kind=$1 AND id=$2 FOR UPDATE",[kind,id]);
    const before=rows[0]; if(!before) throw new DocxVersionError(404,"Template version not found.");
    if(before.version===0) throw new DocxVersionError(400,"System Default cannot be modified or deleted.");
    if(before.deleted_at) throw new DocxVersionError(409,"This version has already been deleted.");
    if(typeof input.expectedUpdatedAt!=="string" || Date.parse(input.expectedUpdatedAt)!==before.updated_at.getTime()) throw new DocxVersionError(409,"This version has changed. Reload before saving.");
    if(input.enabled!==undefined && typeof input.enabled!=="boolean") throw new DocxVersionError(400,"Enabled must be a boolean.");
    const at=input.effectiveFrom===undefined?before.effective_from:effectiveDate(input.effectiveFrom);
    await client.query(`UPDATE docx_template_versions SET effective_from=$3,enabled=$4,deleted_at=$5,updated_at=clock_timestamp() WHERE kind=$1 AND id=$2`,
      [kind,id,at,input.enabled??before.enabled,remove?new Date():null]);
    await audit(client,actor,remove?"delete_docx_template":"update_docx_template",kind,{id,before:{effectiveFrom:before.effective_from,enabled:before.enabled},after:{effectiveFrom:at,enabled:input.enabled??before.enabled,deleted:remove}});
  });
}
export async function downloadTemplateVersion(kind: DocxTemplateKind,id?: number) {
  return templateTransaction(kind,async client=> {
    const {rows}=await client.query("SELECT id,filename,content FROM docx_template_versions WHERE kind=$1 AND "+(id===undefined?"version=0":"id=$2"),id===undefined?[kind]:[kind,id]);
    if(!rows[0]) throw new DocxVersionError(404,"Template version not found."); return rows[0] as {id:number;filename:string;content:Buffer};
  });
}
export async function templateUsage(kind: DocxTemplateKind,id: number) {
  return templateTransaction(kind,async client=> {
    const {rows}=await client.query(`SELECT coalesce(a.issue_id,a.project_id)::int AS "entityId",
      coalesce(p.project_key,'Issue '||h.issue_no||'-'||h.sub_issue_no) AS label,
      a.source_created_at AS "sourceCreatedAt",a.generated_at AS "generatedAt"
      FROM docx_template_assignments a LEFT JOIN issue_headers h ON h.id=a.issue_id
      LEFT JOIN project_headers p ON p.id=a.project_id WHERE a.kind=$1 AND a.template_version_id=$2 ORDER BY a.generated_at DESC`,[kind,id]);
    return rows;
  });
}
export async function withDocumentTemplate<T>(kind: DocxTemplateKind,entityId:number,build:(content:Buffer)=>Promise<T>): Promise<T> {
  return templateTransaction(kind,async client=> {
    const project=kind==="project",column=project?"project_id":"issue_id";
    const saved=await client.query(`SELECT v.* FROM docx_template_assignments a JOIN docx_template_versions v ON v.id=a.template_version_id
      WHERE a.kind=$1 AND a.${column}=$2`,[kind,entityId]);
    if(saved.rows[0]) return build(saved.rows[0].content);
    const entity=await client.query(project?"SELECT created_at AS source_date FROM project_headers WHERE id=$1":"SELECT coalesce(create_issue_date,created_at) AS source_date FROM issue_headers WHERE id=$1",[entityId]);
    if(!entity.rows[0]) throw new DocxVersionError(404,project?"Project not found.":"Issue not found.");
    const sourceDate=entity.rows[0].source_date;
    if (new Date(sourceDate).getTime()>Date.now()) throw new DocxVersionError(400,"Cannot generate a document before its creation date.");
    const {rows}=await client.query(`SELECT * FROM docx_template_versions WHERE kind=$1 AND
      (version=0 OR (enabled AND deleted_at IS NULL AND effective_from<=$2))
      ORDER BY version=0,effective_from DESC LIMIT 1`,[kind,sourceDate]);
    if(!rows[0]) throw new DocxVersionError(500,"System Default snapshot is missing.");
    // Save the assignment only after the document has been built successfully.
    const document=await build(rows[0].content);
    await client.query(`INSERT INTO docx_template_assignments(kind,${column},template_version_id,source_created_at) VALUES($1,$2,$3,$4)`,[kind,entityId,rows[0].id,sourceDate]);
    return document;
  });
}
