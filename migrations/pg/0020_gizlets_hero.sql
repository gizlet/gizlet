-- Independent hero carousel curation flag for Store and Web discovery
-- (keeps awesome, visibility, marks, score, RESCORE_SQL, and fame_records untouched).
ALTER TABLE gizlets ADD COLUMN hero BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX idx_gizlets_hero ON gizlets (hero) WHERE hero = true;
