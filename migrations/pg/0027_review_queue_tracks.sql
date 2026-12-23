-- Explicit queue lane and lease tracking on gizlet_review_jobs so Firefly runs on the
-- push lane ('firefly') without accidentally dispatching future pull lanes ('deep_ai', 'device_perf').
ALTER TABLE gizlet_review_jobs
  ADD COLUMN track text NOT NULL DEFAULT 'firefly' CHECK (track IN ('firefly', 'deep_ai', 'device_perf')),
  ADD COLUMN worker_id text,
  ADD COLUMN lease_expires_at timestamptz;

CREATE INDEX quality_track_work ON gizlet_review_jobs (track, status, available_at, seq);
CREATE INDEX quality_active_lease ON gizlet_review_jobs (track, lease_expires_at) WHERE status = 'running';
