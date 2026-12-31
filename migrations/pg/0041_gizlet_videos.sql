-- Store preview videos attached to a gizlet (independent of release packaging or Deep AI).
-- Supports one primary preview video (`video_url`) and up to 8 ordered clips (`videos[]`),
-- stored under per-upload immutable R2 keys `<repo>/videos/<id>/<sha256>.<ext>`.

CREATE TABLE IF NOT EXISTS gizlet_videos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  repo text NOT NULL REFERENCES gizlets(repo) ON DELETE CASCADE ON UPDATE CASCADE,
  object text NOT NULL UNIQUE,
  filename text NOT NULL UNIQUE CHECK (filename ~ '^[0-9a-f-]{36}-[0-9a-f]{16}\.(?:mp4|webm)$'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content_type text NOT NULL CHECK (content_type IN ('video/mp4', 'video/webm')),
  size bigint NOT NULL CHECK (size > 0),
  title text NOT NULL DEFAULT '',
  tag text,
  source text NOT NULL DEFAULT 'upload',
  uploaded_by text NOT NULL DEFAULT '',
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  width integer CHECK (width IS NULL OR width > 0),
  height integer CHECK (height IS NULL OR height > 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gizlet_videos_repo_order_idx
  ON gizlet_videos (repo, sort_order ASC, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS gizlet_videos_repo_filename_idx
  ON gizlet_videos (repo, filename);
