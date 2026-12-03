-- Fame by season (src/fame.ts): what people do, the points it earns, and each season's totals.
--
-- Seasons are kept for good. Season 0 starts now and has no end; scheduling the next season
-- (PUT /api/v1/admin/seasons/{n}) ends the one before. `tiers` holds the seven tiers' Fame
-- thresholds for that season: graphite, bronze, silver, gold, platinum, black gold and prism.
CREATE TABLE seasons (
  number INTEGER PRIMARY KEY,
  started_at INTEGER NOT NULL,
  ends_at INTEGER,
  tiers TEXT NOT NULL,
  -- Season 0 only: when the likes, comments, ratings, listings and awesome marks from before
  -- seasons were scored into it.
  backfilled_at INTEGER,
  -- When its totals went into fame_season_users and fame_season_gizlets.
  settled_at INTEGER,
  -- When its score records were deleted, 30 days after it was settled (listings and awesome marks stay).
  purged_at INTEGER
);
INSERT INTO seasons (number, started_at, tiers) VALUES (0, CAST(strftime('%s', 'now') AS INTEGER) * 1000, '[0,100,300,800,2000,5000,10000]');

-- What people did, kept for 30 days and only ever added to. Each row keeps who did it as they were
-- then (name, picture, GitHub login, handle), the device a download came from, and how it was judged:
-- scored, repeat, not_listed, author, unclaimed (a device's download before it signed in),
-- no_points or reply.
CREATE TABLE fame_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  user_id TEXT,
  device_id TEXT,
  repo TEXT NOT NULL,
  -- download, like, unlike, comment, uncomment, rate, rerate, list, unlist, awesome or unawesome.
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  -- 1 when the user develops the gizlet, 0 when not; null while nobody is known (a device's download).
  author INTEGER,
  outcome TEXT NOT NULL,
  user_name TEXT,
  user_image TEXT,
  user_github TEXT,
  user_handle TEXT
);
CREATE INDEX fame_events_repo ON fame_events (repo, created_at DESC);
CREATE INDEX fame_events_user ON fame_events (user_id, created_at DESC);
CREATE INDEX fame_events_device ON fame_events (device_id, created_at DESC);
CREATE INDEX fame_events_time ON fame_events (created_at);

-- An event judged again (when its gizlet is listed, or its device signs in), for as long as the
-- event is kept: who it now counts for and the new outcome. The event itself is never changed.
CREATE TABLE fame_verdicts (
  event_id INTEGER PRIMARY KEY,
  user_id TEXT,
  author INTEGER,
  outcome TEXT NOT NULL,
  judged_at INTEGER NOT NULL
);

-- Points, at most one row per key: `s<season>:<user>:<repo>:<kind>` for what people do (download,
-- like, comment, rate), `<repo>:<kind>` for a gizlet's first listing and its awesome mark. Points
-- are written as the rules stood then; changing the rules never rewrites them. `owner` is the
-- gizlet's GitHub owner, lowercase, whose account the gizlet's points go to.
CREATE TABLE fame_records (
  key TEXT PRIMARY KEY,
  season INTEGER NOT NULL,
  kind TEXT NOT NULL,
  repo TEXT NOT NULL,
  owner TEXT NOT NULL,
  user_id TEXT,
  user_points INTEGER NOT NULL,
  gizlet_points INTEGER NOT NULL,
  event_id INTEGER,
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX fame_records_user ON fame_records (season, user_id, kind);
CREATE INDEX fame_records_owner ON fame_records (season, owner, kind);
CREATE INDEX fame_records_repo ON fame_records (repo, season);
CREATE INDEX fame_records_event ON fame_records (event_id);

-- The account a handheld last signed in to; its earlier downloads go to that account.
CREATE TABLE fame_devices (
  device_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  linked_at INTEGER NOT NULL
);
CREATE INDEX fame_devices_user ON fame_devices (user_id);

-- Whether an account develops a gizlet (its GitHub owner, or an admin or maintainer of its
-- repository), as GitHub last answered, so each action does not ask again.
CREATE TABLE fame_authors (
  repo TEXT NOT NULL,
  user_id TEXT NOT NULL,
  developer INTEGER NOT NULL,
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (repo, user_id)
);

-- Each settled season's totals, kept for good. `daily` is the Fame of each day of the season.
CREATE TABLE fame_season_users (
  season INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  github_login TEXT,
  fame INTEGER NOT NULL,
  own INTEGER NOT NULL,
  crafted INTEGER NOT NULL,
  tier INTEGER NOT NULL,
  daily TEXT NOT NULL,
  collected INTEGER NOT NULL,
  crafted_downloads INTEGER NOT NULL,
  crafted_likes INTEGER NOT NULL,
  PRIMARY KEY (season, user_id)
);
CREATE INDEX fame_season_users_user ON fame_season_users (user_id, season);
CREATE TABLE fame_season_gizlets (
  season INTEGER NOT NULL,
  repo TEXT NOT NULL,
  owner TEXT NOT NULL,
  fame INTEGER NOT NULL,
  downloads INTEGER NOT NULL,
  likes INTEGER NOT NULL,
  comments INTEGER NOT NULL,
  ratings INTEGER NOT NULL,
  daily TEXT NOT NULL,
  PRIMARY KEY (season, repo)
);
CREATE INDEX fame_season_gizlets_owner ON fame_season_gizlets (owner, season);

-- The newest PNG of each face of a card, by the version of what it shows, and when it was drawn:
-- the current season's card is drawn again at most every 10 minutes.
CREATE TABLE fame_cards (
  user_id TEXT NOT NULL,
  season INTEGER NOT NULL,
  side TEXT NOT NULL,
  frame TEXT NOT NULL,
  version TEXT,
  object TEXT,
  rendered_at INTEGER,
  rendering_at INTEGER,
  PRIMARY KEY (user_id, season, side, frame)
);

-- Account pictures copied into R2 for cards: each account's, by the address it came from, so a
-- deleted account's copies go with it.
CREATE TABLE fame_avatars (
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  object TEXT,
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, source)
);

-- Judging again that a request did not finish, for the cron to carry on after event `after_id`: a
-- gizlet listed (`target` its repository) or a handheld signed in (`target` the handheld, `user_id`
-- its account). While season 0 starts, 'author' rows keep whether an account (`user_id`) develops
-- a gizlet (`target`; `after_id` 1 if so), as GitHub answered.
CREATE TABLE fame_pending (
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  after_id INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (kind, target, user_id)
);

-- A gizlet's flame counts every season. Downloads from before seasons were counted only as a
-- total, with nobody to credit, so they stay in it as `fame_base` and in nobody's Fame.
ALTER TABLE gizlets ADD COLUMN fame_base INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gizlets ADD COLUMN flame INTEGER NOT NULL DEFAULT 0;
UPDATE gizlets SET fame_base = downloads, flame = downloads;
