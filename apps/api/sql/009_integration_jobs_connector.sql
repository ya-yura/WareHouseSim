ALTER TABLE integration_jobs
  ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;

ALTER TABLE integration_jobs
  ADD COLUMN IF NOT EXISTS last_error_code TEXT;

ALTER TABLE integration_jobs
  ADD COLUMN IF NOT EXISTS dead_letter BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE integration_jobs
SET processed_at = COALESCE(processed_at, updated_at),
    last_error_code = COALESCE(last_error_code, NULL),
    dead_letter = COALESCE(dead_letter, FALSE)
WHERE TRUE;
