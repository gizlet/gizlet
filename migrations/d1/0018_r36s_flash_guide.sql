INSERT INTO blog_posts
  (slug, title, summary, body, source_locale, category, tags, translation_key,
   created_by, updated_by, created_at, updated_at)
VALUES (
  'flash-gizlet-os-r36s', '用 macOS 或 Windows 给 R36S 刷入 Gizlet OS',
  '保留原厂卡，用一张备用 microSD 卡启动 Gizlet OS。从找到写卡命令，到核对磁盘、写卡和第一次开机。',
  '## 准备一张备用卡

这篇教程适用于 Game Console R36S（RK3326）。关机，取出原厂系统卡并收好。准备一张备用 microSD 卡和读卡器，先备份卡上的文件。**整卡写入会清空所选磁盘上的所有数据。** 拔掉其他移动硬盘和 U 盘，再把备用卡接到电脑上。

## 用 macOS 写卡

1. 打开「终端」，输入 `jq --version`。如果提示找不到命令，可按 [jq 官方安装说明](https://jqlang.org/download/) 安装。已使用 Homebrew 的读者可以运行 `brew install jq`。
2. 打开 [R36S 烧录方法](https://gizlet.io/install/r36s#flash)，复制「macOS 和 Linux · 终端」下的整行命令。在终端粘贴后按回车，按提示选择语言。
3. 按容量和名称找到备用卡，输入它在列表左侧的序号。再次核对目标，确认可以清空后输入 `y`，再照着提示输入磁盘名称。如果系统要求管理员权限，输入 Mac 登录密码并按回车。输入密码时屏幕不会显示字符。

## 用 Windows 写卡

1. 在「开始」菜单搜索 PowerShell，选择「以管理员身份运行」，同意系统弹出的权限请求。
2. 打开 [R36S 烧录方法](https://gizlet.io/install/r36s#flash)，复制 Windows PowerShell 下的整行命令。粘贴到刚打开的 PowerShell，按回车并选择语言。
3. 对照容量和读卡器名称，输入备用卡在列表左侧的序号。核对无误后，输入 `y` 确认清除，再完整输入提示中的磁盘名称，包括 `Disk` 和后面的数字。如果 Windows 弹出格式化提示，选择「取消」。

## 从 TF1 卡槽开机

工具会下载并校验镜像，然后写卡。等到出现完成提示再安全弹出卡。把卡插进已关机的 R36S 的 **TF1（系统卡槽）**，开机，看到 Gizlet 启动器就可以开始使用了。

如果列表里没有一项能确定是备用卡，就在确认擦除前按 `Ctrl+C` 退出。拔下读卡器，对比重新插入后多出来的磁盘及其容量，再重新运行命令。要用回原系统，关机并换回原厂卡。',
  'zh-CN', 'Guides', '["getting-started","R36S","Gizlet OS"]', 'f12910f767cc0ab9a54c8c70deea4fafd4ff670c2dc4bd694bdc9c3a9376b0ad',
  'gizlet-release', 'gizlet-release', unixepoch() * 1000, unixepoch() * 1000
);

WITH editions(locale, title, summary, body) AS (VALUES
  ('en', 'Flash Gizlet OS to an R36S on macOS or Windows',
   'Keep your original card and boot Gizlet OS from a spare microSD. Find the writer, identify the right disk and start your handheld.',
   '## Prepare a spare card

This guide is for the Game Console R36S (RK3326). Power it off, remove the original system card and set it aside. Back up the files on a spare microSD card. **A full write erases everything on the selected disk.** Disconnect other external drives, then connect the spare card to your computer with a card reader.

## Write the card on macOS

1. Open Terminal and enter `jq --version`. If the command is missing, follow the [jq installation instructions](https://jqlang.org/download/). If you use Homebrew, run `brew install jq`.
2. Open the [R36S flashing instructions](https://gizlet.io/install/r36s#flash) and copy the full command under “macOS and Linux · Terminal”. Paste it into Terminal, press Return and choose a language.
3. Find the spare card by its capacity and name. Enter the list number on the left. Check the target again before entering `y` to erase it, then type the disk name shown. If prompted for administrator access, enter your Mac login password and press Return. The password stays invisible as you type.

## Write the card on Windows

1. Search for PowerShell in Start. Choose “Run as administrator” and approve the permission prompt.
2. Open the [R36S flashing instructions](https://gizlet.io/install/r36s#flash). Copy the whole Windows PowerShell command, paste it into that PowerShell window, press Enter and choose a language.
3. Match the capacity and reader name to your spare card. Enter the list number on the left. Check the target again, enter `y` to confirm erasing it and type the exact disk name shown, including `Disk` and its number. If Windows offers to format a drive, choose Cancel.

## Boot from TF1

The writer downloads and verifies the image, then writes the card. Wait for its completion message before safely ejecting the card. With the R36S off, insert it into **TF1 (the system card slot)** and power on. The Gizlet launcher is your first screen.

If you cannot identify the card, press `Ctrl+C` before confirming the erase. Unplug and reconnect the reader, compare the disk lists and check the capacity of the disk that appeared. To return to the original system, power off and put the original card back.'),
  ('zh-TW', '用 macOS 或 Windows 為 R36S 刷入 Gizlet OS',
   '保留原廠卡，用一張備用 microSD 卡啟動 Gizlet OS。從找到燒錄指令，到核對磁碟、寫卡和第一次開機。',
   '## 準備一張備用卡

本教學適用於 Game Console R36S（RK3326）。關機後取出原廠系統卡並收好。準備一張備用 microSD 卡和讀卡機，先備份卡上的檔案。**寫入整張卡會清除所選磁碟上的所有資料。** 拔除其他外接硬碟和隨身碟，再把備用卡接到電腦。

## 使用 macOS 寫卡

1. 開啟「終端機」，輸入 `jq --version`。如果找不到指令，可依 [jq 官方安裝說明](https://jqlang.org/download/) 安裝。已使用 Homebrew 的讀者可執行 `brew install jq`。
2. 開啟 [R36S 燒錄方式](https://gizlet.io/install/r36s#flash)，複製「macOS 和 Linux · 終端機」下的整行指令。貼到終端機，按 Return 並選擇語言。
3. 依容量和名稱找出備用卡，輸入該列左側的序號。再次核對目標，確定可清除後輸入 `y`，再依提示輸入完整磁碟名稱。若要求管理員權限，輸入 Mac 登入密碼並按 Return。輸入密碼時畫面不會顯示字元。

## 使用 Windows 寫卡

1. 在「開始」功能表搜尋 PowerShell，選擇「以系統管理員身分執行」，並同意權限要求。
2. 開啟 [R36S 燒錄方式](https://gizlet.io/install/r36s#flash)，複製 Windows PowerShell 下的整行指令，貼到剛開啟的 PowerShell，按 Enter 並選擇語言。
3. 核對容量和讀卡機名稱，輸入備用卡所在列左側的序號。確認目標後輸入 `y` 同意清除，再完整輸入提示中的磁碟名稱，包括 `Disk` 和後面的數字。如果 Windows 詢問是否格式化，請選「取消」。

## 從 TF1 卡槽開機

工具會下載並驗證映像檔，再寫入卡片。等到顯示完成訊息才安全退出。將卡片插進已關機的 R36S 的 **TF1（系統卡槽）**，開機後看到 Gizlet 啟動器就可以開始使用。

如果無法辨認備用卡，請在確認清除前按 `Ctrl+C` 結束。拔除再接回讀卡機，比對前後的磁碟清單和新出現的容量，再重新執行指令。想回到原系統時，關機並換回原廠卡。'),
  ('ja', 'macOS または Windows で R36S に Gizlet OS を書き込む',
   '純正カードを保管し、予備の microSD カードで Gizlet OS を起動します。書き込み先の確認から初回起動までの手順です。',
   '## 予備のカードを用意する

対象機種は Game Console R36S（RK3326）です。電源を切って純正のシステムカードを抜き、保管してください。予備の microSD カードとカードリーダーを用意し、カード内のファイルをバックアップします。**カード全体に書き込むと、選んだディスクのデータはすべて消去されます。** ほかの外付けドライブや USB メモリを外してから、予備のカードをパソコンに接続してください。

## macOS で書き込む

1. ターミナルで `jq --version` を実行します。コマンドが見つからない場合は [jq のインストール手順](https://jqlang.org/download/) に従ってください。Homebrew をお使いなら `brew install jq` でインストールできます。
2. [R36S の書き込み手順](https://gizlet.io/install/r36s#flash) を開き、macOS 用コマンドを行末までコピーします。ターミナルに貼り付けて Return を押し、言語を選びます。
3. 容量と名前から予備のカードを特定し、一覧の左端にある番号を入力します。対象をもう一度確かめてから `y` を入力し、表示されたディスク名を入力します。管理者権限を求められたら Mac のログインパスワードを入力し、Return を押してください。入力中のパスワードは画面に表示されません。

## Windows で書き込む

1. スタートで PowerShell を検索し、「管理者として実行」を選びます。権限の確認画面で許可してください。
2. [R36S の書き込み手順](https://gizlet.io/install/r36s#flash) を開き、Windows PowerShell 用コマンドを行末までコピーします。先ほどの PowerShell に貼り付け、Enter を押して言語を選びます。
3. 容量とリーダー名を照合し、予備のカードの行の左端にある番号を入力します。対象を確認してから `y` を入力し、表示されたディスク名を `Disk` と数字を含めて入力します。Windows からフォーマットを求められたら「キャンセル」を選んでください。

## TF1 スロットから起動する

ツールがイメージをダウンロードし、検証してから書き込みます。完了メッセージを待ち、カードを安全に取り出してください。電源を切った R36S の **TF1（システムカードスロット）** に挿して電源を入れると、Gizlet ランチャーが開きます。

予備のカードを特定できない場合は、消去を確定する前に `Ctrl+C` を押して終了します。リーダーを抜き差ししてディスクの一覧を比べ、追加されたディスクの容量を確認してからやり直してください。元のシステムを使うときは、電源を切って純正カードに戻します。')
)
INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT blog_posts.id, blog_posts.translation_key, editions.locale, editions.title, editions.summary, editions.body
FROM editions CROSS JOIN blog_posts WHERE blog_posts.slug = 'flash-gizlet-os-r36s';

UPDATE blog_posts SET published_slug = slug, published_title = title, published_summary = summary,
  published_body = body, published_source_locale = source_locale, published_category = category,
  published_tags = tags, published_translation_key = translation_key,
  published_at = created_at, revised_at = created_at, published_by = created_by
WHERE slug = 'flash-gizlet-os-r36s';
