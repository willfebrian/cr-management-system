-- Additive migration for Central OIDC authentication & session token storage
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
