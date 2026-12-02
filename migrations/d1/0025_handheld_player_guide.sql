WITH RECURSIVE
changes(n, old, new) AS (VALUES
  (1, 'https://gizlet.io/github.com/idy/overeaten', 'https://gizlet.io/github.com/gizlet/overeaten'),
  (2, 'https://idy.github.io/overeaten/', 'https://gizlet.github.io/overeaten/'),
  (3, 'https://github.com/idy/overeaten/releases/', 'https://github.com/gizlet/overeaten/releases/'),
  (4, '在 Gizlet Store 点卡带试玩或安装', '打开官方卡带，选择「在线玩」或安装'),
  (5, '官网会在卡带弹窗中打开这个仓库的 GitHub Pages，读者可以留在商店里试玩。', '在卡带详情里选择「在线玩」，会打开独立的掌机窗口。屏幕下方的十字键和 A/B 支持鼠标和触屏，也可以按机身上标注的键盘按键。'),
  (6, '浏览器支持方向键和回车，手机上有十字键和 A/B。', '点击详情里的「在线玩」打开掌机窗口。屏幕下方有按键和键盘映射，可以用方向键、回车或触屏玩。')
),
copy(id, n, draft, live) AS (
  SELECT id, 0, body, published_body FROM blog_posts WHERE slug = 'publish-a-playable-gizlet'
  UNION ALL
  SELECT copy.id, changes.n, replace(copy.draft, changes.old, changes.new), replace(copy.live, changes.old, changes.new)
  FROM copy JOIN changes ON changes.n = copy.n + 1
)
UPDATE blog_posts SET body = final.draft, published_body = final.live, revision = revision + 1,
  updated_at = unixepoch() * 1000, revised_at = CASE WHEN published_body IS NOT final.live THEN unixepoch() * 1000 ELSE revised_at END
FROM copy final WHERE blog_posts.id = final.id AND final.n = (SELECT max(n) FROM changes)
  AND (body IS NOT final.draft OR published_body IS NOT final.live);
