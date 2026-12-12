-- 1. gizlets explicitly records current and previous stable pointers, decoupling from version string format
ALTER TABLE gizlets ADD COLUMN stable_tag TEXT;
ALTER TABLE gizlets ADD COLUMN previous_stable_tag TEXT;

-- Backfill existing stable pointers from the top 2 ready non-prerelease releases ordered by
-- numeric version precedence (matching compareVersions, tie-breaking by published_at DESC)
-- so an older maintenance release indexed later never downgrades existing installations.
WITH c0 AS (
  SELECT
    r.repo,
    r.tag,
    r.published_at,
    CASE
      WHEN instr(CASE WHEN substr(r.version, 1, 1) = 'v' THEN substr(r.version, 2) ELSE r.version END, '+') > 0
      THEN substr(
        CASE WHEN substr(r.version, 1, 1) = 'v' THEN substr(r.version, 2) ELSE r.version END,
        1,
        instr(CASE WHEN substr(r.version, 1, 1) = 'v' THEN substr(r.version, 2) ELSE r.version END, '+') - 1
      )
      ELSE CASE WHEN substr(r.version, 1, 1) = 'v' THEN substr(r.version, 2) ELSE r.version END
    END AS core
  FROM releases r
  WHERE r.status = 'ready'
),
p1 AS (
  SELECT repo, tag, published_at,
         CAST(substr(core || '....', 1, instr(core || '....', '.') - 1) AS INTEGER) AS v1,
         substr(core || '....', instr(core || '....', '.') + 1) AS r1
  FROM c0 WHERE instr(core, '-') = 0
),
p2 AS (
  SELECT repo, tag, published_at, v1,
         CAST(substr(r1, 1, instr(r1, '.') - 1) AS INTEGER) AS v2,
         substr(r1, instr(r1, '.') + 1) AS r2
  FROM p1
),
p3 AS (
  SELECT repo, tag, published_at, v1, v2,
         CAST(substr(r2, 1, instr(r2, '.') - 1) AS INTEGER) AS v3,
         substr(r2, instr(r2, '.') + 1) AS r3
  FROM p2
),
p4 AS (
  SELECT repo, tag, published_at, v1, v2, v3,
         CAST(substr(r3, 1, instr(r3, '.') - 1) AS INTEGER) AS v4,
         substr(r3, instr(r3, '.') + 1) AS r4
  FROM p3
),
ranked AS (
  SELECT repo, tag,
         ROW_NUMBER() OVER (
           PARTITION BY repo
           ORDER BY v1 DESC, v2 DESC, v3 DESC, v4 DESC,
                    CAST(substr(r4, 1, instr(r4, '.') - 1) AS INTEGER) DESC,
                    published_at DESC
         ) AS rn
  FROM p4
)
UPDATE gizlets
   SET stable_tag = (SELECT tag FROM ranked WHERE ranked.repo = gizlets.repo AND ranked.rn = 1),
       previous_stable_tag = (SELECT tag FROM ranked WHERE ranked.repo = gizlets.repo AND ranked.rn = 2);

-- 2. Audit info for explicit stable promotions, duplicate-delivery guard, & normalize legacy 'promoted' source
ALTER TABLE releases ADD COLUMN promoted_at INTEGER;
ALTER TABLE releases ADD COLUMN promoted_by TEXT;
ALTER TABLE releases ADD COLUMN stable_checked_revision INTEGER;
UPDATE releases SET stable_checked_revision = revision WHERE status = 'ready';
UPDATE releases SET source = 'uploaded' WHERE source = 'promoted';

-- 3. hosted_builds supports build reservation tags and per-build upload tokens
ALTER TABLE hosted_builds ADD COLUMN tag TEXT;
ALTER TABLE hosted_builds ADD COLUMN upload_token_hash TEXT;

-- 4. Drop obsolete server-side rewrite promotion table; keep package_lineage read-only
-- so pre-migration rewritten releases still propagate malware quarantine.
DROP TABLE IF EXISTS promoted_releases;

-- 5. Rebuild deleted_gizlets cleanup trigger without promoted_releases
DROP TRIGGER IF EXISTS remove_gizlet_management;
CREATE TRIGGER remove_gizlet_management AFTER INSERT ON deleted_gizlets BEGIN
  DELETE FROM links WHERE repository_id = (SELECT repository_id FROM hosted_gizlets WHERE repo = NEW.repo)
    AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo != NEW.repo AND repository_id = links.repository_id);
  DELETE FROM package_lineage WHERE repo = NEW.repo;
  DELETE FROM repo_upload_state WHERE repo = NEW.repo;
  DELETE FROM hosted_blob_parts WHERE repo = NEW.repo;
  DELETE FROM hosted_blobs WHERE repo = NEW.repo;
  DELETE FROM hosted_build_files WHERE repo = NEW.repo;
  DELETE FROM hosted_builds WHERE repo = NEW.repo;
  DELETE FROM hosted_tags WHERE repo = NEW.repo;
END;
