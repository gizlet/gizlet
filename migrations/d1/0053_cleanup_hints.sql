-- A null deadline means a completed scan found no work. The first tick must
-- scan both queues, including work written before this migration.
CREATE TABLE cleanup_hints (
  kind TEXT PRIMARY KEY CHECK (kind IN ('cloud', 'account')),
  due_at INTEGER,
  version TEXT NOT NULL
);
INSERT INTO cleanup_hints VALUES ('cloud', 0, 'bootstrap'), ('account', 0, 'bootstrap');
