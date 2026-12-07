-- Agents read two posts as if apps target a fixed 640×480 screen, but one package runs on the R36S
-- (640×480), the R36MAX2 (1024×768) and desktop windows of any size. Both now say to lay out from
-- the screen's actual size, in every language, drafted and published, as 0040 changed them;
-- whatever editors changed in them stays.
--   skill-for-agents: the default target stays the R36S; the layout follows the real screen size and
--   is checked at 640×480, 1024×768 and in a desktop window.
--   agent-runtime: a service's settings program fills the screen at its own size.
-- The sentences are replaced in the order of adaptive_screen_blog (n = 1, 2, ...). None of the new
-- sentences holds an old one, so a second run changes nothing. A copy that changes is revised: the
-- published one gets a new revised_at, the draft a new revision.
CREATE TABLE adaptive_screen_blog (n INTEGER PRIMARY KEY, old TEXT NOT NULL, new TEXT NOT NULL);
INSERT INTO adaptive_screen_blog (n, old, new) VALUES
  (1, 'the target is the R36S handheld: a 640×480 screen, the D-pad, A and B. The same package runs on the R36MAX2, so the layout should also scale to its 1024×768 screen.',
      'the target is the R36S handheld, with the D-pad, A and B. Lay out from the screen''s actual size, never a fixed resolution: the same package runs on the R36S''s 640×480 screen, the R36MAX2''s 1024×768 one and desktop windows of any size, so check at least those three.'),
  (2, '目标是 R36S 掌机：640×480 屏幕、十字键、A 和 B。同一个安装包也能在 R36MAX2 上运行，布局还要能放大到它的 1024×768 屏幕。',
      '目标是 R36S 掌机，用十字键、A 和 B 操作。布局要按屏幕的实际尺寸来排，不要写死分辨率：同一个安装包会在 R36S 的 640×480 屏幕、R36MAX2 的 1024×768 屏幕和任意大小的桌面窗口里运行，至少在这三种尺寸下各检查一遍。'),
  (3, '目標是 R36S 掌機：640×480 螢幕、十字鍵、A 和 B。同一個安裝包也能在 R36MAX2 上執行，版面還要能放大到它的 1024×768 螢幕。',
      '目標是 R36S 掌機，以十字鍵、A 和 B 操作。版面要依螢幕的實際尺寸排列，不要寫死解析度：同一個安裝包會在 R36S 的 640×480 螢幕、R36MAX2 的 1024×768 螢幕和任意大小的桌面視窗中執行，至少在這三種尺寸下各檢查一次。'),
  (4, '対象は R36S 携帯機で、640×480 の画面、十字キー、A と B です。同じパッケージが R36MAX2 でも動くため、レイアウトはその 1024×768 の画面にも拡大できるようにします。',
      '対象は R36S 携帯機で、十字キー、A と B で操作します。解像度を決め打ちせず、画面の実際のサイズからレイアウトします。同じパッケージが R36S の 640×480、R36MAX2 の 1024×768 の画面、任意のサイズのデスクトップウィンドウで動くため、少なくともこの 3 つのサイズで確認します。'),
  (5, 'runs full-screen at 640×480 with gamepad input',
      'runs full-screen at the screen''s own size (640×480 on the R36S, 1024×768 on the R36MAX2), laying out from it, with gamepad input'),
  (6, '640×480 全屏手柄操作',
      '按屏幕实际尺寸全屏排版（R36S 为 640×480，R36MAX2 为 1024×768），手柄操作'),
  (7, '於 640×480 全螢幕以手把操作',
      '依螢幕實際尺寸全螢幕排版（R36S 為 640×480，R36MAX2 為 1024×768），以手把操作'),
  (8, '640×480 全画面のコントローラー UI として動作し',
      '画面の実際のサイズ（R36S は 640×480、R36MAX2 は 1024×768）に合わせた全画面のコントローラー UI として動作し');

-- The published copies, with their translations' changes (made below) counted.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, published_summary, published_body FROM blog_posts
  WHERE published_slug IN ('skill-for-agents', 'agent-runtime')
  UNION ALL
  SELECT e.n + 1, e.id, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new)
  FROM edited e JOIN adaptive_screen_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET published_summary = e.summary, published_body = e.body, revised_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM adaptive_screen_blog)
  AND (e.summary != blog_posts.published_summary OR e.body != blog_posts.published_body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN adaptive_screen_blog g ON instr(t.summary || char(10) || t.body, g.old) > 0
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.published_translation_key));

-- The drafts, the same way.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, summary, body FROM blog_posts
  WHERE slug IN ('skill-for-agents', 'agent-runtime')
  UNION ALL
  SELECT e.n + 1, e.id, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new)
  FROM edited e JOIN adaptive_screen_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET summary = e.summary, body = e.body, revision = blog_posts.revision + 1, updated_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM adaptive_screen_blog)
  AND (e.summary != blog_posts.summary OR e.body != blog_posts.body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN adaptive_screen_blog g ON instr(t.summary || char(10) || t.body, g.old) > 0
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.translation_key));

-- The translations of both copies.
WITH RECURSIVE edited(n, post_id, translation_key, locale, summary, body) AS (
  SELECT 0, t.post_id, t.translation_key, t.locale, t.summary, t.body FROM blog_translations t JOIN blog_posts p ON p.id = t.post_id
  WHERE (p.slug IN ('skill-for-agents', 'agent-runtime') OR p.published_slug IN ('skill-for-agents', 'agent-runtime'))
    AND (t.translation_key = p.translation_key OR t.translation_key = p.published_translation_key)
  UNION ALL
  SELECT e.n + 1, e.post_id, e.translation_key, e.locale, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new)
  FROM edited e JOIN adaptive_screen_blog g ON g.n = e.n + 1
)
UPDATE blog_translations SET summary = e.summary, body = e.body
FROM edited e
WHERE e.post_id = blog_translations.post_id AND e.translation_key = blog_translations.translation_key AND e.locale = blog_translations.locale
  AND e.n = (SELECT max(n) FROM adaptive_screen_blog)
  AND (e.summary != blog_translations.summary OR e.body != blog_translations.body);

DROP TABLE adaptive_screen_blog;
