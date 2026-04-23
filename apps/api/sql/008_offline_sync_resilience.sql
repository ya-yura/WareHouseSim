ALTER TABLE sync_batches
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;

ALTER TABLE sync_batches
  ADD COLUMN IF NOT EXISTS ack_checkpoint BIGINT;

ALTER TABLE sync_batches
  ADD COLUMN IF NOT EXISTS summary JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE sync_batches
  ADD COLUMN IF NOT EXISTS app_version TEXT;

ALTER TABLE sync_batches
  ADD COLUMN IF NOT EXISTS last_error_code TEXT;

ALTER TABLE sync_batches
  ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES devices(id) ON DELETE SET NULL;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS client_event_id TEXT;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS client_sequence BIGINT;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'acked';

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS error_code TEXT;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS error_message TEXT;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;

ALTER TABLE sync_events
  ADD COLUMN IF NOT EXISTS result JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'sync_events_status_check'
  ) THEN
    ALTER TABLE sync_events
      ADD CONSTRAINT sync_events_status_check
      CHECK (status IN ('acked', 'replayed', 'conflict', 'retryable'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_sync_events_device_lookup
  ON sync_events (device_id, client_event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_events_status_history
  ON sync_events (status, processed_at DESC);

UPDATE sync_batches
SET acknowledged_at = COALESCE(acknowledged_at, received_at),
    ack_checkpoint = COALESCE(ack_checkpoint, 0),
    summary = CASE
      WHEN summary = '{}'::jsonb THEN jsonb_build_object(
        'received', events_count,
        'acked', events_count,
        'replayed', 0,
        'conflicts', 0,
        'retryable', 0
      )
      ELSE summary
    END,
    app_version = COALESCE(app_version, '0.2.0'),
    last_attempt_at = COALESCE(last_attempt_at, processed_at, received_at)
WHERE TRUE;

UPDATE sync_events events
SET device_id = batches.device_id,
    client_event_id = COALESCE(events.client_event_id, events.id::text),
    client_sequence = COALESCE(events.client_sequence, 1),
    acknowledged_at = COALESCE(events.acknowledged_at, batches.received_at),
    processed_at = COALESCE(events.processed_at, batches.processed_at, batches.received_at),
    result = COALESCE(events.result, '{}'::jsonb),
    idempotency_key = COALESCE(events.idempotency_key, events.id::text)
FROM sync_batches batches
WHERE batches.id = events.batch_id;
