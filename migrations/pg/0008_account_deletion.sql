CREATE TABLE account_deletion_check (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  session_id text NOT NULL REFERENCES "session"(id) ON DELETE CASCADE,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  challenge text NOT NULL,
  verifier text,
  proof text,
  expires_at timestamptz NOT NULL,
  window_start timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1
);

CREATE TABLE account_deletion_cleanup (
  user_id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  retry_at timestamptz NOT NULL DEFAULT now()
);
