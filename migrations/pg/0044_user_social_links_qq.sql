-- Allow personal QQ numbers (`qq`) and handle-only social profiles (`url = ''` when a user only
-- enters their app nickname / username without pasting a web profile URL).
ALTER TABLE user_social_links
  DROP CONSTRAINT IF EXISTS user_social_links_platform_check,
  DROP CONSTRAINT IF EXISTS user_social_links_url_check,
  ADD CONSTRAINT user_social_links_platform_check CHECK (platform IN (
    'bilibili', 'xiaohongshu', 'douyin', 'qq', 'x', 'youtube', 'tiktok', 'discord', 'weibo'
  )),
  ADD CONSTRAINT user_social_links_url_check CHECK (
    url = '' OR (length(url) BETWEEN 12 AND 300 AND url LIKE 'https://%')
  );
