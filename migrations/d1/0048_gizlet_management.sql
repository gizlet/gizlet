-- Unified Gizlet management: release source tracking, in-page dev-to-stable promotion
-- from R2 (src/promoted-reader.ts), and manual build uploads on github.com/<owner>/<repo>.
ALTER TABLE releases ADD COLUMN source TEXT NOT NULL DEFAULT 'github';
UPDATE releases SET source = 'uploaded' WHERE repo LIKE 'gizlet.io/%';

-- Stable releases promoted directly from an existing ready dev release in R2.
CREATE TABLE promoted_releases (
  repo TEXT NOT NULL,
  tag TEXT NOT NULL,
  source_tag TEXT NOT NULL,
  source_revision INTEGER NOT NULL,
  source_packages TEXT NOT NULL,
  source_art TEXT NOT NULL,
  promoted_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (repo, tag)
);
CREATE INDEX promoted_releases_source ON promoted_releases (repo, source_tag);

-- Source package sha256 lineage for rewritten releases (in-page promotions and uploaded builds),
-- so malware quarantine propagates in both directions even though rewriting manifest.json changes the zip sha256.
CREATE TABLE package_lineage (
  repo TEXT NOT NULL,
  tag TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  PRIMARY KEY (repo, tag, source_sha256)
);
CREATE INDEX package_lineage_sha ON package_lineage (source_sha256);

-- Monotonic build counter and promotion lock for manual uploads and in-page promotions on github.com/<owner>/<repo>.
CREATE TABLE repo_upload_state (
  repo TEXT PRIMARY KEY,
  next_build INTEGER NOT NULL DEFAULT 1,
  promoting_tag TEXT,
  promoting_at INTEGER
);

CREATE TRIGGER remove_gizlet_management AFTER INSERT ON deleted_gizlets BEGIN
  DELETE FROM links WHERE repository_id = (SELECT repository_id FROM hosted_gizlets WHERE repo = NEW.repo)
    AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo != NEW.repo AND repository_id = links.repository_id);
  DELETE FROM promoted_releases WHERE repo = NEW.repo;
  DELETE FROM package_lineage WHERE repo = NEW.repo;
  DELETE FROM repo_upload_state WHERE repo = NEW.repo;
  DELETE FROM hosted_blob_parts WHERE repo = NEW.repo;
  DELETE FROM hosted_blobs WHERE repo = NEW.repo;
  DELETE FROM hosted_build_files WHERE repo = NEW.repo;
  DELETE FROM hosted_builds WHERE repo = NEW.repo;
  DELETE FROM hosted_tags WHERE repo = NEW.repo;
END;
