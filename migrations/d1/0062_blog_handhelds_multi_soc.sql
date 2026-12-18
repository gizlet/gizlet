-- Update the `handhelds` user guide in en, zh-CN, zh-TW and ja (draft and published) to reflect
-- the three multi-SoC Gizlet OS images (RK3326, Allwinner H700, Allwinner A133P) and 15 supported
-- handhelds on /install, replacing the outdated two-device RK3326-only copy from 0037 while leaving
-- any editor-customized copies untouched.
CREATE TABLE handhelds_multi_soc_blog (n INTEGER PRIMARY KEY, old TEXT NOT NULL, new TEXT NOT NULL);
INSERT INTO handhelds_multi_soc_blog (n, old, new) VALUES
  (1, 'How to check whether your R36S or R36MAX2 is supported today, which image it uses, and how to vote for upcoming handheld ports on gizlet.io/install.',
      'Supported handhelds across the RK3326 (R36 family), Allwinner H700 (Anbernic RG XX) and Allwinner A133P (TRIMUI Brick Pro) Gizlet OS images, plus how to vote for upcoming ports on gizlet.io/install.'),
  (2, 'Gizlet OS currently supports two RK3326 handhelds using one shared **R36 family image** (`gameconsole.r36`). The handheld picks its own device tree and display configuration automatically at boot:

- **R36S (V30 board, NV3051D panel)** — 3.5" 640×480 IPS screen, Rockchip RK3326 (4× Cortex-A35 1.5 GHz, Mali-G31 MP2), 1 GB DDR3L, microSD (TF1).
- **R36MAX2** — 4.5" 1024×768 IPS screen, Rockchip RK3326 (4× Cortex-A35 1.5 GHz, Mali-G31 MP2), 1 GB RAM, microSD (TF1).

**Important note for older R36S units:** Since Gizlet OS 0.4.50, the shared R36 family image no longer drives the original R36S **ST7703** panel. If you have an original ST7703 R36S that already runs a working card, keep that card rather than overwriting it. Always keep your stock TF1 card as a backup and flash onto a spare microSD card with the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).',
      'Gizlet OS ships three SoC card images covering **15 handhelds** (selectable by image deck on [gizlet.io/install](/install)):

- **R36 family (`rockchip/rk3326`)** — **R36S** (Original Panel 0, V30, V12, V20 and G80C / G80CA boards, auto-detected at boot), **R36MAX2** (1024×768, auto-detected), and **Kinhank K36** (manual Start board selection).
- **Anbernic RG XX family (`allwinner/h700` & `allwinner/h700-lpddr3`)** — **RG40XX H** (hardware verified), **RG40XX V**, **RG35XX Pro**, **RG35XX Plus**, **RG35XX H**, **RG35XX SP**, **RG35XX 2024**, **RG CubeXX**, **RG34XX**, **RG34XX SP**, and **RG28XX**. Pick your model under Start board when writing the card; use the LPDDR3 image on newer 2025/2026 RAM revisions if the standard LPDDR4 image does not boot.
- **TRIMUI Brick Pro (`allwinner/a133`)** — **TRIMUI Brick Pro (TG4040)** with automatic detection across six 1024×768 DSI panels and open-source PowerVR graphics (internal eMMC stays read-only; onboard XR829 Wi-Fi/BT requires a USB adapter for now).

Always keep your stock TF1 card as a backup and flash onto a spare microSD card with the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).'),
  (3, '查看目前支持质子 OS 的 R36S 和 R36MAX2 怎么辨认、用哪份镜像，以及如何在安装页为你拥有的掌机投票。',
      '查看质子 OS 目前覆盖 RK3326（R36 系列）、Allwinner H700（Anbernic RG XX 系列）和 Allwinner A133P（TRIMUI Brick Pro）三大镜像的 15 款支持机型，以及如何在刷机页为你拥有的掌机投票。'),
  (4, '目前质子 OS 支持两款 RK3326 掌机，它们共用同一份 **R36 系列镜像**（`gameconsole.r36`），掌机开机时会自动识别设备树和屏幕配置：

- **R36S（V30 主板，NV3051D 屏幕）** — 3.5 英寸 640×480 IPS 屏，Rockchip RK3326（四核 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB DDR3L，microSD（TF1）。
- **R36MAX2** — 4.5 英寸 1024×768 IPS 屏，Rockchip RK3326（四核 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB 内存，microSD（TF1）。

**原版 R36S 注意事项：** 从 0.4.50 起，R36 系列镜像不再支持原版 R36S 的 **ST7703** 屏幕。如果你手里的是老款 ST7703 屏幕的 R36S，请继续使用原来的系统卡。无论哪款机型，都建议收好原厂 TF1 卡，拿一张备用 microSD 卡用 [Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)写入。',
      '质子 OS 目前发布三套芯片平台镜像，共覆盖 **15 款掌机**（在[刷机页](/install)按镜像卡展开查看或直接下载）：

- **R36 系列（`rockchip/rk3326`）** — **R36S**（原版 Panel 0、V30、V12、V20 与 G80C / G80CA 主板均自动识别与读屏）、**R36MAX2**（1024×768 自动识别）以及 **Kinhank K36**（刷卡时手动选启动主板）。
- **Anbernic RG XX 系列（`allwinner/h700` 与 `allwinner/h700-lpddr3`）** — **RG40XX H**（已实机验证）、**RG40XX V**、**RG35XX Pro**、**RG35XX Plus**、**RG35XX H**、**RG35XX SP**、**RG35XX 2024**、**RG CubeXX**、**RG34XX**、**RG34XX SP** 与 **RG28XX**。写入系统卡时手动选择对应机型（含 Rev6 / V2 屏幕变体）；2025/2026 换料批次若 LPDDR4 版不开机，改刷 LPDDR3 版。
- **TRIMUI Brick Pro（`allwinner/a133`）** — **TRIMUI Brick Pro（TG4040）**，支持 6 种 1024×768 屏幕自动探测与开源 PowerVR 驱动（内置 eMMC 保持只读；板载 XR829 无线暂需外接 USB 网卡）。

无论哪款机型，都建议收好原厂 TF1 卡，拿一张备用 microSD 卡用 [Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)写入。'),
  (5, '確認目前支援質子 OS 的 R36S 與 R36MAX2 怎麼辨認、使用哪一份映像檔，以及如何在安裝頁為你擁有的掌機投票。',
      '查看質子 OS 目前涵蓋 RK3326（R36 系列）、Allwinner H700（Anbernic RG XX 系列）與 Allwinner A133P（TRIMUI Brick Pro）三大映像檔的 15 款支援機型，以及如何在刷機頁為你擁有的掌機投票。'),
  (6, '目前質子 OS 支援兩款 RK3326 掌機，兩者共用同一份 **R36 系列映像檔**（`gameconsole.r36`），掌機開機時會自動選擇裝置樹與螢幕設定：

- **R36S（V30 主板，NV3051D 螢幕）** — 3.5 吋 640×480 IPS 螢幕，Rockchip RK3326（四核心 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB DDR3L，microSD（TF1）。
- **R36MAX2** — 4.5 吋 1024×768 IPS 螢幕，Rockchip RK3326（四核心 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB 記憶體，microSD（TF1）。

**原版 R36S 注意事項：** 自 0.4.50 起，R36 系列映像檔不再支援原版 R36S 的 **ST7703** 螢幕。如果你的裝置是舊款 ST7703 螢幕的 R36S，請繼續使用原本的系統卡。無論哪款機型，都請保留原廠 TF1 卡備份，另用備用 microSD 卡透過 [Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)寫入。',
      '質子 OS 目前釋出三套晶片平台映像檔，共涵蓋 **15 款掌機**（在[刷機頁](/install)依映像檔卡片展開查看或直接下載）：

- **R36 系列（`rockchip/rk3326`）** — **R36S**（原版 Panel 0、V30、V12、V20 與 G80C / G80CA 主機板皆自動辨識與讀屏）、**R36MAX2**（1024×768 自動辨識）以及 **Kinhank K36**（寫卡時手動選啟動主機板）。
- **Anbernic RG XX 系列（`allwinner/h700` 與 `allwinner/h700-lpddr3`）** — **RG40XX H**（已實機驗證）、**RG40XX V**、**RG35XX Pro**、**RG35XX Plus**、**RG35XX H**、**RG35XX SP**、**RG35XX 2024**、**RG CubeXX**、**RG34XX**、**RG34XX SP** 與 **RG28XX**。寫入系統卡時手動選擇對應機型（含 Rev6 / V2 螢幕變體）；2025/2026 換料批次若 LPDDR4 版無法開機，請改寫 LPDDR3 版。
- **TRIMUI Brick Pro（`allwinner/a133`）** — **TRIMUI Brick Pro（TG4040）**，支援 6 種 1024×768 螢幕自動偵測與開源 PowerVR 驅動（內建 eMMC 維持唯讀；內建 XR829 無線暫需外接 USB 網卡）。

無論哪款機型，都請保留原廠 TF1 卡備份，另用備用 microSD 卡透過 [Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)寫入。'),
  (7, '現在 Gizlet OS が動く R36S と R36MAX2 の見分け方や対応イメージ、そして gizlet.io/install で対応してほしい携帯機に投票する手順を説明します。',
      'RK3326（R36 シリーズ）、Allwinner H700（Anbernic RG XX シリーズ）、Allwinner A133P（TRIMUI Brick Pro）の 3 つの Gizlet OS イメージで対応する全 15 機種と、gizlet.io/install での投票方法を説明します。'),
  (8, '現在、Gizlet OS は共通の **R36 ファミリーイメージ**（`gameconsole.r36`）で 2 機種の RK3326 携帯機に対応しています。起動時に本体が自動でデバイスツリーと画面設定を選びます。

- **R36S（V30 基板・NV3051D パネル）** — 3.5 インチ 640×480 IPS、Rockchip RK3326（4× Cortex-A35 1.5 GHz、Mali-G31 MP2）、1 GB DDR3L、microSD（TF1）。
- **R36MAX2** — 4.5 インチ 1024×768 IPS、Rockchip RK3326（4× Cortex-A35 1.5 GHz、Mali-G31 MP2）、1 GB RAM、microSD（TF1）。

**旧 R36S についての注意：** Gizlet OS 0.4.50 以降、共通の R36 イメージはオリジナルの R36S に搭載されていた **ST7703** パネルには対応していません。該当する機種で動作中のカードがある場合は上書きせず、そのまま保管・使用してください。どちらの機種でも純正 TF1 カードはバックアップとして残し、予備の microSD カードへ [Gizlet デスクトップアプリ](/blog/flash-gizlet-os-r36s)で書き込むことをおすすめします。',
      '現在 Gizlet OS は 3 つの SoC イメージで **15 機種**に対応しています（[書き込みページ](/install)でイメージ別のカードを展開して確認・直接ダウンロードできます）。

- **R36 シリーズ（`rockchip/rk3326`）** — **R36S**（初代 Panel 0・V30・V12・V20・G80C / G80CA 各基板を自動判別）、**R36MAX2**（1024×768 自動判別）、**Kinhank K36**（起動ボード手動選択）。
- **Anbernic RG XX シリーズ（`allwinner/h700`・`allwinner/h700-lpddr3`）** — **RG40XX H**（実機確認済み）、**RG40XX V**、**RG35XX Pro**、**RG35XX Plus**、**RG35XX H**、**RG35XX SP**、**RG35XX 2024**、**RG CubeXX**、**RG34XX**、**RG34XX SP**、**RG28XX**。書き込み時に起動ボードを選択します（2025/2026 年の新ロットで起動しない場合は LPDDR3 版を使用）。
- **TRIMUI Brick Pro（`allwinner/a133`）** — **TRIMUI Brick Pro（TG4040）**。6 種の 1024×768 パネルを自動判別し、内蔵 eMMC は読み取り専用のまま保持されます（内蔵 XR829 無線は当面 USB アダプターをご利用ください）。

どの機種でも純正 TF1 カードはバックアップとして保管し、予備の microSD カードへ [Gizlet デスクトップアプリ](/blog/flash-gizlet-os-r36s)で書き込んでください。');

-- Published copies (including translations updated below).
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, published_summary, published_body FROM blog_posts
  WHERE published_slug = 'handhelds'
  UNION ALL
  SELECT e.n + 1, e.id, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new)
  FROM edited e JOIN handhelds_multi_soc_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET published_summary = e.summary, published_body = e.body, revised_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM handhelds_multi_soc_blog)
  AND (e.summary != blog_posts.published_summary OR e.body != blog_posts.published_body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN handhelds_multi_soc_blog g ON instr(COALESCE(t.summary, '') || char(10) || COALESCE(t.body, ''), g.old) > 0
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.published_translation_key));

-- Draft copies.
WITH RECURSIVE edited(n, id, summary, body) AS (
  SELECT 0, id, summary, body FROM blog_posts
  WHERE slug = 'handhelds'
  UNION ALL
  SELECT e.n + 1, e.id, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new)
  FROM edited e JOIN handhelds_multi_soc_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET summary = e.summary, body = e.body, revision = blog_posts.revision + 1, updated_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM handhelds_multi_soc_blog)
  AND (e.summary != blog_posts.summary OR e.body != blog_posts.body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN handhelds_multi_soc_blog g ON instr(COALESCE(t.summary, '') || char(10) || COALESCE(t.body, ''), g.old) > 0
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.translation_key));

-- Translations of both copies.
WITH RECURSIVE edited(n, post_id, translation_key, locale, summary, body) AS (
  SELECT 0, t.post_id, t.translation_key, t.locale, t.summary, t.body FROM blog_translations t JOIN blog_posts p ON p.id = t.post_id
  WHERE (p.slug = 'handhelds' OR p.published_slug = 'handhelds')
    AND (t.translation_key = p.translation_key OR t.translation_key = p.published_translation_key)
  UNION ALL
  SELECT e.n + 1, e.post_id, e.translation_key, e.locale, replace(e.summary, g.old, g.new), replace(e.body, g.old, g.new)
  FROM edited e JOIN handhelds_multi_soc_blog g ON g.n = e.n + 1
)
UPDATE blog_translations SET summary = e.summary, body = e.body
FROM edited e
WHERE e.post_id = blog_translations.post_id AND e.translation_key = blog_translations.translation_key AND e.locale = blog_translations.locale
  AND e.n = (SELECT max(n) FROM handhelds_multi_soc_blog)
  AND (e.summary != blog_translations.summary OR e.body != blog_translations.body);

DROP TABLE handhelds_multi_soc_blog;
