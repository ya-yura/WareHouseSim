ALTER TABLE inventory_sessions
  ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT 'Инвентаризация';

ALTER TABLE inventory_sessions
  ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

ALTER TABLE inventory_sessions
  ADD COLUMN IF NOT EXISTS scope_kind TEXT NOT NULL DEFAULT 'all';

ALTER TABLE inventory_sessions
  ADD COLUMN IF NOT EXISTS scope JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE inventory_sessions
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE inventory_sessions
  ADD COLUMN IF NOT EXISTS closed_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE inventory_count_lines
  ADD COLUMN IF NOT EXISTS is_counted BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE inventory_count_lines
  ADD COLUMN IF NOT EXISTS counted_at TIMESTAMPTZ;

ALTER TABLE inventory_count_lines
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE inventory_count_lines
  ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

ALTER TABLE inventory_count_lines
  ADD COLUMN IF NOT EXISTS adjustment_movement_id UUID REFERENCES movements(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'inventory_sessions_scope_kind_check'
  ) THEN
    ALTER TABLE inventory_sessions
      ADD CONSTRAINT inventory_sessions_scope_kind_check
      CHECK (scope_kind IN ('all', 'locations', 'skus', 'tasks'));
  END IF;
END $$;

UPDATE inventory_count_lines lines
SET is_counted = TRUE,
    counted_at = COALESCE(lines.counted_at, lines.created_at),
    updated_at = NOW()
FROM inventory_sessions sessions
WHERE sessions.id = lines.session_id
  AND sessions.status = 'completed'
  AND lines.is_counted = FALSE;

CREATE INDEX IF NOT EXISTS idx_inventory_sessions_status_updated
  ON inventory_sessions (warehouse_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_count_lines_session_counted
  ON inventory_count_lines (session_id, is_counted, delta_quantity);
