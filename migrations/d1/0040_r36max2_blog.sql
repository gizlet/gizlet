-- The blog for the R36MAX2, which Gizlet OS supports since 0.4.50 (gizlet/os#113) alongside the R36S.
--
-- Three posts written when the R36S was the only handheld change in place, in every language,
-- drafted and published, as 0035 changed the desktop guide; whatever editors changed in them stays.
--   gizlet-os: the launcher's layout names the R36MAX2's screen, and On the cards lists its eMMC.
--   skill-for-agents: the default target stays the R36S, and the layout scales to the R36MAX2's screen.
--   your-first-gizlet-in-one-sentence: Overeaten and The Little Prince run on both handhelds (measured
--   on the R36MAX2 in agent-raylib-performance).
-- The sentences are replaced in the order of r36max2_blog (n = 1, 2, ...). A row with `unless` is
-- skipped for a copy that already has that text, since its replacement keeps the old sentence. A copy
-- that changes is revised: the published one gets a new revised_at, the draft a new revision.
--
-- Then News gets its first post about a newly supported handheld: gizlet-os-on-r36max2.
CREATE TABLE r36max2_blog (n INTEGER PRIMARY KEY, old TEXT NOT NULL, new TEXT NOT NULL, unless TEXT);
INSERT INTO r36max2_blog (n, old, new, unless) VALUES
  (1, 'it lays out one design for the R36S''s 640×480 panel, a laptop window or a 4K monitor.',
      'it lays out one design for the R36S''s 640×480 panel, the R36MAX2''s 1024×768 one, a laptop window or a 4K monitor.', NULL),
  (2, '同一套布局适配 R36S 的 640×480 屏幕、电脑窗口和 4K 显示器。',
      '同一套布局适配 R36S 的 640×480 屏幕、R36MAX2 的 1024×768 屏幕、电脑窗口和 4K 显示器。', NULL),
  (3, '同一套版面適用 R36S 的 640×480 螢幕、電腦視窗和 4K 螢幕。',
      '同一套版面適用 R36S 的 640×480 螢幕、R36MAX2 的 1024×768 螢幕、電腦視窗和 4K 螢幕。', NULL),
  (4, 'R36S の 640×480 画面からパソコンのウィンドウ、4K モニターまで',
      'R36S の 640×480 画面や R36MAX2 の 1024×768 画面からパソコンのウィンドウ、4K モニターまで', NULL),
  (5, '- **TF2** — Your own card, such as one with games, mounted at `/media/tf2`. Gizlet OS never formats it or keeps anything on it.',
      '- **TF2** — Your own card, such as one with games, mounted at `/media/tf2`. Gizlet OS never formats it or keeps anything on it.
- **eMMC** — The R36MAX2''s internal storage. Its partitions, such as the stock EmuELEC system, are mounted read-only at `/media/emmc/p<number>`; Gizlet OS never writes to them.', '/media/emmc/'),
  (6, '- **TF2** — 你自己的卡，比如放游戏的卡，挂载在 `/media/tf2`。质子 OS 不会格式化它，也不会往里写东西。',
      '- **TF2** — 你自己的卡，比如放游戏的卡，挂载在 `/media/tf2`。质子 OS 不会格式化它，也不会往里写东西。
- **eMMC** — R36MAX2 的内置存储。它的分区（比如原厂的 EmuELEC 系统）以只读方式挂载在 `/media/emmc/p<编号>`，质子 OS 不会往里写东西。', '/media/emmc/'),
  (7, '- **TF2** — 你自己的記憶卡，例如放遊戲的卡，掛載在 `/media/tf2`。質子 OS 不會格式化它，也不會在裡面寫入東西。',
      '- **TF2** — 你自己的記憶卡，例如放遊戲的卡，掛載在 `/media/tf2`。質子 OS 不會格式化它，也不會在裡面寫入東西。
- **eMMC** — R36MAX2 的內建儲存空間。它的分割區（例如原廠的 EmuELEC 系統）以唯讀方式掛載在 `/media/emmc/p<編號>`，質子 OS 不會在裡面寫入東西。', '/media/emmc/'),
  (8, '- **TF2** — ゲームなどを入れたあなた自身のカード。`/media/tf2` にマウントされます。Gizlet OS がフォーマットしたり何かを書き込んだりすることはありません。',
      '- **TF2** — ゲームなどを入れたあなた自身のカード。`/media/tf2` にマウントされます。Gizlet OS がフォーマットしたり何かを書き込んだりすることはありません。
- **eMMC** — R36MAX2 の内蔵ストレージ。純正の EmuELEC システムなどのパーティションが `/media/emmc/p<番号>` に読み取り専用でマウントされ、Gizlet OS が書き込むことはありません。', '/media/emmc/'),
  (9, 'Unless told otherwise, the target is the R36S handheld: a 640×480 screen, the D-pad, A and B.',
      'Unless told otherwise, the target is the R36S handheld: a 640×480 screen, the D-pad, A and B. The same package runs on the R36MAX2, so the layout should also scale to its 1024×768 screen.', 'R36MAX2'),
  (10, '除非另有说明，目标是 R36S 掌机：640×480 屏幕、十字键、A 和 B。',
       '除非另有说明，目标是 R36S 掌机：640×480 屏幕、十字键、A 和 B。同一个安装包也能在 R36MAX2 上运行，布局还要能放大到它的 1024×768 屏幕。', 'R36MAX2'),
  (11, '除非另有說明，目標是 R36S 掌機：640×480 螢幕、十字鍵、A 和 B。',
       '除非另有說明，目標是 R36S 掌機：640×480 螢幕、十字鍵、A 和 B。同一個安裝包也能在 R36MAX2 上執行，版面還要能放大到它的 1024×768 螢幕。', 'R36MAX2'),
  (12, '指定がなければ対象は R36S 携帯機で、640×480 の画面、十字キー、A と B です。',
       '指定がなければ対象は R36S 携帯機で、640×480 の画面、十字キー、A と B です。同じパッケージが R36MAX2 でも動くため、レイアウトはその 1024×768 の画面にも拡大できるようにします。', 'R36MAX2'),
  (13, 'real 3D games that run on a Gizlet OS handheld such as the R36S.',
       'real 3D games that run on Gizlet OS handhelds such as the R36S and R36MAX2.', NULL),
  (14, '能在 R36S 等质子 OS 掌机上运行的真 3D 游戏。', '能在 R36S、R36MAX2 等质子 OS 掌机上运行的真 3D 游戏。', NULL),
  (15, '能在 R36S 等質子 OS 掌機上執行的真 3D 遊戲。', '能在 R36S、R36MAX2 等質子 OS 掌機上執行的真 3D 遊戲。', NULL),
  (16, 'R36S などの Gizlet OS 携帯機で動く本格的な 3D ゲームです。', 'R36S や R36MAX2 などの Gizlet OS 携帯機で動く本格的な 3D ゲームです。', NULL);

-- The published copies, with their translations' changes (made below) counted.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, published_summary, published_body FROM blog_posts
  WHERE published_slug IN ('gizlet-os', 'skill-for-agents', 'your-first-gizlet-in-one-sentence')
  UNION ALL
  SELECT e.n + 1, e.id,
    CASE WHEN g.unless IS NOT NULL AND instr(e.summary, g.unless) > 0 THEN e.summary ELSE replace(e.summary, g.old, g.new) END,
    CASE WHEN g.unless IS NOT NULL AND instr(e.body, g.unless) > 0 THEN e.body ELSE replace(e.body, g.old, g.new) END
  FROM edited e JOIN r36max2_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET published_summary = e.summary, published_body = e.body, revised_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM r36max2_blog)
  AND (e.summary != blog_posts.published_summary OR e.body != blog_posts.published_body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN r36max2_blog g
      ON instr(t.summary || char(10) || t.body, g.old) > 0 AND (g.unless IS NULL OR instr(t.summary || char(10) || t.body, g.unless) = 0)
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.published_translation_key));

-- The drafts, the same way.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, summary, body FROM blog_posts
  WHERE slug IN ('gizlet-os', 'skill-for-agents', 'your-first-gizlet-in-one-sentence')
  UNION ALL
  SELECT e.n + 1, e.id,
    CASE WHEN g.unless IS NOT NULL AND instr(e.summary, g.unless) > 0 THEN e.summary ELSE replace(e.summary, g.old, g.new) END,
    CASE WHEN g.unless IS NOT NULL AND instr(e.body, g.unless) > 0 THEN e.body ELSE replace(e.body, g.old, g.new) END
  FROM edited e JOIN r36max2_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET summary = e.summary, body = e.body, revision = blog_posts.revision + 1, updated_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM r36max2_blog)
  AND (e.summary != blog_posts.summary OR e.body != blog_posts.body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN r36max2_blog g
      ON instr(t.summary || char(10) || t.body, g.old) > 0 AND (g.unless IS NULL OR instr(t.summary || char(10) || t.body, g.unless) = 0)
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.translation_key));

-- The translations of both copies.
WITH RECURSIVE edited(n, post_id, translation_key, locale, summary, body) AS (
  SELECT 0, t.post_id, t.translation_key, t.locale, t.summary, t.body FROM blog_translations t JOIN blog_posts p ON p.id = t.post_id
  WHERE (p.slug IN ('gizlet-os', 'skill-for-agents', 'your-first-gizlet-in-one-sentence')
      OR p.published_slug IN ('gizlet-os', 'skill-for-agents', 'your-first-gizlet-in-one-sentence'))
    AND (t.translation_key = p.translation_key OR t.translation_key = p.published_translation_key)
  UNION ALL
  SELECT e.n + 1, e.post_id, e.translation_key, e.locale,
    CASE WHEN g.unless IS NOT NULL AND instr(e.summary, g.unless) > 0 THEN e.summary ELSE replace(e.summary, g.old, g.new) END,
    CASE WHEN g.unless IS NOT NULL AND instr(e.body, g.unless) > 0 THEN e.body ELSE replace(e.body, g.old, g.new) END
  FROM edited e JOIN r36max2_blog g ON g.n = e.n + 1
)
UPDATE blog_translations SET summary = e.summary, body = e.body
FROM edited e
WHERE e.post_id = blog_translations.post_id AND e.translation_key = blog_translations.translation_key AND e.locale = blog_translations.locale
  AND e.n = (SELECT max(n) FROM r36max2_blog)
  AND (e.summary != blog_translations.summary OR e.body != blog_translations.body);

DROP TABLE r36max2_blog;

-- News: Gizlet OS on the R36MAX2, in English with zh-CN, zh-TW and ja translations.
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT slug, title, summary, body, 'en', 'news', '["Gizlet OS","R36MAX2"]', 'gizlet-os-on-r36max2-v1',
  slug, title, summary, body, 'en', 'news', '["Gizlet OS","R36MAX2"]', 'gizlet-os-on-r36max2-v1',
  unixepoch() * 1000, unixepoch() * 1000, 'system:blog-news', 'system:blog-news', 'system:blog-news', unixepoch() * 1000, unixepoch() * 1000
FROM (SELECT 'gizlet-os-on-r36max2' AS slug, 'Gizlet OS now runs on the R36MAX2' AS title,
  'The R36MAX2 is the second handheld Gizlet OS supports, after the R36S: both boot one R36 image, the launcher is laid out for its 4.5-inch 1024×768 screen, and the desktop apps write its card.' AS summary,
  'Gizlet OS now runs on the **R36MAX2**, an RK3326 handheld with a 4.5-inch 1024×768 screen. It is the second supported handheld, after the R36S, and the two share one system image. [Flash an R36MAX2](/install/r36max2)

## One image for the R36 family

Since Gizlet OS v0.4.50, the **R36 image** boots both the R36S (V30 board) and the R36MAX2. At boot the handheld picks its own device tree and screen settings, so there is nothing to choose. The desktop apps list it as R36 under Updates, and the [R36S](/install/r36s) and [R36MAX2](/install/r36max2) pages link the same download.

## On the R36MAX2

- **Launcher** — The same Home, Store and Settings as on the R36S, laid out for 1024×768. Gizlet OS v0.4.56 fixed slow input and dropped frames on this screen.
- **Your cards** — A second microSD card in TF2 is mounted at `/media/tf2`.
- **Internal storage** — The partitions of its eMMC, such as the stock EmuELEC system, are mounted read-only at `/media/emmc/p<number>`. Gizlet OS never writes to them.
- **For developers** — The [Rust + raylib handheld performance reference](/blog/agent-raylib-performance) has frame budgets and measurements from the R36MAX2.

## Install it

1. Install the [Gizlet desktop app](/install#desktop) for macOS or Windows. From 0.1.18 on macOS and 0.1.17 on Windows, the app names both handhelds.
2. Under Updates, download the R36 image. In Flash, write it to a spare microSD card.
3. Insert the card into TF1 with the R36MAX2 powered off, then turn it on. Keep the stock TF1 card as a backup.

[Install the Gizlet desktop app](/blog/flash-gizlet-os-r36s) has every step, and [Which handhelds run Gizlet OS](/blog/handhelds) compares the two models.

## Original R36S screens

The R36 image does not support the original R36S screen (ST7703). An R36S with that screen should keep the card it already runs.' AS body)
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'gizlet-os-on-r36max2' OR published_slug = 'gizlet-os-on-r36max2');

WITH copies(locale, title, summary, body) AS (VALUES
  ('zh-CN', '质子 OS 支持 R36MAX2 了',
   'R36MAX2 成为继 R36S 之后第二款支持的掌机：两款共用一个 R36 镜像，启动器按它的 4.5 英寸 1024×768 屏幕排版，用桌面程序就能写卡。',
   '质子 OS 现在支持 **R36MAX2**：一款搭载 RK3326、4.5 英寸 1024×768 屏幕的掌机。它是继 R36S 之后第二款支持的掌机，两款共用同一个系统镜像。[为 R36MAX2 刷机](/install/r36max2)

## R36 系列共用一个镜像

从质子 OS v0.4.50 起，**R36 镜像**同时支持 R36S（V30 主板）和 R36MAX2。掌机开机时会自动选择自己的设备树和屏幕配置，不需要手动选择。桌面程序在「更新」页把它列为 R36，[R36S](/install/r36s) 和 [R36MAX2](/install/r36max2) 的页面也指向同一个下载。

## 在 R36MAX2 上

- **启动器** — 和 R36S 上一样的首页、商店和设置，按 1024×768 排版。质子 OS v0.4.56 修复了这块屏幕上操作迟缓和掉帧的问题。
- **你的卡** — 插在 TF2 卡槽的第二张 microSD 卡挂载在 `/media/tf2`。
- **内置存储** — eMMC 的分区（比如原厂的 EmuELEC 系统）以只读方式挂载在 `/media/emmc/p<编号>`，质子 OS 不会往里写东西。
- **开发者** — [Rust + raylib 掌机性能参考](/blog/agent-raylib-performance)里有在 R36MAX2 上实测的帧预算和数据。

## 安装

1. 为 macOS 或 Windows 安装 [Gizlet 桌面程序](/install#desktop)。从 macOS 版 0.1.18 和 Windows 版 0.1.17 起，程序里会写明这两款掌机。
2. 在「更新」页下载 R36 镜像，再到「刷机」页把它写入一张备用 microSD 卡。
3. 把卡插入已关机的 R36MAX2 的 TF1 卡槽，然后开机。原厂 TF1 卡请收好作备份。

完整步骤见[安装 Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)，两款机型的对比见[哪些掌机能装质子 OS](/blog/handhelds)。

## 原版 R36S 屏幕

R36 镜像不支持原版 R36S 的屏幕（ST7703）。这类 R36S 请继续使用原来的卡。'),
  ('zh-TW', '質子 OS 支援 R36MAX2 了',
   'R36MAX2 成為繼 R36S 之後第二款支援的掌機：兩款共用一個 R36 映像檔，啟動器依它的 4.5 吋 1024×768 螢幕排版，用桌面程式就能寫卡。',
   '質子 OS 現在支援 **R36MAX2**：一款搭載 RK3326、4.5 吋 1024×768 螢幕的掌機。它是繼 R36S 之後第二款支援的掌機，兩款共用同一個系統映像檔。[為 R36MAX2 燒錄](/install/r36max2)

## R36 系列共用一個映像檔

從質子 OS v0.4.50 起，**R36 映像檔**同時支援 R36S（V30 主機板）和 R36MAX2。掌機開機時會自動選擇自己的裝置樹與螢幕設定，不需要手動選擇。桌面程式在「更新」頁把它列為 R36，[R36S](/install/r36s) 與 [R36MAX2](/install/r36max2) 的頁面也指向同一個下載。

## 在 R36MAX2 上

- **啟動器** — 和 R36S 上一樣的首頁、商店與設定，依 1024×768 排版。質子 OS v0.4.56 修正了這塊螢幕上操作遲緩與掉幀的問題。
- **你的記憶卡** — 插在 TF2 卡槽的第二張 microSD 卡掛載在 `/media/tf2`。
- **內建儲存空間** — eMMC 的分割區（例如原廠的 EmuELEC 系統）以唯讀方式掛載在 `/media/emmc/p<編號>`，質子 OS 不會在裡面寫入東西。
- **開發者** — [Rust + raylib 掌機效能參考](/blog/agent-raylib-performance)收錄了在 R36MAX2 上實測的幀預算與數據。

## 安裝

1. 為 macOS 或 Windows 安裝 [Gizlet 桌面程式](/install#desktop)。從 macOS 版 0.1.18 與 Windows 版 0.1.17 起，程式中會寫明這兩款掌機。
2. 在「更新」頁下載 R36 映像檔，再到燒錄頁面將它寫入一張備用 microSD 卡。
3. 將卡片插入已關機的 R36MAX2 的 TF1 卡槽，然後開機。請保留原廠 TF1 卡作為備份。

完整步驟請見[安裝 Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)，兩款機型的比較請見[哪些掌機可以裝質子 OS](/blog/handhelds)。

## 原版 R36S 螢幕

R36 映像檔不支援原版 R36S 的螢幕（ST7703）。這類 R36S 請繼續使用原本的卡。'),
  ('ja', 'Gizlet OS が R36MAX2 に対応しました',
   'R36S に続き、R36MAX2 が Gizlet OS の 2 機種目の対応機種になりました。2 機種は同じ R36 イメージで起動し、ランチャーは 4.5 インチ 1024×768 の画面に合わせて表示され、デスクトップアプリでカードを作れます。',
   'Gizlet OS が **R36MAX2** に対応しました。RK3326 を搭載し、4.5 インチ 1024×768 の画面を持つ携帯機です。R36S に続く 2 機種目の対応機種で、2 機種は同じシステムイメージを使います。[R36MAX2 に書き込む](/install/r36max2)

## R36 ファミリー共通のイメージ

Gizlet OS v0.4.50 から、**R36 イメージ** 1 つで R36S（V30 基板）と R36MAX2 の両方が起動します。起動時に本体が自分のデバイスツリーと画面設定を選ぶので、選択する必要はありません。デスクトップアプリの更新画面では R36 として表示され、[R36S](/install/r36s) と [R36MAX2](/install/r36max2) のページも同じダウンロードを案内しています。

## R36MAX2 では

- **ランチャー** — R36S と同じホーム、ストア、設定を 1024×768 に合わせて表示します。Gizlet OS v0.4.56 でこの画面での操作の遅れとフレーム落ちを修正しました。
- **あなたのカード** — TF2 スロットに挿した 2 枚目の microSD カードは `/media/tf2` にマウントされます。
- **内蔵ストレージ** — eMMC のパーティション（純正の EmuELEC システムなど）は `/media/emmc/p<番号>` に読み取り専用でマウントされ、Gizlet OS が書き込むことはありません。
- **開発者向け** — [Rust + raylib 携帯機パフォーマンスリファレンス](/blog/agent-raylib-performance)に、R36MAX2 で計測したフレーム予算とデータがあります。

## インストール

1. macOS または Windows に [Gizlet デスクトップアプリ](/install#desktop)をインストールします。macOS 版 0.1.18、Windows 版 0.1.17 からは、アプリ内に両機種の名前が表示されます。
2. 更新画面で R36 イメージをダウンロードし、書き込み画面で予備の microSD カードに書き込みます。
3. 電源を切った R36MAX2 の TF1 スロットにカードを挿し、電源を入れます。純正の TF1 カードはバックアップとして保管してください。

詳しい手順は「[Gizlet デスクトップアプリをインストールする](/blog/flash-gizlet-os-r36s)」、2 機種の比較は「[Gizlet OS 対応携帯機の見分け方と、欲しい機種への投票方法](/blog/handhelds)」をご覧ください。

## オリジナルの R36S の画面

R36 イメージはオリジナルの R36S のパネル（ST7703）に対応していません。その機種では今お使いのカードをそのまま使ってください。')
)
INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT p.id, p.translation_key, c.locale, c.title, c.summary, c.body
FROM blog_posts p CROSS JOIN copies c
WHERE p.slug = 'gizlet-os-on-r36max2' AND p.translation_key = 'gizlet-os-on-r36max2-v1' AND p.created_by = 'system:blog-news';
