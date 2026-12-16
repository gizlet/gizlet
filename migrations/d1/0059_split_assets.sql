-- Split asset packages (.gzl Schema 4 + .gzla Schema 1).
-- 1) packages table records split flag and referenced asset pack names (in gizlet.toml order).
ALTER TABLE packages ADD COLUMN assets_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE packages ADD COLUMN split INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_packages_split ON packages (repo, tag, split);

-- 2) Release-level shared asset pack index:
--    Uploaded builds point directly at hosted/<repo>/blobs/<sha256> (zero-copy);
--    GitHub Release mirrors point at <repo>/assets/<sha256>.gzla (repo-level content-addressed dedup).
CREATE TABLE release_assets (
  repo     TEXT NOT NULL,
  tag      TEXT NOT NULL,
  revision INTEGER NOT NULL,
  name     TEXT NOT NULL,
  file     TEXT NOT NULL,
  mount    TEXT NOT NULL DEFAULT '',
  size     INTEGER,
  sha256   TEXT,
  object   TEXT,
  PRIMARY KEY (repo, tag, revision, name)
);
CREATE INDEX idx_release_assets_sha ON release_assets (repo, sha256);
CREATE INDEX idx_release_assets_object ON release_assets (repo, object);

-- Keep remove_gizlet trigger in sync so deleted gizlets clean up release_assets too.
DROP TRIGGER IF EXISTS remove_gizlet;
CREATE TRIGGER remove_gizlet AFTER INSERT ON deleted_gizlets BEGIN
  DELETE FROM links WHERE gizlet = 'repo:' || NEW.repo OR
    (repository_id = (SELECT repository_id FROM gizlets WHERE repo = NEW.repo)
     AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo != NEW.repo AND repository_id = links.repository_id));
  DELETE FROM release_assets WHERE repo = NEW.repo;
  DELETE FROM packages WHERE repo = NEW.repo;
  DELETE FROM releases WHERE repo = NEW.repo;
  DELETE FROM marks WHERE repo = NEW.repo;
  DELETE FROM ratings WHERE repo = NEW.repo;
  DELETE FROM likes WHERE repo = NEW.repo;
  DELETE FROM comments WHERE repo = NEW.repo;
  DELETE FROM misses WHERE repo = NEW.repo;
  DELETE FROM gizlets WHERE repo = NEW.repo;
END;
