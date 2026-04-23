CREATE TABLE IF NOT EXISTS generated_artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('label_pdf')),
  title TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ready', 'failed')),
  byte_size INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  content BYTEA,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  downloaded_at TIMESTAMPTZ,
  CHECK (
    (status = 'ready' AND content IS NOT NULL AND byte_size > 0 AND byte_size = octet_length(content))
    OR
    (status = 'failed' AND content IS NULL AND byte_size = 0)
  )
);

DROP TRIGGER IF EXISTS generated_artifacts_set_tenant_id ON generated_artifacts;
CREATE TRIGGER generated_artifacts_set_tenant_id
BEFORE INSERT OR UPDATE ON generated_artifacts
FOR EACH ROW
EXECUTE FUNCTION set_tenant_id_from_warehouse();

CREATE INDEX IF NOT EXISTS idx_generated_artifacts_lookup
  ON generated_artifacts (warehouse_id, kind, created_at DESC);
