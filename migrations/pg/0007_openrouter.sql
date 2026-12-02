CREATE TABLE openrouter_connection (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  encrypted_key TEXT,
  connected_at TIMESTAMPTZ,
  attempt TEXT,
  verifier TEXT,
  session_id TEXT,
  callback_origin TEXT,
  expires_at TIMESTAMPTZ,
  exchanging BOOLEAN NOT NULL DEFAULT false
);
