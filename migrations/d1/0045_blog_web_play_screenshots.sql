-- Two changes agents and developers read on the blog, in every language, drafted and published, as
-- 0040 and 0044 changed posts; whatever editors changed in them stays.
--   Screenshots: real 4:3 captures at 1024×768 (the Store scales them down for the R36S), in
--   skill-for-agents, agent-gizlet-toml and handheld-game-design, in place of 640×480 or 1280×960.
--   Web play: skill-for-agents has agents ship a web package (wasm32-unknown-emscripten) so anyone
--   can try the app with Play online at gizlet.io, and play the release once there before handing
--   over its links.
-- The sentences are replaced in the order of web_play_blog (n = 1, 2, ...): handheld-game-design's come
-- first, since its Chinese sentences hold agent-gizlet-toml's. A row with `unless` adds to a sentence
-- it keeps, so it is skipped for a copy that already has that text and a second run changes nothing.
-- A copy that changes is revised: the published one gets a new revised_at, the draft a new revision.
CREATE TABLE web_play_blog (n INTEGER PRIMARY KEY, old TEXT NOT NULL, new TEXT NOT NULL, unless TEXT);
INSERT INTO web_play_blog (n, old, new, unless) VALUES
  (1, 'up to eight real 4:3 captures (640×480 or 1280×960) for `screenshots`',
      'up to eight real 4:3 captures at 1024×768 for `screenshots`', NULL),
  (2, '`screenshots` 放最多 8 张 4:3 实机截图（640×480 或 1280×960）',
      '`screenshots` 放最多 8 张 1024×768 的 4:3 实机截图', NULL),
  (3, '`screenshots` 放最多 8 張 4:3 實機截圖（640×480 或 1280×960）',
      '`screenshots` 放最多 8 張 1024×768 的 4:3 實機截圖', NULL),
  (4, '`screenshots` に 4:3 の実機スクリーンショット（640×480 または 1280×960）を最大 8 枚登録します',
      '`screenshots` に 1024×768（4:3）の実機スクリーンショットを最大 8 枚登録します', NULL),
  (5, 'Up to 8 paths to 4:3 images (640×480 or 1280×960).',
      'Up to 8 paths to 4:3 images, 1024×768 recommended (at least 1024 wide; larger 4:3 sizes such as 1280×960 also work).', NULL),
  (6, '最多 8 张 4:3 实机截图（640×480 或 1280×960）。',
      '最多 8 张 4:3 实机截图，推荐 1024×768（宽至少 1024，1280×960 等更大的 4:3 尺寸也可以）。', NULL),
  (7, '最多 8 張 4:3 實機截圖（640×480 或 1280×960）。',
      '最多 8 張 4:3 實機截圖，建議 1024×768（寬至少 1024，1280×960 等更大的 4:3 尺寸也可以）。', NULL),
  (8, '最大 8 枚の 4:3 実機画像（640×480 または 1280×960）。',
      '最大 8 枚の 4:3 実機画像。1024×768 を推奨します（幅 1024 以上。1280×960 などより大きい 4:3 も可）。', NULL),
  (9, 'three to eight real screenshots at 640×480 or 1280×960 in one UI language',
      'three to eight real 4:3 screenshots at 1024×768 in one UI language', NULL),
  (10, '三到八张 640×480 或 1280×960 的真实截图（界面语言统一）',
      '三到八张 1024×768 的 4:3 真实截图（界面语言统一）', NULL),
  (11, '三到八張 640×480 或 1280×960 的真實截圖（介面語言統一）',
      '三到八張 1024×768 的 4:3 真實截圖（介面語言統一）', NULL),
  (12, 'UI 言語をそろえた 640×480 または 1280×960 の実際のスクリーンショット 3〜8 枚',
      'UI 言語をそろえた 1024×768（4:3）の実際のスクリーンショット 3〜8 枚', NULL),
  (13, 'Ship Windows and macOS packages alongside the Gizlet OS package unless the app cannot run there.',
      'Ship Windows and macOS packages alongside the Gizlet OS package unless the app cannot run there. Also ship a web package (`wasm32-unknown-emscripten`), so anyone can try the app with **Play online** at gizlet.io before installing it; leave it out only when the app cannot run in a browser, and say why in the README. See `references/distribution.md`.', 'references/distribution.md'),
  (14, '除非应用无法在 Windows 和 macOS 上运行，否则在质子 OS 包之外也提供这两个平台的包。',
      '除非应用无法在 Windows 和 macOS 上运行，否则在质子 OS 包之外也提供这两个平台的包。再提供一个网页包（`wasm32-unknown-emscripten`），让任何人都能在 gizlet.io 上点 **在线玩** 先试玩、再安装；只有应用无法在浏览器里运行时才省略，并在 README 里说明原因。见 `references/distribution.md`。', 'references/distribution.md'),
  (15, '除非應用程式無法在 Windows 和 macOS 上執行，否則在質子 OS 套件之外也提供這兩個平台的套件。',
      '除非應用程式無法在 Windows 和 macOS 上執行，否則在質子 OS 套件之外也提供這兩個平台的套件。再提供一個網頁套件（`wasm32-unknown-emscripten`），讓任何人都能在 gizlet.io 上點 **線上玩** 先試玩、再安裝；只有應用程式無法在瀏覽器中執行時才省略，並在 README 裡說明原因。見 `references/distribution.md`。', 'references/distribution.md'),
  (16, 'アプリが動かない場合を除き、Gizlet OS 用のパッケージに加えて Windows と macOS 用も出荷します。',
      'アプリが動かない場合を除き、Gizlet OS 用のパッケージに加えて Windows と macOS 用も出荷します。さらに Web パッケージ（`wasm32-unknown-emscripten`）も出荷し、誰でも gizlet.io の **ブラウザで遊ぶ** でインストール前に試せるようにします。ブラウザで動かないアプリだけは省き、その理由を README に書きます。詳しくは `references/distribution.md` を参照します。', 'references/distribution.md'),
  (17, 'Verify the exact release in the Store, then give the user its install link.',
      'Verify the exact release in the Store and play it once with **Play online**, then give the user its install link and its link to play online.', NULL),
  (18, '在 Store 里核实刚发布的那个版本，然后把安装链接给用户。',
      '在 Store 里核实刚发布的那个版本，并用 **在线玩** 实际玩一遍，然后把安装链接和在线玩的链接给用户。', NULL),
  (19, '在 Store 裡核實剛發布的那個版本，然後把安裝連結給使用者。',
      '在 Store 裡核實剛發布的那個版本，並用 **線上玩** 實際玩一遍，然後把安裝連結和線上玩的連結給使用者。', NULL),
  (20, '公開したそのリリースを Store で確認し、インストール用のリンクをユーザーに渡します。',
      '公開したそのリリースを Store で確認して **ブラウザで遊ぶ** で一度遊び、インストール用のリンクとブラウザで遊べるリンクをユーザーに渡します。', NULL);

-- The published copies, with their translations' changes (made below) counted.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, published_summary, published_body FROM blog_posts
  WHERE published_slug IN ('skill-for-agents', 'agent-gizlet-toml', 'handheld-game-design')
  UNION ALL
  SELECT e.n + 1, e.id,
    CASE WHEN g.unless IS NOT NULL AND instr(e.summary, g.unless) > 0 THEN e.summary ELSE replace(e.summary, g.old, g.new) END,
    CASE WHEN g.unless IS NOT NULL AND instr(e.body, g.unless) > 0 THEN e.body ELSE replace(e.body, g.old, g.new) END
  FROM edited e JOIN web_play_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET published_summary = e.summary, published_body = e.body, revised_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM web_play_blog)
  AND (e.summary != blog_posts.published_summary OR e.body != blog_posts.published_body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN web_play_blog g
      ON instr(t.summary || char(10) || t.body, g.old) > 0 AND (g.unless IS NULL OR instr(t.summary || char(10) || t.body, g.unless) = 0)
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.published_translation_key));

-- The drafts, the same way.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, summary, body FROM blog_posts
  WHERE slug IN ('skill-for-agents', 'agent-gizlet-toml', 'handheld-game-design')
  UNION ALL
  SELECT e.n + 1, e.id,
    CASE WHEN g.unless IS NOT NULL AND instr(e.summary, g.unless) > 0 THEN e.summary ELSE replace(e.summary, g.old, g.new) END,
    CASE WHEN g.unless IS NOT NULL AND instr(e.body, g.unless) > 0 THEN e.body ELSE replace(e.body, g.old, g.new) END
  FROM edited e JOIN web_play_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET summary = e.summary, body = e.body, revision = blog_posts.revision + 1, updated_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM web_play_blog)
  AND (e.summary != blog_posts.summary OR e.body != blog_posts.body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN web_play_blog g
      ON instr(t.summary || char(10) || t.body, g.old) > 0 AND (g.unless IS NULL OR instr(t.summary || char(10) || t.body, g.unless) = 0)
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.translation_key));

-- The translations of both copies.
WITH RECURSIVE edited(n, post_id, translation_key, locale, summary, body) AS (
  SELECT 0, t.post_id, t.translation_key, t.locale, t.summary, t.body FROM blog_translations t JOIN blog_posts p ON p.id = t.post_id
  WHERE (p.slug IN ('skill-for-agents', 'agent-gizlet-toml', 'handheld-game-design') OR p.published_slug IN ('skill-for-agents', 'agent-gizlet-toml', 'handheld-game-design'))
    AND (t.translation_key = p.translation_key OR t.translation_key = p.published_translation_key)
  UNION ALL
  SELECT e.n + 1, e.post_id, e.translation_key, e.locale,
    CASE WHEN g.unless IS NOT NULL AND instr(e.summary, g.unless) > 0 THEN e.summary ELSE replace(e.summary, g.old, g.new) END,
    CASE WHEN g.unless IS NOT NULL AND instr(e.body, g.unless) > 0 THEN e.body ELSE replace(e.body, g.old, g.new) END
  FROM edited e JOIN web_play_blog g ON g.n = e.n + 1
)
UPDATE blog_translations SET summary = e.summary, body = e.body
FROM edited e
WHERE e.post_id = blog_translations.post_id AND e.translation_key = blog_translations.translation_key AND e.locale = blog_translations.locale
  AND e.n = (SELECT max(n) FROM web_play_blog)
  AND (e.summary != blog_translations.summary OR e.body != blog_translations.body);

DROP TABLE web_play_blog;
