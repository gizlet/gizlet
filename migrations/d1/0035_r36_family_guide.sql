-- Gizlet OS boots the R36S and the R36MAX2 from one card image since 0.4.50 (gizlet/os#113), which the
-- desktop apps download under Updates as the R36 image. The desktop guide (flash-gizlet-os-r36s) named
-- only the R36S: its summary and the steps that name the handheld change in place, in every language,
-- drafted and published, and both copies get the tag R36MAX2. Editors have changed the guide since it
-- was seeded (it has a launcher screenshot), so the rest is kept, and so is any of these sentences an
-- editor has already rewritten. The guide keeps its address and its translation keys, as in 0032.
--
-- A copy that changes is revised: the published one gets a new revised_at, the draft a new revision,
-- so an editor who had it open is told it is stale instead of saving the old text back.
--
-- The sentences are replaced one after another, in the order of r36_family_guide (n = 1, 2, ...): the
-- recursive edited(n, ...) holds each copy after the first n replacements. No sentence is part of
-- another's replacement, so applying this again changes nothing.
CREATE TABLE r36_family_guide (n INTEGER PRIMARY KEY, old TEXT NOT NULL, new TEXT NOT NULL);
INSERT INTO r36_family_guide (n, old, new) VALUES
  (1, 'Download Gizlet for macOS or Windows to write your first system card or update an existing one.',
      'Download Gizlet for macOS or Windows to write your first system card for an R36S or R36MAX2, or update an existing one.'),
  (2, 'Turn off your R36S, set the original TF1 card aside', 'Turn off your R36S or R36MAX2, set the original TF1 card aside'),
  (3, 'In Gizlet, download the R36S system image under Updates. Open Flash and select that image.',
      'In Gizlet, download the R36 system image under Updates; the R36S and R36MAX2 use the same image. Open Flash and select that image. The image does not support the original R36S screen (ST7703): an R36S with that screen should keep the card it already runs.'),
  (4, 'Insert the card into TF1 with the R36S powered off.', 'Insert the card into TF1 with the handheld powered off.'),
  (5, '下载 macOS 或 Windows 版 Gizlet，在电脑上制作第一张系统卡或更新已有的卡。',
      '下载 macOS 或 Windows 版 Gizlet，在电脑上为 R36S 或 R36MAX2 制作第一张系统卡，或更新已有的卡。'),
  (6, '将 R36S 关机，', '将 R36S 或 R36MAX2 关机，'),
  (7, '在 Gizlet 的「更新」页下载 R36S 系统镜像，再到「刷机」页选择该镜像。',
      '在 Gizlet 的「更新」页下载 R36 系统镜像（R36S 和 R36MAX2 用同一个镜像），再到「刷机」页选择该镜像。这个镜像不支持原版 R36S 的屏幕（ST7703），这类掌机请继续使用原来的卡。'),
  (8, '把卡插入已关机的 R36S 的 TF1 卡槽', '把卡插入已关机掌机的 TF1 卡槽'),
  (9, '下載 macOS 或 Windows 版 Gizlet，在電腦上製作第一張系統卡或更新現有的卡片。',
      '下載 macOS 或 Windows 版 Gizlet，在電腦上為 R36S 或 R36MAX2 製作第一張系統卡，或更新現有的卡片。'),
  (10, '將 R36S 關機，', '將 R36S 或 R36MAX2 關機，'),
  (11, '在 Gizlet 的「更新」頁下載 R36S 系統映像檔，再到燒錄頁面選取該映像檔。',
       '在 Gizlet 的「更新」頁下載 R36 系統映像檔（R36S 和 R36MAX2 使用同一個映像檔），再到燒錄頁面選取該映像檔。這個映像檔不支援原版 R36S 的螢幕（ST7703），這類掌機請繼續使用原本的卡。'),
  (12, '將卡片插入已關機的 R36S 的 TF1 卡槽', '將卡片插入已關機掌機的 TF1 卡槽'),
  (13, 'macOS 版または Windows 版の Gizlet を使って、初めてのシステムカードを作成したり、既存のカードを更新したりできます。',
       'macOS 版または Windows 版の Gizlet を使って、R36S・R36MAX2 用の初めてのシステムカードを作成したり、既存のカードを更新したりできます。'),
  (14, 'R36S の電源を切り、', 'R36S または R36MAX2 の電源を切り、'),
  (15, 'Gizlet の更新画面で R36S 用のシステムイメージをダウンロードし、書き込み画面でそのイメージを選びます。',
       'Gizlet の更新画面で R36 用のシステムイメージをダウンロードし、書き込み画面でそのイメージを選びます。R36S と R36MAX2 は同じイメージを使います。オリジナルの R36S のパネル（ST7703）には対応していないため、その機種では今お使いのカードをそのまま使ってください。'),
  (16, '電源を切った R36S の TF1 スロットにカードを挿し、', '電源を切った携帯機の TF1 スロットにカードを挿し、');

-- The published copy, with its translations' changes (made below) counted.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, published_summary, published_body FROM blog_posts WHERE published_slug = 'flash-gizlet-os-r36s'
  UNION ALL
  SELECT e.n + 1, e.id, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new) FROM edited e JOIN r36_family_guide g ON g.n = e.n + 1
)
UPDATE blog_posts SET published_summary = e.summary, published_body = e.body,
  published_tags = CASE WHEN EXISTS (SELECT 1 FROM json_each(blog_posts.published_tags) WHERE value = 'R36MAX2') THEN blog_posts.published_tags
    ELSE json_insert(blog_posts.published_tags, '$[#]', 'R36MAX2') END,
  revised_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM r36_family_guide)
  AND (e.summary != blog_posts.published_summary OR e.body != blog_posts.published_body
    OR NOT EXISTS (SELECT 1 FROM json_each(blog_posts.published_tags) WHERE value = 'R36MAX2')
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN r36_family_guide g
      ON instr(t.summary || char(10) || t.body, g.old) > 0
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.published_translation_key));

-- The draft, the same way.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, summary, body FROM blog_posts WHERE slug = 'flash-gizlet-os-r36s'
  UNION ALL
  SELECT e.n + 1, e.id, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new) FROM edited e JOIN r36_family_guide g ON g.n = e.n + 1
)
UPDATE blog_posts SET summary = e.summary, body = e.body,
  tags = CASE WHEN EXISTS (SELECT 1 FROM json_each(blog_posts.tags) WHERE value = 'R36MAX2') THEN blog_posts.tags
    ELSE json_insert(blog_posts.tags, '$[#]', 'R36MAX2') END,
  revision = blog_posts.revision + 1, updated_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM r36_family_guide)
  AND (e.summary != blog_posts.summary OR e.body != blog_posts.body
    OR NOT EXISTS (SELECT 1 FROM json_each(blog_posts.tags) WHERE value = 'R36MAX2')
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN r36_family_guide g
      ON instr(t.summary || char(10) || t.body, g.old) > 0
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.translation_key));

-- The translations of both copies (one set when the draft is what was published).
WITH RECURSIVE edited(n, post_id, translation_key, locale, summary, body) AS (
  SELECT 0, t.post_id, t.translation_key, t.locale, t.summary, t.body FROM blog_translations t JOIN blog_posts p ON p.id = t.post_id
  WHERE (p.slug = 'flash-gizlet-os-r36s' OR p.published_slug = 'flash-gizlet-os-r36s')
    AND (t.translation_key = p.translation_key OR t.translation_key = p.published_translation_key)
  UNION ALL
  SELECT e.n + 1, e.post_id, e.translation_key, e.locale, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new)
  FROM edited e JOIN r36_family_guide g ON g.n = e.n + 1
)
UPDATE blog_translations SET summary = e.summary, body = e.body
FROM edited e
WHERE e.post_id = blog_translations.post_id AND e.translation_key = blog_translations.translation_key AND e.locale = blog_translations.locale
  AND e.n = (SELECT max(n) FROM r36_family_guide)
  AND (e.summary != blog_translations.summary OR e.body != blog_translations.body);

DROP TABLE r36_family_guide;
