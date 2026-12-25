-- Track last push dispatch timestamp on scan_jobs in its own single-table transaction
-- so online migration cannot deadlock with completeScan() (which locks scan_jobs then gizlet_review_jobs).
ALTER TABLE scan_jobs
  ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;

CREATE INDEX IF NOT EXISTS scan_jobs_dispatch_idx
  ON scan_jobs (seq)
  WHERE status IN ('queued', 'retry');
