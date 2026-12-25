-- Track last push dispatch timestamp on gizlet_review_jobs in its own single-table transaction
-- so online migration cannot deadlock with completeScan() (which locks scan_jobs then gizlet_review_jobs).
ALTER TABLE gizlet_review_jobs
  ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;

CREATE INDEX IF NOT EXISTS quality_firefly_undispatched_idx
  ON gizlet_review_jobs (seq)
  WHERE track = 'firefly' AND status IN ('queued', 'retry') AND dispatched_at IS NULL;

CREATE INDEX IF NOT EXISTS quality_firefly_dispatched_idx
  ON gizlet_review_jobs (dispatched_at)
  WHERE track = 'firefly' AND status IN ('queued', 'retry') AND dispatched_at IS NOT NULL;
