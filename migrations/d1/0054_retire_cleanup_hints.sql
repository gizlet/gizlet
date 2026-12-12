-- Only derived deadlines lived here. Postgres owns both cleanup queues.
-- Workers still on the previous version fall back to scanning on a missing table.
DROP TABLE IF EXISTS cleanup_hints;
