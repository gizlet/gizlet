CREATE TABLE deleted_gizlets (
  repo TEXT PRIMARY KEY,
  purge_pending INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX deleted_gizlets_pending ON deleted_gizlets (repo) WHERE purge_pending = 1;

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
