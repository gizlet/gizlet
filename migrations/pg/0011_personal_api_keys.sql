-- Personal credentials for ordinary user APIs, separate from Better Auth sessions.
CREATE TABLE personal_api_key (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
  prefix text NOT NULL,
  digest text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX personal_api_key_user ON personal_api_key (user_id);
