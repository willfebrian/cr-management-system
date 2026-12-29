import { randomUUID } from "node:crypto";
import { raw, Router, type RequestHandler } from "express";
import { CR_DOCUMENT_KINDS, CR_DOCUMENT_MAX_BYTES, CR_DOCUMENT_UPLOAD_MEDIA_TYPE, type CrDocument } from "../../shared/crDocuments.js";
import { requirePermission } from "../auth/middleware.js";
import { pool } from "../db/pool.js";

const documentFields = `
  id, filename, document_kind AS kind, media_type AS "mediaType", size_bytes AS "sizeBytes",
  uploaded_by AS "uploadedBy", created_at AS "createdAt"
`;
const readUpload = raw({
  type: CR_DOCUMENT_UPLOAD_MEDIA_TYPE,
  limit: CR_DOCUMENT_MAX_BYTES,
  inflate: false
});
const parseUpload: RequestHandler = (req, res, next) => {
  readUpload(req, res, (error?: { status?: number }) => {
    if (!error) return next();
    const status = error.status ?? 400;
    const message = status === 413 ? "File exceeds the 10 MB limit." : "Could not read the uploaded file.";
    res.status(status).json({ message });
  });
};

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
        FROM cr_documents
        WHERE sap_system_code = $1 AND trkorr = $2 AND EXISTS (${target})
        ORDER BY created_at DESC, id DESC
      `, res.locals.documentTarget);
      res.json({ rows });
    } catch (error) { next(error); }
  });

  routes.post("/", requirePermission("issue.edit"), parseUpload, async (req, res, next) => {
    try {
      const kind = req.query.kind;
      if (typeof kind !== "string" || !Object.hasOwn(CR_DOCUMENT_KINDS, kind)) {
        return res.status(400).json({ message: `Choose a document type: ${Object.values(CR_DOCUMENT_KINDS).join(", ")}.` });
      }
      const filename = typeof req.query.filename === "string" ? req.query.filename.trim() : "";
      if (!filename || filename.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(filename)) {
        return res.status(400).json({ message: "A valid filename is required." });
      }
      const content = req.body;
      if (!/\.pdf$/i.test(filename) || !req.is(CR_DOCUMENT_UPLOAD_MEDIA_TYPE)
          || !Buffer.isBuffer(content) || content.toString("utf8", 0, 5) !== "%PDF-") {
        return res.status(415).json({ message: "Upload a valid PDF file." });
      }
      const { rows } = await pool.query<CrDocument>(`
        INSERT INTO cr_documents (sap_system_code, trkorr, id, filename, media_type, size_bytes, content, uploaded_by, document_kind)
        SELECT $1, $2, $4, $5, $6, $7, $8, $9, $10 WHERE EXISTS (${target})
        RETURNING ${documentFields}
      `, [...res.locals.documentTarget, randomUUID(), filename, CR_DOCUMENT_UPLOAD_MEDIA_TYPE, content.length, content, req.authUser!.username, kind]);
      if (!rows.length) return res.status(404).json({ message: "The CR is unavailable or is no longer linked to this issue." });
      res.status(201).json({ document: rows[0] });
    } catch (error) { next(error); }
  });

  routes.get("/:documentId", async (req, res, next) => {
    try {
      const { documentId } = req.params;
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(documentId)) {
        return res.status(404).json({ message: "Document not found." });
      }
      const { rows: [file] } = await pool.query<CrDocument & { content: Buffer }>(`
        SELECT ${documentFields}, content FROM cr_documents
        WHERE sap_system_code = $1 AND trkorr = $2 AND id = $4 AND EXISTS (${target})
      `, [...res.locals.documentTarget, documentId]);
      if (!file) return res.status(404).json({ message: "Document not found." });
      if (req.query.preview === "1") {
        return res.json({ contentBase64: file.content.toString("base64") });
      }
      const disposition = req.query.download === "1" ? "attachment" : "inline";
      const filename = encodeURIComponent(file.filename).replace(/['()*]/g, char =>
        `%${char.charCodeAt(0).toString(16)}`
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${filename}`);
      res.type(file.mediaType).send(file.content);
    } catch (error) { next(error); }
  });
  return routes;
}
