-- Hosted gizlets (src/hosted.ts, docs/hosted-publish.md): gizlet.io/<owner>/<slug>, published by
-- uploading packages. Their releases, packages and listing live in the same tables as GitHub
-- gizlets'; these tables hold what only they have: the owner, the next version and build number,
-- the uploads, and which build each release was made from.
CREATE TABLE hosted_gizlets (
  repo TEXT PRIMARY KEY,                      -- gizlet.io/<owner>/<slug>
  owner_user_id TEXT NOT NULL,                -- the account (Postgres "user".id)
  owner TEXT NOT NULL,                        -- the owner's handle when it was created, as typed
  slug TEXT NOT NULL,
  app_id TEXT NOT NULL,                       -- gizlet.toml's id; fixed
  name TEXT NOT NULL,                         -- shown until the first release
  repository_id INTEGER NOT NULL UNIQUE,      -- 10^12 and up, so never a GitHub repository's
  version TEXT NOT NULL,                      -- the next stable version, X.Y.Z
  next_build INTEGER NOT NULL DEFAULT 1,
  promoting_tag TEXT,                         -- set while a stable release of this tag is being reserved/checked
  promoting_at INTEGER,
  github_repository_id INTEGER UNIQUE,        -- a bound GitHub repository
  github_repo TEXT,                           -- owner/name as GitHub last named it
  github_private INTEGER,
  github_default_branch TEXT,                 -- whose pushes may upload builds
  github_branch_checked_at INTEGER,
  github_bound_by TEXT,
  github_bound_at INTEGER,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER                          -- deleted: the key and repository id stay taken
);
CREATE INDEX hosted_gizlets_owner ON hosted_gizlets (owner_user_id, created_at);
CREATE INDEX hosted_gizlets_app ON hosted_gizlets (app_id);

-- One build: opened with its gizlet.toml and the files it will need, then submitted.
CREATE TABLE hosted_builds (
  repo TEXT NOT NULL,
  build INTEGER NOT NULL,
  version TEXT NOT NULL,                      -- the next version when it was opened: its tag is v<version>-dev.<build>
  status TEXT NOT NULL,                       -- uploading | submitted | expired
  toml TEXT NOT NULL,
  source TEXT NOT NULL,                       -- web | macos | windows | script | api-key | github-actions
  commit_sha TEXT,                            -- GitHub Actions builds
  created_by TEXT,                            -- account id, or the GitHub repository for Actions
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  submitted_at INTEGER,
  PRIMARY KEY (repo, build)
);
CREATE INDEX hosted_builds_created ON hosted_builds (repo, created_at);

-- A build's files: kind 'package' (path is "<target> <tier>") or 'art' (a repository path).
CREATE TABLE hosted_build_files (
  repo TEXT NOT NULL,
  build INTEGER NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  target TEXT,
  tier TEXT,
  sha256 TEXT NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY (repo, build, kind, path)
);
CREATE INDEX hosted_build_files_sha ON hosted_build_files (repo, sha256);

-- Uploaded bytes, one R2 object per gizlet and sha256, shared by every build that has them.
CREATE TABLE hosted_blobs (
  repo TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size INTEGER NOT NULL,
  parts INTEGER NOT NULL,
  object TEXT NOT NULL,                       -- R2 key
  upload_id TEXT,                             -- R2 multipart upload, while parts arrive
  complete INTEGER NOT NULL DEFAULT 0,
  verified INTEGER NOT NULL DEFAULT 0,        -- its sha256 was checked against the bytes
  created_at INTEGER NOT NULL,
  PRIMARY KEY (repo, sha256)
);

CREATE TABLE hosted_blob_parts (
  repo TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  part INTEGER NOT NULL,
  etag TEXT NOT NULL,
  PRIMARY KEY (repo, sha256, part)
);

-- Which build each of a hosted gizlet's tags is made from: v<X.Y.Z>-dev.<build> from that build,
-- v<X.Y.Z> from the build it was published from.
CREATE TABLE hosted_tags (
  repo TEXT NOT NULL,
  tag TEXT NOT NULL,
  build INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (repo, tag)
);
