-- Multi-platform self-declared creator social links (Bilibili, Xiaohongshu, Douyin, X, YouTube,
-- TikTok, Discord, Weibo). GitHub remains the sole OAuth-verified identity on `"user"."githubLogin"`.
-- Legacy `"user"."xLogin"` and `"user"."discordUsername"` columns are preserved untouched for
-- read compatibility with gizlet-dashboard.
CREATE TABLE IF NOT EXISTS user_social_links (
  user_id    TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  platform   TEXT NOT NULL CHECK (platform IN (
               'bilibili', 'xiaohongshu', 'douyin', 'x', 'youtube', 'tiktok', 'discord', 'weibo'
             )),
  handle     TEXT NOT NULL CHECK (length(btrim(handle)) BETWEEN 1 AND 80),
  url        TEXT NOT NULL CHECK (length(url) BETWEEN 12 AND 300 AND url LIKE 'https://%'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_user_social_links_platform_updated
  ON user_social_links (platform, updated_at DESC);

-- Backfill any pre-existing X / Discord profile links so creators keep their ranking without
-- re-entering their handles.
INSERT INTO user_social_links (user_id, platform, handle, url)
SELECT u.id, 'x', u."xLogin", 'https://x.com/' || u."xLogin"
  FROM "user" u
 WHERE u."xLogin" IS NOT NULL
   AND u."xLogin" ~ '^[A-Za-z0-9_]{1,15}$'
ON CONFLICT (user_id, platform) DO NOTHING;

INSERT INTO user_social_links (user_id, platform, handle, url)
SELECT DISTINCT ON (u.id)
       u.id,
       'discord',
       btrim(u."discordUsername"),
       'https://discord.com/users/' || a."accountId"
  FROM "user" u
  JOIN account a
    ON a."userId" = u.id AND a."providerId" = 'discord'
 WHERE u."discordUsername" IS NOT NULL
   AND length(btrim(u."discordUsername")) BETWEEN 1 AND 80
   AND a."accountId" ~ '^[0-9]{17,20}$'
 ORDER BY u.id, a."updatedAt" DESC
ON CONFLICT (user_id, platform) DO NOTHING;
