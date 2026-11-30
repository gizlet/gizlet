-- Publication states. `published` (it was `unlisted`) is where every gizlet starts: its page is
-- on the web, Explore shows it, people like it and comment on it, and it installs by link.
-- `listed` adds it to the lists handhelds browse. `unpublished` takes it down for its content and
-- `blocked` for malware, whose mirrored files are deleted too. An `unlisted` gizlet an admin
-- locked was unpublished (0013_gizlet_votes.sql) and stays so.
UPDATE gizlets SET visibility = CASE WHEN visibility_locked = 1 THEN 'unpublished' ELSE 'published' END WHERE visibility = 'unlisted';

ALTER TABLE gizlets ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gizlets ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX gizlets_likes ON gizlets (visibility, like_count DESC, updated_at DESC);

-- One like per account and gizlet.
CREATE TABLE likes (
  repo TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (repo, user_id)
);
CREATE INDEX likes_user ON likes (user_id, created_at DESC);

-- Votes from Explore's Voting tab (0013_gizlet_votes.sql) are likes now.
INSERT OR IGNORE INTO likes (repo, user_id, created_at) SELECT repo, user_id, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM gizlet_votes;
UPDATE gizlets SET like_count = (SELECT COUNT(*) FROM likes WHERE likes.repo = gizlets.repo);
DROP TABLE gizlet_votes;

-- Comments on a gizlet's page; a reply names the comment it answers. The author's name, picture
-- and GitHub login are kept as they were when they wrote it.
CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL,
  parent_id INTEGER,
  user_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_image TEXT,
  author_github TEXT,
  -- 1 when the author develops the gizlet (its owner, or an admin or maintainer of its repository).
  developer INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX comments_repo ON comments (repo, parent_id, created_at DESC);
CREATE INDEX comments_user ON comments (user_id, created_at DESC);

-- The GitHub accounts gizlets belong to, as GitHub describes them: name, bio, picture and
-- social accounts. `avatar` is the R2 key of the picture as a PNG.
CREATE TABLE developers (
  login TEXT PRIMARY KEY COLLATE NOCASE,
  github_id INTEGER,
  kind TEXT,
  name TEXT,
  bio TEXT,
  blog TEXT,
  location TEXT,
  followers INTEGER,
  links TEXT NOT NULL DEFAULT '[]',
  avatar TEXT,
  checked_at INTEGER NOT NULL
);
