CREATE TABLE gizlet_votes (
  repo TEXT NOT NULL REFERENCES gizlets (repo) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  PRIMARY KEY (repo, user_id)
);
CREATE INDEX gizlet_votes_user ON gizlet_votes (user_id, repo);
