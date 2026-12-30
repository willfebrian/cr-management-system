-- A document is stored once. It belongs to a CR (trkorr), to a Project, or to both through links.
ALTER TABLE cr_documents ALTER COLUMN sap_system_code DROP NOT NULL;
ALTER TABLE cr_documents ALTER COLUMN trkorr DROP NOT NULL;
ALTER TABLE cr_documents ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES project_headers(id) ON DELETE RESTRICT;
ALTER TABLE cr_documents ADD COLUMN IF NOT EXISTS project_wide BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cr_documents DROP CONSTRAINT IF EXISTS cr_documents_owner_check;
ALTER TABLE cr_documents ADD CONSTRAINT cr_documents_owner_check CHECK (
  (trkorr IS NULL) = (sap_system_code IS NULL)
  AND (trkorr IS NOT NULL OR project_id IS NOT NULL)
  AND (NOT project_wide OR project_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_cr_documents_project ON cr_documents(project_id) WHERE project_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS cr_document_links (
  document_id UUID NOT NULL REFERENCES cr_documents(id) ON DELETE CASCADE,
  sap_system_code TEXT NOT NULL,
  trkorr TEXT NOT NULL,
  linked_by TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, sap_system_code, trkorr)
);
CREATE INDEX IF NOT EXISTS idx_cr_document_links_transport ON cr_document_links(sap_system_code, trkorr);

-- Every CR a document applies to: its own CR, explicitly selected CRs, and all CRs of a project-wide document.
CREATE OR REPLACE VIEW cr_document_targets AS
  SELECT id AS document_id, sap_system_code, trkorr FROM cr_documents WHERE trkorr IS NOT NULL
  UNION
  SELECT document_id, sap_system_code, trkorr FROM cr_document_links
  UNION
  SELECT document.id, cr.sap_system_code, cr.trkorr
  FROM cr_documents document
  JOIN project_issue_links project_issue ON project_issue.project_id = document.project_id
  JOIN issue_headers issue ON issue.id = project_issue.issue_id AND lower(coalesce(issue.issue_status, '')) <> 'cancelled'
  JOIN issue_cr_links cr ON cr.issue_id = issue.id
  WHERE document.project_wide;
