-- 1. gizlets explicitly records current and previous stable pointers, decoupling from version string format
ALTER TABLE gizlets ADD COLUMN stable_tag TEXT;
ALTER TABLE gizlets ADD COLUMN previous_stable_tag TEXT;

-- Backfill existing stable pointers from the newest 2 ready releases without '-'
UPDATE gizlets SET stable_tag = (
  SELECT r.tag FROM releases r
   WHERE r.repo = gizlets.repo AND r.status = 'ready'
     AND instr(CASE WHEN instr(r.version, '+') > 0 THEN substr(r.version, 1, instr(r.version, '+') - 1) ELSE r.version END, '-') = 0
   ORDER BY r.published_at DESC LIMIT 1
);
UPDATE gizlets SET previous_stable_tag = (
  SELECT r.tag FROM releases r
   WHERE r.repo = gizlets.repo AND r.status = 'ready' AND r.tag != gizlets.stable_tag
     AND instr(CASE WHEN instr(r.version, '+') > 0 THEN substr(r.version, 1, instr(r.version, '+') - 1) ELSE r.version END, '-') = 0
   ORDER BY r.published_at DESC LIMIT 1
) WHERE stable_tag IS NOT NULL;

-- 2. Audit info for explicit stable promotions & normalize legacy 'promoted' source
ALTER TABLE releases ADD COLUMN promoted_at INTEGER;
ALTER TABLE releases ADD COLUMN promoted_by TEXT;
UPDATE releases SET source = 'uploaded' WHERE source = 'promoted';

-- 3. hosted_builds supports build reservation tags and per-build upload tokens
ALTER TABLE hosted_builds ADD COLUMN tag TEXT;
ALTER TABLE hosted_builds ADD COLUMN upload_token_hash TEXT;

-- 4. Drop obsolete server-side rewrite promotion and lineage tables
DROP TABLE IF EXISTS promoted_releases;
DROP TABLE IF EXISTS package_lineage;

-- 5. Rebuild deleted_gizlets cleanup trigger without the dropped tables
DROP TRIGGER IF EXISTS remove_gizlet_management;
CREATE TRIGGER remove_gizlet_management AFTER INSERT ON deleted_gizlets BEGIN
  DELETE FROM links WHERE repository_id = (SELECT repository_id FROM hosted_gizlets WHERE repo = NEW.repo)
    AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo != NEW.repo AND repository_id = links.repository_id);
  DELETE FROM repo_upload_state WHERE repo = NEW.repo;
  DELETE FROM hosted_blob_parts WHERE repo = NEW.repo;
  DELETE FROM hosted_blobs WHERE repo = NEW.repo;
  DELETE FROM hosted_build_files WHERE repo = NEW.repo;
  DELETE FROM hosted_builds WHERE repo = NEW.repo;
  DELETE FROM hosted_tags WHERE repo = NEW.repo;
END;
