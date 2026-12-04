-- Each account's keyboard and controller mapping (gizlet/device-input's input.json, version 1),
-- which the web player at /play/... applies to every game (src/api.ts, /api/v1/me/input). No row
-- means Gizlet's defaults. One row per account (Better Auth user id).
CREATE TABLE input_mappings (
  user_id TEXT PRIMARY KEY,
  mapping TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
