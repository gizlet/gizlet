-- The blog at gizlet.io/blog (src/blog.ts). Each post keeps the draft its editors work on and the
-- copy readers see, which publishing replaces with the draft and withdrawing clears. `revision`
-- counts the draft's saves: a save or publish names the revision it was made from, so one editor
-- never overwrites or publishes another's changes unseen.
CREATE TABLE blog_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  published_slug TEXT UNIQUE,
  published_title TEXT,
  published_summary TEXT,
  published_body TEXT,
  -- First published, kept through withdrawing so a post published again keeps its date.
  published_at INTEGER,
  -- The latest publish.
  revised_at INTEGER,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  published_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX blog_posts_published ON blog_posts (published_at DESC) WHERE published_slug IS NOT NULL;
