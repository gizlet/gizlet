-- Track last push dispatch timestamp for push-lane queue jobs so continuous push/drain
-- never floods duplicates while recovery only re-pushes undispatched or overdue rows.
ALTER TABLE gizlet_review_jobs
  ADD COLUMN dispatched_at timestamptz;

CREATE INDEX quality_firefly_undispatched_idx
  ON gizlet_review_jobs (seq)
  WHERE track = 'firefly' AND status IN ('queued', 'retry') AND dispatched_at IS NULL;

CREATE INDEX quality_firefly_dispatched_idx
  ON gizlet_review_jobs (dispatched_at)
  WHERE track = 'firefly' AND status IN ('queued', 'retry') AND dispatched_at IS NOT NULL;

ALTER TABLE scan_jobs
  ADD COLUMN dispatched_at timestamptz;

CREATE INDEX scan_jobs_dispatch_idx
  ON scan_jobs (seq)
  WHERE status IN ('queued', 'retry');
