-- Schema 3 game platform metadata, DMCA takedown audit records, and repeat-infringer strikes.
ALTER TABLE gizlets ADD COLUMN platform TEXT;
ALTER TABLE gizlets ADD COLUMN takedown_kind TEXT;
ALTER TABLE gizlets ADD COLUMN takedown_reference TEXT;
ALTER TABLE gizlets ADD COLUMN takedown_claimant TEXT;
ALTER TABLE gizlets ADD COLUMN takedown_at INTEGER;

CREATE INDEX gizlets_platform ON gizlets (platform, visibility, updated_at DESC);

CREATE TABLE takedowns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL,
  owner_key TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'dmca',
  visibility TEXT NOT NULL,
  claimant TEXT,
  reference TEXT,
  reason TEXT,
  actor TEXT,
  created_at INTEGER NOT NULL,
  reversed_at INTEGER,
  reversed_reason TEXT
);
CREATE INDEX takedowns_repo ON takedowns (repo, created_at DESC);
CREATE INDEX takedowns_owner ON takedowns (owner_key, kind, reversed_at, created_at DESC);

CREATE TABLE infringer_strikes (
  owner_key TEXT PRIMARY KEY,
  strike_count INTEGER NOT NULL DEFAULT 0,
  last_takedown_at INTEGER NOT NULL,
  blocked_at INTEGER
);
