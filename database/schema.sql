-- The caller must set search_path to the selected application schema.

CREATE TABLE IF NOT EXISTS sap_systems (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  environment TEXT DEFAULT 'Development',
  allow_multiple_logon BOOLEAN DEFAULT FALSE,
  host TEXT,
  system_number TEXT DEFAULT '00',
  client TEXT DEFAULT '100',
  rfc_user TEXT,
  rfc_password TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE sap_systems ADD COLUMN IF NOT EXISTS environment TEXT DEFAULT 'Development';
ALTER TABLE sap_systems ADD COLUMN IF NOT EXISTS allow_multiple_logon BOOLEAN DEFAULT FALSE;
ALTER TABLE sap_systems ADD COLUMN IF NOT EXISTS host TEXT;
ALTER TABLE sap_systems ADD COLUMN IF NOT EXISTS system_number TEXT DEFAULT '00';
ALTER TABLE sap_systems ADD COLUMN IF NOT EXISTS client TEXT DEFAULT '100';
ALTER TABLE sap_systems ADD COLUMN IF NOT EXISTS rfc_user TEXT;
ALTER TABLE sap_systems ADD COLUMN IF NOT EXISTS rfc_password TEXT;

CREATE TABLE IF NOT EXISTS sync_runs (
  id BIGSERIAL PRIMARY KEY,
  sap_system_code TEXT NOT NULL,
  scope_owner TEXT NOT NULL,
  period_type TEXT,
  period_value INTEGER,
  from_date DATE,
  to_date DATE,
  max_rows INTEGER,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  message TEXT,
  request_count INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS period_type TEXT;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS period_value INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS from_date DATE;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS to_date DATE;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS max_rows INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS sync_mode TEXT NOT NULL DEFAULT 'full_period';
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS lookback_days INTEGER;

CREATE TABLE IF NOT EXISTS release_operations (
  id BIGSERIAL PRIMARY KEY,
  trkorr TEXT NOT NULL,
  target_system TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'timed_out')),
  phase TEXT NOT NULL DEFAULT 'queued'
    CHECK (phase IN ('queued', 'releasing_children', 'releasing_parent', 'verifying')),
  message TEXT,
  result JSONB,
  sync_status TEXT NOT NULL DEFAULT 'not_queued'
    CHECK (sync_status IN ('not_queued', 'queued', 'running', 'succeeded', 'failed')),
  sync_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cr_object_change_snapshots (
  target_system text NOT NULL,
  trkorr text NOT NULL,
  pgmid text NOT NULL,
  object_type text NOT NULL,
  object_name text NOT NULL,
  payload jsonb NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (target_system, trkorr, pgmid, object_type, object_name)
);

CREATE INDEX IF NOT EXISTS idx_cr_object_change_snapshots_lookup
  ON cr_object_change_snapshots(target_system, pgmid, object_type, object_name, captured_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_release_operations_active
  ON release_operations(target_system, trkorr)
  WHERE status IN ('queued', 'running');

CREATE INDEX IF NOT EXISTS idx_release_operations_request
  ON release_operations(target_system, trkorr, created_at DESC);

CREATE TABLE IF NOT EXISTS cr_requests (
  sap_system_code TEXT NOT NULL,
  trkorr TEXT NOT NULL,
  parent_request TEXT,
  description TEXT,
  function_code TEXT,
  status_code TEXT,
  status_group TEXT NOT NULL,
  target_system TEXT,
  category TEXT,
  owner TEXT,
  changed_date DATE,
  changed_time TIME,
  last_sync_run_id BIGINT REFERENCES sync_runs(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sap_system_code, trkorr)
);

ALTER TABLE cr_requests ADD COLUMN IF NOT EXISTS sap_created_at TIMESTAMPTZ;
ALTER TABLE cr_requests ADD COLUMN IF NOT EXISTS sap_created_source TEXT;
ALTER TABLE cr_requests ADD COLUMN IF NOT EXISTS sap_released_at TIMESTAMPTZ;
ALTER TABLE cr_requests ADD COLUMN IF NOT EXISTS sap_released_source TEXT;
ALTER TABLE cr_requests ADD COLUMN IF NOT EXISTS first_seen_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_cr_requests_trkorr ON cr_requests(trkorr);
CREATE INDEX IF NOT EXISTS idx_cr_requests_system ON cr_requests(sap_system_code);
CREATE INDEX IF NOT EXISTS idx_cr_requests_status_group ON cr_requests(status_group);
CREATE INDEX IF NOT EXISTS idx_cr_requests_owner ON cr_requests(owner);
CREATE INDEX IF NOT EXISTS idx_cr_requests_changed_date ON cr_requests(changed_date);
CREATE INDEX IF NOT EXISTS idx_cr_requests_parent ON cr_requests(sap_system_code, parent_request);
CREATE INDEX IF NOT EXISTS idx_cr_requests_sap_created_at ON cr_requests(sap_created_at);
CREATE INDEX IF NOT EXISTS idx_cr_requests_sap_released_at ON cr_requests(sap_released_at);

CREATE TABLE IF NOT EXISTS cr_objects (
  id BIGSERIAL PRIMARY KEY,
  sap_system_code TEXT NOT NULL,
  trkorr TEXT NOT NULL,
  position TEXT NOT NULL,
  pgmid TEXT,
  object_type TEXT,
  object_name TEXT,
  diff_readiness TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sap_system_code, trkorr, position),
  FOREIGN KEY (sap_system_code, trkorr) REFERENCES cr_requests(sap_system_code, trkorr) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cr_objects_name ON cr_objects(object_name);
CREATE INDEX IF NOT EXISTS idx_cr_objects_type ON cr_objects(object_type);
CREATE INDEX IF NOT EXISTS idx_cr_objects_request ON cr_objects(sap_system_code, trkorr);

CREATE TABLE IF NOT EXISTS sap_transport_program_ids (
  pgmid TEXT PRIMARY KEY,
  description TEXT,
  language TEXT NOT NULL DEFAULT 'E',
  source_system_code TEXT NOT NULL DEFAULT 'DEV',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sap_transport_object_types (
  object_type TEXT PRIMARY KEY,
  description TEXT,
  language TEXT NOT NULL DEFAULT 'E',
  source_system_code TEXT NOT NULL DEFAULT 'DEV',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sap_transport_object_catalog (
  pgmid TEXT NOT NULL REFERENCES sap_transport_program_ids(pgmid) ON DELETE CASCADE,
  object_type TEXT NOT NULL REFERENCES sap_transport_object_types(object_type) ON DELETE CASCADE,
  display_label TEXT,
  source_system_code TEXT NOT NULL DEFAULT 'DEV',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (pgmid, object_type)
);

CREATE INDEX IF NOT EXISTS idx_sap_transport_object_catalog_label
  ON sap_transport_object_catalog(display_label);

CREATE TABLE IF NOT EXISTS cr_object_keys (
  id BIGSERIAL PRIMARY KEY,
  sap_system_code TEXT NOT NULL,
  trkorr TEXT NOT NULL,
  position TEXT NOT NULL,
  pgmid TEXT,
  object_type TEXT,
  object_name TEXT,
  table_key TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (sap_system_code, trkorr) REFERENCES cr_requests(sap_system_code, trkorr) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cr_status_snapshots (
  id BIGSERIAL PRIMARY KEY,
  sap_system_code TEXT NOT NULL,
  trkorr TEXT NOT NULL,
  sync_run_id BIGINT NOT NULL REFERENCES sync_runs(id) ON DELETE CASCADE,
  parent_request TEXT,
  description TEXT,
  function_code TEXT,
  status_code TEXT,
  status_group TEXT NOT NULL,
  target_system TEXT,
  category TEXT,
  owner TEXT,
  sap_changed_date DATE,
  sap_changed_time TIME,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sap_system_code, trkorr, sync_run_id),
  FOREIGN KEY (sap_system_code, trkorr) REFERENCES cr_requests(sap_system_code, trkorr) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cr_status_snapshots_trkorr ON cr_status_snapshots(sap_system_code, trkorr);
CREATE INDEX IF NOT EXISTS idx_cr_status_snapshots_sync_run ON cr_status_snapshots(sync_run_id);
CREATE INDEX IF NOT EXISTS idx_cr_status_snapshots_status ON cr_status_snapshots(status_group);

CREATE TABLE IF NOT EXISTS cr_transport_lifecycle (
  source_system_code TEXT NOT NULL DEFAULT 'DEV',
  trkorr TEXT NOT NULL,
  target_system_code TEXT NOT NULL,
  transport_status TEXT NOT NULL DEFAULT 'unknown',
  evidence_source TEXT NOT NULL DEFAULT 'unknown',
  imported_at TIMESTAMPTZ,
  import_date DATE,
  import_time TIME,
  return_code TEXT,
  message TEXT,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source_system_code, trkorr, target_system_code)
);

ALTER TABLE cr_transport_lifecycle
  ADD COLUMN IF NOT EXISTS transport_step TEXT;

UPDATE cr_transport_lifecycle
SET transport_step = upper((regexp_match(message, 'Confirmed from TPALOG step ([A-Za-z])', 'i'))[1])
WHERE transport_step IS NULL
  AND message ~* 'Confirmed from TPALOG step [A-Za-z]';

ALTER TABLE cr_transport_lifecycle
  DROP CONSTRAINT IF EXISTS chk_cr_transport_lifecycle_confirmed_step;

ALTER TABLE cr_transport_lifecycle
  ADD CONSTRAINT chk_cr_transport_lifecycle_confirmed_step
  CHECK (
    transport_status <> 'imported'
    OR (evidence_source = 'confirmed' AND transport_step = 'I')
  ) NOT VALID;

CREATE INDEX IF NOT EXISTS idx_cr_transport_lifecycle_target ON cr_transport_lifecycle(target_system_code, transport_status);
CREATE INDEX IF NOT EXISTS idx_cr_transport_lifecycle_checked ON cr_transport_lifecycle(last_checked_at);

CREATE TABLE IF NOT EXISTS cr_orphan_transport_imports (
  source_system_code TEXT NOT NULL DEFAULT 'DEV',
  trkorr TEXT NOT NULL,
  target_system_code TEXT NOT NULL,
  transport_status TEXT NOT NULL DEFAULT 'unknown',
  imported_at TIMESTAMPTZ,
  import_date DATE,
  import_time TIME,
  return_code TEXT,
  message TEXT,
  recovery_status TEXT NOT NULL DEFAULT 'pending',
  recovery_message TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recovered_at TIMESTAMPTZ,
  PRIMARY KEY (source_system_code, trkorr, target_system_code)
);

CREATE INDEX IF NOT EXISTS idx_cr_orphan_transport_recovery
  ON cr_orphan_transport_imports(recovery_status, last_seen_at);

CREATE TABLE IF NOT EXISTS issue_people (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT,
  nickname TEXT,
  email TEXT,
  department TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_issue_people_name CHECK (
    NULLIF(trim(coalesce(full_name, '')), '') IS NOT NULL
    OR NULLIF(trim(coalesce(nickname, '')), '') IS NOT NULL
  )
);

ALTER TABLE issue_people ADD COLUMN IF NOT EXISTS department TEXT;
ALTER TABLE issue_people ADD COLUMN IF NOT EXISTS is_approver BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE issue_people ADD COLUMN IF NOT EXISTS is_abaper BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE issue_people ADD COLUMN IF NOT EXISTS is_requester BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE issue_people ADD COLUMN IF NOT EXISTS is_evaluator BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE issue_people ADD COLUMN IF NOT EXISTS is_reminder BOOLEAN NOT NULL DEFAULT FALSE;


CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_people_full_name_unique
  ON issue_people (lower(trim(full_name)))
  WHERE NULLIF(trim(coalesce(full_name, '')), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_people_nickname_unique
  ON issue_people (lower(trim(nickname)))
  WHERE NULLIF(trim(coalesce(nickname, '')), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_people_email_unique
  ON issue_people (lower(trim(email)))
  WHERE NULLIF(trim(coalesce(email, '')), '') IS NOT NULL;

CREATE TABLE IF NOT EXISTS issue_headers (
  id BIGSERIAL PRIMARY KEY,
  issue_no INTEGER NOT NULL,
  sub_issue_no TEXT NOT NULL DEFAULT '01',
  issue_name TEXT NOT NULL,
  requester_person_id BIGINT REFERENCES issue_people(id),
  requester_name_snapshot TEXT,
  problem_analysis TEXT,
  impact_analysis TEXT,
  abaper_person_id BIGINT REFERENCES issue_people(id),
  abaper_name_snapshot TEXT,
  email_subject TEXT,
  email_date_received DATE,
  create_issue_date DATE,
  issue_status TEXT,
  cancelled_date DATE,
  cancelled_reason TEXT,
  cancelled_by_person_id BIGINT REFERENCES issue_people(id),
  cancelled_by_name_snapshot TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (issue_no, sub_issue_no)
);

ALTER TABLE issue_headers ADD COLUMN IF NOT EXISTS cancelled_date DATE;
ALTER TABLE issue_headers ADD COLUMN IF NOT EXISTS cancelled_reason TEXT;
ALTER TABLE issue_headers ADD COLUMN IF NOT EXISTS cancelled_by_person_id BIGINT REFERENCES issue_people(id);
ALTER TABLE issue_headers ADD COLUMN IF NOT EXISTS cancelled_by_name_snapshot TEXT;
ALTER TABLE issue_headers ADD COLUMN IF NOT EXISTS email_subject TEXT;
ALTER TABLE issue_headers ADD COLUMN IF NOT EXISTS email_date_received DATE;
ALTER TABLE issue_headers ALTER COLUMN create_issue_date TYPE TIMESTAMPTZ USING create_issue_date::timestamptz;
ALTER TABLE issue_headers ALTER COLUMN cancelled_date TYPE TIMESTAMPTZ USING cancelled_date::timestamptz;

CREATE INDEX IF NOT EXISTS idx_issue_headers_issue_no ON issue_headers(issue_no);
CREATE INDEX IF NOT EXISTS idx_issue_headers_status ON issue_headers(issue_status);
CREATE INDEX IF NOT EXISTS idx_issue_headers_requester ON issue_headers(requester_person_id);
CREATE INDEX IF NOT EXISTS idx_issue_headers_abaper ON issue_headers(abaper_person_id);
CREATE INDEX IF NOT EXISTS idx_issue_headers_create_date ON issue_headers(create_issue_date);
CREATE INDEX IF NOT EXISTS idx_issue_headers_cancelled_date ON issue_headers(cancelled_date);

CREATE TABLE IF NOT EXISTS issue_status_history (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  changed_by_person_id BIGINT REFERENCES issue_people(id),
  changed_by_name_snapshot TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_issue_status_history_issue ON issue_status_history(issue_id);
CREATE INDEX IF NOT EXISTS idx_issue_status_history_to_status ON issue_status_history(to_status);
CREATE INDEX IF NOT EXISTS idx_issue_status_history_changed_at ON issue_status_history(changed_at);

CREATE TABLE IF NOT EXISTS issue_glpi_tickets (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  ticket_number INTEGER NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (issue_id, ticket_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_glpi_primary
  ON issue_glpi_tickets(issue_id)
  WHERE is_primary;

CREATE INDEX IF NOT EXISTS idx_issue_glpi_ticket_number ON issue_glpi_tickets(ticket_number);

CREATE TABLE IF NOT EXISTS issue_cr_helpdesk_numbers (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  cr_helpdesk_no TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (issue_id, cr_helpdesk_no)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_cr_helpdesk_primary
  ON issue_cr_helpdesk_numbers(issue_id)
  WHERE is_primary;

CREATE INDEX IF NOT EXISTS idx_issue_cr_helpdesk_no ON issue_cr_helpdesk_numbers(cr_helpdesk_no);

CREATE TABLE IF NOT EXISTS issue_cr_links (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  sap_system_code TEXT NOT NULL DEFAULT 'DEV',
  trkorr TEXT NOT NULL,
  relation_type TEXT NOT NULL DEFAULT 'main',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  cr_description_snapshot TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (issue_id, sap_system_code, trkorr)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_cr_primary
  ON issue_cr_links(issue_id)
  WHERE is_primary;

CREATE INDEX IF NOT EXISTS idx_issue_cr_links_trkorr ON issue_cr_links(trkorr);
CREATE INDEX IF NOT EXISTS idx_issue_cr_links_system_trkorr ON issue_cr_links(sap_system_code, trkorr);

-- Audit documents are retained independently of the SAP transport cache.
CREATE TABLE IF NOT EXISTS cr_documents (
  id UUID PRIMARY KEY,
  sap_system_code TEXT NOT NULL,
  trkorr TEXT NOT NULL,
  filename TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  content BYTEA NOT NULL CHECK (octet_length(content) = size_bytes),
  uploaded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cr_documents_transport
  ON cr_documents(sap_system_code, trkorr, created_at DESC, id DESC);

ALTER TABLE cr_documents ADD COLUMN IF NOT EXISTS document_kind TEXT;
ALTER TABLE cr_documents DROP CONSTRAINT IF EXISTS cr_documents_document_kind_check;
ALTER TABLE cr_documents ADD CONSTRAINT cr_documents_document_kind_check
  CHECK (document_kind IN ('cr_user', 'cr_transport', 'uat'));

-- Immutable relationship history. One SAP CR may be active on multiple Issues.
CREATE TABLE IF NOT EXISTS issue_cr_link_history (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT REFERENCES issue_headers(id) ON DELETE SET NULL,
  issue_no INTEGER,
  sub_issue_no TEXT,
  sap_system_code TEXT NOT NULL DEFAULT 'DEV',
  trkorr TEXT NOT NULL,
  relation_type TEXT NOT NULL DEFAULT 'main',
  relation_status TEXT NOT NULL DEFAULT 'active'
    CHECK (relation_status IN ('active', 'cancelled', 'deleted', 'replaced')),
  issue_status_snapshot TEXT,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unlinked_at TIMESTAMPTZ,
  close_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_issue_cr_link_history_trkorr
  ON issue_cr_link_history(sap_system_code, trkorr, linked_at DESC);
CREATE INDEX IF NOT EXISTS idx_issue_cr_link_history_issue
  ON issue_cr_link_history(issue_id, linked_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_cr_link_history_active
  ON issue_cr_link_history(issue_id, sap_system_code, trkorr)
  WHERE relation_status = 'active';

-- Backfill links created before lifecycle history was introduced.
INSERT INTO issue_cr_link_history (
  issue_id, issue_no, sub_issue_no, sap_system_code, trkorr,
  relation_type, relation_status, issue_status_snapshot, linked_at
)
SELECT
  l.issue_id,
  h.issue_no,
  h.sub_issue_no,
  l.sap_system_code,
  l.trkorr,
  l.relation_type,
  'active',
  h.issue_status,
  l.created_at
FROM issue_cr_links l
JOIN issue_headers h ON h.id = l.issue_id
WHERE NOT EXISTS (
  SELECT 1
  FROM issue_cr_link_history history
  WHERE history.issue_id = l.issue_id
    AND history.sap_system_code = l.sap_system_code
    AND history.trkorr = l.trkorr
    AND history.relation_status = 'active'
);

CREATE TABLE IF NOT EXISTS issue_dev_timeline (
  issue_id BIGINT PRIMARY KEY REFERENCES issue_headers(id) ON DELETE CASCADE,
  dev_tested_date DATE,
  dev_tester_person_id BIGINT REFERENCES issue_people(id),
  dev_tester_name_snapshot TEXT,
  dev_evaluated_date DATE,
  dev_evaluator_person_id BIGINT REFERENCES issue_people(id),
  dev_evaluator_name_snapshot TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE issue_dev_timeline ALTER COLUMN dev_tested_date TYPE TIMESTAMPTZ USING dev_tested_date::timestamptz;
ALTER TABLE issue_dev_timeline ALTER COLUMN dev_evaluated_date TYPE TIMESTAMPTZ USING dev_evaluated_date::timestamptz;

CREATE TABLE IF NOT EXISTS issue_qa_timeline (
  issue_id BIGINT PRIMARY KEY REFERENCES issue_headers(id) ON DELETE CASCADE,
  transported_by_person_id BIGINT REFERENCES issue_people(id),
  transported_by_name_snapshot TEXT,
  qa_tested_date DATE,
  qa_tester_person_id BIGINT REFERENCES issue_people(id),
  qa_tester_name_snapshot TEXT,
  qa_evaluated_date DATE,
  qa_evaluator_person_id BIGINT REFERENCES issue_people(id),
  qa_evaluator_name_snapshot TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE issue_qa_timeline ALTER COLUMN qa_tested_date TYPE TIMESTAMPTZ USING qa_tested_date::timestamptz;
ALTER TABLE issue_qa_timeline ALTER COLUMN qa_evaluated_date TYPE TIMESTAMPTZ USING qa_evaluated_date::timestamptz;

CREATE TABLE IF NOT EXISTS issue_prd_timeline (
  issue_id BIGINT PRIMARY KEY REFERENCES issue_headers(id) ON DELETE CASCADE,
  prd_requester_person_id BIGINT REFERENCES issue_people(id),
  prd_requester_name_snapshot TEXT,
  prd_requested_date DATE,
  prd_evaluator_person_id BIGINT REFERENCES issue_people(id),
  prd_evaluator_name_snapshot TEXT,
  prd_evaluated_date DATE,
  approval_person_id BIGINT REFERENCES issue_people(id),
  approval_name_snapshot TEXT,
  approval_date DATE,
  executor_person_id BIGINT REFERENCES issue_people(id),
  executor_name_snapshot TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE issue_prd_timeline ALTER COLUMN prd_requested_date TYPE TIMESTAMPTZ USING prd_requested_date::timestamptz;
ALTER TABLE issue_prd_timeline ALTER COLUMN prd_evaluated_date TYPE TIMESTAMPTZ USING prd_evaluated_date::timestamptz;
ALTER TABLE issue_prd_timeline ALTER COLUMN approval_date TYPE TIMESTAMPTZ USING approval_date::timestamptz;

CREATE TABLE IF NOT EXISTS issue_documents (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  path TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_issue_documents_issue ON issue_documents(issue_id);
CREATE INDEX IF NOT EXISTS idx_issue_documents_type ON issue_documents(document_type);

CREATE TABLE IF NOT EXISTS issue_participants (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  person_id BIGINT REFERENCES issue_people(id),
  person_name_snapshot TEXT NOT NULL,
  role TEXT NOT NULL,
  source_field TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (issue_id, role, source_field, person_name_snapshot)
);

CREATE INDEX IF NOT EXISTS idx_issue_participants_issue ON issue_participants(issue_id);
CREATE INDEX IF NOT EXISTS idx_issue_participants_person ON issue_participants(person_id);
CREATE INDEX IF NOT EXISTS idx_issue_participants_role ON issue_participants(role);

CREATE TABLE IF NOT EXISTS issue_import_batches (
  id BIGSERIAL PRIMARY KEY,
  source_file TEXT NOT NULL,
  sheet_name TEXT NOT NULL,
  import_mode TEXT NOT NULL DEFAULT 'dry-run',
  status TEXT NOT NULL DEFAULT 'running',
  total_rows INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  warning_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  summary JSONB,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_issue_import_batches_started ON issue_import_batches(started_at);
CREATE INDEX IF NOT EXISTS idx_issue_import_batches_status ON issue_import_batches(status);

CREATE TABLE IF NOT EXISTS issue_import_rows (
  id BIGSERIAL PRIMARY KEY,
  batch_id BIGINT NOT NULL REFERENCES issue_import_batches(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  issue_no INTEGER,
  sub_issue_no TEXT,
  issue_key TEXT,
  row_status TEXT NOT NULL DEFAULT 'pending',
  is_cancelled BOOLEAN NOT NULL DEFAULT FALSE,
  cancel_reason TEXT,
  raw_data JSONB,
  normalized_data JSONB,
  warnings TEXT[] NOT NULL DEFAULT '{}',
  errors TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, row_number)
);

CREATE INDEX IF NOT EXISTS idx_issue_import_rows_batch ON issue_import_rows(batch_id);
CREATE INDEX IF NOT EXISTS idx_issue_import_rows_issue_key ON issue_import_rows(issue_key);
CREATE INDEX IF NOT EXISTS idx_issue_import_rows_status ON issue_import_rows(row_status);

INSERT INTO sap_systems (code, description, environment, host, system_number, client, rfc_user)
VALUES
  ('DEV_NC', 'Development NC', 'Development', '192.168.2.8', '00', '130', 'TRSTDEV'),
  ('DEV_AIX', 'Development AIX', 'Development', '192.168.2.9', '00', '130', 'TRSTDEV'),
  ('QA', 'QA Server', 'QA', '192.168.2.10', '00', '130', 'TRSTDEV'),
  ('PRD', 'Production Server', 'Production', '192.168.2.11', '00', '130', 'TRSTDEV')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS app_users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('ADMIN', 'USER')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  password_changed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS issue_reminder_emails (
  id BIGSERIAL PRIMARY KEY,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  sender_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  sender_person_id BIGINT REFERENCES issue_people(id) ON DELETE SET NULL,
  to_recipients TEXT NOT NULL,
  cc_recipients TEXT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  notes TEXT NOT NULL,
  primary_cr TEXT,
  primary_cr_status TEXT,
  mcp_message_id TEXT,
  mcp_status TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_issue_reminder_emails_issue_sent_at
  ON issue_reminder_emails(issue_id, sent_at DESC);

CREATE TABLE IF NOT EXISTS app_user_sessions (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ, user_agent TEXT, ip_address TEXT
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  activity_type VARCHAR(50) NOT NULL,
  action VARCHAR(100) NOT NULL,
  username TEXT NOT NULL,
  user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  metadata JSONB,
  ip_address TEXT
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_type ON activity_logs(activity_type);
CREATE INDEX IF NOT EXISTS idx_activity_logs_username ON activity_logs(username);
CREATE INDEX IF NOT EXISTS idx_app_sessions_token ON app_user_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_app_sessions_active ON app_user_sessions(user_id, revoked_at, expires_at);

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS delete_reason TEXT;

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS person_id BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'fk_app_users_person'
       AND conrelid = 'app_users'::regclass
  ) THEN
    ALTER TABLE app_users
      ADD CONSTRAINT fk_app_users_person
      FOREIGN KEY (person_id)
      REFERENCES issue_people(id) ON DELETE RESTRICT;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_person_unique
  ON app_users (person_id)
  WHERE person_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_users_management_scope
  ON app_users (deleted_at, is_active, role, username);

CREATE TABLE IF NOT EXISTS app_user_usernames (
  normalized_username TEXT PRIMARY KEY,
  display_username TEXT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES app_users(id),
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  reserved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  retired_at TIMESTAMPTZ,
  changed_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  changed_by_snapshot TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_user_usernames_one_current
  ON app_user_usernames (user_id)
  WHERE is_current;

CREATE INDEX IF NOT EXISTS idx_app_user_usernames_user_history
  ON app_user_usernames (user_id, reserved_at DESC);

INSERT INTO app_user_usernames (
  normalized_username,
  display_username,
  user_id,
  is_current
)
SELECT
  upper(trim(u.username)),
  u.username,
  u.id,
  TRUE
FROM app_users u
WHERE NOT EXISTS (
  SELECT 1
  FROM app_user_usernames existing
  WHERE existing.user_id = u.id
    AND existing.is_current
)
ON CONFLICT (normalized_username) DO NOTHING;

CREATE TABLE IF NOT EXISTS project_headers (
  id BIGSERIAL PRIMARY KEY,
  project_no INTEGER NOT NULL UNIQUE,
  project_key TEXT NOT NULL UNIQUE,
  project_name TEXT NOT NULL,
  description TEXT,
  owner_person_id BIGINT NOT NULL REFERENCES issue_people(id),
  owner_name_snapshot TEXT NOT NULL,
  project_status TEXT NOT NULL DEFAULT 'planned',
  created_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_by_snapshot TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  updated_by_snapshot TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  cancelled_by_snapshot TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_reason TEXT,
  CONSTRAINT chk_project_headers_status
    CHECK (project_status IN ('planned', 'in_progress', 'on_hold', 'completed', 'cancelled')),
  CONSTRAINT chk_project_headers_cancelled
    CHECK (
      (project_status <> 'cancelled' AND cancelled_at IS NULL AND cancelled_reason IS NULL)
      OR
      (project_status = 'cancelled' AND cancelled_at IS NOT NULL AND nullif(trim(cancelled_reason), '') IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_project_headers_key ON project_headers(project_key);
CREATE INDEX IF NOT EXISTS idx_project_headers_status ON project_headers(project_status);
CREATE INDEX IF NOT EXISTS idx_project_headers_owner ON project_headers(owner_person_id);

CREATE TABLE IF NOT EXISTS project_issue_links (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project_headers(id) ON DELETE CASCADE,
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE RESTRICT,
  linked_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  linked_by_snapshot TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_project_issue_links_issue UNIQUE (issue_id)
);

CREATE INDEX IF NOT EXISTS idx_project_issue_links_project ON project_issue_links(project_id);

CREATE TABLE IF NOT EXISTS project_issue_link_history (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT REFERENCES project_headers(id) ON DELETE SET NULL,
  issue_id BIGINT REFERENCES issue_headers(id) ON DELETE SET NULL,
  project_key_snapshot TEXT NOT NULL,
  project_name_snapshot TEXT NOT NULL,
  issue_key_snapshot TEXT NOT NULL,
  issue_name_snapshot TEXT NOT NULL,
  issue_status_snapshot TEXT,
  relation_status TEXT NOT NULL DEFAULT 'active',
  linked_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  linked_by_snapshot TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unlinked_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  unlinked_by_snapshot TEXT,
  unlinked_at TIMESTAMPTZ,
  reason TEXT,
  CONSTRAINT chk_project_issue_history_status
    CHECK (relation_status IN ('active', 'removed', 'cancelled', 'deleted'))
);

CREATE INDEX IF NOT EXISTS idx_project_issue_link_history_project
  ON project_issue_link_history(project_id, linked_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_issue_link_history_issue
  ON project_issue_link_history(issue_id, linked_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_issue_link_history_active
  ON project_issue_link_history(project_id, issue_id)
  WHERE relation_status = 'active';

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

CREATE TABLE IF NOT EXISTS project_status_history (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT REFERENCES project_headers(id) ON DELETE SET NULL,
  project_key_snapshot TEXT NOT NULL,
  project_name_snapshot TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  changed_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  changed_by_snapshot TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_project_status_history_from
    CHECK (from_status IS NULL OR from_status IN ('planned', 'in_progress', 'on_hold', 'completed', 'cancelled')),
  CONSTRAINT chk_project_status_history_to
    CHECK (to_status IN ('planned', 'in_progress', 'on_hold', 'completed', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_project_status_history_project
  ON project_status_history(project_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS app_user_permissions (
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  granted_by_user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_app_user_permissions_key
  ON app_user_permissions (permission_key, user_id);

INSERT INTO app_user_permissions (user_id, permission_key)
SELECT u.id, defaults.permission_key
FROM app_users u
CROSS JOIN (VALUES
  ('dashboard.view', true, true),
  ('transport.view', true, true),
  ('transport.export', true, true),
  ('transport.sync', false, true),
  ('issue.view', true, true),
  ('issue.export', true, true),
  ('issue.create', true, true),
  ('issue.edit', true, true),
  ('issue.cr_references', false, true),
  ('issue.glpi_references', false, true),
  ('issue.helpdesk_references', true, true),
  ('issue.cancel_delete', false, true),
  ('issue.generate_email', true, true),
  ('issue.generate_glpi_template', true, true),
  ('issue.create_glpi_ticket', true, true),
  ('issue.generate_cr_transport_form', true, true),
  ('issue.generate_cr_user_form', true, true),
  ('issue.reminder', true, true),
  ('project.view', true, true),
  ('project.create', true, true),
  ('project.edit', true, true),
  ('project.cancel_delete', false, true),
  ('project.documents', true, true),
  ('master_data.view', false, true),
  ('master_data.people', false, true),
  ('master_data.group_emails', false, true),
  ('settings.target_systems', false, true),
  ('settings.general', false, true),
  ('settings.ai', false, true),
  ('settings.templates', false, true),
  ('settings.appearance', true, true),
  ('audit.view', true, true),
  ('users.view', false, true),
  ('users.manage', false, true)
) AS defaults(permission_key, regular_default, admin_default)
WHERE u.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM app_settings WHERE setting_key = 'permissions_backfill_v1')
  AND ((u.role = 'ADMIN' AND defaults.admin_default)
    OR (u.role = 'USER' AND defaults.regular_default))
ON CONFLICT (user_id, permission_key) DO NOTHING;

INSERT INTO app_settings (setting_key, setting_value)
VALUES ('permissions_backfill_v1', 'complete')
ON CONFLICT (setting_key) DO NOTHING;
CREATE TABLE IF NOT EXISTS module_master (
  id BIGSERIAL PRIMARY KEY,
  module_group TEXT NOT NULL CHECK (module_group IN ('SAP', 'NON-SAP')),
  code TEXT NOT NULL CHECK (code = upper(trim(code)) AND code <> ''),
  name TEXT NOT NULL CHECK (trim(name) <> ''),
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (module_group, code)
);
CREATE TABLE IF NOT EXISTS issue_module_links (
  issue_id BIGINT NOT NULL REFERENCES issue_headers(id) ON DELETE CASCADE,
  module_id BIGINT NOT NULL REFERENCES module_master(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, module_id)
);
CREATE INDEX IF NOT EXISTS idx_issue_module_links_module ON issue_module_links(module_id, issue_id);
INSERT INTO module_master (module_group, code, name, is_active) VALUES
 ('SAP','PP','Production Planning',true),
 ('SAP','MM','Materials Management',true),
 ('SAP','SD','Sales and Distribution',true),
 ('SAP','FICO','Finance and Controlling',true),
 ('SAP','PM','Plant Maintenance',true),
 ('SAP','QM','Quality Management',true),
 ('SAP','WM','Warehouse Management',true),
 ('SAP','HCM','Human Capital Management',true),
 ('SAP','BASIS','Basis',true),
 ('SAP','ABAP','ABAP Development',true),
 ('NON-SAP','OLAP','OLAP',true),
 ('NON-SAP','IT-INVENTORY','IT Inventory',true)
ON CONFLICT (module_group, code) DO NOTHING;

INSERT INTO app_user_permissions (user_id, permission_key)
SELECT id, 'master_data.modules' FROM app_users WHERE role = 'ADMIN'
ON CONFLICT (user_id, permission_key) DO NOTHING;

-- Store the parent transport's classification independently of Issue modules.
ALTER TABLE cr_requests
  ADD COLUMN IF NOT EXISTS module_id BIGINT REFERENCES module_master(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_cr_requests_module ON cr_requests(module_id);

-- Return a candidate code; only codes present in the SAP module master are assigned.
CREATE OR REPLACE FUNCTION cr_module_code(description TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN normalized LIKE 'AB - %' OR normalized LIKE 'ALF%' THEN 'ABAP'
    WHEN normalized LIKE 'BC%' THEN 'BASIS'
    WHEN left(normalized, 2) IN ('FI', 'CO') THEN 'FICO'
    WHEN left(normalized, 2) IN ('HR', 'HC') THEN NULL
    ELSE NULLIF(left(normalized, 2), '')
  END
  FROM (SELECT upper(regexp_replace(coalesce(description, ''), '^\s+', '')) AS normalized) source;
$$;

-- Central OIDC authentication & session token storage
ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS oidc_sub TEXT,
  ADD COLUMN IF NOT EXISTS oidc_position TEXT,
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS auth_source TEXT NOT NULL DEFAULT 'local';

ALTER TABLE app_users
  ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE app_user_sessions
  ADD COLUMN IF NOT EXISTS oidc_access_token TEXT,
  ADD COLUMN IF NOT EXISTS oidc_refresh_token TEXT,
  ADD COLUMN IF NOT EXISTS oidc_expires_at TIMESTAMPTZ;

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

-- Auto-link existing unlinked app_users to active issue_people by email (1-to-1 safe)
WITH candidate_links AS (
  SELECT DISTINCT ON (p.id)
    u.id AS user_id,
    p.id AS person_id
  FROM app_users u
  JOIN issue_people p
    ON lower(trim(coalesce(u.email, ''))) = lower(trim(coalesce(p.email, '')))
  WHERE u.person_id IS NULL
    AND u.deleted_at IS NULL
    AND NULLIF(trim(coalesce(u.email, '')), '') IS NOT NULL
    AND p.is_active = true
    AND NOT EXISTS (
      SELECT 1 FROM app_users other WHERE other.person_id = p.id
    )
  ORDER BY p.id, u.is_active DESC, u.id
),
deduped_users AS (
  SELECT DISTINCT ON (user_id) user_id, person_id
  FROM candidate_links
  ORDER BY user_id, person_id
)
UPDATE app_users u
SET person_id = d.person_id,
    updated_at = now()
FROM deduped_users d
WHERE u.id = d.user_id
  AND u.person_id IS NULL;

-- Backfill unclassified parent CR transport requests using cr_module_code(description)
UPDATE cr_requests cr
SET module_id = m.id
FROM module_master m
WHERE cr.parent_request IS NULL
  AND cr.module_id IS NULL
  AND m.module_group = 'SAP'
  AND m.code = cr_module_code(cr.description);

-- Personal MCP Access Tokens & Audit Trail
CREATE TABLE IF NOT EXISTS mcp_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE REFERENCES app_users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'External AI Client',
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_encrypted TEXT,
  permission_mode TEXT NOT NULL DEFAULT 'read' CHECK (permission_mode IN ('read', 'write')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMPTZ,
  last_tool TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mcp_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  username TEXT NOT NULL,
  token_id BIGINT REFERENCES mcp_tokens(id) ON DELETE SET NULL,
  token_name TEXT,
  client_app TEXT,
  client_ip TEXT,
  tool_name TEXT NOT NULL,
  permission_mode TEXT NOT NULL DEFAULT 'read',
  arguments_summary TEXT,
  status TEXT NOT NULL DEFAULT 'SUCCESS' CHECK (status IN ('SUCCESS', 'DENIED', 'ERROR')),
  result_summary TEXT,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_username_created
  ON mcp_audit_logs(username, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_tool_created
  ON mcp_audit_logs(tool_name, created_at DESC);

INSERT INTO app_user_permissions (user_id, permission_key)
SELECT u.id, 'mcp.access'
FROM app_users u
WHERE u.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM app_settings WHERE setting_key = 'permissions_backfill_mcp_access_v1')
ON CONFLICT (user_id, permission_key) DO NOTHING;

INSERT INTO app_settings (setting_key, setting_value)
VALUES ('permissions_backfill_mcp_access_v1', 'complete')
ON CONFLICT (setting_key) DO NOTHING;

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
