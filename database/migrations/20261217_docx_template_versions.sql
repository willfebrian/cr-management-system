-- Immutable DOCX content and per-document first-generation version assignments.
CREATE TABLE IF NOT EXISTS docx_template_versions (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('single','project','user')),
  version INTEGER NOT NULL CHECK (version >= 0),
  filename TEXT NOT NULL,
  content BYTEA NOT NULL,
  checksum TEXT NOT NULL,
  effective_from TIMESTAMPTZ,
  enabled BOOLEAN NOT NULL DEFAULT true,
  deleted_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(kind, version),
  UNIQUE(id, kind),
  CHECK ((version = 0 AND effective_from IS NULL) OR (version > 0 AND effective_from IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS docx_template_effective_unique
  ON docx_template_versions(kind, effective_from) WHERE deleted_at IS NULL AND version > 0;
CREATE TABLE IF NOT EXISTS docx_template_assignments (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('single','project','user')),
  issue_id BIGINT REFERENCES issue_headers(id) ON DELETE CASCADE,
  project_id BIGINT REFERENCES project_headers(id) ON DELETE CASCADE,
  template_version_id BIGINT NOT NULL,
  source_created_at TIMESTAMPTZ NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(template_version_id,kind) REFERENCES docx_template_versions(id,kind),
  CHECK ((kind = 'project' AND project_id IS NOT NULL AND issue_id IS NULL)
    OR (kind IN ('single','user') AND issue_id IS NOT NULL AND project_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS docx_issue_assignment_unique
  ON docx_template_assignments(kind, issue_id) WHERE issue_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS docx_project_assignment_unique
  ON docx_template_assignments(kind, project_id) WHERE project_id IS NOT NULL;
