-- Firefly 2.0: configurable rule deductions, zero-AI recomputation metadata, and bumped default judger version.

CREATE TABLE IF NOT EXISTS firefly_scoring_config (
  id integer PRIMARY KEY CHECK (id = 1),
  version integer NOT NULL DEFAULT 1,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO firefly_scoring_config (id, version, updated_by)
VALUES (1, 1, 'system')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS firefly_rule_config (
  rule text PRIMARY KEY CHECK (rule ~ '^Q[0-9]{3}$'),
  category text NOT NULL CHECK (category IN ('classification', 'runtime', 'hygiene', 'controls', 'store')),
  label text NOT NULL,
  description text NOT NULL,
  deduction integer NOT NULL CHECK (deduction BETWEEN 0 AND 100),
  enabled boolean NOT NULL DEFAULT true,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO firefly_rule_config (rule, category, label, description, deduction, enabled, params, sort_order) VALUES
  ('Q001', 'classification', 'Kind mismatch', 'manifest.kind differs from the release declaration', 35, true, '{}'::jsonb, 10),
  ('Q002', 'classification', 'Category mismatch', 'manifest category differs from the release declaration', 15, true, '{}'::jsonb, 20),
  ('Q003', 'classification', 'Subcategory mismatch', 'manifest subcategory differs from the release declaration', 5, true, '{}'::jsonb, 30),
  ('Q004', 'classification', 'Platform / target mismatch', 'manifest platform or target differs from the package target', 20, true, '{}'::jsonb, 40),
  ('Q005', 'classification', 'Description mismatch', 'manifest.description differs from the store description', 10, true, '{}'::jsonb, 50),
  ('Q101', 'runtime', 'Bundled shared Java 8', 'Package bundles a Java 8 runtime even though shared runtime-java8 is available', 25, true, '{}'::jsonb, 60),
  ('Q102', 'runtime', 'Redundant system libs', 'Package carries shared/system libc, libm, libstdc++, libgcc_s, or ld-linux', 10, true, '{}'::jsonb, 70),
  ('Q103', 'runtime', 'Runtime extracted to saves', 'Startup script extracts a Java runtime into GIZLET_SAVE_DIR', 25, true, '{}'::jsonb, 80),
  ('Q104', 'runtime', 'Cross-platform installers', 'Linux package includes unused .dmg, .msi, or .pkg installers', 10, true, '{}'::jsonb, 90),
  ('Q201', 'hygiene', 'Package size limit', 'Package exceeds declared max_size or default 512 MB / 1 GB thresholds', 20, true, '{"warn_bytes":268435456,"issue_bytes":536870912,"severe_bytes":1073741824,"severe_deduction":30}'::jsonb, 100),
  ('Q202', 'hygiene', 'Duplicate ZIP entries', 'Archive lists the same entry path more than once', 10, true, '{}'::jsonb, 110),
  ('Q203', 'hygiene', 'Build artifacts', 'Package includes .git, node_modules, target/debug, __pycache__, .o, .pdb, or .pyc', 15, true, '{}'::jsonb, 120),
  ('Q204', 'hygiene', 'Regenerable cache data', 'Package includes cache directories above threshold bytes', 15, true, '{"min_bytes":65536}'::jsonb, 130),
  ('Q205', 'hygiene', 'OS clutter files', 'Package includes .DS_Store, __MACOSX/, or Thumbs.db', 5, true, '{}'::jsonb, 140),
  ('Q301', 'controls', 'Missing game controls', 'Game or controls-required app omits control documentation', 15, true, '{}'::jsonb, 150),
  ('Q401', 'store', 'Missing screenshots', 'App or game has no published screenshots', 20, true, '{}'::jsonb, 160),
  ('Q402', 'store', 'Missing cover image', 'App or game has no published cover image', 15, true, '{}'::jsonb, 170),
  ('Q403', 'store', 'Short or missing description', 'App or game description is missing or below minimum length', 10, true, '{"min_chars":12}'::jsonb, 180),
  ('Q404', 'store', 'Missing license', 'Release metadata omits license information', 5, true, '{}'::jsonb, 190),
  ('Q405', 'store', 'Missing about page', 'Release metadata omits long-form about documentation', 5, true, '{}'::jsonb, 200)
ON CONFLICT (rule) DO NOTHING;

-- Bump default judger_version for new Firefly jobs and upgrade unfinished queued/retry rows.
ALTER TABLE gizlet_review_jobs ALTER COLUMN judger_version SET DEFAULT '2.0.0';
UPDATE gizlet_review_jobs
   SET judger_version = '2.0.0'
 WHERE track = 'firefly' AND status IN ('queued', 'retry') AND judger_version <> '2.0.0';

CREATE OR REPLACE FUNCTION quality_enqueue(
  k text,
  t text,
  rev integer,
  f text,
  digest text,
  who text,
  trial boolean,
  p_track text DEFAULT 'firefly'
)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  job text;
  v_judger_name text;
  v_judger_version text;
BEGIN
  IF coalesce(who, '') = '' THEN RETURN NULL; END IF;
  IF p_track NOT IN ('firefly', 'deep_ai', 'device_perf') THEN RETURN NULL; END IF;
  v_judger_name := CASE p_track
    WHEN 'deep_ai' THEN 'DeepAI'
    WHEN 'device_perf' THEN 'DevicePerf'
    ELSE 'Firefly'
  END;
  v_judger_version := CASE p_track
    WHEN 'firefly' THEN '2.0.0'
    ELSE '1.0.0'
  END;
  INSERT INTO gizlet_review_jobs (repo, tag, revision, file, target, tier, sha256, source, actor, dry_run, track, judger_name, judger_version)
  SELECT p.repo, p.tag, p.revision, p.file, p.target, p.tier, p.sha256, 'manual', who, trial, p_track, v_judger_name, v_judger_version
    FROM packages p
    JOIN releases r USING (repo, tag, revision)
    JOIN gizlets g USING (repo)
   WHERE p.repo = k AND p.tag = t AND p.revision = rev AND p.file = f AND p.sha256 = digest
     AND p.object IS NOT NULL AND r.status = 'ready' AND r.mirrored
     AND g.visibility <> 'blocked' AND p.file LIKE '%.gzl'
  ON CONFLICT (repo, tag, revision, file, track, dry_run) WHERE status IN ('queued', 'running', 'retry')
  DO UPDATE SET id = gizlet_review_jobs.id
  RETURNING id INTO job;
  RETURN job;
END $$;
