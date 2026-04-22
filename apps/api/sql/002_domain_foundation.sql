CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'starter',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO tenants (id, name, plan, status)
VALUES ('10111111-1111-4111-8111-111111111111', 'Demo tenant', 'demo', 'active')
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    plan = EXCLUDED.plan,
    status = EXCLUDED.status;

ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE warehouses
SET tenant_id = '10111111-1111-4111-8111-111111111111'
WHERE tenant_id IS NULL;

ALTER TABLE warehouses ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'warehouses_tenant_id_fkey'
  ) THEN
    ALTER TABLE warehouses
      ADD CONSTRAINT warehouses_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_warehouses_tenant_code
  ON warehouses (tenant_id, code);

ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE users u
SET tenant_id = w.tenant_id
FROM warehouses w
WHERE u.warehouse_id = w.id
  AND u.tenant_id IS NULL;

ALTER TABLE users ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_tenant_id_fkey'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE skus ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE skus ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE skus ADD COLUMN IF NOT EXISTS markable BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE skus ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE skus s
SET tenant_id = w.tenant_id
FROM warehouses w
WHERE s.warehouse_id = w.id
  AND s.tenant_id IS NULL;

ALTER TABLE skus ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'skus_tenant_id_fkey'
  ) THEN
    ALTER TABLE skus
      ADD CONSTRAINT skus_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE locations ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS zone TEXT NOT NULL DEFAULT 'GENERAL';
ALTER TABLE locations ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE locations l
SET tenant_id = w.tenant_id
FROM warehouses w
WHERE l.warehouse_id = w.id
  AND l.tenant_id IS NULL;

ALTER TABLE locations ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'locations_tenant_id_fkey'
  ) THEN
    ALTER TABLE locations
      ADD CONSTRAINT locations_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE stock_balances ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE stock_balances ADD COLUMN IF NOT EXISTS lot TEXT;

UPDATE stock_balances sb
SET tenant_id = w.tenant_id
FROM warehouses w
WHERE sb.warehouse_id = w.id
  AND sb.tenant_id IS NULL;

ALTER TABLE stock_balances ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stock_balances_tenant_id_fkey'
  ) THEN
    ALTER TABLE stock_balances
      ADD CONSTRAINT stock_balances_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stock_balances_quantity_non_negative'
  ) THEN
    ALTER TABLE stock_balances
      ADD CONSTRAINT stock_balances_quantity_non_negative
      CHECK (quantity >= 0);
  END IF;
END $$;

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

UPDATE tasks t
SET tenant_id = w.tenant_id
FROM warehouses w
WHERE t.warehouse_id = w.id
  AND t.tenant_id IS NULL;

ALTER TABLE tasks ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tasks_tenant_id_fkey'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tasks_planned_quantity_non_negative'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_planned_quantity_non_negative
      CHECK (planned_quantity >= 0);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tasks_completed_quantity_bounds'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_completed_quantity_bounds
      CHECK (completed_quantity >= 0 AND completed_quantity <= planned_quantity);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tasks_distinct_locations'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_distinct_locations
      CHECK (
        source_location_id IS NULL
        OR target_location_id IS NULL
        OR source_location_id <> target_location_id
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_idempotency_key
  ON tasks (warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE movements ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE movements ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

UPDATE movements m
SET tenant_id = w.tenant_id
FROM warehouses w
WHERE m.warehouse_id = w.id
  AND m.tenant_id IS NULL;

ALTER TABLE movements ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'movements_tenant_id_fkey'
  ) THEN
    ALTER TABLE movements
      ADD CONSTRAINT movements_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'movements_non_negative_quantity'
  ) THEN
    ALTER TABLE movements
      ADD CONSTRAINT movements_non_negative_quantity
      CHECK (quantity >= 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_movements_idempotency_key
  ON movements (warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS tenant_id UUID;

UPDATE audit_events a
SET tenant_id = w.tenant_id
FROM warehouses w
WHERE a.warehouse_id = w.id
  AND a.tenant_id IS NULL;

ALTER TABLE audit_events ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'audit_events_tenant_id_fkey'
  ) THEN
    ALTER TABLE audit_events
      ADD CONSTRAINT audit_events_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS sku_barcodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  sku_id UUID NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'ean13' CHECK (kind IN ('ean13', 'ean8', 'code128', 'custom')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (warehouse_id, code),
  UNIQUE (sku_id, code)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sku_barcodes_primary
  ON sku_barcodes (sku_id)
  WHERE is_primary = TRUE;

INSERT INTO sku_barcodes (tenant_id, warehouse_id, sku_id, code, kind, is_primary)
SELECT s.tenant_id, s.warehouse_id, s.id, s.barcode, 'ean13', TRUE
FROM skus s
ON CONFLICT (warehouse_id, code) DO UPDATE
SET sku_id = EXCLUDED.sku_id,
    is_primary = EXCLUDED.is_primary;

CREATE TABLE IF NOT EXISTS inventory_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  session_type TEXT NOT NULL CHECK (session_type IN ('full', 'cycle')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'in_progress', 'paused', 'completed', 'cancelled')),
  started_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_count_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  sku_id UUID NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  system_quantity INTEGER NOT NULL DEFAULT 0,
  counted_quantity INTEGER NOT NULL DEFAULT 0,
  delta_quantity INTEGER NOT NULL DEFAULT 0,
  counted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, sku_id, location_id),
  CHECK (system_quantity >= 0),
  CHECK (counted_quantity >= 0)
);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('web', 'android')),
  app_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('received', 'processing', 'processed', 'failed')),
  checkpoint TEXT,
  events_count INTEGER NOT NULL DEFAULT 0 CHECK (events_count >= 0),
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sync_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES sync_batches(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS integration_endpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('onec', 'ozon', 'wildberries', 'yandex_market')),
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
  base_url TEXT,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS integration_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  endpoint_id UUID REFERENCES integration_endpoints(id) ON DELETE SET NULL,
  direction TEXT NOT NULL CHECK (direction IN ('pull', 'push')),
  entity_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'manual_retry')),
  request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  response_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION set_tenant_id_from_warehouse()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tenant_id IS NULL AND NEW.warehouse_id IS NOT NULL THEN
    SELECT tenant_id
    INTO NEW.tenant_id
    FROM warehouses
    WHERE id = NEW.warehouse_id;
  END IF;

  IF NEW.tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id could not be derived for %', TG_TABLE_NAME;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION set_barcode_context()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.warehouse_id IS NULL THEN
    SELECT warehouse_id
    INTO NEW.warehouse_id
    FROM skus
    WHERE id = NEW.sku_id;
  END IF;

  IF NEW.tenant_id IS NULL THEN
    SELECT tenant_id
    INTO NEW.tenant_id
    FROM skus
    WHERE id = NEW.sku_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_set_tenant_id ON users;
CREATE TRIGGER users_set_tenant_id
BEFORE INSERT OR UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS skus_set_tenant_id ON skus;
CREATE TRIGGER skus_set_tenant_id
BEFORE INSERT OR UPDATE ON skus
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS locations_set_tenant_id ON locations;
CREATE TRIGGER locations_set_tenant_id
BEFORE INSERT OR UPDATE ON locations
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS stock_balances_set_tenant_id ON stock_balances;
CREATE TRIGGER stock_balances_set_tenant_id
BEFORE INSERT OR UPDATE ON stock_balances
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS tasks_set_tenant_id ON tasks;
CREATE TRIGGER tasks_set_tenant_id
BEFORE INSERT OR UPDATE ON tasks
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS movements_set_tenant_id ON movements;
CREATE TRIGGER movements_set_tenant_id
BEFORE INSERT OR UPDATE ON movements
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS audit_events_set_tenant_id ON audit_events;
CREATE TRIGGER audit_events_set_tenant_id
BEFORE INSERT OR UPDATE ON audit_events
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS inventory_sessions_set_tenant_id ON inventory_sessions;
CREATE TRIGGER inventory_sessions_set_tenant_id
BEFORE INSERT OR UPDATE ON inventory_sessions
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS devices_set_tenant_id ON devices;
CREATE TRIGGER devices_set_tenant_id
BEFORE INSERT OR UPDATE ON devices
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS sync_batches_set_tenant_id ON sync_batches;
CREATE TRIGGER sync_batches_set_tenant_id
BEFORE INSERT OR UPDATE ON sync_batches
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS integration_endpoints_set_tenant_id ON integration_endpoints;
CREATE TRIGGER integration_endpoints_set_tenant_id
BEFORE INSERT OR UPDATE ON integration_endpoints
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS integration_jobs_set_tenant_id ON integration_jobs;
CREATE TRIGGER integration_jobs_set_tenant_id
BEFORE INSERT OR UPDATE ON integration_jobs
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

DROP TRIGGER IF EXISTS sku_barcodes_set_context ON sku_barcodes;
CREATE TRIGGER sku_barcodes_set_context
BEFORE INSERT OR UPDATE ON sku_barcodes
FOR EACH ROW
EXECUTE FUNCTION set_barcode_context();

CREATE INDEX IF NOT EXISTS idx_users_tenant_lookup
  ON users (tenant_id, warehouse_id, role, status);

CREATE INDEX IF NOT EXISTS idx_skus_tenant_lookup
  ON skus (tenant_id, warehouse_id, sku_code);

CREATE INDEX IF NOT EXISTS idx_locations_tenant_lookup
  ON locations (tenant_id, warehouse_id, code);

CREATE INDEX IF NOT EXISTS idx_inventory_sessions_lookup
  ON inventory_sessions (tenant_id, warehouse_id, status, session_type);

CREATE INDEX IF NOT EXISTS idx_inventory_count_lines_lookup
  ON inventory_count_lines (session_id, location_id, sku_id);

CREATE INDEX IF NOT EXISTS idx_devices_lookup
  ON devices (tenant_id, warehouse_id, status);

CREATE INDEX IF NOT EXISTS idx_sync_batches_lookup
  ON sync_batches (tenant_id, warehouse_id, status, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_events_lookup
  ON sync_events (batch_id, created_at);

CREATE INDEX IF NOT EXISTS idx_integration_endpoints_lookup
  ON integration_endpoints (tenant_id, warehouse_id, provider, status);

CREATE INDEX IF NOT EXISTS idx_integration_jobs_lookup
  ON integration_jobs (tenant_id, warehouse_id, status, entity_type, created_at DESC);
