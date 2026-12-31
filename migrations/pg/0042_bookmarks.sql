-- Private per-account bookmarks synced across gizlet.io, gizlet.cc, and device clients.
-- Independent of public `likes` (never changes gizlets.like_count or emits Fame events).

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  repo text NOT NULL REFERENCES gizlets(repo) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, repo)
);

CREATE INDEX IF NOT EXISTS bookmarks_user_idx
  ON bookmarks (user_id, created_at DESC, repo ASC);

CREATE INDEX IF NOT EXISTS bookmarks_repo_idx
  ON bookmarks (repo);

CREATE TRIGGER prevent_deleted_bookmark
  BEFORE INSERT ON bookmarks
  FOR EACH ROW EXECUTE FUNCTION trg_prevent_deleted_gizlet();
