-- Milestone 3: multi-track scoring (firefly, deep_ai, device_perf), configurable formula,
-- and track-scoped job uniqueness/retry while preserving existing quality_scores columns.

DROP INDEX IF EXISTS quality_one_active;
CREATE UNIQUE INDEX quality_one_active
  ON gizlet_review_jobs (repo, tag, revision, file, track, dry_run)
  WHERE status IN ('queued', 'running', 'retry');

DROP INDEX IF EXISTS quality_one_publication;
CREATE UNIQUE INDEX quality_one_publication
  ON gizlet_review_jobs (repo, tag, revision, file, sha256, track)
  WHERE source = 'auto';

CREATE INDEX IF NOT EXISTS quality_by_package_track
  ON gizlet_review_jobs (repo, tag, revision, file, track, seq DESC)
  WHERE NOT dry_run;

CREATE TABLE IF NOT EXISTS quality_tracks (
  track text PRIMARY KEY CHECK (track IN ('firefly', 'deep_ai', 'device_perf')),
  label text NOT NULL,
  description text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('push', 'pull')),
  weight double precision NOT NULL CHECK (weight >= 0 AND weight <= 100),
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO quality_tracks (track, label, description, mode, weight, enabled, sort_order) VALUES
  ('firefly', 'Firefly', 'Static and metadata baseline review on Cloudflare Workers AI', 'push', 0.5, true, 1),
  ('deep_ai', 'Deep AI', 'Deep package, UI, and runtime evaluation via local runner', 'pull', 0.3, true, 2),
  ('device_perf', 'Device Perf', 'Real handheld R36 hardware performance benchmark', 'pull', 0.2, true, 3)
ON CONFLICT (track) DO NOTHING;

CREATE TABLE IF NOT EXISTS quality_formula_config (
  id integer PRIMARY KEY CHECK (id = 1),
  version integer NOT NULL DEFAULT 1,
  mode text NOT NULL CHECK (mode IN ('weighted_mean_renorm')),
  expression text NOT NULL,
  rank_factor_base double precision NOT NULL DEFAULT 0.5 CHECK (rank_factor_base >= 0 AND rank_factor_base <= 2),
  rank_factor_span double precision NOT NULL DEFAULT 0.5 CHECK (rank_factor_span >= 0 AND rank_factor_span <= 2),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO quality_formula_config (id, version, mode, expression, rank_factor_base, rank_factor_span, updated_by)
VALUES (
  1,
  1,
  'weighted_mean_renorm',
  'round(sum(track.score * track.weight) / sum(track.weight)) over completed enabled tracks',
  0.5,
  0.5,
  'system'
)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE VIEW quality_track_scores AS
  SELECT DISTINCT ON (j.repo, j.tag, j.revision, j.file, j.track)
         j.repo, j.tag, j.revision, j.file, j.target, j.tier, j.sha256,
         j.track, j.seq, r.score, r.grade, j.id AS job_id,
         j.judger_name, j.judger_version, r.created_at
    FROM gizlet_review_jobs j
    JOIN gizlet_reviews r ON r.job_id = j.id
   WHERE j.status = 'complete' AND NOT j.dry_run
   ORDER BY j.repo, j.tag, j.revision, j.file, j.track, j.seq DESC;

-- Composite view preserves the exact column contract expected by catalog ranking and dashboard.
-- Because weights renormalize over completed enabled tracks for the latest artifact sha256,
-- Firefly-only packages retain their Firefly score and stale bytes never mix into a composite.
CREATE OR REPLACE VIEW quality_scores AS
  WITH ranked AS (
    SELECT ts.*,
           first_value(ts.sha256) OVER (
             PARTITION BY ts.repo, ts.tag, ts.revision, ts.file
             ORDER BY ts.seq DESC
           ) AS latest_sha256
      FROM quality_track_scores ts
  )
  SELECT r.repo,
         r.tag,
         r.revision,
         r.file,
         (array_agg(r.target ORDER BY r.seq DESC))[1] AS target,
         (array_agg(r.tier ORDER BY r.seq DESC))[1] AS tier,
         r.latest_sha256 AS sha256,
         max(r.seq) AS seq,
         round(sum(r.score::double precision * t.weight) / sum(t.weight))::integer AS score,
         quality_grade(round(sum(r.score::double precision * t.weight) / sum(t.weight))::integer) AS grade,
         (array_agg(r.job_id ORDER BY r.seq DESC))[1] AS job_id
    FROM ranked r
    JOIN quality_tracks t ON t.track = r.track
   WHERE r.sha256 = r.latest_sha256 AND t.enabled AND t.weight > 0
   GROUP BY r.repo, r.tag, r.revision, r.file, r.latest_sha256
   HAVING sum(t.weight) > 0;

-- Drop legacy 7-arg signature so 7-arg and 8-arg callers unambiguously resolve to the DEFAULT overload.
DROP FUNCTION IF EXISTS quality_enqueue(text, text, integer, text, text, text, boolean);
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
BEGIN
  IF coalesce(who, '') = '' THEN RETURN NULL; END IF;
  IF p_track NOT IN ('firefly', 'deep_ai', 'device_perf') THEN RETURN NULL; END IF;
  v_judger_name := CASE p_track
    WHEN 'deep_ai' THEN 'DeepAI'
    WHEN 'device_perf' THEN 'DevicePerf'
    ELSE 'Firefly'
  END;
  INSERT INTO gizlet_review_jobs (repo, tag, revision, file, target, tier, sha256, source, actor, dry_run, track, judger_name, judger_version)
  SELECT p.repo, p.tag, p.revision, p.file, p.target, p.tier, p.sha256, 'manual', who, trial, p_track, v_judger_name, '1.0.0'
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

CREATE OR REPLACE FUNCTION quality_retry(job text) RETURNS text LANGUAGE sql AS $$
  UPDATE gizlet_review_jobs j
     SET status = 'queued',
         stage = 'queued',
         worker_id = NULL,
         lease_expires_at = NULL,
         updated_at = now(),
         available_at = now(),
         finished_at = NULL,
         error = NULL
   WHERE j.id = job AND j.status = 'failed'
     AND EXISTS (
       SELECT 1 FROM packages p
         JOIN releases r USING (repo, tag, revision)
         JOIN gizlets g USING (repo)
        WHERE (p.repo, p.tag, p.revision, p.file, p.sha256) = (j.repo, j.tag, j.revision, j.file, j.sha256)
          AND r.status = 'ready' AND r.mirrored AND g.visibility <> 'blocked' AND p.object IS NOT NULL
     )
     AND NOT EXISTS (
       SELECT 1 FROM gizlet_review_jobs n
        WHERE (n.repo, n.tag, n.revision, n.file, n.track, n.dry_run) = (j.repo, j.tag, j.revision, j.file, j.track, j.dry_run)
          AND n.seq > j.seq
     )
  RETURNING j.id
$$;

CREATE OR REPLACE FUNCTION refresh_gizlet_quality_rank(p_repo text) RETURNS void LANGUAGE sql AS $$
  WITH modes(mode, channel, target, compat, tier) AS (
    VALUES
      ('web-stable'::text, 'stable'::text, NULL::text, NULL::text, NULL::text),
      ('web-dev'::text, 'dev'::text, NULL::text, NULL::text, NULL::text),
      ('os-stable-gnu-musl-lite2'::text, 'stable'::text, 'aarch64-unknown-linux-gnu'::text, 'aarch64-unknown-linux-musl'::text, 'lite'::text),
      ('os-dev-gnu-musl-lite2'::text, 'dev'::text, 'aarch64-unknown-linux-gnu'::text, 'aarch64-unknown-linux-musl'::text, 'lite'::text),
      ('os-stable-gnu-lite2'::text, 'stable'::text, 'aarch64-unknown-linux-gnu'::text, NULL::text, 'lite'::text),
      ('os-dev-gnu-lite2'::text, 'dev'::text, 'aarch64-unknown-linux-gnu'::text, NULL::text, 'lite'::text)
  ),
  cfg AS (
    SELECT COALESCE(c.rank_factor_base, 0.5) AS base,
           COALESCE(c.rank_factor_span, 0.5) AS span
      FROM (SELECT 1) AS one
      LEFT JOIN quality_formula_config c ON c.id = 1
  )
  INSERT INTO gizlet_quality_rank (
    repo, mode, selected_tag, selected_revision, selected_file, selected_target, selected_tier,
    selected_sha256, score, grade, pending, factor, effective_rank_score, rank_score, flame,
    updated_at, refreshed_at
  )
  SELECT g.repo, m.mode,
         quality.tag, quality.revision, quality.file, quality.target, quality.tier, quality.sha256,
         quality.score, quality.grade, COALESCE(quality.pending, false), COALESCE(quality.factor, 1.0),
         (g.rank_score * COALESCE(quality.factor, 1.0))::double precision,
         g.rank_score, g.flame, g.updated_at, now()
    FROM gizlets g
    CROSS JOIN modes m
    CROSS JOIN cfg
    LEFT JOIN LATERAL (
      SELECT p.tag, p.revision, p.file, p.target, p.tier, p.sha256,
             current_quality.score, current_quality.grade,
             (EXISTS (
                SELECT 1
                  FROM gizlet_review_jobs pending_job
                 WHERE pending_job.repo = p.repo AND pending_job.tag = p.tag
                   AND pending_job.revision = p.revision AND pending_job.file = p.file
                   AND pending_job.sha256 = p.sha256 AND NOT pending_job.dry_run
                   AND pending_job.status IN ('queued', 'running', 'retry')
              ) OR (current_quality.score IS NULL AND previous_quality.score IS NOT NULL)) AS pending,
             (cfg.base + cfg.span * COALESCE(current_quality.score, previous_quality.score)::double precision / 100.0) AS factor
        FROM releases current_release
        JOIN packages p
          ON p.repo = current_release.repo AND p.tag = current_release.tag
         AND p.revision = current_release.revision
        LEFT JOIN quality_scores current_quality
          ON current_quality.repo = p.repo AND current_quality.tag = p.tag
         AND current_quality.revision = p.revision AND current_quality.file = p.file
         AND current_quality.target = p.target AND current_quality.tier = p.tier
         AND current_quality.sha256 = p.sha256
        LEFT JOIN LATERAL (
          SELECT previous.score
            FROM quality_scores previous
            JOIN releases pr ON pr.repo = previous.repo AND pr.tag = previous.tag
           WHERE previous.repo = p.repo AND previous.target = p.target AND previous.tier = p.tier
             AND (previous.tag, previous.revision, previous.file, previous.sha256)
                 IS DISTINCT FROM (p.tag, p.revision, p.file, p.sha256)
             AND pr.status = 'ready'
             AND CASE WHEN m.channel = 'stable' THEN
               (pr.tag = g.stable_tag OR pr.tag = g.previous_stable_tag
                 OR (pr.source = 'github' AND strpos(split_part(pr.version, '+', 1), '-') = 0))
               ELSE pr.published_at <= current_release.published_at
             END
           ORDER BY previous.seq DESC
           LIMIT 1
        ) previous_quality ON TRUE
       WHERE current_release.repo = g.repo
         AND current_release.status = 'ready' AND current_release.mirrored
         AND current_release.repository_id IS NOT DISTINCT FROM g.repository_id
         AND p.object IS NOT NULL AND p.sha256 IS NOT NULL
         AND (m.target IS NULL OR p.target = m.target OR (m.compat IS NOT NULL AND p.target = m.compat))
         AND (m.tier IS NULL OR (m.tier = 'lite' AND p.tier = 'lite')
              OR (m.tier = 'full' AND p.tier IN ('full', 'lite')))
         AND CASE WHEN m.channel = 'stable' THEN
           (g.stable_tag IS NOT NULL AND (current_release.tag = g.stable_tag
             OR current_release.tag = g.previous_stable_tag
             OR (current_release.source = 'github'
                 AND strpos(split_part(current_release.version, '+', 1), '-') = 0)))
           ELSE current_release.tag = g.latest_tag
         END
       ORDER BY
         CASE WHEN m.channel = 'stable' THEN
           CASE WHEN current_release.tag = g.stable_tag THEN 0
                WHEN current_release.tag = g.previous_stable_tag THEN 1 ELSE 2 END
         ELSE 0 END,
         CASE WHEN m.channel = 'stable' THEN
           string_to_array(substring(current_release.version from '^v?([0-9]+(?:[.][0-9]+)*)'), '.')::numeric[]
         ELSE NULL END DESC NULLS LAST,
         CASE WHEN m.channel = 'stable' THEN current_release.published_at ELSE NULL END DESC NULLS LAST,
         (p.target = COALESCE(m.target, 'aarch64-unknown-linux-gnu')) DESC,
         CASE WHEN m.tier = 'full' THEN (p.tier = 'full') ELSE (p.tier = 'lite') END DESC,
         p.file ASC
       LIMIT 1
    ) quality ON TRUE
   WHERE g.repo = p_repo
  ON CONFLICT (repo, mode) DO UPDATE SET
    selected_tag = EXCLUDED.selected_tag,
    selected_revision = EXCLUDED.selected_revision,
    selected_file = EXCLUDED.selected_file,
    selected_target = EXCLUDED.selected_target,
    selected_tier = EXCLUDED.selected_tier,
    selected_sha256 = EXCLUDED.selected_sha256,
    score = EXCLUDED.score,
    grade = EXCLUDED.grade,
    pending = EXCLUDED.pending,
    factor = EXCLUDED.factor,
    effective_rank_score = EXCLUDED.effective_rank_score,
    rank_score = EXCLUDED.rank_score,
    flame = EXCLUDED.flame,
    updated_at = EXCLUDED.updated_at,
    refreshed_at = EXCLUDED.refreshed_at;
$$;

CREATE OR REPLACE FUNCTION refresh_all_gizlet_quality_ranks() RETURNS void LANGUAGE sql AS $$
  SELECT refresh_gizlet_quality_rank(repo) FROM gizlets;
$$;

SELECT refresh_all_gizlet_quality_ranks();
