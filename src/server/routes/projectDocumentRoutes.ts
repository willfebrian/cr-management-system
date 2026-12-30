import { randomUUID } from "node:crypto";
import { Router, type Request, type RequestHandler } from "express";
import type { PoolClient } from "pg";
import { CR_DOCUMENT_UPLOAD_MEDIA_TYPE, type ProjectDocument, type ProjectDocumentCr, type ProjectDocumentScope } from "../../shared/crDocuments.js";
import { requirePermission } from "../auth/middleware.js";
import { recordActivityLog } from "../db/auditRepository.js";
import { pool } from "../db/pool.js";
import { documentFields, isDocumentId, parseUpload, readDocumentUpload, sendDocument } from "./crDocumentRoutes.js";

type Queryable = Pick<PoolClient, "query">;

/** CRs of the Project ($1), leaving out cancelled Issues because they need no documents. */
const projectCrs = `
  SELECT DISTINCT cr.sap_system_code, cr.trkorr
  FROM project_issue_links link
  JOIN issue_headers issue ON issue.id = link.issue_id AND lower(coalesce(issue.issue_status, '')) <> 'cancelled'
  JOIN issue_cr_links cr ON cr.issue_id = issue.id
  WHERE link.project_id = $1
`;
/** Documents stored on the Project, plus CR documents that apply to one of its CRs. */
const inProject = `(d.project_id = $1 OR EXISTS (
  SELECT 1 FROM cr_document_targets t JOIN (${projectCrs}) c USING (sap_system_code, trkorr) WHERE t.document_id = d.id
))`;

class DocumentScopeError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) { super(message); }
}

/** Accepts "project" or a list of CR keys (SYSTEM/TRKORR). */
export function parseDocumentScope(value: unknown): ProjectDocumentScope {
  if (value === "project") return value;
  const keys = (Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [])
    .map(key => String(key).trim().toUpperCase()).filter(Boolean);
  if (!keys.length || keys.some(key => !/^[\w-]{1,40}\/[\w-]{1,40}$/.test(key))) {
    throw new DocumentScopeError("Choose the whole Project or at least one CR.", 400);
  }
  return [...new Set(keys)];
}

async function requireOpenProject(db: Queryable, projectId: number) {
  const { rows: [project] } = await db.query("SELECT project_key, project_status FROM project_headers WHERE id = $1 FOR SHARE", [projectId]);
  if (!project) throw new DocumentScopeError("Project not found.", 404);
  if (project.project_status === "cancelled") throw new DocumentScopeError("A cancelled Project cannot be changed.", 409);
  return project.project_key as string;
}

async function linkSelectedCrs(db: Queryable, projectId: number, documentId: string, scope: ProjectDocumentScope, username: string) {
  if (scope === "project") return;
  const { rowCount } = await db.query(`
    INSERT INTO cr_document_links (document_id, sap_system_code, trkorr, linked_by)
    SELECT $2, sap_system_code, trkorr, $4 FROM (${projectCrs}) c
    WHERE sap_system_code || '/' || trkorr = ANY($3::text[])
  `, [projectId, documentId, scope, username]);
  if (rowCount !== scope.length) throw new DocumentScopeError("A selected CR is no longer part of this Project.", 409);
}

async function findDocument(projectId: number, documentId: string) {
  const { rows: [document] } = await pool.query<ProjectDocument>(`${listSql} AND d.id = $2`, [projectId, documentId]);
  return document;
}

const listSql = `
  SELECT ${documentFields}, ARRAY(
    SELECT t.sap_system_code || '/' || t.trkorr FROM cr_document_targets t JOIN (${projectCrs}) c USING (sap_system_code, trkorr)
    WHERE t.document_id = d.id ORDER BY t.trkorr
  ) AS "crKeys"
  FROM cr_documents d WHERE ${inProject}
`;

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function log(req: Request, action: string, description: string) {
  return recordActivityLog({
    activityType: "project", action, description,
    username: req.authUser?.username || "system", userId: req.authUser?.id || null, ipAddress: req.ip
  });
}

function handle(handler: (...args: Parameters<RequestHandler>) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(error => {
      if (error instanceof DocumentScopeError) return res.status(error.status).json({ message: error.message });
      next(error);
    });
  };
}

export const projectDocumentRoutes = Router({ mergeParams: true });

projectDocumentRoutes.use((req, res, next) => {
  const id = Number((req.params as Record<string, string>).id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ message: "Invalid Project reference." });
  res.setHeader("Cache-Control", "private, no-store");
  res.locals.projectId = id;
  next();
});

projectDocumentRoutes.get("/", requirePermission("project.view"), handle(async (_req, res) => {
  const { projectId } = res.locals;
  const [documents, crs] = await Promise.all([
    pool.query<ProjectDocument>(`${listSql} ORDER BY d.created_at DESC, d.id DESC`, [projectId]),
    pool.query<ProjectDocumentCr>(`
      SELECT DISTINCT ON (cr.trkorr, cr.sap_system_code)
             cr.sap_system_code || '/' || cr.trkorr AS key, cr.trkorr, issue.id::int AS "issueId",
             issue.issue_no::text || '-' || issue.sub_issue_no AS "issueKey", issue.issue_name AS "issueName"
      FROM project_issue_links link
      JOIN issue_headers issue ON issue.id = link.issue_id AND lower(coalesce(issue.issue_status, '')) <> 'cancelled'
      JOIN issue_cr_links cr ON cr.issue_id = issue.id
      WHERE link.project_id = $1
      ORDER BY cr.trkorr, cr.sap_system_code, issue.id
    `, [projectId])
  ]);
  res.json({ rows: documents.rows, crs: crs.rows });
}));

projectDocumentRoutes.post("/", requirePermission("project.edit"), parseUpload, handle(async (req, res) => {
  const { projectId } = res.locals;
  const upload = readDocumentUpload(req, res);
  if (!upload) return;
  const scope = parseDocumentScope(req.query.scope);
  const id = randomUUID();
  const username = req.authUser!.username;
  const projectKey = await inTransaction(async client => {
    const key = await requireOpenProject(client, projectId);
    await client.query(`
      INSERT INTO cr_documents (id, project_id, project_wide, filename, media_type, size_bytes, content, uploaded_by, document_kind)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [id, projectId, scope === "project", upload.filename, CR_DOCUMENT_UPLOAD_MEDIA_TYPE, upload.content.length, upload.content, username, upload.kind]);
    await linkSelectedCrs(client, projectId, id, scope, username);
    return key;
  });
  await log(req, "upload_project_document", `Uploaded "${upload.filename}" to ${projectKey} (${scope === "project" ? "whole project" : scope.join(", ")})`);
  res.status(201).json({ document: await findDocument(projectId, id) });
}));

projectDocumentRoutes.patch("/:documentId", requirePermission("project.edit"), handle(async (req, res) => {
  const { projectId } = res.locals;
  const { documentId } = req.params;
  if (!isDocumentId(documentId)) return res.status(404).json({ message: "Document not found." });
  const scope = parseDocumentScope(req.body?.scope);
  const username = req.authUser!.username;
  const change = await inTransaction(async client => {
    const projectKey = await requireOpenProject(client, projectId);
    const { rows: [document] } = await client.query(
      `SELECT d.filename, d.project_id FROM cr_documents d WHERE d.id = $2 AND ${inProject} FOR UPDATE OF d`, [projectId, documentId]);
    if (!document) throw new DocumentScopeError("Document not found.", 404);
    if (document.project_id && Number(document.project_id) !== projectId) {
      throw new DocumentScopeError("This document belongs to another Project. Change it there.", 409);
    }
    // Only this Project's CRs are replaced: a file shared with CRs outside the Project stays linked to them.
    await client.query(`DELETE FROM cr_document_links l USING (${projectCrs}) c
      WHERE l.document_id = $2 AND l.sap_system_code = c.sap_system_code AND l.trkorr = c.trkorr`, [projectId, documentId]);
    await client.query(`
      UPDATE cr_documents d SET project_id = $1, project_wide = $3,
        sap_system_code = CASE WHEN own.in_project THEN NULL ELSE d.sap_system_code END,
        trkorr = CASE WHEN own.in_project THEN NULL ELSE d.trkorr END
      FROM (SELECT EXISTS (SELECT 1 FROM (${projectCrs}) c JOIN cr_documents x USING (sap_system_code, trkorr) WHERE x.id = $2) AS in_project) own
      WHERE d.id = $2
    `, [projectId, documentId, scope === "project"]);
    await linkSelectedCrs(client, projectId, documentId, scope, username);
    return { projectKey, filename: document.filename as string };
  });
  await log(req, "change_project_document_scope", `Changed "${change.filename}" in ${change.projectKey} to ${scope === "project" ? "whole project" : scope.join(", ")}`);
  res.json({ document: await findDocument(projectId, documentId) });
}));

projectDocumentRoutes.get("/:documentId", requirePermission("project.view"), handle(async (req, res) => {
  const { documentId } = req.params;
  if (!isDocumentId(documentId)) return res.status(404).json({ message: "Document not found." });
  const { rows: [file] } = await pool.query(`
    SELECT d.filename, d.media_type AS "mediaType", d.content FROM cr_documents d WHERE d.id = $2 AND ${inProject}
  `, [res.locals.projectId, documentId]);
  if (!file) return res.status(404).json({ message: "Document not found." });
  sendDocument(req, res, file);
}));
