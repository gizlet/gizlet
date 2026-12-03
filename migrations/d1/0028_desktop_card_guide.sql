WITH editions(locale, title, summary, body) AS (VALUES
  ('en', 'Install the Gizlet desktop app', 'Download Gizlet for macOS or Windows to write your first system card or update an existing one.', '## Install the desktop app

Open the [desktop downloads](/install#desktop). On a Mac, check About This Mac and choose the Apple silicon or Intel download. Open the DMG, drag Gizlet to Applications, then open it. On a Windows x64 PC, run the installer and open Gizlet from Start.

## Write your first system card

1. Turn off your R36S, set the original TF1 card aside and connect a spare microSD card through a card reader. Back up anything you need from the spare.
2. In Gizlet, download the R36S system image under Updates. Open Flash and select that image.
3. Check the reader, card name and capacity. **A full write erases everything on the selected card.** Confirm the target and wait for verification to finish before ejecting it.
4. Insert the card into TF1 with the R36S powered off. Turn it on and check the Launcher and controls.

## Update an existing card

Back up important saves and download the new image under Updates. In Flash, select the existing Gizlet OS card and choose the update that keeps your data. It replaces the system and preserves apps, saves and settings. If Gizlet reports an incompatible layout, stop and keep the original card.'),
  ('zh-TW', '安裝 Gizlet 桌面程式', '下載 macOS 或 Windows 版 Gizlet，在電腦上製作第一張系統卡或更新現有的卡片。', '## 安裝桌面程式

開啟[桌面版下載頁](/install#desktop)。在 Mac 上，依「關於這台 Mac」顯示的晶片選擇 Apple 晶片版或 Intel 版。打開 DMG，將 Gizlet 拖入「應用程式」後開啟。在 Windows x64 電腦上執行安裝程式，再從「開始」功能表開啟 Gizlet。

## 首次製作系統卡

1. 將 R36S 關機，收好原廠 TF1 卡。備份備用 microSD 卡上的檔案，透過讀卡機將備用卡連接到電腦。
2. 在 Gizlet 的「更新」頁下載 R36S 系統映像檔，再到燒錄頁面選取該映像檔。
3. 核對讀卡機、卡片名稱與容量。**整卡寫入會清除所選卡片上的所有資料。** 確認目標後開始寫入，等待驗證完成再安全退出。
4. 將卡片插入已關機的 R36S 的 TF1 卡槽，開機後確認啟動器與按鍵可以使用。

## 更新現有的系統卡

先備份重要存檔，在「更新」頁下載新映像檔。回到燒錄頁面，選取原來的 Gizlet OS 卡與保留資料的更新方式。更新會替換系統，保留應用程式、存檔和設定。如果程式提示配置不相容，請停止並保留原卡。'),
  ('ja', 'Gizlet デスクトップアプリをインストールする', 'macOS 版または Windows 版の Gizlet を使って、初めてのシステムカードを作成したり、既存のカードを更新したりできます。', '## デスクトップアプリをインストールする

[デスクトップ版のダウンロードページ](/install#desktop)を開きます。Mac では「この Mac について」でチップを確認し、Apple シリコン版または Intel 版を選びます。DMG を開き、Gizlet を「アプリケーション」にドラッグして起動します。Windows x64 ではインストーラーを実行し、スタートメニューから Gizlet を開きます。

## 最初のシステムカードを作成する

1. R36S の電源を切り、純正の TF1 カードを保管します。予備の microSD カードをバックアップし、カードリーダーでパソコンに接続します。
2. Gizlet の更新画面で R36S 用のシステムイメージをダウンロードし、書き込み画面でそのイメージを選びます。
3. リーダー、カード名、容量を確認します。**カード全体への書き込みでは、選んだカードのデータがすべて消去されます。** 対象を確認して書き込みを開始し、検証が終わってから安全に取り出します。
4. 電源を切った R36S の TF1 スロットにカードを挿し、電源を入れてランチャーとボタンの動作を確認します。

## 既存のシステムカードを更新する

大切なセーブデータをバックアップし、更新画面から新しいイメージをダウンロードします。書き込み画面で既存の Gizlet OS カードを選び、データを保持する更新を選択します。アプリ、セーブデータ、設定は保持されます。カードの構成が対応していないと表示されたら、操作を中止して元のカードを保管してください。')
)
INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT p.id, '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', e.locale, e.title, e.summary, e.body
FROM blog_posts p CROSS JOIN editions e
WHERE p.published_slug = 'flash-gizlet-os-r36s' AND p.published_translation_key = 'f12910f767cc0ab9a54c8c70deea4fafd4ff670c2dc4bd694bdc9c3a9376b0ad';

UPDATE blog_posts SET title = '安装 Gizlet 桌面程序', summary = '下载 macOS 或 Windows 版 Gizlet，在电脑上制作第一张系统卡或更新已有的卡。', body = '## 安装桌面程序

打开[桌面下载页](/install#desktop)。在 Mac 上，按「关于本机」显示的芯片选择 Apple 芯片版或 Intel 版。打开 DMG，将 Gizlet 拖入「应用程序」，再打开它。在 Windows x64 电脑上，运行下载的安装程序，从「开始」菜单打开 Gizlet。

## 首次制作系统卡

1. 将 R36S 关机，收好原厂 TF1 卡。通过读卡器将一张已备份的备用 microSD 卡接到电脑。
2. 在 Gizlet 的「更新」页下载 R36S 系统镜像，再到「刷机」页选择该镜像。
3. 核对读卡器、卡名和容量。**整卡写入会清空所选卡上的全部数据。** 确认目标后开始写入，等到校验完成再安全弹出卡。
4. 把卡插入已关机的 R36S 的 TF1 卡槽，开机后检查启动器和按键。

## 更新已有的系统卡

先备份重要存档，在「更新」页下载新镜像。回到刷机页，选中原来的 Gizlet OS 卡，选择保留数据的更新方式。更新会替换系统，保留应用、存档和设置。如果程序提示布局不兼容，请停止并保留原卡。',
  translation_key = '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', updated_at = unixepoch() * 1000, updated_by = 'gizlet-release'
WHERE slug = 'flash-gizlet-os-r36s' AND slug = published_slug AND source_locale = 'zh-CN'
  AND translation_key = published_translation_key AND published_translation_key = 'f12910f767cc0ab9a54c8c70deea4fafd4ff670c2dc4bd694bdc9c3a9376b0ad'
  AND title = published_title AND summary = published_summary AND body = published_body;

UPDATE blog_posts SET published_title = '安装 Gizlet 桌面程序', published_summary = '下载 macOS 或 Windows 版 Gizlet，在电脑上制作第一张系统卡或更新已有的卡。', published_body = '## 安装桌面程序

打开[桌面下载页](/install#desktop)。在 Mac 上，按「关于本机」显示的芯片选择 Apple 芯片版或 Intel 版。打开 DMG，将 Gizlet 拖入「应用程序」，再打开它。在 Windows x64 电脑上，运行下载的安装程序，从「开始」菜单打开 Gizlet。

## 首次制作系统卡

1. 将 R36S 关机，收好原厂 TF1 卡。通过读卡器将一张已备份的备用 microSD 卡接到电脑。
2. 在 Gizlet 的「更新」页下载 R36S 系统镜像，再到「刷机」页选择该镜像。
3. 核对读卡器、卡名和容量。**整卡写入会清空所选卡上的全部数据。** 确认目标后开始写入，等到校验完成再安全弹出卡。
4. 把卡插入已关机的 R36S 的 TF1 卡槽，开机后检查启动器和按键。

## 更新已有的系统卡

先备份重要存档，在「更新」页下载新镜像。回到刷机页，选中原来的 Gizlet OS 卡，选择保留数据的更新方式。更新会替换系统，保留应用、存档和设置。如果程序提示布局不兼容，请停止并保留原卡。',
  published_translation_key = '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', revised_at = unixepoch() * 1000,
  published_by = 'gizlet-release', revision = revision + 1
WHERE published_slug = 'flash-gizlet-os-r36s' AND published_source_locale = 'zh-CN' AND published_translation_key = 'f12910f767cc0ab9a54c8c70deea4fafd4ff670c2dc4bd694bdc9c3a9376b0ad';

INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT post_id, '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6', locale, title, summary, CASE locale
    WHEN 'en' THEN replace(body, 'run the [install command](/install/r36s#flash) again and choose Update', 'open the [Gizlet desktop app](/install#desktop) and choose the data-preserving update in Flash')
    WHEN 'zh-TW' THEN replace(body, '再次執行[安裝指令](/install/r36s#flash)並選擇更新', '開啟 [Gizlet 桌面程式](/install#desktop)，在燒錄頁面選擇保留資料的更新方式')
    WHEN 'ja' THEN replace(body, '[インストールコマンド](/install/r36s#flash)をもう一度実行し、Update を選びます', '[Gizlet デスクトップアプリ](/install#desktop)の書き込み画面でデータを保持する更新を選びます')
    ELSE body END
FROM blog_translations
WHERE post_id IN (SELECT id FROM blog_posts WHERE published_slug = 'gizlet-os') AND translation_key = 'd68510f666bd1ab8b0ea9d88bfd2d3ad77df8b49a7b6b77e0eaea4900c4ac5b1';

UPDATE blog_posts SET body = replace(body, '再次运行[安装命令](/install/r36s#flash)并选择更新', '打开 [Gizlet 桌面程序](/install#desktop)，在刷机页选择保留数据的更新方式'),
  published_body = replace(published_body, '再次运行[安装命令](/install/r36s#flash)并选择更新', '打开 [Gizlet 桌面程序](/install#desktop)，在刷机页选择保留数据的更新方式'),
  translation_key = CASE WHEN translation_key = 'd68510f666bd1ab8b0ea9d88bfd2d3ad77df8b49a7b6b77e0eaea4900c4ac5b1' THEN '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6' ELSE translation_key END,
  published_translation_key = CASE WHEN published_translation_key = 'd68510f666bd1ab8b0ea9d88bfd2d3ad77df8b49a7b6b77e0eaea4900c4ac5b1' THEN '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6' ELSE published_translation_key END,
  revision = revision + 1, updated_at = unixepoch() * 1000, revised_at = unixepoch() * 1000
WHERE published_slug = 'gizlet-os'
  AND (published_translation_key = 'd68510f666bd1ab8b0ea9d88bfd2d3ad77df8b49a7b6b77e0eaea4900c4ac5b1' OR translation_key = 'd68510f666bd1ab8b0ea9d88bfd2d3ad77df8b49a7b6b77e0eaea4900c4ac5b1' OR instr(published_body, '再次运行[安装命令](/install/r36s#flash)并选择更新') > 0);
