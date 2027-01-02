-- Per-post write-once static asset chunks for Gizlet Blog (served from R2 at
-- /assets/blog/posts/<post_id>/<name> with immutable caching).
--
-- Soft tombstones (deleted_at IS NOT NULL) keep (post_id, name) occupied forever
-- so a deleted filename can never be reused with different bytes behind immutable
-- CDN and mirror caches, while freeing the post's active byte quota immediately.
CREATE TABLE blog_assets (
  post_id bigint NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  name text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  content_type text NOT NULL,
  sha256 text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (post_id, name)
);

CREATE INDEX blog_assets_active_idx
  ON blog_assets (post_id, created_at DESC)
  WHERE deleted_at IS NULL;
