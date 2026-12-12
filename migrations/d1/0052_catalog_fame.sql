-- Let device catalog pages read listed gizlets in rank order before LIMIT/OFFSET.
CREATE INDEX gizlets_fame ON gizlets (visibility, flame DESC, updated_at DESC, repo ASC);
