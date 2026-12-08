-- What a personal API key may do: `account` (the signed-in user's APIs and the AI gateway, every key
-- made before scopes) and `publish` (hosted gizlets' publishing API, src/hosted.ts).
ALTER TABLE personal_api_key ADD COLUMN scopes text[] NOT NULL DEFAULT '{account}'
  CHECK (cardinality(scopes) BETWEEN 1 AND 2 AND scopes <@ ARRAY['account', 'publish']::text[]);
