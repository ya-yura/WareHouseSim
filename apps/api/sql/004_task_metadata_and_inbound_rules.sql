ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_tasks_metadata_gin
  ON tasks
  USING gin (metadata);
