-- Release malware scanning queue and SHA-256 verdict cache (Milestone 2).
-- releases.scan and releases.scan_report already exist from 0015_business_schema.sql.

CREATE TABLE package_scans (
  sha256 text PRIMARY KEY,
  verdict text NOT NULL CHECK (verdict IN ('clean', 'review', 'infected')),
  defs_version text NOT NULL,
  engine text NOT NULL,
  report_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  scanned_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX package_scans_scanned_at_idx ON package_scans (scanned_at);

CREATE TABLE scan_jobs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  seq bigserial UNIQUE NOT NULL,
  repo text NOT NULL REFERENCES gizlets(repo) ON DELETE CASCADE ON UPDATE CASCADE,
  tag text NOT NULL,
  revision integer NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'retry', 'complete', 'quarantined', 'infected', 'failed', 'stale')),
  stage text NOT NULL DEFAULT 'queued',
  mode text NOT NULL DEFAULT 'shadow' CHECK (mode IN ('shadow', 'enforce')),
  attempts integer NOT NULL DEFAULT 0,
  worker_id text,
  defs_version text,
  error text,
  report_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  lease_expires_at timestamptz
);
CREATE UNIQUE INDEX scan_jobs_one_active ON scan_jobs (repo, tag, revision)
  WHERE status IN ('queued', 'running', 'retry');
CREATE INDEX scan_jobs_work ON scan_jobs (status, available_at, seq);
CREATE INDEX scan_jobs_release ON scan_jobs (repo, tag, revision, seq DESC);
CREATE INDEX scan_jobs_active_lease ON scan_jobs (lease_expires_at) WHERE status = 'running';

ALTER TABLE releases
  ADD COLUMN scan_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN scan_queued_at timestamptz;
