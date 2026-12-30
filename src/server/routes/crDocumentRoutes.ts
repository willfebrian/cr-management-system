import { randomUUID } from "node:crypto";
import { raw, Router, type Request, type RequestHandler, type Response } from "express";
import { CR_DOCUMENT_KINDS, CR_DOCUMENT_MAX_BYTES, CR_DOCUMENT_UPLOAD_MEDIA_TYPE, type CrDocument, type CrDocumentKind } from "../../shared/crDocuments.js";
import { requirePermission } from "../auth/middleware.js";
import { pool } from "../db/pool.js";

export const documentFields = `
  d.id, d.filename, d.document_kind AS kind, d.media_type AS "mediaType", d.size_bytes AS "sizeBytes",
  d.uploaded_by AS "uploadedBy", d.created_at AS "createdAt", d.project_wide AS "projectWide",
  (SELECT json_build_object('id', p.id, 'key', p.project_key, 'name', p.project_name)
    FROM project_headers p WHERE p.id = d.project_id) AS project,
  (SELECT count(*)::int FROM cr_document_targets t WHERE t.document_id = d.id) AS "crCount"
`;
const appliesToCr = `EXISTS (
  SELECT 1 FROM cr_document_targets t WHERE t.document_id = d.id AND t.sap_system_code = $1 AND t.trkorr = $2
)`;
const readUpload = raw({
  type: CR_DOCUMENT_UPLOAD_MEDIA_TYPE,
  limit: CR_DOCUMENT_MAX_BYTES,
  inflate: false
});
export const parseUpload: RequestHandler = (req, res, next) => {
  readUpload(req, res, (error?: { status?: number }) => {
    if (!error) return next();
    const status = error.status ?? 400;
    const message = status === 413 ? "File exceeds the 10 MB limit." : "Could not read the uploaded file.";
    res.status(status).json({ message });
  });
};

export type DocumentUpload = { kind: CrDocumentKind; filename: string; content: Buffer };

/** Validates an upload; answers the request and returns null when it is not acceptable. */
export function readDocumentUpload(req: Request, res: Response): DocumentUpload | null {
  const kind = req.query.kind;
  if (typeof kind !== "string" || !Object.hasOwn(CR_DOCUMENT_KINDS, kind)) {
    res.status(400).json({ message: `Choose a document type: ${Object.values(CR_DOCUMENT_KINDS).join(", ")}.` });
    return null;
  }
  const filename = typeof req.query.filename === "string" ? req.query.filename.trim() : "";
  if (!filename || filename.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(filename)) {
    res.status(400).json({ message: "A valid filename is required." });
    return null;
  }
  const content = req.body;
  if (!/\.pdf$/i.test(filename) || !req.is(CR_DOCUMENT_UPLOAD_MEDIA_TYPE)
      || !Buffer.isBuffer(content) || content.toString("utf8", 0, 5) !== "%PDF-") {
    res.status(415).json({ message: "Upload a valid PDF file." });
    return null;
  }
  return { kind: kind as CrDocumentKind, filename, content };
}

export function isDocumentId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function sendDocument(req: Request, res: Response, file: { filename: string; mediaType: string; content: Buffer }) {
  if (req.query.preview === "1") return res.json({ contentBase64: file.content.toString("base64") });
  const disposition = req.query.download === "1" ? "attachment" : "inline";
  const filename = encodeURIComponent(file.filename).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${filename}`);
  return res.type(file.mediaType).send(file.content);
}

export function createCrDocumentRoutes(fromIssue: boolean) {
  const routes = Router({ mergeParams: true });
  const target = fromIssue
    ? `SELECT 1 FROM issue_cr_links WHERE sap_system_code = $1 AND trkorr = $2 AND issue_id = $3::bigint`
    : `SELECT 1 FROM cr_requests WHERE sap_system_code = $1 AND trkorr = $2 AND $3::bigint IS NULL`;

  routes.use(requirePermission(fromIssue ? "issue.view" : "transport.view"));
  routes.use((req, res, next) => {
    const { system, trkorr, issueId } = req.params;
    if (typeof system !== "string" || !/^[\w-]{1,40}$/.test(system)
        || typeof trkorr !== "string" || !/^[\w-]{1,40}$/.test(trkorr)
        || (fromIssue && (typeof issueId !== "string" || !/^[1-9]\d*$/.test(issueId) || !Number.isSafeInteger(Number(issueId))))) {
      return res.status(400).json({ message: "Invalid CR or issue reference." });
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.locals.documentTarget = [system.toUpperCase(), trkorr.toUpperCase(), issueId ?? null];
    next();
  });

  routes.get("/", async (_req, res, next) => {
    try {
      const { rows } = await pool.query<CrDocument>(`
        SELECT ${documentFields}
        FROM cr_documents d
        WHERE ${appliesToCr} AND EXISTS (${target})
        ORDER BY d.created_at DESC, d.id DESC
      `, res.locals.documentTarget);
      res.json({ rows });
    } catch (error) { next(error); }
  });

  routes.post("/", requirePermission("issue.edit"), parseUpload, async (req, res, next) => {
    try {
      const upload = readDocumentUpload(req, res);
      if (!upload) return;
      const { kind, filename, content } = upload;
      const { rows } = await pool.query<CrDocument>(`
        INSERT INTO cr_documents (sap_system_code, trkorr, id, filename, media_type, size_bytes, content, uploaded_by, document_kind)
        SELECT $1, $2, $4, $5, $6, $7, $8, $9, $10 WHERE EXISTS (${target})
        RETURNING id, filename, document_kind AS kind, media_type AS "mediaType", size_bytes AS "sizeBytes",
          uploaded_by AS "uploadedBy", created_at AS "createdAt", NULL AS project, FALSE AS "projectWide", 1 AS "crCount"
      `, [...res.locals.documentTarget, randomUUID(), filename, CR_DOCUMENT_UPLOAD_MEDIA_TYPE, content.length, content, req.authUser!.username, kind]);
      if (!rows.length) return res.status(404).json({ message: "The CR is unavailable or is no longer linked to this issue." });
      res.status(201).json({ document: rows[0] });
    } catch (error) { next(error); }
  });

  routes.get("/:documentId", async (req, res, next) => {
    try {
      const { documentId } = req.params;
      if (!isDocumentId(documentId)) return res.status(404).json({ message: "Document not found." });
      const { rows: [file] } = await pool.query<{ filename: string; mediaType: string; content: Buffer }>(`
        SELECT d.filename, d.media_type AS "mediaType", d.content FROM cr_documents d
        WHERE d.id = $4 AND ${appliesToCr} AND EXISTS (${target})
      `, [...res.locals.documentTarget, documentId]);
      if (!file) return res.status(404).json({ message: "Document not found." });
      sendDocument(req, res, file);
    } catch (error) { next(error); }
  });
  return routes;
}
