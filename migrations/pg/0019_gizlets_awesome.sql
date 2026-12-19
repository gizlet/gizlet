-- Independent curation flag for Store discovery (keeps marks, score, RESCORE_SQL, and fame_records untouched)
-- and partial index for sort=newest on listed gizlets.
ALTER TABLE gizlets ADD COLUMN awesome BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX idx_gizlets_awesome ON gizlets (awesome) WHERE awesome = true;
CREATE INDEX idx_gizlets_listed_created_at ON gizlets (created_at DESC, repo ASC) WHERE visibility = 'listed';
