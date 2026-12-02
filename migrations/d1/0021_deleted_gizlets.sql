CREATE TABLE deleted_gizlets (
  repo TEXT PRIMARY KEY,
  purged_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX deleted_gizlets_purged ON deleted_gizlets (purged_at);

CREATE TRIGGER remove_gizlet AFTER INSERT ON deleted_gizlets BEGIN
  DELETE FROM links WHERE gizlet = 'repo:' || NEW.repo OR
    (repository_id = (SELECT repository_id FROM gizlets WHERE repo = NEW.repo)
     AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo != NEW.repo AND repository_id = links.repository_id));
  DELETE FROM collection_items WHERE repo = NEW.repo;
  DELETE FROM packages WHERE repo = NEW.repo;
  DELETE FROM releases WHERE repo = NEW.repo;
  DELETE FROM marks WHERE repo = NEW.repo;
  DELETE FROM ratings WHERE repo = NEW.repo;
  DELETE FROM likes WHERE repo = NEW.repo;
  DELETE FROM comments WHERE repo = NEW.repo;
  DELETE FROM misses WHERE repo = NEW.repo;
  DELETE FROM gizlets WHERE repo = NEW.repo;
END;

CREATE TRIGGER prevent_gizlet_reindex BEFORE INSERT ON gizlets
WHEN EXISTS (SELECT 1 FROM deleted_gizlets WHERE repo = NEW.repo) BEGIN
  SELECT RAISE(ABORT, 'deleted gizlet');
END;

CREATE TRIGGER prevent_deleted_like BEFORE INSERT ON likes
WHEN EXISTS (SELECT 1 FROM deleted_gizlets WHERE repo = NEW.repo) BEGIN
  SELECT RAISE(ABORT, 'gizlet_deleted');
END;

CREATE TRIGGER prevent_deleted_comment BEFORE INSERT ON comments
WHEN EXISTS (SELECT 1 FROM deleted_gizlets WHERE repo = NEW.repo) BEGIN
  SELECT RAISE(ABORT, 'gizlet_deleted');
END;

CREATE TRIGGER prevent_deleted_rating BEFORE INSERT ON ratings
WHEN EXISTS (SELECT 1 FROM deleted_gizlets WHERE repo = NEW.repo) BEGIN
  SELECT RAISE(ABORT, 'gizlet_deleted');
END;

CREATE TRIGGER prevent_deleted_mark BEFORE INSERT ON marks
WHEN EXISTS (SELECT 1 FROM deleted_gizlets WHERE repo = NEW.repo) BEGIN
  SELECT RAISE(ABORT, 'gizlet_deleted');
END;

CREATE TRIGGER prevent_deleted_miss BEFORE INSERT ON misses
WHEN EXISTS (SELECT 1 FROM deleted_gizlets WHERE repo = NEW.repo) BEGIN
  SELECT RAISE(IGNORE);
END;
