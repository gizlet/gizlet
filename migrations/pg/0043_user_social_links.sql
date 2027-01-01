-- User-managed creator social profiles (all non-GitHub social platforms).
-- GitHub remains the sole third-party OAuth identity (sign-in, repo ownership, Fame attribution);
-- all other creator social profiles live here as self-declared links with readable @handles.

CREATE TABLE IF NOT EXISTS user_social_links (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (
    platform IN ('bilibili', 'xiaohongshu', 'douyin', 'x', 'youtube', 'tiktok', 'discord', 'weibo')
  ),
  handle text NOT NULL CHECK (char_length(handle) BETWEEN 1 AND 80),
  url text NOT NULL CHECK (char_length(url) BETWEEN 12 AND 300 AND url LIKE 'https://%'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_user_social_links_platform_updated
  ON user_social_links (platform, updated_at DESC);
