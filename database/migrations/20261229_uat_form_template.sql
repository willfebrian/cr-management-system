-- UAT form templates: widen the kind checks created with the original tables.
ALTER TABLE docx_template_versions DROP CONSTRAINT IF EXISTS docx_template_versions_kind_check;
ALTER TABLE docx_template_versions ADD CONSTRAINT docx_template_versions_kind_check
  CHECK (kind IN ('single','project','user','uat'));
ALTER TABLE docx_template_assignments DROP CONSTRAINT IF EXISTS docx_template_assignments_kind_check;
ALTER TABLE docx_template_assignments ADD CONSTRAINT docx_template_assignments_kind_check
  CHECK (kind IN ('single','project','user','uat'));
ALTER TABLE docx_template_assignments DROP CONSTRAINT IF EXISTS docx_template_assignments_check;
ALTER TABLE docx_template_assignments ADD CONSTRAINT docx_template_assignments_check
  CHECK ((kind = 'project' AND project_id IS NOT NULL AND issue_id IS NULL)
    OR (kind IN ('single','user','uat') AND issue_id IS NOT NULL AND project_id IS NULL));
