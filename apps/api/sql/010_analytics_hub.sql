CREATE TABLE IF NOT EXISTS analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT,
  category TEXT NOT NULL,
  event_name TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'system',
  status TEXT,
  route TEXT,
  http_method TEXT,
  http_status INTEGER,
  duration_ms INTEGER,
  page_key TEXT,
  task_type TEXT,
  operation_type TEXT,
  sync_status TEXT,
  integration_status TEXT,
  entity_type TEXT,
  entity_id UUID,
  sku_id UUID REFERENCES skus(id) ON DELETE SET NULL,
  location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  value NUMERIC(14, 2),
  request_id TEXT,
  trace_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_warehouse_time
  ON analytics_events (warehouse_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_category_name
  ON analytics_events (warehouse_id, category, event_name, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_actor_time
  ON analytics_events (warehouse_id, actor_user_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_route
  ON analytics_events (warehouse_id, route, occurred_at DESC)
  WHERE route IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_events_page
  ON analytics_events (warehouse_id, page_key, occurred_at DESC)
  WHERE page_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_events_status
  ON analytics_events (warehouse_id, status, occurred_at DESC)
  WHERE status IS NOT NULL;
