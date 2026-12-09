-- The caller must set search_path to the selected application schema.
-- Per-module Issue Number counter & OIDC user modules

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS oidc_modules JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE issue_headers
  ADD COLUMN IF NOT EXISTS counter_module_code TEXT;

UPDATE issue_headers
SET counter_module_code = 'ABAP'
WHERE NULLIF(trim(counter_module_code), '') IS NULL;

ALTER TABLE issue_headers
  ALTER COLUMN counter_module_code SET DEFAULT 'ABAP',
  ALTER COLUMN counter_module_code SET NOT NULL;

INSERT INTO issue_module_links (issue_id, module_id)
SELECT ih.id, m.id
FROM issue_headers ih
JOIN module_master m ON upper(trim(m.code)) = 'ABAP'
WHERE ih.counter_module_code = 'ABAP'
  AND NOT EXISTS (
    SELECT 1 FROM issue_module_links im WHERE im.issue_id = ih.id
  )
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  old_con_name TEXT;
BEGIN
  SELECT c.conname INTO old_con_name
  FROM pg_constraint c
  WHERE c.conrelid = 'issue_headers'::regclass
    AND c.contype = 'u'
    AND (
      SELECT array_agg(a.attname::text ORDER BY k.ord)
      FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
    ) = ARRAY['issue_no', 'sub_issue_no'];

  IF old_con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE issue_headers DROP CONSTRAINT %I', old_con_name);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'issue_headers'::regclass
      AND conname = 'issue_headers_counter_module_issue_no_sub_key'
  ) THEN
    ALTER TABLE issue_headers
      ADD CONSTRAINT issue_headers_counter_module_issue_no_sub_key
      UNIQUE (counter_module_code, issue_no, sub_issue_no);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_issue_headers_counter_module_issue_no
  ON issue_headers(counter_module_code, issue_no);
