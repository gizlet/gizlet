-- Precomputed quality-adjusted ranks for the catalog paths used by Gizlet web and Gizlet OS.
-- The cache deliberately covers a small, stable set of request profiles. Other filters retain
-- the query-time quality selector in src/db.ts, so adding this table does not change their semantics.
CREATE TABLE gizlet_quality_rank (
  repo text NOT NULL REFERENCES gizlets(repo) ON DELETE CASCADE ON UPDATE CASCADE,
  mode text NOT NULL CHECK (mode IN (
    'web-stable', 'web-dev',
    'os-stable-gnu-musl-lite2', 'os-dev-gnu-musl-lite2',
    'os-stable-gnu-lite2', 'os-dev-gnu-lite2'
  )),
  selected_tag text,
  selected_revision integer,
  selected_file text,
  selected_target text,
  selected_tier text,
  selected_sha256 text,
  score integer,
  grade text,
  pending boolean NOT NULL DEFAULT false,
  factor double precision NOT NULL DEFAULT 1,
  effective_rank_score double precision NOT NULL DEFAULT 0,
  rank_score double precision NOT NULL DEFAULT 0,
  flame bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo, mode)
);

-- One ordered index per profile lets PostgreSQL walk the precomputed order and then apply
-- ordinary catalog filters. The rank expression is never evaluated with a per-row LATERAL.
CREATE INDEX gizlet_quality_rank_web_stable_idx
  ON gizlet_quality_rank (effective_rank_score DESC, flame DESC, updated_at DESC, repo ASC)
  WHERE mode = 'web-stable';
CREATE INDEX gizlet_quality_rank_web_dev_idx
  ON gizlet_quality_rank (effective_rank_score DESC, flame DESC, updated_at DESC, repo ASC)
  WHERE mode = 'web-dev';
CREATE INDEX gizlet_quality_rank_os_stable_compat_idx
  ON gizlet_quality_rank (effective_rank_score DESC, flame DESC, updated_at DESC, repo ASC)
  WHERE mode = 'os-stable-gnu-musl-lite2';
CREATE INDEX gizlet_quality_rank_os_dev_compat_idx
  ON gizlet_quality_rank (effective_rank_score DESC, flame DESC, updated_at DESC, repo ASC)
  WHERE mode = 'os-dev-gnu-musl-lite2';
CREATE INDEX gizlet_quality_rank_os_stable_gnu_idx
  ON gizlet_quality_rank (effective_rank_score DESC, flame DESC, updated_at DESC, repo ASC)
  WHERE mode = 'os-stable-gnu-lite2';
CREATE INDEX gizlet_quality_rank_os_dev_gnu_idx
  ON gizlet_quality_rank (effective_rank_score DESC, flame DESC, updated_at DESC, repo ASC)
  WHERE mode = 'os-dev-gnu-lite2';

-- Refresh one repository's six profiles. Package selection intentionally mirrors the existing
-- qualityCatalogSql selector. In particular, split=2 profiles keep no split predicate here because
-- split is an install capability filter and the selected quality package remains tier/target based.
CREATE OR REPLACE FUNCTION refresh_gizlet_quality_rank(p_repo text) RETURNS void LANGUAGE sql AS $$
  WITH modes(mode, channel, target, compat, tier) AS (
    VALUES
      ('web-stable'::text, 'stable'::text, NULL::text, NULL::text, NULL::text),
      ('web-dev'::text, 'dev'::text, NULL::text, NULL::text, NULL::text),
      ('os-stable-gnu-musl-lite2'::text, 'stable'::text, 'aarch64-unknown-linux-gnu'::text, 'aarch64-unknown-linux-musl'::text, 'lite'::text),
      ('os-dev-gnu-musl-lite2'::text, 'dev'::text, 'aarch64-unknown-linux-gnu'::text, 'aarch64-unknown-linux-musl'::text, 'lite'::text),
      ('os-stable-gnu-lite2'::text, 'stable'::text, 'aarch64-unknown-linux-gnu'::text, NULL::text, 'lite'::text),
      ('os-dev-gnu-lite2'::text, 'dev'::text, 'aarch64-unknown-linux-gnu'::text, NULL::text, 'lite'::text)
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
             (0.5 + COALESCE(current_quality.score, previous_quality.score)::double precision / 200.0) AS factor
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

CREATE OR REPLACE FUNCTION trg_refresh_gizlet_quality_rank() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_gizlet_quality_rank(COALESCE(NEW.repo, OLD.repo));
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION trg_refresh_gizlet_quality_rank_score() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE gizlet_quality_rank
     SET rank_score = NEW.rank_score,
         effective_rank_score = (NEW.rank_score * factor)::double precision,
         flame = NEW.flame,
         updated_at = NEW.updated_at,
         refreshed_at = now()
   WHERE repo = NEW.repo;
  RETURN NULL;
END;
$$;

-- Parent writes that change package selection or quality history eligibility require a full refresh.
CREATE TRIGGER gizlets_refresh_quality_rank
  AFTER INSERT OR UPDATE OF repository_id, latest_tag, stable_tag, previous_stable_tag OR DELETE ON gizlets
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_gizlet_quality_rank();

-- Fame/age decay changes only copy the new base rank and avoid re-running package selection.
CREATE TRIGGER gizlets_refresh_quality_rank_score
  AFTER UPDATE OF flame, created_at, updated_at, rank_score ON gizlets
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_gizlet_quality_rank_score();

-- Child writes can change the selected release or package. This also covers mirror repairs and
-- release re-publication, whose quality jobs may be inserted by another trigger in the same tx.
CREATE TRIGGER releases_refresh_quality_rank
  AFTER INSERT OR UPDATE OR DELETE ON releases
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_gizlet_quality_rank();
CREATE TRIGGER packages_refresh_quality_rank
  AFTER INSERT OR UPDATE OR DELETE ON packages
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_gizlet_quality_rank();

-- A completed report or an active job changes both quality metadata and the historical fallback.
CREATE TRIGGER quality_jobs_refresh_rank
  AFTER INSERT OR UPDATE OR DELETE ON gizlet_review_jobs
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_gizlet_quality_rank();
CREATE OR REPLACE FUNCTION trg_refresh_gizlet_quality_rank_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE review_repo text;
BEGIN
  SELECT repo INTO review_repo FROM gizlet_review_jobs WHERE id = COALESCE(NEW.job_id, OLD.job_id);
  IF review_repo IS NOT NULL THEN
    PERFORM refresh_gizlet_quality_rank(review_repo);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER quality_reviews_refresh_rank
  AFTER INSERT OR UPDATE OR DELETE ON gizlet_reviews
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_gizlet_quality_rank_review();

-- Backfill rows atomically for databases that already contain catalog data.
SELECT refresh_gizlet_quality_rank(repo) FROM gizlets;
ANALYZE gizlet_quality_rank;
