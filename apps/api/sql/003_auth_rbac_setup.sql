ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS setup_status TEXT NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS setup_completed_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tenants_setup_status_check'
  ) THEN
    ALTER TABLE tenants
      ADD CONSTRAINT tenants_setup_status_check
      CHECK (setup_status IN ('not_started', 'in_progress', 'completed'));
  END IF;
END $$;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
  ADD CONSTRAINT users_role_check CHECK (role IN ('owner', 'admin', 'worker'));

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_active
  ON auth_sessions (user_id, expires_at, revoked_at);

UPDATE tenants t
SET setup_status = 'completed',
    setup_completed_at = COALESCE(t.setup_completed_at, NOW())
WHERE EXISTS (
        SELECT 1
        FROM warehouses w
        WHERE w.tenant_id = t.id
          AND w.active = TRUE
      )
  AND EXISTS (
        SELECT 1
        FROM locations l
        WHERE l.tenant_id = t.id
          AND l.active = TRUE
      )
  AND EXISTS (
        SELECT 1
        FROM skus s
        WHERE s.tenant_id = t.id
          AND s.active = TRUE
      )
  AND EXISTS (
        SELECT 1
        FROM users u
        WHERE u.tenant_id = t.id
          AND u.status = 'active'
          AND u.role <> 'owner'
      );
