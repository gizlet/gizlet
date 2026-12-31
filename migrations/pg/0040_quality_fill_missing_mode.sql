-- Multi-track scoring with per-track missing_score defaults (default 50),
-- updated track weights (firefly 0.2, deep_ai 0.4, device_perf 0.4),
-- weighted_mean_fill_missing formula mode, and non-deduction deep_ai appeal preservation.

ALTER TABLE quality_tracks
  ADD COLUMN IF NOT EXISTS missing_score integer NOT NULL DEFAULT 50
  CHECK (missing_score BETWEEN 0 AND 100);

UPDATE quality_tracks
   SET weight = CASE track
         WHEN 'firefly' THEN 0.2
         WHEN 'deep_ai' THEN 0.4
         WHEN 'device_perf' THEN 0.4
         ELSE weight
       END,
       missing_score = 50,
       enabled = true,
       updated_at = now()
 WHERE track IN ('firefly', 'deep_ai', 'device_perf');

DO $$
DECLARE
  con_name text;
BEGIN
  FOR con_name IN
    SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = current_schema()
       AND t.relname = 'quality_formula_config'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) LIKE '%mode%'
  LOOP
    EXECUTE format('ALTER TABLE quality_formula_config DROP CONSTRAINT %I', con_name);
  END LOOP;
END $$;

ALTER TABLE quality_formula_config
  ADD CONSTRAINT quality_formula_config_mode_check
  CHECK (mode IN ('weighted_mean_renorm', 'weighted_mean_fill_missing'));

UPDATE quality_formula_config
   SET mode = 'weighted_mean_fill_missing',
       expression = 'round(sum(coalesce(track.score, track.missing_score) * track.weight) / sum(track.weight)) over enabled tracks',
       updated_by = 'system',
       updated_at = now()
 WHERE id = 1;

-- Composite view:
-- - `weighted_mean_renorm`: weighted mean over completed enabled tracks only.
-- - `weighted_mean_fill_missing`: weighted mean over all enabled tracks (weight > 0),
--   substituting each missing track's `missing_score` (default 50).
-- Packages with zero completed enabled tracks remain absent (unrated / NULL).
CREATE OR REPLACE VIEW quality_scores AS
  WITH ranked AS (
    SELECT ts.*,
           first_value(ts.sha256) OVER (
             PARTITION BY ts.repo, ts.tag, ts.revision, ts.file
             ORDER BY ts.seq DESC
           ) AS latest_sha256
      FROM quality_track_scores ts
  ),
  cfg AS (
    SELECT COALESCE(c.mode, 'weighted_mean_fill_missing') AS mode
      FROM (SELECT 1) AS one
      LEFT JOIN quality_formula_config c ON c.id = 1
  ),
  enabled_summary AS (
    SELECT COALESCE(SUM(weight), 0)::double precision AS total_weight,
           COALESCE(SUM(missing_score::double precision * weight), 0)::double precision AS total_missing_weighted
      FROM quality_tracks
     WHERE enabled AND weight > 0
  ),
  grouped AS (
    SELECT r.repo,
           r.tag,
           r.revision,
           r.file,
           (array_agg(r.target ORDER BY r.seq DESC))[1] AS target,
           (array_agg(r.tier ORDER BY r.seq DESC))[1] AS tier,
           r.latest_sha256 AS sha256,
           max(r.seq) AS seq,
           (array_agg(r.job_id ORDER BY r.seq DESC))[1] AS job_id,
           LEAST(
             100,
             GREATEST(
               0,
               round(
                 CASE
                   WHEN cfg.mode = 'weighted_mean_fill_missing' AND es.total_weight > 0 THEN
                     (es.total_missing_weighted + SUM((r.score - t.missing_score)::double precision * t.weight)) / es.total_weight
                   ELSE
                     SUM(r.score::double precision * t.weight) / SUM(t.weight)
                 END
               )::integer
             )
           ) AS score
      FROM ranked r
      JOIN quality_tracks t ON t.track = r.track
      CROSS JOIN cfg
      CROSS JOIN enabled_summary es
     WHERE r.sha256 = r.latest_sha256 AND t.enabled AND t.weight > 0
     GROUP BY r.repo, r.tag, r.revision, r.file, r.latest_sha256, cfg.mode, es.total_weight, es.total_missing_weighted
     HAVING SUM(t.weight) > 0
  )
  SELECT repo,
         tag,
         revision,
         file,
         target,
         tier,
         sha256,
         seq,
         score,
         quality_grade(score) AS grade,
         job_id
    FROM grouped;

-- Preserve non-deduction scores for both deep_ai and device_perf on accepted appeals,
-- while continuing to recompute deduction-based Firefly reviews.
CREATE OR REPLACE FUNCTION quality_resolve(appeal text, accepted boolean, note text, who text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  a gizlet_review_appeals%ROWTYPE;
  v_track text;
  amended jsonb;
  points integer;
BEGIN
  IF coalesce(who, '') = '' OR coalesce(trim(note), '') = '' OR accepted IS NULL THEN
    RETURN false;
  END IF;
  UPDATE gizlet_review_appeals
     SET status = CASE WHEN accepted THEN 'accepted' ELSE 'rejected' END,
         resolution = note,
         resolved_by = who,
         resolved_at = now()
   WHERE id = appeal AND status = 'open'
   RETURNING * INTO a;
  IF NOT FOUND THEN RETURN false; END IF;
  IF accepted THEN
    SELECT track INTO v_track FROM gizlet_review_jobs WHERE id = a.job_id;
    PERFORM 1 FROM gizlet_reviews WHERE job_id = a.job_id FOR UPDATE;
    SELECT coalesce(jsonb_agg(f ORDER BY ord), '[]'::jsonb),
           greatest(0, 100 - coalesce(sum((f->>'deduction')::integer), 0))
      INTO amended, points
      FROM gizlet_reviews r,
           jsonb_array_elements(r.findings) WITH ORDINALITY AS x(f, ord)
     WHERE r.job_id = a.job_id AND f->>'rule' <> a.rule;
    UPDATE gizlet_reviews
       SET meta = CASE WHEN meta ? 'original' THEN meta ELSE meta || jsonb_build_object(
             'original', jsonb_build_object('score', score, 'summary', summary, 'findings', findings)
           ) END,
           findings = amended,
           score = CASE WHEN v_track = 'firefly' THEN points ELSE score END,
           grade = CASE WHEN v_track = 'firefly' THEN quality_grade(points) ELSE grade END,
           summary = CASE WHEN v_track = 'firefly' THEN '' ELSE summary END
     WHERE job_id = a.job_id;
  END IF;
  RETURN true;
END $$;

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
  enabled_summary AS (
    SELECT COALESCE(SUM(weight), 0)::double precision AS total_weight,
           COALESCE(SUM(missing_score::double precision * weight), 0)::double precision AS total_missing_weighted
      FROM quality_tracks
     WHERE enabled AND weight > 0
  ),
  cfg AS (
    SELECT COALESCE(c.rank_factor_base, 0.5) AS base,
           COALESCE(c.rank_factor_span, 0.5) AS span,
           CASE
             WHEN COALESCE(c.mode, 'weighted_mean_fill_missing') = 'weighted_mean_fill_missing' AND es.total_weight > 0 THEN
               COALESCE(c.rank_factor_base, 0.5)
               + COALESCE(c.rank_factor_span, 0.5) * (es.total_missing_weighted / es.total_weight) / 100.0
             ELSE 1.0
           END AS unrated_factor
      FROM (SELECT 1) AS one
      LEFT JOIN quality_formula_config c ON c.id = 1
      CROSS JOIN enabled_summary es
  )
  INSERT INTO gizlet_quality_rank (
    repo, mode, selected_tag, selected_revision, selected_file, selected_target, selected_tier,
    selected_sha256, score, grade, pending, factor, effective_rank_score, rank_score, flame,
    updated_at, refreshed_at
  )
  SELECT g.repo, m.mode,
         quality.tag, quality.revision, quality.file, quality.target, quality.tier, quality.sha256,
         quality.score, quality.grade, COALESCE(quality.pending, false), COALESCE(quality.factor, cfg.unrated_factor),
         (g.rank_score * COALESCE(quality.factor, cfg.unrated_factor))::double precision,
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

SELECT refresh_all_gizlet_quality_ranks();
