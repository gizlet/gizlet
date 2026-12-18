-- Keep hosted_gizlets tombstoned when a repo is inserted into deleted_gizlets
-- from any path (such as gizlet-dashboard's deleteGizlet), avoiding zombie
-- hosted rows with deleted_at IS NULL and releasing github_repository_id.
CREATE OR REPLACE FUNCTION trg_after_insert_deleted_gizlet() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM links
   WHERE gizlet = 'repo:' || NEW.repo
      OR (
        repository_id IN (
          SELECT repository_id FROM gizlets WHERE repo = NEW.repo AND repository_id IS NOT NULL
          UNION
          SELECT repository_id FROM hosted_gizlets WHERE repo = NEW.repo
        )
        AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo <> NEW.repo AND repository_id = links.repository_id)
      );
  DELETE FROM misses WHERE repo = NEW.repo;
  DELETE FROM repo_upload_state WHERE repo = NEW.repo;
  DELETE FROM hosted_builds WHERE repo = NEW.repo;
  DELETE FROM hosted_blobs WHERE repo = NEW.repo;
  DELETE FROM hosted_tags WHERE repo = NEW.repo;
  DELETE FROM gizlets WHERE repo = NEW.repo;
  UPDATE hosted_gizlets
     SET deleted_at = COALESCE(deleted_at, now()),
         github_repository_id = NULL
   WHERE repo = NEW.repo
     AND (deleted_at IS NULL OR github_repository_id IS NOT NULL);
  RETURN NEW;
END;
$$;
