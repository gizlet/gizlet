-- Idempotent baseline seed data for fresh databases (local dev, CI, test).
-- Production data is loaded from D1 snapshots during cutover; blog seeds only run when blog_posts is empty.

INSERT INTO seasons (number, started_at, tiers)
VALUES (0, now(), '[0,100,300,800,2000,5000,10000]'::jsonb)
ON CONFLICT (number) DO NOTHING;

INSERT INTO system_state (key, updated_at)
VALUES
  ('explore_facets_dirty', now()),
  ('explore_facets_refreshed', to_timestamp(0)),
  ('fame_leaderboard_refreshed', to_timestamp(0))
ON CONFLICT (key) DO NOTHING;

DO $blog_seed$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM blog_posts) THEN
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      1, 'flash-gizlet-os-r36s', '安装 Gizlet 桌面程序', '下载 macOS 或 Windows 版 Gizlet，在电脑上为 R36S 或 R36MAX2 制作第一张系统卡，或更新已有的卡。', '## 安装桌面程序

打开[桌面下载页](/install#desktop)。在 Mac 上，按「关于本机」显示的芯片选择 Apple 芯片版或 Intel 版。打开 DMG，将 Gizlet 拖入「应用程序」，再打开它。在 Windows x64 电脑上，运行下载的安装程序，从「开始」菜单打开 Gizlet。

## 首次制作系统卡

1. 将 R36S 或 R36MAX2 关机，收好原厂 TF1 卡。通过读卡器将一张已备份的备用 microSD 卡接到电脑。
2. 在 Gizlet 的「更新」页下载 R36 系统镜像（R36S 和 R36MAX2 用同一个镜像），再到「刷机」页选择该镜像。这个镜像不支持原版 R36S 的屏幕（ST7703），这类掌机请继续使用原来的卡。
3. 核对读卡器、卡名和容量。**整卡写入会清空所选卡上的全部数据。** 确认目标后开始写入，等到校验完成再安全弹出卡。
4. 把卡插入已关机掌机的 TF1 卡槽，开机后检查启动器和按键。

## 更新已有的系统卡

先备份重要存档，在「更新」页下载新镜像。回到刷机页，选中原来的质子 OS 卡，选择保留数据的更新方式。更新会替换系统，保留应用、存档和设置。如果程序提示布局不兼容，请停止并保留原卡。', 'zh-CN', '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', 'users', ARRAY['getting-started','R36S','Gizlet OS','R36MAX2']::text[], 'markdown',
      4, 'flash-gizlet-os-r36s', '', '', '',
      'zh-CN', '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', 'users', ARRAY['getting-started','R36S','Gizlet OS','R36MAX2']::text[], 'markdown',
      to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'gizlet-release', 'gizlet-release', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      2, 'publish-a-playable-gizlet', '把同一款 Gizlet 游戏发布到网页、电脑和掌机', '用 gizlet-dev 为新游戏或已有仓库添加网页试玩、Mac 和 Windows 安装程序，以及掌机商店包。', '## 让朋友先玩一局

新建游戏时，可以告诉开发助手：“用 gizlet-dev 创建游戏。我要一个发给朋友就能玩的网页、可以单独安装的 Mac 和 Windows 版，也要发布到 Gizlet Store。”已经有游戏的话，在游戏仓库里提出同样的要求即可。

## 网页试玩

让助手把同一款游戏构建为网页版，支持键盘和触屏。在 GitHub 仓库的 Settings → Pages 里选择 GitHub Actions 作为发布源。每次更新 main，Pages 工作流都会构建网页、运行浏览器测试并部署。试着从部署结果里的网址打开游戏，玩完一局。

对于公开仓库，在发行版 gizlet.toml 顶层加入 `web_play = true`。在卡带详情里选择「在线玩」，会打开独立的掌机窗口。屏幕下方的十字键和 A/B 支持鼠标和触屏，也可以按机身上标注的键盘按键。

## 桌面下载和 Store 安装

准备正式发布时，更新 gizlet.toml 的版本号。同一份 GitHub Release 可以提供 Mac 的 DMG、Windows 安装程序和各平台的 .gzl。前两种下载适合想独立运行游戏的玩家。已经安装 Gizlet Launcher 的玩家可以在 Store 里获取自己设备对应的包。

打开 [跨平台发布指南与工作流模板](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)，可以看到仓库要实现的构建命令和验证方式。发布后，从 Release 下载安装程序并进入游戏，再从 Launcher 的 Store 各安装一次。

## 试玩《自助大胃王》

在转转寿司店选一位主角，走到传送带旁按确认键拿一盘寿司。点击详情里的「在线玩」打开掌机窗口。屏幕下方有按键和键盘映射，可以用方向键、回车或触屏玩。

- [打开官方卡带，选择「在线玩」或安装](https://gizlet.io/github.com/gizlet/overeaten)
- [直接打开网页版](https://gizlet.github.io/overeaten/)
- [下载 Mac 版，支持 Apple Silicon 和 Intel](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [下载 Windows x64 安装程序](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [查看样板仓库和发布工作流](https://github.com/idy/overeaten)

这个版本的 Mac 安装包使用临时签名，Windows 安装程序未签名。系统可能会显示发行者验证提示。', 'zh-CN', '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c', 'developers', ARRAY['Gizlet','GitHub Pages','GitHub Actions']::text[], 'markdown',
      4, 'publish-a-playable-gizlet', '', '', '',
      'zh-CN', '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c', 'developers', ARRAY['Gizlet','GitHub Pages','GitHub Actions']::text[], 'markdown',
      to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'gizlet', 'gizlet', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      3, 'earn-fame', 'Earn Fame: seasons, cards and the contributor leaderboard', 'Fame counts what people do on gizlets in the handheld Store, season by season. Here is what earns it, what does not, and how your card shows it.', 'Fame is Gizlet''s reputation for players and developers. It counts only what Gizlet''s servers can confirm, it starts again every season, and your card at gizlet.io/@your-handle shows this season''s.

# What earns Fame

Each action earns Fame for the person who does it and for the gizlet, whose Fame goes to its developer:

- **Download** a gizlet: you +1, the gizlet +1
- **Like** it: you +1, the gizlet +5
- **Comment** on it: you +2, the gizlet +10
- **Rate** it: you +1
- It **joins the handheld Store**: the gizlet +50
- Curators mark it **awesome**: the gizlet +100

Each kind of action counts **once a season** for each person and gizlet. Downloading the same gizlet ten times counts once, and so does liking it again after taking the like back. The next season counts it again. Joining the Store and the awesome mark count once per gizlet, ever.

For example, when someone downloads, likes and comments on your listed gizlet, they earn 1 + 1 + 2 = **4 Fame** and you earn 1 + 5 + 10 = **16 Fame**.

# What does not count

- Anything done on a gizlet before it joins the handheld Store. Once it is listed, what people did in the 30 days before counts.
- Anything a gizlet''s developers do on it: its GitHub owner, and the admins and maintainers of its repository.
- A handheld''s downloads while it is not signed in. Sign it in at [gizlet.io/device](/device) and its downloads of the last 30 days count for your account.
- Replies to comments, and playing, on a handheld or on the web.

Taking back a like or deleting a comment does not take away Fame already earned.

# Your Fame

Your Fame this season is what you earned yourself plus what the gizlets in your own GitHub repositories earned. Gizlets in an organization''s repositories stay with the organization. Link GitHub in [Account → Security](/account#security). Unlinking it removes your gizlets'' Fame from the current season.

# Seasons and tiers

Season 0 is running now. Later seasons last about a month. Your card''s finish follows your Fame this season: Graphite from 0, Bronze from 100, Silver from 300, Gold from 800, Platinum from 2,000, Black gold from 5,000 and Prism from 10,000. The thresholds may change for Season 1, based on Season 0.

When a season ends, its totals are kept for good, so its card stays on your page. A gizlet''s flame adds up every season.

Likes, comments, ratings, listings and awesome marks from before seasons began count in Season 0. Earlier downloads were only kept as a total, with nobody to credit, so they count in gizlets'' flames but in nobody''s Season 0.

# Your page and card

Choose your handle in [Account → Fame](/account#fame). With GitHub linked, your GitHub login is your handle by default, and the card says **GitHub verified** while they match. Your page at gizlet.io/@handle shows your card, your gizlets and what you did lately. Turn the card over to see how many games you collected this season and your gizlets'' downloads and likes. Download either side as a PNG to share it.

Account → Fame also lists everything Fame recorded for you in the last 30 days, and why anything did not count.

# The contributor leaderboard

The X, GitHub and Discord leaderboards rank the developers of public gizlets by this season''s Fame; switch to all time to add up every season. The official Gizlet account is listed as number **0** and never ranked. X and Discord list only people who linked that account and GitHub to the same Gizlet account.', 'en', 'earn-fame-v2', 'users', ARRAY['fame','seasons']::text[], 'markdown',
      3, 'earn-fame', '', '', '',
      'en', 'earn-fame-v2', 'users', ARRAY['fame','seasons']::text[], 'markdown',
      to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:fame-guide', 'system:fame-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      4, 'gizlet-os', '质子 OS：装进口袋的掌机 Linux', '质子 OS（Gizlet OS）从 microSD 卡启动，把复古掌机变成一台小小的 Linux 电脑：只读的 Debian 底座、应用共用的运行时，再加上一个用手柄操作的启动器。', '[安装到掌机](/install)

# 系统构成 {#system}

系统分三层，各自独立更新：底座保持稳定，运行时和启动器更新得更快；你的应用和存档不放在其中任何一层。

**Launcher — 启动器 · 你看到的界面**

首页、商店和设置，以及 `gizlet` 命令。用 Rust 和 raylib 编写，同一套布局适配 R36S 的 640×480 屏幕、R36MAX2 的 1024×768 屏幕、电脑窗口和 4K 显示器。

- 应用、后台服务和商店
- 通过 SSH 使用 `gizlet` 命令
- 签名校验的在线更新

**Runtime — 运行时 · 应用依赖的环境**

启动器和所有应用共用的一组带版本号的库：glibc、Mesa 25.0（GPU 用 Panfrost，没有 GPU 驱动时用 llvmpipe）、libdrm 和 raylib 6.0，通过 OpenGL ES 3.0 绘制。更新底座不会改变应用看到的环境。

- 运行时 1 适用于所有 arm64 的质子 OS 设备
- 一个只读 SquashFS 镜像，所有档案共用
- 与启动器一起更新

**Rootfs — 根文件系统 · 只读底座**

arm64 的 Debian trixie 和 systemd，由锁定版本的软件包构建，从 TF1 卡以只读方式挂载。内核、驱动、Wi-Fi、SSH、蓝牙、音频和睡眠都在这一层。

- 不会被写入，死机或没电也不会损坏
- 自带 Bun：`/usr/bin/bun`
- 用刷卡工具更新，数据保留

## 卡里有什么 {#cards}

- **TF1 · 启动分区** — FAT 分区，电脑上可以直接打开：内核和启动文件，以及 `setup.ini`、`authorized_keys` 和启动日志。
- **TF1 · 系统分区** — 只读的 rootfs。
- **TF1 · 数据分区** — 挂载在 `/data`：已安装的应用和服务、运行时、启动器版本、设备设置和所有档案。
- **TF2** — 你自己的卡，比如放游戏的卡，挂载在 `/media/tf2`。质子 OS 不会格式化它，也不会往里写东西。
- **eMMC** — R36MAX2 的内置存储。它的分区（比如原厂的 EmuELEC 系统）以只读方式挂载在 `/media/emmc/p<编号>`，质子 OS 不会往里写东西。

# 启动器使用指南 {#guide}

开机后看到的就是启动器。所有操作都可以用手柄完成；截图按 R36S 的 4:3 屏幕尺寸截取。

## 第一次使用 {#start}

- **连接 Wi-Fi** — 打开 设置 → 网络，选择网络，用屏幕键盘输入密码。之后每次开机都会自动连接。
- **检查日期和时间** — 联网后时间会自动校准。在 设置 → 日期与时间 中选择 *自动（按公网 IP）*，或手动选择时区。详见[日期与时间](/blog/gizlet-os?lang=zh-CN#time)。
- **安装一个 gizlet** — 从首页打开商店，安装一个游戏。朋友发来链接？在商店按 X 输入，例如 `rocket`。
- **收藏到首页** — 在 应用 或 服务 页面选中一项按 X，它就会出现在首页。

## 按键操作 {#controls}

A 确认，B 返回。习惯反过来？在 设置 → 控制器 里交换 A/B 键。

- `方向键` — 移动焦点
- `A` — 打开、选择或启动
- `B` — 返回
- `L` 或 `R` — 翻页；在商店中切换列表
- `X` — 收藏到首页或取消收藏；在商店中按链接安装
- `Y` — 搜索商店
- `音量键` — 调节音量，并以新音量播放提示音
- `按住 FN 1 秒` 或 `Select + Start 2 秒` — 退出任何应用，回到启动器。会先通知应用退出，让它有机会存档。
- `电源键` — 睡眠和唤醒

## 首页、应用与服务 {#pages}

首页显示你收藏的内容，下面一排图标依次打开 应用、服务、商店、按键测试、设置 和 电源。收藏按档案分别保存。

![Gizlet 启动器首页，上方三个收藏的应用，下方一排图标](/static/os/home.webp)

**首页：** 上方是收藏的应用和服务，下方是六个图标。收藏的服务会直接打开它的控制页。

![以网格排列的应用](/static/os/apps.webp)

**应用：** 所有已安装的应用排成网格，最近玩过的在前。按 A 启动。

![以网格排列的服务，Tailscale 已收藏](/static/os/services.webp)

**服务：** Tailscale 这样的后台程序。打开后可以查看状态、启动或停止，并设置是否开机启动。

![按键测试，显示手柄示意图和摇杆读数](/static/os/button-test.webp)

**按键测试：** 每个按键、摇杆和扳机都会亮起。按住 B 退出。

## 商店 {#store}

- **浏览和搜索** — 来自 gizlet.io 的精选卡片和列表，无需账号。左右键浏览卡片，L/R 切换列表，Y 搜索。
- **按链接安装** — 按 X 输入短链接（如 `rocket`、`gizlet.io/rocket`）或 GitHub 仓库。未上架的 gizlet 也能这样安装。服务以 root 运行、可能开机启动，安装前会先确认。
- **更新** — 有更新的 gizlet 单独排在最前面，并附有 *全部更新* 按钮。不点就不会更新。
- **下载** — 玩游戏时下载会继续，断网后能接着下载。设置 → 商店 显示下载队列，选中任务即可取消。
- **镜像** — 商店会根据公网 IP 选择就近的镜像。设置 → 商店 显示正在使用的镜像，也可以填写你自己的。

## 设置 {#settings}

左侧是分类，右侧是对应的选项。

- **网络** — 打开 Wi-Fi，连接或忘记网络，查看 IP 地址。
- **SSH** — 打开远程登录，设置 root 密码，查看登录命令，例如 `ssh root@gizlet-a1b2.local`。 [详情](/blog/gizlet-os?lang=zh-CN#developers)
- **显示** — 屏幕亮度，深色或浅色主题。
- **声音** — 音量和界面音效。
- **电池** — 电量、功耗、剩余时间、状态栏电量百分比和自动睡眠时间。 [详情](/blog/gizlet-os?lang=zh-CN#power)
- **控制器** — 交换 A/B 键，查看已连接的控制器，打开按键测试。
- **语言** — 简体中文或英文，也可以跟随系统。
- **日期与时间** — 网络对时、24 小时制和时区。 [详情](/blog/gizlet-os?lang=zh-CN#time)
- **存储空间** — TF1 数据分区和 TF2 扩展卡的已用和可用空间。 [详情](/blog/gizlet-os?lang=zh-CN#storage)
- **系统** — 本机信息、主机名和系统更新。 [详情](/blog/gizlet-os?lang=zh-CN#updates)
- **商店** — 下载队列、公网 IP 和商店镜像。 [详情](/blog/gizlet-os?lang=zh-CN#store)
- **档案** — 新建、重命名、切换和删除档案。 [详情](/blog/gizlet-os?lang=zh-CN#profiles)

![Wi-Fi 设置，显示已连接的网络和附近的网络](/static/os/wifi.webp "网络")

![已开启 SSH，显示用主机名和 IP 地址登录的示例命令](/static/os/ssh.webp "SSH")

![显示设置，包含亮度滑块和主题](/static/os/display.webp "显示")

![电池设置，显示功耗、预计剩余时间和两个自动睡眠时间](/static/os/battery.webp "电池")

## 日期与时间 {#time}

时钟显示什么由两项设置决定：网络对时负责把时间校准，时区决定时间怎么显示。

![日期与时间设置：网络对时已同步，24 小时制已开启，时区为自动（按公网 IP），当前为 UTC+08:00 北京、上海](/static/os/time.webp)

- **网络对时** — 连上 Wi-Fi 后，掌机先向 `time.apple.com`、再向 `ntp.aliyun.com` 校准时间，并显示 *已同步*。时钟芯片会在重启后保留时间。
- **自动时区** — 选择 *自动（按公网 IP）* 后，启动器会按公网 IP 查询时区，运行期间还会定期复查。*当前时区* 显示查到的结果；离线或查询失败时沿用上一次的时区。
- **手动选择** — 在列表中选一个时区（例如 UTC+08:00 北京、上海）即为手动设置，同时关闭自动识别。从未设置时使用 UTC。
- **保存在哪** — 时区属于整台掌机：所有档案共用，重启和更新后都会保留。24 小时制是每个档案自己的设置。切换时区后时钟立即更新。
- **开机前设置** — 不进启动器也能设置：在卡的启动分区放一个 `setup.ini`，写入 `timezone=Asia/Shanghai` 这样的一行。

- **差了几分钟？** — 还没完成网络对时。连上 Wi-Fi，等 *网络对时* 显示 *已同步*。
- **差了整几个小时？** — 时区不对。选择 *自动（按公网 IP）*；如果用了 VPN 或代理，查询到的是代理的地址，请手动选择时区。

## 存储空间 {#storage}

![存储空间设置：TF1 数据分区已用 36%，TF2 扩展卡已用 94% 并显示为红色](/static/os/storage.webp)

- **TF1 数据分区** — 已安装的应用、服务、存档和设置都在这里。刷卡工具会把它扩展到占满整张卡。
- **TF2 扩展卡** — 你自己的文件，比如游戏，在 `/media/tf2`。没有插卡时显示 *未挂载*。
- **空间不足** — 每张卡显示已用百分比、已用 / 总容量和可用空间，启动器运行时会刷新。可用空间低于 10% 时进度条变红。

## 档案 {#profiles}

每个玩这台掌机的人都可以有自己的档案，不需要账号或登录。第一个档案叫“默认”，可以改名。

**每个档案各自保存**

- 启动器设置：主题、语言、A/B 互换、24 小时制和音效
- 收藏和最近玩过的顺序
- 每个应用的存档和设置
- 每个服务的状态，以及哪些服务开机启动
- 主目录 `/home`

**整台掌机共用**

- 已安装的应用、服务和运行时
- Wi-Fi、蓝牙和 SSH
- 亮度、音量和自动睡眠时间
- 时区和主机名

在 设置 → 档案 中管理。切换档案会先停止当前档案的服务，再重启进入新档案。正在使用的档案不能删除。

## 电源与睡眠 {#power}

![电源菜单：睡眠、重新启动和关机](/static/os/power.webp)

- **电源选项** — 睡眠、重新启动、关机。*退出 launcher* 供开发使用，会把掌机交给恢复终端。
- **睡眠** — 按电源键睡眠，再按一次唤醒。无操作时，用电池默认 5 分钟后自动睡眠，充电时默认不睡眠，都可以在 设置 → 电池 中修改。睡眠前 15 秒屏幕会先变暗。
- **唤醒之后** — Wi-Fi 大约一秒内重新连接。睡眠前打开的 SSH 会话会断开。

# 更新与恢复 {#updates}

- **系统更新** — 设置 → 系统 → 系统更新 会检查 gizlet.io，把新的运行时和启动器一起下载，然后提示重启。新启动器画不出第一帧时，掌机会退回上一组版本，并在设置中说明。
- **更新整张卡** — 内核、启动文件和只读底座由刷卡工具更新：打开 [Gizlet 桌面程序](/install#desktop)，在刷机页选择保留数据的更新方式。应用、存档、Wi-Fi 和设置都会保留。
- **无法启动时** — 没有串口线时，卡启动分区里的 `uboot.log` 和 `gizlet.log` 会记录上次启动进行到哪一步。原厂卡请保留作备份。

# 开发者 {#developers}

一个 gizlet 是一个原生 Linux 程序，打包为 `.gzl`，由 GitHub 仓库里的 `gizlet.toml` 描述。在设置中打开 SSH，以 root 登录即可使用以下命令。

- `gizlet install FILE.gzl` — 安装或更新应用或服务
- `gizlet list` — 列出已安装的应用
- `gizlet start ID` — 让启动器运行一个应用，退出后回到启动器
- `gizlet store install LINK` — 按短链接或 GitHub 仓库安装
- `gizlet service status ID` — 查看服务状态；logs、start、stop、enable、disable 用法相同
- `gizlet profile list` — 列出档案；create、rename、switch、delete 用法相同
- `gizlet system ota status` — 查看正在运行的运行时和启动器版本；check、install 用法相同

- **链接** — 用 `-l:libraylib.so.600` 链接运行时的 raylib。动态链接的程序通过运行时的 `gizlet-run` 启动，使用它的 glibc 和 Mesa；静态程序和脚本（例如 `#!/usr/bin/bun`）直接运行。
- **环境变量** — 应用会拿到 `GIZLET_SAVE_DIR`（当前档案里的存档目录）、`GIZLET_LANG` 和 `GIZLET_SWAP_AB`。请在收到 SIGTERM 时存档：退出应用会先发送它，三秒后再发送 SIGKILL。
- **后台服务** — 以 `"kind": "service"` 打包的后台程序由 systemd 以 root 运行，状态保存在 `GIZLET_STATE_DIR`，日志写入 journal。

- [gizlet.toml 与 .gzl 规范](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [模板仓库](https://github.com/gizlet/template)
- [启动器与 gizlet 命令](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [运行时](https://github.com/gizlet/os/blob/main/runtime/README.md)
- [质子 OS 源代码](https://github.com/gizlet/os)', 'zh-CN', '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6', 'news', ARRAY['Gizlet OS','getting-started']::text[], 'markdown',
      5, 'gizlet-os', '', '', '',
      'zh-CN', '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6', 'news', ARRAY['Gizlet OS','getting-started']::text[], 'markdown',
      to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'gizlet-release', 'gizlet-release', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      5, 'launcher-basics', 'Handheld Launcher manual: controls, Home, Store and Settings', 'How to navigate the Gizlet OS Launcher on your handheld: buttons, Home favorites, Store, Profiles and Kids mode, Settings, and automatic updates.', 'When your handheld boots into Gizlet OS, the Launcher opens straight to **Home**. Every screen is built for gamepad controls—no keyboard or mouse is needed. This manual covers the Launcher itself; individual games, apps and background services have their own pages in the Store.

# Controls and navigation

- **D-pad or Left Stick** — Move focus across shelves, grids and menus.
- **L / R** — Jump two rows at a time in grids, or switch tabs.
- **A** — Open or confirm.
- **B** — Go back one level.
- **X** — Star or unstar the selected item to pin it on **Home**; inside **Store**, press **X** for **Direct Lookup** (by GitHub `owner/repo` or Short ID).
- **Y** — Open details for an installed item (version, update channel, Store page, Uninstall); inside **Store**, press **Y** to search.
- **Volume keys** — Change speaker or headphone volume anywhere, even inside a game. Tap for a 5% step or hold to repeat.
- **Home (Fn)** — Close the running foreground program (or a service''s settings screen) and return to the Launcher right where you left off.

If you prefer Nintendo or Xbox A/B placement, open **Settings → Controls** to flip **Swap A/B**. The Launcher and apps that respect `GIZLET_SWAP_AB` follow your choice immediately.

![The Launcher Home screen with starred items and system icons below](/static/os/home.webp "Home shows your starred items along the top and system destinations along the bottom.")

# Home, Games, Apps and Services

- **Home** — Displays your starred items four across, with quick icons underneath for **Games**, **Apps**, **Services**, **Store**, **Button Test**, **Settings** and **Power**.
- **Games** and **Apps** — Grids of installed foreground programs. Press **A** to launch, **X** to star/unstar for Home, or **Y** for details and **Uninstall**. Uninstalling removes the package while keeping every profile''s saves.
- **Services** — Installed background services. Press **A** or **Y** to open a service''s status page, toggle **Running** or **Start at boot**, or choose **Open settings**.
- **Button Test** — Lights up every button, stick and trigger as you press them. Hold **Back** to exit.

![Installed apps shown in a four-column grid](/static/os/apps.webp "Use D-pad or L/R to move through Games, Apps and Services; press X to star and Y for details.")

# Store and update channels

Open **Store** to browse featured shelves, view available updates, press **Y** to search, or press **X** to look up a gizlet by GitHub repository (`owner/repo`) or Short ID. Browsing and installing work without an account.

Every Store-installed gizlet follows one of two update channels (shared across all profiles on the handheld):

- **Stable** — Installs the newest ready stable release (the default for new installs).
- **Dev** — Also installs development releases (marked with a **DEV** badge on the tile). Gizlets with only development releases are labelled **Dev** and install from Dev automatically.

Press **Y** on an installed item and open **Update channel** to switch channels at any time. Switching back to Stable when a newer Dev build is installed offers **Back to Stable**, preserving your saves.

# Settings overview

Press **A** on any category in **Settings** to open its options and **B** to return:

![Display settings showing brightness and Dark/Light theme](/static/os/display.webp "Adjust brightness, switch between Dark and Light themes, and change language from Settings.")

- **Display, Sound & Language** — Adjust screen brightness, pick **Dark** or **Light** theme, adjust volume, and choose English or Chinese per profile.
- **Network, Wi-Fi & SSH** — View Wi-Fi, Ethernet or cellular status with local and public IPs, join Wi-Fi networks with the on-screen keyboard, toggle **SSH** (with ready-to-use `.local` and IP login commands), and under **Gizlet services** pick your region or official mirror (`gizlet.io` or `gizlet.cc`).
- **Date & Time** — Uses **Automatic (IP Region)** by default and keeps your last time zone offline, or lets you choose a fixed time zone.
- **Gizlet Account** — Sign the handheld in via [device sign-in](/blog/device-sign-in) so downloads count toward [Fame](/blog/earn-fame), and toggle **Allow Apps to Use AI** after connecting [OpenRouter](/blog/openrouter).
- **Profiles & Kids mode** — Give everyone on the handheld their own saves, favorites, language and settings while sharing installed packages. Turn on **Parental Controls** with a 4–8 digit PIN to give a child profile a simplified green Launcher showing only the apps you allow; switching out requires the PIN.
- **Battery, Power & Storage** — Check battery charge, remaining time and data-partition usage, and set separate idle sleep timers for battery (5 minutes default) and charging. Open **Power** from Home to **Sleep**, **Restart** or **Power Off**.
- **Printers** — Discover IPP Everywhere and AirPrint printers on your network (or add by `ipp://` address), set the profile''s default printer and paper size, print a test page and manage jobs.

# System updates and recovery

Open **Settings → System → System updates** to check for signed Launcher and Runtime updates. Choose **Download in background** to keep playing while the update downloads, then **Restart to finish the update** when ready. You can also choose between Stable and Dev system update channels here.

If a new Launcher ever fails to draw its first frame, Gizlet OS automatically rolls back to the previous working Launcher and Runtime pair and tells you in Settings. To update the read-only OS base, kernel and boot files, use the data-preserving update in the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).', 'en', 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2', 'users', ARRAY['launcher','handheld','manual']::text[], 'markdown',
      1, 'launcher-basics', '', '', '',
      'en', 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2', 'users', ARRAY['launcher','handheld','manual']::text[], 'markdown',
      to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      6, 'desktop-launcher', 'Desktop Launcher manual: Library, Store, Profiles and Controllers', 'How to use the Gizlet Launcher on macOS and Windows: browse and install desktop gizlets, separate saves by profile, switch update channels, remap keys and controllers, and manage updates.', 'The Gizlet desktop app is not just for writing handheld SD cards—it is also a full Launcher for playing Gizlet games and apps on **macOS (14+, Apple Silicon and Intel)** and **Windows 11 (x64)**. If you have not installed it yet, start with [Install the Gizlet desktop app](/blog/flash-gizlet-os-r36s).

# Library and Apps

- **Play, favorite and manage** — Your installed games and apps appear as tiles. Launch or quit them, star favorites so they stay at the top, open their saves folder, check for updates, or uninstall them.
- **Import a local `.gzl`** — Open a `.gzl` package directly from the toolbar, with **⌘O** (Mac) or **Ctrl+O** (Windows), or by double-clicking it in Finder on macOS.
- **Menu bar / system tray** — Closing the window keeps the `g_` icon in the macOS menu bar or Windows notification area. Click it to choose **Open Gizlet** or **Quit Gizlet**; starting another copy brings the running window forward.

# Store and what runs on desktop

The **Store** shows featured shelves, search (**Ctrl+F** on Windows or the sidebar search on Mac), and each gizlet''s page with cover art, screenshots and controls.

- **Desktop packages** — On Mac, gizlets with a package for your chip (`aarch64-apple-darwin` or `x86_64-apple-darwin`) show **Get**; handheld-only entries are marked **Handheld**. On Windows, the Store filters to apps that have a Windows package (`x86_64-pc-windows-msvc` or a hosted WebAssembly game).
- **Development releases** — Gizlets that only have development releases carry a **Dev** badge and offer **Get Dev** on their page.

# Update channels

Every Store-installed gizlet follows either **Stable** or **Dev**, shared across every profile on the computer:

- **Stable** (default) — Installs the newest ready stable release.
- **Dev** — Installs the highest release by version, including development builds such as `0.2.3-dev.41` (marked with a **DEV** badge on the icon).

Change a gizlet''s channel from its card menu in the Library/Apps view or on its Store page. Switching checks for an update right away; moving from a newer Dev build back to an older Stable release offers **Switch back to stable** and preserves every profile''s saves.

# Profiles

Everyone using the computer can have their own profile in **Settings → Profiles**:

- **Shared** — Installed packages, update channels, and the active Gizlet Site.
- **Per profile** — Saves, favorites, recently played order, interface language (English, Simplified Chinese, Traditional Chinese, or Japanese), Light/Dark appearance, and keyboard/controller bindings.

Switching profiles from the sidebar takes effect immediately. Deleting a profile removes only that profile''s saves, favorites and settings.

# Keyboard and controllers

Open **Settings → Controllers** (choose **Set up and test** on Windows) to remap which keyboard keys and controller buttons act as each Gizlet button and stick direction for the current profile, and adjust left and right stick dead zones.

- The same screen includes a live tester that lights up pressed buttons, draws both sticks before and after dead zones, and shows trigger pull.
- Turn on **Test Keyboard** to verify Tab, arrows, Space, Enter and Esc (press **Esc** to exit test mode).
- **Reserved keys** — Escape, Tab, F1–F12 and modifier keys belong to the system and cannot be bound.
- Apps built with `gizlet/device-input` pick up your profile''s mapping on their next launch; other apps keep their own keys.

# Updates, Gizlet Site, Flash and Logs

- **Updates** — Checks at startup, every two minutes, and on request for signed Launcher updates, cached Gizlet OS images for each handheld, and Store updates for your installed apps.
- **Flash** — Write or update a handheld SD card using a cached OS image (works offline once downloaded) or a local `.img`/`.img.gz` file. See [Install the Gizlet desktop app](/blog/flash-gizlet-os-r36s).
- **Settings → Gizlet Site** — Pick your region or official mirror (`gizlet.io` or a regional mirror such as `gizlet.cc`) once for the Store, Launcher updates and OS images.
- **Logs** — Review and copy recent diagnostics, including card-writing logs, and open the GitHub issue form directly if you run into a problem.', 'en', 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31', 'users', ARRAY['desktop','macos','windows','manual']::text[], 'markdown',
      1, 'desktop-launcher', '', '', '',
      'en', 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31', 'users', ARRAY['desktop','macos','windows','manual']::text[], 'markdown',
      to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603934000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      7, 'handhelds', 'Which handhelds run Gizlet OS, and how to vote for yours', 'Supported handhelds across the RK3326 (R36 family), Allwinner H700 (Anbernic RG XX) and Allwinner A133P (TRIMUI Brick Pro) Gizlet OS images, plus how to vote for upcoming ports on gizlet.io/install.', 'Before buying a handheld or writing a system card, check the [Install page](/install). It shows every handheld Gizlet OS boots today, ports currently in development, and the catalog where you can vote for what comes next.

# Supported handhelds today

Gizlet OS ships three SoC card images covering **15 handhelds** (selectable by image deck on [gizlet.io/install](/install)):

- **R36 family (`rockchip/rk3326`)** — **R36S** (Original Panel 0, V30, V12, V20 and G80C / G80CA boards, auto-detected at boot), **R36MAX2** (1024×768, auto-detected), and **Kinhank K36** (manual Start board selection).
- **Anbernic RG XX family (`allwinner/h700` & `allwinner/h700-lpddr3`)** — **RG40XX H** (hardware verified), **RG40XX V**, **RG35XX Pro**, **RG35XX Plus**, **RG35XX H**, **RG35XX SP**, **RG35XX 2024**, **RG CubeXX**, **RG34XX**, **RG34XX SP**, and **RG28XX**. Pick your model under Start board when writing the card; use the LPDDR3 image on newer 2025/2026 RAM revisions if the standard LPDDR4 image does not boot.
- **TRIMUI Brick Pro (`allwinner/a133`)** — **TRIMUI Brick Pro (TG4040)** with automatic detection across six 1024×768 DSI panels and open-source PowerVR graphics (internal eMMC stays read-only; onboard XR829 Wi-Fi/BT requires a USB adapter for now).

Always keep your stock TF1 card as a backup and flash onto a spare microSD card with the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).

# Handhelds in development and open for voting

Below the supported handhelds on [gizlet.io/install](/install), you will see:

- **In development** — Ports actively being worked on, with an estimated release date when one is set.
- **Catalog & voting** — Over 600 handhelds, searchable by model name, maker, or chip (for example `RK3326`, `RK3566`, `H700`, or `A133P`), including popular targets such as R35S, R36H, K36, RG351/353/35XX series, RGB30, TRIMUI Brick Pro, and TRIMUI Brick Hammer Pro U.

# How to vote for a handheld

1. Sign in to your Gizlet account on [gizlet.io](/account).
2. Open [gizlet.io/install](/install) and search for the handheld you own.
3. Click **I want it** on the handheld''s card or page. Each account gets one vote per handheld, and you can toggle it off again anytime.

Votes directly help prioritize which board and display driver gets ported next.

# Track your votes

Open **Account → Handhelds** (`/account#handhelds`) to see every handheld you have voted for as cards, alongside your signed-in Gizlet OS devices. When a handheld moves into development or becomes supported, you can follow the update in [News & releases](/blog/news).', 'en', 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b', 'users', ARRAY['handhelds','r36s','r36max2','install']::text[], 'markdown',
      2, 'handhelds', '', '', '',
      'en', 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b', 'users', ARRAY['handhelds','r36s','r36max2','install']::text[], 'markdown',
      to_timestamp(1797603924000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603924000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      8, 'device-sign-in', 'Device sign-in: connect your handheld to your Gizlet account', 'How to link a Gizlet OS handheld to your gizlet.io account with a short code on gizlet.io/device, manage connected handhelds, and unlock Fame and AI.', 'Browsing the Store and installing apps on a handheld never requires an account. Signing your handheld in is optional, and one Gizlet account covers the entire handheld (every profile on it).

# What signing in unlocks

- **Fame for your downloads** — Downloads from the handheld Store count toward your seasonal [Fame](/blog/earn-fame), including downloads that handheld made during the 30 days before you signed in.
- **Built-in AI for apps** — Once you connect [OpenRouter](/blog/openrouter) in your web account and flip the AI switch on the handheld, apps can use chat, speech and transcription without pasting API keys on the handheld.
- **Account-linked features** — Connected handhelds appear in your account dashboard, and future cloud sync builds on this same sign-in.

# How to connect a handheld

1. On your handheld, open **Settings → Gizlet Account** and choose **Sign in**. (Kids mode hides Settings, so a child cannot change the account.)
2. The handheld displays a short web address (`gizlet.io/device`, or your active official mirror) and a one-time **code**.
3. On your phone or computer, sign in to gizlet.io and open [gizlet.io/device](/device) (**Connect a device**).
4. Enter the code shown on the handheld and click **Allow**.

Within a few seconds, the handheld confirms the sign-in and stores its device session securely (readable only by root). You never type your Gizlet password on the handheld.

# Manage signed-in handhelds on the website

Open **Account → Handhelds** (`/account#handhelds`) to see every handheld currently signed in to your account. Each device reports its hostname, model and Launcher version (the same details shown under **Settings → System** on the handheld), updating automatically whenever the hostname changes or the Store checks in.

- **Revoke a handheld remotely** — If you sell, lend or reset a handheld, sign it out from **Account → Handhelds**. The session stops working on gizlet.io immediately, and the handheld forgets it the next time the Launcher starts or opens the Store online.
- **Sign out on the handheld** — Open **Settings → Gizlet Account** and choose **Sign Out**. The handheld clears its local session right away and ends it on gizlet.io as soon as it is online.

A handheld session does not expire on a timer—it stays active until you sign out from the handheld, revoke it from your account page, or delete your account.', 'en', '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74', 'users', ARRAY['account','device','fame','manual']::text[], 'markdown',
      1, 'device-sign-in', '', '', '',
      'en', '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74', 'users', ARRAY['account','device','fame','manual']::text[], 'markdown',
      to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603914000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      9, 'openrouter', 'Connect OpenRouter to use AI in Gizlet apps', 'Link your OpenRouter account on gizlet.io, turn on built-in AI on your handheld, test it for free with gizlet/test, and unlink anytime.', 'Gizlet apps on your handheld can offer chat, text-to-speech and voice transcription without asking you to type API keys on a tiny screen. Instead, you connect your **OpenRouter** account once on gizlet.io, and your signed-in handheld forwards requests billed directly to your OpenRouter credits.

# 1. Connect OpenRouter on gizlet.io

1. Sign in to gizlet.io and open **Account → Profile** (`/account#profile`).
2. Under **OpenRouter**, click **Connect OpenRouter**.
3. Sign in to OpenRouter and approve Gizlet. You are redirected back to your Gizlet profile, where the status changes to **Connected**.

Gizlet stores the issued OpenRouter key encrypted with AES-256-GCM on its server—neither handheld apps nor your browser ever see the raw key. All usage is billed straight to your own OpenRouter balance; Gizlet adds no separate subscription.

# 2. Turn AI on for your handheld

1. Make sure your handheld is linked to the same Gizlet account via [device sign-in](/blog/device-sign-in).
2. On the handheld, open **Settings → Gizlet Account**.
3. Turn on **Allow Apps to Use AI** (it is off by default and applies to all profiles on the handheld).
4. Choose **Test Chat and Speech** to send a test request through the local gateway (`http://127.0.0.1:8766/v1`) using the built-in `gizlet/test` model and verify audio playback on the speaker.

The `gizlet/test` model returns fixed replies and a short chime for free, even before OpenRouter is connected, so you can verify your handheld''s network and audio path without spending credits.

# Privacy, billing and unlinking

- **Local-only gateway** — On the handheld, the AI gateway listens only on `127.0.0.1:8766` and rejects requests from web pages, so other devices on your Wi-Fi or websites cannot spend your credits.
- **Unlink anytime** — Click **Unlink** under **Account → Profile → OpenRouter** to delete the stored key immediately and stop all AI calls from every signed-in device. You can also revoke the key directly in your OpenRouter dashboard.
- **Pause on one handheld** — Turn off **Allow Apps to Use AI** in the handheld''s Settings without unlinking OpenRouter from your account.

If you are building an app that calls the AI API, see the developer [runtime contract](/blog/agent-runtime) or explore the interactive Swagger UI at `/api/v1/ai/docs`.', 'en', '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16', 'users', ARRAY['account','openrouter','ai','manual']::text[], 'markdown',
      1, 'openrouter', '', '', '',
      'en', '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16', 'users', ARRAY['account','openrouter','ai','manual']::text[], 'markdown',
      to_timestamp(1797603904000 / 1000.0), to_timestamp(1797603904000 / 1000.0), to_timestamp(1797603904000 / 1000.0), to_timestamp(1797603904000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      10, 'follow-gizlet', 'Stay up to date: Blog, RSS, community and service status', 'Where to find Gizlet release news, subscribe to per-section RSS feeds, join the community channels, check mirror uptime, and feed docs to AI agents.', 'Everything happening across Gizlet—new OS releases, newly supported handhelds, guides, and service uptime—has a clear place on gizlet.io so you do not have to hunt through chat logs.

# Four Blog sections

Open [gizlet.io/blog](/blog) for an overview, or jump straight to the section you care about:

- **[News & releases](/blog/news)** — Announcements, new handheld support, feature launches and releases in timeline order.
- **[For users](/blog/users)** — Manuals for the desktop app, gizlet.io website and handheld Launcher, plus [Fame](/blog/earn-fame).
- **[For developers](/blog/developers)** — Guides for designing, building and publishing games and apps to the Gizlet Store.
- **[For agents](/blog/agents)** — Technical reference knowledge base written for AI coding agents (and readable by humans).

On any section page, click a `#tag` pill to narrow down the list; click it again to clear the filter.

# RSS feeds

Follow updates in any RSS reader without needing an account:

- **All posts:** `/blog/feed.xml`
- **One section only:** `/blog/feed.xml?category=news`, `/blog/feed.xml?category=users`, `/blog/feed.xml?category=developers`, or `/blog/feed.xml?category=agents`

Every section page also advertises its own feed in the HTML `<head>`, so pasting a section URL into most feed readers automatically picks up that section''s feed.

# Markdown and `/llms.txt` for AI agents

Every blog post is also served as clean plain Markdown by appending `.md` to its URL (for example `/blog/skill-for-agents.md`), with YAML front matter and full absolute links. If you want an AI coding assistant to discover all Gizlet guides at once, point it at [`/llms.txt`](/llms.txt).

# Community links and contributor leaderboards

The top bar on every gizlet.io page links to the official community spaces—**Discord**, **QQ group**, **X**, **GitHub**, **YouTube** and **TikTok**. Clicking Discord, X or GitHub also opens that platform''s **contributor leaderboard**, ranked by seasonal [Fame](/blog/earn-fame), alongside the official community link at position **0**.

# Checking service status

If the Store, downloads or sign-in feel slow or unreachable, check **[status.gizlet.io](https://status.gizlet.io)** (also reachable from `/status` or the **Status** link in the site footer). It probes both `gizlet.io` and the `gizlet.cc` mirror every 10 minutes from Mainland China, Japan and the United States and charts the last 24 hours.', 'en', '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993', 'users', ARRAY['blog','rss','community','status','manual']::text[], 'markdown',
      1, 'follow-gizlet', '', '', '',
      'en', '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993', 'users', ARRAY['blog','rss','community','status','manual']::text[], 'markdown',
      to_timestamp(1797603894000 / 1000.0), to_timestamp(1797603894000 / 1000.0), to_timestamp(1797603894000 / 1000.0), to_timestamp(1797603894000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      11, 'how-gizlet-works', 'How Gizlet works: from GitHub repository to handheld', 'A complete picture of how a gizlet travels from gizlet.toml and GitHub Releases through gizlet.io''s automated checks and R2 mirror onto handhelds, desktops and the browser.', 'A gizlet does not live in a closed portal—its source of truth is your own GitHub repository. Understanding how the pieces connect makes building, debugging and publishing much easier.

# The five steps from code to player

```
GitHub repo (gizlet.toml + code)
  → GitHub Actions (build .gzl packages + GitHub Release)
  → OIDC notify POST https://gizlet.io/api/v1/publish
  → gizlet.io queue (stream packages to R2 + verify manifest & CHECKSUMS)
  → Launchers (Gizlet OS, macOS, Windows) & Web player (gizlet.io/play/...)
```

1. **Your repository describes the gizlet.** A single file at the repo root, `gizlet.toml`, declares the reverse-DNS `id`, `name`, `version`, `kind` (`app` or `service`), listing art, localized text, and each target package (`[[packages]]`). See the [gizlet.toml field reference](/blog/agent-gizlet-toml) for every field and rule.
2. **CI builds `.gzl` packages and creates a GitHub Release.** A `.gzl` file is a plain ZIP containing your executable (or web bundle), a generated `manifest.json` at the root, and a `CHECKSUMS` file listing the SHA-256 of every other file. Package filenames follow `<id>-<version>-<target>-<tier>.gzl`.
3. **CI notifies gizlet.io via GitHub Actions OIDC.** Using `store-channels.yml`, your workflow sends an OIDC-signed `POST /api/v1/publish` request—no static Store API key is needed.
4. **gizlet.io mirrors and checks every package.** A background queue reads `gizlet.toml` at the release tag, streams each `.gzl` from GitHub into Cloudflare R2, computes its size and SHA-256, validates `manifest.json`, `CHECKSUMS`, entry executable format, and limits, and marks the release `ready` or `failed`.
5. **Players install or play anywhere.** Launchers on Gizlet OS, macOS and Windows query the Store API (through `gizlet.io` or an official regional mirror like `gizlet.cc`) and download the matching target package from R2. If the release includes a `wasm32-unknown-emscripten` web package, anyone can also play right inside `gizlet.io/play/github.com/<owner>/<repo>`.

# Two release channels, one workflow

Every gizlet automatically has two channels driven by the release tag''s version:

- **Dev (`v<version>-dev.<run>`)** — Published on every push to `main` as a GitHub pre-release. Once a newer dev release becomes `ready`, older dev releases are pruned automatically.
- **Stable (`v<version>`)** — Published when you push a matching `v<version>` tag on `main`. Stable releases are never deleted, and devices follow Stable by default.

# How visibility works

Passing checks immediately makes a release installable by direct link (`gizlet.io/github.com/<owner>/<repo>` or a Short ID) and opens its web page. Passing with zero warnings lets it appear in [Explore](/explore), where players can try it, like it and leave comments. Listing in the handheld Store''s featured and search lists is an editorial step informed by that community feedback. Setting `publish = false` in `gizlet.toml` keeps helper packages out of all public lists while keeping direct installs and updates working.

# Next steps

- Pick a stack in [Choosing a stack: Rust + raylib, Flutter, or porting](/blog/choose-a-stack).
- Or let an AI coding assistant scaffold and publish your first project with [Your first Gizlet in one sentence](/blog/your-first-gizlet-in-one-sentence).
- When you are ready to ship, follow [Publishing to the Gizlet Store](/blog/publish-to-store).', 'en', 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51', 'developers', ARRAY['architecture','store','getting-started']::text[], 'markdown',
      1, 'how-gizlet-works', '', '', '',
      'en', 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51', 'developers', ARRAY['architecture','store','getting-started']::text[], 'markdown',
      to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      12, 'choose-a-stack', 'Choosing a stack: Rust + raylib, Flutter, or porting', 'Which stack to pick for a Gizlet game, controller-first app, background service, or Linux port—with real example repositories and the standard scripts/dev.sh workflow.', 'Gizlet OS runs native arm64 Linux programs over DRM/KMS and OpenGL ES 3.0. Choosing a stack that fits the RK3326 handheld''s hardware (1.5 GHz quad Cortex-A35, Mali-G31 MP2, 1 GB RAM) saves weeks of fighting performance or packaging later.

# 1. Rust + raylib (Recommended for games & lightweight native apps)

This is the primary, best-tested path on Gizlet OS—and the stack the handheld Launcher itself uses.

- **Best for:** 2D games, lightweight 3D games, controller-first tools, and service settings screens.
- **Why it fits:** Gizlet OS Runtime 1 ships `libraylib.so.600`, glibc, Mesa (Panfrost) and shared Gizlet Sans fonts, so your `.gzl` stays tiny. Pairing it with [gizlet/rayui](https://github.com/gizlet/rayui) gives you Launcher-grade focus navigation, dark/light tokens, and UI sounds, while [gizlet/device-input](https://github.com/gizlet/device-input) handles evdev, A/B swap, desktop remapping and browser play with one rule set.
- **Same code across platforms:** Targets Gizlet OS (`aarch64-unknown-linux-gnu`), macOS (Apple Silicon & Intel), Windows x64, and browser (`wasm32-unknown-emscripten`).
- **Real examples:** [gizlet/overeaten](https://github.com/gizlet/overeaten) (3D + web + desktop), [gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery) (minimal rayui app), [li3g/little-prince](https://github.com/li3g/little-prince) (3D + storybook).
- **Performance guardrails:** Read the [Rust + raylib handheld performance reference](/blog/agent-raylib-performance) before drawing complex UI or 3D scenes.

# 2. Flutter + `flutter_gizlet` (Rich UI & media apps)

- **Best for:** Content-rich controller apps, media players, or bringing an existing Flutter app to Gizlet OS.
- **How it runs:** Packages your Flutter app with a `flutter-pi` DRM/KMS runner via [gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet). The runner maps the D-pad to arrow keys, A to Enter and B to Escape (with A/B swap already applied—do not swap again).
- **Important caveats today:** The runner in `flutter_gizlet` 0.1.0 needs the gamepad-input patch (and media patch for GStreamer `video_player`) shown in [gizlet/live](https://github.com/gizlet/live), and builds on an ARM64 Linux CI runner. Keep `version` in `gizlet.toml` at three numbers (`X.Y.Z`).

# 3. C / C++ / Go ports and Bun scripts

- **Engine and open-source ports:** Native C/C++ games or emulators can bundle their own Debian snapshot runtime or link Runtime 1. See [gizlet/supertux](https://github.com/gizlet/supertux) (Bazel port) or [gizlet/browser](https://github.com/gizlet/browser). Note that heavy engines like Godot 4 run around 0.8–1.5 FPS on RK3326 (see the archived `gizlet/tanks-of-freedom-ii` benchmark) and are not viable for 30–60 FPS games.
- **Background services (`kind = "service"`):** Go or Rust static/dynamic binaries work well for systemd services (see [gizlet/tailscale](https://github.com/gizlet/tailscale)), paired with a small Rust + raylib full-screen `settings` binary.
- **Scripts:** Gizlet OS rootfs includes Bun at `/usr/bin/bun`, which works cleanly for lightweight CLI helpers and glue scripts.

# One standard command entry point: `scripts/dev.sh`

Whichever stack you choose, put a thin `scripts/dev.sh` adapter in your repo so both humans and CI call the same four commands:

```sh
./scripts/dev.sh run        # Desktop prototype with keyboard & controller
./scripts/dev.sh build      # Local build using committed lockfiles
./scripts/dev.sh test       # Automated tests without a physical handheld
./scripts/dev.sh package    # Build .gzl packages into dist/
```

In CI, `gizlet/.github/.github/actions/version@latest` writes the release version into `gizlet.toml` right after checkout, so `scripts/dev.sh package` should always read `version` from `gizlet.toml` without hard-coding suffixes.

Next: plan your gameplay and screen flow in [Designing games and apps for retro handhelds](/blog/handheld-game-design), or check the full [Gizlet repository map](/blog/agent-repo-map).', 'en', '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2', 'developers', ARRAY['rust','raylib','flutter','getting-started']::text[], 'markdown',
      1, 'choose-a-stack', '', '', '',
      'en', '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2', 'developers', ARRAY['rust','raylib','flutter','getting-started']::text[], 'markdown',
      to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603934000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      13, 'handheld-game-design', 'Designing games and apps for retro handhelds', 'What plays well on a 4:3 pocket screen with physical buttons: short loops, meaningful variation, legible controller UI, narrative flow, and three-layer Store cartridge art.', 'A retro handheld sits in a pocket and gets pulled out for five minutes on a train or twenty minutes on the couch. Designing around a **640×480 (or 1024×768) 4:3 screen** and **physical buttons**—rather than shrinking a desktop mouse interface—makes the difference between something people open once and something they star on Home.

# Start with one playable slice

Write a brief short enough to keep open while coding: who it is for, when they play, the core decision, and the smallest playable slice to finish first.

- **Complete one loop end to end** — Action → feedback → consequence → win or loss → fast restart. Before adding ten levels or an inventory screen, verify that a player understands the goal in ten seconds, sees why they won or lost, and can press **A** to try again right away.
- **Fit the session length** — Aim for rounds of 1–5 minutes with natural stopping points. Save progress cleanly on **SIGTERM**, because pressing **Home (Fn)** exits your app back to the Launcher.

# Variation that creates decisions

Randomness feels good when it changes what the player decides, not when it produces unfair dead ends.

- **Meaningful variation** — Rotating room layouts, shifting hazard schedules, a seed-controlled draft, or daily rules that change safe routes while keeping core rules consistent.
- **Guarantee playability** — Use constructive generation or explicit reachability checks so no level spawns unwinnable.
- **Keep a fixed seed option** — Separating gameplay randomness from cosmetic polish and supporting a fixed seed lets you reproduce bugs and test full runs automatically.

# Game feel and readable feedback

On a 3.5-inch screen, clarity beats fine detail:

- **Strong silhouettes and contrast** — Keep player, hazards and interactive objects readable at 640×480 without squinting.
- **Crisp audio and visual cues** — Match hit-stop, brief screen shake, flashes and short sound effects to important actions so success and failure register immediately.
- **Natural button mapping** — Keep the main action on **A**, cancel/back on **B**, secondary actions on **X/Y** and **L/R**, and pause on **Start**. Always route controls through `gizlet/device-input` so A/B swap, desktop remapping and the web player all work automatically.

# Controller-first apps and narrative

- **Apps** — Map one direct path from launch to the main task. Make initial focus unmistakable, ensure every control is reachable with D-pad + A/B, and design empty and offline states first.
- **Narrative** — Build one playable scene before writing a story bible. Give every choice immediate feedback, a state change, and either an ending or a clean rejoin point.

# Store cartridge art

Your gizlet''s Store card has three separate layers declared in `gizlet.toml`:

```toml
color = "#6C8CFF"
pattern = "store/pattern.png"
icon = "store/icon.png"
```

- **`color`** — Sets the cartridge shell color on shelves, on your Store page, and in the Launcher.
- **`icon`** — Square PNG, JPEG or WebP (at least 256×256), **full-bleed** with no pre-rounded transparent corners (the Store clips the label window).
- **`pattern`** (optional) — A seamless 512×512 PNG or WebP tile with transparency, repeated every 128 CSS px on the cartridge shell and 256 CSS px on the page header. Keep it faint and lightweight (a few tens of KB) so the title stays crisp.
- **`cover` & `screenshots`** — Use a 16:9 image (at least 1280×720) for `cover` key art, and up to eight real 4:3 captures at 1024×768 for `screenshots`.

Ready to build and ship? See [Publishing to the Gizlet Store](/blog/publish-to-store) and [Publish one Gizlet game to the web, desktop and handhelds](/blog/publish-a-playable-gizlet).', 'en', '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0', 'developers', ARRAY['design','games','store-art']::text[], 'markdown',
      2, 'handheld-game-design', '', '', '',
      'en', '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0', 'developers', ARRAY['design','games','store-art']::text[], 'markdown',
      to_timestamp(1797603924000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603924000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      14, 'publish-to-store', 'Publishing to the Gizlet Store', 'Step-by-step guide to preparing gizlet.toml, running check-project.py, wiring store-channels.yml CI, shipping dev and stable releases, and verifying your release on gizlet.io.', 'A gizlet reaches the Gizlet Store by one of two routes. Both share the Store''s channels, checks, downloads, mirrors, web player and install links; they differ in where releases come from and who numbers them. A gizlet keeps the route it starts on.

- **With GitHub:** the code lives on GitHub, and GitHub Actions publishes through OIDC. Once wired up, pushing to `main` publishes a dev release and pushing a `v<version>` tag publishes a stable release. It needs a GitHub account.
- **From your computer:** only a Gizlet account is needed. You build the packages on your computer and upload them to gizlet.io as a hosted gizlet, `gizlet.io/<owner>/<slug>`, and gizlet.io numbers the versions. See [Publish from your computer](/blog/publish-to-store#publish-from-your-computer) below.

Choose GitHub when the code is on GitHub and every push should publish. Choose your computer when you have no GitHub account or would rather not set up CI; you can still bind a GitHub repository later so that its pushes upload builds. An AI agent that publishes for you asks which route you want before the first release. Section 1 applies to both routes; sections 2 to 4 set up GitHub.

# 1. Prepare `gizlet.toml` and Store art

Make sure your repository root has a valid `gizlet.toml` with:

- Required metadata: reverse-DNS `id`, `name`, plain `version` (such as `0.1.0`, never with `-` or `+` suffixes), `category` (`game` or `app`), and `[[packages]]` entries for each target you build (ship Gizlet OS plus macOS and Windows packages whenever your app runs on desktop).
- Listing assets so your gizlet can appear in [Explore](/explore) without warnings: `description`, square `icon` (≥ 256×256), 16:9 `cover` (≥ 1280×720), `screenshots`, `controls`, and optional localized `[names]`, `[descriptions]` and `[about]`.
- For private repositories, install the [gizlet-bot GitHub App](https://github.com/apps/gizlet-bot) on that repository so the Store can mirror its releases.

Run the project checker from [gizlet/skill](https://github.com/gizlet/skill) before pushing and fix every error it reports:

```sh
python3 path/to/skill/skills/gizlet-dev/scripts/check-project.py .
```

# 2. Add the Store CI workflow

Copy the [Store CI template](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/assets/store-ci.yml) into `.github/workflows/store-ci.yml` and adapt its build job to your stack. Three rules matter most:

- **Run the version action right after checkout** in every packaging job: `uses: gizlet/.github/.github/actions/version@latest`. On PRs and `main` pushes it writes `<version>-dev.<run>` into the runner''s `gizlet.toml` without committing; on `v<version>` tags it keeps `<version>`. Your `./scripts/dev.sh package` step reads that version into `manifest.json` and the `.gzl` filenames.
- **Upload `.gzl` files at the root of the `gizlet-packages` artifact** and pass them into the shared reusable workflow `gizlet/.github/.github/workflows/store-channels.yml@latest`.
- **Grant the release job `contents: write` and `id-token: write`**, keep the template''s `concurrency` block, and do not add `paths` / `paths-ignore` filters to the `push` trigger.

Note that pushing a workflow file under `.github/workflows/` requires the `workflow` OAuth scope in `gh auth login`.

# 3. Ship dev and stable releases

- **Pull request** — Runs tests and packages `.gzl` files (`0.1.0-dev.<run>`) without publishing.
- **Push to `main`** — Creates a GitHub pre-release tagged `v0.1.0-dev.<run>`, indexes it on the Store''s **dev** channel, waits until status is `ready`, and deletes older `v*-dev.*` releases.
- **Stable release** — Tag the commit on `main` whose `gizlet.toml` matches `<version>` and push the tag:

```sh
git tag v0.1.0 <commit> && git push origin v0.1.0
```

Stable releases are never deleted. Right after shipping `v0.1.0`, open a PR that bumps `version` in `gizlet.toml` to `0.1.1` so future pushes to `main` publish `0.1.1-dev.N` (which sorts above `0.1.0` for Dev channel users).

# 4. Verify and troubleshoot

Confirm the release reached `ready` and resolves for your target and channel:

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/releases/v0.1.0''
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/install?target=aarch64-unknown-linux-gnu&tier=lite''
```

Open `https://gizlet.io/github.com/OWNER/REPO` to check the rendered listing, screenshots and any check warnings. If a run fails due to a transient error, rerun the latest workflow run on `main` (or run `gh workflow run store-ci.yml --ref v<version>` for a stable tag). If the built files were wrong, fix the code and push a new commit (for dev) or bump `version` and tag again (for stable).

# Publish from your computer {#publish-from-your-computer}

A hosted gizlet needs no GitHub repository and no CI. Prepare `gizlet.toml` and the Store art as in section 1, then:

1. **Create it.** Sign in to the publish console at [gizlet.io/publish](/publish), or on the Publish page of the macOS or Windows Launcher, and choose **New gizlet**. Its address is `gizlet.io/<your handle>/<slug>`; neither the address nor `gizlet.toml`''s `id` can change later. Add the line the console shows, `hosted = "gizlet.io/<handle>/<slug>"`, near the top of `gizlet.toml`.
2. **Build every package** that `[[packages]]` lists, for example with `./scripts/dev.sh package`.
3. **Upload a build.** Drop the project folder on the console; only files that differ from earlier builds are sent. Each upload is a development build, `v<next>-dev.<N>`, on the dev channel once its checks pass.
4. **Publish stable.** Choose **Publish stable** on a ready build. It becomes `v<next>`, unchanged but for the version in its manifest, and the next version moves to the next patch. Use **New version…** for a minor or major release.

gizlet.io numbers the versions, so leave `version` in `gizlet.toml` alone, and keeps the newest 2 stable and 2 development releases. Handhelds install hosted gizlets after updating to the newest Gizlet OS release, and the new macOS and Windows Launchers and the web player handle them too. For pushes to GitHub to upload builds as well, bind the repository on the console''s **GitHub repository** tab. AI agents do all of this with the Gizlet skill''s `gizlet-publish.py`, as [Hosted gizlets: publish from this computer without GitHub](/blog/agent-local-publish) describes.

For the exhaustive schema and error rules, see the [gizlet.toml reference](/blog/agent-gizlet-toml).', 'en', '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385', 'developers', ARRAY['release','ci','store']::text[], 'markdown',
      2, 'publish-to-store', '', '', '',
      'en', '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385', 'developers', ARRAY['release','ci','store']::text[], 'markdown',
      to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      15, 'agent-raylib-performance', 'Rust + raylib handheld performance reference (Mali-G31 / Panfrost)', 'Measured 60 FPS hardware budgets, raylib API traps, Panfrost sync and FBO rules, 3D optimization techniques, OS I/O spike fixes, and profiling triage for Gizlet OS handhelds (R36S / R36MAX2).', 'This reference answers how to hit and keep locked 60 FPS (≤ 16.67 ms/frame) in Rust + raylib (and `gizlet/rayui`) 2D and 3D apps on Gizlet OS RK3326 handhelds (R36S 640×480 and R36MAX2 1024×768).

# 1. Hardware envelope and dual-pipeline budgets

Both R36S and R36MAX2 run Rockchip RK3326 (4× Cortex-A35 @ 1.5 GHz), Mali-G31 MP2 GPU with the Panfrost OpenGL ES 3.0 driver, low-bandwidth DDR3, and direct KMS/DRM output (no compositor) via Gizlet OS Runtime 1.

- **2D dynamic `rlgl` vertex cliff:** **≤ 3,500 vertices/frame** (slope ≈ 4.5 µs/vertex; crossing ~3,700 vertices drops below 16.67 ms). Cutting total vertices and sync flushes beats cutting texture switches—on Mali-G31, 77 draw calls with 2,552 vertices holds 60.0 FPS while 34 draw calls with 10,692 vertices drops to 21.6 FPS.
- **3D static indexed VBO budget:** **≤ 22,000 triangles and ≤ 35 draw calls/frame** rendered into a **448×336** (4:3, 16-px aligned) opaque offscreen FBO (~0.4–0.5 ms per 1,000 tris; ~0.12–0.15 ms CPU per draw call).
- **KMS render batch:** Always configure `rlLoadRenderBatch(24, 4096)` on KMS. Raylib''s default 1-buffer batch stalls 30–86 ms on every mid-frame flush.
- **No MSAA:** Never enable `FLAG_MSAA_4X_HINT` on KMS (excessive bandwidth or context creation failure); use 2× SDF textures/shaders for antialiasing.

# 2. 2D geometry, overdraw and font baking traps

- **`DrawRectangleRounded` and multi-layer shadows (130–1,500 v/card → 8–60 v):** Expands corner triangle strips; 5-layer shadows reach ~1,500 v per card, and `RL_TRIANGLES` breaks `RL_QUADS` batching. Fix: prebake a 2× SDF `RoundedMask` (8 v) for fixed-size cards, or build a **128×128 RGBA8 4-quadrant `ShapeAtlas`** (64 KB: antialiased disc with 2×2 white center, 9-slice hollow 8-quad Gaussian shadow = 32 v, small radial glow, 5-point SDF star = 4 v) so all UI primitives share one `RL_QUADS` batch.
- **Modal occlusion culling & two-pass soft keyboards:** Drawing 45 keys alternating background/glyph triggers ~90 texture switches, and drawing obscured cards plus a full-screen scrim behind an opaque modal wastes ~540k pixels of overdraw. Draw all key backgrounds in pass 1, then glyphs grouped by font size in pass 2 (90 → 3 draws); skip fully occluded items behind settled opaque modals and draw the scrim as 4 border strips around the modal cutout.
- **`DrawLineEx`, `DrawSplineLinear` and round caps (6 v/seg, 294 v with caps):** `DrawLineEx` uses `RL_TRIANGLES` and adding `DrawCircleV` caps adds 2×144 v. Emit miter-clamped (`cos.max(0.4)`) 4-vertex `RL_QUADS` using the `ShapeAtlas` white texel, adding 4 v `ShapeAtlas` disc caps only when `thick >= 2.0 && thick_px >= 3.5`.
- **`DrawRing`, `DrawCircleV` and large radial glows:** `DrawCircleV` hard-codes 36 segments = 144 v/circle. Use a single-batch SDF ring shader (4 v/ring via `dFdx`/`dFdy`, skipping `r < 1.5`) for hollow rings, `ShapeAtlas` quads (4 v) for circles and glows with `r <= 200 px`, and an **untextured 16-segment `RL_QUADS` vertex-colored fan (64 v, zero texture fetches)** for large background glows (`r > 200 px`), because large textured quads saturate Mali-G31''s bilinear texture bandwidth.
- **`DrawRectangleRoundedLinesEx` `segments < 4` trap (`rshapes.c:1194`):** Passing `segments < 4` triggers automatic subdivision (`SMOOTH_CIRCLE_ERROR_RATE = 0.5`), exploding large corners to 12–20+ segments (400+ v/box). Always clamp `segments >= 4` (e.g. `((r_px * 0.25).ceil() as i32).clamp(4, 5)`).
- **Dot matrices, QR codes, icons and dense curves:** Prebake QR codes (`TEXTURE_FILTER_POINT`) and tiled dot backgrounds (power-of-two + `TEXTURE_WRAP_REPEAT`) to a single 4 v texture; simplify static dense curves once at load time with closed Ramer-Douglas-Peucker (tolerance 0.20–0.25 px, cutting 50%–95% of vertices).
- **Font atlas rebuild spikes (50–380 ms) and outlined text:** Changing font size during animations re-rasterizes the atlas every frame; encountering any unseeded CJK/Phosphor codepoint clears and rebuilds all font sizes. Call `seed_text()` with all known CJK and Phosphor codepoints at startup, animate score popups via `rlPushMatrix`/`rlScalef` instead of changing font size, quantize DPI to 0.1 steps (`1.6` at 1024×768 instead of rounding to `2.0`, saving 36% VRAM), and prebake heavy static/outlined titles and compact HUD strips (e.g. 640×56, never full-screen 1024×768 FBOs) converting premultiplied FBO alpha to straight alpha (CPU un-premultiply + 1 px bleed) to avoid dark fringes without extra blend flushes.

# 3. Panfrost sync stalls and offscreen FBO discipline

- **Golden rule: calling `glBufferSubData` on a VBO the GPU may still be reading causes a synchronous CPU stall (20–86 ms).**
- **2D dynamic batches:** Use `rlLoadRenderBatch(24, 4096)` on KMS, deduplicate consecutive identical `BeginScissorMode` regions (20–30 flushes → 1), and reuse cached layout when `!changed`.
- **3D repeated props:** Never CPU-batch with per-frame `UpdateMeshBuffer` (adds 6–9 ms CPU on Cortex-A35 plus Panfrost sync). Keep static Mesh VBOs immutable and batch via uniform arrays (e.g. 32 transform/color slots) + `gl_InstanceID` + `rlDrawVertexArrayElementsInstanced`.
- **CPU skeletal skinning VBOs:** Under Runtime 1''s 8-buffer GBM queue (2–3 frames in flight), double buffering (`[Mesh; 2]`) still hits sync stalls. Use a **4-slot ring buffer (`[Mesh; 4]`)**, deduplicate unindexed GLB vertices at load time, and reuse pose scratch buffers.
- **Offscreen FBO rule: complete ALL `BeginTextureMode()` passes BEFORE `BeginDrawing()`.** Switching to an offscreen FBO mid-frame (for 3D, bloom, carousel cards, or mini-planets) forces the Panfrost tile-based renderer to flush and reload the partial main framebuffer to DDR (`N` mid-frame FBOs = `N + 1` passes).
- **Main pass & FBO best practices:** Always call `ClearBackground()` on the main pass (avoids DDR tile reload on TBR); blit the 448×336 3D FBO to 1024×768 with `rlDisableColorBlend()`; reuse a frozen FBO on static pause/result overlays (0 draws, 0 tris); cap spinning mini-3D thumbnail FBOs at 1× resolution (`<= 224 px`) staggered at 15 Hz (at most 1 redrawn per frame).

# 4. 3D mesh, skinning and shader optimization

- **Bypass `DrawMesh()`:** `ffi::DrawMesh` recomputes `MatrixInvert`, binds 12 material slots, and calls `glUseProgram(0)` / `glBindVertexArray(0)` every draw (6–8 ms CPU for 40–75 draws). Wrap direct `rlgl` calls in a lightweight scope that caches bound shader, VAO and texture slot 0, updating only the model matrix and changed uniforms.
- **Per-vertex lighting + FP16 fragment shaders:** Move two-tone cel lighting, sky fill, bounded point lights and rim lighting to the vertex shader so fragments do only texture lookup × color. Use `precision mediump float;` in GLES fragment shaders for 2× Mali-G31 FP16 ALU throughput (keep `highp` in vertex shaders and UVs; guard WebGL 1 with `#ifdef GL_FRAGMENT_PRECISION_HIGH`). **FP16 overflow trap (max 65,504):** never pass distant sentinel positions like `(0, 1000, 0)` into `length()` for disabled lights (`1000^2` overflows to Inf/NaN); short-circuit with `if (lampCol.r > 0.0)`.
- **Geometry & draw-call reduction:** Run feature-preserving shortest-edge collapse at load time on handhelds (preserving UV seams, vertex colors, bone groups, boundaries and winding; `min_nrm_dot = 0.80`, `max_edge = 5.5%` cuts character tris 55–62%); group distant spherical/terrain patches into coarse SuperGroups; reduce foliage density while widening blades 1.25×; add a 1-bone skinning fast path, skip skinning for distant NPCs, and stagger off-focus updates at 30 Hz.

# 5. Gizlet OS, I/O spikes and GLES 3.0 lifecycle

- **Multi-backend shader headers:** Select by `rlGetVersion()`—desktop GL 3.3 (`#version 330`), Runtime 1 GLES 3.0 (`#version 300 es` + `precision highp float;`), WebGL 1 (`#version 100`, non-instanced fallback).
- **Deferred GPU init & clean shutdown:** Create all GPU atlases/FBOs/shaders only after `IsWindowReady()` so headless `cargo test` passes. On exit, follow strict order to prevent `SIGABRT`: `drop(app)` → unload custom textures/FBOs → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()`. Only unload custom shaders when `id != 0 && id != rlGetShaderIdDefault()`.
- **evdev 2 s hotplug spike (35–60 ms):** Cache `/dev/input` mtime and ignored nodes (built into `gizlet/device-input` > v1.4.1).
- **`power_supply` / `thermal` sysfs I2C stalls (30–40 ms):** Move battery/temperature/perf reads to a background thread with initial preload and `Condvar` shutdown.
- **ALSA `InitAudioDevice` (~85 ms) / `CloseAudioDevice` (~10 ms):** Run audio init/play/idle-close on a dedicated background thread on native targets (check `IsAudioDeviceReady()` first).
- **`rayui` / `device-input` responsibility split:** `gizlet/rayui` > v0.4.0 includes `ShapeAtlas`, 24-buffer KMS batch, scissor dedup, layout reuse, pre-frame Carousel FBO caching, modal occlusion + two-pass keyboard, async battery, background audio, and `RAYUI_PROFILE=1`. Applications must still pre-seed CJK/Phosphor glyphs via `seed_text()`, keep animated font sizes fixed, and respect vertex budgets.
- **Never run handheld binaries bare:** Runtime 1 bundles Mesa/Panfrost/GBM/raylib in SquashFS; bare execution fails with `Failed to create GBM device`. Always invoke `/data/device/runtime/1/bin/gizlet-run <path-to-binary> </dev/null` (pass the executable path, not a directory; always redirect `</dev/null` over SSH so raylib''s DRM backend does not read keyboard bytes from stdin; never enable `PAN_MESA_DEBUG=trace` on device).

# 6. Profiling triage and benchmark reference (R36MAX2, 5 apps / 64 scenes)

Measure steady-state `work` (`ctrl` / `lay` / `draw`), `frame avg` (including `EndDrawing()`), and `worst` on hardware:

- **Light CPU / heavy frame (`work < 10 ms`, `frame > 17 ms`):** GPU vertex, triangle or fill-rate bound. Check 2D vertices (> ~3,700), large alpha overdraw, modal overdraw, or 3D > 22k tris / missing 448×336 FBO.
- **Heavy CPU (`work ≈ frame`, 20–120 ms):** Panfrost sync stall or per-frame recomputation. Check 24-buffer batch, scissor dedup, `UpdateMeshBuffer`, mid-frame `BeginTextureMode`, or `DrawMesh`.
- **60 FPS average with 35–245 ms `worst` spikes:** Check 2 s/5 s `ctrl` spikes (evdev / sysfs), 85 ms first-input / 8 s `lay` spikes (audio), or 35–245 ms page-switch spikes (unseeded font rebuild / lazy FBO bake).
- **Acceptance gate:** Visual screenshot comparison at 1024×768 with handheld LOD enabled first (zero cracks, dark halos or misalignment), then steady-state on R36MAX2 at `avg <= 16.8 ms`, `worst <= 18 ms`, zero periodic spikes.

Verified results on R36MAX2 (1024×768, 1 ns hrtimer kernel + 8-buffer Runtime 1):

- **fInk (10 2D vector scenes):** 16.0–41.1 FPS → **60.0 FPS** across all 10 scenes (up to 3.74×; QR `share` 62.3 → 16.68 ms, 44-key `name` 59.8 → 16.67 ms).
- **Lean Workshop (12 2D scenes):** 11.3–35.7 FPS → **60.0 FPS** across all 12 scenes (`worst <= 17.40 ms`; `journey` 88.3 → 16.66 ms, `map` 62× `DrawCircleV` 51.6 → 16.67 ms).
- **rayui gallery (14 UI scenes):** 8.1–18.3 FPS → **60.0 FPS** across all 14 scenes (`worst <= 17.14 ms`; `dialog` 123.1 → 16.66 ms, 7.39×; 3D `shelf-turn` 75.9 → 16.66 ms).
- **Overeaten (16 3D+2D scenes):** 20.6–43.2 FPS → **58.1–60.0 FPS** across all 16 scenes (`room-4` 67k → 22k tris, 59 → 28 draws, 48.6 → 16.8 ms, 2.90×).
- **The Little Prince (12 3D+storybook scenes):** 9.6–43.0 FPS → **58.8–60.0 FPS** across all 12 scenes (`starmap` 104.0 → 16.7 ms, 6.25×; `title` 98 → 17 draws, 41.0 → 16.7 ms).

## Source files

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)', 'en', '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80', 'agents', ARRAY['raylib','rust','performance','mali-g31','agents']::text[], 'markdown',
      1, 'agent-raylib-performance', '', '', '',
      'en', '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80', 'agents', ARRAY['raylib','rust','performance','mali-g31','agents']::text[], 'markdown',
      to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), to_timestamp(1797603944000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      16, 'agent-runtime', 'Gizlet app and service runtime contract', 'Exact paths, environment variables, Runtime 1 libraries, input resolution, power leases, printing, local AI gateway, shutdown signals, and web player sandbox rules.', 'This reference answers what environment, filesystem paths, libraries, local services and lifecycle signals a Gizlet app or background service receives when launched on Gizlet OS, desktop Launchers, or the gizlet.io web player.

# 1. Foreground app environment (Gizlet OS)

Installed app packages live under `/data/device/packages/apps/<id>/` (shared by all profiles, treat as read-only). Each profile''s writable save directory lives at `/run/gizlet/profile/apps/<id>/` (survives updates and uninstalls).

When launched, the working directory is the package folder and these environment variables are set:

- **`GIZLET_APP_ID`** — Reverse-DNS package ID (e.g. `io.gizlet.overeaten`).
- **`GIZLET_APP_DIR`** — Installed package root directory (same as `cwd`).
- **`GIZLET_SAVE_DIR`** — Current profile''s writable save/data directory. Store all persistent user state here.
- **`GIZLET_LANG`** — Active profile language (`zh-CN`, `en`, etc.).
- **`GIZLET_SWAP_AB`** — `1` when A/B buttons are swapped, `0` otherwise.
- **`GIZLET_INPUT_CONFIG`** — Set by desktop Launchers (and optionally on Gizlet OS) pointing to the current profile''s `input.json` (version 1 schema from `gizlet/device-input`).

Dynamically linked executables run automatically through `/data/device/runtime/1/bin/gizlet-run`, providing Runtime 1''s glibc, Mesa 25.0 (Panfrost / llvmpipe), libdrm, OpenGL ES 3.0, `libraylib.so.600` (link with `-l:libraylib.so.600`), PDFium, and shared `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf` fonts. Static executables and scripts (e.g. `#!/usr/bin/bun`) run directly.

# 2. Exit signals and Home button

- Pressing **Home (Fn)** on a handheld closes the foreground app (or a service''s settings app) and returns to the Launcher.
- `gizlet run` sends **`SIGTERM`**, waits **3 seconds**, then sends **`SIGKILL`**. Save progress promptly on `SIGTERM`.
- **Select** and **Start** belong to the app—never reserve them for Launcher exit.

# 3. Input resolution

- Native Rust/C apps should use [gizlet/device-input](https://github.com/gizlet/device-input) (`gizlet-device-input` crate or C ABI), which resolves `GIZLET_INPUT_CONFIG`, `GIZLET_SWAP_AB`, evdev and desktop keys with one spec.
- Engine ports and shell launchers can query `/usr/bin/gizlet input resolve --json` or `--sh` (`eval "$(gizlet input resolve --sh)"`) to get `GIZLET_SWAP_AB_RESOLVED`, `GIZLET_GAMEPAD_<BUTTON>`, `GIZLET_KEYBOARD_<TARGET>`, and `GIZLET_DEADZONE_LEFT/RIGHT`.
- **Reserved desktop keys** (cannot be bound): Escape, Tab, F1–F12, and modifier keys.

# 4. Background services (`kind = "service"`)

Services are installed under `/data/device/packages/services/<id>/`, run by systemd as `root` with no display via `gizlet service exec <id>`, and require a full-screen `settings` binary (Gizlet OS v0.4.30+).

- **`GIZLET_SERVICE_ID`** — Service ID.
- **`GIZLET_SERVICE_DIR`** — Package folder (also `cwd`, treat as read-only).
- **`GIZLET_STATE_DIR`** (and `HOME`) — `/run/gizlet/profile/services/<id>` (mode `0700`, per profile, persists across updates and uninstalls).
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>` (mode `0700`, cleared on every start; keep sockets/PID files here).
- **Lifecycle:** Stay in foreground; logs on stdout/stderr go to journal (`gizlet service logs ID`). Crash restarts after 2 s (up to 5/min); exit 0 stops cleanly. Stop/update/uninstall sends `SIGTERM`, then `SIGKILL` after **15 seconds**. A new update that exits or fails within 3 s rolls back automatically.
- **Settings program:** Receives all four `GIZLET_SERVICE_*` / `STATE_DIR` / `RUNTIME_DIR` variables plus `GIZLET_LANG` and `GIZLET_SWAP_AB`, runs full-screen at the screen''s own size (640×480 on the R36S, 1024×768 on the R36MAX2), laying out from it, with gamepad input, and exits on Home (Fn).

# 5. Power leases (`/run/gizlet/power.sock`)

Apps playing video or audio without button input can connect to Unix socket `/run/gizlet/power.sock` (any user) and send one line per request; closing the socket releases the lease automatically:

- `awake` — Keeps screen on and blocks idle dimming/sleep; Power button still sleeps.
- `screen off` — Turns backlight off without sleeping; inputs still reach the app, and Power key sends the line `power` to the app instead of sleeping.
- `screen on` — Restores backlight while keeping `power` key delivery (send `awake` to return Power key to the OS).
- `release` — Releases the lease so normal idle timers resume.
- `sleep` — Sleeps immediately.
- At 3% battery while discharging, `gizlet-power` sends `battery-low` and revokes all leases.

# 6. Network printing (`gizlet print`)

Apps submit PDFs (up to 64 MB) to the profile''s default IPP Everywhere / AirPrint printer via CLI:

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 7. Built-in local AI gateway (`http://127.0.0.1:8766/v1`)

Point any OpenAI SDK at `baseURL: "http://127.0.0.1:8766/v1"` with any non-empty `apiKey` (e.g. `"gizlet"`). Supported endpoints: `GET /v1/models`, `POST /v1/chat/completions` (JSON or SSE `stream: true`), `GET /v1/audio/voices?model=...`, `POST /v1/audio/speech`, `POST /v1/audio/transcriptions` (request body ≤ 1 MiB, audio upload ≤ 26 MiB).

- Use model **`gizlet/test`** for free fixed test replies, voice `gizlet`, a WAV chime, and fixed transcription without OpenRouter credits.
- Error format: `{"error": {"type", "code", "message"}}` (`message` is already localized to the profile language). Key codes: `403 ai_disabled`, `401 account_required`, `401 account_expired`, `403 openrouter_unlinked`, `402 insufficient_credits`, `429 rate_limited`, `503 offline`, `502 upstream_error`, `413 request_too_large`, `403 forbidden_origin`.
- Requests carrying browser `Origin` or non-`none` `Sec-Fetch-Site` are rejected (`403 forbidden_origin`).

# 8. Web player sandbox (`wasm32-unknown-emscripten`)

- Served under `/play/github.com/<owner>/<repo>/<tag>/` in an iframe sandboxed **without `allow-same-origin`** (no cookies, `localStorage`, or IndexedDB).
- Reference package assets with relative paths; the only site-root import is `/sdk/input/1.js` (`gizlet/device-input`).
- Read logical gamepad state via `guest().poll()` (never read DOM keyboard events directly—the outer player owns focus and user remappings from `/controllers`).
- Persist saves via `guest().storage` after awaiting `guest().ready`.

## Source files

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)', 'en', 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51', 'agents', ARRAY['runtime','environment','ai','input','agents']::text[], 'markdown',
      2, 'agent-runtime', '', '', '',
      'en', 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51', 'agents', ARRAY['runtime','environment','ai','input','agents']::text[], 'markdown',
      to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603934000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      17, 'agent-gizlet-toml', 'gizlet.toml and manifest.json field reference', 'Complete schema, valid values, package naming, subcategory IDs, web package rules, and minimal valid examples for gizlet.toml and manifest.json.', 'This reference answers what fields, types, constraints and package filenames `gizlet.toml` (repository root) and `manifest.json` (inside each `.gzl` ZIP) require to pass Gizlet Store checks.

# 1. Minimal valid `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

Unknown keys are rejected (`parseGizletToml` in `src/schema.ts`). All repository paths are relative to repo root, `/`-separated, no empty/`.`/`..` segments, characters `[A-Za-z0-9._+-]`, mirrored up to **10 MiB** per art file.

# 2. Top-level `gizlet.toml` fields

- **`id`** *(required)* — Reverse-DNS lowercase identifier (`io.gizlet.example`). Immutable once published; devices store saves under it.
- **`name`** *(required)* — Display name, ≤ 80 chars.
- **`version`** *(required)* — Plain base version with **no `-` or `+` suffix** (e.g. `0.1.0` or `1.20.4.5`). Stable tag is `v<version>`; dev tag is `v<version>-<prerelease>` (up to 64 chars without `v`). The release''s version in package names and `manifest.json` must equal the tag without `v`.
- **`kind`** *(optional, default `"app"`)* — `"app"` (foreground program) or `"service"` (systemd background program; omit `category`).
- **`category`** *(optional, default `"app"`)* — `"game"` or `"app"` for foreground apps. Services omit this field.
- **`description`** *(optional, ≤ 500 chars)* — Required for public listing in Explore.
- **`subcategories`** *(optional)* — Array of valid IDs matching `kind` / `category` (unknown or mismatched IDs are rejected; `tags` is deprecated). For `category = "game"`: `action`, `adventure`, `arcade`, `puzzle`, `platformer`, `rpg`, `racing`, `shooter`, `strategy`, `sports`, `simulation`, `casual`, `emulator`. For `category = "app"`: `media`, `reading`, `productivity`, `learning`, `utility`, `developer`. For `kind = "service"`: `network`, `sync`, `server`.
- **`color`** *(optional)* — `#RRGGBB` hex color for cartridge shell, page header and launcher tile.
- **`license`** *(optional, ≤ 64 chars)* — SPDX expression (e.g. `MIT`, `Apache-2.0 OR MIT`).
- **`runtime`** *(optional, default `1`)* — Gizlet runtime generation required by dynamically linked entries (`1` is the only valid generation today).
- **`publish`** *(optional, default `true`)* — Set `false` to keep the gizlet out of all public lists (Explore, Store search, featured, developer page) while keeping its direct page, link install and updates active.
- **`icon`** *(optional, required for listing)* — Square PNG/JPEG/WebP, ≥ 256×256, full-bleed (no pre-rounded corners).
- **`cover`** *(optional)* — 16:9 image, ≥ 1280×720.
- **`pattern`** *(optional)* — Seamless 512×512 PNG/WebP tile with transparency (repeated at 128 px on cards, 256 px on page header).
- **`screenshots`** *(optional)* — Up to 8 paths to 4:3 images, 1024×768 recommended (at least 1024 wide; larger 4:3 sizes such as 1280×960 also work).
- **`[names]` / `[descriptions]`** *(optional)* — Localized maps keyed by locale tag (`en`, `zh-CN`, `zh-TW`, `ja`, ...).
- **`[about]`** *(optional)* — Per-locale repo paths to Markdown files rendered on the Store page.
- **`[links]`** *(optional)* — `https://` URLs (≤ 300 chars) on their service''s domain: `website`, `x`, `bluesky`, `mastodon`, `youtube`, `twitch`, `discord`, `bilibili`, `weibo`, `xiaohongshu`, `itch`, `steam`, `patreon`, `kofi`, `afdian`.
- **`[[controls]]`** *(optional, ≤ 12)* — `button` (`dpad`, `a`, `b`, `x`, `y`, `l`, `r`, `start`, `select`), `action` (≤ 60 chars), optional `actions` map per locale.
- **`web_play`** *(optional boolean)* — Only for public apps *without* a web package to open `https://OWNER.github.io/REPO/`. Omit when shipping a `wasm32-unknown-emscripten` package.

# 3. `[[packages]]` and `.gzl` naming

Declare 1 to 32 unique `(target, tier)` pairs:

- **`target`** — Target triple, e.g. `aarch64-unknown-linux-gnu`, `aarch64-unknown-linux-musl`, `x86_64-unknown-linux-gnu`, `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-pc-windows-msvc`, or `wasm32-unknown-emscripten`.
- **`tier`** — `"lite"` (runs on every device, required for R36S/R36MAX2) or `"full"`.
- **`entry`** — Canonical relative path inside the `.gzl` to the executable (or hosted `.wasm` module ≤ 4 MiB with zero imports on macOS/Windows, or `index.html` for `wasm32-unknown-emscripten`).
- **`settings`** *(required for `kind = "service"` on Gizlet OS v0.4.30+, forbidden for apps)* — Relative path inside the `.gzl` to the service''s full-screen settings executable.

Release asset filename format:

```
<id>-<release-version>-<target>-<tier>.gzl
```

Every `.gzl` is a stored/deflated ZIP (no symlinks, devices, setuid, encryption or ZIP64) containing `manifest.json` and `CHECKSUMS` (`<sha256-hex>  <path>` for every other file) at the archive root. Web packages (`wasm32-unknown-emscripten`) are capped at **512 MiB**.

# 4. `manifest.json` schemas

- **Schema 1** (`"schema": 1` or omitted): `kind` omitted or `"app"`.
- **Schema 2** (`"schema": 2`): `kind` required (`"app"` or `"service"`). Mandatory for services.
- Include device-facing fields only (`schema`, `kind`, `id`, `name`, `names`, `version`, `description`, `descriptions`, `category`, `color`, `runtime`, `target`, `tier`, `entry`, `settings`, `icon` as an in-package path). Omit Store-only fields (`subcategories`, `tags`, `cover`, `screenshots`, `about`, `controls`, `license`, `publish`).
- Store verification fails any package whose `version` does not match the release tag, whose `kind`/`id`/`name`/`runtime`/`target`/`tier`/`entry`/`settings` disagree with `gizlet.toml`, whose `CHECKSUMS` fail, or whose `entry` is not a valid executable for `target`.

## Source files

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)', 'en', 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74', 'agents', ARRAY['gizlet-toml','manifest','packaging','agents']::text[], 'markdown',
      2, 'agent-gizlet-toml', '', '', '',
      'en', 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74', 'agents', ARRAY['gizlet-toml','manifest','packaging','agents']::text[], 'markdown',
      to_timestamp(1797603924000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603924000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      18, 'agent-repo-map', 'Gizlet repository map', 'Where each part of Gizlet lives under github.com/gizlet, which repository owns each contract, and which files to inspect instead of guessing.', 'This reference answers which repository under `github.com/gizlet` owns each piece of the Gizlet platform and which exact files to read when debugging or building.

# 1. Core services and website

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — The Cloudflare Worker serving `gizlet.io`: Store registry, R2 package mirroring & checks, Better Auth + Neon Postgres accounts, Fame & cards, blog, cloud profiles, web player (`/play/...`), and OS/desktop update discovery. Read `docs/gizlet-toml.md` (package spec), `src/schema.ts` (TOML parser), `src/check.ts` (package validator), `src/categories.ts` (subcategories), `src/api.ts` (API routes), and `README.md`.
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — Self-hostable nginx + Go S3-cache Docker image for regional mirrors (e.g. `gizlet.cc`), rewriting URLs and OS manifests transparently.
- **Service status:** Live uptime probes for `gizlet.io` and `gizlet.cc` are published at `https://status.gizlet.io`.

# 2. Operating system and Launchers

- **[gizlet/os](https://github.com/gizlet/os)** — Gizlet OS: read-only Debian trixie arm64 rootfs, RK3326 R36S V30 / R36MAX2 SD card images (`targets/sd_image/`), Runtime 1 (`runtime/` — glibc, Mesa/Panfrost, `libraylib.so.600`, Gizlet Sans), handheld Launcher + `gizlet` CLI (`launcher/`), and AI gateway (`services/ai/`). Read `README.md`, `launcher/README.md`, and `runtime/README.md`.
- **[gizlet/macos](https://github.com/gizlet/macos)** — Native Swift/SwiftUI Gizlet Launcher for macOS 14+ (Apple Silicon & Intel): Store, Library, Profiles, SDL 3 controller remapping, signed self-updates, and SD card flashing. Read `README.md`.
- **[gizlet/windows](https://github.com/gizlet/windows)** — C# / .NET 10 WinUI 3 Gizlet Launcher for Windows 11 x64 (`src/Gizlet.Core`, `src/Gizlet.Launcher`, elevated Native AOT `src/Gizlet.FlashHelper`). Read `README.md`.

# 3. Shared workflows, libraries and agent skills

- **[gizlet/skill](https://github.com/gizlet/skill)** — Agent skills (`skills/gizlet-dev`, `skills/gizlet-flash`, `skills/gizlet-desktop`), project validator (`skills/gizlet-dev/scripts/check-project.py`), Store CI workflow template (`skills/gizlet-dev/assets/store-ci.yml`), and hosted WebAssembly game host (`skills/gizlet-dev/assets/hosted-game/`).
- **[gizlet/.github](https://github.com/gizlet/.github)** — Organization reusable workflows called via `@latest`: `store-channels.yml` (dev/stable Store publishing via OIDC), `version` action, PR triage, gated CI, and Codex review.
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — Declarative Rust + raylib controller-first UI library used by the Launcher and native apps (dark/light tokens, `ShapeAtlas`, KMS 24-buffer batch, off-thread UI sounds). Showcase at `rayui.gizlet.io`.
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — Single source of truth (`spec/cases.json`) for keyboard and gamepad mapping across Rust (`gizlet-device-input` crate + C ABI), Web (`/sdk/input/1.js`, `guest()` / `connectFrame`), and Flutter (`gizlet_device_input`).
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — CLI and `flutter-pi` DRM/KMS runtime packager for Flutter apps on Gizlet OS (published to pub.dev).

# 4. Reference apps, games and services

Inspect these real repositories instead of inventing conventions:

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — Flagship 3D Rust + raylib game shipping all channels: handheld `.gzl`, macOS & Windows `.gzl` + standalone DMG/EXE, `wasm32-unknown-emscripten` web player package, GitHub Pages, and hosted `.wasm`.
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — Minimal reference third-party `rayui` app showcasing every component and design token.
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 3D Rust + raylib glTF/skinning app shipping handheld, macOS and Windows packages.
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — Rust + raylib LAN dashboard app (`src/server.rs`, `rayui`).
- **[gizlet/live](https://github.com/gizlet/live)** — Reference Flutter + `flutter_gizlet` media app (includes `tool/ci.sh` and `flutter-pi` input/media patches).
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — Reference background service (`kind = "service"`, manifest schema 2): Go daemon + Rust/rayui full-screen `settings` app.
- **[gizlet/browser](https://github.com/gizlet/browser)** — WPE WebKit DRM/KMS single-page handheld browser.
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**, **[gizlet/retroarch](https://github.com/gizlet/retroarch)**, **[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**, **[gizlet/roms](https://github.com/gizlet/roms)** — Emulation Center and `publish = false` emulator packages plus empty ROM folder template.
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — Bazel-built C++ game port with bundled Debian runtime.
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — Open-source USB accessory firmware for MCU boards (ESP32-S3 BLE controller).
- **Archived experiments (do not copy workflows blindly):** `gizlet/tuxemon` (Python/Pygame example), `gizlet/tanks-of-freedom-ii` (documents Godot 4 running at ~0.8–1.5 FPS on R36S).

## Source files

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)', 'en', '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81', 'agents', ARRAY['repositories','architecture','agents']::text[], 'markdown',
      1, 'agent-repo-map', '', '', '',
      'en', '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81', 'agents', ARRAY['repositories','architecture','agents']::text[], 'markdown',
      to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603914000 / 1000.0), to_timestamp(1797603914000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      19, 'gizlet-os-on-r36max2', 'Gizlet OS now runs on the R36MAX2', 'The R36MAX2 is the second handheld Gizlet OS supports, after the R36S: both boot one R36 image, the launcher is laid out for its 4.5-inch 1024×768 screen, and the desktop apps write its card.', 'Gizlet OS now runs on the **R36MAX2**, an RK3326 handheld with a 4.5-inch 1024×768 screen. It is the second supported handheld, after the R36S, and the two share one system image. [Flash an R36MAX2](/install/r36max2)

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

The R36 image does not support the original R36S screen (ST7703). An R36S with that screen should keep the card it already runs.', 'en', 'gizlet-os-on-r36max2-v1', 'news', ARRAY['Gizlet OS','R36MAX2']::text[], 'markdown',
      1, 'gizlet-os-on-r36max2', '', '', '',
      'en', 'gizlet-os-on-r36max2-v1', 'news', ARRAY['Gizlet OS','R36MAX2']::text[], 'markdown',
      to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-news', 'system:blog-news', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      20, 'agent-user-api', 'Gizlet user API reference', 'Look up games and releases anonymously. Use a personal API key for your identity, Fame, community activity, input mapping, cloud saves and AI.', 'Which Gizlet requests can an agent make for a player? All paths below are relative to `https://gizlet.io/api/v1`. In a path, `{repo}` stands for the entire repository key, for example `github.com/gizlet/overeaten`, or `gizlet.io/idy/rocket-snail` for a hosted gizlet.

## Create and check a personal API key

Sign in, open Account → Security, name a key for this client and create it. Copy the secret when it appears. It is shown only once. Store it as `GIZLET_API_KEY` in your secret store and revoke the key on the same page when the client no longer needs it. [Manage personal keys](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` identifies the key owner in `user` and returns `null` for `session`. Each request uses the account’s current permissions for that resource. An editor can manage blog posts, a curator can manage Store entries, and an admin can manage staff roles. Grants and revocations apply to existing keys.

Use the signed-in account settings to manage keys, sign-in methods and account deletion. A key does what the scopes chosen when it was created allow: `account` for your account, Fame, community, cloud saves and AI (keys created before scopes have it), and `publish` for the hosted gizlet requests below. A GitHub gizlet''s releases are published by its repository''s GitHub Actions through OIDC. A [hosted gizlet](/blog/agent-local-publish) is published with a `publish` key, or with the publish-only token of a device sign-in with client `gizlet-publish`, which can call only the hosted publish requests below. Service administration requires its own server token.

## Public catalog, releases and community

Omit the Authorization header for these requests.

| Request | Use |
| --- | --- |
| `GET /featured`, `GET /gizlets` | Browse or search. For example, `curl -sS "$api/gizlets?q=puzzle&limit=5"`. Pass `next_cursor` as `cursor` for the next page. Add `hosted=1` to include hosted gizlets. |
| `GET /resolve?url=…`, `GET /links/{id}`, `GET /gizlets/{repo}` | Resolve a repository URL or short link, look up a link ID, or read a Store entry. |
| `GET /gizlets/{repo}/releases`, `GET /gizlets/{repo}/releases/{tag}` | List releases or read one release and its packages. |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`, `GET /os/releases/latest` | Select a compatible package or discover an OS release. Both accept `channel=stable` (default) or `channel=dev`. |
| `POST /updates` | Check installed versions. Send JSON with `target`, `tier` and `installed` (up to 200 entries with `repo`, `repository_id` from install, `id`, `version` and optional `channel`). |
| `GET /handhelds?status=unpicked`, `GET /developers/github.com/{owner}` | Find handheld IDs and support status, or browse a creator’s public catalog. |
| `GET /gizlets/{repo}/comments?cursor=…`, `GET /gizlets/{repo}/history` | Read comment threads or the last 30 days of public activity. |
| `GET /seasons`, `GET /users/{handle}/card`, `GET /social/contributors/{platform}` | Read seasons, a public Fame card (`season` optional), or rankings for `github`, `x` or `discord` (`scope=season` or `total`). |

## Your Fame, community activity and controls

Send the bearer header. For requests with a JSON body, use `Content-Type: application/json`.

| Request | Use |
| --- | --- |
| `PUT /me/handle` | Set your public handle with `{"handle":"arcade-player"}`. A taken handle returns `409 handle_taken`. |
| `GET /me/devices`, `DELETE /me/devices/{id}` | List your signed-in devices or sign one out. Reporting device details via `PUT /me/device` requires that device’s own session. |
| `GET /me/gizlets`, `PUT` / `DELETE /me/gizlets/{repo}/link` | List gizlets from your linked GitHub account. For a repository you can manage, set its short link with `{"id":"my-game"}` or remove it. |
| `GET /me/fame`, `GET /me/fame/history` | Read your current card or choose `?season=0`. History covers 30 days, newest first, with `cursor` pagination. |
| `GET /me/likes`, `PUT` / `DELETE /me/likes/{repo}` | List your likes, like a gizlet or undo the like. |
| `GET /me/ratings`, `GET` / `PUT` / `DELETE /me/ratings/{repo}` | List ratings, read yours for a gizlet, replace it with `{"stars":4}` (integer 1–5), or remove it. |
| `GET` / `POST /me/comments/{repo}`, `DELETE /me/comments/{id}` | List your comment IDs on a gizlet, post `{"body":"Great puzzle!"}` (optional numeric `parent_id` for a reply), or delete your own comment. |
| `GET /me/wants`, `PUT` / `DELETE /me/wants/{handheld}` | List, add or withdraw your votes for handheld support. |
| `GET` / `PUT` / `DELETE /me/input` | Read, replace or reset your keyboard/controller mapping. PUT takes `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`. A `null` mapping means defaults. |

## Your cloud profiles and saves

`GET /me/cloud` returns your profiles, usage and limits. Create a profile with `POST /me/cloud/profiles` and `{"name":"Player"}`. Below, `P` stands for `/me/cloud/profiles/{id}` using the returned profile ID. Another account’s profile returns `404 not_found`.

| Request | Use |
| --- | --- |
| `GET P`, `PATCH P`, `DELETE P` | Read the profile and its history, rename it with `{"name":"Arcade"}`, or delete it with all its files and history. |
| `GET P/revisions`, `GET P/revisions/{revision}` | List kept revisions or read the file manifest for a revision number or `latest`. |
| `POST P/blobs/missing`, `PUT P/blobs/{sha256}`, `GET P/blobs/{sha256}` | Send `{"sha256":[...]}` (up to 1000 lowercase SHA-256 digests), upload missing bytes with `Content-Length`, or download a blob (`Range` supported). |
| `POST P/revisions` | Commit the complete file list with `Content-Length`. Send `base_revision` (0 for a new profile) and `files`, each with `path`, `size` and `sha256`. On `409 conflict`, read the latest revision and reconcile changes before committing again. |
| `POST P/revisions/{revision}/restore`, `GET P/files?path=…&revision=…` | Restore a kept revision as the newest with `{"base_revision":3}`, or download a file by path (`revision` defaults to latest). |

## AI with your Gizlet key

Connect OpenRouter in Account → Profile. `GET /me/openrouter` returns `connected_at` or `null`. Paid inference draws on your linked OpenRouter account. For a free check, send `gizlet/test` directly as below. It returns fixed output without an OpenRouter connection. [AI request schemas](/api/v1/ai/openapi.json)

| Request | Input and output |
| --- | --- |
| `GET /models`, `GET /audio/voices?model=…` | List model IDs and their types, or the voice IDs for one speech model. |
| `POST /chat/completions` | JSON `model` and `messages` → chat reply. Use `stream: true` for SSE. |
| `POST /audio/speech` | JSON `model`, `voice` and `input` → audio bytes. |
| `POST /audio/transcriptions` | Multipart form with `model` and audio `file` → transcript. |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## Publish hosted gizlets

Send the bearer header of a key with the `publish` scope or of a `gizlet-publish` token, and `X-Gizlet-Client: script`. Below, `H` stands for `/gizlets/gizlet.io/{owner}/{slug}`. Only the owner may publish; binding a GitHub repository and deleting a gizlet need the publish console. The skill''s `gizlet-publish.py` makes these requests, and [Hosted gizlets: publish from this computer without GitHub](/blog/agent-local-publish) has the workflow and every error code.

| Request | Use |
| --- | --- |
| `POST /hosted/inspect` | Read a `gizlet.toml` sent as `{"gizlet_toml":"…"}`: its `id`, `hosted`, the Store files to upload and its packages. No credential needed. |
| `GET /hosted`, `POST /hosted` | List your hosted gizlets, or create one with `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}`. |
| `GET H/builds` | Read the next version, the stable and dev releases, the bound repository and every kept build. |
| `POST H/builds`, `PUT H/blobs/{sha256}/{part}`, `POST H/builds/{build}/submit` | Open a build with `gizlet_toml`, `files` and `packages`, upload the parts of the blobs it lists as `missing`, then submit it and poll its `status_url`. |
| `POST H/stable`, `PUT H/version` | Publish a kept dev build as stable with `{"build":9}`, or raise the next version with `{"version":"0.3.0"}`. |

## Handling errors

Read `error.code` and `error.message` in a JSON error response. For `401 unauthorized`, check the bearer header and whether the key was revoked. `403 scope` means the key or token lacks the scope the request needs. For `403 openrouter_unlinked`, connect OpenRouter before using a provider model. Correct the payload on `400 bad_request` or `bad_mapping`. On `409 missing_blobs`, upload the hashes in `error.missing` before retrying the commit. Back off on `429 rate_limited` when posting comments. For `507 quota_exceeded`, check usage in `GET /me/cloud`.

Sources: [src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts), [README](https://github.com/gizlet/gizlet/blob/main/README.md#api).', 'en', 'agent-user-api-v1', 'agents', ARRAY['API','account']::text[], 'markdown',
      2, 'agent-user-api', '', '', '',
      'en', 'agent-user-api-v1', 'agents', ARRAY['API','account']::text[], 'markdown',
      to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    INSERT INTO blog_posts (
      id, slug, title, summary, body, source_locale, translation_key, category, tags, format,
      revision, published_slug, published_title, published_summary, published_body,
      published_source_locale, published_translation_key, published_category, published_tags, published_format,
      published_at, revised_at, created_at, updated_at, created_by, updated_by, helpful_count
    ) OVERRIDING SYSTEM VALUE VALUES (
      21, 'agent-local-publish', 'Hosted gizlets: publish from this computer without GitHub', 'For AI agents: ask the user which route to publish on, then create a hosted gizlet on gizlet.io, upload dev builds and publish stable releases with gizlet-publish.py. Versions, sign-in, mirrors, repository binding, and the API with its error codes.', 'How does an agent publish a gizlet without GitHub? It builds the packages on the user''s computer and uploads them to gizlet.io as a **hosted gizlet**, with `gizlet-publish.py` from the [Gizlet skill](https://github.com/gizlet/skill). gizlet.io numbers the versions. The skill''s `references/release-local.md` gives agents the same instructions.

## Ask for the route first

A gizlet reaches the Store by one of two routes and keeps the route it starts on, since the Store registers its `id` there. Both routes share the Store''s channels, checks, downloads, mirrors, web player and install links. Before the first publication, look at the project:

| The project has | Route |
| --- | --- |
| A top-level `hosted = "gizlet.io/<owner>/<slug>"` in `gizlet.toml` | From this computer, as this page describes |
| A workflow in `.github/workflows/` that calls `gizlet/.github/.github/workflows/store-channels.yml` | With GitHub, as [Publishing to the Gizlet Store](/blog/publish-to-store) describes |
| Neither | Not chosen yet: ask the user |

A workflow that calls `hosted-build.yml` belongs to a hosted gizlet. When the project has neither, ask the user once, in their language, with one sentence for each route:

- **Publish from this computer:** only a Gizlet account is needed; I package the app here, upload each build to gizlet.io, and publish one as the stable release when you say so.
- **Publish with GitHub:** the code lives on GitHub, every push to `main` publishes a development release and a tag publishes the stable release; it needs a GitHub account.

Recommend publishing from this computer when the user has no GitHub account or `bash scripts/github-ready.sh` fails. Do not ask again: `create` records the choice as `hosted` in `gizlet.toml`, and until then keep it with the confirmed goal in `README.md` or `AGENTS.md`.

## Hosted gizlets and their addresses

A hosted gizlet''s key is `gizlet.io/<owner>/<slug>`, such as `gizlet.io/idy/rocket-snail`. `<owner>` is the handle of the account that created it. `<slug>` follows GitHub''s repository-name rules (1 to 100 letters, digits, `.`, `-` or `_`) and is stored in lower case. Neither ever changes, and only the owner publishes the gizlet.

| What | Form |
| --- | --- |
| Key: `hosted` in `gizlet.toml`, `{repo}` in the API | `gizlet.io/<owner>/<slug>` |
| Page and share link | `https://gizlet.io/<owner>/<slug>`, or the short link `upload` prints |
| Web player | `https://gizlet.io/play/gizlet.io/<owner>/<slug>` |
| API | `https://gizlet.io/api/v1/gizlets/gizlet.io/<owner>/<slug>/…` |

Creating one takes an account with a handle and a verified email or a linked GitHub, X or Discord sign-in. An account has at most 20. `gizlet.toml`''s `id` must not belong to any other gizlet, from GitHub or hosted, and never changes. Handhelds install hosted gizlets after updating to the newest Gizlet OS release, and the new macOS and Windows Launchers and the web player handle them too.

## Versions

gizlet.io keeps each hosted gizlet''s next version, `X.Y.Z`, and a build counter, and rewrites the `version` in every upload. `gizlet-publish.py` writes the next version back into `gizlet.toml` after each command, so never edit it by hand.

| Action | Result |
| --- | --- |
| Upload | Build N, tagged `v<next>-dev.N`, on the dev channel once its checks pass. The next version stays. |
| Publish stable | A kept development build of the next version becomes `v<next>`, unchanged but for the version in its manifest. Once it is ready, the next version moves to the next patch: `0.2.0` becomes `0.2.1`. |
| New version | The next version goes up, never down: `0.3.0` for a minor release, `1.0.0` for a major one. |

The Store keeps the newest 2 stable and 2 development releases. The dev channel installs only the newest development build; the one before it is a spare that can still be published as stable when the newest has a problem.

## gizlet-publish.py

The script is `skills/gizlet-dev/scripts/gizlet-publish.py` in the Gizlet skill. It needs Python 3.11 or newer and nothing else. Run it from the project directory, the one with `gizlet.toml`, or pass `--project DIR`.

| Command | What it does |
| --- | --- |
| `login` | Starts the browser sign-in: prints a URL and a code, opens the browser and waits until the user clicks **Allow publishing**. Stores a publish-only token in `~/.config/gizlet/publish.json` (mode 0600), or `%APPDATA%\Gizlet\publish.json` on Windows. |
| `create SLUG` | Creates `gizlet.io/<handle>/SLUG` from `gizlet.toml`''s `id`, `name` and `version`, and writes `hosted = "gizlet.io/<handle>/SLUG"` into `gizlet.toml`. Commit that line. |
| `upload [--dist DIR]` | Takes the newest `.gzl` in `dist/` for each `[[packages]]` entry, matched by the `target` and `tier` in its manifest. Opens a build, sends only what gizlet.io does not have yet, submits it and waits up to 10 minutes for its checks. Prints the tag, the share page and the short link. |
| `stable [--build N]` | Publishes a kept development build, the newest by default, as the stable release, and waits for it. |
| `version X.Y.Z` | Raises the next version. |
| `status` | Shows the next version, the stable and development releases, the bound repository and every kept build, with the error of a failed one. Outside a hosted project, lists the account''s hosted gizlets. |
| `logout` | Forgets the token. |

A failure prints one line with the server''s error code and what to do, and exits non-zero. Two environment variables change what it uses:

- `GIZLET_API_KEY`: a `gzk_` personal key with the `publish` scope, used instead of the token by CI and other scripts. The user creates it in Account → Security → API keys. Keep it out of the repository.
- `GIZLET_SITE`: the site to use, such as `https://gizlet.cc`, instead of the one chosen automatically.

## Signing in: when the user clicks Allow

Run `login` at the first publication, and again whenever a command reports `Not signed in` or `unauthorized`. It waits for the user, so run it in the background or with a timeout of at least 15 minutes. Relay the code it prints, in the user''s language: "I opened gizlet.io''s authorization page in your browser. Check that it shows the code WDJB-MJHT, then click Allow publishing." That browser must be signed in to the user''s Gizlet account; a user without one signs up at gizlet.io first. If `login` is interrupted, run it again: it resumes the same code while that is valid. Never ask for the user''s password.

The token comes from a device sign-in with client `gizlet-publish`. It can upload builds, publish stable releases and change versions of the account''s hosted gizlets, and nothing else. It ends after 90 days without use, and the user can revoke it in the account''s device list.

## Build, upload and publish stable

1. Complete the Store listing and fix every error `check-project.py` reports. A hosted project needs no Store CI workflow.
2. Agree on the slug with the user, such as the repository''s name. Run `create SLUG` once and commit `gizlet.toml`.
3. Build a package for every `[[packages]]` entry with `./scripts/dev.sh package`: Gizlet OS, and Windows, macOS and web unless the README explains why not. Build the targets this computer cannot build on one that can, and copy them into `dist/`.
4. Run `upload`. Report the build number, tag, platforms and links it prints.
5. When the user asks for a stable release, run `stable`, or `stable --build N` for the spare build. After `version` raised the next version, upload a new build first.

```sh
publish="python3 path/to/skill/skills/gizlet-dev/scripts/gizlet-publish.py"
$publish login
$publish create rocket-snail
./scripts/dev.sh package TARGET...
$publish upload
$publish stable    # when the user asks for a stable release
```

`upload` and `stable` wait for the checks and fail with the server''s error. To check again, run `status`, or read the release and the install answer for its channel (leave out `channel` for a stable release):

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/releases/v0.1.0-dev.1''
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev''
```

Require `ready` and an install answer that points to that tag. Then give the user the share page or the short link, and the web player''s link when the app has a web package, and report the visibility `status` shows. A failed build stays listed until a newer one is ready: fix it, rebuild and upload again. `upload` is safe to run again; each run opens a new build, at most 50 a day.

## Mirrors

The key is always `gizlet.io/<owner>/<slug>`, even on a mirror; addresses follow the site in use. `gizlet-publish.py` uses `GIZLET_SITE` when it is set, and otherwise the site it remembered in `publish.json`. On its first run it tries gizlet.io for 5 seconds and, when that fails, picks a mirror from the `sites.gizlet.io` TXT record, read over DNS-over-HTTPS. The sign-in page, uploads and printed links then use that site, such as `https://gizlet.cc/idy/rocket-snail`, while `hosted` stays `gizlet.io/idy/rocket-snail`. A token works on gizlet.io and on every mirror.

## Binding a GitHub repository: the user does it

A hosted gizlet can also take development builds from a GitHub repository''s Actions. Only the user can bind the repository, in the publish console: the GitHub repository tab at [gizlet.io/publish](/publish), or the Publish page of the macOS or Windows Launcher. An agent''s token or an API key gets `403 browser_required`, so ask the user to do it. The user''s linked GitHub sign-in needs admin or maintain permission on the repository, a private repository needs the Gizlet GitHub App, and a repository that already publishes a GitHub gizlet cannot be bound.

Once it is bound, add the skill''s `assets/hosted-ci.yml` as `.github/workflows/hosted-ci.yml` and match its package jobs to the project. Each push to the default branch then uploads a development build through `gizlet/.github/.github/workflows/hosted-build.yml@latest`, which needs `id-token: write`; pull requests only build and test. Stable releases and new versions still come from this computer or the publish console. Do not add `store-ci.yml` or `store-channels.yml`.

## API quick reference

`gizlet-publish.py` calls this API; call it directly only where the script cannot run. Paths are relative to `https://gizlet.io/api/v1`, and `H` stands for `/gizlets/gizlet.io/{owner}/{slug}`. Send `Authorization: Bearer` with the token or a `gzk_` key, and `X-Gizlet-Client: script`. The full contract is [docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md).

| Request | Use |
| --- | --- |
| `POST /auth/device/code`, `POST /auth/device/token` | Sign in with `client_id` `gizlet-publish`: open `verification_uri_complete`, then poll every `interval` seconds with the `device_code` and `grant_type` `urn:ietf:params:oauth:grant-type:device_code` until an `access_token` arrives. |
| `POST /hosted/inspect` | Read a `gizlet.toml` sent as `{"gizlet_toml":"…"}`: its `id`, `hosted`, the Store `files` to upload and its `packages`. No credential needed. |
| `GET /hosted`, `POST /hosted` | List the account''s hosted gizlets, or create one with `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail","version":"0.1.0"}`. |
| `GET H/builds` | The state: next version and build, stable and dev tags, bound repository, share link, and every kept build with its `status` and `role`. |
| `POST H/builds` | Open a build with `gizlet_toml`, `files` (`path`, `size`, `sha256`) and `packages` (`target`, `tier`, `size`, `sha256`). Answers its `build`, `tag`, `part_size` and the `missing` blobs. |
| `PUT H/blobs/{sha256}/{part}` | Upload part 1 to `parts` of a missing blob as the raw body; every part but the last is `part_size` bytes. |
| `POST H/builds/{build}/submit` | Check and publish the build. Poll its `status_url` until `ready` or `failed`. |
| `POST H/stable` | `{"build":9}`: publish that kept dev build as `v<next>`. |
| `PUT H/version` | `{"version":"0.3.0"}`: raise the next version. |

Errors are `{"error":{"code":"…","message":"…"}}`.

| Code | Status | What to do |
| --- | --- | --- |
| `unauthorized` | 401 | Run `login` again, or check `GIZLET_API_KEY`. |
| `scope` | 403 | The credential cannot publish, or GitHub Actions asked for a stable release or a version: use a publish token or a key with the `publish` scope. |
| `not_owner` | 403 | Only the account that created the gizlet publishes it: sign in as that account. |
| `unverified`, `handle_required` | 403 | The user verifies an email or links a GitHub, X or Discord sign-in, or chooses a handle in Account → Profile. |
| `browser_required` | 403 | Only the user can do this, in the publish console. |
| `not_bound` | 403 | The GitHub Actions run is not from the repository bound to this gizlet, or not from a push to its default branch. |
| `bad_slug`, `bad_id`, `bad_version` | 400 | Fix the slug or `gizlet.toml`''s `id`, or use a plain `X.Y.Z`. |
| `not_found` | 404 | The account has no such hosted gizlet: check `hosted`, or run `status`. |
| `exists`, `id_taken`, `too_many_gizlets` | 409 | The account already has that slug; another gizlet has that `id`, so choose a new one; the account already has 20. |
| `bad_toml`, `id_mismatch`, `hosted_mismatch` | 422 | Fix `gizlet.toml`: it is invalid, its `id` is not this gizlet''s, or `hosted` is not its key. |
| `missing_package`, `extra_package`, `missing_file`, `extra_file`, `bad_file` | 422 | Build every declared package and send exactly the files `gizlet.toml` names; rebuild when a size or sha256 is wrong. |
| `bad_part`, `unknown_blob`, `incomplete` | 400, 404, 409 | Run `upload` again. |
| `build_expired` | 410 | The build was not submitted within 24 hours: upload again. |
| `too_many_builds` | 429 | 50 builds a day: try again tomorrow. |
| `not_promotable` | 409 | Pick a kept, ready dev build of the next version (`status`), or upload a new one. |
| `stable_in_progress` | 409 | Wait until the stable release being checked is done. |
| `version_not_higher` | 409 | Choose a version above the next version. |

Sources: [docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md), [release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md), [gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py).', 'en', 'agent-local-publish-v1', 'agents', ARRAY['release','store','hosted','API']::text[], 'markdown',
      1, 'agent-local-publish', '', '', '',
      'en', 'agent-local-publish-v1', 'agents', ARRAY['release','store','hosted','API']::text[], 'markdown',
      to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), to_timestamp(1797603959000 / 1000.0), 'system:blog-guide', 'system:blog-guide', 0
    );
    UPDATE blog_posts
      SET published_title = title,
          published_summary = summary,
          published_body = body
      WHERE published_slug IS NOT NULL;
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (1, '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', 'en', 'Install the Gizlet desktop app', 'Download Gizlet for macOS or Windows to write your first system card for an R36S or R36MAX2, or update an existing one.', '## Install the desktop app

Open the [desktop downloads](/install#desktop). On a Mac, check About This Mac and choose the Apple silicon or Intel download. Open the DMG, drag Gizlet to Applications, then open it. On a Windows x64 PC, run the installer and open Gizlet from Start.

## Write your first system card

1. Turn off your R36S or R36MAX2, set the original TF1 card aside and connect a spare microSD card through a card reader. Back up anything you need from the spare.
2. In Gizlet, download the R36 system image under Updates; the R36S and R36MAX2 use the same image. Open Flash and select that image. The image does not support the original R36S screen (ST7703): an R36S with that screen should keep the card it already runs.
3. Check the reader, card name and capacity. **A full write erases everything on the selected card.** Confirm the target and wait for verification to finish before ejecting it.
4. Insert the card into TF1 with the handheld powered off. Turn it on and check the Launcher and controls.

## Update an existing card

Back up important saves and download the new image under Updates. In Flash, select the existing Gizlet OS card and choose the update that keeps your data. It replaces the system and preserves apps, saves and settings. If Gizlet reports an incompatible layout, stop and keep the original card.');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (1, '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', 'ja', 'Gizlet デスクトップアプリをインストールする', 'macOS 版または Windows 版の Gizlet を使って、R36S・R36MAX2 用の初めてのシステムカードを作成したり、既存のカードを更新したりできます。', '## デスクトップアプリをインストールする

[デスクトップ版のダウンロードページ](/install#desktop)を開きます。Mac では「この Mac について」でチップを確認し、Apple シリコン版または Intel 版を選びます。DMG を開き、Gizlet を「アプリケーション」にドラッグして起動します。Windows x64 ではインストーラーを実行し、スタートメニューから Gizlet を開きます。

## 最初のシステムカードを作成する

1. R36S または R36MAX2 の電源を切り、純正の TF1 カードを保管します。予備の microSD カードをバックアップし、カードリーダーでパソコンに接続します。
2. Gizlet の更新画面で R36 用のシステムイメージをダウンロードし、書き込み画面でそのイメージを選びます。R36S と R36MAX2 は同じイメージを使います。オリジナルの R36S のパネル（ST7703）には対応していないため、その機種では今お使いのカードをそのまま使ってください。
3. リーダー、カード名、容量を確認します。**カード全体への書き込みでは、選んだカードのデータがすべて消去されます。** 対象を確認して書き込みを開始し、検証が終わってから安全に取り出します。
4. 電源を切った携帯機の TF1 スロットにカードを挿し、電源を入れてランチャーとボタンの動作を確認します。

## 既存のシステムカードを更新する

大切なセーブデータをバックアップし、更新画面から新しいイメージをダウンロードします。書き込み画面で既存の Gizlet OS カードを選び、データを保持する更新を選択します。アプリ、セーブデータ、設定は保持されます。カードの構成が対応していないと表示されたら、操作を中止して元のカードを保管してください。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (1, '94c1a5285b48cf4017ee1c14b991a239bbb520ca8b85a6d6166870796f1e8e31', 'zh-TW', '安裝 Gizlet 桌面程式', '下載 macOS 或 Windows 版 Gizlet，在電腦上為 R36S 或 R36MAX2 製作第一張系統卡，或更新現有的卡片。', '## 安裝桌面程式

開啟[桌面版下載頁](/install#desktop)。在 Mac 上，依「關於這台 Mac」顯示的晶片選擇 Apple 晶片版或 Intel 版。打開 DMG，將 Gizlet 拖入「應用程式」後開啟。在 Windows x64 電腦上執行安裝程式，再從「開始」功能表開啟 Gizlet。

## 首次製作系統卡

1. 將 R36S 或 R36MAX2 關機，收好原廠 TF1 卡。備份備用 microSD 卡上的檔案，透過讀卡機將備用卡連接到電腦。
2. 在 Gizlet 的「更新」頁下載 R36 系統映像檔（R36S 和 R36MAX2 使用同一個映像檔），再到燒錄頁面選取該映像檔。這個映像檔不支援原版 R36S 的螢幕（ST7703），這類掌機請繼續使用原本的卡。
3. 核對讀卡機、卡片名稱與容量。**整卡寫入會清除所選卡片上的所有資料。** 確認目標後開始寫入，等待驗證完成再安全退出。
4. 將卡片插入已關機掌機的 TF1 卡槽，開機後確認啟動器與按鍵可以使用。

## 更新現有的系統卡

先備份重要存檔，在「更新」頁下載新映像檔。回到燒錄頁面，選取原來的質子 OS 卡與保留資料的更新方式。更新會替換系統，保留應用程式、存檔和設定。如果程式提示配置不相容，請停止並保留原卡。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (2, '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c', 'en', 'Publish one Gizlet game to the web, desktop and handhelds', 'Use gizlet-dev to give a new game or an existing repository a playable web build, Mac and Windows installers, and handheld Store packages.', '## Let a friend play a round first

When starting a new game, tell your coding assistant: "Use https://github.com/gizlet/skill to build a game. I want a web page I can send to friends to play right away, standalone Mac and Windows builds, and a release on the Gizlet Store." If you already have a game repository, give the same publishing request inside it.

## Play on the web

Have your assistant build a browser version from the same game rules, with keyboard and touch support. In your GitHub repository, set **Settings → Pages → Source** to **GitHub Actions**. Each push to `main` builds the web game, plays through a round in a browser test, and deploys it. Share the deployed URL with friends so they can open it and play immediately.

## Desktop downloads and the Gizlet Store

When you are ready for a stable release, bump `version` in `gizlet.toml`. Mac players can download a DMG from GitHub Releases, and Windows players can download an installer. Players using the Gizlet Launcher can install the right package for their device straight from the Store. Handhelds, Apple Silicon Macs, Intel Macs, and Windows x64 PCs each have their own `.gzl` package.

## Walk through the release yourself first

Finish a full round in the browser build. Download the new files from the Release, install and launch the game on both desktop platforms, and install it once through the Launcher. Open the cartridge in the Store and verify that both **Play online** and local installation point to your release.

[View the workflow templates and distribution guide](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)

## Try Overeaten

Pick a character in a conveyor-belt sushi bar, walk up to the belt, and press confirm to grab a plate. Click **Play online** in the cartridge details to open the handheld player window. The controls and keyboard mapping sit below the screen, so you can play with arrow keys, Enter, or touch.

- [Open the official cartridge to play online or install](https://gizlet.io/github.com/gizlet/overeaten)
- [Open the web version directly](https://gizlet.github.io/overeaten/)
- [Download for Mac (Apple Silicon and Intel)](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [Download the Windows x64 installer](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [View the template repository and release workflow](https://github.com/idy/overeaten)

This release''s Mac package is ad-hoc signed and the Windows installer is unsigned, so your operating system may display a publisher warning.');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (2, '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c', 'ja', 'ひとつの Gizlet ゲームを Web・PC・携帯機へ同時に公開する', 'gizlet-dev を使って、新しいゲームや既存のリポジトリに Web 試遊版、Mac・Windows インストーラー、携帯機向け Store パッケージをまとめて用意する方法です。', '## まずは友だちに 1 プレイ遊んでもらう

新しくゲームを作るときは、開発アシスタントにこう伝えてください。「https://github.com/gizlet/skill を使ってゲームを作って。友だちに送ってすぐ遊べる Web 版、単体でインストールできる Mac・Windows 版、そして Gizlet Store への公開まで対応して。」すでにリポジトリがある場合は、そのリポジトリの中で同じように頼めば大丈夫です。

## Web で試遊できるようにする

同じゲームロジックから、キーボードとタッチ操作に対応したブラウザ版を作ってもらいます。GitHub リポジトリの **Settings → Pages → Source** を **GitHub Actions** に設定すると、`main` が更新されるたびに Pages ワークフローがゲームをビルドし、ブラウザで 1 プレイ通してテストしたうえでデプロイします。公開された URL を友だちに送れば、開くだけですぐ遊べます。

## デスクトップ版ダウンロードと Gizlet Store

正式版を公開するときは、`gizlet.toml` のバージョン番号を更新します。Mac ユーザーは GitHub Release から DMG を、Windows ユーザーはインストーラーをダウンロードできます。Gizlet Launcher を入れている人は、Store から自分の端末に合ったパッケージをそのままインストールできます。携帯機、Apple Silicon Mac、Intel Mac、Windows x64 には、それぞれ対応する `.gzl` パッケージが必要です。

## 公開前にひと通り自分で確認する

Web 版で最後まで 1 プレイ遊んでみます。Release から公開したファイルを取り、Mac と Windows の両方でインストールして起動し、さらに Launcher からも 1 回インストールして確かめます。Store のカートリッジを開き、オンラインプレイとローカルインストールがどちらも自分の作品に向いていることを確認してください。

[ワークフローテンプレートと配布ガイドを見る](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)

## 『Overeaten（自助大胃王）』を遊んでみる

回転寿司のお店で主人公を選び、レーンのそばで決定ボタンを押してお皿を取ります。詳細画面の「オンラインで遊ぶ」をクリックすると携帯機ウィンドウが開きます。画面の下にボタンとキーボード割り当てが表示されるので、矢印キー・Enter・タッチ操作で遊べます。

- [公式カートリッジを開いて「オンラインで遊ぶ」またはインストール](https://gizlet.io/github.com/gizlet/overeaten)
- [Web 版を直接開く](https://gizlet.github.io/overeaten/)
- [Mac 版をダウンロード（Apple Silicon / Intel 対応）](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [Windows x64 インストーラーをダウンロード](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [テンプレートリポジトリと公開ワークフローを見る](https://github.com/idy/overeaten)

このバージョンの Mac パッケージはアドホック署名、Windows インストーラーは未署名のため、OS によっては発行元の確認メッセージが表示されることがあります。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (2, '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c', 'zh-TW', '把同一款 Gizlet 遊戲發佈到網頁、電腦和掌機', '用 gizlet-dev 為新遊戲或現有倉庫加上網頁試玩、Mac 與 Windows 安裝程式，以及掌機商店套件。', '## 讓朋友先玩一局

新建遊戲時，告訴開發助手：「使用 https://github.com/gizlet/skill 建立遊戲。我要一個傳給朋友就能直接玩的網頁、可以單獨安裝的 Mac 和 Windows 版，也要發佈到 Gizlet Store。」如果已經有遊戲倉庫，直接在倉庫裡提出同樣的發佈需求即可。

## 網頁試玩

先讓助手用同一套遊戲規則做出瀏覽器版本，支援鍵盤和觸控。把 GitHub 倉庫的 **Settings → Pages → Source** 設為 **GitHub Actions**。Pages 工作流程會在 `main` 更新時建置遊戲、在瀏覽器裡跑通一局，再自動部署。把部署後的網址傳給朋友，點開就能玩。

## 桌面下載與 Gizlet Store

發佈正式版時，更新 `gizlet.toml` 裡的版本號。Mac 玩家從 GitHub Release 下載 DMG，Windows 玩家下載安裝程式。使用 Gizlet Launcher 的玩家可以直接從 Store 安裝適合自己裝置的遊戲套件。掌機、Apple Silicon Mac、Intel Mac 和 Windows x64 分別需要對應的 `.gzl`。

## 發佈前自己走一遍

在網頁版實際完成一局。從 Release 下載剛發佈的檔案，在兩種系統上分別安裝並進入遊戲，再從 Launcher 安裝一次。打開商店裡的卡帶，確認線上試玩和本機安裝都指向自己的作品。

[查看工作流程範本與發佈指南](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)

## 試玩《自助大胃王》

在迴轉壽司店選一位主角，走到輸送帶旁按確認鍵拿一盤壽司。點擊詳情裡的「線上玩」開啟掌機視窗。螢幕下方有按鍵和鍵盤對應，可以用方向鍵、Enter 或觸控遊玩。

- [開啟官方卡帶，選擇「線上玩」或安裝](https://gizlet.io/github.com/gizlet/overeaten)
- [直接開啟網頁版](https://gizlet.github.io/overeaten/)
- [下載 Mac 版，支援 Apple Silicon 和 Intel](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [下載 Windows x64 安裝程式](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [查看範本倉庫與發佈工作流程](https://github.com/idy/overeaten)

這個版本的 Mac 安裝套件使用臨時簽署，Windows 安裝程式未簽署。系統可能會顯示發行者驗證提示。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (3, 'earn-fame-v2', 'ja', 'Fame を獲得する：シーズン、カード、貢献ランキング', 'Fame は携帯機ストアの gizlet へのアクションをシーズンごとに集計します。何が Fame になり、何がならないか、そしてカードでの表示を説明します。', 'Fame は Gizlet でのプレイヤーと開発者の評判です。Gizlet のサーバーが確認できるアクションだけを数え、シーズンごとにリセットされます。gizlet.io/@ハンドル のカードには今シーズンの Fame が表示されます。

# Fame を獲得するには

アクションごとに、した人と gizlet の両方に Fame が入ります。gizlet の Fame はその開発者のものです。

- gizlet を**ダウンロード**：あなた +1、gizlet +1
- **いいね**：あなた +1、gizlet +5
- **コメント**：あなた +2、gizlet +10
- **評価**：あなた +1
- gizlet が**携帯機ストアに掲載**：gizlet +50
- キュレーターが **Awesome に指定**：gizlet +100

同じ人が同じ gizlet に同じ種類のアクションをしても、**1 シーズンに 1 回**だけ数えます。同じ gizlet を 10 回ダウンロードしても、いいねを取り消してもう一度いいねしても 1 回です。次のシーズンにはまた数えます。掲載と Awesome は gizlet ごとに一度きりです。

たとえば、掲載中のあなたの gizlet を誰かがダウンロードし、いいねしてコメントすると、その人は 1 + 1 + 2 = **4 Fame**、あなたは 1 + 5 + 10 = **16 Fame** を獲得します。

# 数えないもの

- 携帯機ストアに掲載される前の gizlet へのアクション。掲載された時点で、その前 30 日間のアクションを数えます。
- gizlet の開発者自身のアクション。GitHub のリポジトリ所有者と、リポジトリの admin や maintainer を含みます。
- ログインしていない携帯機のダウンロード。[gizlet.io/device](/device) で携帯機をログインすると、直近 30 日のダウンロードがあなたのアカウントに計上されます。
- コメントへの返信と、携帯機やウェブでのプレイ。

いいねの取り消しやコメントの削除で、獲得済みの Fame が減ることはありません。

# あなたの Fame

今シーズンのあなたの Fame は、自分のアクションで獲得した分と、自分の GitHub 個人リポジトリにある gizlet が獲得した分の合計です。組織のリポジトリの gizlet は組織に帰属します。[アカウント → セキュリティ](/account#security)で GitHub を連携してください。連携を解除すると、gizlet の Fame は今シーズンから外れます。

# シーズンとランク

現在はシーズン 0 です。今後のシーズンはおよそ 1 か月ごとです。カードの仕上げは今シーズンの Fame で決まります：グラファイト 0 から、ブロンズ 100 から、シルバー 300 から、ゴールド 800 から、プラチナ 2,000 から、ブラックゴールド 5,000 から、プリズム 10,000 から。シーズン 1 の前に、シーズン 0 の実績をもとに基準を見直すことがあります。

シーズンが終わると集計は永久に保存され、そのシーズンのカードはあなたのページに残ります。gizlet の炎は全シーズンの合計です。

シーズン開始前のいいね、コメント、評価、掲載、Awesome はシーズン 0 に数えます。それ以前のダウンロードは合計しか残っておらず誰のものかわからないため、gizlet の炎にだけ含め、誰のシーズン 0 にも含めません。

# ページとカード

[アカウント → Fame](/account#fame) でハンドルを決めます。GitHub を連携していれば、GitHub のユーザー名が既定のハンドルになり、一致している間はカードに **GitHub 認証済み**と表示されます。gizlet.io/@ハンドル のページには、カード、あなたの gizlet、最近のアクティビティが表示されます。カードを裏返すと、今シーズンに集めたゲームの数と、あなたの gizlet のダウンロード数といいね数が見られます。表面も裏面も PNG でダウンロードして共有できます。

アカウント → Fame には、直近 30 日に記録されたすべてのアクションと、数えられなかった理由も表示されます。

# 貢献ランキング

X、GitHub、Discord の貢献ランキングは、公開 gizlet の開発者を今シーズンの Fame で並べます。通算に切り替えると全シーズンの合計で並びます。Gizlet の公式アカウントは常に **0 番**で、順位には入りません。X と Discord には、そのアカウントと GitHub を同じ Gizlet アカウントに連携した人だけが表示されます。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (3, 'earn-fame-v2', 'zh-CN', '获得 Fame：赛季、卡片和贡献榜', 'Fame 按赛季统计大家在掌机商店作品上的动作。这里说明哪些动作得分、哪些不算，以及卡片怎样显示你的 Fame。', 'Fame 是 Gizlet 上玩家和开发者的声望。它只统计 Gizlet 服务器能确认的动作，每个赛季重新计算。你在 gizlet.io/@用户名 的卡片显示本赛季的 Fame。

# 怎样获得 Fame

每个动作同时给做动作的人和作品加分，作品的分归它的开发者：

- **下载**作品：你 +1，作品 +1
- **点赞**：你 +1，作品 +5
- **评论**：你 +2，作品 +10
- **打星**：你 +1
- 作品**上架掌机商店**：作品 +50
- 作品被编辑**标为 Awesome**：作品 +100

同一个人对同一部作品的同一种动作，**每个赛季只算一次**。同一部作品下载十次只算一次，取消点赞后再点也只算一次，下个赛季可以再算。上架和 Awesome 每部作品只算一次。

例如，有人下载、点赞并评论了你已上架的作品，他得 1 + 1 + 2 = **4 Fame**，你得 1 + 5 + 10 = **16 Fame**。

# 哪些不计分

- 作品上架掌机商店之前的动作。上架时，之前 30 天的动作会补算。
- 作品开发者自己的动作，包括 GitHub 仓库主人以及仓库的 admin 和 maintainer。
- 掌机登录之前的下载。在 [gizlet.io/device](/device) 登录掌机后，它最近 30 天的下载会计入你的账号。
- 回复评论和游玩，包括网页试玩。

取消点赞或删除评论，不会扣掉已经得到的分。

# 你的 Fame

你本赛季的 Fame 是你自己动作得的分，加上你 GitHub 个人仓库里作品得的分。组织仓库的作品归组织。在[账号 → 安全](/account#security)关联 GitHub；解除关联后，作品的分会从本赛季移出。

# 赛季和等级

现在是第 0 赛季，之后每个赛季大约一个月。卡片的材质随本赛季 Fame 升级：石墨 0 起，青铜 100 起，白银 300 起，黄金 800 起，铂金 2,000 起，黑金 5,000 起，幻彩 10,000 起。第 1 赛季开始前，门槛可能按第 0 赛季的数据调整。

赛季结束后，成绩永久保存，那一季的卡片会一直留在你的主页上。作品的火焰累计所有赛季。

赛季开始前的点赞、评论、打星、上架和 Awesome 计入第 0 赛季。之前的下载只有总数，看不出是谁下载的，所以只计入作品的火焰，不计入任何人的第 0 赛季。

# 个人主页和卡片

在[账号 → Fame](/account#fame)设置用户名。关联了 GitHub 的话，默认用你的 GitHub 用户名；两者一致时，卡片显示 **GitHub 已验证**。你的主页 gizlet.io/@用户名 展示卡片、你的作品和最近动态。翻到卡片背面，可以看到本赛季收集了多少款游戏，以及你的作品被下载和被点赞的次数。正反面都能下载 PNG 分享。

账号 → Fame 还列出最近 30 天记下的每个动作，以及没有计分的原因。

# 贡献榜

X、GitHub 和 Discord 的贡献榜按本赛季 Fame 给公开作品的开发者排名，也可以切换到历史总榜。Gizlet 官方账号固定是 **0** 号，不参与排名。X 和 Discord 只列出把该账号和 GitHub 关联到同一个 Gizlet 账号的人。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (3, 'earn-fame-v2', 'zh-TW', '獲得 Fame：賽季、卡片和貢獻榜', 'Fame 按賽季統計大家在掌機商店作品上的動作。這裡說明哪些動作得分、哪些不算，以及卡片怎樣顯示你的 Fame。', 'Fame 是 Gizlet 上玩家和開發者的聲望。它只統計 Gizlet 伺服器能確認的動作，每個賽季重新計算。你在 gizlet.io/@使用者名稱 的卡片顯示本賽季的 Fame。

# 怎樣獲得 Fame

每個動作同時為做動作的人和作品加分，作品的分歸它的開發者：

- **下載**作品：你 +1，作品 +1
- **按讚**：你 +1，作品 +5
- **留言**：你 +2，作品 +10
- **評分**：你 +1
- 作品**上架掌機商店**：作品 +50
- 作品被編輯**標為 Awesome**：作品 +100

同一個人對同一部作品的同一種動作，**每個賽季只算一次**。同一部作品下載十次只算一次，取消按讚後再按也只算一次，下個賽季可以再算。上架和 Awesome 每部作品只算一次。

例如，有人下載、按讚並留言給你已上架的作品，他得 1 + 1 + 2 = **4 Fame**，你得 1 + 5 + 10 = **16 Fame**。

# 哪些不計分

- 作品上架掌機商店之前的動作。上架時，之前 30 天的動作會補算。
- 作品開發者自己的動作，包括 GitHub 倉庫擁有者以及倉庫的 admin 和 maintainer。
- 掌機登入之前的下載。在 [gizlet.io/device](/device) 登入掌機後，它最近 30 天的下載會計入你的帳號。
- 回覆留言和遊玩，包括網頁試玩。

取消按讚或刪除留言，不會扣掉已經得到的分。

# 你的 Fame

你本賽季的 Fame 是你自己動作得的分，加上你 GitHub 個人倉庫裡作品得的分。組織倉庫的作品歸組織。在[帳號 → 安全性](/account#security)連結 GitHub；解除連結後，作品的分會從本賽季移出。

# 賽季和等級

現在是第 0 賽季，之後每個賽季大約一個月。卡片的材質隨本賽季 Fame 升級：石墨 0 起，青銅 100 起，白銀 300 起，黃金 800 起，鉑金 2,000 起，黑金 5,000 起，幻彩 10,000 起。第 1 賽季開始前，門檻可能依第 0 賽季的資料調整。

賽季結束後，成績永久保存，那一季的卡片會一直留在你的頁面上。作品的火焰累計所有賽季。

賽季開始前的按讚、留言、評分、上架和 Awesome 計入第 0 賽季。之前的下載只有總數，看不出是誰下載的，所以只計入作品的火焰，不計入任何人的第 0 賽季。

# 個人頁面和卡片

在[帳號 → Fame](/account#fame)設定使用者名稱。連結了 GitHub 的話，預設使用你的 GitHub 使用者名稱；兩者一致時，卡片顯示 **GitHub 已驗證**。你的頁面 gizlet.io/@使用者名稱 展示卡片、你的作品和最近動態。翻到卡片背面，可以看到本賽季收集了多少款遊戲，以及你的作品被下載和被按讚的次數。正反面都能下載 PNG 分享。

帳號 → Fame 還列出最近 30 天記下的每個動作，以及沒有計分的原因。

# 貢獻榜

X、GitHub 和 Discord 的貢獻榜按本賽季 Fame 為公開作品的開發者排名，也可以切換到歷史總榜。Gizlet 官方帳號固定是 **0** 號，不參與排名。X 和 Discord 只列出把該帳號和 GitHub 連結到同一個 Gizlet 帳號的人。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (4, '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6', 'en', 'Gizlet OS: Linux for the handheld in your pocket', 'Gizlet OS boots from a microSD card and turns a retro handheld into a small Linux computer: a read-only Debian base, a shared runtime for apps, and a launcher you drive with the gamepad.', '[Install on a handheld](/install)

# How it is built {#system}

Three layers, each updated on its own: the base system stays put while the runtime and the launcher move faster, and your apps and saves stay out of all three.

**Launcher — What you hold**

The home screen, Store and Settings, plus the `gizlet` command. Written in Rust with raylib, it lays out one design for the R36S''s 640×480 panel, the R36MAX2''s 1024×768 one, a laptop window or a 4K monitor.

- Apps, background services and the Store
- The `gizlet` command over SSH
- Signed updates over the air

**Runtime — What apps run against**

A versioned set of libraries that the launcher and every app use: glibc, Mesa 25.0 with Panfrost for the GPU and llvmpipe as a fallback, libdrm and raylib 6.0, drawing with OpenGL ES 3.0. Updating the base system does not change what apps see.

- Runtime 1 serves every arm64 Gizlet OS device
- One read-only SquashFS image shared by every profile
- Updated together with the launcher

**Rootfs — The read-only base**

Debian trixie for arm64 with systemd, built from locked packages and mounted read-only from the card in TF1. It brings the kernel, drivers, Wi-Fi, SSH, Bluetooth, audio and sleep.

- Nothing writes to it, so a crash or a flat battery can''t damage it
- Bun is included at `/usr/bin/bun`
- Updated with the card writer, keeping your data

## On the cards {#cards}

- **TF1 · boot** — A FAT partition you can open on a computer: the kernel and boot files, plus `setup.ini`, `authorized_keys` and the boot logs.
- **TF1 · system** — The read-only rootfs.
- **TF1 · data** — Mounted at `/data`: installed apps and services, the runtime, launcher releases, device settings and every profile.
- **TF2** — Your own card, such as one with games, mounted at `/media/tf2`. Gizlet OS never formats it or keeps anything on it.
- **eMMC** — The R36MAX2''s internal storage. Its partitions, such as the stock EmuELEC system, are mounted read-only at `/media/emmc/p<number>`; Gizlet OS never writes to them.

# Launcher guide {#guide}

The launcher is the first thing you see after boot. Everything in it works with the gamepad; the screenshots are at the R36S''s 4:3 size.

## First steps {#start}

- **Connect to Wi-Fi** — Open Settings → Network, pick your network and type the password with the on-screen keyboard. The handheld reconnects at every boot.
- **Check the date and time** — The clock sets itself once Wi-Fi is up. Under Settings → Date & Time choose *Automatic (Public IP)*, or pick your time zone. See [Date & time](/blog/gizlet-os?lang=en#time).
- **Install a gizlet** — Open the Store from Home and install a game. Got a link from a friend? Press X in the Store and type it, such as `rocket`.
- **Star your favourites** — Press X on an app or service in Apps or Services to put it on Home.

## Controls {#controls}

A confirms and B goes back. Prefer them the other way round? Swap them in Settings → Controls.

- `D-pad` — Move the focus
- `A` — Open, select or launch
- `B` — Go back
- `L` or `R` — Change page, or change the list in the Store
- `X` — Star or unstar on Home; in the Store, install by link
- `Y` — Search the Store
- `Volume` — Change the volume; a short tone plays at the new level
- `Hold FN 1 s` or `Select + Start 2 s` — Leave any app and return to the launcher. The app is asked to quit first, so it can save.
- `Power` — Sleep, and wake again

## Home, Apps and Services {#pages}

Home shows what you starred. The row of icons below it opens Apps, Services, Store, Button Test, Settings and Power. Stars are kept per profile.

![Gizlet Launcher home with three starred apps above the bottom icon row](/static/os/home.webp)

**Home.** Starred apps and services, with the six icons below. A starred service opens its controls.

![Apps arranged in a grid](/static/os/apps.webp)

**Apps.** Every installed app in a grid, the most recently played first. A launches the selected one.

![Services arranged in a grid with Tailscale starred](/static/os/services.webp)

**Services.** Background programs such as Tailscale. Open one to see its status, start or stop it, and choose whether it starts at boot.

![Button Test with a controller diagram and stick readings](/static/os/button-test.webp)

**Button Test.** Lights up every button, stick and trigger. Hold B to leave.

## Store {#store}

- **Browse and search** — Featured cards and lists from gizlet.io, no account needed. Left and Right move through the cards, L and R change the list, and Y searches.
- **Install by link** — Press X and type a short link such as `rocket` or `gizlet.io/rocket`, or a GitHub repository. Unlisted gizlets install this way too. A service asks first, since it runs as root and may start at boot.
- **Updates** — Gizlets with an update come first, after *Update All*. Nothing is updated until you ask.
- **Downloads** — Downloads go on while you play and resume after a dropped connection. Settings → Store shows the queue; select a task to cancel it.
- **Mirrors** — The Store picks a nearby mirror from your public IP. Settings → Store shows which one it uses and lets you enter your own.

## Settings {#settings}

Categories are on the left; their options open on the right.

- **Network** — Turn Wi-Fi on, join or forget a network and see the IP address.
- **SSH** — Turn on remote login, set root''s password and see the login command, such as `ssh root@gizlet-a1b2.local`. [More](/blog/gizlet-os?lang=en#developers)
- **Display** — Brightness, and the dark or light theme.
- **Sound** — Volume, and the interface sounds.
- **Battery** — Charge, power draw, time left, the percentage in the status bar and the sleep timers. [More](/blog/gizlet-os?lang=en#power)
- **Controls** — Swap A and B, see the connected controllers and open Button Test.
- **Language** — English or Simplified Chinese, or follow the system.
- **Date & Time** — Network time, the 24-hour clock and the time zone. [More](/blog/gizlet-os?lang=en#time)
- **Storage** — Used and free space on TF1''s data partition and the TF2 card. [More](/blog/gizlet-os?lang=en#storage)
- **System** — About this handheld, its hostname, and system updates. [More](/blog/gizlet-os?lang=en#updates)
- **Store** — The download queue, your public IP and the Store''s mirror. [More](/blog/gizlet-os?lang=en#store)
- **Profiles** — Create, rename, switch and delete profiles. [More](/blog/gizlet-os?lang=en#profiles)

![Wi-Fi settings with a connected network and nearby networks](/static/os/wifi.webp "Network")

![SSH enabled with example login commands for the hostname and IP address](/static/os/ssh.webp "SSH")

![Display settings showing the brightness slider and theme](/static/os/display.webp "Display")

![Battery settings showing power draw, estimated time left, and separate sleep timers](/static/os/battery.webp "Battery")

## Date & time {#time}

Two settings decide what the clock shows: network time sets the clock, and the time zone sets how it reads.

![Date & Time settings with network time synchronized, the 24-hour clock on and the time zone set to Automatic (Public IP), currently UTC+08:00 Beijing, Shanghai](/static/os/time.webp)

- **Network time** — Once Wi-Fi is connected the handheld sets its clock from `time.apple.com`, then `ntp.aliyun.com`, and shows *Synchronized*. The clock chip keeps the time across restarts.
- **Automatic time zone** — Choose *Automatic (Public IP)* and the launcher looks up the time zone of your public IP, then checks again now and then while it runs. *Current Time Zone* shows what it found. Offline, it keeps the last one.
- **Pick a zone** — Select a zone in the list, such as UTC+08:00 Beijing, Shanghai, to set it yourself; that turns automatic detection off. Until you choose, the handheld uses UTC.
- **What is kept** — The time zone belongs to the handheld: every profile shares it and it is kept across restarts and updates. The 24-hour clock is a setting of each profile. The clock redraws in a new zone at once.
- **Before first boot** — To set the zone without the launcher, put `setup.ini` on the card''s boot partition with a line such as `timezone=Asia/Shanghai`.

- **Off by a few minutes?** — Network time has not run yet. Connect to Wi-Fi and wait for *Network Time* to show *Synchronized*.
- **Off by whole hours?** — The time zone is wrong. Choose *Automatic (Public IP)*, or pick your zone yourself when you use a VPN or proxy, since the lookup sees its address.

## Storage {#storage}

![Storage settings showing the TF1 data partition at 36% used and the TF2 expansion card at 94% used in red](/static/os/storage.webp)

- **TF1 data partition** — Where installed apps, services, saves and settings live. The writer grows it to fill the card.
- **TF2 card** — Your own files, such as games, at `/media/tf2`. Without a card it shows *Not mounted*.
- **Running low** — Each card shows the percentage used, used and total size, and free space, refreshed while the launcher runs. Under 10% free, the bar turns red.

## Profiles {#profiles}

Everyone who plays on the handheld can have a profile. There is no account or sign-in; the first profile is called Default until you rename it.

**Each profile keeps its own**

- Launcher settings: theme, language, A/B swap, the 24-hour clock and sounds
- Starred apps and the recently played order
- Every app''s saves and settings
- Every service''s state, and which services start at boot
- A home folder at `/home`

**The handheld shares**

- Installed apps, services and the runtime
- Wi-Fi, Bluetooth and SSH
- Brightness, volume and sleep timers
- The time zone and the hostname

Manage them in Settings → Profiles. Switching stops the current profile''s services, then restarts the handheld into the new profile. The profile in use can''t be deleted.

## Power and sleep {#power}

![Power menu with Sleep, Restart, and Power Off](/static/os/power.webp)

- **Power menu** — Sleep, Restart and Power Off. *Quit the Launcher* is for development: it hands the handheld to the recovery shell.
- **Sleep** — Press the power key to sleep and again to wake. On its own the handheld sleeps after 5 minutes without input on battery, and never while charging; change both in Settings → Battery. The screen dims 15 seconds before.
- **After waking** — Wi-Fi reconnects within about a second. SSH sessions open across a sleep are dropped.

# Updates and recovery {#updates}

- **System updates** — Settings → System → System updates checks gizlet.io, downloads the next runtime and launcher together and asks you to restart. If the new launcher can''t draw its first frame, the handheld goes back to the previous pair and says so in Settings.
- **Updating the card** — The kernel, boot files and the read-only base are updated by the card writer: open the [Gizlet desktop app](/install#desktop) and choose the data-preserving update in Flash. Apps, saves, Wi-Fi and settings stay.
- **If it won''t start** — Without a serial cable, `uboot.log` and `gizlet.log` on the card''s boot partition show how far the last boot got. Keep the stock card as a backup.

# For developers {#developers}

A gizlet is one native Linux program packed as a `.gzl`, described by `gizlet.toml` in its GitHub repository. Turn on SSH in Settings and log in as root.

- `gizlet install FILE.gzl` — Install or update an app or a service
- `gizlet list` — List installed apps
- `gizlet start ID` — Ask the launcher to run an app, then come back
- `gizlet store install LINK` — Install from a short link or a GitHub repository
- `gizlet service status ID` — Show a service''s state; logs, start, stop, enable and disable work the same way
- `gizlet profile list` — List profiles; create, rename, switch and delete work the same way
- `gizlet system ota status` — Show the running runtime and launcher releases; check and install work the same way

- **Linking** — Link against the runtime''s raylib with `-l:libraylib.so.600`. Dynamically linked programs run through the runtime''s `gizlet-run`, with its glibc and Mesa; static programs and scripts, such as `#!/usr/bin/bun`, run as they are.
- **Environment** — Apps get `GIZLET_SAVE_DIR` for their saves in the current profile, `GIZLET_LANG` and `GIZLET_SWAP_AB`. Save progress on SIGTERM: leaving an app sends it, then SIGKILL three seconds later.
- **Services** — A background program packaged with `"kind": "service"` runs under systemd as root, keeps its state in `GIZLET_STATE_DIR` and logs to the journal.

- [gizlet.toml and .gzl reference](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [Template repository](https://github.com/gizlet/template)
- [Launcher and the gizlet command](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [Runtime](https://github.com/gizlet/os/blob/main/runtime/README.md)
- [Gizlet OS source](https://github.com/gizlet/os)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (4, '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6', 'ja', 'Gizlet OS：ポケットの携帯機に Linux を', 'Gizlet OS は microSD カードから起動し、レトロ携帯機を小さな Linux コンピューターに変えます。読み取り専用の Debian ベース、アプリが共有するランタイム、そしてゲームパッドで操作するランチャーで構成されています。', '[携帯機にインストール](/install)

# 仕組み {#system}

3 つの層はそれぞれ独立してアップデートされます。ベースは安定したまま、ランタイムとランチャーはより頻繁に更新され、アプリやセーブデータはどの層にも含まれません。

**Launcher — ランチャー · 画面に見えるもの**

ホーム画面、ストア、設定、そして `gizlet` コマンド。Rust と raylib で書かれ、R36S の 640×480 画面や R36MAX2 の 1024×768 画面からパソコンのウィンドウ、4K モニターまで同じレイアウトで表示します。

- アプリ、バックグラウンドサービス、ストア
- SSH から使える `gizlet` コマンド
- 署名付きのオンラインアップデート

**Runtime — ランタイム · アプリが使う環境**

ランチャーとすべてのアプリが使う、バージョン付きのライブラリ一式です。glibc、Mesa 25.0（GPU には Panfrost、GPU ドライバーがない場合は llvmpipe）、libdrm、raylib 6.0 を含み、OpenGL ES 3.0 で描画します。ベースを更新してもアプリから見える環境は変わりません。

- ランタイム 1 はすべての arm64 Gizlet OS 機で動作
- 全プロファイル共通の読み取り専用 SquashFS イメージ
- ランチャーと一緒にアップデート

**Rootfs — ルートファイルシステム · 読み取り専用のベース**

arm64 版 Debian trixie と systemd を、バージョンを固定したパッケージからビルドし、TF1 のカードから読み取り専用でマウントします。カーネル、ドライバー、Wi-Fi、SSH、Bluetooth、オーディオ、スリープはこの層にあります。

- 書き込まれないので、フリーズや電池切れでも壊れません
- Bun を同梱：`/usr/bin/bun`
- カード書き込みツールで更新、データはそのまま

## カードの中身 {#cards}

- **TF1 · ブート** — パソコンでも開ける FAT パーティション。カーネルとブートファイルのほか、`setup.ini`、`authorized_keys`、起動ログが入ります。
- **TF1 · システム** — 読み取り専用の rootfs。
- **TF1 · データ** — `/data` にマウントされます。インストールしたアプリとサービス、ランタイム、ランチャーのリリース、本体の設定、すべてのプロファイル。
- **TF2** — ゲームなどを入れたあなた自身のカード。`/media/tf2` にマウントされます。Gizlet OS がフォーマットしたり何かを書き込んだりすることはありません。
- **eMMC** — R36MAX2 の内蔵ストレージ。純正の EmuELEC システムなどのパーティションが `/media/emmc/p<番号>` に読み取り専用でマウントされ、Gizlet OS が書き込むことはありません。

# ランチャーの使い方 {#guide}

起動すると最初に表示されるのがランチャーで、すべてゲームパッドで操作できます。ランチャーの表示言語は英語と簡体字中国語なので、以下では画面上の英語表記を使います。スクリーンショットは R36S の 4:3 サイズです。

## はじめに {#start}

- **Wi-Fi に接続** — Settings → Network を開いてネットワークを選び、画面キーボードでパスワードを入力します。次回からは起動時に自動で接続します。
- **日付と時刻を確認** — Wi-Fi につながると時計は自動で合います。Settings → Date & Time で *Automatic (Public IP)* を選ぶか、タイムゾーンを選びます。[日付と時刻](/blog/gizlet-os?lang=ja#time)を参照してください。
- **gizlet をインストール** — ホームからストアを開いてゲームをインストールします。友だちからリンクをもらったら、ストアで X を押して `rocket` のように入力します。
- **お気に入りに追加** — Apps や Services でアプリやサービスを選んで X を押すと、ホームに表示されます。

## ボタン操作 {#controls}

A で決定、B で戻ります。逆がよければ Settings → Controls で入れ替えられます。

- `十字キー` — フォーカスを移動
- `A` — 開く、選ぶ、起動する
- `B` — 戻る
- `L` または `R` — ページを切り替え。ストアではリストを切り替え
- `X` — ホームへの追加と解除。ストアではリンクからインストール
- `Y` — ストアを検索
- `音量ボタン` — 音量を変更。新しい音量で短い音が鳴ります
- `FN を 1 秒長押し` または `Select + Start を 2 秒` — どのアプリからでもランチャーに戻ります。アプリには先に終了が通知されるので、セーブできます。
- `電源ボタン` — スリープと復帰

## Home・Apps・Services {#pages}

ホームにはお気に入りが並び、その下のアイコンで Apps、Services、Store、Button Test、Settings、Power を開きます。お気に入りはプロファイルごとに保存されます。

![上にお気に入りのアプリが 3 つ、下にアイコンが並ぶ Gizlet ランチャーのホーム](/static/os/home.webp)

**Home：** 上にお気に入りのアプリとサービス、下に 6 つのアイコン。お気に入りのサービスはその操作画面を開きます。

![グリッドに並んだアプリ](/static/os/apps.webp)

**Apps：** インストールしたアプリをグリッドで表示し、最近遊んだものが先頭に来ます。A で起動します。

![Tailscale がお気に入りになっている、グリッドに並んだサービス](/static/os/services.webp)

**Services：** Tailscale などのバックグラウンドプログラム。開くと状態の確認、開始と停止、起動時に開始するかどうかの設定ができます。

![コントローラーの図とスティックの値を表示する Button Test](/static/os/button-test.webp)

**Button Test：** すべてのボタン、スティック、トリガーが光ります。B を長押しすると戻ります。

## ストア {#store}

- **見る・探す** — gizlet.io のおすすめカードとリスト。アカウントは不要です。左右でカードを移動、L/R でリストを切り替え、Y で検索します。
- **リンクからインストール** — X を押して `rocket` や `gizlet.io/rocket` のような短縮リンク、または GitHub リポジトリを入力します。ストアに掲載されていない gizlet もこの方法でインストールできます。サービスは root で動作し起動時に始まることがあるため、事前に確認があります。
- **アップデート** — アップデートのある gizlet が *Update All* ボタンとともに先頭に並びます。自分で選ぶまで更新はされません。
- **ダウンロード** — 遊んでいる間もダウンロードは続き、接続が切れても再開します。Settings → Store でキューを確認でき、タスクを選ぶとキャンセルできます。
- **ミラー** — ストアはパブリック IP から近いミラーを選びます。Settings → Store で使用中のミラーを確認でき、独自のミラーも指定できます。

## 設定 {#settings}

左にカテゴリー、右にその項目が表示されます。

- **Network** — Wi-Fi のオン・オフ、ネットワークへの接続と削除、IP アドレスの確認。
- **SSH** — リモートログインをオンにし、root のパスワードを設定し、`ssh root@gizlet-a1b2.local` のようなログインコマンドを確認します。 [詳しく](/blog/gizlet-os?lang=ja#developers)
- **Display** — 明るさと、ダーク・ライトのテーマ。
- **Sound** — 音量と操作音。
- **Battery** — 残量、消費電力、残り時間、ステータスバーのパーセント表示、スリープまでの時間。 [詳しく](/blog/gizlet-os?lang=ja#power)
- **Controls** — A/B の入れ替え、接続中のコントローラー、Button Test。
- **Language** — 英語または簡体字中国語、もしくはシステムに合わせる。
- **Date & Time** — ネットワーク時刻、24 時間表示、タイムゾーン。 [詳しく](/blog/gizlet-os?lang=ja#time)
- **Storage** — TF1 のデータパーティションと TF2 カードの使用量と空き容量。 [詳しく](/blog/gizlet-os?lang=ja#storage)
- **System** — 本体の情報、ホスト名、システムアップデート。 [詳しく](/blog/gizlet-os?lang=ja#updates)
- **Store** — ダウンロードキュー、パブリック IP、ストアのミラー。 [詳しく](/blog/gizlet-os?lang=ja#store)
- **Profiles** — プロファイルの作成、名前の変更、切り替え、削除。 [詳しく](/blog/gizlet-os?lang=ja#profiles)

![接続中のネットワークと近くのネットワークを表示する Wi-Fi 設定](/static/os/wifi.webp "Network")

![SSH が有効で、ホスト名と IP アドレスでのログイン例を表示する画面](/static/os/ssh.webp "SSH")

![明るさのスライダーとテーマを表示する Display 設定](/static/os/display.webp "Display")

![消費電力、推定残り時間、2 つのスリープ時間を表示する Battery 設定](/static/os/battery.webp "Battery")

## 日付と時刻 {#time}

時計の表示は 2 つの設定で決まります。ネットワーク時刻が時計そのものを合わせ、タイムゾーンが表示のしかたを決めます。

![Date & Time 設定。ネットワーク時刻は同期済み、24 時間表示はオン、タイムゾーンは Automatic (Public IP) で現在 UTC+08:00 Beijing, Shanghai](/static/os/time.webp)

- **ネットワーク時刻** — Wi-Fi につながると `time.apple.com`、次に `ntp.aliyun.com` から時刻を合わせ、*Synchronized* と表示します。再起動しても時計チップが時刻を保ちます。
- **自動タイムゾーン** — *Automatic (Public IP)* を選ぶと、ランチャーがパブリック IP からタイムゾーンを調べ、動作中もときどき確認し直します。結果は *Current Time Zone* に表示されます。オフラインのときは直前のタイムゾーンを使います。
- **手動で選ぶ** — 一覧から UTC+09:00 Tokyo などを選ぶと手動設定になり、自動検出はオフになります。一度も選んでいない間は UTC です。
- **保存される場所** — タイムゾーンは本体の設定で、すべてのプロファイルで共通です。再起動やアップデート後も保たれます。24 時間表示はプロファイルごとの設定です。タイムゾーンを変えると時計はすぐに切り替わります。
- **初回起動の前に** — ランチャーを使わずに設定するには、カードのブートパーティションに `setup.ini` を置き、`timezone=Asia/Tokyo` のような行を書きます。

- **数分ずれている？** — ネットワーク時刻がまだ合っていません。Wi-Fi に接続し、*Network Time* が *Synchronized* になるまで待ちます。
- **何時間もずれている？** — タイムゾーンが違います。*Automatic (Public IP)* を選んでください。VPN やプロキシを使っている場合は、その経由先の場所で判定されるので手動で選びます。

## ストレージ {#storage}

![Storage 設定。TF1 データパーティションは 36% 使用、TF2 拡張カードは 94% 使用で赤く表示](/static/os/storage.webp)

- **TF1 データパーティション** — インストールしたアプリ、サービス、セーブデータ、設定が入ります。書き込みツールがカードいっぱいまで広げます。
- **TF2 カード** — ゲームなどのあなたのファイルが `/media/tf2` に入ります。カードがないときは *Not mounted* と表示されます。
- **空きが少ないとき** — カードごとに使用率、使用量と総容量、空き容量を表示し、ランチャーの動作中は更新されます。空きが 10% を切るとバーが赤くなります。

## プロファイル {#profiles}

携帯機で遊ぶ人それぞれがプロファイルを持てます。アカウントもログインも不要です。最初のプロファイルの名前は Default で、変更できます。

**プロファイルごとに保存**

- ランチャーの設定：テーマ、言語、A/B 入れ替え、24 時間表示、操作音
- お気に入りと最近遊んだ順番
- 各アプリのセーブデータと設定
- 各サービスの状態と、起動時に開始するサービス
- ホームフォルダー `/home`

**本体で共通**

- インストールしたアプリ、サービス、ランタイム
- Wi-Fi、Bluetooth、SSH
- 明るさ、音量、スリープまでの時間
- タイムゾーンとホスト名

Settings → Profiles で管理します。切り替えると現在のプロファイルのサービスを止めてから、新しいプロファイルで再起動します。使用中のプロファイルは削除できません。

## 電源とスリープ {#power}

![Sleep、Restart、Power Off が並ぶ電源メニュー](/static/os/power.webp)

- **電源メニュー** — Sleep、Restart、Power Off。*Quit the Launcher* は開発用で、本体をリカバリーシェルに切り替えます。
- **スリープ** — 電源ボタンでスリープし、もう一度押すと復帰します。操作がないとき、バッテリーでは 5 分後にスリープし、充電中はスリープしないのが初期設定です。どちらも Settings → Battery で変えられます。スリープの 15 秒前に画面が暗くなります。
- **復帰したあと** — Wi-Fi は 1 秒ほどで再接続します。スリープ前に開いていた SSH セッションは切断されます。

# アップデートと復旧 {#updates}

- **システムアップデート** — Settings → System → System updates で gizlet.io を確認し、新しいランタイムとランチャーをまとめてダウンロードして再起動を促します。新しいランチャーが最初の画面を描けなければ、以前の組み合わせに戻し、設定画面でそのことを知らせます。
- **カードの更新** — カーネル、ブートファイル、読み取り専用のベースはカード書き込みツールで更新します。[Gizlet デスクトップアプリ](/install#desktop)の書き込み画面でデータを保持する更新を選びます。アプリ、セーブデータ、Wi-Fi、設定は残ります。
- **起動しないとき** — シリアルケーブルがなくても、カードのブートパーティションにある `uboot.log` と `gizlet.log` で前回の起動がどこまで進んだかわかります。純正カードはバックアップとして残しておきましょう。

# 開発者向け {#developers}

gizlet は `.gzl` にパッケージされたネイティブな Linux プログラムで、GitHub リポジトリの `gizlet.toml` で記述されます。設定で SSH をオンにし、root でログインして使います。

- `gizlet install FILE.gzl` — アプリやサービスをインストール・更新
- `gizlet list` — インストール済みのアプリを一覧表示
- `gizlet start ID` — ランチャーにアプリを起動させ、終了後に戻る
- `gizlet store install LINK` — 短縮リンクや GitHub リポジトリからインストール
- `gizlet service status ID` — サービスの状態を表示。logs、start、stop、enable、disable も同じ形式
- `gizlet profile list` — プロファイルを一覧表示。create、rename、switch、delete も同じ形式
- `gizlet system ota status` — 実行中のランタイムとランチャーのリリースを表示。check、install も同じ形式

- **リンク** — ランタイムの raylib には `-l:libraylib.so.600` でリンクします。動的リンクのプログラムはランタイムの `gizlet-run` から、その glibc と Mesa で動きます。静的プログラムや `#!/usr/bin/bun` などのスクリプトはそのまま動きます。
- **環境変数** — アプリには `GIZLET_SAVE_DIR`（現在のプロファイルのセーブ先）、`GIZLET_LANG`、`GIZLET_SWAP_AB` が渡されます。SIGTERM を受けたらセーブしてください。アプリを抜けるとまず SIGTERM、3 秒後に SIGKILL が送られます。
- **サービス** — `"kind": "service"` でパッケージしたバックグラウンドプログラムは systemd により root で動作し、状態を `GIZLET_STATE_DIR` に保存し、ログを journal に書きます。

- [gizlet.toml と .gzl の仕様](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [テンプレートリポジトリ](https://github.com/gizlet/template)
- [ランチャーと gizlet コマンド](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [ランタイム](https://github.com/gizlet/os/blob/main/runtime/README.md)
- [Gizlet OS のソースコード](https://github.com/gizlet/os)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (4, '7546c759900357135f0cb5660a2e7191cf5a0f26d1e1c8f8f9e3d6f91cddedc6', 'zh-TW', '質子 OS：裝進口袋的掌機 Linux', '質子 OS（Gizlet OS）從 microSD 卡開機，把復古掌機變成一台小小的 Linux 電腦：唯讀的 Debian 基底、應用程式共用的執行環境，再加上一個用手把操作的啟動器。', '[安裝到掌機](/install)

# 系統構成 {#system}

系統分成三層，各自獨立更新：基底保持穩定，執行環境和啟動器更新得更快；你的應用程式和存檔不放在其中任何一層。

**Launcher — 啟動器 · 你看到的介面**

首頁、商店和設定，以及 `gizlet` 指令。以 Rust 和 raylib 撰寫，同一套版面適用 R36S 的 640×480 螢幕、R36MAX2 的 1024×768 螢幕、電腦視窗和 4K 螢幕。

- 應用程式、背景服務和商店
- 透過 SSH 使用 `gizlet` 指令
- 經簽章驗證的線上更新

**Runtime — 執行環境 · 應用程式依賴的環境**

啟動器和所有應用程式共用的一組帶版本號的函式庫：glibc、Mesa 25.0（GPU 用 Panfrost，沒有 GPU 驅動時用 llvmpipe）、libdrm 和 raylib 6.0，透過 OpenGL ES 3.0 繪製。更新基底不會改變應用程式看到的環境。

- 執行環境 1 適用於所有 arm64 的質子 OS 裝置
- 一個唯讀 SquashFS 映像檔，所有個人檔案共用
- 與啟動器一起更新

**Rootfs — 根檔案系統 · 唯讀基底**

arm64 的 Debian trixie 和 systemd，由鎖定版本的套件建置，從 TF1 卡以唯讀方式掛載。核心、驅動程式、Wi-Fi、SSH、藍牙、音訊和睡眠都在這一層。

- 不會被寫入，當機或沒電也不會損壞
- 內建 Bun：`/usr/bin/bun`
- 用燒錄工具更新，資料保留

## 記憶卡裡有什麼 {#cards}

- **TF1 · 開機分割區** — FAT 分割區，電腦上可以直接開啟：核心和開機檔案，以及 `setup.ini`、`authorized_keys` 和開機記錄。
- **TF1 · 系統分割區** — 唯讀的 rootfs。
- **TF1 · 資料分割區** — 掛載在 `/data`：已安裝的應用程式和服務、執行環境、啟動器版本、裝置設定和所有個人檔案。
- **TF2** — 你自己的記憶卡，例如放遊戲的卡，掛載在 `/media/tf2`。質子 OS 不會格式化它，也不會在裡面寫入東西。
- **eMMC** — R36MAX2 的內建儲存空間。它的分割區（例如原廠的 EmuELEC 系統）以唯讀方式掛載在 `/media/emmc/p<編號>`，質子 OS 不會在裡面寫入東西。

# 啟動器使用指南 {#guide}

開機後看到的就是啟動器，所有操作都能用手把完成。啟動器介面提供簡體中文和英文；截圖依 R36S 的 4:3 螢幕尺寸擷取。

## 第一次使用 {#start}

- **連上 Wi-Fi** — 開啟 設定 → 網路，選擇網路，用螢幕鍵盤輸入密碼。之後每次開機都會自動連線。
- **確認日期與時間** — 連網後時間會自動校正。在 設定 → 日期與時間 選擇 *自動（依公用 IP）*，或手動選擇時區。詳見[日期與時間](/blog/gizlet-os?lang=zh-TW#time)。
- **安裝一個 gizlet** — 從首頁開啟商店，安裝一個遊戲。朋友傳來連結？在商店按 X 輸入，例如 `rocket`。
- **加入首頁** — 在 應用程式 或 服務 頁面選取一項按 X，它就會出現在首頁。

## 按鍵操作 {#controls}

A 確認，B 返回。習慣反過來？在 設定 → 控制器 交換 A/B 鍵。

- `方向鍵` — 移動焦點
- `A` — 開啟、選擇或啟動
- `B` — 返回
- `L` 或 `R` — 換頁；在商店中切換清單
- `X` — 加入或移出首頁；在商店中依連結安裝
- `Y` — 搜尋商店
- `音量鍵` — 調整音量，並以新音量播放提示音
- `按住 FN 1 秒` 或 `Select + Start 2 秒` — 離開任何應用程式，回到啟動器。會先通知應用程式結束，讓它有機會存檔。
- `電源鍵` — 睡眠與喚醒

## 首頁、應用程式與服務 {#pages}

首頁顯示你加星號的項目，下方一排圖示依序開啟 應用程式、服務、商店、按鍵測試、設定 和 電源。星號依個人檔案分別保存。

![Gizlet 啟動器首頁，上方三個加星號的應用程式，下方一排圖示](/static/os/home.webp)

**首頁：** 上方是加星號的應用程式和服務，下方是六個圖示。加星號的服務會直接開啟它的控制頁。

![以格狀排列的應用程式](/static/os/apps.webp)

**應用程式：** 所有已安裝的應用程式排成格狀，最近玩過的在前。按 A 啟動。

![以格狀排列的服務，Tailscale 已加星號](/static/os/services.webp)

**服務：** 像 Tailscale 這樣的背景程式。開啟後可以查看狀態、啟動或停止，並設定是否開機啟動。

![按鍵測試，顯示手把示意圖和搖桿數值](/static/os/button-test.webp)

**按鍵測試：** 每個按鍵、搖桿和扳機都會亮起。按住 B 離開。

## 商店 {#store}

- **瀏覽與搜尋** — 來自 gizlet.io 的精選卡片和清單，不需要帳號。左右鍵瀏覽卡片，L/R 切換清單，Y 搜尋。
- **依連結安裝** — 按 X 輸入短連結（如 `rocket`、`gizlet.io/rocket`）或 GitHub 儲存庫。未上架的 gizlet 也能這樣安裝。服務以 root 執行、可能開機啟動，安裝前會先確認。
- **更新** — 有更新的 gizlet 會單獨排在最前面，並附有 *全部更新* 按鈕。不按就不會更新。
- **下載** — 玩遊戲時下載會繼續，斷線後能接續下載。設定 → 商店 顯示下載佇列，選取工作即可取消。
- **鏡像站** — 商店會依公用 IP 選擇就近的鏡像站。設定 → 商店 顯示正在使用的鏡像站，也可以填入你自己的。

## 設定 {#settings}

左側是分類，右側是對應的選項。

- **網路** — 開啟 Wi-Fi，連線或忘記網路，查看 IP 位址。
- **SSH** — 開啟遠端登入，設定 root 密碼，查看登入指令，例如 `ssh root@gizlet-a1b2.local`。 [詳情](/blog/gizlet-os?lang=zh-TW#developers)
- **顯示** — 螢幕亮度，深色或淺色主題。
- **聲音** — 音量和介面音效。
- **電池** — 電量、耗電、剩餘時間、狀態列電量百分比和自動睡眠時間。 [詳情](/blog/gizlet-os?lang=zh-TW#power)
- **控制器** — 交換 A/B 鍵，查看已連接的控制器，開啟按鍵測試。
- **語言** — 簡體中文或英文，也可以跟隨系統。
- **日期與時間** — 網路校時、24 小時制和時區。 [詳情](/blog/gizlet-os?lang=zh-TW#time)
- **儲存空間** — TF1 資料分割區和 TF2 擴充卡的已用和可用空間。 [詳情](/blog/gizlet-os?lang=zh-TW#storage)
- **系統** — 本機資訊、主機名稱和系統更新。 [詳情](/blog/gizlet-os?lang=zh-TW#updates)
- **商店** — 下載佇列、公用 IP 和商店鏡像站。 [詳情](/blog/gizlet-os?lang=zh-TW#store)
- **個人檔案** — 新增、重新命名、切換和刪除個人檔案。 [詳情](/blog/gizlet-os?lang=zh-TW#profiles)

![Wi-Fi 設定，顯示已連線的網路和附近的網路](/static/os/wifi.webp "網路")

![已開啟 SSH，顯示以主機名稱和 IP 位址登入的範例指令](/static/os/ssh.webp "SSH")

![顯示設定，包含亮度滑桿和主題](/static/os/display.webp "顯示")

![電池設定，顯示耗電、預估剩餘時間和兩個自動睡眠時間](/static/os/battery.webp "電池")

## 日期與時間 {#time}

時鐘顯示什麼由兩項設定決定：網路校時負責把時間校正，時區決定時間怎麼顯示。

![日期與時間設定：網路校時已同步，24 小時制已開啟，時區為自動（依公用 IP），目前為 UTC+08:00 北京、上海](/static/os/time.webp)

- **網路校時** — 連上 Wi-Fi 後，掌機先向 `time.apple.com`、再向 `ntp.aliyun.com` 校正時間，並顯示 *已同步*。時鐘晶片會在重新開機後保留時間。
- **自動時區** — 選擇 *自動（依公用 IP）* 後，啟動器會依公用 IP 查詢時區，執行期間也會定期再查。*目前時區* 顯示查到的結果；離線或查詢失敗時沿用上一次的時區。
- **手動選擇** — 在清單中選一個時區（例如 UTC+08:00 台北）即為手動設定，同時關閉自動偵測。從未設定時使用 UTC。
- **保存在哪** — 時區屬於整台掌機：所有個人檔案共用，重新開機和更新後都會保留。24 小時制是每個個人檔案自己的設定。切換時區後時鐘立即更新。
- **開機前設定** — 不進啟動器也能設定：在記憶卡的開機分割區放一個 `setup.ini`，寫入 `timezone=Asia/Taipei` 這樣的一行。

- **差了幾分鐘？** — 還沒完成網路校時。連上 Wi-Fi，等 *網路校時* 顯示 *已同步*。
- **差了整整幾小時？** — 時區不對。選擇 *自動（依公用 IP）*；如果使用 VPN 或代理伺服器，查到的是代理的位址，請手動選擇時區。

## 儲存空間 {#storage}

![儲存空間設定：TF1 資料分割區已用 36%，TF2 擴充卡已用 94% 並顯示為紅色](/static/os/storage.webp)

- **TF1 資料分割區** — 已安裝的應用程式、服務、存檔和設定都在這裡。燒錄工具會把它擴展到佔滿整張卡。
- **TF2 擴充卡** — 你自己的檔案，例如遊戲，在 `/media/tf2`。沒有插卡時顯示 *未掛載*。
- **空間不足** — 每張卡顯示已用百分比、已用 / 總容量和可用空間，啟動器執行時會更新。可用空間低於 10% 時進度列變紅。

## 個人檔案 {#profiles}

每個玩這台掌機的人都可以有自己的個人檔案，不需要帳號或登入。第一個個人檔案叫「預設」，可以重新命名。

**每個個人檔案各自保存**

- 啟動器設定：主題、語言、A/B 互換、24 小時制和音效
- 加星號的項目和最近玩過的順序
- 每個應用程式的存檔和設定
- 每個服務的狀態，以及哪些服務開機啟動
- 主目錄 `/home`

**整台掌機共用**

- 已安裝的應用程式、服務和執行環境
- Wi-Fi、藍牙和 SSH
- 亮度、音量和自動睡眠時間
- 時區和主機名稱

在 設定 → 個人檔案 中管理。切換時會先停止目前個人檔案的服務，再重新開機進入新的個人檔案。使用中的個人檔案不能刪除。

## 電源與睡眠 {#power}

![電源選單：睡眠、重新開機和關機](/static/os/power.webp)

- **電源選項** — 睡眠、重新開機、關機。*退出 launcher* 供開發使用，會把掌機交給復原終端機。
- **睡眠** — 按電源鍵睡眠，再按一次喚醒。沒有操作時，使用電池預設 5 分鐘後自動睡眠，充電時預設不睡眠，都可以在 設定 → 電池 修改。睡眠前 15 秒螢幕會先變暗。
- **喚醒之後** — Wi-Fi 大約一秒內重新連線。睡眠前開啟的 SSH 連線會中斷。

# 更新與復原 {#updates}

- **系統更新** — 設定 → 系統 → 系統更新 會檢查 gizlet.io，把新的執行環境和啟動器一起下載，然後提示重新開機。新啟動器畫不出第一個畫面時，掌機會退回上一組版本，並在設定中說明。
- **更新整張卡** — 核心、開機檔案和唯讀基底由燒錄工具更新：開啟 [Gizlet 桌面程式](/install#desktop)，在燒錄頁面選擇保留資料的更新方式。應用程式、存檔、Wi-Fi 和設定都會保留。
- **無法開機時** — 沒有序列線時，記憶卡開機分割區裡的 `uboot.log` 和 `gizlet.log` 會記錄上次開機進行到哪一步。原廠卡請保留作為備份。

# 開發者 {#developers}

一個 gizlet 是一個原生 Linux 程式，打包為 `.gzl`，由 GitHub 儲存庫裡的 `gizlet.toml` 描述。在設定中開啟 SSH，以 root 登入即可使用以下指令。

- `gizlet install FILE.gzl` — 安裝或更新應用程式或服務
- `gizlet list` — 列出已安裝的應用程式
- `gizlet start ID` — 讓啟動器執行一個應用程式，結束後回到啟動器
- `gizlet store install LINK` — 依短連結或 GitHub 儲存庫安裝
- `gizlet service status ID` — 查看服務狀態；logs、start、stop、enable、disable 用法相同
- `gizlet profile list` — 列出個人檔案；create、rename、switch、delete 用法相同
- `gizlet system ota status` — 查看執行中的執行環境和啟動器版本；check、install 用法相同

- **連結** — 以 `-l:libraylib.so.600` 連結執行環境的 raylib。動態連結的程式透過執行環境的 `gizlet-run` 啟動，使用它的 glibc 和 Mesa；靜態程式和指令稿（例如 `#!/usr/bin/bun`）直接執行。
- **環境變數** — 應用程式會取得 `GIZLET_SAVE_DIR`（目前個人檔案中的存檔目錄）、`GIZLET_LANG` 和 `GIZLET_SWAP_AB`。請在收到 SIGTERM 時存檔：離開應用程式會先送出它，三秒後再送出 SIGKILL。
- **背景服務** — 以 `"kind": "service"` 打包的背景程式由 systemd 以 root 執行，狀態保存在 `GIZLET_STATE_DIR`，記錄寫入 journal。

- [gizlet.toml 與 .gzl 規格](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [範本儲存庫](https://github.com/gizlet/template)
- [啟動器與 gizlet 指令](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [執行環境](https://github.com/gizlet/os/blob/main/runtime/README.md)
- [質子 OS 原始碼](https://github.com/gizlet/os)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (5, 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2', 'ja', '携帯機ランチャーの使い方：操作・ホーム・ストア・設定', 'Gizlet OS ランチャー本体の操作ガイドです。ボタン操作、ホームのお気に入り、ストアと更新チャンネル、プロフィールとキッズモード、各種設定、オンライン更新を説明します。', '携帯機で Gizlet OS を起動すると、ランチャーの**ホーム**がそのまま開きます。すべての画面がゲームパッド操作を前提に作られており、キーボードやマウスは不要です。このガイドではランチャー本体の機能だけを扱い、個別のゲームやアプリ、サービスについてはそれぞれのストアページをご覧ください。

# 基本操作

- **十字キー／左スティック** — シェルフ、グリッド、メニューのフォーカスを移動します。
- **L / R** — グリッドを 2 行ずつスクロールしたり、タブを切り替えたりします。
- **A** — 開く・決定します。
- **B** — ひとつ前の画面に戻ります。
- **X** — 選択中の項目をお気に入り登録／解除して**ホーム**に固定します。**ストア**では **X** で**直接検索**（GitHub の `owner/repo` または短縮 ID）を開きます。
- **Y** — インストール済み項目の詳細（バージョン、更新チャンネル、ストアページ、アンインストール）を開きます。**ストア**では **Y** でキーワード検索します。
- **音量キー** — ゲーム中を含めいつでもスピーカー／イヤホン音量を調整できます。短押しで 5% 刻み、長押しで連続変化します。
- **Home（Fn キー）** — 実行中のアプリ（またはサービスの設定画面）を終了し、ランチャーの元の位置に戻ります。

決定・キャンセルの配置を変えたいときは、**設定 → 操作（Controls）**で **A/B 入替**を切り替えてください。ランチャーと `GIZLET_SWAP_AB` に対応するアプリへ即座に反映されます。

![お気に入り項目と下部のシステムアイコンが並ぶホーム画面](/static/os/home.webp "ホームの上部にお気に入り項目、下部にゲーム・アプリ・サービス・ストア・ボタンテスト・設定・電源が並びます。")

# ホーム・ゲーム・アプリ・サービス

- **ホーム** — お気に入りを 4 つ並べて表示し、下部に**ゲーム**・**アプリ**・**サービス**・**ストア**・**ボタンテスト**・**設定**・**電源**のアイコンを配置します。
- **ゲーム**・**アプリ** — インストール済みのプログラムが 4 列グリッドで並びます。**A** で起動、**X** でホームへ固定、**Y** で詳細表示と**アンインストール**ができます。アンインストールしても各プロフィールのセーブデータは残ります。
- **サービス** — バックグラウンドで動くサービスを管理します。**A** または **Y** で状態を確認し、**実行中**・**起動時に開始**の切り替えや、**設定を開く**からサービス専用の設定画面を開けます。
- **ボタンテスト** — ボタン、スティック、トリガーを押すと画面上の携帯機イラストが反応します。戻る長押しで終了します。

![4 列グリッドで表示されたインストール済みアプリ一覧](/static/os/apps.webp "ゲーム・アプリ・サービス一覧では十字キーや L/R で移動し、X でお気に入り、Y で詳細を開けます。")

# ストアと更新チャンネル

**ストア**では注目の作品やアップデート一覧を見られるほか、**Y** で検索、**X** で GitHub リポジトリ（`owner/repo`）や短縮 ID から直接開けます。閲覧とインストールにアカウントは不要です。

ストアから入れた各 gizlet は、携帯機全体で 2 つの更新チャンネルのどちらかを選びます。

- **安定版（Stable）** — 最新の正式リリースを追います（新規インストールの既定）。
- **開発版（Dev）** — 開発ビルドも含めて最新版を追います。タイルの左上に **DEV** バッジが付きます。開発版のみ公開されている作品は **Dev** 表示になり、自動的に開発版チャンネルで入ります。

インストール済み項目で **Y** を押し、**更新チャンネル**からいつでも切り替えられます。開発版から古い安定版へ戻すときは**安定版に戻す**と表示され、セーブデータを残したままパッケージを入れ替えます。

# 主な設定項目

**設定**でカテゴリを選んで **A** で開き、**B** で戻ります。

![明るさやダーク・ライトテーマを選ぶディスプレイ設定画面](/static/os/display.webp "設定から明るさ、ダーク／ライトテーマ、表示言語を変更できます。")

- **ディスプレイ・サウンド・言語** — 画面の明るさ、**ダーク**／**ライト**テーマ、音量、プロフィールごとの表示言語を設定します。
- **ネットワーク・Wi-Fi・SSH** — Wi-Fi や有線・モバイル通信の接続状況とローカル／グローバル IP を確認し、画面キーボードで Wi-Fi に接続します。**SSH** のオン／オフと `.local`・IP の接続コマンドも確認でき、**Gizlet サービス**から地域や公式ミラー（`gizlet.io` / `gizlet.cc`）を選べます。
- **日付と時刻** — 既定ではグローバル IP の地域からタイムゾーンを自動設定し、オフライン時は前回の設定を維持します。手動固定も可能です。
- **Gizlet アカウント** — [デバイスログイン](/blog/device-sign-in)で携帯機を紐づけると、ダウンロードが [Fame](/blog/earn-fame) に計上されます。サイトで [OpenRouter](/blog/openrouter) を連携していれば、ここで**アプリの AI 利用を許可**をオンにできます。
- **プロフィールとキッズモード** — 家族それぞれにプロフィールを作り、セーブデータ・お気に入り・言語・設定を分けつつ、インストール済みアプリは共有できます。4〜8 桁の PIN で**ペアレンタルコントロール**を有効にすると、許可したアプリだけが並ぶ緑色のキッズ向けランチャーになり、別プロフィールへの切り替えには PIN が必要になります。
- **バッテリー・電源・ストレージ** — バッテリー残量、推定残り時間、データ領域の使用量を確認し、バッテリー時（既定 5 分）と充電時それぞれのスリープ時間を設定できます。ホームの**電源**から**スリープ**・**再起動**・**電源オフ**を行えます。
- **プリンター** — 同じネットワーク上の IPP Everywhere / AirPrint 対応プリンターを自動検出（または `ipp://` アドレスで追加）し、既定のプリンターと用紙サイズ、テスト印刷、ジョブのキャンセルを管理できます。

# システム更新と自動復旧

**設定 → システム → システムアップデート**で、署名済みのランチャーとランタイム更新を確認できます。**バックグラウンドでダウンロード**を選べば遊んだまま取得でき、準備が整ったら**再起動して更新を完了**を選びます。システム更新も安定版／開発版を選べます。

新しいランチャーが最初のフレームを描画できなかった場合、Gizlet OS は直前の正常なランチャーとランタイムの組み合わせへ自動で戻し、設定画面で通知します。読み取り専用のベースシステムやカーネルを更新するときは、PC の [Gizlet デスクトップアプリ](/blog/flash-gizlet-os-r36s)でデータを保持する更新を実行してください。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (5, 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2', 'zh-CN', '掌机启动器使用说明：按键、首页、商店与设置', '质子 OS 启动器本身的功能说明：手柄操作、首页收藏、商店与更新通道、档案与儿童模式、各项设置和系统在线更新。', '掌机装好质子 OS 开机后，直接进入的就是启动器的**首页**。整个界面都为手柄操作设计，不需要键盘和鼠标。这篇只讲启动器本身的功能；各个游戏、应用和后台服务请看它们在商店里的详情页。

# 按键与导航

- **十字键或左摇杆** — 在书架、网格和菜单间移动焦点。
- **L / R** — 在列表里一次翻两行，或在标签页间切换。
- **A** — 打开或确认。
- **B** — 返回上一级。
- **X** — 收藏或取消收藏当前项目（收藏后会固定在**首页**）；在**商店**里按 **X** 打开**直接查找**（输入 GitHub `owner/repo` 或短 ID）。
- **Y** — 查看已安装项目的详情（版本、更新通道、商店页、卸载）；在**商店**里按 **Y** 搜索。
- **音量键** — 在任意界面（包括游戏内）调节扬声器或耳机音量。轻按每次 5%，长按连续调节。
- **Home（Fn 键）** — 退出当前前台程序（或服务的设置程序），回到启动器离开时的位置。

如果习惯不同的 A/B 确认键位置，可在**设置 → 按键（Controls）**里切换 **A/B 互换**，启动器和读取 `GIZLET_SWAP_AB` 的应用都会立刻生效。

![质子 OS 启动器首页，上方是收藏项目，下方是系统入口图标](/static/os/home.webp "首页上方显示已收藏的项目，下方依次是游戏、应用、服务、商店、按键测试、设置和电源。")

# 首页、游戏、应用与服务

- **首页** — 每次展示四个收藏项目，下方放着**游戏**、**应用**、**服务**、**商店**、**按键测试**、**设置**和**电源**入口。
- **游戏**与**应用** — 四列网格展示已安装的前台程序。按 **A** 启动，按 **X** 收藏到首页，按 **Y** 查看详情或**卸载**。卸载只会删除程序包，每个档案里的存档都会保留。
- **服务** — 已安装的后台服务。按 **A** 或 **Y** 查看运行状态、切换**运行中**与**开机自启**，或选择**打开设置**进入服务自带的全屏设置界面。
- **按键测试** — 按下任意按键、摇杆或扳机键，画面上的掌机图示会同步亮起。长按返回退出。

![四列网格展示已安装的应用列表](/static/os/apps.webp "在游戏、应用和服务列表中用十字键或 L/R 翻页，按 X 收藏，按 Y 查看详情。")

# 商店与更新通道

打开**商店**可以浏览精选、查看可用更新，按 **Y** 搜索，或按 **X** 通过 GitHub 仓库名（`owner/repo`）或短 ID 直接查找。浏览和安装不需要登录账号。

每个从商店安装的 gizlet 都可以选择自己的更新通道（全设备所有档案共用）：

- **稳定版（Stable）** — 只跟进正式稳定版（新安装的默认通道）。
- **开发版（Dev）** — 同时跟进开发版，图标左上角会带 **DEV** 标记。还没有稳定版的作品会标为 **Dev**，安装后自动走开发版。

在已安装项目上按 **Y** 打开详情，选择**更新通道**即可随时切换。从开发版切回稳定版时，如果稳定版版本号更旧，系统会提示**切回稳定版**，替换程序包但保留所有档案的存档。

# 常用设置一览

在**设置**里按 **A** 进入分类，按 **B** 返回：

![显示设置界面，可调节亮度和深浅主题](/static/os/display.webp "在设置中调节屏幕亮度、深色/浅色主题和界面语言。")

- **显示、声音与语言** — 调节屏幕亮度、切换**深色**或**浅色**主题、调节音量，并按档案选择中文或英文界面。
- **网络、Wi-Fi 与 SSH** — 查看 Wi-Fi、有线或蜂窝网络状态及局域网/公网 IP；用屏幕键盘连接 Wi-Fi；开关 **SSH**（页面直接给出 `.local` 和 IP 登录命令）；在 **Gizlet 服务**里可按公网 IP 自动或手动选择地区和官方镜像（如 `gizlet.io` 或 `gizlet.cc`）。
- **日期与时间** — 默认按公网 IP 自动匹配时区，离线时保持上次时区，也可手动指定固定时区。
- **Gizlet 账号** — 通过[设备登录](/blog/device-sign-in)绑定你的账号，让掌机下载计入 [Fame](/blog/earn-fame)；在官网连好 [OpenRouter](/blog/openrouter) 后，在这里打开**允许 app 使用 AI**。
- **档案与儿童模式** — 同一台掌机可以建多个档案，各自的存档、收藏、语言和设置互不干扰，已安装的程序共用。给某个档案打开**家长控制**并设 4–8 位数字 PIN 后，该档案会进入精简的绿色儿童桌面，只显示允许的应用；切回其他档案需要输入家长 PIN。
- **电池、电源与存储** — 查看电量、预计续航和数据分区已用空间，分别设置电池供电（默认 5 分钟）与充电时的自动休眠时间。在首页打开**电源**可选择**休眠**、**重启**或**关机**。
- **打印机** — 自动发现局域网里的 IPP Everywhere 和 AirPrint 打印机（或输入 `ipp://` 地址手动添加），设置默认打印机和纸张、打印测试页、查看和取消任务。

# 系统更新与自动恢复

进入**设置 → 系统 → 系统更新**可以检查带签名的启动器和运行时更新。选择**后台下载**后，可以继续玩游戏，下载校验完成后再点**重启以完成更新**。系统更新也支持切换稳定版和开发版通道。

如果新版启动器没能顺利画出第一帧画面，质子 OS 会自动回退到上一个可用版本，并在设置里提示已回滚。需要更新只读系统底座、内核和引导文件时，请在电脑上打开 [Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)，选择保留数据的更新方式。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (5, 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2', 'zh-TW', '掌機啟動器使用說明：按鍵、首頁、商店與設定', '質子 OS 啟動器本身的功能說明：手把操作、首頁收藏、商店與更新通道、檔案與兒童模式、各項設定和系統線上更新。', '掌機裝好質子 OS 開機後，會直接進入啟動器的**首頁**。整個介面皆為手把操作設計，不需要鍵盤或滑鼠。這篇只介紹啟動器本身的功能；個別遊戲、應用程式和背景服務請查看它們在商店裡的詳情頁。

# 按鍵與導覽

- **十字鍵或左搖桿** — 在書架、格狀清單與選單間移動焦點。
- **L / R** — 在清單中一次捲動兩列，或在分頁間切換。
- **A** — 開啟或確認。
- **B** — 返回上一層。
- **X** — 收藏或取消收藏目前項目（收藏後會固定在**首頁**）；在**商店**裡按 **X** 開啟**直接尋找**（輸入 GitHub `owner/repo` 或短 ID）。
- **Y** — 查看已安裝項目的詳情（版本、更新通道、商店頁、解除安裝）；在**商店**裡按 **Y** 搜尋。
- **音量鍵** — 在任何畫面（包含遊戲中）調整喇叭或耳機音量。輕按每次 5%，長按連續調整。
- **Home（Fn 鍵）** — 關閉目前前景程式（或服務的設定畫面），回到啟動器先前的位置。

如果習慣不同的 A/B 確認鍵配置，可在**設定 → 按鍵（Controls）**切換 **A/B 互換**，啟動器與讀取 `GIZLET_SWAP_AB` 的應用程式會立即生效。

![質子 OS 啟動器首頁，上方為收藏項目，下方為系統入口圖示](/static/os/home.webp "首頁上方顯示已收藏的項目，下方依序是遊戲、應用、服務、商店、按鍵測試、設定與電源。")

# 首頁、遊戲、應用與服務

- **首頁** — 每次顯示四個收藏項目，下方提供**遊戲**、**應用**、**服務**、**商店**、**按鍵測試**、**設定**與**電源**入口。
- **遊戲**與**應用** — 四欄格狀清單顯示已安裝的前景程式。按 **A** 啟動，按 **X** 收藏到首頁，按 **Y** 查看詳情或**解除安裝**。解除安裝只會移除程式套件，每個檔案的存檔都會保留。
- **服務** — 已安裝的背景服務。按 **A** 或 **Y** 查看狀態、切換**執行中**與**開機自啟**，或選擇**開啟設定**進入服務自帶的全螢幕設定介面。
- **按鍵測試** — 按下任意按鍵、搖桿或扳機鍵，畫面上的掌機圖示會同步亮起。長按返回離開。

![四欄格狀清單顯示已安裝的應用程式](/static/os/apps.webp "在遊戲、應用與服務清單中用十字鍵或 L/R 捲動，按 X 收藏，按 Y 查看詳情。")

# 商店與更新通道

開啟**商店**可瀏覽精選、查看可用更新，按 **Y** 搜尋，或按 **X** 用 GitHub 倉庫名稱（`owner/repo`）或短 ID 直接尋找。瀏覽與安裝都不需要登入帳號。

每個從商店安裝的 gizlet 都能設定更新通道（整台裝置所有檔案共用）：

- **穩定版（Stable）** — 只跟進正式穩定版（新安裝的預設通道）。
- **開發版（Dev）** — 同時跟進開發版，圖示左上角會顯示 **DEV** 標記。尚未有穩定版的作品會標示 **Dev**，安裝後自動走開發版。

在已安裝項目按 **Y** 開啟詳情，選擇**更新通道**即可隨時切換。從開發版切回穩定版時，若穩定版版本較舊，會顯示**切回穩定版**，替換套件並保留所有檔案的存檔。

# 常用設定一覽

在**設定**中按 **A** 進入分類，按 **B** 返回：

![顯示設定畫面，可調整亮度與深淺主題](/static/os/display.webp "在設定中調整螢幕亮度、深色／淺色主題與介面語言。")

- **顯示、聲音與語言** — 調整螢幕亮度、切換**深色**或**淺色**主題、調整音量，並依檔案設定中文或英文介面。
- **網路、Wi-Fi 與 SSH** — 查看 Wi-Fi、有線或行動網路狀態及區域網路／公網 IP；以螢幕鍵盤連接 Wi-Fi；開關 **SSH**（頁面直接提供 `.local` 與 IP 登入指令）；在 **Gizlet 服務**可依公網 IP 自動或手動選擇地區與官方鏡像站（如 `gizlet.io` 或 `gizlet.cc`）。
- **日期與時間** — 預設依公網 IP 自動套用時區，離線時保留上次時區，也能手動指定固定時區。
- **Gizlet 帳號** — 透過[裝置登入](/blog/device-sign-in)綁定帳號，讓掌機下載計入 [Fame](/blog/earn-fame)；在官網連結 [OpenRouter](/blog/openrouter) 後，於此開啟**允許 app 使用 AI**。
- **檔案與兒童模式** — 一台掌機可建立多個檔案，各自的存檔、收藏、語言與設定完全獨立，已安裝程式共用。替某個檔案開啟**家長控制**並設定 4–8 位數 PIN 後，該檔案會進入精簡的綠色兒童桌面，只顯示核准的應用；切換回其他檔案必須輸入家長 PIN。
- **電池、電源與儲存空間** — 查看電量、預估續航與資料分割區用量，分別設定使用電池（預設 5 分鐘）與充電時的自動休眠時間。在首頁開啟**電源**可選擇**休眠**、**重新啟動**或**關機**。
- **印表機** — 自動尋找區域網路上的 IPP Everywhere 與 AirPrint 印表機（或輸入 `ipp://` 位址新增），設定預設印表機與紙張、列印測試頁及管理工作。

# 系統更新與自動還原

前往**設定 → 系統 → 系統更新**可檢查經簽署的啟動器與執行階段更新。選擇**背景下載**後可繼續遊玩，下載驗證完成再點**重新啟動以完成更新**。系統更新同樣可切換穩定版與開發版通道。

若新版啟動器無法順利繪製第一幀畫面，質子 OS 會自動退回先前的可用版本，並在設定畫面通知已還原。如需更新唯讀系統底座、核心與開機檔案，請在電腦開啟 [Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)，選擇保留資料的更新方式。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (6, 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31', 'ja', 'デスクトップ版ランチャーの使い方：ライブラリ・ストア・プロフィール・コントローラー', 'macOS・Windows 版 Gizlet ランチャーの操作ガイドです。ライブラリとストアの使い方、プロフィール別のセーブ管理、更新チャンネル、キー／コントローラー割り当て、更新とログをまとめます。', 'Gizlet デスクトップアプリは携帯機用 SD カードの作成だけでなく、**macOS（14 以降、Apple シリコン／Intel）** と **Windows 11（x64）** で Gizlet のゲームやアプリをそのまま遊ぶためのランチャーでもあります。まだ入れていない場合は、先に[Gizlet デスクトップアプリをインストールする](/blog/flash-gizlet-os-r36s)をご覧ください。

# ライブラリとアプリ

- **起動・お気に入り・管理** — インストール済みのゲームやアプリがカバータイルで並びます。起動・終了、お気に入り固定、セーブフォルダを開く、更新確認、アンインストールをここから行えます。
- **ローカルの `.gzl` を読み込む** — ツールバーのボタン、**⌘O**（Mac）／**Ctrl+O**（Windows）、または macOS の Finder で `.gzl` をダブルクリックしてインストールできます。
- **メニューバー／通知領域** — ウィンドウを閉じても `g_` アイコンが常駐します。クリックして**Gizlet を開く**・**Gizlet を終了**を選べ、再度アプリを起動すると既存のウィンドウが前面に出ます。

# ストアと PC で動く作品

**ストア**では注目の棚、検索（Windows は **Ctrl+F**、Mac はサイドバー検索）、カバーアート・スクリーンショット・操作説明付きの詳細ページを見られます。

- **デスクトップ対応パッケージ** — Mac では使用中のチップ向けパッケージ（`aarch64-apple-darwin` または `x86_64-apple-darwin`）がある作品に**入手**が表示され、携帯機専用作品は **Handheld** と表示されます。Windows では Windows 向けまたはホスト型 WebAssembly パッケージを持つ作品が表示されます。
- **開発版のみの作品** — まだ安定版が出ていない作品には **Dev** バッジが付き、詳細ページから**開発版を入手**できます。

# 更新チャンネル

ストアから入れた各 gizlet は、PC 全体で **安定版（Stable）** か **開発版（Dev）** のチャンネルを選びます。

- **安定版（Stable）** — 既定のチャンネルで、最新の正式リリースのみを追います。
- **開発版（Dev）** — `0.2.3-dev.41` のような開発リリースも含めた最新版を追い、アイコン左上に **DEV** バッジが表示されます。

ライブラリ／アプリ画面のメニューかストア詳細ページの**更新チャンネル**から切り替えられます。切り替えるとすぐ更新を確認し、新しい開発版から古い安定版へ戻すときは**安定版に戻す**が表示され、各プロフィールのセーブデータは保持されます。

# プロフィール

**設定 → プロフィール**から、PC を使う人ごとにプロフィールを分けられます。

- **PC 全体で共有** — インストール済みパッケージ、更新チャンネル、Gizlet サイト設定。
- **プロフィールごとに独立** — セーブデータ、お気に入り、最近遊んだ順、表示言語（英語・日本語・簡体字・繁体字）、ライト／ダーク外観、キーボードとコントローラーの割り当て。

サイドバーから切り替えると即座に反映されます。プロフィールを削除すると、そのプロフィールのセーブ・お気に入り・設定だけが消えます。

# キーボードとコントローラー

**設定 → コントローラー**（Windows は**設定とテスト**）では、現在のプロフィール向けに各 Gizlet ボタンやスティック方向へ割り当てるキー・ボタンと、左右スティックのデッドゾーンを設定できます。

- 同じ画面でリアルタイムにテストでき、押したボタンの点灯、デッドゾーン適用前後のスティック位置、トリガーの押し込み量を確認できます。
- **キーボードをテスト**をオンにすると、Tab・矢印・Space・Enter・Esc も確認できます（終了は **Esc**）。
- **予約キー** — Escape、Tab、F1〜F12、修飾キーはシステム予約のため割り当てられません。
- `gizlet/device-input` を使うアプリは次回起動時からこの割り当てを読み込みます。それ以外のアプリは独自のキー設定を使います。

# 更新・Gizlet サイト・カード書き込み・ログ

- **更新** — 起動時・2 分ごと・手動更新時に、署名済みランチャー更新、各携帯機向け Gizlet OS イメージ、インストール済みアプリのストア更新を確認します。
- **カード書き込み** — 「更新」でキャッシュしたイメージ（一度落とせばオフラインでも使用可能）やローカルの `.img`／`.img.gz` から TF カードを作成・更新します。手順は[Gizlet デスクトップアプリをインストールする](/blog/flash-gizlet-os-r36s)を参照してください。
- **設定 → Gizlet サイト** — グローバル IP からの自動判定または手動選択で地域と公式ミラー（`gizlet.io` や `gizlet.cc`）を設定します。ストア・ランチャー更新・OS イメージすべてに共通で適用されます。
- **ログ** — カード書き込みの記録を含む最近の診断ログを確認・コピーでき、問題報告用の GitHub フォームもそのまま開けます。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (6, 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31', 'zh-CN', '桌面程序使用说明：库、商店、档案与手柄', '在 Mac 和 Windows 上使用 Gizlet 桌面程序：管理游戏库与商店、按档案隔离存档、切换更新通道、设置键盘与手柄，以及系统更新和日志。', 'Gizlet 桌面程序不只用来给掌机做系统卡，它本身也是 **macOS（14+，Apple 芯片与 Intel）** 和 **Windows 11（x64）** 上的完整启动器，可以直接安装和运行桌面版 Gizlet 游戏与应用。还没安装的话，请先看[安装 Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)。

# 库与应用

- **启动、收藏与管理** — 已安装的游戏和应用以封面卡片展示，可在这里启动、退出、收藏置顶、打开存档目录、检查更新或卸载。
- **导入本地 `.gzl`** — 通过工具栏按钮、**⌘O**（Mac）或 **Ctrl+O**（Windows）导入本地安装包；在 macOS 上也可以直接在访达里双击打开 `.gzl`。
- **菜单栏与托盘图标** — 关闭主窗口后，macOS 菜单栏或 Windows 通知区域会保留 `g_` 图标，点它可选择**打开 Gizlet** 或**退出 Gizlet**；再次启动程序会自动切回已打开的窗口。

# 商店与桌面兼容性

在**商店**页面可以浏览精选书架、搜索（Windows 按 **Ctrl+F**，Mac 在侧边栏搜索），点进作品页还能看到封面、截图和按键说明。

- **哪些应用能在电脑上运行** — 在 Mac 上，提供当前芯片架构包（`aarch64-apple-darwin` 或 `x86_64-apple-darwin`）的作品会显示**获取**，只有掌机版的会标为**掌机专用（Handheld）**。在 Windows 上，商店会只列出包含 Windows 架构包或托管网页包的作品。
- **仅开发版作品** — 还没有正式稳定版的作品会带 **Dev** 标签，详情页提供**获取开发版**。

# 更新通道

每个从商店安装的 gizlet 都可以选择**稳定版**或**开发版**通道，全电脑所有档案共用：

- **稳定版（Stable）** — 默认通道，只跟进正式稳定版本。
- **开发版（Dev）** — 跟进最高版本，包含 `0.2.3-dev.41` 这类开发版，图标左上角会带 **DEV** 标记。

在库/应用页面的卡片菜单或商店详情页选择**更新通道**即可切换。切换后会立刻检查该通道的新版本；从较新的开发版切回较旧的稳定版时，会出现**切回稳定版**选项，替换安装包但保留所有档案的存档。

# 档案（Profiles）

同一台电脑上每个玩游戏的人都可以有自己的档案（在**设置 → 档案**管理）：

- **共用部分** — 已安装的程序包、更新通道，以及当前的 Gizlet 站点设置。
- **独立部分** — 存档、收藏、最近游玩顺序、界面语言（简体中文、繁体中文、英语、日语）、深浅外观，以及键盘和手柄改键。

从侧边栏切换档案会立刻生效。删除档案只会清空该档案自己的存档、收藏和设置。

# 键盘和手柄

打开**设置 → 控制器 / 手柄**（Windows 上点**设置和测试**），可以为当前档案绑定每个 Gizlet 按键和摇杆方向对应的键盘键或手柄键，并调整左右摇杆死区。

- 同一页面自带实时测试：按下按键会同步高亮，两个摇杆会标出死区前后的位置，扳机键会显示按压幅度。
- 打开**测试键盘**即可顺带测试 Tab、方向键、空格、回车和 Esc（按 **Esc** 结束测试）。
- **系统保留键** — Esc、Tab、F1–F12 和修饰键属于系统，不能绑定。
- 使用 `gizlet/device-input` 的应用会在下次启动时自动应用这套按键；其他应用保留各自原本的键位。

# 更新、Gizlet 站点、刷机与日志

- **更新** — 启动时、每两分钟以及手动刷新时都会检查签名校验的启动器更新、各掌机的质子 OS 系统镜像，以及已安装应用的商店更新。
- **刷机** — 选择已在「更新」页缓存好的系统镜像（下载后可离线重复刷卡），或导入本地 `.img`/`.img.gz` 写入或保留数据更新 TF 卡。详见[安装 Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)。
- **设置 → Gizlet 站点** — 自动按公网 IP 或手动选择地区与官方镜像（如 `gizlet.io` 或 `gizlet.cc`），商店、启动器更新和系统镜像统一走所选站点。
- **日志** — 查看和复制最近的诊断日志（包含写卡过程），遇到问题时可以直接点开对应的 GitHub 问题表单反馈。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (6, 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31', 'zh-TW', '桌面程式使用說明：遊戲庫、商店、檔案與手把', '在 Mac 和 Windows 上使用 Gizlet 桌面程式：管理遊戲庫與商店、依檔案隔離存檔、切換更新通道、設定鍵盤與手把，以及系統更新與日誌。', 'Gizlet 桌面程式不只用來幫掌機製作系統卡，它本身也是 **macOS（14+，Apple 晶片與 Intel）** 和 **Windows 11（x64）** 上的完整啟動器，能直接安裝並執行桌面版 Gizlet 遊戲與應用程式。如果還沒安裝，請先看[安裝 Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)。

# 遊戲庫與應用程式

- **啟動、收藏與管理** — 已安裝的遊戲和應用程式以封面卡片呈現，可在這裡啟動、結束、收藏置頂、開啟存檔資料夾、檢查更新或解除安裝。
- **匯入本機 `.gzl`** — 透過工具列按鈕、**⌘O**（Mac）或 **Ctrl+O**（Windows）匯入本機套件；在 macOS 上也能直接在 Finder 雙擊 `.gzl` 開啟。
- **選單列與系統匣圖示** — 關閉主視窗後，macOS 選單列或 Windows 通知區域會保留 `g_` 圖示，點擊可選擇**開啟 Gizlet** 或**結束 Gizlet**；再次開啟程式會直接帶出執行中的視窗。

# 商店與桌面相容性

在**商店**頁面可以瀏覽精選書架、搜尋（Windows 按 **Ctrl+F**，Mac 於側邊欄搜尋），點進作品頁還可查看封面、截圖與按鍵說明。

- **哪些應用能在電腦上執行** — 在 Mac 上，提供目前晶片架構套件（`aarch64-apple-darwin` 或 `x86_64-apple-darwin`）的作品會顯示**取得**，僅有掌機版的會標示為**掌機專用（Handheld）**。在 Windows 上，商店只列出附有 Windows 套件或託管網頁套件的作品。
- **僅開發版作品** — 尚未發佈正式穩定版的作品會帶有 **Dev** 標記，詳情頁提供**取得開發版**。

# 更新通道

每個從商店安裝的 gizlet 都能選擇**穩定版**或**開發版**通道，整台電腦所有檔案共用：

- **穩定版（Stable）** — 預設通道，只跟進正式穩定版本。
- **開發版（Dev）** — 跟進最高版本，包含 `0.2.3-dev.41` 這類開發版，圖示左上角會顯示 **DEV** 標記。

在遊戲庫／應用程式頁面的卡片選單或商店詳情頁選擇**更新通道**即可切換。切換後會立即檢查該通道的新版本；從較新的開發版切回較舊的穩定版時，會出現**切回穩定版**選項，替換套件並保留所有檔案的存檔。

# 檔案（Profiles）

同一台電腦上每位玩家都可以建立自己的檔案（在**設定 → Profiles** 管理）：

- **共用項目** — 已安裝的套件、更新通道，以及目前的 Gizlet 站點設定。
- **獨立項目** — 存檔、收藏、最近遊玩順序、介面語言（繁體中文、簡體中文、英文、日文）、深淺外觀，以及鍵盤與手把按鍵設定。

從側邊欄切換檔案會立即生效。刪除檔案只會清除該檔案自己的存檔、收藏與設定。

# 鍵盤與手把

開啟**設定 → 控制器／手把**（Windows 請點**設定和測試**），可為目前檔案綁定每個 Gizlet 按鍵與搖桿方向對應的鍵盤鍵或手把鍵，並調整左右搖桿死區。

- 同一畫面提供即時測試：按下按鍵會同步亮起，雙搖桿會顯示套用死區前後的位置，扳機鍵會顯示按壓程度。
- 開啟**測試鍵盤**即可一併測試 Tab、方向鍵、空白鍵、Enter 與 Esc（按 **Esc** 結束測試）。
- **系統保留鍵** — Esc、Tab、F1–F12 與修飾鍵屬於系統，無法綁定。
- 使用 `gizlet/device-input` 的應用程式會在下次啟動時套用這組設定；其他應用程式維持原本按鍵。

# 更新、Gizlet 站點、刷寫與日誌

- **更新** — 啟動時、每兩分鐘與手動重新整理時會檢查經簽署的啟動器更新、各掌機的質子 OS 系統映像檔，以及已安裝應用的商店更新。
- **刷寫 TF 卡** — 選擇已在「更新」頁下載快取的系統映像檔（下載後可離線重複寫入），或匯入本機 `.img`／`.img.gz` 寫入或保留資料更新 TF 卡。詳見[安裝 Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)。
- **設定 → Gizlet 站點** — 依公網 IP 自動偵測或手動選擇地區與官方鏡像站（如 `gizlet.io` 或 `gizlet.cc`），商店、啟動器更新與系統映像檔統一使用所選站點。
- **日誌** — 檢視與複製最近的診斷日誌（含寫卡過程），遇到問題時可直接開啟對應的 GitHub 問題表單回報。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (7, 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b', 'ja', 'Gizlet OS 対応携帯機の見分け方と、欲しい機種への投票方法', 'RK3326（R36 シリーズ）、Allwinner H700（Anbernic RG XX シリーズ）、Allwinner A133P（TRIMUI Brick Pro）の 3 つの Gizlet OS イメージで対応する全 15 機種と、gizlet.io/install での投票方法を説明します。', '携帯機を購入したりシステムカードを書き込んだりする前に、[書き込みページ](/install)を確認してください。現在 Gizlet OS が起動する対応機種、移植開発中の機種、そして投票できる携帯機カタログがまとまっています。

# 現在の対応機種

現在 Gizlet OS は 3 つの SoC イメージで **15 機種**に対応しています（[書き込みページ](/install)でイメージ別のカードを展開して確認・直接ダウンロードできます）。

- **R36 シリーズ（`rockchip/rk3326`）** — **R36S**（初代 Panel 0・V30・V12・V20・G80C / G80CA 各基板を自動判別）、**R36MAX2**（1024×768 自動判別）、**Kinhank K36**（起動ボード手動選択）。
- **Anbernic RG XX シリーズ（`allwinner/h700`・`allwinner/h700-lpddr3`）** — **RG40XX H**（実機確認済み）、**RG40XX V**、**RG35XX Pro**、**RG35XX Plus**、**RG35XX H**、**RG35XX SP**、**RG35XX 2024**、**RG CubeXX**、**RG34XX**、**RG34XX SP**、**RG28XX**。書き込み時に起動ボードを選択します（2025/2026 年の新ロットで起動しない場合は LPDDR3 版を使用）。
- **TRIMUI Brick Pro（`allwinner/a133`）** — **TRIMUI Brick Pro（TG4040）**。6 種の 1024×768 パネルを自動判別し、内蔵 eMMC は読み取り専用のまま保持されます（内蔵 XR829 無線は当面 USB アダプターをご利用ください）。

どの機種でも純正 TF1 カードはバックアップとして保管し、予備の microSD カードへ [Gizlet デスクトップアプリ](/blog/flash-gizlet-os-r36s)で書き込んでください。

# 開発中の機種と投票カタログ

[書き込みページ](/install)の対応機種の下には、次の 2 つが並びます。

- **開発中** — 現在移植を進めている機種です。目安がある場合は公開予定日も表示されます。
- **携帯機カタログと投票** — 600 機種以上を収録しており、機種名・メーカー・チップ名（`RK3326`、`RK3566`、`H700`、`A133P` など）で検索できます。R35S、R36H、K36、RG351/353/35XX シリーズ、RGB30、TRIMUI Brick Pro、TRIMUI Brick Hammer Pro U などが含まれます。

# 欲しい携帯機に投票する

1. [Gizlet アカウント](/account)にログインします。
2. [書き込みページ](/install)を開き、お持ちの機種やチップ名で検索します。
3. 該当する機種のカードまたは詳細ページで**欲しい**をクリックします。1 アカウントにつき 1 機種 1 票で、もう一度押すと取り消せます。

集まった票は、次にどの基板やディスプレイドライバへ移植するかの優先順位を決める参考になります。

# 投票した機種を確認する

**アカウント → 携帯機**（`/account#handhelds`）を開くと、投票した機種がカード一覧で表示され、ログイン中の Gizlet OS 端末もあわせて確認できます。対応が決まったり開発が始まったりした際は[ニュース＆リリース](/blog/news)でお知らせします。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (7, 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b', 'zh-CN', '哪些掌机能装质子 OS，以及如何给想要的掌机投票', '查看质子 OS 目前覆盖 RK3326（R36 系列）、Allwinner H700（Anbernic RG XX 系列）和 Allwinner A133P（TRIMUI Brick Pro）三大镜像的 15 款支持机型，以及如何在刷机页为你拥有的掌机投票。', '买掌机或准备刷系统卡前，先看一眼[刷机与安装页](/install)。这里列出了目前能直接运行质子 OS 的机型、正在适配中的机型，以及可以投票的掌机目录。

# 目前支持的掌机

质子 OS 目前发布三套芯片平台镜像，共覆盖 **15 款掌机**（在[刷机页](/install)按镜像卡展开查看或直接下载）：

- **R36 系列（`rockchip/rk3326`）** — **R36S**（原版 Panel 0、V30、V12、V20 与 G80C / G80CA 主板均自动识别与读屏）、**R36MAX2**（1024×768 自动识别）以及 **Kinhank K36**（刷卡时手动选启动主板）。
- **Anbernic RG XX 系列（`allwinner/h700` 与 `allwinner/h700-lpddr3`）** — **RG40XX H**（已实机验证）、**RG40XX V**、**RG35XX Pro**、**RG35XX Plus**、**RG35XX H**、**RG35XX SP**、**RG35XX 2024**、**RG CubeXX**、**RG34XX**、**RG34XX SP** 与 **RG28XX**。写入系统卡时手动选择对应机型（含 Rev6 / V2 屏幕变体）；2025/2026 换料批次若 LPDDR4 版不开机，改刷 LPDDR3 版。
- **TRIMUI Brick Pro（`allwinner/a133`）** — **TRIMUI Brick Pro（TG4040）**，支持 6 种 1024×768 屏幕自动探测与开源 PowerVR 驱动（内置 eMMC 保持只读；板载 XR829 无线暂需外接 USB 网卡）。

无论哪款机型，都建议收好原厂 TF1 卡，拿一张备用 microSD 卡用 [Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)写入。

# 正在适配与开放投票的机型

在[刷机页](/install)已支持机型的下方，可以看到两部分内容：

- **开发中** — 正在适配的机型，如有计划会标注预计上线日期。
- **掌机目录与投票** — 收录了超过 600 款掌机，可以按型号、厂商或芯片搜索（例如 `RK3326`、`RK3566`、`H700`、`A133P`），涵盖 R35S、R36H、K36、RG351/353/35XX 系列、RGB30、TRIMUI Brick Pro、TRIMUI Brick Hammer Pro U 等常见机型。

# 如何为你拥有的掌机投票

1. 登录你的 [Gizlet 账号](/account)。
2. 打开[刷机页](/install)，搜索你手里的掌机型号或芯片。
3. 在对应掌机的卡片或详情页点击**我想要**。每个账号对每款机型限投一票，随时可以再次点击取消。

投票数会直接帮助我们排定下一批适配的掌机和屏幕驱动。

# 查看你投过的掌机

打开**账号 → 掌机**（`/account#handhelds`），这里会以卡片列出所有你投过票的掌机，同时显示已登录你账号的掌机设备。机型进入开发中或正式支持时，我们也会在[新闻与发布](/blog/news)里公布。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (7, 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b', 'zh-TW', '哪些掌機可以裝質子 OS，以及如何為想要的掌機投票', '查看質子 OS 目前涵蓋 RK3326（R36 系列）、Allwinner H700（Anbernic RG XX 系列）與 Allwinner A133P（TRIMUI Brick Pro）三大映像檔的 15 款支援機型，以及如何在刷機頁為你擁有的掌機投票。', '購買掌機或準備寫入系統卡前，建議先查看[刷機與安裝頁](/install)。這裡列出目前可直接啟動質子 OS 的機型、正在開發適配的機型，以及開放投票的掌機目錄。

# 目前支援的掌機

質子 OS 目前釋出三套晶片平台映像檔，共涵蓋 **15 款掌機**（在[刷機頁](/install)依映像檔卡片展開查看或直接下載）：

- **R36 系列（`rockchip/rk3326`）** — **R36S**（原版 Panel 0、V30、V12、V20 與 G80C / G80CA 主機板皆自動辨識與讀屏）、**R36MAX2**（1024×768 自動辨識）以及 **Kinhank K36**（寫卡時手動選啟動主機板）。
- **Anbernic RG XX 系列（`allwinner/h700` 與 `allwinner/h700-lpddr3`）** — **RG40XX H**（已實機驗證）、**RG40XX V**、**RG35XX Pro**、**RG35XX Plus**、**RG35XX H**、**RG35XX SP**、**RG35XX 2024**、**RG CubeXX**、**RG34XX**、**RG34XX SP** 與 **RG28XX**。寫入系統卡時手動選擇對應機型（含 Rev6 / V2 螢幕變體）；2025/2026 換料批次若 LPDDR4 版無法開機，請改寫 LPDDR3 版。
- **TRIMUI Brick Pro（`allwinner/a133`）** — **TRIMUI Brick Pro（TG4040）**，支援 6 種 1024×768 螢幕自動偵測與開源 PowerVR 驅動（內建 eMMC 維持唯讀；內建 XR829 無線暫需外接 USB 網卡）。

無論哪款機型，都請保留原廠 TF1 卡備份，另用備用 microSD 卡透過 [Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)寫入。

# 開發中與開放投票的機型

在[刷機頁](/install)已支援機型下方，可看到兩個區域：

- **開發中** — 正在適配的機型，若有排程會標示預計上線日期。
- **掌機目錄與投票** — 收錄超過 600 款掌機，可依型號、品牌或晶片搜尋（例如 `RK3326`、`RK3566`、`H700`、`A133P`），包含 R35S、R36H、K36、RG351/353/35XX 系列、RGB30、TRIMUI Brick Pro、TRIMUI Brick Hammer Pro U 等機型。

# 如何為你擁有的掌機投票

1. 登入你的 [Gizlet 帳號](/account)。
2. 開啟[刷機頁](/install)，搜尋你手上的掌機型號或晶片。
3. 在該掌機的卡片或詳情頁點擊**我想要**。每個帳號對每款機型限投一票，隨時可再點一次取消。

票數會直接協助我們安排下一批要移植適配的掌機與螢幕驅動。

# 查看你投過的掌機

前往**帳號 → 掌機**（`/account#handhelds`），這裡會以卡片顯示所有你投過票的掌機，同時列出已登入你帳號的掌機裝置。機型進入開發或正式支援時，我們也會在[新聞與發佈](/blog/news)公告。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (8, '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74', 'ja', 'デバイスログイン：携帯機を Gizlet アカウントに接続する', 'gizlet.io/device でコードを入力して Gizlet OS 携帯機をアカウントに紐づける手順、接続済み端末の管理、ログインで使えるようになる機能を説明します。', '携帯機でストアを閲覧したりアプリをインストールしたりするのにアカウントは不要です。携帯機へのログインは任意で、1 つの Gizlet アカウントが携帯機全体（すべてのプロフィール）に適用されます。

# ログインするとできること

- **ダウンロードが Fame に計上される** — 携帯機ストアからのダウンロードが今シーズンの [Fame](/blog/earn-fame) に加算されます。ログイン前 30 日間のダウンロードもさかのぼって計上されます。
- **アプリの組み込み AI** — Web のアカウントで [OpenRouter](/blog/openrouter) を連携し、携帯機側でスイッチをオンにすると、API キーを携帯機へ入力しなくてもアプリがチャット・音声読み上げ・文字起こしを使えます。
- **端末管理と今後のクラウド同期** — ログイン済みの携帯機をアカウント画面で一覧管理でき、今後のクラウド同期も同じセッションを利用します。

# 接続の手順

1. 携帯機で**設定 → Gizlet アカウント**を開き、ログインを選びます。（キッズモードでは設定が開けないため、子どもが変更することはありません。）
2. 画面に短縮 URL（`gizlet.io/device` または利用中の公式ミラー）と使い捨ての**コード**が表示されます。
3. スマホや PC のブラウザで gizlet.io にログインし、[gizlet.io/device](/device)（**デバイスを接続**）を開きます。
4. 携帯機に表示されたコードを入力し、**許可**をクリックします。

数秒で携帯機のログインが完了し、セッション情報は root のみ読み取り可能な形で安全に保存されます。携帯機上でパスワードを入力する必要はありません。

# サイト上で接続済み携帯機を管理する

**アカウント → 携帯機**（`/account#handhelds`）を開くと、ログイン中の携帯機が一覧表示されます。各端末はホスト名・機種名・ランチャーバージョン（携帯機の**設定 → システム**にある情報）を自動で報告し、ホスト名を変えた場合も自動で更新されます。

- **サイトから遠隔ログアウト** — 携帯機を譲ったり初期化したりする場合は、**アカウント → 携帯機**からログアウトできます。セッションは gizlet.io 上で即座に無効になり、携帯機側も次回起動時やオンラインでのストア起動時に忘れます。
- **携帯機からログアウト** — **設定 → Gizlet アカウント**でログアウトを選ぶと、本体のセッションをすぐ消去し、オンラインになった時点で gizlet.io 側も終了します。

デバイスセッションには自動期限切れがなく、携帯機でログアウトするか、アカウントページから解除するか、アカウントを削除するまで有効です。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (8, '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74', 'zh-CN', '设备登录：让掌机用你的 Gizlet 账号', '如何在 gizlet.io/device 上用短代码把质子 OS 掌机绑定到你的账号、在账号页管理已登录的掌机，以及登录后解锁的功能。', '在掌机上逛商店和安装应用都不需要账号。给掌机登录 Gizlet 账号是可选的；一台掌机只登一个账号，掌机上的所有档案共用它。

# 登录后多了什么

- **下载计入 Fame** — 掌机商店里的下载会计入你的本赛季 [Fame](/blog/earn-fame)，登录前 30 天内这台掌机已经下载过的作品也会一并补计。
- **应用内置 AI** — 在网页账号里连好 [OpenRouter](/blog/openrouter) 并在掌机打开开关后，掌机上的应用就能使用聊天、语音朗读和转写，不用在掌机上输任何 API Key。
- **设备管理与后续同步** — 已登录的掌机会列在官网账号页里，后续的云同步也基于这次登录。

# 连接步骤

1. 在掌机上打开**设置 → Gizlet 账号**，选择登录。（儿童模式隐藏了设置入口，孩子不会误改账号。）
2. 掌机屏幕会显示一个短网址（`gizlet.io/device` 或当前使用的官方镜像地址）和一串一次性**代码**。
3. 在手机或电脑浏览器里登录 gizlet.io，打开 [gizlet.io/device](/device)（**连接设备**）。
4. 输入掌机屏幕上的代码，点击**允许**。

几秒钟后掌机就会完成登录，并在本地安全保存设备会话（仅 root 可读）。全程不需要在掌机上输入密码。

# 在网站上管理已登录的掌机

打开**账号 → 掌机**（`/account#handhelds`），可以看到当前所有已登录你账号的掌机。每台掌机会自动上报它的主机名、机型和启动器版本（与掌机**设置 → 系统**里显示的一致），改过主机名后也会自动同步更新。

- **从网页远程登出** — 如果把掌机借出、出掉或重置，可以在**账号 → 掌机**里将其登出。会话会在 gizlet.io 立刻失效，掌机下次启动或联网打开商店时会自动清除本地登录态。
- **在掌机上退出登录** — 进入**设置 → Gizlet 账号**选择退出，掌机会立刻清除本地会话，并在联网后同步通知网站注销。

设备会话不会按时间自动过期，只要你不主动退出、不从账号页移除、也不删除账号，就会一直保持登录。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (8, '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74', 'zh-TW', '裝置登入：讓掌機使用你的 Gizlet 帳號', '如何在 gizlet.io/device 上以代碼將質子 OS 掌機連結到你的帳號、在帳號頁管理已登入的掌機，以及登入後解鎖的功能。', '在掌機瀏覽商店與安裝應用程式都不需要帳號。幫掌機登入 Gizlet 帳號屬於選用功能；一台掌機登入一個帳號，掌機上所有檔案都會共用它。

# 登入後可使用的功能

- **下載計入 Fame** — 掌機商店的下載會計入你本季的 [Fame](/blog/earn-fame)，連同這台掌機登入前 30 天內的下載也會一併補計。
- **應用程式內建 AI** — 在網站帳號連結 [OpenRouter](/blog/openrouter) 並在掌機開啟開關後，應用程式就能使用聊天、語音與轉寫功能，不必在掌機輸入 API Key。
- **裝置管理與後續同步** — 已登入的掌機會列在網站帳號頁中，未來的雲端同步也會沿用這個登入狀態。

# 連接步驟

1. 在掌機開啟**設定 → Gizlet 帳號**並選擇登入。（兒童模式會隱藏設定，孩子不會誤改帳號。）
2. 掌機畫面會顯示短網址（`gizlet.io/device` 或目前使用的官方鏡像站）與一組一次性**代碼**。
3. 在手機或電腦瀏覽器登入 gizlet.io，開啟 [gizlet.io/device](/device)（**連接裝置**）。
4. 輸入掌機畫面上的代碼，點擊**允許**。

幾秒後掌機就會完成登入，並將裝置工作階段安全存在本機（僅 root 可讀），全程無須在掌機輸入密碼。

# 在網站管理已登入的掌機

開啟**帳號 → 掌機**（`/account#handhelds`），可查看目前所有已登入你帳號的掌機。每台裝置都會自動回報主機名稱、機型與啟動器版本（與掌機**設定 → 系統**顯示相同），修改主機名稱後也會自動更新。

- **從網站遠端登出** — 若要轉讓、借出或重置掌機，可在**帳號 → 掌機**中登出該裝置。工作階段會在 gizlet.io 立即失效，掌機下次啟動或連線開啟商店時會自動忘記登入狀態。
- **在掌機上登出** — 前往**設定 → Gizlet 帳號**選擇登出，掌機會立刻清除本機工作階段，並在連線後同步於網站端結束該工作階段。

裝置工作階段不會隨時間過期，直到你從掌機登出、在帳號頁移除，或刪除帳號為止。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (9, '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16', 'ja', 'OpenRouter を連携して携帯機アプリで AI を使う', 'gizlet.io で OpenRouter アカウントを連携し、携帯機でアプリの AI 利用をオンにして gizlet/test で無料テストする方法と、解除手順を説明します。', 'Gizlet OS のアプリは、小さな画面で API キーを手入力しなくても、チャット・音声読み上げ・文字起こし機能を使えます。gizlet.io のアカウントで **OpenRouter** を一度連携しておけば、ログイン済みの携帯機からのリクエストが自分の OpenRouter 残高で処理されます。

# 1. gizlet.io で OpenRouter を連携する

1. gizlet.io にログインし、**アカウント → プロフィール**（`/account#profile`）を開きます。
2. **OpenRouter** の欄で**OpenRouter を連携**をクリックします。
3. OpenRouter の画面で Gizlet を承認すると、プロフィール画面に戻りステータスが**連携済み**になります。

発行されたキーは Gizlet サーバー側で AES-256-GCM により暗号化保存され、携帯機アプリやブラウザから生キーは見られません。利用料は自分の OpenRouter クレジットから直接差し引かれ、Gizlet 側の追加月額料金はありません。

# 2. 携帯機で AI をオンにする

1. 携帯機が同じ Gizlet アカウントに[デバイスログイン](/blog/device-sign-in)済みであることを確認します。
2. 携帯機で**設定 → Gizlet アカウント**を開きます。
3. **アプリの AI 利用を許可**をオンにします（既定はオフで、携帯機内の全プロフィールに適用されます）。
4. **チャットと音声をテスト**を選ぶと、ローカルゲートウェイ（`http://127.0.0.1:8766/v1`）と無料の `gizlet/test` モデルで応答とスピーカー再生を確認できます。

`gizlet/test` は固定の返答と短いチャイム音を無料で返すため、OpenRouter 連携前でもネットワークと音声出力の動作確認に使えます。

# 安全性・課金・連携解除

- **ローカル専用ゲートウェイ** — 携帯機の AI ゲートウェイは `127.0.0.1:8766` のみで待ち受け、Web ページからのリクエストを拒否するため、同じ Wi-Fi 上の他端末や Web サイトがクレジットを使うことはありません。
- **いつでも解除可能** — **アカウント → プロフィール → OpenRouter** で連携を解除すると、保存済みキーが即座に削除され、すべてのログイン済み端末からの AI 呼び出しが止まります。OpenRouter 側の管理画面からキーを取り消すこともできます。
- **端末単位での一時停止** — 特定の携帯機だけ止めたい場合は、アカウント連携を保ったまま携帯機の設定で**アプリの AI 利用を許可**をオフにしてください。

自分のアプリからこの API を呼び出す開発者向けの仕様は、[ランタイム仕様](/blog/agent-runtime)や `/api/v1/ai/docs` の Swagger UI で確認できます。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (9, '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16', 'zh-CN', '连接 OpenRouter，让掌机应用用上 AI', '在 gizlet.io 账号里连接 OpenRouter、在掌机打开应用 AI 开关、免费用 gizlet/test 测试，以及随时解除连接。', '质子 OS 掌机上的应用可以提供对话、语音朗读和语音转写功能，而且不需要你在掌机小屏幕上折腾各种 API Key。只需在 gizlet.io 账号里连接一次 **OpenRouter**，已登录的掌机就能直接转发请求，费用从你自己的 OpenRouter 余额扣除。

# 一、在 gizlet.io 连接 OpenRouter

1. 登录 gizlet.io，打开**账号 → 资料**（`/account#profile`）。
2. 在 **OpenRouter** 一栏点击**连接 OpenRouter**。
3. 在 OpenRouter 页面确认授权给 Gizlet，跳回个人资料页后状态会变为**已连接**。

Gizlet 服务端会用 AES-256-GCM 加密保存授权得到的密钥，掌机上的应用和浏览器都拿不到明文密钥。所有调用费用直接从你的 OpenRouter 余额扣除，Gizlet 不另收订阅费。

# 二、在掌机上打开开关

1. 先确认掌机已通过[设备登录](/blog/device-sign-in)绑定了同一个 Gizlet 账号。
2. 在掌机打开**设置 → Gizlet 账号**。
3. 打开**允许 app 使用 AI**（默认关闭；打开后对掌机上的所有档案生效）。
4. 点一下**测试对话与语音**，掌机会用内置的 `gizlet/test` 模型通过本机网关（`http://127.0.0.1:8766/v1`）走一遍流式回复和语音播放，检查网络和扬声器是否正常。

`gizlet/test` 模型返回固定测试内容和一段提示音，完全免费，即使还没连接 OpenRouter 也可以用来验证链路。

# 安全、计费与解除连接

- **只对本机开放** — 掌机上的 AI 网关仅监听 `127.0.0.1:8766`，并拒绝来自网页的请求，局域网里的其他设备或网页无法消耗你的额度。
- **随时解除连接** — 在**账号 → 资料 → OpenRouter** 点解除连接，服务端会立刻删除密钥，所有已登录设备马上无法再发起 AI 请求；你也可以直接在 OpenRouter 后台吊销对应的密钥。
- **单台掌机临时关闭** — 如果只想停掉某台掌机，直接在掌机设置里关闭**允许 app 使用 AI** 即可，不用解除整个账号的 OpenRouter 连接。

如果你是开发者、想在自己的应用里调用这套接口，请看[运行环境约定](/blog/agent-runtime)或在 `/api/v1/ai/docs` 查看交互式 OpenAPI 文档。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (9, '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16', 'zh-TW', '連結 OpenRouter，讓掌機應用程式用上 AI', '在 gizlet.io 帳號連結 OpenRouter、在掌機開啟應用程式 AI 開關、免費以 gizlet/test 測試，以及隨時解除連結。', '質子 OS 掌機上的應用程式可以提供聊天、語音朗讀與語音轉寫功能，不需要在掌機小螢幕上輸入任何 API Key。只要在 gizlet.io 帳號中連結一次 **OpenRouter**，已登入的掌機就能直接轉發請求，費用從你自己的 OpenRouter 餘額扣款。

# 一、在 gizlet.io 連結 OpenRouter

1. 登入 gizlet.io，開啟**帳號 → 個人資料**（`/account#profile`）。
2. 在 **OpenRouter** 區塊點擊**連結 OpenRouter**。
3. 於 OpenRouter 頁面同意授權給 Gizlet，跳回個人資料頁後狀態會顯示為**已連結**。

Gizlet 伺服器會以 AES-256-GCM 加密儲存取得的金鑰，掌機應用程式與瀏覽器都無法看到明文金鑰。所有呼叫費用直接由你的 OpenRouter 餘額支付，Gizlet 不另收訂閱費。

# 二、在掌機上開啟開關

1. 先確認掌機已透過[裝置登入](/blog/device-sign-in)綁定同一個 Gizlet 帳號。
2. 在掌機開啟**設定 → Gizlet 帳號**。
3. 開啟**允許 app 使用 AI**（預設關閉；開啟後套用於掌機上所有檔案）。
4. 點選**測試對話與語音**，掌機會以內建的 `gizlet/test` 模型透過本機閘道（`http://127.0.0.1:8766/v1`）測試串流回覆與語音播放，確認連線與喇叭正常。

`gizlet/test` 模型會回傳固定測試內容與短提示音，完全免費，即使還沒連結 OpenRouter 也能先驗證連線路徑。

# 安全、計費與解除連結

- **僅限本機呼叫** — 掌機上的 AI 閘道只監聽 `127.0.0.1:8766`，並會拒絕網頁發出的請求，同網路的其他裝置或網頁無法消耗你的額度。
- **隨時解除連結** — 在**帳號 → 個人資料 → OpenRouter** 解除連結後，伺服器會立即刪除金鑰，所有已登入裝置將馬上停止 AI 呼叫；你也能直接到 OpenRouter 後台撤銷該金鑰。
- **單台掌機暫停** — 若只想暫停某一台掌機，在該掌機設定裡關閉**允許 app 使用 AI** 即可，不必解除整個帳號的連結。

如果你是開發者、想在自己的應用程式中呼叫這組介面，請參考[執行環境約定](/blog/agent-runtime)或開啟 `/api/v1/ai/docs` 的互動式文件。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (10, '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993', 'ja', '最新情報の追い方：ブログ・RSS・コミュニティ・稼働状況', 'Gizlet のリリース情報やガイドの場所、カテゴリ別 RSS の購読方法、公式コミュニティへの参加、稼働状況ページ、AI エージェント向けドキュメントの渡し方をまとめます。', 'Gizlet OS の新バージョン、新しく対応した携帯機、使い方ガイド、サービスの稼働状況はすべて gizlet.io 上の決まった場所で見られます。

# ブログの 4 つのセクション

[gizlet.io/blog](/blog) で全体を一覧できるほか、目的のセクションへ直接進めます。

- **[ニュース＆リリース](/blog/news)** — 新機能、対応携帯機の追加、リリース案内を時系列で掲載します。
- **[ユーザー向け](/blog/users)** — デスクトップアプリ、gizlet.io サイト、携帯機ランチャーの使い方と [Fame](/blog/earn-fame) の解説です。
- **[開発者向け](/blog/developers)** — ゲームやアプリの設計・開発・Gizlet Store への公開ガイドです。
- **[エージェント向け](/blog/agents)** — AI コーディングエージェント向けの技術リファレンス（人も読めます）。

各セクションページでは `#タグ` ボタンをクリックして絞り込み、もう一度クリックすると解除できます。

# RSS フィード

アカウント不要で、お好みの RSS リーダーから更新を受け取れます。

- **すべての記事：** `/blog/feed.xml`
- **セクション別：** `/blog/feed.xml?category=news`、`/blog/feed.xml?category=users`、`/blog/feed.xml?category=developers`、`/blog/feed.xml?category=agents`

各セクションページの HTML `<head>` にも専用フィードが記述されているため、セクション URL をそのままリーダーへ貼るだけで自動検出されます。

# AI エージェント向けの Markdown と `/llms.txt`

すべてのブログ記事は URL の末尾に `.md` を付けると、YAML front matter と絶対リンク付きのプレーンな Markdown として取得できます（例：`/blog/skill-for-agents.md`）。AI コーディングエージェントにガイド全体を渡したいときは [`/llms.txt`](/llms.txt) を指定してください。

# コミュニティと貢献者ランキング

ページ上部には **Discord**・**QQ グループ**・**X**・**GitHub**・**YouTube**・**TikTok** の公式アイコンが並んでいます。Discord・X・GitHub を開くと、**0** 番に固定された公式リンクとあわせて、今シーズンの [Fame](/blog/earn-fame) による貢献者ランキングも確認できます。

# サービスの稼働状況を確認する

ストアやダウンロード、ログインが重い・つながらないと感じたときは **[status.gizlet.io](https://status.gizlet.io)**（`/status` またはフッターの**サービス稼働状況**）を確認してください。中国本土・日本・アメリカから 10 分ごとに `gizlet.io` とミラーの `gizlet.cc` を監視し、直近 24 時間の状況を表示しています。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (10, '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993', 'zh-CN', '获取最新消息：Blog、RSS、社区与服务状态', '在哪里看 Gizlet 的版本发布和指南、怎么按栏目订阅 RSS、怎么加入社区、怎么看服务状态页，以及怎么把文档交给 AI agent。', '质子 OS 的新版本、新支持的掌机、使用说明和线上服务状态在 gizlet.io 上都有固定入口，不用去聊天记录里翻。

# Blog 的四个栏目

打开 [gizlet.io/blog](/blog) 可以一眼看到总览，也可以直接进你关心的栏目：

- **[新闻与发布](/blog/news)** — 版本发布、新功能和新支持的掌机，按时间线排列。
- **[写给用户](/blog/users)** — 桌面程序、网站和掌机启动器的使用说明，以及 [Fame](/blog/earn-fame) 规则。
- **[写给开发者](/blog/developers)** — 设计、开发和发布游戏与应用到 Gizlet Store 的指南。
- **[写给 Agent](/blog/agents)** — 写给 AI 编程 agent 的技术参考知识库，人也可以直接读。

在任意栏目页点上方的 `#标签` 按钮即可筛选，再点一次取消。

# RSS 订阅

不用登录账号，在任何 RSS 阅读器里都能追更：

- **全部文章：** `/blog/feed.xml`
- **只订某个栏目：** `/blog/feed.xml?category=news`、`?category=users`、`?category=developers` 或 `?category=agents`

每个栏目页的网页头部都已经声明了对应栏目的 RSS 地址，把栏目链接直接贴进大多数阅读器就能自动识别。

# 给 AI agent 的 Markdown 与 `/llms.txt`

Blog 里的每篇文章在网址末尾加上 `.md` 就能拿到纯 Markdown 原文（例如 `/blog/skill-for-agents.md`），带 YAML front matter 和完整链接。想让 AI 编程搭档一次看到所有指南，直接把 [`/llms.txt`](/llms.txt) 发给它就行。

# 社区入口与贡献榜

gizlet.io 页头右侧常驻官方社区入口：**Discord**、**QQ 群**、**X**、**GitHub**、**YouTube** 和 **TikTok**。点开 Discord、X 或 GitHub 弹窗时，既能直接加入官方社区（置顶在 **0** 号位），也能看到该平台按本赛季 [Fame](/blog/earn-fame) 排名的开发者贡献榜。

# 查看服务状态

如果商店、下载或登录打开异常，可以访问 **[status.gizlet.io](https://status.gizlet.io)**（也可直接访问 `/status` 或点击页脚的**服务状态**）。状态页每 10 分钟从中国大陆、日本和美国探测一次 `gizlet.io` 和 `gizlet.cc` 镜像站，展示最近 24 小时的可用性。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (10, '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993', 'zh-TW', '取得最新消息：Blog、RSS、社群與服務狀態', '在哪裡看 Gizlet 的版本發佈與指南、如何依分類訂閱 RSS、加入官方社群、查看服務狀態頁，以及如何把文件交給 AI agent。', '質子 OS 的新版本、新支援的掌機、使用說明與線上服務狀態在 gizlet.io 都有固定入口，不必在聊天紀錄中翻找。

# Blog 的四個分類

開啟 [gizlet.io/blog](/blog) 可一次查看總覽，也能直接進入感興趣的分類：

- **[新聞與發佈](/blog/news)** — 版本發佈、新功能與新支援的掌機，依時間軸排列。
- **[寫給使用者](/blog/users)** — 桌面程式、網站與掌機啟動器的使用說明，以及 [Fame](/blog/earn-fame) 介紹。
- **[寫給開發者](/blog/developers)** — 設計、開發與發佈遊戲和應用程式到 Gizlet Store 的指南。
- **[寫給 Agent](/blog/agents)** — 寫給 AI 程式開發 agent 的技術參考知識庫，人類也能直接閱讀。

在任一分類頁點擊上方的 `#標籤` 按鈕即可篩選，再點一次取消。

# RSS 訂閱

無須登入帳號，在任何 RSS 閱讀器中都能追蹤更新：

- **全部文章：** `/blog/feed.xml`
- **單一分類：** `/blog/feed.xml?category=news`、`?category=users`、`?category=developers` 或 `?category=agents`

每個分類頁的 HTML 標頭皆已宣告對應的 RSS 位址，把分類網址貼進多數閱讀器即可自動辨識。

# 給 AI agent 的 Markdown 與 `/llms.txt`

Blog 的每篇文章在網址尾端加上 `.md` 就能取得純 Markdown 原文（例如 `/blog/skill-for-agents.md`），附帶 YAML front matter 與完整絕對連結。若要讓 AI 開發夥伴一次掌握全部文件，直接把 [`/llms.txt`](/llms.txt) 交給它即可。

# 社群入口與貢獻榜

gizlet.io 頁首右側常駐官方社群入口：**Discord**、**QQ 群**、**X**、**GitHub**、**YouTube** 與 **TikTok**。點開 Discord、X 或 GitHub 視窗時，除了能直接進入官方社群（固定在 **0** 號位），也能瀏覽該平台依本季 [Fame](/blog/earn-fame) 排序的開發者貢獻榜。

# 查看服務狀態

如果商店、下載或登入出現異常，請查看 **[status.gizlet.io](https://status.gizlet.io)**（亦可開啟 `/status` 或點擊頁尾的**服務狀態**）。狀態頁每 10 分鐘從中國大陸、日本與美國探測 `gizlet.io` 與 `gizlet.cc` 鏡像站，顯示最近 24 小時的狀態。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (11, 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51', 'ja', 'Gizlet の仕組み：GitHub リポジトリから携帯機まで', 'gizlet.toml と GitHub Release から始まり、gizlet.io の自動チェックと R2 ミラーを経て、携帯機・PC・ブラウザへ届くまでの全体像を解説します。', 'Gizlet には閉じたアップロード画面はありません。あなた自身の GitHub リポジトリが唯一の正本です。全体の流れを押さえておくと、開発・デバッグ・公開がぐっとスムーズになります。

# コードからプレイヤーへ届く 5 ステップ

```
GitHub リポジトリ（gizlet.toml + ソースコード）
  → GitHub Actions（.gzl パッケージ生成 + GitHub Release 作成）
  → OIDC 通知 POST https://gizlet.io/api/v1/publish
  → gizlet.io キュー（R2 へミラー + manifest / CHECKSUMS 検証）
  → 各ランチャー（Gizlet OS / macOS / Windows）＆ Web プレイヤー（gizlet.io/play/...）
```

1. **リポジトリ直下の `gizlet.toml` が作品を定義します。** 逆ドメイン形式の `id`、名前、`version`、種別（`app` または `service`）、ストア用アート、多言語テキスト、各ターゲットのパッケージ（`[[packages]]`）を 1 ファイルにまとめます。全フィールドの仕様は [gizlet.toml リファレンス](/blog/agent-gizlet-toml) を参照してください。
2. **CI が `.gzl` を組み立て、GitHub Release を作ります。** `.gzl` は通常の ZIP で、実行ファイル（または Web バンドル）、生成された `manifest.json`、他すべてのファイルの SHA-256 を並べた `CHECKSUMS` を含みます。ファイル名は `<id>-<version>-<target>-<tier>.gzl` です。
3. **CI が GitHub Actions OIDC で gizlet.io に通知します。** 共有ワークフロー `store-channels.yml` を使えば OIDC トークンで `POST /api/v1/publish` を呼ぶため、固定の API キーは不要です。
4. **gizlet.io が各パッケージをミラー・検証します。** バックグラウンドキューがリリース tag の `gizlet.toml` を読み取り、各 `.gzl` を Cloudflare R2 にストリーム保存しながらサイズ・SHA-256・`manifest.json`・`CHECKSUMS`・実行ファイル形式・容量上限を検証し、`ready` または `failed` を確定します。
5. **プレイヤーがどの端末からでも入手・プレイできます。** Gizlet OS・macOS・Windows のランチャーは `gizlet.io`（または `gizlet.cc` などの公式ミラー）から端末に合うパッケージを取得します。`wasm32-unknown-emscripten` の Web パッケージを含めれば、`gizlet.io/play/github.com/<owner>/<repo>` でそのままブラウザ試遊も可能です。

# ひとつのワークフローで 2 つのチャンネル

各 gizlet はリリース tag に応じて自動で 2 チャンネルに分かれます。

- **Dev（`v<version>-dev.<run>`）** — `main` へのプッシュごとに GitHub pre-release として公開され、新しいビルドが `ready` になると古い開発版は自動削除されます。
- **Stable（`v<version>`）** — `main` 上で `v<version>` タグを打ったときに公開されます。安定版は削除されず、端末は既定で安定版を追います。

# 公開範囲と掲載の仕組み

検証に通ると直リンク（`gizlet.io/github.com/<owner>/<repo>` や短縮 ID）からすぐインストール可能になり、警告ゼロで [Explore](/explore) に表示されます。携帯機ストアの注目棚や標準検索への掲載は、いいねやコメントを参考にしたキュレーションで行われます。他アプリから呼ばれる補助パッケージなどは `gizlet.toml` に `publish = false` を設定すると、直リンクと更新を残したまま一覧から隠せます。

# 次に読む記事

- 開発スタックを選ぶ：[技術スタックの選び方：Rust + raylib・Flutter・移植](/blog/choose-a-stack)
- AI と一緒に 1 作目を作る：[一文で、はじめての Gizlet を作る](/blog/your-first-gizlet-in-one-sentence)
- ストアへ公開する：[Gizlet Store へ公開する](/blog/publish-to-store)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (11, 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51', 'zh-CN', 'Gizlet 怎么运作：从 GitHub 仓库到掌机', '一张链路讲清 gizlet 如何从 gizlet.toml 和 GitHub Release 出发，经过 gizlet.io 的自动检查与 R2 镜像，到达掌机、桌面端和浏览器。', 'Gizlet 没有封闭的后台上传系统——你的 GitHub 仓库本身就是唯一事实来源。摸清整条链路后，开发、排错和发布都会顺手很多。

# 从代码到玩家的五步

```
GitHub 仓库（gizlet.toml + 源码）
  → GitHub Actions（打包 .gzl + 创建 GitHub Release）
  → OIDC 通知 POST https://gizlet.io/api/v1/publish
  → gizlet.io 队列（流式镜像到 R2 + 校验 manifest 与 CHECKSUMS）
  → 各端启动器（质子 OS、macOS、Windows）与网页播放器（gizlet.io/play/...）
```

1. **仓库根目录的 `gizlet.toml` 描述作品。** 这一个文件声明反向域名 `id`、名称、`version`、类型（`app` 或 `service`）、商店封面截图、多语言文案和各平台包（`[[packages]]`）。完整字段规则见[gizlet.toml 字段参考](/blog/agent-gizlet-toml)。
2. **CI 打出 `.gzl` 包并发布 GitHub Release。** `.gzl` 本质上是标准 ZIP，根目录包含程序文件、构建生成的 `manifest.json`，以及记录其余每个文件 SHA-256 的 `CHECKSUMS`。包文件名固定为 `<id>-<version>-<target>-<tier>.gzl`。
3. **CI 通过 GitHub Actions OIDC 通知 gizlet.io。** 调用共享工作流 `store-channels.yml` 后，GitHub 直接用 OIDC 令牌向 `POST /api/v1/publish` 发起收录请求，不需要配置长期密钥。
4. **gizlet.io 镜像并检查每个包。** 后台队列读取对应 tag 上的 `gizlet.toml`，把每个 `.gzl` 从 GitHub 流式写入 Cloudflare R2，记录体积和 SHA-256，校验 `manifest.json`、`CHECKSUMS`、入口可执行文件格式和大小上限，最终标为 `ready` 或 `failed`。
5. **玩家在任意端安装或试玩。** 质子 OS、macOS 和 Windows 上的启动器通过 `gizlet.io`（或 `gizlet.cc` 等官方镜像）拉取对应架构的包；如果包含 `wasm32-unknown-emscripten` 网页包，点开 `gizlet.io/play/github.com/<owner>/<repo>` 就能直接在浏览器里玩。

# 一套工作流，两个发布通道

每个 gizlet 都按 tag 版本号自动分为两个通道：

- **开发版（`v<version>-dev.<run>`）** — 每次推送到 `main` 自动发布为 GitHub pre-release；新版检查通过后，旧开发版会自动清理。
- **稳定版（`v<version>`）** — 在 `main` 上打 `v<version>` tag 时发布。稳定版永不自动删除，所有设备默认订阅稳定版。

# 可见性与上架

检查通过后，作品立刻可以通过直链（`gizlet.io/github.com/<owner>/<repo>` 或短 ID）安装并拥有专属网页；零警告通过后会进入 [Explore](/explore)，玩家可以试玩、点赞和评论。进入掌机商店首页精选与默认列表属于编辑审核环节，社区反馈会作为参考。如果某个包仅供其他应用依赖，可在 `gizlet.toml` 里设 `publish = false`，保留直链安装和更新但隐藏于公开列表。

# 下一步

- 选定开发技术栈：[选技术栈：Rust + raylib、Flutter 还是移植](/blog/choose-a-stack)。
- 想让 AI 搭档帮你从零做出第一个作品：[一句话，做出你的第一个 Gizlet](/blog/your-first-gizlet-in-one-sentence)。
- 准备正式上线：[发布到 Gizlet Store](/blog/publish-to-store)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (11, 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51', 'zh-TW', 'Gizlet 怎麼運作：從 GitHub 倉庫到掌機', '完整說明一個 gizlet 如何從 gizlet.toml 與 GitHub Release 出發，經過 gizlet.io 自動檢查與 R2 鏡像，送到掌機、電腦與瀏覽器。', 'Gizlet 沒有封閉的上傳後台——你的 GitHub 倉庫本身就是唯一資料來源。理解整條流程後，開發、除錯與發佈都會更順手。

# 從程式碼到玩家的五個步驟

```
GitHub 倉庫（gizlet.toml + 程式碼）
  → GitHub Actions（打包 .gzl + 建立 GitHub Release）
  → OIDC 通知 POST https://gizlet.io/api/v1/publish
  → gizlet.io 佇列（串流鏡像到 R2 + 驗證 manifest 與 CHECKSUMS）
  → 各端啟動器（質子 OS、macOS、Windows）與網頁播放器（gizlet.io/play/...）
```

1. **倉庫根目錄的 `gizlet.toml` 描述作品。** 這個檔案宣告反向網域 `id`、名稱、`version`、類型（`app` 或 `service`）、商店圖片、多語言文案與各平台套件（`[[packages]]`）。完整欄位規則請見[gizlet.toml 欄位參考](/blog/agent-gizlet-toml)。
2. **CI 打包 `.gzl` 並建立 GitHub Release。** `.gzl` 本質上是標準 ZIP，根目錄包含執行檔、建置產生的 `manifest.json`，以及記錄其他所有檔案 SHA-256 的 `CHECKSUMS`。檔名規則固定為 `<id>-<version>-<target>-<tier>.gzl`。
3. **CI 透過 GitHub Actions OIDC 通知 gizlet.io。** 使用共用工作流程 `store-channels.yml` 後，GitHub 直接以 OIDC 權杖呼叫 `POST /api/v1/publish`，無須管理長期金鑰。
4. **gizlet.io 鏡像並驗證每個套件。** 背景佇列讀取 tag 上的 `gizlet.toml`，將每個 `.gzl` 從 GitHub 串流寫入 Cloudflare R2，計算檔案大小與 SHA-256，檢查 `manifest.json`、`CHECKSUMS`、入口執行檔格式與容量限制，最後標記為 `ready` 或 `failed`。
5. **玩家於各平台安裝或遊玩。** 質子 OS、macOS 與 Windows 啟動器透過 `gizlet.io`（或 `gizlet.cc` 等官方鏡像站）下載對應架構套件；若內含 `wasm32-unknown-emscripten` 網頁套件，開啟 `gizlet.io/play/github.com/<owner>/<repo>` 即可在瀏覽器直接遊玩。

# 一套工作流程，兩個發佈通道

每個 gizlet 會依 tag 版本自動分為兩個通道：

- **開發版（`v<version>-dev.<run>`）** — 每次推送到 `main` 自動發佈為 GitHub pre-release；新版驗證通過後，舊開發版會自動清除。
- **穩定版（`v<version>`）** — 在 `main` 打上 `v<version>` tag 時發佈。穩定版永不自動刪除，裝置預設跟進穩定版。

# 可見性與上架

驗證通過後，作品立刻能以直連網址（`gizlet.io/github.com/<owner>/<repo>` 或短 ID）安裝並擁有專屬頁面；零警告通過後會出現在 [Explore](/explore)，供玩家試玩、按讚與留言。列入掌機商店推薦與搜尋清單屬於編輯上架流程，並會參考社群回饋。若套件僅供其他應用相依，可在 `gizlet.toml` 設定 `publish = false`，保留直連安裝與更新而不顯示於公開清單。

# 下一步

- 選擇合適的開發路線：[選技術棧：Rust + raylib、Flutter 還是移植](/blog/choose-a-stack)。
- 交給 AI 夥伴從零打造第一個作品：[一句話，做出你的第一個 Gizlet](/blog/your-first-gizlet-in-one-sentence)。
- 準備正式發佈：[發佈到 Gizlet Store](/blog/publish-to-store)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (12, '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2', 'ja', '技術スタックの選び方：Rust + raylib・Flutter・移植', 'Gizlet のゲーム、コントローラー向けアプリ、バックグラウンドサービス、オープンソース移植でどのスタックを選ぶべきかを、実例リポジトリと scripts/dev.sh の共通ルールとともに解説します。', 'Gizlet OS では DRM/KMS と OpenGL ES 3.0 の上でネイティブな arm64 Linux バイナリがそのまま動きます。RK3326 携帯機（クアッド Cortex-A35 1.5 GHz、Mali-G31 MP2、RAM 1 GB）の制約に合うスタックを最初に選んでおくと、あとから性能やパッケージングでつまずきにくくなります。

# 1. Rust + raylib（ゲームと軽量ネイティブアプリの第一選択）

Gizlet OS で最も実績があり、携帯機ランチャー自身もこの構成で作られています。

- **向いている用途：** 2D ゲーム、軽量 3D ゲーム、コントローラー前提のツール、サービスの設定画面。
- **強い理由：** Gizlet OS Runtime 1 に `libraylib.so.600`・glibc・Mesa（Panfrost）・共有フォント Gizlet Sans が入っているため、`.gzl` を非常に小さく保てます。[gizlet/rayui](https://github.com/gizlet/rayui) を使えばランチャーと同じフォーカス移動・テーマ・UI 効果音が手に入り、[gizlet/device-input](https://github.com/gizlet/device-input) で携帯機 evdev・A/B 入替・PC 割り当て・Web 試遊を単一ルールで統一できます。
- **1 つのコードでマルチ展開：** Gizlet OS（`aarch64-unknown-linux-gnu`）、macOS（Apple シリコン／Intel）、Windows x64、Web（`wasm32-unknown-emscripten`）に対応できます。
- **実例リポジトリ：** [gizlet/overeaten](https://github.com/gizlet/overeaten)（3D＋Web＋PC）、[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)（最小 rayui サンプル）、[li3g/little-prince](https://github.com/li3g/little-prince)（3D＋絵本）。
- **性能の基準：** 複雑な UI や 3D を描く前に、[Rust + raylib 携帯機パフォーマンスリファレンス](/blog/agent-raylib-performance)を確認してください。

# 2. Flutter + `flutter_gizlet`（情報量の多い UI やメディアアプリ）

- **向いている用途：** コンテンツ量の多いコントローラー向けアプリ、メディアプレイヤー、既存 Flutter アプリの展開。
- **動き方：** [gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet) で `flutter-pi` ベースの DRM/KMS ランナーと一緒にパッケージ化します。十字キーが矢印キー、A が Enter、B が Escape にマップされ、A/B 入替もランナー側で適用済みなのでアプリ側で再反転してはいけません。
- **現在の注意点：** `flutter_gizlet` 0.1.0 のランナーには [gizlet/live](https://github.com/gizlet/live) の `tool/ci.sh` が示しているゲームパッド入力パッチ（動画再生なら GStreamer パッチも）が必要で、ARM64 Linux ランナー上でパッケージ化します。`gizlet.toml` の `version` は 3 桁形式（`X.Y.Z`）にしてください。

# 3. C / C++ / Go 移植と Bun スクリプト

- **エンジンや OSS の移植：** ネイティブ C/C++ 作品は Debian スナップショットのランタイムを同梱するか Runtime 1 にリンクできます（例：[gizlet/supertux](https://github.com/gizlet/supertux)、[gizlet/browser](https://github.com/gizlet/browser)）。なお Godot 4 のような重いエンジンは RK3326 で 0.8〜1.5 FPS 程度にとどまり（アーカイブ済み `gizlet/tanks-of-freedom-ii` 参照）、30〜60 FPS のゲームには向きません。
- **バックグラウンドサービス（`kind = "service"`）：** サービス本体は Go や Rust が扱いやすく（例：[gizlet/tailscale](https://github.com/gizlet/tailscale)）、全画面の `settings` プログラムには Rust + raylib が合います。
- **軽量スクリプト：** ルートファイルシステムに `/usr/bin/bun` が同梱されているため、軽量な補助ツールやスクリプトもそのまま動かせます。

# 共通コマンド入口：`scripts/dev.sh`

どのスタックを選んでも、リポジトリに薄い `scripts/dev.sh` を置いて人と CI の両方が同じ 4 コマンドを呼べるようにします。

```sh
./scripts/dev.sh run        # PC 上でキーボード・コントローラー確認
./scripts/dev.sh build      # ロックファイルを使ったローカルビルド
./scripts/dev.sh test       # 実機不要の自動テスト
./scripts/dev.sh package    # dist/ へ .gzl パッケージを出力
```

CI ではチェックアウト直後に `gizlet/.github/.github/actions/version@latest` が `gizlet.toml` へバージョンを書き込むため、`package` は常に `gizlet.toml` から `version` を読み取り、独自にサフィックスを付けないでください。

次は[携帯機向けゲームとアプリの設計](/blog/handheld-game-design)を読むか、[リポジトリマップ](/blog/agent-repo-map)で公式リポジトリ全体を確認してください。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (12, '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2', 'zh-CN', '选技术栈：Rust + raylib、Flutter 还是移植', '开发 Gizlet 游戏、手柄应用、后台服务或移植开源项目时怎么选技术栈，附现成的参考仓库和统一的 scripts/dev.sh 约定。', '质子 OS 在掌机上通过 DRM/KMS 与 OpenGL ES 3.0 直接运行原生 arm64 Linux 程序。对照 RK3326 的硬件条件（四核 Cortex-A35 1.5 GHz、Mali-G31 MP2、1 GB 内存）选好路线，能省掉后面大量性能和打包上的弯路。

# 一、Rust + raylib（游戏和轻量原生应用的首选）

这是质子 OS 上验证最充分的路线，掌机启动器本身也是这么写的。

- **适合做什么：** 2D 游戏、轻量 3D 游戏、手柄优先的工具应用，以及后台服务的设置界面。
- **为什么顺手：** 质子 OS Runtime 1 内置 `libraylib.so.600`、glibc、Mesa（Panfrost）和共用字体 Gizlet Sans，应用包体非常小。搭配 [gizlet/rayui](https://github.com/gizlet/rayui) 可直接复用启动器同款焦点导航、深浅主题和界面音效；搭配 [gizlet/device-input](https://github.com/gizlet/device-input) 一套规则同时搞定掌机 evdev、A/B 互换、桌面改键和网页试玩。
- **一次编写多端发布：** 可同时构建质子 OS（`aarch64-unknown-linux-gnu`）、macOS（Apple 芯片与 Intel）、Windows x64 以及浏览器版（`wasm32-unknown-emscripten`）。
- **参考仓库：** [gizlet/overeaten](https://github.com/gizlet/overeaten)（3D + 网页 + 桌面端）、[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)（最小 rayui 模板）、[li3g/little-prince](https://github.com/li3g/little-prince)（3D + 绘本）。
- **性能基线：** 动工复杂界面或 3D 前，建议先看[Rust + raylib 掌机性能参考](/blog/agent-raylib-performance)。

# 二、Flutter + `flutter_gizlet`（复杂 UI 与媒体应用）

- **适合做什么：** 信息密度高的手柄应用、音视频播放器，或把已有 Flutter 项目搬到质子 OS。
- **运行方式：** 通过 [gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet) 打包基于 `flutter-pi` 的 DRM/KMS 运行器。运行器把十字键映射为方向键、A 映射为 Enter、B 映射为 Escape（已自动处理 A/B 互换，应用不要重复交换）。
- **当前注意事项：** `flutter_gizlet` 0.1.0 发布的运行器需要打上手柄输入补丁（需要播视频还需 GStreamer 补丁），具体做法可照抄 [gizlet/live](https://github.com/gizlet/live) 的 `tool/ci.sh`，并在 ARM64 Linux runner 上打包。`gizlet.toml` 的 `version` 请保持三段式（`X.Y.Z`）。

# 三、C / C++ / Go 移植与 Bun 脚本

- **开源游戏与引擎移植：** 原生 C/C++ 项目可以自带固定快照的 Debian 运行时或链接 Runtime 1，参考 [gizlet/supertux](https://github.com/gizlet/supertux) 和 [gizlet/browser](https://github.com/gizlet/browser)。注意 Godot 4 这类重型引擎在 RK3326 上只有约 0.8–1.5 FPS（见归档仓库 `gizlet/tanks-of-freedom-ii`），不适合拿来做流畅掌机游戏。
- **后台服务（`kind = "service"`）：** 服务主体适合用 Go 或 Rust 编写（参考 [gizlet/tailscale](https://github.com/gizlet/tailscale)），再配一个 Rust + raylib 写的全屏 `settings` 设置程序。
- **轻量脚本：** 质子 OS 底座自带 `/usr/bin/bun`，适合做轻量命令行工具和胶水脚本。

# 统一入口：`scripts/dev.sh`

不管选哪条路线，都建议在仓库放一个薄包装脚本 `scripts/dev.sh`，让本地开发和 CI 调同样的四个命令：

```sh
./scripts/dev.sh run        # 在电脑上试跑（键盘 + 手柄）
./scripts/dev.sh build      # 基于锁文件构建本地可执行文件
./scripts/dev.sh test       # 不依赖真机的自动化测试
./scripts/dev.sh package    # 打出 .gzl 包到 dist/
```

CI 里 `gizlet/.github/.github/actions/version@latest` 会在 checkout 后把本次版本号写入 `gizlet.toml`，所以 `package` 只需直接读取 `gizlet.toml` 的 `version`，不要在脚本里硬编码后缀。

接下来可以看[掌机游戏的玩法设计](/blog/handheld-game-design)，或查阅完整的[仓库地图](/blog/agent-repo-map)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (12, '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2', 'zh-TW', '選技術棧：Rust + raylib、Flutter 還是移植', '開發 Gizlet 遊戲、手把應用、背景服務或移植開源專案時該如何選路線，附實際範例倉庫與統一的 scripts/dev.sh 規範。', '質子 OS 在掌機上透過 DRM/KMS 與 OpenGL ES 3.0 直接執行原生 arm64 Linux 程式。先對照 RK3326 的硬體條件（四核心 Cortex-A35 1.5 GHz、Mali-G31 MP2、1 GB 記憶體）選好路線，可以省下後續大量效能與打包的試錯成本。

# 一、Rust + raylib（遊戲與輕量原生應用的首選）

這是質子 OS 上驗證最完整的路線，掌機啟動器本身也採用這個組合。

- **適合做什麼：** 2D 遊戲、輕量 3D 遊戲、手把優先的工具應用，以及背景服務的設定介面。
- **優勢：** 質子 OS Runtime 1 內建 `libraylib.so.600`、glibc、Mesa（Panfrost）與共用字型 Gizlet Sans，套件體積非常小。搭配 [gizlet/rayui](https://github.com/gizlet/rayui) 可沿用啟動器風格的焦點導覽、深淺主題與音效；搭配 [gizlet/device-input](https://github.com/gizlet/device-input) 一套規則同時支援掌機 evdev、A/B 互換、桌面改鍵與網頁試玩。
- **一套程式碼多端發佈：** 可同時建置質子 OS（`aarch64-unknown-linux-gnu`）、macOS（Apple 晶片與 Intel）、Windows x64 與瀏覽器版（`wasm32-unknown-emscripten`）。
- **參考倉庫：** [gizlet/overeaten](https://github.com/gizlet/overeaten)（3D + 網頁 + 桌面端）、[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)（最小 rayui 範例）、[li3g/little-prince](https://github.com/li3g/little-prince)（3D + 繪本）。
- **效能紅線：** 撰寫複雜介面或 3D 前，建議先讀[Rust + raylib 掌機效能參考](/blog/agent-raylib-performance)。

# 二、Flutter + `flutter_gizlet`（豐富 UI 與媒體應用）

- **適合做什麼：** 資訊量大的手把應用、影音播放器，或將現有 Flutter 專案移植到質子 OS。
- **執行方式：** 透過 [gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet) 打包基於 `flutter-pi` 的 DRM/KMS 執行器。執行器將十字鍵對應到方向鍵、A 對應到 Enter、B 對應到 Escape（已套用 A/B 互換，應用程式不可重複交換）。
- **目前注意事項：** `flutter_gizlet` 0.1.0 發佈的執行器需套用手把輸入修補（播放影音另需 GStreamer 修補），做法可參考 [gizlet/live](https://github.com/gizlet/live) 的 `tool/ci.sh`，並在 ARM64 Linux runner 上打包。`gizlet.toml` 的 `version` 請維持三段式（`X.Y.Z`）。

# 三、C / C++ / Go 移植與 Bun 指令碼

- **開源遊戲與引擎移植：** 原生 C/C++ 專案可附帶固定快照的 Debian 執行環境或連結 Runtime 1，參考 [gizlet/supertux](https://github.com/gizlet/supertux) 與 [gizlet/browser](https://github.com/gizlet/browser)。需留意 Godot 4 等重型引擎在 RK3326 上僅約 0.8–1.5 FPS（見已封存的 `gizlet/tanks-of-freedom-ii` 記錄），不適合用來製作流暢掌機遊戲。
- **背景服務（`kind = "service"`）：** 服務本體適合使用 Go 或 Rust（參考 [gizlet/tailscale](https://github.com/gizlet/tailscale)），並搭配一個 Rust + raylib 撰寫的全螢幕 `settings` 設定程式。
- **輕量指令碼：** 質子 OS 底座內建 `/usr/bin/bun`，適合撰寫輕量命令列工具與整合指令碼。

# 統一指令入口：`scripts/dev.sh`

不論選擇哪一條路線，都建議在倉庫提供薄封裝 `scripts/dev.sh`，讓本機開發與 CI 呼叫同一組指令：

```sh
./scripts/dev.sh run        # 在電腦上試跑（鍵盤 + 手把）
./scripts/dev.sh build      # 依鎖定檔建置本機執行檔
./scripts/dev.sh test       # 不需實機的自動化測試
./scripts/dev.sh package    # 輸出 .gzl 套件到 dist/
```

在 CI 中，`gizlet/.github/.github/actions/version@latest` 會在 checkout 後將本次版本號寫入 `gizlet.toml`，因此 `package` 只需直接讀取 `gizlet.toml` 的 `version`，不要在指令碼裡硬寫後綴。

接著可以閱讀[掌機遊戲的玩法設計](/blog/handheld-game-design)，或查看完整的[倉庫地圖](/blog/agent-repo-map)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (13, '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0', 'ja', '携帯機向けゲームとアプリの設計：小画面・ボタン操作・カートリッジアート', '4:3 のポケット画面と物理ボタンで心地よく遊ぶための設計ポイントです。短いループ、意味のある変化、コントローラー前提の UI、3 層構造のストアアートをまとめます。', 'レトロ携帯機はポケットから取り出して電車で 5 分、ソファで 20 分遊ぶ道具です。PC 向けのマウス操作を縮小するのではなく、**640×480（または 1024×768）の 4:3 画面**と**物理ボタン**に合わせて設計することで、ホームにお気に入り登録される作品になります。

# まず 1 本の遊べるスライスを作る

実装前に 1 分で読める短い設計メモを書き、誰がいつ遊ぶのか、核となる判断は何か、最初の 1 スライスでどこまで作るかを決めます。

- **1 ループを最後まで通す** — 操作 → フィードバック → 結果 → 勝敗 → すぐリトライ。ステージを 10 個増やす前に、10 秒で目的が伝わり、なぜ成功・失敗したかが分かり、**A** ですぐ再挑戦できる状態を仕上げます。
- **1 プレイの長さを合わせる** — 1〜5 分で区切りが付く長さが理想です。**Home（Fn）** を押すとランチャーに戻るため、**SIGTERM** を受け取ったら確実にセーブしてください。

# 判断を生むバリエーション

ランダム要素は、理不尽な詰みではなく「どう動くか考える面白さ」を生むときに機能します。

- **意味のある変化** — 部屋レイアウトの変化、ギミック順序の入れ替え、シード付きドラフト、日替わりルールなど、基本ルールを覚えやすく保ったまま状況を変えます。
- **クリア可能性を保証する** — 構成的生成や到達可能性チェックを入れ、クリア不能な面を出さないようにします。
- **固定シードを用意する** — ゲームロジックの乱数と演出の乱数を分け、固定シードを受け取れるようにすると再現や自動テストが簡単になります。

# 手触りと視認性

3.5 インチ画面では細密さより分かりやすさが重要です。

- **はっきりしたシルエットとコントラスト** — 640×480 でもプレイヤー・敵・ギミックを一瞬で見分けられる配色にします。
- **明快な手応え** — ヒットストップ、短い画面揺れ、フラッシュ、効果音を大事な操作に合わせ、成功とミスをすぐ伝えます。
- **自然なボタン配置** — 主操作は **A**、戻るは **B**、補助操作は **X/Y** と **L/R**、一時停止は **Start** に寄せます。入力は必ず `gizlet/device-input` 経由にすると、A/B 入替・PC 割り当て・Web 試遊すべてが自動で揃います。

# コントローラー前提のアプリと物語

- **アプリ** — 起動から主目的まで最短の導線を描きます。初期フォーカスを一目で分かるようにし、十字キー＋A/B だけで完結させ、データが空のときやオフライン時の画面を先に決めておきます。
- **物語** — 膨大な設定集の前に、遊べる 1 シーンを最後まで作ります。選択肢には即座の反応、状態変化、そして結末または合流点を用意します。

# ストアのカートリッジアート

Gizlet Store のカードは `gizlet.toml` の 3 層で構成されます。

```toml
color = "#6C8CFF"
pattern = "store/pattern.png"
icon = "store/icon.png"
```

- **`color`** — ストア棚・作品ページ・ランチャーで使うカートリッジ外装色です。
- **`icon`** — 正方形の PNG／JPEG／WebP（256×256 以上）。ラベル枠はストア側が自動で角丸に切り抜くため、**角を透過させず全面ベタ塗り（フルブリード）**で作ってください。
- **`pattern`**（任意） — 透過付きの 512×512 シームレスタイル（PNG／WebP）。カートリッジでは 128 CSS px、ヘッダーでは 256 CSS px ごとに繰り返されます。タイトルが読みやすいよう淡く軽量（数十 KB）に保ちます。
- **`cover` と `screenshots`** — `cover` に 16:9 のキーアート（1280×720 以上）、`screenshots` に 1024×768（4:3）の実機スクリーンショットを最大 8 枚登録します。

準備ができたら[Gizlet Store へ公開する](/blog/publish-to-store)と[ひとつの Gizlet ゲームを Web・PC・携帯機へ同時に公開する](/blog/publish-a-playable-gizlet)へ進んでください。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (13, '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0', 'zh-CN', '掌机游戏的玩法设计：小屏、手柄与卡带美术', '在 4:3 口袋屏幕和实体按键上什么更好玩：短局循环、有意义的变化、清晰的手柄界面、叙事节奏，以及三层结构的商店卡带美术。', '掌机装在口袋里，经常是在地铁上玩五分钟，或者窝在沙发上玩二十分钟。面向 **640×480（或 1024×768）的 4:3 屏幕**和**实体按键**来设计，而不是把电脑鼠键界面硬缩进去，作品才容易被玩家收藏在首页反复打开。

# 先做出一个完整可玩的切片

动工前写一份一分钟就能读完的简报：给谁用、在什么场景玩、核心抉择是什么、第一个可玩切片做到哪为止。

- **先跑通一整个闭环** — 操作 → 反馈 → 后果 → 胜负结算 → 一键重开。在堆十个关卡之前，先确认玩家十秒内能看懂目标、明白为什么赢或输，并且按 **A** 就能立刻再来一局。
- **贴合掌机单局节奏** — 每局控制在 1–5 分钟、随时方便停手。记得监听 **SIGTERM** 保存进度，因为玩家按 **Home（Fn）** 键时会直接退回启动器。

# 让变化带来决策

好的随机性改变的是玩家的判断，而不是随机出无解死局。

- **有意义的变化** — 变化的房间排布、轮换的机关顺序、带种子的构筑或每日规则，在规则稳定好学的前提下制造每局不同的选择。
- **保证一定能通关** — 用构造式生成或显式可达性校验，杜绝生成无解关卡。
- **支持固定种子** — 把玩法随机和视觉装饰随机分开，并暴露固定种子参数，方便复现问题和跑通自动化测试。

# 手感与清晰反馈

在 3.5 英寸屏幕上，一眼看清比堆细节重要得多：

- **强轮廓与高对比** — 主角、危险物和可交互元素在 640×480 下不用眯眼也能分辨。
- **干脆的视听反馈** — 用顿帧、轻微震屏、高亮和短音效配合关键动作，让成功和失误都有明确触感。
- **顺手的按键分配** — 主动作放 **A**，取消/返回放 **B**，次要动作放 **X/Y** 和 **L/R**，暂停放 **Start**。统一通过 `gizlet/device-input` 读输入，这样 A/B 互换、桌面改键和网页播放器都能自动适配。

# 手柄优先的应用与叙事

- **应用类作品** — 从启动到核心任务画一条最短路径：首屏焦点清晰、所有控件都能只靠十字键 + A/B 到达，并先想好空数据和离线状态的界面。
- **叙事类作品** — 先写完并跑通一个可玩场景再扩世界观。每个选项都要有即时反馈、状态变化，以及明确的结局或汇合点。

# 商店卡带美术

Gizlet Store 的卡带由 `gizlet.toml` 里的三层组成：

```toml
color = "#6C8CFF"
pattern = "store/pattern.png"
icon = "store/icon.png"
```

- **`color`** — 决定卡带外壳主色，用在商店书架、详情页和掌机启动器里。
- **`icon`** — 正方形 PNG/JPEG/WebP（至少 256×256），**铺满画布不要预先裁圆角**，商店会自动裁剪标签窗口。
- **`pattern`**（可选） — 512×512 带透明通道的无缝平铺纹样，卡带外壳每 128 CSS px 重复一次，详情页顶部每 256 CSS px 重复一次；保持浅淡轻量（几十 KB），避免抢标题的清晰度。
- **`cover` 与 `screenshots`** — `cover` 用 16:9 主视觉图（至少 1280×720），`screenshots` 放最多 8 张 1024×768 的 4:3 实机截图。

做好之后，接着看[发布到 Gizlet Store](/blog/publish-to-store) 和[把同一款 Gizlet 游戏发布到网页、电脑和掌机](/blog/publish-a-playable-gizlet)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (13, '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0', 'zh-TW', '掌機遊戲的玩法設計：小螢幕、手把與卡帶美術', '在 4:3 口袋螢幕與實體按鍵上什麼更好玩：短局循環、有意義的變化、清晰的手把介面、敘事節奏，以及三層結構的商店卡帶美術。', '掌機放進口袋裡，常在通勤時玩五分鐘，或在沙發上玩二十分鐘。針對 **640×480（或 1024×768）的 4:3 螢幕**與**實體按鍵**來設計，而不是把電腦滑鼠介面縮小硬塞，作品才會讓玩家願意收藏在首頁反覆開啟。

# 先做出一個完整可玩的切片

動手寫程式前先整理一份一分鐘讀完的簡報：給誰用、什麼情境下玩、核心抉擇是什麼、第一個可玩切片做到哪裡。

- **先跑通完整循環** — 操作 → 回饋 → 後果 → 勝負結算 → 快速重開。在堆十個關卡之前，先確認玩家十秒內看懂目標、明白成敗原因，而且按 **A** 就能立刻再試一次。
- **貼合掌機單局時長** — 每局落在 1–5 分鐘並有自然的停手點。務必在收到 **SIGTERM** 時妥善存檔，因為玩家按 **Home（Fn）** 鍵會直接回到啟動器。

# 讓變化創造選擇

好的隨機性改變的是玩家的決策，而不是隨機產出無解死路。

- **有意義的變化** — 變動的房間配置、輪換的機關節奏、種子控制的抽選或每日規則，在基礎規則穩定好懂的前提下讓每局都有新判斷。
- **確保關卡可通關** — 透過建構式生成或明確的可達性檢查，避免出現無法過關的配置。
- **保留固定種子** — 把玩法隨機與外觀裝飾隨機分開，並提供固定種子選項，方便重現問題與自動化測試。

# 手感與清晰回饋

在 3.5 吋螢幕上，一眼辨識比堆疊細節更重要：

- **鮮明輪廓與對比** — 主角、危險與互動物件在 640×480 下不需瞇眼就能分辨。
- **俐落的視聽回饋** — 用停格、輕微震動、閃光與短音效對應關鍵動作，讓成功與失誤立刻有感。
- **順手的按鍵配置** — 主動作放 **A**、取消／返回放 **B**、次要動作放 **X/Y** 與 **L/R**、暫停放 **Start**。統一透過 `gizlet/device-input` 讀取輸入，就能自動支援 A/B 互換、桌面改鍵與網頁播放器。

# 手把優先的應用與敘事

- **應用類作品** — 規劃一條從啟動直達核心任務的路徑：初始焦點明確、所有控制項都能靠十字鍵 + A/B 操作，並優先設計空資料與離線狀態。
- **敘事類作品** — 先做出一個完整可玩的場景再擴展設定集。每個選項都應帶來即時回饋、狀態變化，以及清楚的結局或匯合點。

# 商店卡帶美術

Gizlet Store 的卡帶在 `gizlet.toml` 中分為三層：

```toml
color = "#6C8CFF"
pattern = "store/pattern.png"
icon = "store/icon.png"
```

- **`color`** — 決定卡帶外殼主色，用於商店書架、作品頁與啟動器。
- **`icon`** — 正方形 PNG/JPEG/WebP（至少 256×256），**滿版構圖不要預先裁切圓角**，商店會自動裁切標籤視窗。
- **`pattern`**（選用） — 512×512 帶透明通道的無縫平鋪圖樣，卡帶外殼每 128 CSS px 重複一次、頁面標頭每 256 CSS px 重複一次；保持淡雅輕量（數十 KB），確保標題清晰易讀。
- **`cover` 與 `screenshots`** — `cover` 使用 16:9 主視覺（至少 1280×720），`screenshots` 放最多 8 張 1024×768 的 4:3 實機截圖。

完成後可接著看[發佈到 Gizlet Store](/blog/publish-to-store) 與[把同一款 Gizlet 遊戲發佈到網頁、電腦和掌機](/blog/publish-a-playable-gizlet)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (14, '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385', 'ja', 'Gizlet Store へ公開する', 'gizlet.toml の準備、check-project.py による事前検証、store-channels.yml を使った CI 連携、Dev／Stable 公開、API での最終確認までの手順をまとめます。', 'gizlet が Gizlet Store に届く経路は 2 つあります。どちらもストアのチャンネル、チェック、ダウンロード、ミラー、Web プレイヤー、インストールリンクを共有し、違うのはリリースの出どころとバージョン番号を付ける側です。gizlet は最初に選んだ経路を使い続けます。

- **GitHub で公開：** コードを GitHub に置き、GitHub Actions が OIDC で公開します。一度ワークフローを組み込めば、`main` へのプッシュで開発版、`v<version>` タグのプッシュで安定版が自動公開されます。GitHub アカウントが必要です。
- **自分のコンピュータから公開：** Gizlet アカウントだけで公開できます。手元でパッケージをビルドして gizlet.io にアップロードし、ホスト型 gizlet `gizlet.io/<owner>/<slug>` にします。バージョン番号は gizlet.io が付けます。後半の[自分のコンピュータから公開する](/blog/publish-to-store#publish-from-your-computer)を参照してください。

コードが GitHub にあり、プッシュのたびに公開したいなら GitHub を選びます。GitHub アカウントがない、または CI を用意したくないなら自分のコンピュータを選びます。後から GitHub リポジトリを紐付けて、プッシュでもビルドをアップロードできます。AI エージェントに公開を任せると、最初の公開の前にどちらの経路にするか尋ねてきます。1 章は両方の経路に共通で、2〜4 章は GitHub の設定です。

# 1. `gizlet.toml` とストア素材を用意する

リポジトリ直下の `gizlet.toml` に以下を揃えます。

- **必須メタデータ：** 逆ドメインの `id`、`name`、`-` や `+` を付けないプレーンな `version`（例：`0.1.0`）、`category`（`game` または `app`）、ビルド対象ごとの `[[packages]]`（PC で動く作品なら Gizlet OS に加えて macOS・Windows も同梱してください）。
- **掲載用アセット：** 警告ゼロで [Explore](/explore) に並ぶよう、`description`、正方形 `icon`（256×256 以上）、16:9 `cover`（1280×720 以上）、`screenshots`、`controls`、必要に応じた多言語の `[names]`・`[descriptions]`・`[about]` を設定します。
- **非公開リポジトリの場合：** ストアがリリースを取得できるよう、対象リポジトリへ [gizlet-bot GitHub App](https://github.com/apps/gizlet-bot) のアクセス権を付与してください。

プッシュ前に [gizlet/skill](https://github.com/gizlet/skill) のチェッカーを回し、エラーをすべて解消します。

```sh
python3 path/to/skill/skills/gizlet-dev/scripts/check-project.py .
```

# 2. Store CI ワークフローを追加する

[Store CI テンプレート](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/assets/store-ci.yml)を `.github/workflows/store-ci.yml` にコピーし、パッケージング手順を自分のスタックに合わせて調整します。重要な点は 3 つです。

- **チェックアウト直後に version アクションを実行する：** パッケージングを行う各ジョブに `uses: gizlet/.github/.github/actions/version@latest` を入れます。PR や `main` プッシュ時はランナー上の `gizlet.toml` へ `<version>-dev.<run>` を書き込み、タグ時は `<version>` のままにします。`./scripts/dev.sh package` はその値をそのまま `manifest.json` と `.gzl` 名へ使います。
- **`.gzl` を `gizlet-packages` アーティファクト直下にアップロードする：** 共有ワークフロー `gizlet/.github/.github/workflows/store-channels.yml@latest` がそれを引き取って Release 作成と OIDC 公開を行います。
- **release ジョブに `contents: write` と `id-token: write` を付ける：** テンプレートの `concurrency` を残し、`push` トリガーへ `paths` や `paths-ignore` を付けないでください。

`.github/workflows/` のファイルをプッシュするには、`gh auth login` で `workflow` スコープが必要です。

# 3. Dev 版と Stable 版を公開する

- **Pull Request** — テストと `.gzl` 生成（`0.1.0-dev.<run>`）のみ実行し、公開しません。
- **`main` へのプッシュ** — `v0.1.0-dev.<run>` の pre-release を作成して **dev** チャンネルへ登録し、`ready` になったあと古い `v*-dev.*` を削除します。
- **安定版の公開** — `gizlet.toml` のバージョンと一致する `main` 上のコミットへタグを打ってプッシュします。

```sh
git tag v0.1.0 <commit> && git push origin v0.1.0
```

安定版は自動削除されません。`v0.1.0` を出したらすぐ `gizlet.toml` の `version` を `0.1.1` に上げる PR をマージしておくと、次の `main` プッシュから `0.1.1-dev.N` になり Dev チャンネル側へ新しい更新が届きます。

# 4. 確認とリカバリ

Store API で `ready` とインストール解決を確認します。

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/releases/v0.1.0''
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/install?target=aarch64-unknown-linux-gnu&tier=lite''
```

`https://gizlet.io/github.com/OWNER/REPO` を開いて表示と警告の有無も確認してください。一時的な失敗なら `main` の最新ワークフローを再実行（安定版は `gh workflow run store-ci.yml --ref v<version>`）します。成果物自体に誤りがある場合は修正コミットをプッシュ（Dev）、または `version` を上げて再タグ（Stable）してください。

# 自分のコンピュータから公開する {#publish-from-your-computer}

ホスト型 gizlet には GitHub リポジトリも CI も要りません。1 章のとおり `gizlet.toml` とストア素材を用意してから、次の手順で進めます。

1. **作成する：** [gizlet.io/publish](/publish) の公開コンソール、または macOS・Windows ランチャーの「公開」ページでサインインし、「新しい gizlet」を選びます。アドレスは `gizlet.io/<自分のハンドル>/<slug>` で、アドレスも `gizlet.toml` の `id` も後から変更できません。コンソールに表示される `hosted = "gizlet.io/<handle>/<slug>"` の行を `gizlet.toml` の先頭近くに追加します。
2. **パッケージをビルドする：** `[[packages]]` に並べたものをすべて、例えば `./scripts/dev.sh package` でビルドします。
3. **ビルドをアップロードする：** プロジェクトのフォルダをコンソールにドロップします。前のビルドと違うファイルだけが送られます。アップロードのたびに開発版ビルド `v<次のバージョン>-dev.<N>` ができ、チェックに通ると dev チャンネルに入ります。
4. **安定版を公開する：** 準備ができたビルドで「安定版を公開」を選びます。manifest のバージョン以外はそのまま `v<次のバージョン>` になり、次のバージョンはパッチが 1 つ上がります。マイナーやメジャーのリリースには「新しいバージョン…」を使います。

バージョン番号は gizlet.io が付けるので、`gizlet.toml` の `version` は変更しません。Store は最新の安定版 2 つと開発版 2 つを残します。携帯機は Gizlet OS を最新のリリースに更新するとホスト型 gizlet をインストールでき、新しい macOS・Windows ランチャーと Web プレイヤーも対応しています。GitHub へのプッシュでもビルドをアップロードしたいときは、コンソールの「GitHub リポジトリ」タブでリポジトリを紐付けます。AI エージェントは Gizlet skill の `gizlet-publish.py` でこれをすべて行います。[ホスト型 gizlet：GitHub なしでこのコンピュータから公開する](/blog/agent-local-publish)を参照してください。

すべてのスキーマと検証ルールは [gizlet.toml リファレンス](/blog/agent-gizlet-toml) を参照してください。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (14, '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385', 'zh-CN', '发布到 Gizlet Store', '从准备 gizlet.toml、运行 check-project.py、配置 store-channels.yml CI，到发布开发版与稳定版并用 API 验收的完整步骤。', 'gizlet 有两条路线进入 Gizlet Store。两条路线共用 Store 的通道、检查、下载、镜像、网页播放器和安装链接，区别只在版本从哪里来、由谁编版本号。一个 gizlet 会一直走它开始时的那条路线。

- **用 GitHub 发布：** 代码放在 GitHub 上，由 GitHub Actions 通过 OIDC 发布。接好工作流之后，推 `main` 自动发开发版，打 `v<version>` tag 自动发稳定版。需要 GitHub 账号。
- **从你的电脑发布：** 只需要 Gizlet 账号。你在自己的电脑上打包，把包上传到 gizlet.io，成为托管 gizlet `gizlet.io/<owner>/<slug>`，版本号由 gizlet.io 维护。见下文的[从你的电脑发布](/blog/publish-to-store#publish-from-your-computer)。

代码已经在 GitHub 上、希望每次推送都自动发布，就选 GitHub；没有 GitHub 账号，或不想配置 CI，就选从你的电脑发布，以后仍可以绑定 GitHub 仓库，让推送也上传 build。让 AI agent 替你发布时，它会在第一次发布前问你走哪条路线。第一节两条路线都适用，第二到第四节是 GitHub 路线的设置。

# 一、准备好 `gizlet.toml` 和商店素材

先确认仓库根目录的 `gizlet.toml` 完整无误：

- **必填元数据：** 反向域名 `id`、`name`、不带 `-` 或 `+` 后缀的纯版本号 `version`（如 `0.1.0`）、`category`（`game` 或 `app`），以及各目标平台的 `[[packages]]`（只要能在电脑上运行，建议同时提供质子 OS、macOS 和 Windows 包）。
- **商店展示素材：** 填齐 `description`、正方形 `icon`（≥ 256×256）、16:9 `cover`（≥ 1280×720）、`screenshots`、`controls`，以及可选的多语言 `[names]`、`[descriptions]` 和 `[about]`，检查零警告才能进入 [Explore](/explore)。
- **私有仓库：** 如果源码仓库设为私有，需要为该仓库授权安装 [gizlet-bot GitHub App](https://github.com/apps/gizlet-bot)，Store 才能拉取 Release 文件。

提交前先用 [gizlet/skill](https://github.com/gizlet/skill) 自带的检查脚本扫一遍，把所有报错修完：

```sh
python3 path/to/skill/skills/gizlet-dev/scripts/check-project.py .
```

# 二、接入 Store CI 工作流

把 [Store CI 模板](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/assets/store-ci.yml)拷到 `.github/workflows/store-ci.yml`，按自己的技术栈调整构建步骤。注意三条关键要求：

- **checkout 后立刻运行版本 action：** 每个打包 job 都加上 `uses: gizlet/.github/.github/actions/version@latest`。在 PR 和推 `main` 时，它会把 `<version>-dev.<run>` 写进 runner 上的 `gizlet.toml`（不产生新提交）；打 `v<version>` tag 时保持原版本号。`./scripts/dev.sh package` 只需读取 `gizlet.toml` 的版本号写入 `manifest.json` 和 `.gzl` 文件名。
- **把 `.gzl` 传到 `gizlet-packages` artifact 根目录**，再交给共享工作流 `gizlet/.github/.github/workflows/store-channels.yml@latest` 创建 Release 并通知 Store。
- **发布 job 必须声明 `contents: write` 和 `id-token: write`**，保留模板里的 `concurrency` 配置，且不要给 `push` 触发器加 `paths` 或 `paths-ignore`。

注意：推送 `.github/workflows/` 下的文件需要本地 `gh` 登录包含 `workflow` 权限。

# 三、发布开发版与稳定版

- **Pull Request** — 只跑测试和打包（`0.1.0-dev.<run>`），不发布。
- **推送到 `main`** — 自动在推送提交上建 `v0.1.0-dev.<run>` pre-release，通知 Store 索引到 **dev** 通道，等到 `ready` 后自动删掉旧的 `v*-dev.*` 开发版。
- **发布稳定版** — 给 `main` 上版本号对应的提交打 tag 并推送：

```sh
git tag v0.1.0 <commit> && git push origin v0.1.0
```

稳定版永不删除。发完 `v0.1.0` 后，建议顺手提一个 PR 把 `gizlet.toml` 的 `version` 升到 `0.1.1`，这样后续合入 `main` 产出的 `0.1.1-dev.N` 在 SemVer 上才高于 `0.1.0`，开发版通道用户能及时收到更新。

# 四、验收与排障

用 Store API 确认对应 tag 已经 `ready`，且目标平台能正常解析安装地址：

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/releases/v0.1.0''
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/install?target=aarch64-unknown-linux-gnu&tier=lite''
```

再打开 `https://gizlet.io/github.com/OWNER/REPO` 检查页面排版、截图和检查项警告。若只是网络偶发失败，可以直接重跑 `main` 上最新那次工作流（稳定版可运行 `gh workflow run store-ci.yml --ref v<version>`）；如果是包内容有错，修好代码后再推一次提交（开发版）或升版本号重新打 tag（稳定版）。

# 从你的电脑发布 {#publish-from-your-computer}

托管 gizlet 不需要 GitHub 仓库，也不需要 CI。按第一节准备好 `gizlet.toml` 和商店素材，然后：

1. **建立：** 在 [gizlet.io/publish](/publish) 的发布台，或 macOS、Windows 启动器的「发布」页登录，点「新建 gizlet」。地址是 `gizlet.io/<你的 handle>/<slug>`，地址和 `gizlet.toml` 的 `id` 之后都不能改。把发布台显示的那一行 `hosted = "gizlet.io/<handle>/<slug>"` 加到 `gizlet.toml` 开头附近。
2. **打包：** 为 `[[packages]]` 列出的每个包打好包，例如用 `./scripts/dev.sh package`。
3. **上传 build：** 把项目文件夹拖进发布台，只有和之前的 build 不同的文件才会上传。每次上传是一个开发版 build `v<下一版本>-dev.<N>`，检查通过后进入 dev 通道。
4. **发布稳定版：** 在就绪的 build 上点「发布正式版」。它原样成为 `v<下一版本>`，只改 manifest 里的版本号，之后下一版本自动 +1 patch。要发 minor 或 major 版本，用「新版本…」。

版本号由 gizlet.io 维护，`gizlet.toml` 里的 `version` 不用改；Store 保留最新的 2 个稳定版和 2 个开发版。掌机把质子 OS 更新到最新版本后就能安装托管 gizlet，新的 macOS 和 Windows 启动器以及网页播放器也都支持。想让推送到 GitHub 也上传 build，在发布台的「GitHub 仓库」页绑定仓库。AI agent 用 Gizlet skill 的 `gizlet-publish.py` 完成这一切，见[托管 gizlet：不用 GitHub，从这台电脑发布](/blog/agent-local-publish)。

完整字段和包检查规则请查阅[gizlet.toml 字段参考](/blog/agent-gizlet-toml)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (14, '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385', 'zh-TW', '發佈到 Gizlet Store', '從準備 gizlet.toml、執行 check-project.py、設定 store-channels.yml CI，到發佈開發版與穩定版並以 API 驗證的完整流程。', 'gizlet 有兩條路線進入 Gizlet Store。兩條路線共用 Store 的通道、檢查、下載、鏡像、網頁播放器和安裝連結，差別只在版本從哪裡來、由誰編版本號。一個 gizlet 會一直走它開始時的那條路線。

- **用 GitHub 發佈：** 程式碼放在 GitHub 上，由 GitHub Actions 透過 OIDC 發佈。設定好工作流程後，推送 `main` 自動發佈開發版，打上 `v<version>` tag 自動發佈穩定版。需要 GitHub 帳號。
- **從你的電腦發佈：** 只需要 Gizlet 帳號。你在自己的電腦上打包，把套件上傳到 gizlet.io，成為託管 gizlet `gizlet.io/<owner>/<slug>`，版本號由 gizlet.io 維護。見下文的[從你的電腦發佈](/blog/publish-to-store#publish-from-your-computer)。

程式碼已經在 GitHub 上、希望每次推送都自動發佈，就選 GitHub；沒有 GitHub 帳號，或不想設定 CI，就選從你的電腦發佈，之後仍可以綁定 GitHub 倉庫，讓推送也上傳 build。讓 AI agent 替你發佈時，它會在第一次發佈前問你走哪條路線。第一節兩條路線都適用，第二到第四節是 GitHub 路線的設定。

# 一、準備 `gizlet.toml` 與商店素材

先確認倉庫根目錄的 `gizlet.toml` 齊全無誤：

- **必填中繼資料：** 反向網域 `id`、`name`、不帶 `-` 或 `+` 後綴的純版本號 `version`（例如 `0.1.0`）、`category`（`game` 或 `app`），以及各目標平台的 `[[packages]]`（只要能在電腦執行，建議同時提供質子 OS、macOS 與 Windows 套件）。
- **商店展示素材：** 填妥 `description`、正方形 `icon`（≥ 256×256）、16:9 `cover`（≥ 1280×720）、`screenshots`、`controls`，以及選用的多語言 `[names]`、`[descriptions]` 與 `[about]`，零警告通過檢查即可出現在 [Explore](/explore)。
- **私人倉庫：** 若原始碼倉庫為私人，請先為該倉庫安裝授權 [gizlet-bot GitHub App](https://github.com/apps/gizlet-bot)，Store 才能鏡像 Release 檔案。

推送前先執行 [gizlet/skill](https://github.com/gizlet/skill) 的檢查腳本並修完所有錯誤：

```sh
python3 path/to/skill/skills/gizlet-dev/scripts/check-project.py .
```

# 二、加入 Store CI 工作流程

將 [Store CI 範本](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/assets/store-ci.yml)複製到 `.github/workflows/store-ci.yml`，並依技術棧調整建置步驟。務必遵守三點：

- **checkout 後立刻執行版本 action：** 每個打包 job 都要執行 `uses: gizlet/.github/.github/actions/version@latest`。在 PR 與推送 `main` 時，它會把 `<version>-dev.<run>` 寫入 runner 上的 `gizlet.toml`（不產生新提交）；打 `v<version>` tag 時維持原版本號。`./scripts/dev.sh package` 只需直接讀取 `gizlet.toml` 寫入 `manifest.json` 與 `.gzl` 檔名。
- **將 `.gzl` 上傳至 `gizlet-packages` artifact 根目錄**，再交給共用工作流程 `gizlet/.github/.github/workflows/store-channels.yml@latest` 建立 Release 並通知 Store。
- **發佈 job 必須宣告 `contents: write` 與 `id-token: write`**，保留範本的 `concurrency` 設定，且不要對 `push` 觸發器加上 `paths` 或 `paths-ignore`。

提醒：推送 `.github/workflows/` 檔案需要本機 `gh` 具備 `workflow` 權限。

# 三、發佈開發版與穩定版

- **Pull Request** — 只跑測試與打包（`0.1.0-dev.<run>`），不發佈。
- **推送到 `main`** — 自動建立 `v0.1.0-dev.<run>` pre-release，於 Store 的 **dev** 通道完成索引並在 `ready` 後清除舊的 `v*-dev.*`。
- **發佈穩定版** — 在 `main` 對應的提交打上 tag 並推送：

```sh
git tag v0.1.0 <commit> && git push origin v0.1.0
```

穩定版永不自動刪除。發佈 `v0.1.0` 後，建議開一個 PR 將 `gizlet.toml` 的 `version` 升至 `0.1.1`，讓之後合入 `main` 產生的 `0.1.1-dev.N` 在 SemVer 排序上高於 `0.1.0`。

# 四、驗證與排錯

用 Store API 確認 tag 狀態為 `ready`，且目標平台能正常取得安裝位址：

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/releases/v0.1.0''
curl -fsS ''https://gizlet.io/api/v1/gizlets/github.com/OWNER/REPO/install?target=aarch64-unknown-linux-gnu&tier=lite''
```

再開啟 `https://gizlet.io/github.com/OWNER/REPO` 檢查頁面顯示、截圖與警告訊息。若因暫時性錯誤失敗，可重跑 `main` 最新的工作流程（穩定版可執行 `gh workflow run store-ci.yml --ref v<version>`）；若是檔案內容有誤，修正後重新推送提交（開發版）或升版再打 tag（穩定版）。

# 從你的電腦發佈 {#publish-from-your-computer}

託管 gizlet 不需要 GitHub 倉庫，也不需要 CI。依第一節準備好 `gizlet.toml` 與商店素材，然後：

1. **建立：** 在 [gizlet.io/publish](/publish) 的發布台，或 macOS、Windows 啟動器的「發佈」頁登入，點「新建 gizlet」。網址是 `gizlet.io/<你的 handle>/<slug>`，網址和 `gizlet.toml` 的 `id` 之後都不能改。把發布台顯示的那一行 `hosted = "gizlet.io/<handle>/<slug>"` 加到 `gizlet.toml` 開頭附近。
2. **打包：** 為 `[[packages]]` 列出的每個套件打好包，例如用 `./scripts/dev.sh package`。
3. **上傳 build：** 把專案資料夾拖進發布台，只有和之前的 build 不同的檔案才會上傳。每次上傳是一個開發版 build `v<下一版本>-dev.<N>`，檢查通過後進入 dev 通道。
4. **發佈穩定版：** 在就緒的 build 上點「發布正式版」。它原樣成為 `v<下一版本>`，只改 manifest 裡的版本號，之後下一版本自動 +1 patch。要發 minor 或 major 版本，用「新版本…」。

版本號由 gizlet.io 維護，`gizlet.toml` 裡的 `version` 不用改；Store 保留最新的 2 個穩定版和 2 個開發版。掌機把質子 OS 更新到最新版本後就能安裝託管 gizlet，新的 macOS 和 Windows 啟動器以及網頁播放器也都支援。想讓推送到 GitHub 也上傳 build，在發布台的「GitHub 儲存庫」頁綁定倉庫。AI agent 用 Gizlet skill 的 `gizlet-publish.py` 完成這一切，見[託管 gizlet：不用 GitHub，從這台電腦發布](/blog/agent-local-publish)。

完整欄位與檢查規範請參閱[gizlet.toml 欄位參考](/blog/agent-gizlet-toml)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (15, '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80', 'ja', 'Rust + raylib 携帯機パフォーマンスリファレンス（Mali-G31 / Panfrost）', 'Gizlet OS 携帯機（R36S / R36MAX2）で 60 FPS を維持するためのハードウェア予算、raylib API の落とし穴、Panfrost 同期と FBO 規約、3D 最適化、OS I/O スパイク対策、5 アプリ 64 シーンの実測ベンチマークをまとめます。', '本リファレンスは、Gizlet OS の RK3326 携帯機（R36S 640×480、R36MAX2 1024×768）上で Rust + raylib（`gizlet/rayui` を含む）の 2D / 3D アプリ・ゲームを 60 FPS（≤ 16.67 ms/フレーム）に張り付かせるための定量基準と制約を定義します。

# 1. ハードウェア上限と 2 本のパイプライン予算

R36S と R36MAX2 はいずれも Rockchip RK3326（4× Cortex-A35 1.5 GHz）、Mali-G31 MP2（Panfrost OpenGL ES 3.0 ドライバ）、低帯域 DDR3、コンポジタなしの KMS/DRM 直出力（Gizlet OS Runtime 1）で動作します。

- **2D 動的 `rlgl` 頂点上限：** **≤ 3,500 頂点／フレーム**（傾き ≈ 4.5 µs／頂点、約 3,700 頂点で 16.67 ms を割り込みます）。Mali-G31 ではテクスチャ切替削減より総頂点数削減と同期 flush 回避が効きます（77 draw・2,552 頂点で 60.0 FPS に対し、34 draw・10,692 頂点は 21.6 FPS）。
- **3D 静的インデックス VBO 上限：** **≤ 22,000 三角形・≤ 35 draw／フレーム**を **448×336**（4:3・16px 整列）の不透明オフスクリーン FBO へ描画（1k tris あたり約 0.4–0.5 ms GPU、1 draw あたり約 0.12–0.15 ms CPU）。
- **KMS レンダーバッチ：** KMS では必ず `rlLoadRenderBatch(24, 4096)` を設定します。raylib 既定の 1-buffer はフレーム途中の flush ごとに 30–86 ms の同期停止を起こします。
- **MSAA 無効：** KMS では `FLAG_MSAA_4X_HINT` を有効にせず、2× SDF テクスチャ／シェーダーでアンチエイリアスを行います。

# 2. 2D ジオメトリ・オーバードロー・フォントの落とし穴

- **`DrawRectangleRounded` と多層影（130–1,500 v／カード → 8–60 v）：** 角丸は三角帯へ展開され 5 層影は 1 枚 ~1,500 v に達します。固定サイズカードは 2× SDF `RoundedMask`（8 v）、汎用 UI は **128×128 RGBA8 4 象限 `ShapeAtlas`**（64 KB：円盤＋2×2 白中心、9-slice 中抜き 8-quad 影 = 32 v、小グロー、5 頂点 SDF 星 = 4 v）で全 UI プリミティブを単一テクスチャ `RL_QUADS` バッチへ統一します。
- **モーダル遮蔽カリングと 2 パス画面キーボード：** 45 キーで背景と文字を交互に描くと ~90 回のテクスチャ切替が起き、不透明モーダル裏のカード＋全画面 Scrim が ~540k ピクセルの無駄描画を生みます。パス 1 で全キー背景、パス 2 でサイズ別グリフを描画（90 → 3 draws）し、不透明モーダル裏の完全遮蔽要素を飛ばして Scrim を外周 4 帯へくり抜きます。
- **`DrawLineEx`・`DrawSplineLinear` と丸キャップ（6 v／線分、キャップ込み 294 v）：** `RL_TRIANGLES` を避け、クランプ付きマイター（`cos.max(0.4)`）の 4 v `RL_QUADS`（`ShapeAtlas` 白 UV）を使い、`thick >= 2.0 && thick_px >= 3.5` のときだけ両端に 4 v 円盤を置きます。
- **`DrawRing`・`DrawCircleV` と大面積グロー：** `DrawCircleV` は 36 分割 = 144 v 固定です。中抜き円環は単一バッチ SDF シェーダー（4 v／円、`dFdx`/`dFdy` 計算、`r < 1.5` 省略）、中小円・小グロー（`r <= 200 px`）は `ShapeAtlas`（4 v）、**大背景グロー（`r > 200 px`）はテクスチャなしの 16 分割 `RL_QUADS` 頂点色扇形（64 v・テクスチャサンプル 0）**にしてバイリニア帯域飽和を避けます。
- **`DrawRectangleRoundedLinesEx` の `segments < 4` 自動細分化罠（`rshapes.c:1194`）：** `< 4` を渡すと自動細分化が走り 1 枠 400+ v に膨張します。必ず `>= 4`（推奨 `((r_px * 0.25).ceil() as i32).clamp(4, 5)`）をクランプします。
- **QR・ドット背景・高密度曲線：** QR（`TEXTURE_FILTER_POINT`）やタイル背景（2 の冪＋`TEXTURE_WRAP_REPEAT`）は 1 枚の 4 v テクスチャへ事前ベイクし、静的曲線は読込時に閉 Ramer-Douglas-Peucker（許容 0.20–0.25 px）で 50%–95% 削減します。
- **フォントアトラス再構築スパイク（50–380 ms）と縁取り文字：** アニメ中のサイズ変更や未登録 CJK／Phosphor 出現で全サイズ再生成が走ります。起動時に `seed_text()` で全既知コードポイントを先行登録し、演出拡大は `rlPushMatrix`/`rlScalef` を使用、DPI は 0.1 刻み（1024×768 は `1.6`、VRAM -36%）、縁取り見出しや小型 HUD 帯（640×56 等、全画面 FBO 禁止）はストレート Alpha（CPU 非乗算化＋1px 膨張）で事前ベイクします。

# 3. Panfrost 同期停止とオフスクリーン FBO 規約

- **鉄則：GPU が参照し得る VBO へ `glBufferSubData` を呼ぶと 20–86 ms の同期停止が発生します。**
- **2D 動的バッチ：** KMS で `rlLoadRenderBatch(24, 4096)` を使い、連続する同一 `BeginScissorMode` を統合（20–30 回 → 1 回）、`!changed` 時はレイアウトを再利用します。
- **3D 反復小道具：** 毎フレーム `UpdateMeshBuffer` で CPU バッチしてはいけません（+6–9 ms 悪化）。静的 Mesh VBO は不変のまま、Uniform 配列（32 スロット等）＋ `gl_InstanceID` ＋ `rlDrawVertexArrayElementsInstanced` でインスタンス描画します。
- **CPU スキニング動的 VBO：** Runtime 1 の 8-buffer GBM（2–3 フレーム滞留）では 2 重バッファ（`[Mesh; 2]`）でも同期します。**4 スロット循環バッファ（`[Mesh; 4]`）**へ拡張し、読込時に未インデックス GLB 頂点を重複排除します。
- **FBO 鉄則：すべての `BeginTextureMode()` は `BeginDrawing()` の前に完了させます。** メインフレーム途中で FBO を切り替えると Panfrost Tiler が途中結果を DDR へ退避・再読込します（途中 N 回 = N+1 パス）。
- **メインパスと縮小 FBO：** メインパスでは必ず `ClearBackground()` を呼び、448×336 3D FBO は `rlDisableColorBlend()` で不透明転送します。静止ポーズ／リザルト画面は凍結 FBO を再利用（0 draw・0 tris）し、回転ミニチュア FBO は 1× 解像度（`<= 224 px`）・15 Hz ずらしで 1 フレーム最大 1 個に制限します。

# 4. 3D メッシュ・スキニング・シェーダー最適化

- **`DrawMesh()` を迂回：** `ffi::DrawMesh` は毎 draw で `MatrixInvert`・12 スロット束縛・状態解除を行い 40–75 回で 6–8 ms 消費します。shader・VAO・0 番テクスチャをキャッシュする軽量 `rlgl` ラッパーで変換行列と変更 uniform のみ更新します。
- **頂点ライティング＋FP16 フラグメント：** 2 階調トゥーン主光・天空光・有限点光源・リムライトを頂点シェーダーへ移し、フラグメントはテクスチャ×色のみにします。GLES フラグメントに `precision mediump float;` を指定して Mali-G31 の 2× FP16 ALU を使います（頂点と UV は `highp`、WebGL 1 は `#ifdef GL_FRAGMENT_PRECISION_HIGH`）。**FP16 オーバーフロー注意（上限 65,504）：** 無効光源に `(0, 1000, 0)` のような遠点を入れて `length()` を計算すると二乗が溢れて Inf/NaN になるため `if (lampCol.r > 0.0)` で短絡します。
- **ポリゴン削減とバッチ化：** 読込時に UV・頂点色・ボーン組・境界・巻き順を保つ最短辺縮約（`min_nrm_dot = 0.80`、`max_edge = 5.5%`、55–62% 削減）、遠景地形の SuperGroup 化、草穂の間引き＋幅 1.25×、1-bone スキニング高速経路と遠方 NPC スキップ・30 Hz 交互更新を組み合わせます。

# 5. Gizlet OS・I/O スパイク・GLES 3.0 ライフサイクル

- **マルチバックエンドシェーダーヘッダー：** `rlGetVersion()` で分岐—デスクトップ GL 3.3（`#version 330`）、Runtime 1 GLES 3.0（`#version 300 es` + `precision highp float;`）、WebGL 1（`#version 100`、非インスタンスフォールバック）。
- **遅延初期化と終了順：** GPU 資源は `IsWindowReady()` 後に生成しヘッドレス `cargo test` を壊さないようにします。終了時は `SIGABRT` を防ぐため `drop(app)` → 自前テクスチャ/FBO 解放 → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()` の順を守り、シェーダー解放は `id != 0 && id != rlGetShaderIdDefault()` のみ行います。
- **evdev 2 秒スパイク（35–60 ms）：** `/dev/input` の mtime と無視リストをキャッシュ（`gizlet/device-input` > v1.4.1 に内蔵）。
- **`power_supply` / `thermal` sysfs 停止（30–40 ms）：** バッテリー・温度・性能監視を別スレッドへ分離（初回先行読込＋Drop 時 `Condvar` 終了）。
- **ALSA `InitAudioDevice`（~85 ms）／`CloseAudioDevice`（~10 ms）：** ネイティブ環境ではオーディオ初期化・再生・待機終了を専用バックグラウンドスレッドで実行（先に `IsAudioDeviceReady()` を確認）。
- **責務分担：** `gizlet/rayui` > v0.4.0 は `ShapeAtlas`・24-buffer・scissor 統合・レイアウト再利用・事前 Carousel FBO・モーダル遮蔽＋2 パスキーボード・非同期バッテリー・背景オーディオ・`RAYUI_PROFILE=1` を内蔵します。アプリ側は `seed_text()` 先行登録、固定サイズ演出、頂点予算遵守を担当します。
- **バイナリの直実行禁止：** Runtime 1 は Mesa/Panfrost/GBM/raylib を SquashFS に同梱するため、直実行すると `Failed to create GBM device` で落ちます。必ず `/data/device/runtime/1/bin/gizlet-run <実行ファイルパス> </dev/null` で起動してください（SSH では DRM バックエンドの stdin 読込を防ぐため `</dev/null` 必須、端末上で `PAN_MESA_DEBUG=trace` は禁止）。

# 6. 実機プロファイリングと実測ベンチマーク（R36MAX2・5 アプリ 64 シーン）

実機で定常区間の `work`（`ctrl`/`lay`/`draw`）・`frame avg`（`EndDrawing()` 含む）・`worst` を測り、指紋から原因を特定します。

- **軽 CPU／重フレーム（`work < 10 ms` かつ `frame > 17 ms`）：** GPU 頂点／ポリゴン／フィル律速。2D 頂点（> ~3,700）、透過オーバードロー、モーダル遮蔽漏れ、3D > 22k tris や 448×336 FBO 未適用を確認。
- **重 CPU（`work ≈ frame`、20–120 ms）：** Panfrost 同期または毎フレーム再計算。24-buffer、scissor 統合、`UpdateMeshBuffer`、途中 `BeginTextureMode`、`DrawMesh` を確認。
- **平均 60 FPS で `worst` が 35–245 ms：** 2 秒／5 秒周期 `ctrl` は evdev／sysfs、初回入力 85 ms・8 秒後揺れはオーディオ、画面遷移 35–245 ms は未登録グリフ再構築または遅延 FBO ベイクを確認。
- **受入基準：** 先に PC で 1024×768（携帯機 LOD 有効）のスクリーンショットを目視比較し、その後 R36MAX2 実機で定常 `avg <= 16.8 ms`、`worst <= 18 ms`、周期スパイク 0 を確認します。

R36MAX2 実測結果（1024×768、1 ns hrtimer カーネル＋8-buffer Runtime 1）：

- **fInk（2D ベクター 10 シーン）：** 16.0–41.1 FPS → 全 10 シーン **60.0 FPS**（最大 3.74×；QR `share` 62.3 → 16.68 ms、44 キー `name` 59.8 → 16.67 ms）。
- **Lean Workshop（2D 12 シーン）：** 11.3–35.7 FPS → 全 12 シーン **60.0 FPS**（`worst <= 17.40 ms`；`journey` 88.3 → 16.66 ms、`map` 51.6 → 16.67 ms）。
- **rayui gallery（UI 14 シーン）：** 8.1–18.3 FPS → 全 14 シーン **60.0 FPS**（`worst <= 17.14 ms`；`dialog` 123.1 → 16.66 ms 7.39×、3D `shelf-turn` 75.9 → 16.66 ms）。
- **Overeaten（3D+2D 16 シーン）：** 20.6–43.2 FPS → **58.1–60.0 FPS**（`room-4` 67k → 22k tris、59 → 28 draws、48.6 → 16.8 ms、2.90×）。
- **The Little Prince（3D+絵本 12 シーン）：** 9.6–43.0 FPS → **58.8–60.0 FPS**（`starmap` 104.0 → 16.7 ms 6.25×、`title` 98 → 17 draws、41.0 → 16.7 ms）。

## 参照元ファイル

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (15, '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80', 'zh-CN', 'Rust + raylib 掌机性能参考（Mali-G31 / Panfrost）', '面向 AI agent 和开发者的质子 OS 掌机（R36S / R36MAX2）60 FPS 量化红线、raylib API 陷阱、Panfrost 同步与离屏 FBO 纪律、3D 优化、系统 I/O 尖刺治理及 5 款应用 64 场景实测基准。', '这篇参考回答：在质子 OS 的 RK3326 掌机（R36S 640×480、R36MAX2 1024×768）上，用 Rust + raylib（含 `gizlet/rayui`）写 2D/3D 应用和游戏，怎样稳定跑满 60 FPS（≤ 16.67 ms/帧）。

# 一、硬件红线与双管线预算

R36S 和 R36MAX2 共用 Rockchip RK3326（四核 Cortex-A35 1.5 GHz）、Mali-G31 MP2（Panfrost OpenGL ES 3.0 驱动）与低带宽 DDR3，经 KMS/DRM 直出无合成器，由质子 OS Runtime 1 提供运行环境。

- **2D 动态 `rlgl` 顶点红线：** **≤ 3,500 顶点/帧**（斜率约 4.5 µs/顶点；超过 ~3,700 顶点即跌出 16.67 ms）。在 Mali-G31 上，优先砍总顶点数与同步 flush，其次才减纹理切换——实测 77 次 draw + 2,552 顶点可锁 60.0 FPS，而 34 次 draw + 10,692 顶点只有 21.6 FPS。
- **3D 静态索引 VBO 红线：** **≤ 22,000 三角形、≤ 35 draw/帧**，渲染到 **448×336**（4:3 且 16px 对齐）不透明离屏 FBO（每千面约 0.4–0.5 ms GPU；每次 draw 约 0.12–0.15 ms CPU）。
- **KMS 渲染批缓冲：** 必须配置 `rlLoadRenderBatch(24, 4096)`。raylib 默认的 1-buffer 批在帧中 flush 时会触发 30–86 ms 同步卡顿。
- **禁用 MSAA：** KMS 端关闭 `FLAG_MSAA_4X_HINT`（带宽开销大或建上下文失败），平滑靠 2× SDF 纹理或着色器。

# 二、2D 几何、过绘与文字烘焙陷阱

- **`DrawRectangleRounded` 与多层阴影（130–1,500 顶点/卡 → 8–60 顶点）：** 圆角会展开四角三角带，5 层投影单卡可达 ~1,500 顶点，且 `RL_TRIANGLES` 打断 `RL_QUADS` 合批。办法：固定尺寸卡片预生成 2× SDF `RoundedMask`（8 顶点）；通用 UI 建 **128×128 RGBA8 四象限 `ShapeAtlas`**（64 KB：抗锯齿圆盘含 2×2 纯白中心、九宫格 8-quad 柔阴影 = 32 顶点、小径向光晕、5 角 SDF 星标 = 4 顶点），全部 UI 图元走单纹理 `RL_QUADS` 合批。
- **模态遮挡剔除与两遍软键盘：** 45 键软键盘逐键交替画圆角底与字形会产生 ~90 次纹理切换；不透明弹层下方被完全挡住的卡片和全屏 Scrim 白画 ~540k 像素过绘。改为先一批画完所有键底、再按字号画键面（90 → 3 draws）；不透明模态入场完成后跳过被遮挡元素，全屏 Scrim 挖空成四周 4 条细边。
- **`DrawLineEx`、`DrawSplineLinear` 与圆帽（6 顶点/段，加圆帽 294 顶点/条）：** `DrawLineEx` 走 `RL_TRIANGLES`，两端补 `DrawCircleV` 会再加 2×144 顶点。改为限幅 miter（`cos.max(0.4)`）的 4 顶点 `RL_QUADS` 绑定 `ShapeAtlas` 白点 UV，仅在 `thick >= 2.0 && thick_px >= 3.5` 时两端补 4 顶点圆盘。
- **`DrawRing`、`DrawCircleV` 与大面积光晕：** `DrawCircleV` 硬编码 36 段 = 144 顶点/圆。空心圆环用单批 SDF 着色器（4 顶点/圆，靠 `dFdx`/`dFdy` 还原像素半径，跳过 `r < 1.5`）；中小圆与光晕（`r <= 200 px`）用 `ShapeAtlas` 单 Quad（4 顶点）；**超大背景光晕（`r > 200 px`）改用无纹理 16 段 `RL_QUADS` 顶点色扇形（64 顶点、零纹理采样）**，避免大贴图打满 Mali-G31 双线性采样带宽。
- **`DrawRectangleRoundedLinesEx` 传 `segments < 4` 自动细分暗坑（`rshapes.c:1194`）：** 传入 `< 4` 会触发 `SMOOTH_CIRCLE_ERROR_RATE = 0.5` 自动细分，大圆角暴涨到每角 12–20+ 段（单框 400+ 顶点）。下限必须 `>= 4`（推荐 `((r_px * 0.25).ceil() as i32).clamp(4, 5)`）。
- **静态点阵、二维码与高密度曲线：** 二维码（`TEXTURE_FILTER_POINT`）和平铺波点背景（2 的幂 + `TEXTURE_WRAP_REPEAT`）预烘成单张 4 顶点纹理；静态高密度曲线在加载时做一次闭合 Ramer-Douglas-Peucker（容差 0.20–0.25 px，砍 50%–95% 顶点）。
- **字体重建尖刺（50–380 ms）与描边字：** 动画改字号会每帧重光栅化，遇到任意未预种 CJK/Phosphor 码点会清空并重建全部字号图集。启动时用 `seed_text()` 预种全部已知码点；分数弹出等动效固定字号改用 `rlPushMatrix`/`rlScalef`；DPI 量化到 0.1 档（1024×768 取 `1.6` 而非粗暴 `2.0`，省 36% 显存）；重描边标题和紧凑 HUD 条（如 640×56，绝不开全屏 1024×768 FBO）预烘后做 CPU 反预乘 + 1px 外扩转直通 Alpha，避免黑边与额外混合 flush。

# 三、Panfrost 同步阻塞与离屏 FBO 纪律

- **铁律：向 GPU 仍可能引用的 VBO 调用 `glBufferSubData` = 同步卡死（20–86 ms）。**
- **2D 动态批：** KMS 用 `rlLoadRenderBatch(24, 4096)`，合并连续相同区域的 `BeginScissorMode`（20–30 次 → 1 次），`!changed` 时复用布局。
- **3D 重复道具：** 严禁每帧 `UpdateMeshBuffer` 做 CPU 合批（Cortex-A35 变换加 Panfrost 同步反慢 6–9 ms）。保持静态 Mesh VBO 不变，改用 Uniform 数组（如 32 槽位姿/颜色）+ `gl_InstanceID` + `rlDrawVertexArrayElementsInstanced` 硬件实例化。
- **CPU 骨骼蒙皮动态 VBO：** Runtime 1 的 8-buffer GBM 队列同时有 2–3 帧在途，双缓冲（`[Mesh; 2]`）仍会撞同步。扩为 **4 槽环形缓冲（`[Mesh; 4]`）**，加载期无损去重 GLB 顶点并复用姿态 scratch 缓冲。
- **离屏 FBO 铁律：所有 `BeginTextureMode()` 必须在 `BeginDrawing()` 之前完成。** 在主帧中途切 FBO（3D、Bloom、3D 书架卡片或微缩星球）会迫使 Panfrost Tiler 把半成品主帧写回 DDR 再重载（N 次中途 FBO = N+1 次 Pass）。
- **主 Pass 与缩略 FBO 纪律：** 主 Pass 始终调用 `ClearBackground()`（避免 TBR 重载上一帧 DDR）；448×336 3D FBO 用 `rlDisableColorBlend()` 不透明贴满主屏；静止暂停/结算页直接复用冻结 FBO（0 draw、0 面）；慢速自转的微缩 3D FBO 限 1× 分辨率（`<= 224 px`）、15 Hz 错峰每帧最多重画 1 颗。

# 四、3D 几何、蒙皮与着色器优化

- **绕过 `DrawMesh()`：** `ffi::DrawMesh` 每次重算 `MatrixInvert`、循环绑 12 个材质槽并在结束时 `glUseProgram(0)` / `glBindVertexArray(0)`（40–75 次就占 6–8 ms CPU）。用轻量直连 `rlgl` 作用域缓存已绑定的 shader、VAO 和 0 号纹理槽，每次绘制仅更新矩阵和有变化的 uniform。
- **逐顶点光照 + FP16 片元着色器：** 将卡通主光、天光、有限点光源和边缘光迁入顶点着色器，片元退化为纯贴图采样 × 颜色。GLES 片元用 `precision mediump float;` 解锁 Mali-G31 的 2× FP16 吞吐（顶点和 UV 保留 `highp`，WebGL 1 加 `#ifdef GL_FRAGMENT_PRECISION_HIGH`）。**FP16 溢出陷阱（上限 65,504）：** 禁用点光源时绝不能用 `(0, 1000, 0)` 这类远点参与 `length()`（平方溢出成 Inf/NaN），必须用 `if (lampCol.r > 0.0)` 短路。
- **减面与合批：** 掌机加载期跑保 UV/顶点色/骨骼组/边界/绕序的最短边折叠（`min_nrm_dot = 0.80`、`max_edge = 5.5%`，角色可减面 55–62%）；球面/远景地形加粗粒度 SuperGroup 合批；稀化草麦并加宽叶片 1.25×；单骨骼顶点走 1-bone 快速路径，远距 NPC 跳过蒙皮，非焦点角色 30 Hz 交错更新。

# 五、质子 OS、系统 I/O 尖刺与 GLES 3.0 生命周期

- **着色器多轨头：** 按 `rlGetVersion()` 选择——桌面 GL 3.3（`#version 330`）、Runtime 1 GLES 3.0（`#version 300 es` + `precision highp float;`）、WebGL 1（`#version 100`，保留非实例化回退）。
- **延迟创建与退出顺序：** GPU 图集/FBO/着色器全部延迟到 `IsWindowReady()` 之后创建，保证无窗口 `cargo test` 通过。退出严格遵循 `drop(app)` → 卸载自定义纹理/FBO → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()`，自定义 shader 仅在 `id != 0 && id != rlGetShaderIdDefault()` 时卸载，杜绝 `SIGABRT`。
- **evdev 2 秒热插拔尖刺（35–60 ms）：** 缓存 `/dev/input` mtime 与忽略列表（`gizlet/device-input` > v1.4.1 已内置）。
- **`power_supply` / `thermal` sysfs I2C 阻塞（30–40 ms）：** 电量、温度和性能面板轮询迁到后台线程（初始化先预读初值，Drop 用 `Condvar` 退出）。
- **ALSA `InitAudioDevice`（~85 ms）/ `CloseAudioDevice`（~10 ms）：** 原生端把音频初始化/播放/空闲关闭迁到独立后台线程（先查 `IsAudioDeviceReady()`）。
- **`rayui` / `device-input` 与应用层分工：** `gizlet/rayui` > v0.4.0 已内置 `ShapeAtlas`、24-buffer KMS 批、scissor 去重、布局复用、帧前 Carousel FBO、模态剔除 + 两遍键盘、异步电量、后台音频与 `RAYUI_PROFILE=1`。业务层仍须在 `seed_text()` 预种码点、固定动效字号并守住顶点预算。
- **不要裸跑二进制：** Runtime 1 把 Mesa/Panfrost/GBM/raylib 封装在 SquashFS 中，裸跑会报 `Failed to create GBM device`。必须经 `/data/device/runtime/1/bin/gizlet-run <二进制路径> </dev/null` 启动（传可执行文件路径而非目录；SSH 下必须加 `</dev/null` 防止 DRM 后端读 stdin；设备端切勿开 `PAN_MESA_DEBUG=trace`）。

# 六、实机剖析分诊与实测基准（R36MAX2 · 5 款应用 64 场景）

先在实机测稳态窗口的 `work`（细分 `ctrl`/`lay`/`draw`）、`frame avg`（含 `EndDrawing()`）和 `worst`：

- **轻 CPU / 重帧（`work < 10 ms` 且 `frame > 17 ms`）：** GPU 顶点/面数/填充瓶颈。查 2D 顶点数（> ~3,700）、透明过绘、模态过绘，或 3D > 22k 面 / 未走 448×336 FBO。
- **重 CPU（`work ≈ frame`，20–120 ms）：** Panfrost 同步阻塞或每帧重复算。查 24-buffer 批、scissor 去重、`UpdateMeshBuffer`、帧中 `BeginTextureMode`、`DrawMesh`。
- **均值 60 FPS 但 `worst` 飙到 35–245 ms：** 2s/5s `ctrl` 尖刺查 evdev/sysfs；首次按键 85 ms / 8s 抖动查音频线程；切页 35–245 ms 查未预种字体重建或懒烘 FBO。
- **验收门禁：** 先在桌面按 1024×768（开掌机 LOD）逐场景截图比对（零破面、黑边、错位），再在 R36MAX2 跑稳态达标 `avg <= 16.8 ms`、`worst <= 18 ms`、零周期尖刺。

R36MAX2 实测汇总（1024×768，1 ns hrtimer 内核 + 8-buffer Runtime 1）：

- **fInk（10 个 2D 矢量场景）：** 16.0–41.1 FPS → 全锁 **60.0 FPS**（最高 3.74×；二维码 `share` 62.3 → 16.68 ms，44 键 `name` 59.8 → 16.67 ms）。
- **Lean Workshop（12 个 2D 场景）：** 11.3–35.7 FPS → 全锁 **60.0 FPS**（`worst <= 17.40 ms`；`journey` 88.3 → 16.66 ms，`map` 62 颗 `DrawCircleV` 51.6 → 16.67 ms）。
- **rayui gallery（14 个 UI 场景）：** 8.1–18.3 FPS → 全锁 **60.0 FPS**（`worst <= 17.14 ms`；`dialog` 123.1 → 16.66 ms 提速 7.39×，3D `shelf-turn` 75.9 → 16.66 ms）。
- **Overeaten（16 个 3D+2D 场景）：** 20.6–43.2 FPS → **58.1–60.0 FPS**（`room-4` 67k → 22k 面、59 → 28 draws、48.6 → 16.8 ms，提速 2.90×）。
- **The Little Prince（12 个 3D+绘本场景）：** 9.6–43.0 FPS → **58.8–60.0 FPS**（`starmap` 104.0 → 16.7 ms 提速 6.25×，`title` 98 → 17 draws、41.0 → 16.7 ms）。

## 事实来源

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (15, '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80', 'zh-TW', 'Rust + raylib 掌機效能參考（Mali-G31 / Panfrost）', '面向 AI agent 與開發者的質子 OS 掌機（R36S / R36MAX2）60 FPS 量化紅線、raylib API 陷阱、Panfrost 同步與離屏 FBO 紀律、3D 最佳化、系統 I/O 尖刺治理及 5 款應用 64 場景實測基準。', '這份參考回答：在質子 OS 的 RK3326 掌機（R36S 640×480、R36MAX2 1024×768）上，使用 Rust + raylib（含 `gizlet/rayui`）開發 2D/3D 應用與遊戲，如何穩定跑滿 60 FPS（≤ 16.67 ms/幀）。

# 一、硬體紅線與雙管線預算

R36S 與 R36MAX2 共用 Rockchip RK3326（四核心 Cortex-A35 1.5 GHz）、Mali-G31 MP2（Panfrost OpenGL ES 3.0 驅動）與低頻寬 DDR3，經 KMS/DRM 直出無合成器，由質子 OS Runtime 1 提供執行環境。

- **2D 動態 `rlgl` 頂點紅線：** **≤ 3,500 頂點/幀**（斜率約 4.5 µs/頂點；超過 ~3,700 頂點即跌出 16.67 ms）。在 Mali-G31 上優先砍總頂點數與同步 flush，其次才是減少貼圖切換——實測 77 次 draw + 2,552 頂點可穩鎖 60.0 FPS，而 34 次 draw + 10,692 頂點只有 21.6 FPS。
- **3D 靜態索引 VBO 紅線：** **≤ 22,000 三角形、≤ 35 draw/幀**，繪製到 **448×336**（4:3 且 16px 對齊）不透明離屏 FBO（每千面約 0.4–0.5 ms GPU；每次 draw 約 0.12–0.15 ms CPU）。
- **KMS 渲染批緩衝：** 必須配置 `rlLoadRenderBatch(24, 4096)`。raylib 預設的 1-buffer 批在幀中 flush 時會觸發 30–86 ms 同步卡頓。
- **停用 MSAA：** KMS 端關閉 `FLAG_MSAA_4X_HINT`（頻寬過高或建上下文失敗），抗鋸齒改用 2× SDF 貼圖或著色器。

# 二、2D 幾何、過繪與字型烘焙陷阱

- **`DrawRectangleRounded` 與多層陰影（130–1,500 頂點/卡 → 8–60 頂點）：** 圓角會展開四角三角帶，5 層陰影單卡高達 ~1,500 頂點，且 `RL_TRIANGLES` 打斷 `RL_QUADS` 合批。解方：固定尺寸卡片預烘 2× SDF `RoundedMask`（8 頂點）；通用 UI 建 **128×128 RGBA8 四象限 `ShapeAtlas`**（64 KB：抗鋸齒圓盤含 2×2 純白中心、九宮格 8-quad 柔陰影 = 32 頂點、小徑向光暈、5 角 SDF 星標 = 4 頂點），全部 UI 圖元走單貼圖 `RL_QUADS` 合批。
- **模態遮擋剔除與兩遍軟鍵盤：** 45 鍵軟鍵盤逐鍵交替畫底與字形會造成 ~90 次貼圖切換；不透明彈層下被完全擋住的卡片與全螢幕 Scrim 白畫 ~540k 像素過繪。改為先一批畫完所有鍵底、再依字號分組畫鍵面（90 → 3 draws）；不透明模態入場後跳過被遮擋元素，全螢幕 Scrim 挖空成四周 4 條細邊。
- **`DrawLineEx`、`DrawSplineLinear` 與圓帽（6 頂點/段，加圓帽 294 頂點/條）：** `DrawLineEx` 走 `RL_TRIANGLES`，兩端補 `DrawCircleV` 會再加 2×144 頂點。改用限幅 miter（`cos.max(0.4)`）的 4 頂點 `RL_QUADS` 綁定 `ShapeAtlas` 白點 UV，僅在 `thick >= 2.0 && thick_px >= 3.5` 時於兩端補 4 頂點圓盤。
- **`DrawRing`、`DrawCircleV` 與大面積光暈：** `DrawCircleV` 硬編碼 36 段 = 144 頂點/圓。空心圓環改用單批 SDF 著色器（4 頂點/圓，靠 `dFdx`/`dFdy` 還原像素半徑，跳過 `r < 1.5`）；中小圓與光暈（`r <= 200 px`）用 `ShapeAtlas` 單 Quad（4 頂點）；**超大背景光暈（`r > 200 px`）改用無貼圖 16 段 `RL_QUADS` 頂點色扇形（64 頂點、零貼圖取樣）**，避免大貼圖塞爆 Mali-G31 雙線性取樣頻寬。
- **`DrawRectangleRoundedLinesEx` 傳 `segments < 4` 自動細分暗坑（`rshapes.c:1194`）：** 傳入 `< 4` 會觸發 `SMOOTH_CIRCLE_ERROR_RATE = 0.5` 自動細分，大圓角暴增到每角 12–20+ 段（單框 400+ 頂點）。下限必須 `>= 4`（建議 `((r_px * 0.25).ceil() as i32).clamp(4, 5)`）。
- **靜態點陣、QR Code 與高密度曲線：** QR Code（`TEXTURE_FILTER_POINT`）與平鋪波點背景（2 的冪 + `TEXTURE_WRAP_REPEAT`）預烘成單張 4 頂點貼圖；靜態高密度曲線在載入時執行一次閉合 Ramer-Douglas-Peucker（容差 0.20–0.25 px，砍 50%–95% 頂點）。
- **字型重建尖刺（50–380 ms）與描邊字：** 動畫改字號會每幀重光柵化，遇到未預種的 CJK/Phosphor 碼點會清空並重建全部字號圖集。啟動時以 `seed_text()` 預種全部已知碼點；分數彈出等動效固定字號改用 `rlPushMatrix`/`rlScalef`；DPI 量化到 0.1 檔（1024×768 取 `1.6` 而非 `2.0`，省 36% 顯存）；重描邊標題與緊湊 HUD 條（如 640×56，切勿開全螢幕 1024×768 FBO）預烘後做 CPU 反預乘 + 1px 外擴轉直通 Alpha。

# 三、Panfrost 同步阻塞與離屏 FBO 紀律

- **鐵律：對 GPU 仍可能讀取的 VBO 呼叫 `glBufferSubData` = 同步卡死（20–86 ms）。**
- **2D 動態批：** KMS 使用 `rlLoadRenderBatch(24, 4096)`，合併連續相同區域的 `BeginScissorMode`（20–30 次 → 1 次），`!changed` 時重用佈局。
- **3D 重複道具：** 嚴禁每幀 `UpdateMeshBuffer` 做 CPU 合批（Cortex-A35 變換加 Panfrost 同步反慢 6–9 ms）。保持靜態 Mesh VBO 不變，改用 Uniform 陣列（如 32 槽位姿/顏色）+ `gl_InstanceID` + `rlDrawVertexArrayElementsInstanced` 硬體實例化。
- **CPU 骨骼蒙皮動態 VBO：** Runtime 1 的 8-buffer GBM 佇列同時有 2–3 幀在途，雙緩衝（`[Mesh; 2]`）仍會撞同步。擴為 **4 槽環形緩衝（`[Mesh; 4]`）**，載入期無損去重 GLB 頂點並重用姿態 scratch 緩衝。
- **離屏 FBO 鐵律：所有 `BeginTextureMode()` 必須在 `BeginDrawing()` 之前完成。** 在主幀中途切 FBO 會迫使 Panfrost Tiler 把半成品主幀寫回 DDR 再重載（N 次中途 FBO = N+1 次 Pass）。
- **主 Pass 與縮圖 FBO 紀律：** 主 Pass 一律呼叫 `ClearBackground()`（避免 TBR 重載上一幀 DDR）；448×336 3D FBO 用 `rlDisableColorBlend()` 不透明貼滿主畫面；靜止暫停/結算頁直接重用凍結 FBO（0 draw、0 面）；慢速自轉微縮 3D FBO 限 1× 解析度（`<= 224 px`）、15 Hz 錯峰每幀最多重繪 1 顆。

# 四、3D 幾何、蒙皮與著色器最佳化

- **繞過 `DrawMesh()`：** `ffi::DrawMesh` 每次重算 `MatrixInvert`、綁定 12 個材質槽並在結束時 `glUseProgram(0)` / `glBindVertexArray(0)`（40–75 次佔 6–8 ms CPU）。用輕量直連 `rlgl` 作用域快取已綁定的 shader、VAO 與 0 號貼圖槽，單次繪製僅更新矩陣與變動 uniform。
- **逐頂點光照 + FP16 片元著色器：** 將卡通主光、天光、有限點光源與邊緣光移入頂點著色器，片元退化為貼圖取樣 × 顏色。GLES 片元用 `precision mediump float;` 解鎖 Mali-G31 的 2× FP16 吞吐（頂點與 UV 保留 `highp`，WebGL 1 加 `#ifdef GL_FRAGMENT_PRECISION_HIGH`）。**FP16 溢位陷阱（上限 65,504）：** 關閉點光源時不可用 `(0, 1000, 0)` 哨兵座標進 `length()`（平方溢位成 Inf/NaN），必須用 `if (lampCol.r > 0.0)` 短路。
- **減面與合批：** 掌機載入期執行保 UV/頂點色/骨骼組/邊界/繞序的最短邊折疊（`min_nrm_dot = 0.80`、`max_edge = 5.5%`，角色可減面 55–62%）；球面/遠景地形加粗粒度 SuperGroup 合批；稀化草麥並加寬葉片 1.25×；單骨骼頂點走 1-bone 快速路徑，遠距 NPC 跳過蒙皮，非焦點角色 30 Hz 交錯更新。

# 五、質子 OS、系統 I/O 尖刺與 GLES 3.0 生命週期

- **著色器多軌標頭：** 依 `rlGetVersion()` 選擇——桌面 GL 3.3（`#version 330`）、Runtime 1 GLES 3.0（`#version 300 es` + `precision highp float;`）、WebGL 1（`#version 100`，保留非實例化回退）。
- **延遲建立與結束順序：** GPU 圖集/FBO/著色器皆延遲至 `IsWindowReady()` 後建立，確保無視窗 `cargo test` 通過。結束時嚴格依序 `drop(app)` → 卸載自訂貼圖/FBO → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()`，自訂 shader 僅於 `id != 0 && id != rlGetShaderIdDefault()` 時卸載，避免 `SIGABRT`。
- **evdev 2 秒熱插拔尖刺（35–60 ms）：** 快取 `/dev/input` mtime 與忽略清單（`gizlet/device-input` > v1.4.1 已內建）。
- **`power_supply` / `thermal` sysfs I2C 阻塞（30–40 ms）：** 電量、溫度與效能面板輪詢移至背景執行緒（初始化先預讀初值，Drop 用 `Condvar` 結束）。
- **ALSA `InitAudioDevice`（~85 ms）/ `CloseAudioDevice`（~10 ms）：** 原生端把音訊初始化/播放/閒置關閉移到獨立背景執行緒（先查 `IsAudioDeviceReady()`）。
- **`rayui` / `device-input` 與應用層分工：** `gizlet/rayui` > v0.4.0 已內建 `ShapeAtlas`、24-buffer KMS 批、scissor 去重、佈局重用、幀前 Carousel FBO、模態剔除 + 兩遍鍵盤、非同步電量、背景音訊與 `RAYUI_PROFILE=1`。應用層仍須在 `seed_text()` 預種碼點、固定動效字號並守住頂點預算。
- **切勿裸跑二進位檔：** Runtime 1 將 Mesa/Panfrost/GBM/raylib 封裝在 SquashFS 中，裸跑會報 `Failed to create GBM device`。必須經 `/data/device/runtime/1/bin/gizlet-run <執行檔路徑> </dev/null` 啟動（傳執行檔而非目錄；SSH 下必加 `</dev/null`；裝置端切勿開 `PAN_MESA_DEBUG=trace`）。

# 六、實機剖析分診與實測基準（R36MAX2 · 5 款應用 64 場景）

先在實機量穩態視窗的 `work`（細分 `ctrl`/`lay`/`draw`）、`frame avg`（含 `EndDrawing()`）與 `worst`：

- **輕 CPU / 重幀（`work < 10 ms` 且 `frame > 17 ms`）：** GPU 頂點/面數/填充瓶頸。查 2D 頂點數（> ~3,700）、透明過繪、模態過繪，或 3D > 22k 面 / 未走 448×336 FBO。
- **重 CPU（`work ≈ frame`，20–120 ms）：** Panfrost 同步阻塞或每幀重複運算。查 24-buffer 批、scissor 去重、`UpdateMeshBuffer`、幀中 `BeginTextureMode`、`DrawMesh`。
- **均值 60 FPS 但 `worst` 飆到 35–245 ms：** 2s/5s `ctrl` 尖刺查 evdev/sysfs；首次按鍵 85 ms / 8s 抖動查音訊執行緒；換頁 35–245 ms 查未預種字型重建或懶烘 FBO。
- **驗收門檻：** 先於桌面 1024×768（開掌機 LOD）逐場景截圖比對（零破面、黑邊、錯位），再到 R36MAX2 跑穩態達 `avg <= 16.8 ms`、`worst <= 18 ms`、零週期尖刺。

R36MAX2 實測彙總（1024×768，1 ns hrtimer 核心 + 8-buffer Runtime 1）：

- **fInk（10 個 2D 向量場景）：** 16.0–41.1 FPS → 全鎖 **60.0 FPS**（最高 3.74×；QR Code `share` 62.3 → 16.68 ms，44 鍵 `name` 59.8 → 16.67 ms）。
- **Lean Workshop（12 個 2D 場景）：** 11.3–35.7 FPS → 全鎖 **60.0 FPS**（`worst <= 17.40 ms`；`journey` 88.3 → 16.66 ms，`map` 62 顆 `DrawCircleV` 51.6 → 16.67 ms）。
- **rayui gallery（14 個 UI 場景）：** 8.1–18.3 FPS → 全鎖 **60.0 FPS**（`worst <= 17.14 ms`；`dialog` 123.1 → 16.66 ms 提速 7.39×，3D `shelf-turn` 75.9 → 16.66 ms）。
- **Overeaten（16 個 3D+2D 場景）：** 20.6–43.2 FPS → **58.1–60.0 FPS**（`room-4` 67k → 22k 面、59 → 28 draws、48.6 → 16.8 ms，提速 2.90×）。
- **The Little Prince（12 個 3D+繪本場景）：** 9.6–43.0 FPS → **58.8–60.0 FPS**（`starmap` 104.0 → 16.7 ms 提速 6.25×，`title` 98 → 17 draws、41.0 → 16.7 ms）。

## 事實來源

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (16, 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51', 'ja', 'Gizlet アプリ＆サービス ランタイム契約', 'Gizlet OS・デスクトップランチャー・Web プレイヤーで起動されたアプリやサービスが受け取るディレクトリ、環境変数、Runtime 1 ライブラリ、入力解決、電源リース、印刷、ローカル AI ゲートウェイ、終了シグナルの仕様です。', '本リファレンスは、Gizlet OS・デスクトップランチャー・gizlet.io Web プレイヤー上でアプリまたはバックグラウンドサービスが起動されたときに与えられるディレクトリ、環境変数、ライブラリ、ローカル API、ライフサイクルシグナル、サンドボックス制約を定義します。

# 1. フォアグラウンドアプリの実行環境（Gizlet OS）

インストール済みパッケージは `/data/device/packages/apps/<id>/`（全プロフィール共有・読み取り専用扱い）、現在プロフィールの書き込み可能セーブ領域は `/run/gizlet/profile/apps/<id>/`（更新・アンインストール後も保持）に置かれます。

起動時のカレントディレクトリはパッケージ直下で、次の環境変数が設定されます。

- **`GIZLET_APP_ID`** — 逆ドメインのパッケージ ID（例：`io.gizlet.overeaten`）。
- **`GIZLET_APP_DIR`** — インストール済みパッケージのルート（`cwd` と同じ）。
- **`GIZLET_SAVE_DIR`** — 現在プロフィールの書き込み先ディレクトリ。永続データはすべてここに保存します。
- **`GIZLET_LANG`** — 現在プロフィールの言語（`en`、`zh-CN` 等）。
- **`GIZLET_SWAP_AB`** — A/B 入替が有効なら `1`、無効なら `0`。
- **`GIZLET_INPUT_CONFIG`** — デスクトップランチャー（または Gizlet OS の任意設定）が渡す現在プロフィールの `input.json` パス（`gizlet/device-input` v1 仕様）。

動的リンクの実行ファイルは `/data/device/runtime/1/bin/gizlet-run` 経由で自動起動され、Runtime 1 の glibc、Mesa 25.0（Panfrost / llvmpipe）、libdrm、OpenGL ES 3.0、`libraylib.so.600`（`-l:libraylib.so.600` でリンク）、PDFium、共有フォント `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf` を利用できます。静的バイナリやスクリプト（`#!/usr/bin/bun` 等）はそのまま実行されます。

# 2. 終了シグナルと Home ボタン

- 携帯機で **Home（Fn）** を押すとフォアグラウンドアプリ（またはサービスの設定画面）を終了してランチャーへ戻ります。
- `gizlet run` は **`SIGTERM`** を送り、**3 秒後**にまだ動いていれば **`SIGKILL`** を送ります。`SIGTERM` を受け取ったらすぐセーブしてください。
- **Select** と **Start** はアプリ側が自由に使えます。

# 3. 入力解決

- ネイティブ Rust/C アプリは [gizlet/device-input](https://github.com/gizlet/device-input)（`gizlet-device-input` クレートまたは C ABI）を使い、`GIZLET_INPUT_CONFIG`・`GIZLET_SWAP_AB`・evdev・PC キーを単一仕様で解決します。
- エンジン移植や起動スクリプトは `/usr/bin/gizlet input resolve --json` または `--sh`（`eval "$(gizlet input resolve --sh)"`）で `GIZLET_SWAP_AB_RESOLVED`、`GIZLET_GAMEPAD_<BUTTON>`、`GIZLET_KEYBOARD_<TARGET>`、`GIZLET_DEADZONE_LEFT/RIGHT` を取得できます。
- **PC 予約キー（割り当て不可）：** Escape、Tab、F1〜F12、修飾キー。

# 4. バックグラウンドサービス（`kind = "service"`）

サービスは `/data/device/packages/services/<id>/` に配置され、systemd が `gizlet service exec <id>` 経由で画面なし・`root` 権限で起動します。Gizlet OS v0.4.30 以降では全画面の `settings` プログラム同梱が必須です。

- **`GIZLET_SERVICE_ID`** — サービス ID。
- **`GIZLET_SERVICE_DIR`** — パッケージフォルダ（`cwd` と同じ・読み取り専用扱い）。
- **`GIZLET_STATE_DIR`**（および `HOME`） — `/run/gizlet/profile/services/<id>`（`0700`、プロフィールごとに分離、更新・削除時も保持）。
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>`（`0700`、起動ごとに空になる。ソケットや PID を配置）。
- **ライフサイクル：** フォアグラウンドで動作し、stdout/stderr は journal（`gizlet service logs ID`）へ記録されます。異常終了は 2 秒後に再起動（最大 5 回／分）、終了コード 0 は正常停止。停止・更新・削除時は `SIGTERM` 後 **15 秒**で `SIGKILL`。更新版が 3 秒以内に終了・失敗すると旧版へ自動ロールバックします。
- **設定プログラム：** 上記 4 変数に加え `GIZLET_LANG`・`GIZLET_SWAP_AB` を受け取り、画面の実際のサイズ（R36S は 640×480、R36MAX2 は 1024×768）に合わせた全画面のコントローラー UI として動作し Home（Fn）で終了します。

# 5. 電源リース（`/run/gizlet/power.sock`）

動画・音声再生など操作なしに動くアプリは Unix ソケット `/run/gizlet/power.sock`（全ユーザー接続可）へ 1 行ずつ要求を送れます。接続が切れるとリースは自動解放されます。

- `awake` — 減光と自動スリープを禁止（電源キーによるスリープは有効）。
- `screen off` — スリープせずバックライトを消灯。入力はアプリへ届き、電源キー押下時はスリープせず `power` 行が送られます。
- `screen on` — バックライトを再点灯し、`power` 通知を維持（`awake` を送ると電源キーを OS へ戻します）。
- `release` — リースを解除し、通常のスリープタイマーへ戻します。
- `sleep` — 即座にスリープします。
- 放電中のバッテリー残量が 3% に達すると、`gizlet-power` は `battery-low` を送って全リースを終了します。

# 6. ネットワーク印刷（`gizlet print`）

アプリは現在プロフィール既定の IPP Everywhere / AirPrint プリンターへ PDF（最大 64 MB）を投入できます。

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 7. 組み込みローカル AI ゲートウェイ（`http://127.0.0.1:8766/v1`）

任意の OpenAI SDK で `baseURL: "http://127.0.0.1:8766/v1"`、空でない任意の `apiKey`（例：`"gizlet"`）を指定します。対応エンドポイントは `GET /v1/models`、`POST /v1/chat/completions`（JSON または SSE `stream: true`）、`GET /v1/audio/voices?model=...`、`POST /v1/audio/speech`、`POST /v1/audio/transcriptions`（リクエスト上限 1 MiB、音声上限 26 MiB）。

- 開発・テストには無料の **`gizlet/test`** モデルを使います（OpenRouter 残高不要で固定応答、音声 `gizlet`、WAV チャイム、固定文字起こしを返します）。
- エラー形式：`{"error": {"type", "code", "message"}}`（`message` は現在プロフィールの言語にローカライズ済み）。主なコード：`403 ai_disabled`、`401 account_required`、`401 account_expired`、`403 openrouter_unlinked`、`402 insufficient_credits`、`429 rate_limited`、`503 offline`、`502 upstream_error`、`413 request_too_large`、`403 forbidden_origin`。
- ブラウザの `Origin` または `none` 以外の `Sec-Fetch-Site` を含む要求は拒否されます（`403 forbidden_origin`）。

# 8. Web プレイヤーサンドボックス（`wasm32-unknown-emscripten`）

- `/play/github.com/<owner>/<repo>/<tag>/` から配信され、**`allow-same-origin` なし**のサンドボックス iframe で動作します（Cookie・`localStorage`・IndexedDB 不可）。
- パッケージ内ファイルはすべて相対パスで参照し、唯一のルート参照は `/sdk/input/1.js`（`gizlet/device-input`）です。
- 論理ゲームパッド状態は `guest().poll()` で取得します（フォーカスと `/controllers` の割り当ては外側のプレイヤーが管理するため、DOM キーボードイベントは直接読まないでください）。
- `guest().ready` の完了を待ってから `guest().storage` でセーブを読み書きします。

## 参照元ファイル

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (16, 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51', 'zh-CN', 'Gizlet 应用与服务运行环境约定', '应用和后台服务在质子 OS、桌面启动器和网页播放器中运行时拿到的目录、环境变量、Runtime 1 动态库、输入解析、电源 socket、打印、本机 AI 网关和退出信号规范。', '这篇参考回答：一个 Gizlet 应用或后台服务在质子 OS、桌面启动器或 gizlet.io 网页播放器里启动时，会拿到哪些目录、环境变量、系统库、本机接口、生命周期信号和沙箱约束。

# 一、前台应用运行环境（质子 OS）

已安装的应用包位于 `/data/device/packages/apps/<id>/`（所有档案共用，按只读对待）；当前档案的可写存档目录位于 `/run/gizlet/profile/apps/<id>/`（更新和卸载都会保留）。

启动时工作目录为包根目录，并注入以下环境变量：

- **`GIZLET_APP_ID`** — 反向域名包 ID（如 `io.gizlet.overeaten`）。
- **`GIZLET_APP_DIR`** — 已安装包根目录（与 `cwd` 相同）。
- **`GIZLET_SAVE_DIR`** — 当前档案的可写数据/存档目录，所有用户持久数据都写在这里。
- **`GIZLET_LANG`** — 当前档案语言（如 `zh-CN`、`en`）。
- **`GIZLET_SWAP_AB`** — 开启 A/B 互换时为 `1`，否则为 `0`。
- **`GIZLET_INPUT_CONFIG`** — 桌面启动器（或质子 OS 可选）传入当前档案的 `input.json` 路径（`gizlet/device-input` v1 规范）。

动态链接的可执行文件会自动经 `/data/device/runtime/1/bin/gizlet-run` 启动，获得 Runtime 1 里的 glibc、Mesa 25.0（Panfrost / llvmpipe）、libdrm、OpenGL ES 3.0、`libraylib.so.600`（链接参数 `-l:libraylib.so.600`）、PDFium 以及共用字体 `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf`。静态二进制和脚本（如 `#!/usr/bin/bun`）直接运行。

# 二、退出信号与 Home 键

- 掌机上按 **Home（Fn）** 键会关闭前台应用（或服务的设置程序）并返回启动器。
- `gizlet run` 会先发送 **`SIGTERM`**，等待 **3 秒**后若仍未退出则发送 **`SIGKILL`**。务必在收到 `SIGTERM` 时及时落盘存档。
- **Select** 和 **Start** 归应用使用，不要拿来做退出到启动器的热键。

# 三、输入解析

- 原生 Rust/C 应用应统一使用 [gizlet/device-input](https://github.com/gizlet/device-input)（`gizlet-device-input` crate 或 C ABI），用同一套规范解析 `GIZLET_INPUT_CONFIG`、`GIZLET_SWAP_AB`、evdev 与桌面键位。
- 引擎移植和 shell 启动脚本可调用 `/usr/bin/gizlet input resolve --json` 或 `--sh`（`eval "$(gizlet input resolve --sh)"`），直接拿到 `GIZLET_SWAP_AB_RESOLVED`、`GIZLET_GAMEPAD_<BUTTON>`、`GIZLET_KEYBOARD_<TARGET>` 和 `GIZLET_DEADZONE_LEFT/RIGHT`。
- **桌面系统保留键**（禁止绑定）：Escape、Tab、F1–F12 及修饰键。

# 四、后台服务（`kind = "service"`）

服务安装在 `/data/device/packages/services/<id>/`，由 systemd 经 `gizlet service exec <id>` 以 `root` 无显示运行；质子 OS v0.4.30+ 强制要求服务包附带全屏 `settings` 设置程序。

- **`GIZLET_SERVICE_ID`** — 服务 ID。
- **`GIZLET_SERVICE_DIR`** — 包目录（也是 `cwd`，按只读对待）。
- **`GIZLET_STATE_DIR`**（及 `HOME`） — `/run/gizlet/profile/services/<id>`（权限 `0700`，按档案独立，更新和卸载均保留）。
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>`（权限 `0700`，每次启动清空；放 socket 和 PID 文件）。
- **生命周期：** 保持前台运行；stdout/stderr 进 systemd journal（`gizlet service logs ID`）。崩溃 2 秒后重启（每分钟最多 5 次）；退出码 0 正常停止。停止/更新/卸载先发 `SIGTERM`，**15 秒**后发 `SIGKILL`。更新后若 3 秒内退出或失败会自动回滚到旧版。
- **设置程序：** 获得上述 4 个环境变量加上 `GIZLET_LANG` 与 `GIZLET_SWAP_AB`，按屏幕实际尺寸全屏排版（R36S 为 640×480，R36MAX2 为 1024×768），手柄操作，按 Home（Fn）返回。

# 五、电源租约（`/run/gizlet/power.sock`）

播放音视频等长时间无按键操作的应用，可连接 Unix socket `/run/gizlet/power.sock`（任意用户可连），按行发送指令；连接关闭即自动释放租约：

- `awake` — 保持常亮不自动暗屏和休眠；按电源键仍正常休眠。
- `screen off` — 关背光但不休眠；输入仍发给应用，按电源键不再休眠而是向应用发送一行 `power`。
- `screen on` — 重新点亮背光且继续向应用传递 `power`（发 `awake` 把电源键交还系统）。
- `release` — 释放租约，恢复正常自动休眠计时。
- `sleep` — 立即休眠。
- 电池放电跌至 3% 时，`gizlet-power` 会发送 `battery-low` 并收回所有租约。

# 六、网络打印（`gizlet print`）

应用可通过 CLI 向当前档案默认的 IPP Everywhere / AirPrint 打印机提交 PDF（最大 64 MB）：

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 七、本机内置 AI 网关（`http://127.0.0.1:8766/v1`）

把任意 OpenAI SDK 的 `baseURL` 设为 `http://127.0.0.1:8766/v1`、`apiKey` 传任意非空字符串（如 `"gizlet"`）。支持端点：`GET /v1/models`、`POST /v1/chat/completions`（JSON 或 SSE `stream: true`）、`GET /v1/audio/voices?model=...`、`POST /v1/audio/speech`、`POST /v1/audio/transcriptions`（请求体 ≤ 1 MiB，音频上传 ≤ 26 MiB）。

- 开发和测试用免费模型 **`gizlet/test`**：无需 OpenRouter 余额即可返回固定回复、音色 `gizlet`、短 WAV 提示音和固定转写文本。
- 错误格式：`{"error": {"type", "code", "message"}}`（`message` 已按当前档案语言本地化，可直接展示）。常见错误码：`403 ai_disabled`、`401 account_required`、`401 account_expired`、`403 openrouter_unlinked`、`402 insufficient_credits`、`429 rate_limited`、`503 offline`、`502 upstream_error`、`413 request_too_large`、`403 forbidden_origin`。
- 携带浏览器 `Origin` 或非 `none` `Sec-Fetch-Site` 的请求会被直接拒绝（`403 forbidden_origin`）。

# 八、网页播放器沙箱（`wasm32-unknown-emscripten`）

- 游戏文件在 `/play/github.com/<owner>/<repo>/<tag>/` 下提供，运行于**不含 `allow-same-origin`** 的沙箱 iframe（无 cookie、`localStorage` 或 IndexedDB）。
- 包内资源一律用相对路径；唯一允许引用的站点根路径是 `/sdk/input/1.js`（`gizlet/device-input`）。
- 通过 `guest().poll()` 读取逻辑手柄状态（不要直接监听 DOM 键盘事件，焦点和 `/controllers` 改键由外层播放器接管）。
- 等待 `guest().ready` 后，通过 `guest().storage` 读写存档。

## 事实来源

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (16, 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51', 'zh-TW', 'Gizlet 應用程式與服務執行環境約定', '應用程式與背景服務在質子 OS、桌面啟動器和網頁播放器執行時取得的目錄、環境變數、Runtime 1 動態函式庫、輸入解析、電源 socket、列印、本機 AI 閘道與結束訊號規範。', '這份參考回答：Gizlet 應用程式或背景服務在質子 OS、桌面啟動器或 gizlet.io 網頁播放器啟動時，會取得哪些目錄、環境變數、系統函式庫、本機介面、生命週期訊號與沙箱限制。

# 一、前景應用程式執行環境（質子 OS）

已安裝的套件位於 `/data/device/packages/apps/<id>/`（所有檔案共用，視為唯讀）；目前檔案的可寫存檔目錄位於 `/run/gizlet/profile/apps/<id>/`（更新與解除安裝都會保留）。

啟動時工作目錄為套件根目錄，並注入以下環境變數：

- **`GIZLET_APP_ID`** — 反向網域套件 ID（例如 `io.gizlet.overeaten`）。
- **`GIZLET_APP_DIR`** — 已安裝套件根目錄（與 `cwd` 相同）。
- **`GIZLET_SAVE_DIR`** — 目前檔案的可寫資料／存檔目錄，所有使用者持久資料都寫入此處。
- **`GIZLET_LANG`** — 目前檔案語言（如 `zh-TW`、`en`）。
- **`GIZLET_SWAP_AB`** — 開啟 A/B 互換時為 `1`，否則為 `0`。
- **`GIZLET_INPUT_CONFIG`** — 桌面啟動器（或質子 OS 選用）傳入目前檔案的 `input.json` 路徑（`gizlet/device-input` v1 規格）。

動態連結的執行檔會自動透過 `/data/device/runtime/1/bin/gizlet-run` 啟動，取得 Runtime 1 內的 glibc、Mesa 25.0（Panfrost / llvmpipe）、libdrm、OpenGL ES 3.0、`libraylib.so.600`（連結參數 `-l:libraylib.so.600`）、PDFium 以及共用字型 `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf`。靜態執行檔與指令碼（如 `#!/usr/bin/bun`）直接執行。

# 二、結束訊號與 Home 鍵

- 掌機按下 **Home（Fn）** 鍵會關閉前景程式（或服務的設定程式）並返回啟動器。
- `gizlet run` 會先送出 **`SIGTERM`**，等待 **3 秒**後若尚未結束再送 **`SIGKILL`**。請在收到 `SIGTERM` 時立刻存檔。
- **Select** 與 **Start** 歸應用程式使用，不可保留為離開至啟動器的熱鍵。

# 三、輸入解析

- 原生 Rust/C 應用應統一使用 [gizlet/device-input](https://github.com/gizlet/device-input)（`gizlet-device-input` crate 或 C ABI），以同一套規則解析 `GIZLET_INPUT_CONFIG`、`GIZLET_SWAP_AB`、evdev 與桌面按鍵。
- 引擎移植與 shell 啟動腳本可呼叫 `/usr/bin/gizlet input resolve --json` 或 `--sh`（`eval "$(gizlet input resolve --sh)"`），直接取得 `GIZLET_SWAP_AB_RESOLVED`、`GIZLET_GAMEPAD_<BUTTON>`、`GIZLET_KEYBOARD_<TARGET>` 與 `GIZLET_DEADZONE_LEFT/RIGHT`。
- **桌面系統保留鍵**（不可綁定）：Escape、Tab、F1–F12 與修飾鍵。

# 四、背景服務（`kind = "service"`）

服務安裝於 `/data/device/packages/services/<id>/`，由 systemd 透過 `gizlet service exec <id>` 以 `root` 無畫面執行；質子 OS v0.4.30+ 強制要求服務套件附帶全螢幕 `settings` 設定程式。

- **`GIZLET_SERVICE_ID`** — 服務 ID。
- **`GIZLET_SERVICE_DIR`** — 套件目錄（也是 `cwd`，視為唯讀）。
- **`GIZLET_STATE_DIR`**（及 `HOME`） — `/run/gizlet/profile/services/<id>`（權限 `0700`，依檔案獨立，更新與解除安裝皆保留）。
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>`（權限 `0700`，每次啟動清空；存放 socket 與 PID 檔）。
- **生命週期：** 保持前景執行；stdout/stderr 進入 systemd journal（`gizlet service logs ID`）。當機 2 秒後重啟（每分鐘最多 5 次）；結束碼 0 正常停止。停止/更新/解除安裝先送 `SIGTERM`，**15 秒**後送 `SIGKILL`。更新若於 3 秒內離開或失敗會自動回滾舊版。
- **設定程式：** 取得上述 4 個環境變數加上 `GIZLET_LANG` 與 `GIZLET_SWAP_AB`，依螢幕實際尺寸全螢幕排版（R36S 為 640×480，R36MAX2 為 1024×768），以手把操作，按 Home（Fn）返回。

# 五、電源租約（`/run/gizlet/power.sock`）

播放影音等長時間無按鍵操作的應用程式可連接 Unix socket `/run/gizlet/power.sock`（任意使用者皆可），每行一筆指令；關閉連線即自動釋放租約：

- `awake` — 保持常亮不自動暗螢幕與休眠；按電源鍵仍正常休眠。
- `screen off` — 關背光但不休眠；輸入仍交給應用程式，電源鍵改為送出一行 `power` 給應用程式而非休眠。
- `screen on` — 重新開啟背光並維持傳遞 `power`（送出 `awake` 將電源鍵交回系統）。
- `release` — 釋放租約，恢復原本的閒置休眠計時。
- `sleep` — 立即休眠。
- 電量放電降至 3% 時，`gizlet-power` 會送出 `battery-low` 並收回所有租約。

# 六、網路列印（`gizlet print`）

應用程式可透過 CLI 向目前檔案預設的 IPP Everywhere / AirPrint 印表機送出 PDF（最大 64 MB）：

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 七、本機內建 AI 閘道（`http://127.0.0.1:8766/v1`）

將任意 OpenAI SDK 的 `baseURL` 設為 `http://127.0.0.1:8766/v1`、`apiKey` 傳任意非空字串（如 `"gizlet"`）。支援端點：`GET /v1/models`、`POST /v1/chat/completions`（JSON 或 SSE `stream: true`）、`GET /v1/audio/voices?model=...`、`POST /v1/audio/speech`、`POST /v1/audio/transcriptions`（請求主體 ≤ 1 MiB，音訊上傳 ≤ 26 MiB）。

- 開發與測試使用免費模型 **`gizlet/test`**：不需 OpenRouter 餘額即可回傳固定內容、音色 `gizlet`、短 WAV 提示音與固定轉寫文字。
- 錯誤格式：`{"error": {"type", "code", "message"}}`（`message` 已依目前檔案語言在地化）。常見錯誤碼：`403 ai_disabled`、`401 account_required`、`401 account_expired`、`403 openrouter_unlinked`、`402 insufficient_credits`、`429 rate_limited`、`503 offline`、`502 upstream_error`、`413 request_too_large`、`403 forbidden_origin`。
- 帶有瀏覽器 `Origin` 或非 `none` `Sec-Fetch-Site` 的請求一律拒絕（`403 forbidden_origin`）。

# 八、網頁播放器沙箱（`wasm32-unknown-emscripten`）

- 遊戲檔案於 `/play/github.com/<owner>/<repo>/<tag>/` 提供，執行於**不含 `allow-same-origin`** 的沙箱 iframe（無 cookie、`localStorage` 或 IndexedDB）。
- 套件內資產一律使用相對路徑；唯一允許引用的站點根路徑是 `/sdk/input/1.js`（`gizlet/device-input`）。
- 透過 `guest().poll()` 讀取邏輯手把狀態（切勿直接監聽 DOM 鍵盤事件，焦點與 `/controllers` 改鍵由外層播放器管理）。
- 等待 `guest().ready` 後，透過 `guest().storage` 讀寫存檔。

## 事實來源

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (17, 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74', 'ja', 'gizlet.toml・manifest.json フィールドリファレンス', 'gizlet.toml と各 .gzl パッケージ内の manifest.json の全フィールド仕様、有効なサブカテゴリ ID、パッケージ命名規則、Web パッケージ制約、最小有効サンプルをまとめます。', '本リファレンスは、リポジトリ直下の `gizlet.toml` と各 `.gzl` ZIP 内の `manifest.json` が Gizlet Store の検証を通過するために必要な全フィールド・制約・ファイル名規則を定義します。

# 1. 最小の有効な `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

未知のキーはエラーになります（`src/schema.ts` の `parseGizletToml`）。リポジトリ内パスはルートからの `/` 区切り相対パスで、空要素・`.`・`..` は不可、使用可能文字は `[A-Za-z0-9._+-]`、画像アセットは 1 ファイル最大 **10 MiB** です。

# 2. `gizlet.toml` トップレベルフィールド

- **`id`** *(必須)* — 小文字の逆ドメイン識別子（`io.gizlet.example`）。公開後は変更不可で、端末のセーブ保存先に使われます。
- **`name`** *(必須)* — 表示名、80 文字以内。
- **`version`** *(必須)* — **`-` や `+` の付かない**基本バージョン（例：`0.1.0`、`1.20.4.5`）。安定版タグは `v<version>`、開発版タグは `v<version>-<prerelease>`（`v` を除き 64 文字以内）。パッケージ名と `manifest.json` の `version` はタグから `v` を除いた値と一致する必要があります。
- **`kind`** *(任意、既定 `"app"`)* — `"app"`（フォアグラウンドアプリ）または `"service"`（systemd 常駐サービス、`category` は省略）。
- **`category`** *(任意、既定 `"app"`)* — フォアグラウンドアプリは `"game"` または `"app"`。サービスは省略します。
- **`description`** *(任意、500 文字以内)* — Explore 掲載には必須です。
- **`subcategories`** *(任意)* — `kind`／`category` に対応する ID 配列（未知または別カテゴリの ID は拒否、`tags` は非推奨）。`category = "game"`：`action`、`adventure`、`arcade`、`puzzle`、`platformer`、`rpg`、`racing`、`shooter`、`strategy`、`sports`、`simulation`、`casual`、`emulator`；`category = "app"`：`media`、`reading`、`productivity`、`learning`、`utility`、`developer`；`kind = "service"`：`network`、`sync`、`server`。
- **`color`** *(任意)* — `#RRGGBB` 形式のテーマ色。
- **`license`** *(任意、64 文字以内)* — SPDX 式（例：`MIT`、`Apache-2.0 OR MIT`）。
- **`runtime`** *(任意、既定 `1`)* — 動的リンク実行ファイルが要求する Gizlet ランタイム世代（現在は `1` のみ）。
- **`publish`** *(任意、既定 `true`)* — `false` にすると Explore・検索・注目・開発者ページなど全一覧から非表示になりますが、直リンクと更新は継続します。
- **`icon`** *(任意、掲載時必須)* — 正方形 PNG/JPEG/WebP、256×256 以上、角丸なしのフルブリード。
- **`cover`** *(任意)* — 16:9 画像、1280×720 以上。
- **`pattern`** *(任意)* — 透過付き 512×512 シームレス PNG/WebP（カードでは 128 px、ヘッダーでは 256 px 周期）。
- **`screenshots`** *(任意)* — 最大 8 枚の 4:3 実機画像。1024×768 を推奨します（幅 1024 以上。1280×960 などより大きい 4:3 も可）。
- **`[names]` / `[descriptions]`** *(任意)* — 言語タグごとのマップ（`en`、`zh-CN`、`zh-TW`、`ja` 等）。
- **`[about]`** *(任意)* — 言語タグごとのリポジトリ内 Markdown パス。
- **`[links]`** *(任意)* — 各サービス公式ドメインの `https://` URL（300 文字以内）：`website`、`x`、`bluesky`、`mastodon`、`youtube`、`twitch`、`discord`、`bilibili`、`weibo`、`xiaohongshu`、`itch`、`steam`、`patreon`、`kofi`、`afdian`。
- **`[[controls]]`** *(任意、最大 12 件)* — `button`（`dpad`、`a`、`b`、`x`、`y`、`l`、`r`、`start`、`select`）、`action`（60 文字以内）、言語別 `actions`。
- **`web_play`** *(任意真偽値)* — Web パッケージを*持たない*公開アプリで `https://OWNER.github.io/REPO/` を開くときのみ `true`。`wasm32-unknown-emscripten` パッケージがある場合は不要です。

# 3. `[[packages]]` と `.gzl` 命名

一意な `(target, tier)` の組を 1〜32 件宣言します。

- **`target`** — `aarch64-unknown-linux-gnu`、`aarch64-unknown-linux-musl`、`x86_64-unknown-linux-gnu`、`aarch64-apple-darwin`、`x86_64-apple-darwin`、`x86_64-pc-windows-msvc`、`wasm32-unknown-emscripten` 等。
- **`tier`** — `"lite"`（全端末共通、R36S / R36MAX2 は `lite` 必須）または `"full"`。
- **`entry`** — パッケージ内の実行ファイル相対パス（macOS/Windows のホスト型 `.wasm` は 4 MiB 以下・インポート 0、Web パッケージは `index.html`）。
- **`settings`** *(Gizlet OS v0.4.30+ のサービスで必須、アプリでは不可)* — サービス設定プログラムの相対パス。

リリースアセットのファイル名規則：

```
<id>-<release-version>-<target>-<tier>.gzl
```

`.gzl` は無圧縮または Deflate の標準 ZIP（シンボリックリンク・デバイス・setuid・暗号化・ZIP64 不可）で、ルートに `manifest.json` と `CHECKSUMS`（他全ファイルの `<sha256-hex>  <path>`）を置きます。Web パッケージの上限は **512 MiB** です。

# 4. `manifest.json` スキーマ

- **Schema 1**（`"schema": 1` または省略）：`kind` は省略または `"app"`。
- **Schema 2**（`"schema": 2`）：`kind`（`"app"` または `"service"`）が必須。サービスは Schema 2 必須。
- 端末向けフィールドのみ含め（`schema`、`kind`、`id`、`name`、`names`、`version`、`description`、`descriptions`、`category`、`color`、`runtime`、`target`、`tier`、`entry`、`settings`、パッケージ内パスの `icon`）、ストア専用フィールド（`subcategories`、`tags`、`cover`、`screenshots`、`about`、`controls`、`license`、`publish`）は省きます。
- タグと `version` の不一致、`gizlet.toml` との不整合、`CHECKSUMS` 失敗、`entry` のターゲット不一致があれば Store 検証は失敗します。

## 参照元ファイル

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (17, 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74', 'zh-CN', 'gizlet.toml 与 manifest.json 字段参考', 'gizlet.toml 和 .gzl 包内 manifest.json 的完整字段、取值约束、子分类 ID、包命名规则、网页包限制和最小可用示例。', '这篇参考回答：仓库根目录的 `gizlet.toml` 和每个 `.gzl` ZIP 包内的 `manifest.json` 必须包含哪些字段、取值范围和命名规则才能通过 Gizlet Store 检查。

# 一、最小可用 `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

解析器会直接拒绝未知字段（见 `src/schema.ts` 的 `parseGizletToml`）。所有仓库相对路径用 `/` 分隔，不允许空段、`.`、`..`，字符限于 `[A-Za-z0-9._+-]`，单个图片素材上限 **10 MiB**。

# 二、`gizlet.toml` 顶层字段

- **`id`** *(必填)* — 全小写反向域名标识（`io.gizlet.example`）。发布后永不更改，设备按它存放存档。
- **`name`** *(必填)* — 展示名称，≤ 80 字符。
- **`version`** *(必填)* — **不带 `-` 或 `+` 后缀**的基础版本号（如 `0.1.0`、`1.20.4.5`）。稳定版 tag 为 `v<version>`，开发版 tag 为 `v<version>-<prerelease>`（去 `v` 后 ≤ 64 字符）。包文件名和 `manifest.json` 里的版本必须等于 tag 去掉 `v`。
- **`kind`** *(可选，默认 `"app"`)* — `"app"`（前台应用）或 `"service"`（systemd 后台服务，服务不写 `category`）。
- **`category`** *(可选，默认 `"app"`)* — 前台应用取 `"game"` 或 `"app"`；服务省略。
- **`description`** *(可选，≤ 500 字符)* — 缺省将保持未上架状态，不能进入 Explore。
- **`subcategories`** *(可选)* — 必须与 `kind` / `category` 匹配的 ID 列表（未知或跨类 ID 直接报错；`tags` 已废弃）。`category = "game"`：`action`、`adventure`、`arcade`、`puzzle`、`platformer`、`rpg`、`racing`、`shooter`、`strategy`、`sports`、`simulation`、`casual`、`emulator`；`category = "app"`：`media`、`reading`、`productivity`、`learning`、`utility`、`developer`；`kind = "service"`：`network`、`sync`、`server`。
- **`color`** *(可选)* — `#RRGGBB` 十六进制主色，用于卡带外壳、详情页顶栏和启动器。
- **`license`** *(可选，≤ 64 字符)* — SPDX 表达式（如 `MIT`、`Apache-2.0 OR MIT`）。
- **`runtime`** *(可选，默认 `1`)* — 动态链接入口所需的运行时版本（目前仅 `1`）。
- **`publish`** *(可选，默认 `true`)* — 设为 `false` 会隐藏于所有公开列表（Explore、搜索、精选、开发者页），但直链页、按链安装和更新保持正常。
- **`icon`** *(可选，上架必填)* — 正方形 PNG/JPEG/WebP，≥ 256×256，满幅构图不裁圆角。
- **`cover`** *(可选)* — 16:9 图片，≥ 1280×720。
- **`pattern`** *(可选)* — 512×512 带透明通道的无缝平铺 PNG/WebP（卡带每 128 px、页面顶栏每 256 px 重复）。
- **`screenshots`** *(可选)* — 最多 8 张 4:3 实机截图，推荐 1024×768（宽至少 1024，1280×960 等更大的 4:3 尺寸也可以）。
- **`[names]` / `[descriptions]`** *(可选)* — 按语言标签映射（`en`、`zh-CN`、`zh-TW`、`ja` 等）。
- **`[about]`** *(可选)* — 按语言标签指向仓库内的 Markdown 介绍文件。
- **`[links]`** *(可选)* — `https://` 链接（≤ 300 字符，须对应服务域名）：`website`、`x`、`bluesky`、`mastodon`、`youtube`、`twitch`、`discord`、`bilibili`、`weibo`、`xiaohongshu`、`itch`、`steam`、`patreon`、`kofi`、`afdian`。
- **`[[controls]]`** *(可选，≤ 12 条)* — `button`（`dpad`、`a`、`b`、`x`、`y`、`l`、`r`、`start`、`select`）、`action`（≤ 60 字符）及可选的多语言 `actions`。
- **`web_play`** *(可选布尔值)* — 仅用于*没有*网页包的公开应用，设为 `true` 时在卡带打开 `https://OWNER.github.io/REPO/`。有 `wasm32-unknown-emscripten` 包时无需设置。

# 三、`[[packages]]` 与 `.gzl` 命名

声明 1 到 32 组唯一的 `(target, tier)` 组合：

- **`target`** — 目标三元组，如 `aarch64-unknown-linux-gnu`、`aarch64-unknown-linux-musl`、`x86_64-unknown-linux-gnu`、`aarch64-apple-darwin`、`x86_64-apple-darwin`、`x86_64-pc-windows-msvc`、`wasm32-unknown-emscripten`。
- **`tier`** — `"lite"`（所有设备通用，R36S / R36MAX2 必须为 `lite`）或 `"full"`。
- **`entry`** — 包内相对路径：原生可执行文件、桌面托管 `.wasm` 模块（≤ 4 MiB 且零导入），或 `wasm32-unknown-emscripten` 的 `index.html`。
- **`settings`** *(质子 OS v0.4.30+ 服务必填，应用禁止)* — 包内服务全屏设置程序的相对路径。

Release 资产文件名固定为：

```
<id>-<release-version>-<target>-<tier>.gzl
```

`.gzl` 必须是存储或 Deflate 压缩的标准 ZIP（拒绝符号链接、设备文件、setuid、加密和 ZIP64），根目录包含 `manifest.json` 和 `CHECKSUMS`（其余每个文件一行 `<sha256-hex>  <path>`）。网页包体积上限 **512 MiB**。

# 四、`manifest.json` Schema

- **Schema 1**（`"schema": 1` 或省略）：`kind` 省略或为 `"app"`。
- **Schema 2**（`"schema": 2`）：必须声明 `kind`（`"app"` 或 `"service"`）；服务强制使用 Schema 2。
- 仅保留面向设备的字段（`schema`、`kind`、`id`、`name`、`names`、`version`、`description`、`descriptions`、`category`、`color`、`runtime`、`target`、`tier`、`entry`、`settings`，以及包内路径的 `icon`）；省略商店专用字段（`subcategories`、`tags`、`cover`、`screenshots`、`about`、`controls`、`license`、`publish`）。
- 凡 `version` 与 tag 不一致，或 `kind`/`id`/`name`/`runtime`/`target`/`tier`/`entry`/`settings` 与 `gizlet.toml` 不一致、或 `CHECKSUMS` 校验失败、或 `entry` 非对应目标可执行文件，Store 检查均直接失败。

## 事实来源

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (17, 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74', 'zh-TW', 'gizlet.toml 與 manifest.json 欄位參考', 'gizlet.toml 與 .gzl 套件內 manifest.json 的完整欄位、取值規範、子分類 ID、檔名規則、網頁套件限制與最小可用範例。', '這份參考回答：倉庫根目錄的 `gizlet.toml` 與每個 `.gzl` ZIP 套件內的 `manifest.json` 必須具備哪些欄位、限制與檔名規則，才能通過 Gizlet Store 檢查。

# 一、最小可用 `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

解析器會拒絕未知鍵（見 `src/schema.ts` 的 `parseGizletToml`）。所有倉庫相對路徑以 `/` 分隔，禁止空段、`.`、`..`，字元限 `[A-Za-z0-9._+-]`，單一圖片素材上限 **10 MiB**。

# 二、`gizlet.toml` 頂層欄位

- **`id`** *(必填)* — 全小寫反向網域識別碼（`io.gizlet.example`）。發佈後不可變更，裝置依此存放存檔。
- **`name`** *(必填)* — 顯示名稱，≤ 80 字元。
- **`version`** *(必填)* — **不帶 `-` 或 `+` 後綴**的基礎版本號（如 `0.1.0`、`1.20.4.5`）。穩定版 tag 為 `v<version>`，開發版 tag 為 `v<version>-<prerelease>`（去 `v` 後 ≤ 64 字元）。套件檔名與 `manifest.json` 的版本必須等於 tag 去掉 `v`。
- **`kind`** *(選填，預設 `"app"`)* — `"app"`（前景應用）或 `"service"`（systemd 背景服務，服務不寫 `category`）。
- **`category`** *(選填，預設 `"app"`)* — 前景應用取 `"game"` 或 `"app"`；服務省略。
- **`description`** *(選填，≤ 500 字元)* — 缺少此欄會維持未上架，無法進入 Explore。
- **`subcategories`** *(選填)* — 必須符合 `kind` / `category` 的 ID 陣列（未知或跨類 ID 直接報錯；`tags` 已淘汰）。`category = "game"`：`action`、`adventure`、`arcade`、`puzzle`、`platformer`、`rpg`、`racing`、`shooter`、`strategy`、`sports`、`simulation`、`casual`、`emulator`；`category = "app"`：`media`、`reading`、`productivity`、`learning`、`utility`、`developer`；`kind = "service"`：`network`、`sync`、`server`。
- **`color`** *(選填)* — `#RRGGBB` 十六進位主色，用於卡帶外殼、頁面標頭與啟動器。
- **`license`** *(選填，≤ 64 字元)* — SPDX 表達式（如 `MIT`、`Apache-2.0 OR MIT`）。
- **`runtime`** *(選填，預設 `1`)* — 動態連結入口需要的執行階段版本（目前僅 `1`）。
- **`publish`** *(選填，預設 `true`)* — 設為 `false` 可將作品移出所有公開清單（Explore、搜尋、精選、開發者頁），但直連頁、按連結安裝與更新仍有效。
- **`icon`** *(選填，上架必填)* — 正方形 PNG/JPEG/WebP，≥ 256×256，滿版構圖不預裁圓角。
- **`cover`** *(選填)* — 16:9 圖片，≥ 1280×720。
- **`pattern`** *(選填)* — 512×512 帶透明通道的無縫平鋪 PNG/WebP（卡帶每 128 px、頁面標頭每 256 px 重複）。
- **`screenshots`** *(選填)* — 最多 8 張 4:3 實機截圖，建議 1024×768（寬至少 1024，1280×960 等更大的 4:3 尺寸也可以）。
- **`[names]` / `[descriptions]`** *(選填)* — 依語言標籤對應（`en`、`zh-CN`、`zh-TW`、`ja` 等）。
- **`[about]`** *(選填)* — 依語言標籤指向倉庫中的 Markdown 介紹檔。
- **`[links]`** *(選填)* — `https://` 網址（≤ 300 字元，須屬對應服務網域）：`website`、`x`、`bluesky`、`mastodon`、`youtube`、`twitch`、`discord`、`bilibili`、`weibo`、`xiaohongshu`、`itch`、`steam`、`patreon`、`kofi`、`afdian`。
- **`[[controls]]`** *(選填，≤ 12 筆)* — `button`（`dpad`、`a`、`b`、`x`、`y`、`l`、`r`、`start`、`select`）、`action`（≤ 60 字元）及選用的多語言 `actions`。
- **`web_play`** *(選填布林值)* — 僅用於*沒有*網頁套件的公開應用，設為 `true` 時在卡帶開啟 `https://OWNER.github.io/REPO/`。附帶 `wasm32-unknown-emscripten` 套件時無須設定。

# 三、`[[packages]]` 與 `.gzl` 命名

宣告 1 到 32 組唯一的 `(target, tier)` 組合：

- **`target`** — 目標三元組，如 `aarch64-unknown-linux-gnu`、`aarch64-unknown-linux-musl`、`x86_64-unknown-linux-gnu`、`aarch64-apple-darwin`、`x86_64-apple-darwin`、`x86_64-pc-windows-msvc`、`wasm32-unknown-emscripten`。
- **`tier`** — `"lite"`（所有裝置皆可執行，R36S / R36MAX2 必須為 `lite`）或 `"full"`。
- **`entry`** — 套件內相對路徑：原生執行檔、桌面託管 `.wasm` 模組（≤ 4 MiB 且零匯入），或 `wasm32-unknown-emscripten` 的 `index.html`。
- **`settings`** *(質子 OS v0.4.30+ 服務必填，應用禁止)* — 套件內服務全螢幕設定程式的相對路徑。

Release 資產檔名固定為：

```
<id>-<release-version>-<target>-<tier>.gzl
```

`.gzl` 須為儲存或 Deflate 壓縮的標準 ZIP（拒絕符號連結、裝置檔、setuid、加密與 ZIP64），根目錄包含 `manifest.json` 與 `CHECKSUMS`（其餘每個檔案一行 `<sha256-hex>  <path>`）。網頁套件大小上限 **512 MiB**。

# 四、`manifest.json` Schema

- **Schema 1**（`"schema": 1` 或省略）：`kind` 省略或為 `"app"`。
- **Schema 2**（`"schema": 2`）：必填 `kind`（`"app"` 或 `"service"`）；服務強制使用 Schema 2。
- 僅保留裝置端欄位（`schema`、`kind`、`id`、`name`、`names`、`version`、`description`、`descriptions`、`category`、`color`、`runtime`、`target`、`tier`、`entry`、`settings` 以及套件內路徑的 `icon`）；省略商店專用欄位（`subcategories`、`tags`、`cover`、`screenshots`、`about`、`controls`、`license`、`publish`）。
- 凡 `version` 與 tag 不符、欄位與 `gizlet.toml` 不一致、`CHECKSUMS` 驗證失敗，或 `entry` 非目標架構執行檔，Store 檢查皆會失敗。

## 事實來源

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (18, '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81', 'ja', 'Gizlet リポジトリマップ', 'github.com/gizlet 配下の各リポジトリの役割、担当する仕様、開発・調査時に推測せず直接読むべきファイルを一覧化します。', '本リファレンスは、`github.com/gizlet` の各リポジトリがプラットフォームのどこを担当し、調査・実装時にどのファイルを直接読むべきかを示します。

# 1. コアサービスと Web サイト

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — `gizlet.io` を動かす Cloudflare Worker。Store レジストリ、R2 ミラーとパッケージ検証、Better Auth + Neon Postgres アカウント、Fame・カード、ブログ、クラウドプロフィール、Web プレイヤー（`/play/...`）、OS／デスクトップ更新配信を担当。必読：`docs/gizlet-toml.md`、`src/schema.ts`、`src/check.ts`、`src/categories.ts`、`src/api.ts`、`README.md`。
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — 地域ミラー（`gizlet.cc` 等）向けの nginx + Go S3 キャッシュコンテナ。URL と OS マニフェストを透過的に書き換えます。
- **稼働監視：** `gizlet.io` と `gizlet.cc` の稼働状況は `https://status.gizlet.io` で公開されています。

# 2. OS と各ランチャー

- **[gizlet/os](https://github.com/gizlet/os)** — Gizlet OS 本体：読み取り専用 Debian trixie arm64 ベース、RK3326 R36S V30 / R36MAX2 カードイメージ（`targets/sd_image/`）、Runtime 1（`runtime/`：glibc・Mesa/Panfrost・`libraylib.so.600`・Gizlet Sans）、携帯機ランチャー＆`gizlet` CLI（`launcher/`）、組み込み AI ゲートウェイ（`services/ai/`）。必読：`README.md`、`launcher/README.md`、`runtime/README.md`。
- **[gizlet/macos](https://github.com/gizlet/macos)** — macOS 14+（Apple シリコン／Intel）向け Swift/SwiftUI ランチャー。ストア、ライブラリ、プロフィール、SDL 3 入力設定、署名済み自動更新、SD カード書き込みを担当（`README.md`）。
- **[gizlet/windows](https://github.com/gizlet/windows)** — Windows 11 x64 向け C# / .NET 10 WinUI 3 ランチャー（`src/Gizlet.Core`、`src/Gizlet.Launcher`、管理者権限 Native AOT の `src/Gizlet.FlashHelper`、`README.md`）。

# 3. 共有ワークフロー・ライブラリ・スキル

- **[gizlet/skill](https://github.com/gizlet/skill)** — エージェント用スキル（`skills/gizlet-dev`、`skills/gizlet-flash`、`skills/gizlet-desktop`）、プロジェクト検証（`skills/gizlet-dev/scripts/check-project.py`）、Store CI テンプレート（`skills/gizlet-dev/assets/store-ci.yml`）、ホスト型 WebAssembly ゲームホスト（`skills/gizlet-dev/assets/hosted-game/`）。
- **[gizlet/.github](https://github.com/gizlet/.github)** — `@latest` で参照する再利用ワークフロー：`store-channels.yml`（OIDC による Dev／Stable 公開）、`version` アクション、PR triage、ゲート CI、Codex レビュー。
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — ランチャーとネイティブアプリが使う宣言的 Rust + raylib コントローラー向け UI ライブラリ（`ShapeAtlas`、KMS 24-buffer、背景オーディオ）。ショーケースは `rayui.gizlet.io`。
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — キーボード／ゲームパッド割り当ての唯一の定義（`spec/cases.json`）。Rust（`gizlet-device-input`＋C ABI）、Web（`/sdk/input/1.js` の `guest()` / `connectFrame`）、Flutter（`gizlet_device_input`）を提供。
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — Flutter アプリを Gizlet OS 向け ARM64 パッケージにする CLI と `flutter-pi` DRM/KMS ランナー（pub.dev 公開）。

# 4. リファレンスとなるアプリ・ゲーム・サービス

規約を推測せず、以下の実コードを参照してください。

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — 全チャネル対応の 3D Rust + raylib リファレンスゲーム（携帯機・macOS・Windows `.gzl`、単体 DMG/EXE、`wasm32-unknown-emscripten` Web パッケージ、GitHub Pages、ホスト `.wasm`）。
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — 最小のサードパーティ `rayui` アプリ見本。
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 携帯機・macOS・Windows 向けの 3D glTF／スキニング Rust + raylib アプリ。
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — LAN サーバー内蔵の Rust + raylib アプリ（`src/server.rs`、`rayui`）。
- **[gizlet/live](https://github.com/gizlet/live)** — Flutter + `flutter_gizlet` リファレンス（`tool/ci.sh` と `flutter-pi` 入力・動画パッチを含む）。
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — バックグラウンドサービス（`kind = "service"`、manifest schema 2）の見本：Go デーモン＋Rust/rayui 全画面 `settings` アプリ。
- **[gizlet/browser](https://github.com/gizlet/browser)** — WPE WebKit DRM/KMS 単一ページ携帯機ブラウザ。
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**、**[gizlet/retroarch](https://github.com/gizlet/retroarch)**、**[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**、**[gizlet/roms](https://github.com/gizlet/roms)** — エミュレーター管理、`publish = false` パッケージ、空 ROM フォルダ構成テンプレート。
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — Bazel と同梱 Debian ランタイムによる C++ 移植例。
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — MCU 基板向けオープンソース USB アクセサリファームウェア（ESP32-S3 BLE）。
- **アーカイブ済み実験（そのまま流用しないこと）：** `gizlet/tuxemon`（Python/Pygame 例）、`gizlet/tanks-of-freedom-ii`（R36S 上で Godot 4 が約 0.8–1.5 FPS にとどまる検証記録）。

## 参照元ファイル

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (18, '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81', 'zh-CN', 'Gizlet 仓库地图', 'github.com/gizlet 下每个仓库放什么、各自负责哪块规范，以及排错或开发时该直接读哪个文件。', '这篇参考回答：`github.com/gizlet` 组织下的每个仓库分别负责什么，遇到问题或做开发时该直接去读哪份文件，不用靠猜。

# 一、核心服务与网站

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — 运行 `gizlet.io` 的 Cloudflare Worker：Store 注册表、R2 镜像与包检查、Better Auth + Neon Postgres 账号、Fame 与卡片、博客、云档案、网页播放器（`/play/...`），以及 OS 与桌面启动器版本发现。关键文件：`docs/gizlet-toml.md`（包规范）、`src/schema.ts`、`src/check.ts`、`src/categories.ts`、`src/api.ts`、`README.md`。
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — 可自建的区域镜像容器镜像（nginx + Go S3 缓存助手，例如 `gizlet.cc`），自动代理并改写 URL 与 OS 清单。
- **服务状态：** `gizlet.io` 和 `gizlet.cc` 的实时可用性探测页面位于 `https://status.gizlet.io`。

# 二、操作系统与各端启动器

- **[gizlet/os](https://github.com/gizlet/os)** — 质子 OS：只读 Debian trixie arm64 底座、RK3326 R36S V30 / R36MAX2 系统卡镜像（`targets/sd_image/`）、Runtime 1（`runtime/`：glibc、Mesa/Panfrost、`libraylib.so.600`、Gizlet Sans）、掌机启动器与 `gizlet` CLI（`launcher/`）、内置 AI 网关（`services/ai/`）。关键文件：`README.md`、`launcher/README.md`、`runtime/README.md`。
- **[gizlet/macos](https://github.com/gizlet/macos)** — 原生 Swift/SwiftUI macOS 启动器（macOS 14+，Apple 芯片与 Intel）：商店、游戏库、档案、SDL 3 手柄改键、签名自更新和 TF 卡烧录。读 `README.md`。
- **[gizlet/windows](https://github.com/gizlet/windows)** — C# / .NET 10 WinUI 3 Windows 11 x64 启动器（`src/Gizlet.Core`、`src/Gizlet.Launcher`、提权 Native AOT 写卡助手 `src/Gizlet.FlashHelper`）。读 `README.md`。

# 三、共享工作流、基础库与 Agent Skill

- **[gizlet/skill](https://github.com/gizlet/skill)** — Agent 技能（`skills/gizlet-dev`、`skills/gizlet-flash`、`skills/gizlet-desktop`）、项目检查脚本（`skills/gizlet-dev/scripts/check-project.py`）、Store CI 模板（`skills/gizlet-dev/assets/store-ci.yml`）和托管 WebAssembly 宿主（`skills/gizlet-dev/assets/hosted-game/`）。
- **[gizlet/.github](https://github.com/gizlet/.github)** — 组织可复用工作流（通过 `@latest` 调用）：`store-channels.yml`（OIDC 通道发布）、`version` action、PR triage、门控 CI 和 Codex 审查。
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — 启动器和原生应用使用的声明式 Rust + raylib 手柄 UI 库（深浅 token、`ShapeAtlas`、KMS 24-buffer 批、后台音效）；组件展示站 `rayui.gizlet.io`。
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — 键盘和手柄按键映射的唯一规范（`spec/cases.json`），覆盖 Rust（`gizlet-device-input` crate + C ABI）、Web（`/sdk/input/1.js` 的 `guest()` / `connectFrame`）和 Flutter（`gizlet_device_input`）。
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — 将 Flutter 应用打包为质子 OS ARM64 包的 CLI 与 `flutter-pi` DRM/KMS 运行器（发布在 pub.dev）。

# 四、参考应用、游戏与服务

写新项目直接对照这些真实仓库，不要凭空猜约定：

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — 全渠道样板 3D Rust + raylib 游戏：掌机 `.gzl`、macOS/Windows `.gzl` 与独立 DMG/EXE、`wasm32-unknown-emscripten` 网页包、GitHub Pages 与托管 `.wasm`。
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — 最小第三方 `rayui` 示例应用，展示全部组件与设计 token。
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 3D Rust + raylib glTF/骨骼蒙皮应用，覆盖掌机、macOS、Windows 三端。
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — Rust + raylib 局域网服务应用（`src/server.rs`、`rayui`）。
- **[gizlet/live](https://github.com/gizlet/live)** — Flutter + `flutter_gizlet` 参考应用（含 `tool/ci.sh` 与 `flutter-pi` 手柄/媒体补丁）。
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — 后台服务参考实现（`kind = "service"`、manifest schema 2）：Go 守护进程 + Rust/rayui 全屏 `settings` 设置程序。
- **[gizlet/browser](https://github.com/gizlet/browser)** — 基于 WPE WebKit DRM/KMS 的掌机单页浏览器。
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**、**[gizlet/retroarch](https://github.com/gizlet/retroarch)**、**[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**、**[gizlet/roms](https://github.com/gizlet/roms)** — 模拟器中心、`publish = false` 模拟器包与空 ROM 目录模板。
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — 基于 Bazel 和自带 Debian 运行时的 C++ 游戏移植。
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — MCU 开发板 USB 配件开源固件（ESP32-S3 BLE 控制器）。
- **已归档实验（切勿盲抄）：** `gizlet/tuxemon`（Python/Pygame 打包示例）、`gizlet/tanks-of-freedom-ii`（记录 Godot 4 在 R36S 上仅约 0.8–1.5 FPS）。

## 事实来源

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (18, '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81', 'zh-TW', 'Gizlet 倉庫地圖', 'github.com/gizlet 下各個倉庫的職責、所屬規格，以及開發或除錯時應直接閱讀的檔案。', '這份參考回答：`github.com/gizlet` 組織下的每個倉庫分別負責什麼，開發或除錯時該直接讀哪份檔案，不要憑猜測。

# 一、核心服務與網站

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — 運行 `gizlet.io` 的 Cloudflare Worker：Store 註冊表、R2 鏡像與套件檢查、Better Auth + Neon Postgres 帳號、Fame 與卡片、部落格、雲端檔案、網頁播放器（`/play/...`），以及 OS 與桌面啟動器版本探索。關鍵檔案：`docs/gizlet-toml.md`、`src/schema.ts`、`src/check.ts`、`src/categories.ts`、`src/api.ts`、`README.md`。
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — 可自架的區域鏡像容器映像（nginx + Go S3 快取助手，如 `gizlet.cc`），自動代理並改寫網址與 OS 清單。
- **服務狀態：** `gizlet.io` 與 `gizlet.cc` 的即時可用性探測頁面位於 `https://status.gizlet.io`。

# 二、作業系統與各端啟動器

- **[gizlet/os](https://github.com/gizlet/os)** — 質子 OS：唯讀 Debian trixie arm64 底座、RK3326 R36S V30 / R36MAX2 系統卡映像（`targets/sd_image/`）、Runtime 1（`runtime/`：glibc、Mesa/Panfrost、`libraylib.so.600`、Gizlet Sans）、掌機啟動器與 `gizlet` CLI（`launcher/`）、內建 AI 閘道（`services/ai/`）。關鍵檔案：`README.md`、`launcher/README.md`、`runtime/README.md`。
- **[gizlet/macos](https://github.com/gizlet/macos)** — 原生 Swift/SwiftUI macOS 啟動器（macOS 14+，Apple 晶片與 Intel）：商店、遊戲庫、檔案、SDL 3 手把改鍵、簽署自更新與 TF 卡寫入。閱讀 `README.md`。
- **[gizlet/windows](https://github.com/gizlet/windows)** — C# / .NET 10 WinUI 3 Windows 11 x64 啟動器（`src/Gizlet.Core`、`src/Gizlet.Launcher`、提權 Native AOT 寫卡助手 `src/Gizlet.FlashHelper`）。閱讀 `README.md`。

# 三、共用工作流程、函式庫與 Agent Skill

- **[gizlet/skill](https://github.com/gizlet/skill)** — Agent 技能（`skills/gizlet-dev`、`skills/gizlet-flash`、`skills/gizlet-desktop`）、專案檢查腳本（`skills/gizlet-dev/scripts/check-project.py`）、Store CI 範本（`skills/gizlet-dev/assets/store-ci.yml`）與託管 WebAssembly 宿主（`skills/gizlet-dev/assets/hosted-game/`）。
- **[gizlet/.github](https://github.com/gizlet/.github)** — 組織可重複使用工作流程（透過 `@latest` 呼叫）：`store-channels.yml`（OIDC 通道發佈）、`version` action、PR triage、門控 CI 與 Codex 審查。
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — 啟動器與原生應用使用的宣告式 Rust + raylib 手把 UI 函式庫（深淺 token、`ShapeAtlas`、KMS 24-buffer 批、背景音效）；展示站 `rayui.gizlet.io`。
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — 鍵盤與手把按鍵對應的唯一規格（`spec/cases.json`），涵蓋 Rust（`gizlet-device-input` crate + C ABI）、Web（`/sdk/input/1.js` 的 `guest()` / `connectFrame`）與 Flutter（`gizlet_device_input`）。
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — 將 Flutter 應用打包為質子 OS ARM64 套件的 CLI 與 `flutter-pi` DRM/KMS 執行器（發佈於 pub.dev）。

# 四、參考應用、遊戲與服務

開發新專案請直接對照這些真實倉庫：

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — 全通道範本 3D Rust + raylib 遊戲：掌機 `.gzl`、macOS/Windows `.gzl` 與獨立 DMG/EXE、`wasm32-unknown-emscripten` 網頁套件、GitHub Pages 與託管 `.wasm`。
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — 最小第三方 `rayui` 範例應用，展示全部元件與設計 token。
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 3D Rust + raylib glTF/骨骼蒙皮應用，同時發佈掌機、macOS、Windows 三端。
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — Rust + raylib 區網服務應用（`src/server.rs`、`rayui`）。
- **[gizlet/live](https://github.com/gizlet/live)** — Flutter + `flutter_gizlet` 參考應用（含 `tool/ci.sh` 與 `flutter-pi` 手把／媒體修補）。
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — 背景服務參考實作（`kind = "service"`、manifest schema 2）：Go 常駐程式 + Rust/rayui 全螢幕 `settings` 設定程式。
- **[gizlet/browser](https://github.com/gizlet/browser)** — 基於 WPE WebKit DRM/KMS 的掌機單頁瀏覽器。
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**、**[gizlet/retroarch](https://github.com/gizlet/retroarch)**、**[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**、**[gizlet/roms](https://github.com/gizlet/roms)** — 模擬器中心、`publish = false` 模擬器套件與空 ROM 目錄範本。
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — 以 Bazel 與自帶 Debian 執行環境建置的 C++ 遊戲移植。
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — MCU 開發板 USB 配件開源韌體（ESP32-S3 BLE 控制器）。
- **已封存實驗（切勿盲抄）：** `gizlet/tuxemon`（Python/Pygame 打包範例）、`gizlet/tanks-of-freedom-ii`（記錄 Godot 4 在 R36S 上僅約 0.8–1.5 FPS）。

## 事實來源

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (19, 'gizlet-os-on-r36max2-v1', 'ja', 'Gizlet OS が R36MAX2 に対応しました', 'R36S に続き、R36MAX2 が Gizlet OS の 2 機種目の対応機種になりました。2 機種は同じ R36 イメージで起動し、ランチャーは 4.5 インチ 1024×768 の画面に合わせて表示され、デスクトップアプリでカードを作れます。', 'Gizlet OS が **R36MAX2** に対応しました。RK3326 を搭載し、4.5 インチ 1024×768 の画面を持つ携帯機です。R36S に続く 2 機種目の対応機種で、2 機種は同じシステムイメージを使います。[R36MAX2 に書き込む](/install/r36max2)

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

R36 イメージはオリジナルの R36S のパネル（ST7703）に対応していません。その機種では今お使いのカードをそのまま使ってください。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (19, 'gizlet-os-on-r36max2-v1', 'zh-CN', '质子 OS 支持 R36MAX2 了', 'R36MAX2 成为继 R36S 之后第二款支持的掌机：两款共用一个 R36 镜像，启动器按它的 4.5 英寸 1024×768 屏幕排版，用桌面程序就能写卡。', '质子 OS 现在支持 **R36MAX2**：一款搭载 RK3326、4.5 英寸 1024×768 屏幕的掌机。它是继 R36S 之后第二款支持的掌机，两款共用同一个系统镜像。[为 R36MAX2 刷机](/install/r36max2)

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

R36 镜像不支持原版 R36S 的屏幕（ST7703）。这类 R36S 请继续使用原来的卡。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (19, 'gizlet-os-on-r36max2-v1', 'zh-TW', '質子 OS 支援 R36MAX2 了', 'R36MAX2 成為繼 R36S 之後第二款支援的掌機：兩款共用一個 R36 映像檔，啟動器依它的 4.5 吋 1024×768 螢幕排版，用桌面程式就能寫卡。', '質子 OS 現在支援 **R36MAX2**：一款搭載 RK3326、4.5 吋 1024×768 螢幕的掌機。它是繼 R36S 之後第二款支援的掌機，兩款共用同一個系統映像檔。[為 R36MAX2 燒錄](/install/r36max2)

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

R36 映像檔不支援原版 R36S 的螢幕（ST7703）。這類 R36S 請繼續使用原本的卡。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (20, 'agent-user-api-v1', 'ja', 'Gizlet ユーザー API リファレンス', 'ゲームやリリースは匿名で検索できます。個人用 API キーを使うと、本人情報と Fame の取得、コミュニティへの参加、キー割り当てとクラウドセーブの管理、AI の呼び出しができます。', 'エージェントはプレイヤーに代わって何をリクエストできるでしょうか。以下はすべて `https://gizlet.io/api/v1` からの相対パスです。パス内の `{repo}` は `github.com/gizlet/overeaten`、ホスト型 gizlet なら `gizlet.io/idy/rocket-snail` のような、リポジトリ識別子全体を表します。

## 個人用 API キーを作成して確認する

ログインして「アカウント → セキュリティ」を開きます。クライアントを識別できる名前を付けてキーを作成してください。キーが表示されるのは一度だけです。コピーしてシークレットストアに保存し、`GIZLET_API_KEY` として読み込みます。不要になったら同じページで取り消せます。[個人用キーの管理](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` の `user` がキーの所有者を示し、`session` は `null` になります。各リクエストで対象リソースに対する現在の権限が確認されます。編集者はブログ記事を、キュレーターはストアの作品を、管理者はスタッフの役割を管理できます。権限の付与や取り消しは発行済みのキーにも反映されます。

キー、ログイン方法の管理、アカウント削除はログイン後の設定画面で行います。キーにできることは、作成時に選んだスコープで決まります。`account` はアカウント、Fame、コミュニティ、クラウドセーブ、AI 用（スコープ導入前に作ったキーはこれを持ちます）、`publish` は下のホスト型 gizlet のリクエスト用です。GitHub の gizlet のリリースは、そのリポジトリの GitHub Actions が OIDC で公開します。[ホスト型 gizlet](/blog/agent-local-publish) は `publish` スコープ付きのキーか、client `gizlet-publish` のデバイスサインインで得た公開専用トークンで公開します。このトークンが呼べるのは下のホスト型の公開リクエストだけです。サーバーの運用には専用の管理トークンを使用します。

## 公開カタログ、リリース、コミュニティ

以下のリクエストには Authorization ヘッダーは不要です。

| リクエスト | 用途 |
| --- | --- |
| `GET /featured`、`GET /gizlets` | おすすめの閲覧と検索。例は `curl -sS "$api/gizlets?q=puzzle&limit=5"`。続きは `next_cursor` を次の `cursor` に渡します。ホスト型 gizlet も含めるには `hosted=1` を付けます。 |
| `GET /resolve?url=…`、`GET /links/{id}`、`GET /gizlets/{repo}` | リポジトリ URL や短縮リンクの解決、リンク ID の検索、ストアの作品情報の取得。 |
| `GET /gizlets/{repo}/releases`、`GET /gizlets/{repo}/releases/{tag}` | リリース一覧、または特定のリリースとパッケージを取得。 |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`、`GET /os/releases/latest` | 対応パッケージの選択、または Gizlet OS リリースの取得。どちらも `channel=stable`（既定）または `channel=dev` を指定できます。 |
| `POST /updates` | インストール済みのバージョンを一括確認。JSON に `target`、`tier` と `installed` を含めます。最大 200 件で、各項目には `repo`、インストール時に取得した `repository_id`、`id`、`version`、任意で `channel` を指定します。 |
| `GET /handhelds?status=unpicked`、`GET /developers/github.com/{owner}` | 携帯機の ID と対応状況、または作者の公開作品を取得。 |
| `GET /gizlets/{repo}/comments?cursor=…`、`GET /gizlets/{repo}/history` | コメントと返信、または直近 30 日間の公開アクティビティを取得。 |
| `GET /seasons`、`GET /users/{handle}/card`、`GET /social/contributors/{platform}` | シーズン、公開 Fame カード（`season` は任意）、`github`、`x`、`discord` の貢献ランキング（`scope=season` または `total`）を取得。 |

## 自分の Fame、コミュニティ活動、キー割り当て

Bearer ヘッダーを付けます。JSON の本文を送るときは `Content-Type: application/json` を指定します。

| リクエスト | 用途 |
| --- | --- |
| `PUT /me/handle` | `{"handle":"arcade-player"}` で公開ハンドルを設定。使用中の名前は `409 handle_taken` になります。 |
| `GET /me/devices`、`DELETE /me/devices/{id}` | ログイン中の端末を一覧表示し、指定した端末をログアウトできます。`PUT /me/device` で端末情報を報告するにはその端末のセッションが必要です。 |
| `GET /me/gizlets`、`PUT` / `DELETE /me/gizlets/{repo}/link` | 連携した GitHub アカウントの作品を取得。管理権限のあるリポジトリでは `{"id":"my-game"}` で短縮リンクを設定したり、リンクを削除したりできます。 |
| `GET /me/fame`、`GET /me/fame/history` | 今季のカードを取得。`?season=0` でシーズンを指定できます。履歴は直近 30 日間を新しい順に返し、`cursor` で続きが読めます。 |
| `GET /me/likes`、`PUT` / `DELETE /me/likes/{repo}` | 自分の「いいね」の一覧、追加、取り消し。 |
| `GET /me/ratings`、`GET` / `PUT` / `DELETE /me/ratings/{repo}` | 自分の評価を一覧表示。個別の評価は取得、`{"stars":4}` で変更（1～5 の整数）、削除ができます。 |
| `GET` / `POST /me/comments/{repo}`、`DELETE /me/comments/{id}` | 作品に投稿した自分のコメント ID を取得。`{"body":"楽しかった！"}` で投稿（返信は数値の `parent_id` も指定）、ID で自分のコメントを削除できます。 |
| `GET /me/wants`、`PUT` / `DELETE /me/wants/{handheld}` | 携帯機への対応を希望する自分の投票の一覧、投票、取り消し。 |
| `GET` / `PUT` / `DELETE /me/input` | キーボードとコントローラーの割り当てを取得、置換、リセット。PUT の本文は `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`。`mapping` が `null` なら既定値です。 |

## 自分のクラウドプロフィールとセーブデータ

`GET /me/cloud` はプロフィール一覧、使用量、上限を返します。`POST /me/cloud/profiles` に `{"name":"Player"}` を送るとプロフィールが作成されます。表の `P` は、返された ID を使った `/me/cloud/profiles/{id}` を表します。他のアカウントのプロフィールは `404 not_found` になります。

| リクエスト | 用途 |
| --- | --- |
| `GET P`、`PATCH P`、`DELETE P` | プロフィールと履歴を取得、`{"name":"Arcade"}` で名前を変更、または全ファイルと履歴を含めて削除。 |
| `GET P/revisions`、`GET P/revisions/{revision}` | 保持されているリビジョンの一覧、または番号や `latest` に対応するファイル一覧を取得。 |
| `POST P/blobs/missing`、`PUT P/blobs/{sha256}`、`GET P/blobs/{sha256}` | `{"sha256":[...]}`（小文字の SHA-256 ダイジェストを最大 1000 件）で不足分を確認。不足ファイルのバイト列を `Content-Length` 付きでアップロード、またはダウンロード（`Range` 対応）。 |
| `POST P/revisions` | `Content-Length` を付けてファイル一覧全体をコミット。`base_revision`（新規なら 0）と `files` を送り、各ファイルに `path`、`size`、`sha256` を指定します。`409 conflict` の場合は最新版を読み、変更を統合してから再送します。 |
| `POST P/revisions/{revision}/restore`、`GET P/files?path=…&revision=…` | `{"base_revision":3}` で保持中のリビジョンを最新版として復元。またはパスを指定してダウンロード（`revision` の既定は最新版）。 |

## Gizlet キーで AI を呼び出す

「アカウント → プロフィール」で OpenRouter を連携します。`GET /me/openrouter` で取得する `connected_at` は未連携なら `null` です。有料の推論は連携した OpenRouter アカウントに課金されます。以下の例は `gizlet/test` を直接指定するため、連携なしで固定の応答を無料で取得できます。[AI リクエストのスキーマ](/api/v1/ai/openapi.json)

| リクエスト | 入出力 |
| --- | --- |
| `GET /models`、`GET /audio/voices?model=…` | モデル ID と種類、または指定した音声合成モデルで使える声の ID を取得。 |
| `POST /chat/completions` | JSON の `model`、`messages` → チャット応答。`stream: true` で SSE ストリームを返します。 |
| `POST /audio/speech` | JSON の `model`、`voice`、`input` → 音声のバイト列。 |
| `POST /audio/transcriptions` | multipart フォームの `model` と音声 `file` → 文字起こし。 |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## ホスト型 gizlet を公開する

`publish` スコープ付きのキーか `gizlet-publish` トークンの Bearer ヘッダーと、`X-Gizlet-Client: script` を付けます。表の `H` は `/gizlets/gizlet.io/{owner}/{slug}` を表します。公開できるのは owner だけで、GitHub リポジトリの紐付けと gizlet の削除は公開コンソールで行います。skill の `gizlet-publish.py` がこれらのリクエストを送ります。手順とすべてのエラーコードは[ホスト型 gizlet：GitHub なしでこのコンピュータから公開する](/blog/agent-local-publish)にあります。

| リクエスト | 用途 |
| --- | --- |
| `POST /hosted/inspect` | `{"gizlet_toml":"…"}` で送った `gizlet.toml` の `id`、`hosted`、アップロードするストア用ファイルとパッケージを取得。認証は不要です。 |
| `GET /hosted`、`POST /hosted` | 自分のホスト型 gizlet の一覧、または `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}` で作成。 |
| `GET H/builds` | 次のバージョン、安定版と開発版、紐付けたリポジトリ、保持されている各ビルドを取得。 |
| `POST H/builds`、`PUT H/blobs/{sha256}/{part}`、`POST H/builds/{build}/submit` | `gizlet_toml`、`files`、`packages` でビルドを開き、`missing` に挙がったファイルを分割してアップロードし、提出して `status_url` をポーリング。 |
| `POST H/stable`、`PUT H/version` | `{"build":9}` で保持中の開発版を安定版として公開、または `{"version":"0.3.0"}` で次のバージョンを上げる。 |

## エラーの扱い

JSON の `error.code` と `error.message` を確認します。`401 unauthorized` では Bearer ヘッダーとキーの失効を確認してください。`403 scope` は、キーやトークンにそのリクエストに必要なスコープがないことを示します。`403 openrouter_unlinked` の場合はプロバイダーのモデルを使う前に OpenRouter を連携します。`400 bad_request` や `bad_mapping` なら本文を修正します。`409 missing_blobs` なら `error.missing` のファイルをアップロードしてから再度コミットします。コメント投稿中の `429 rate_limited` は時間を置いて再試行します。`507 quota_exceeded` なら `GET /me/cloud` で使用量を確認します。

出典：[src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts)、[README](https://github.com/gizlet/gizlet/blob/main/README.md#api)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (20, 'agent-user-api-v1', 'zh-CN', 'Gizlet 用户 API 参考', '匿名查询游戏与发行版。使用个人 API 密钥读取账号身份与 Fame，参与社区，管理按键映射和云存档，或调用 AI。', 'Agent 能代表玩家发哪些请求？以下路径均相对于 `https://gizlet.io/api/v1`。路径中的 `{repo}` 是完整仓库标识，例如 `github.com/gizlet/overeaten`；托管 gizlet 的则形如 `gizlet.io/idy/rocket-snail`。

## 创建并验证个人 API 密钥

登录后打开「账号 → 安全」，按客户端用途给密钥命名，然后创建。密钥只显示一次，立即复制并存入密钥管理器，供客户端通过 `GIZLET_API_KEY` 读取。不再使用时，在同一页撤销。[管理个人密钥](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` 的 `user` 字段标识密钥持有人，`session` 为 `null`。每次请求都按账号对目标资源的当前权限鉴权。编辑可以管理博客，策展人可以管理商店条目，管理员可以管理工作人员角色。授予或收回权限后，已有密钥在下次请求时即按新权限鉴权。

管理密钥、登录方式和删除账号要在登录后的账号设置中操作。密钥能做什么由创建时勾选的权限决定：`account` 用于账号、Fame、社区、云存档和 AI（有权限设置之前创建的密钥都有这一项），`publish` 用于下面的托管 gizlet 请求。GitHub gizlet 的版本由仓库的 GitHub Actions 通过 OIDC 发布；[托管 gizlet](/blog/agent-local-publish) 用带 `publish` 权限的密钥发布，或用 client 为 `gizlet-publish` 的设备码登录得到的发布令牌发布，这种令牌只能调用下面的托管发布请求。服务端运维需要专用管理员令牌。

## 公开目录、发行版与社区

以下请求无需 Authorization 标头。

| 请求 | 用途 |
| --- | --- |
| `GET /featured`、`GET /gizlets` | 浏览推荐或搜索。例如 `curl -sS "$api/gizlets?q=puzzle&limit=5"`。用返回的 `next_cursor` 作为下一页的 `cursor`。加上 `hosted=1` 才会包含托管 gizlet。 |
| `GET /resolve?url=…`、`GET /links/{id}`、`GET /gizlets/{repo}` | 解析仓库地址或短链接、按 ID 查短链接、查看商店条目。 |
| `GET /gizlets/{repo}/releases`、`GET /gizlets/{repo}/releases/{tag}` | 列出发行版，或查看指定版本及其安装包。 |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`、`GET /os/releases/latest` | 选择兼容安装包或查询质子 OS 发行版。两者都接受 `channel=stable`（默认）或 `channel=dev`。 |
| `POST /updates` | 批量检查更新。JSON 包含 `target`、`tier` 和 `installed`。最多 200 项，每项含 `repo`、安装时返回的 `repository_id`、`id`、`version` 和可选的 `channel`。 |
| `GET /handhelds?status=unpicked`、`GET /developers/github.com/{owner}` | 查找掌机 ID 和支持状态，或浏览作者的公开作品。 |
| `GET /gizlets/{repo}/comments?cursor=…`、`GET /gizlets/{repo}/history` | 读取评论与回复，或最近 30 天的公开活动。 |
| `GET /seasons`、`GET /users/{handle}/card`、`GET /social/contributors/{platform}` | 查看赛季、公开 Fame 卡片（可选 `season`）或 `github`、`x`、`discord` 贡献榜（`scope=season` 或 `total`）。 |

## 自己的 Fame、社区活动与按键

以下请求携带 Bearer 标头。有 JSON 请求体时使用 `Content-Type: application/json`。

| 请求 | 用途 |
| --- | --- |
| `PUT /me/handle` | 用 `{"handle":"arcade-player"}` 设置公开用户名。如果已被占用，返回 `409 handle_taken`。 |
| `GET /me/devices`、`DELETE /me/devices/{id}` | 列出已登录的设备，或让指定设备退出登录。用 `PUT /me/device` 上报设备信息需要设备自己的会话。 |
| `GET /me/gizlets`、`PUT` / `DELETE /me/gizlets/{repo}/link` | 查看关联 GitHub 账号的作品。对有管理权限的仓库，可以用 `{"id":"my-game"}` 设置短链接，或移除短链接。 |
| `GET /me/fame`、`GET /me/fame/history` | 读取本赛季卡片，或用 `?season=0` 选择赛季。历史按时间倒序返回最近 30 天记录，用 `cursor` 翻页。 |
| `GET /me/likes`、`PUT` / `DELETE /me/likes/{repo}` | 列出自己点过的赞，给作品点赞或取消。 |
| `GET /me/ratings`、`GET` / `PUT` / `DELETE /me/ratings/{repo}` | 列出自己的评分，读取、替换（`{"stars":4}`，整数 1–5）或删除单个评分。 |
| `GET` / `POST /me/comments/{repo}`、`DELETE /me/comments/{id}` | 列出自己在作品下的评论 ID，发表 `{"body":"很好玩！"}`（回复另加数字 `parent_id`），或删除自己的评论。 |
| `GET /me/wants`、`PUT` / `DELETE /me/wants/{handheld}` | 查看、投出或撤回掌机支持投票。 |
| `GET` / `PUT` / `DELETE /me/input` | 读取、替换或重置键盘和手柄映射。PUT 发送 `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`。`mapping` 为 `null` 表示使用默认配置。 |

## 自己的云档案与存档

`GET /me/cloud` 返回账号的档案列表、用量和限额。向 `POST /me/cloud/profiles` 发送 `{"name":"Player"}` 创建档案。下表的 `P` 代表 `/me/cloud/profiles/{id}`，其中 `id` 取自返回的档案。访问其他账号的档案会得到 `404 not_found`。

| 请求 | 用途 |
| --- | --- |
| `GET P`、`PATCH P`、`DELETE P` | 查看档案和历史，用 `{"name":"Arcade"}` 改名，或连同全部文件及历史一起删除。 |
| `GET P/revisions`、`GET P/revisions/{revision}` | 列出保留的修订，或按编号、`latest` 读取某次修订的文件清单。 |
| `POST P/blobs/missing`、`PUT P/blobs/{sha256}`、`GET P/blobs/{sha256}` | 用 `{"sha256":[...]}` 查询缺少的文件（最多 1000 个小写 SHA-256 摘要），带 `Content-Length` 上传缺失文件的原始字节，或下载文件（支持 `Range`）。 |
| `POST P/revisions` | 带 `Content-Length` 提交完整文件清单。发送 `base_revision`（新档案为 0）和 `files`，每项含 `path`、`size`、`sha256`。遇到 `409 conflict`，先读最新修订，合并变更再提交。 |
| `POST P/revisions/{revision}/restore`、`GET P/files?path=…&revision=…` | 用 `{"base_revision":3}` 把保留的修订恢复为最新版，或按路径下载文件（`revision` 默认取最新版）。 |

## 用 Gizlet 密钥调用 AI

在「账号 → 资料」中连接 OpenRouter。用 `GET /me/openrouter` 查询 `connected_at`，未绑定时为 `null`。付费推理从所绑定的 OpenRouter 账号扣费。下例直接调用 `gizlet/test`，即使未绑定也能免费获得固定回复。[AI 请求格式](/api/v1/ai/openapi.json)

| 请求 | 输入与输出 |
| --- | --- |
| `GET /models`、`GET /audio/voices?model=…` | 列出模型 ID 和类型，或查询某个语音合成模型的音色 ID。 |
| `POST /chat/completions` | JSON `model`、`messages` → 对话回复。`stream: true` 开启 SSE 流。 |
| `POST /audio/speech` | JSON `model`、`voice`、`input` → 音频字节。 |
| `POST /audio/transcriptions` | multipart 表单 `model` 和音频 `file` → 转写文本。 |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## 发布托管 gizlet

带上有 `publish` 权限的密钥或 `gizlet-publish` 令牌的 Bearer 标头，以及 `X-Gizlet-Client: script`。下表的 `H` 代表 `/gizlets/gizlet.io/{owner}/{slug}`。只有 owner 能发布；绑定 GitHub 仓库和删除 gizlet 要在发布台操作。skill 的 `gizlet-publish.py` 会发这些请求，完整流程和全部错误码见[托管 gizlet：不用 GitHub，从这台电脑发布](/blog/agent-local-publish)。

| 请求 | 用途 |
| --- | --- |
| `POST /hosted/inspect` | 读取以 `{"gizlet_toml":"…"}` 发送的 `gizlet.toml`：`id`、`hosted`、要上传的商店文件和安装包。无需凭据。 |
| `GET /hosted`、`POST /hosted` | 列出自己的托管 gizlet，或用 `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}` 建立一个。 |
| `GET H/builds` | 读取下一版本、正式版和开发版、绑定的仓库，以及每个保留的 build。 |
| `POST H/builds`、`PUT H/blobs/{sha256}/{part}`、`POST H/builds/{build}/submit` | 带 `gizlet_toml`、`files` 和 `packages` 开一个 build，分片上传返回的 `missing` 中的文件，然后提交并轮询 `status_url`。 |
| `POST H/stable`、`PUT H/version` | 用 `{"build":9}` 把保留的开发版发成正式版，或用 `{"version":"0.3.0"}` 调高下一版本。 |

## 处理错误

读取 JSON 中的 `error.code` 和 `error.message`。遇到 `401 unauthorized`，检查 Bearer 标头和密钥是否已撤销。`403 scope` 表示密钥或令牌没有这个请求需要的权限。`403 openrouter_unlinked` 表示需先绑定 OpenRouter 才能使用供应商模型。遇到 `400 bad_request` 或 `bad_mapping` 应修正请求体。`409 missing_blobs` 时，先上传 `error.missing` 中的文件，再提交清单。评论遇到 `429 rate_limited` 请稍后再试。`507 quota_exceeded` 时用 `GET /me/cloud` 查看用量。

依据：[src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts)、[README](https://github.com/gizlet/gizlet/blob/main/README.md#api)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (20, 'agent-user-api-v1', 'zh-TW', 'Gizlet 使用者 API 參考', '匿名查詢遊戲與發行版本。使用個人 API 金鑰讀取帳號身分與 Fame、參與社群、管理按鍵對應與雲端存檔，或呼叫 AI。', 'Agent 可以代表玩家發出哪些請求？以下路徑皆相對於 `https://gizlet.io/api/v1`。路徑中的 `{repo}` 是完整的儲存庫識別字，例如 `github.com/gizlet/overeaten`；託管 gizlet 的則形如 `gizlet.io/idy/rocket-snail`。

## 建立並驗證個人 API 金鑰

登入後開啟「帳號 → 安全性」，依用戶端用途為金鑰命名，再建立金鑰。金鑰只會顯示一次，請立即複製到密鑰管理工具，讓用戶端透過 `GIZLET_API_KEY` 讀取。不再使用時，在同一頁撤銷。[管理個人金鑰](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` 的 `user` 欄位會識別金鑰持有人，`session` 為 `null`。每次請求都會檢查帳號對目標資源的現有權限。編輯可以管理部落格文章，策展人可以管理商店項目，管理員可以管理工作人員角色。授予或收回權限後，現有金鑰的下一次請求就會使用新權限。

管理金鑰、登入方式和刪除帳號需使用登入後的帳號設定。金鑰能做什麼由建立時勾選的權限決定：`account` 用於帳號、Fame、社群、雲端存檔和 AI（有權限設定之前建立的金鑰都有這一項），`publish` 用於下面的託管 gizlet 請求。GitHub gizlet 的版本由儲存庫的 GitHub Actions 透過 OIDC 發布；[託管 gizlet](/blog/agent-local-publish) 用帶 `publish` 權限的金鑰發布，或用 client 為 `gizlet-publish` 的裝置碼登入取得的發布權杖發布，這種權杖只能呼叫下面的託管發布請求。伺服器維運需要專用的管理員權杖。

## 公開目錄、發行版本與社群

以下請求無需 Authorization 標頭。

| 請求 | 用途 |
| --- | --- |
| `GET /featured`、`GET /gizlets` | 瀏覽精選或搜尋。例如 `curl -sS "$api/gizlets?q=puzzle&limit=5"`。用回傳的 `next_cursor` 作為下一頁的 `cursor`。加上 `hosted=1` 才會包含託管 gizlet。 |
| `GET /resolve?url=…`、`GET /links/{id}`、`GET /gizlets/{repo}` | 解析儲存庫網址或短連結、依 ID 查詢短連結、查看商店項目。 |
| `GET /gizlets/{repo}/releases`、`GET /gizlets/{repo}/releases/{tag}` | 列出發行版本，或查看指定版本及其安裝套件。 |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`、`GET /os/releases/latest` | 選擇相容套件或查詢質子 OS 發行版本。兩者都接受 `channel=stable`（預設）或 `channel=dev`。 |
| `POST /updates` | 批次檢查更新。JSON 包含 `target`、`tier` 和 `installed`。最多 200 項，每項含 `repo`、安裝時回傳的 `repository_id`、`id`、`version` 及選填的 `channel`。 |
| `GET /handhelds?status=unpicked`、`GET /developers/github.com/{owner}` | 查詢掌機 ID 和支援狀態，或瀏覽作者的公開作品。 |
| `GET /gizlets/{repo}/comments?cursor=…`、`GET /gizlets/{repo}/history` | 讀取留言與回覆，或最近 30 天的公開活動。 |
| `GET /seasons`、`GET /users/{handle}/card`、`GET /social/contributors/{platform}` | 查看賽季、公開 Fame 卡片（可選 `season`）或 `github`、`x`、`discord` 貢獻榜（`scope=season` 或 `total`）。 |

## 自己的 Fame、社群活動與按鍵

以下請求帶入 Bearer 標頭。有 JSON 內容時使用 `Content-Type: application/json`。

| 請求 | 用途 |
| --- | --- |
| `PUT /me/handle` | 以 `{"handle":"arcade-player"}` 設定公開使用者名稱。如果已有人使用，會回傳 `409 handle_taken`。 |
| `GET /me/devices`、`DELETE /me/devices/{id}` | 列出已登入的裝置，或將指定裝置登出。使用 `PUT /me/device` 回報裝置資訊需要該裝置自己的工作階段。 |
| `GET /me/gizlets`、`PUT` / `DELETE /me/gizlets/{repo}/link` | 查看連結的 GitHub 帳號的作品。對有管理權限的儲存庫，可以用 `{"id":"my-game"}` 設定短連結，或移除短連結。 |
| `GET /me/fame`、`GET /me/fame/history` | 讀取本季卡片，或用 `?season=0` 選擇賽季。歷史紀錄包含最近 30 天的活動，由新到舊，可用 `cursor` 翻頁。 |
| `GET /me/likes`、`PUT` / `DELETE /me/likes/{repo}` | 列出按過讚的作品、按讚或收回。 |
| `GET /me/ratings`、`GET` / `PUT` / `DELETE /me/ratings/{repo}` | 列出自己的評分，讀取、取代（`{"stars":4}`，整數 1–5）或刪除單項評分。 |
| `GET` / `POST /me/comments/{repo}`、`DELETE /me/comments/{id}` | 列出自己在作品下的留言 ID，發表 `{"body":"很好玩！"}`（回覆時附數字 `parent_id`），或刪除自己的留言。 |
| `GET /me/wants`、`PUT` / `DELETE /me/wants/{handheld}` | 查看、投下或撤回掌機支援票。 |
| `GET` / `PUT` / `DELETE /me/input` | 讀取、取代或重設鍵盤和控制器按鍵對應。PUT 傳送 `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`。`mapping` 為 `null` 表示使用預設值。 |

## 自己的雲端設定檔與存檔

`GET /me/cloud` 回傳帳號的設定檔、用量和配額。向 `POST /me/cloud/profiles` 傳送 `{"name":"Player"}` 建立設定檔。下表的 `P` 代表 `/me/cloud/profiles/{id}`，其中 `id` 取自回傳的設定檔。存取其他帳號的設定檔會得到 `404 not_found`。

| 請求 | 用途 |
| --- | --- |
| `GET P`、`PATCH P`、`DELETE P` | 查看設定檔與歷史紀錄，以 `{"name":"Arcade"}` 重新命名，或連同所有檔案和歷史紀錄一起刪除。 |
| `GET P/revisions`、`GET P/revisions/{revision}` | 列出保留的版本，或以版本編號、`latest` 讀取檔案清單。 |
| `POST P/blobs/missing`、`PUT P/blobs/{sha256}`、`GET P/blobs/{sha256}` | 用 `{"sha256":[...]}` 查詢缺少的檔案（最多 1000 個小寫 SHA-256 摘要），附上 `Content-Length` 上傳缺少的原始位元組，或下載檔案（支援 `Range`）。 |
| `POST P/revisions` | 附上 `Content-Length` 提交完整檔案清單。傳送 `base_revision`（新設定檔為 0）及 `files`，每項含 `path`、`size`、`sha256`。遇到 `409 conflict`，先讀取最新版本，合併變更再提交。 |
| `POST P/revisions/{revision}/restore`、`GET P/files?path=…&revision=…` | 以 `{"base_revision":3}` 將保留的版本還原為最新版，或依路徑下載檔案（`revision` 預設取最新版）。 |

## 用 Gizlet 金鑰呼叫 AI

在「帳號 → 個人資料」中連結 OpenRouter。用 `GET /me/openrouter` 查詢 `connected_at`，未連結時為 `null`。付費推論會從連結的 OpenRouter 帳號扣款。以下範例直接呼叫 `gizlet/test`，無需連結也能免費取得固定回覆。[AI 請求格式](/api/v1/ai/openapi.json)

| 請求 | 輸入與輸出 |
| --- | --- |
| `GET /models`、`GET /audio/voices?model=…` | 列出模型 ID 和類型，或查詢語音合成模型的聲音 ID。 |
| `POST /chat/completions` | JSON `model`、`messages` → 對話回覆。`stream: true` 開啟 SSE 串流。 |
| `POST /audio/speech` | JSON `model`、`voice`、`input` → 音訊位元組。 |
| `POST /audio/transcriptions` | multipart 表單中的 `model` 和音訊 `file` → 逐字稿。 |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## 發布託管 gizlet

帶上有 `publish` 權限的金鑰或 `gizlet-publish` 權杖的 Bearer 標頭，以及 `X-Gizlet-Client: script`。下表的 `H` 代表 `/gizlets/gizlet.io/{owner}/{slug}`。只有 owner 能發布；綁定 GitHub 儲存庫和刪除 gizlet 要在發布台操作。skill 的 `gizlet-publish.py` 會發出這些請求，完整流程和全部錯誤碼見[託管 gizlet：不用 GitHub，從這台電腦發布](/blog/agent-local-publish)。

| 請求 | 用途 |
| --- | --- |
| `POST /hosted/inspect` | 讀取以 `{"gizlet_toml":"…"}` 傳送的 `gizlet.toml`：`id`、`hosted`、要上傳的商店檔案和安裝套件。無需憑證。 |
| `GET /hosted`、`POST /hosted` | 列出自己的託管 gizlet，或用 `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}` 建立一個。 |
| `GET H/builds` | 讀取下一版本、正式版和開發版、綁定的儲存庫，以及每個保留的 build。 |
| `POST H/builds`、`PUT H/blobs/{sha256}/{part}`、`POST H/builds/{build}/submit` | 帶 `gizlet_toml`、`files` 和 `packages` 開一個 build，分片上傳回傳的 `missing` 中的檔案，然後提交並輪詢 `status_url`。 |
| `POST H/stable`、`PUT H/version` | 用 `{"build":9}` 把保留的開發版發成正式版，或用 `{"version":"0.3.0"}` 調高下一版本。 |

## 處理錯誤

讀取 JSON 中的 `error.code` 與 `error.message`。遇到 `401 unauthorized`，檢查 Bearer 標頭及金鑰是否已撤銷。`403 scope` 表示金鑰或權杖沒有這個請求需要的權限。`403 openrouter_unlinked` 表示需先連結 OpenRouter 才能使用供應商模型。遇到 `400 bad_request` 或 `bad_mapping` 請修正請求內容。遇到 `409 missing_blobs`，先上傳 `error.missing` 中的檔案，再提交清單。留言時若收到 `429 rate_limited`，請稍後再試。遇到 `507 quota_exceeded`，可用 `GET /me/cloud` 查看用量。

依據：[src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts)、[README](https://github.com/gizlet/gizlet/blob/main/README.md#api)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (21, 'agent-local-publish-v1', 'ja', 'ホスト型 gizlet：GitHub なしでこのコンピュータから公開する', 'AI エージェント向け：公開の経路をユーザーに尋ね、gizlet-publish.py で gizlet.io にホスト型 gizlet を作り、開発版ビルドのアップロードと安定版の公開を行います。バージョンの規則、サインイン、ミラー、リポジトリの紐付け、API とエラーコードもまとめます。', 'GitHub を使わずに、エージェントはどうやって gizlet を公開するのでしょうか。ユーザーのコンピュータでパッケージをビルドし、[Gizlet skill](https://github.com/gizlet/skill) の `gizlet-publish.py` で gizlet.io にアップロードして、**ホスト型 gizlet** にします。バージョン番号は gizlet.io が管理します。skill の `references/release-local.md` もエージェントに同じ手順を示しています。

## まず経路を尋ねる

gizlet は 2 つの経路のどちらかで Store に届き、最初に選んだ経路を使い続けます。Store がその経路で `id` を登録するためです。どちらの経路も Store のチャンネル、チェック、ダウンロード、ミラー、Web プレイヤー、インストールリンクを共有します。最初の公開の前にプロジェクトを確認します。

| プロジェクトにあるもの | 経路 |
| --- | --- |
| `gizlet.toml` のトップレベルの `hosted = "gizlet.io/<owner>/<slug>"` | このコンピュータから公開（このページ） |
| `.github/workflows/` 内で `gizlet/.github/.github/workflows/store-channels.yml` を呼ぶワークフロー | GitHub で公開（[Gizlet Store へ公開する](/blog/publish-to-store)） |
| どちらもない | 未選択：ユーザーに尋ねる |

`hosted-build.yml` を呼ぶワークフローはホスト型 gizlet のものです。どちらもないときは、ユーザーの言語で一度だけ、経路ごとに一文で尋ねます。

- **このコンピュータから公開：** Gizlet アカウントだけで公開できます。ここでアプリをパッケージにして各ビルドを gizlet.io にアップロードし、指示があればそれを安定版として公開します。
- **GitHub で公開：** コードを GitHub に置き、`main` へのプッシュごとに開発版、タグで安定版が自動公開されます。GitHub アカウントが必要です。

ユーザーに GitHub アカウントがないときや、`bash scripts/github-ready.sh` が通らないときは、このコンピュータからの公開を勧めます。選んだ経路は二度と尋ねません。`create` が `gizlet.toml` の `hosted` として記録し、それまでは確認済みの目標と一緒に `README.md` か `AGENTS.md` に残します。

## ホスト型 gizlet とアドレス

ホスト型 gizlet のキーは `gizlet.io/<owner>/<slug>` で、例えば `gizlet.io/idy/rocket-snail` です。`<owner>` は作成したアカウントのハンドルです。`<slug>` は GitHub のリポジトリ名の規則に従い（英数字、`.`、`-`、`_` の 1〜100 文字）、小文字で保存されます。どちらも後から変わらず、公開できるのは owner だけです。

| 用途 | 形式 |
| --- | --- |
| キー：`gizlet.toml` の `hosted`、API の `{repo}` | `gizlet.io/<owner>/<slug>` |
| ページと共有リンク | `https://gizlet.io/<owner>/<slug>`、または `upload` が表示する短縮リンク |
| Web プレイヤー | `https://gizlet.io/play/gizlet.io/<owner>/<slug>` |
| API | `https://gizlet.io/api/v1/gizlets/gizlet.io/<owner>/<slug>/…` |

作成するには、ハンドルがあり、メールアドレスを確認済みか、GitHub、X、Discord のいずれかのサインインを連携したアカウントが必要です。1 アカウントにつき最大 20 個です。`gizlet.toml` の `id` は、GitHub かホスト型かを問わず他の gizlet と重複してはならず、後から変更できません。携帯機は Gizlet OS を最新のリリースに更新するとホスト型 gizlet をインストールでき、新しい macOS・Windows ランチャーと Web プレイヤーも対応しています。

## バージョン

gizlet.io はホスト型 gizlet ごとに次のバージョン（`X.Y.Z`）とビルド番号を管理し、アップロードされたファイルの `version` をすべて書き換えます。`gizlet-publish.py` はコマンドを実行するたびに次のバージョンを `gizlet.toml` に書き戻すので、手で編集しないでください。

| 操作 | 結果 |
| --- | --- |
| アップロード | ビルド N。タグは `v<次のバージョン>-dev.N` で、チェックに通ると dev チャンネルに入ります。次のバージョンは変わりません。 |
| 安定版の公開 | 保持されている次のバージョンの開発版ビルドが、manifest のバージョン以外はそのまま `v<次のバージョン>` になります。安定版の準備ができると、次のバージョンはパッチが 1 つ上がります（`0.2.0` から `0.2.1`）。 |
| 新しいバージョン | 次のバージョンを上げます（下げられません）。マイナーなら `0.3.0`、メジャーなら `1.0.0` です。 |

Store は最新の安定版 2 つと開発版 2 つを残します。dev チャンネルがインストールするのは最新の開発版だけです。1 つ前のものは予備として残り、最新に問題があるときは予備を安定版として公開できます。

## gizlet-publish.py

スクリプトは Gizlet skill の `skills/gizlet-dev/scripts/gizlet-publish.py` です。Python 3.11 以降だけで動き、ほかに必要なものはありません。`gizlet.toml` のあるプロジェクトディレクトリで実行するか、`--project DIR` を渡します。

| コマンド | 内容 |
| --- | --- |
| `login` | ブラウザでのサインインを始めます。URL とコードを表示してブラウザを開き、ユーザーが **公開を許可** をクリックするまで待ちます。公開専用のトークンを `~/.config/gizlet/publish.json`（モード 0600）、Windows では `%APPDATA%\Gizlet\publish.json` に保存します。 |
| `create SLUG` | `gizlet.toml` の `id`、`name`、`version` から `gizlet.io/<handle>/SLUG` を作り、`hosted = "gizlet.io/<handle>/SLUG"` を `gizlet.toml` に書き込みます。その行をコミットします。 |
| `upload [--dist DIR]` | 各 `[[packages]]` について、manifest の `target` と `tier` で照合した `dist/` 内の最新の `.gzl` を使います。ビルドを開き、gizlet.io にまだないものだけを送って提出し、チェックが終わるまで最大 10 分待ちます。タグ、共有ページ、短縮リンクを表示します。 |
| `stable [--build N]` | 保持されている開発版ビルド（既定は最新）を安定版として公開し、完了を待ちます。 |
| `version X.Y.Z` | 次のバージョンを上げます。 |
| `status` | 次のバージョン、安定版と開発版、紐付けたリポジトリ、保持されている全ビルドと失敗したもののエラーを表示します。ホスト型のプロジェクト外では、アカウントのホスト型 gizlet を一覧表示します。 |
| `logout` | トークンを破棄します。 |

失敗するとサーバーのエラーコードと対処を 1 行で表示し、0 以外で終了します。2 つの環境変数で使うものを変えられます。

- `GIZLET_API_KEY`：`publish` スコープ付きの個人用キー `gzk_…`。CI やほかのスクリプトがトークンの代わりに使います。ユーザーが「アカウント → セキュリティ → API keys」で作成します。リポジトリには入れないでください。
- `GIZLET_SITE`：自動で選ばれるサイトの代わりに使うサイト。例：`https://gizlet.cc`。

## サインイン：ユーザーに「公開を許可」を押してもらうとき

最初の公開のときに `login` を実行し、以後もコマンドが `Not signed in` や `unauthorized` を報告したら再実行します。ユーザーの操作を待つため、バックグラウンドで実行するか、15 分以上のタイムアウトを付けます。表示されたコードはユーザーの言語で伝えます。例：「gizlet.io の認可ページをブラウザで開きました。コードが WDJB-MJHT と表示されていることを確認して、『公開を許可』をクリックしてください。」そのブラウザはユーザーの Gizlet アカウントにサインイン済みである必要があります。アカウントがなければ先に gizlet.io で登録してもらいます。`login` が中断されたら再実行してください。コードが有効な間は同じコードで再開します。ユーザーのパスワードは決して尋ねないでください。

トークンは client `gizlet-publish` のデバイスサインインで発行されます。アカウントのホスト型 gizlet について、ビルドのアップロード、安定版の公開、バージョンの変更だけができ、それ以外は何もできません。90 日使われないと失効し、ユーザーはアカウントのデバイス一覧から取り消せます。

## ビルド、アップロード、安定版の公開

1. Store のページを仕上げ、`check-project.py` が報告するエラーをすべて直します。ホスト型のプロジェクトに Store CI ワークフローは要りません。
2. slug をユーザーと決めます（リポジトリ名など）。`create SLUG` を一度だけ実行し、`gizlet.toml` をコミットします。
3. `./scripts/dev.sh package` で各 `[[packages]]` のパッケージをビルドします。Gizlet OS に加え、README に理由がない限り Windows、macOS、Web も作ります。このコンピュータでビルドできないターゲットは、ビルドできるコンピュータで作って `dist/` にコピーします。
4. `upload` を実行し、表示されたビルド番号、タグ、プラットフォーム、リンクをユーザーに伝えます。
5. ユーザーが安定版を求めたら `stable`、予備のビルドなら `stable --build N` を実行します。`version` で次のバージョンを上げた後は、先に新しいビルドをアップロードします。

```sh
publish="python3 path/to/skill/skills/gizlet-dev/scripts/gizlet-publish.py"
$publish login
$publish create rocket-snail
./scripts/dev.sh package TARGET...
$publish upload
$publish stable    # ユーザーが安定版を求めたとき
```

`upload` と `stable` はチェックを待ち、失敗するとサーバーのエラーを報告します。改めて確認するには `status` を実行するか、リリースとそのチャンネルのインストール応答を読みます（安定版では `channel` を付けません）。

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/releases/v0.1.0-dev.1''
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev''
```

`ready` であること、インストール応答がそのタグを指していることを確かめます。そのうえで共有ページか短縮リンク、Web パッケージがあれば Web プレイヤーのリンクをユーザーに渡し、`status` が示す公開状態も報告します。失敗したビルドは新しいビルドの準備ができるまで一覧に残ります。直してビルドし直し、もう一度アップロードしてください。`upload` は何度実行しても安全で、実行ごとに新しいビルドを開きます（1 日 50 個まで）。

## ミラー

キーはミラー上でも常に `gizlet.io/<owner>/<slug>` で、アドレスは使っているサイトに従います。`gizlet-publish.py` は `GIZLET_SITE` があればそれを、なければ `publish.json` に記録したサイトを使います。初回は gizlet.io に 5 秒間接続を試み、つながらなければ DNS-over-HTTPS で `sites.gizlet.io` の TXT レコードを読んでミラーを選びます。以後、サインインページ、アップロード、表示されるリンクはそのサイトを使います（例：`https://gizlet.cc/idy/rocket-snail`）。一方 `hosted` は `gizlet.io/idy/rocket-snail` のままです。トークンは gizlet.io でもどのミラーでも使えます。

## GitHub リポジトリの紐付け：ユーザーが行う

ホスト型 gizlet は、GitHub リポジトリの Actions から開発版ビルドを受け取ることもできます。リポジトリを紐付けられるのはユーザーだけで、公開コンソールで行います。[gizlet.io/publish](/publish) の「GitHub リポジトリ」タブか、macOS・Windows ランチャーの「公開」ページです。エージェントのトークンや API キーでは `403 browser_required` になるので、ユーザーに依頼してください。ユーザーが連携した GitHub サインインにはリポジトリの admin か maintain 権限が必要です。非公開リポジトリには Gizlet GitHub App が必要で、GitHub の gizlet としてすでに公開しているリポジトリは紐付けられません。

紐付けたら、skill の `assets/hosted-ci.yml` を `.github/workflows/hosted-ci.yml` として追加し、パッケージのジョブをプロジェクトに合わせます。以後、デフォルトブランチへのプッシュごとに `gizlet/.github/.github/workflows/hosted-build.yml@latest` が開発版ビルドをアップロードします（`id-token: write` が必要）。プルリクエストではビルドとテストだけを行います。安定版と新しいバージョンは引き続きこのコンピュータか公開コンソールから出します。`store-ci.yml` や `store-channels.yml` は追加しないでください。

## API クイックリファレンス

`gizlet-publish.py` はこの API を呼び出します。直接呼ぶのはスクリプトが動かないときだけにしてください。パスは `https://gizlet.io/api/v1` からの相対パスで、`H` は `/gizlets/gizlet.io/{owner}/{slug}` を表します。`Authorization: Bearer`（トークンか `gzk_` キー）と `X-Gizlet-Client: script` を付けます。仕様の全体は [docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md) にあります。

| リクエスト | 用途 |
| --- | --- |
| `POST /auth/device/code`、`POST /auth/device/token` | `client_id` `gizlet-publish` でサインイン。`verification_uri_complete` を開き、`access_token` が返るまで `interval` 秒ごとに `device_code` と `grant_type` `urn:ietf:params:oauth:grant-type:device_code` でポーリングします。 |
| `POST /hosted/inspect` | `{"gizlet_toml":"…"}` で送った `gizlet.toml` を読み、`id`、`hosted`、アップロードするストア用ファイル `files`、`packages` を返します。認証は不要です。 |
| `GET /hosted`、`POST /hosted` | アカウントのホスト型 gizlet の一覧、または `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail","version":"0.1.0"}` で作成。 |
| `GET H/builds` | 状態の全体：次のバージョンとビルド番号、安定版と開発版のタグ、紐付けたリポジトリ、共有リンク、保持されている各ビルドの `status` と `role`。 |
| `POST H/builds` | `gizlet_toml`、`files`（`path`、`size`、`sha256`）、`packages`（`target`、`tier`、`size`、`sha256`）でビルドを開きます。`build`、`tag`、`part_size` と不足分の `missing` を返します。 |
| `PUT H/blobs/{sha256}/{part}` | 不足しているファイルの 1〜`parts` 番目の部分を生の本文でアップロード。最後以外の部分はちょうど `part_size` バイトです。 |
| `POST H/builds/{build}/submit` | ビルドをチェックして公開します。`status_url` を `ready` か `failed` になるまでポーリングします。 |
| `POST H/stable` | `{"build":9}`：保持されているその開発版を `v<次のバージョン>` として公開。 |
| `PUT H/version` | `{"version":"0.3.0"}`：次のバージョンを上げる。 |

エラーは `{"error":{"code":"…","message":"…"}}` です。

| コード | ステータス | 対処 |
| --- | --- | --- |
| `unauthorized` | 401 | `login` を再実行するか、`GIZLET_API_KEY` を確認します。 |
| `scope` | 403 | 認証情報に公開の権限がないか、GitHub Actions が安定版やバージョン変更を求めました。公開用トークンか `publish` スコープ付きのキーを使います。 |
| `not_owner` | 403 | gizlet を作成したアカウントだけが公開できます。そのアカウントでサインインします。 |
| `unverified`、`handle_required` | 403 | ユーザーがメールを確認するか GitHub、X、Discord のサインインを連携する、または「アカウント → プロフィール」でハンドルを選びます。 |
| `browser_required` | 403 | 公開コンソールでユーザーだけが行える操作です。 |
| `not_bound` | 403 | GitHub Actions のリポジトリがこの gizlet に紐付いていないか、デフォルトブランチへのプッシュではありません。 |
| `bad_slug`、`bad_id`、`bad_version` | 400 | slug か `gizlet.toml` の `id` を直すか、`X.Y.Z` 形式のバージョンを使います。 |
| `not_found` | 404 | アカウントにそのホスト型 gizlet がありません。`hosted` を確認するか `status` を実行します。 |
| `exists`、`id_taken`、`too_many_gizlets` | 409 | その slug はすでにあります。その `id` は別の gizlet が使っているので変えます。アカウントの上限 20 個に達しています。 |
| `bad_toml`、`id_mismatch`、`hosted_mismatch` | 422 | `gizlet.toml` を直します。形式が不正、`id` がこの gizlet のものでない、または `hosted` がキーと一致しません。 |
| `missing_package`、`extra_package`、`missing_file`、`extra_file`、`bad_file` | 422 | 宣言したパッケージをすべてビルドし、`gizlet.toml` が指定するファイルだけを送ります。サイズや sha256 が合わなければビルドし直します。 |
| `bad_part`、`unknown_blob`、`incomplete` | 400、404、409 | `upload` を再実行します。 |
| `build_expired` | 410 | 24 時間以内に提出されませんでした。もう一度アップロードします。 |
| `too_many_builds` | 429 | 1 日 50 ビルドまでです。翌日に再実行します。 |
| `not_promotable` | 409 | 保持されていて準備ができた次のバージョンの開発版を選ぶ（`status`）か、新しいビルドをアップロードします。 |
| `stable_in_progress` | 409 | チェック中の安定版が終わるのを待ちます。 |
| `version_not_higher` | 409 | 次のバージョンより大きいバージョンを指定します。 |

出典：[docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)、[release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md)、[gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (21, 'agent-local-publish-v1', 'zh-CN', '托管 gizlet：不用 GitHub，从这台电脑发布', '写给 AI agent：先问用户走哪条发布路线，再用 gizlet-publish.py 在 gizlet.io 上建立托管 gizlet、上传开发版 build、发布正式版。另有版本规则、登录、镜像、绑定仓库，以及 API 和错误码。', '不用 GitHub，agent 怎么发布 gizlet？在用户的电脑上打包，再用 [Gizlet skill](https://github.com/gizlet/skill) 里的 `gizlet-publish.py` 把包上传到 gizlet.io，成为一个**托管 gizlet**。版本号由 gizlet.io 维护。skill 的 `references/release-local.md` 给 agent 的说明与本文一致。

## 先问路线

gizlet 通过两条路线之一进入 Store，并且一直走开始时的那条，因为 Store 在那条路线上登记它的 `id`。两条路线共用 Store 的通道、检查、下载、镜像、网页播放器和安装链接。第一次发布前，先看项目：

| 项目里有 | 路线 |
| --- | --- |
| `gizlet.toml` 顶层的 `hosted = "gizlet.io/<owner>/<slug>"` | 从这台电脑发布，见本文 |
| `.github/workflows/` 里调用 `gizlet/.github/.github/workflows/store-channels.yml` 的工作流 | 用 GitHub 发布，见[发布到 Gizlet Store](/blog/publish-to-store) |
| 都没有 | 还没选：问用户 |

调用 `hosted-build.yml` 的工作流属于托管 gizlet。项目两样都没有时，用用户的语言问一次，每条路线一句话：

- **从这台电脑直接发布：** 只需要 Gizlet 账号；我在本机打包，把每个 build 上传到 gizlet.io，你说发正式版时再把它发成正式版。
- **用 GitHub 发布：** 代码放在 GitHub 上，每次推到 `main` 自动出开发版，打 tag 出正式版；需要 GitHub 账号。

用户没有 GitHub 账号，或 `bash scripts/github-ready.sh` 没有通过时，推荐从这台电脑发布。选定后不再问：`create` 会把选择写成 `gizlet.toml` 的 `hosted`；在那之前，把选择和确认过的目标一起记在 `README.md` 或 `AGENTS.md` 里。

## 托管 gizlet 与地址

托管 gizlet 的 key 是 `gizlet.io/<owner>/<slug>`，例如 `gizlet.io/idy/rocket-snail`。`<owner>` 是建立它的账号的 handle；`<slug>` 遵循 GitHub 仓库名规则（1 到 100 个字母、数字、`.`、`-` 或 `_`），存成小写。两者都不会再变，只有 owner 能发布这个 gizlet。

| 用途 | 形式 |
| --- | --- |
| key：`gizlet.toml` 的 `hosted`、API 的 `{repo}` | `gizlet.io/<owner>/<slug>` |
| 页面和分享链接 | `https://gizlet.io/<owner>/<slug>`，或 `upload` 打印的短链 |
| 网页播放器 | `https://gizlet.io/play/gizlet.io/<owner>/<slug>` |
| API | `https://gizlet.io/api/v1/gizlets/gizlet.io/<owner>/<slug>/…` |

建立托管 gizlet 的账号要有 handle，并且已验证邮箱，或绑定了 GitHub、X 或 Discord 登录。每个账号最多 20 个。`gizlet.toml` 的 `id` 不能和任何其他 gizlet（GitHub 的或托管的）重复，之后也不能改。掌机把质子 OS 更新到最新版本后就能安装托管 gizlet，新的 macOS 和 Windows 启动器以及网页播放器也都支持。

## 版本

gizlet.io 为每个托管 gizlet 记下一版本（`X.Y.Z`）和 build 计数，上传的文件里的 `version` 一律被改写。`gizlet-publish.py` 每次运行后都把下一版本写回 `gizlet.toml`，不要手动改。

| 动作 | 结果 |
| --- | --- |
| 上传 | build N，tag 为 `v<下一版本>-dev.N`，检查通过后进入 dev 通道。下一版本不变。 |
| 发布正式版 | 一个保留着的、属于下一版本的开发版 build 原样成为 `v<下一版本>`，只改 manifest 里的版本号。正式版就绪后，下一版本自动 +1 patch：`0.2.0` 变成 `0.2.1`。 |
| 新版本 | 下一版本只能往上调：minor 用 `0.3.0`，major 用 `1.0.0`。 |

Store 保留最新的 2 个正式版和 2 个开发版。dev 通道只装最新的开发版；上一个留作备用，最新的有问题时，仍可以把备用的发成正式版。

## gizlet-publish.py

脚本是 Gizlet skill 里的 `skills/gizlet-dev/scripts/gizlet-publish.py`，只需要 Python 3.11 或更新版本，不依赖别的东西。在项目目录（有 `gizlet.toml` 的那个）里运行，或者传 `--project DIR`。

| 命令 | 作用 |
| --- | --- |
| `login` | 开始浏览器授权：打印网址和代码，打开浏览器，等用户点 **允许发布**。把只能发布的令牌存进 `~/.config/gizlet/publish.json`（权限 0600），Windows 上是 `%APPDATA%\Gizlet\publish.json`。 |
| `create SLUG` | 按 `gizlet.toml` 的 `id`、`name` 和 `version` 建立 `gizlet.io/<handle>/SLUG`，并把 `hosted = "gizlet.io/<handle>/SLUG"` 写进 `gizlet.toml`。提交这一行。 |
| `upload [--dist DIR]` | 按 manifest 里的 `target` 和 `tier`，为每个 `[[packages]]` 取 `dist/` 里最新的 `.gzl`。开 build，只上传 gizlet.io 还没有的内容，提交，最多等 10 分钟直到检查完成。打印 tag、分享页和短链。 |
| `stable [--build N]` | 把一个保留着的开发版 build（默认最新的）发成正式版，并等它就绪。 |
| `version X.Y.Z` | 调高下一版本。 |
| `status` | 显示下一版本、正式版和开发版、绑定的仓库，以及每个保留的 build 和失败原因。不在托管项目里时，列出账号的托管 gizlet。 |
| `logout` | 删除令牌。 |

失败时打印一行，含服务器的错误码和处理办法，并以非零状态退出。两个环境变量可以改变它用的东西：

- `GIZLET_API_KEY`：带 `publish` 权限的个人密钥 `gzk_…`，代替令牌，供 CI 和其他脚本使用。用户在「账号 → 安全 → API keys」创建。不要放进仓库。
- `GIZLET_SITE`：要用的站点，例如 `https://gizlet.cc`，代替自动选择的站点。

## 登录：什么时候请用户点「允许发布」

第一次发布时运行 `login`；之后哪个命令报 `Not signed in` 或 `unauthorized`，就再运行一次。它要等用户操作，所以放到后台运行，或者给至少 15 分钟的超时。用用户的语言转告它打印的代码，例如：“我已经在浏览器里打开了 gizlet.io 的授权页。请确认页面上的代码是 WDJB-MJHT，然后点「允许发布」。”这个浏览器要已经登录用户的 Gizlet 账号；没有账号的用户先在 gizlet.io 注册。`login` 被中断时再运行一次，代码有效期内会接着用同一个代码。绝不要问用户密码。

令牌来自 client 为 `gizlet-publish` 的设备码登录。它只能为账号的托管 gizlet 上传 build、发布正式版和修改版本号，别的都不能做。90 天不用自动失效，用户也可以在账号的设备列表里撤销。

## 打包、上传、发布正式版

1. 完善 Store 页面，修完 `check-project.py` 报告的所有错误。托管项目不需要 Store CI 工作流。
2. 和用户商定 slug，例如仓库名。运行一次 `create SLUG`，然后提交 `gizlet.toml`。
3. 用 `./scripts/dev.sh package` 为每个 `[[packages]]` 打包：质子 OS，以及 Windows、macOS 和网页，除非 README 说明了不提供的原因。这台电脑打不了的目标，在能打的电脑上打好，再拷进 `dist/`。
4. 运行 `upload`，把它打印的 build 号、tag、平台和链接告诉用户。
5. 用户要发正式版时运行 `stable`；要发备用的 build，用 `stable --build N`。用 `version` 调高下一版本之后，要先上传新的 build。

```sh
publish="python3 path/to/skill/skills/gizlet-dev/scripts/gizlet-publish.py"
$publish login
$publish create rocket-snail
./scripts/dev.sh package TARGET...
$publish upload
$publish stable    # 用户要发正式版时
```

`upload` 和 `stable` 会等检查结束，失败时报告服务器的错误。要再确认一次，运行 `status`，或者读取这个版本和对应通道的安装答复（正式版不带 `channel`）：

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/releases/v0.1.0-dev.1''
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev''
```

要求状态是 `ready`，安装答复指向这个 tag。然后把分享页或短链给用户，有网页包时再给网页播放器的链接，并报告 `status` 显示的可见性。失败的 build 会一直列出，直到有更新的 build 就绪：修好、重新打包、再上传。`upload` 可以放心重跑；每次运行开一个新 build，每天最多 50 个。

## 镜像

key 永远是 `gizlet.io/<owner>/<slug>`，在镜像上也一样；访问地址跟着当前使用的站点走。`gizlet-publish.py` 设了 `GIZLET_SITE` 就用它，否则用 `publish.json` 里记下的站点。第一次运行时先连 gizlet.io（5 秒超时），连不上就经 DNS-over-HTTPS 读 `sites.gizlet.io` 的 TXT 记录，选一个镜像。之后授权页、上传和打印的链接都用这个站点，例如 `https://gizlet.cc/idy/rocket-snail`，而 `hosted` 仍是 `gizlet.io/idy/rocket-snail`。令牌在 gizlet.io 和每个镜像上都能用。

## 绑定 GitHub 仓库：由用户操作

托管 gizlet 还可以接收一个 GitHub 仓库的 Actions 上传的开发版 build。只有用户能在发布台里绑定仓库：[gizlet.io/publish](/publish) 的「GitHub 仓库」页，或 macOS、Windows 启动器的「发布」页。agent 的令牌和 API key 会得到 `403 browser_required`，所以请用户来做。用户绑定的 GitHub 登录要对仓库有 admin 或 maintain 权限；私有仓库要装 Gizlet GitHub App；已经作为 GitHub gizlet 发布的仓库不能绑定。

绑定后，把 skill 的 `assets/hosted-ci.yml` 加为 `.github/workflows/hosted-ci.yml`，按项目调整其中的打包 job。之后每次推到默认分支，都会经 `gizlet/.github/.github/workflows/hosted-build.yml@latest` 上传一个开发版 build（需要 `id-token: write`）；PR 只构建和测试。正式版和新版本仍然从这台电脑或发布台发出。不要再加 `store-ci.yml` 或 `store-channels.yml`。

## API 速查

`gizlet-publish.py` 调用的就是这套 API；只有脚本跑不了时才直接调用。路径相对于 `https://gizlet.io/api/v1`，`H` 代表 `/gizlets/gizlet.io/{owner}/{slug}`。请求带 `Authorization: Bearer`（令牌或 `gzk_` 密钥）和 `X-Gizlet-Client: script`。完整约定见 [docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)。

| 请求 | 用途 |
| --- | --- |
| `POST /auth/device/code`、`POST /auth/device/token` | 用 `client_id` `gizlet-publish` 登录：打开 `verification_uri_complete`，然后每隔 `interval` 秒带上 `device_code` 和 `grant_type` `urn:ietf:params:oauth:grant-type:device_code` 轮询，直到拿到 `access_token`。 |
| `POST /hosted/inspect` | 读取以 `{"gizlet_toml":"…"}` 发送的 `gizlet.toml`：它的 `id`、`hosted`、要上传的商店文件 `files` 和 `packages`。无需凭据。 |
| `GET /hosted`、`POST /hosted` | 列出账号的托管 gizlet，或用 `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail","version":"0.1.0"}` 建立一个。 |
| `GET H/builds` | 全部状态：下一版本和 build 号、正式版和开发版 tag、绑定的仓库、分享链接，以及每个保留的 build 的 `status` 和 `role`。 |
| `POST H/builds` | 带 `gizlet_toml`、`files`（`path`、`size`、`sha256`）和 `packages`（`target`、`tier`、`size`、`sha256`）开一个 build。返回 `build`、`tag`、`part_size` 和缺少的文件 `missing`。 |
| `PUT H/blobs/{sha256}/{part}` | 以原始请求体上传缺少的文件的第 1 到 `parts` 片；除最后一片外，每片正好 `part_size` 字节。 |
| `POST H/builds/{build}/submit` | 检查并发布这个 build。轮询 `status_url`，直到 `ready` 或 `failed`。 |
| `POST H/stable` | `{"build":9}`：把这个保留着的开发版发成 `v<下一版本>`。 |
| `PUT H/version` | `{"version":"0.3.0"}`：调高下一版本。 |

错误格式是 `{"error":{"code":"…","message":"…"}}`。

| 错误码 | 状态 | 处理 |
| --- | --- | --- |
| `unauthorized` | 401 | 重新运行 `login`，或检查 `GIZLET_API_KEY`。 |
| `scope` | 403 | 凭据没有发布权限，或 GitHub Actions 想发正式版、改版本：改用发布令牌或带 `publish` 权限的密钥。 |
| `not_owner` | 403 | 只有建立这个 gizlet 的账号能发布它：用那个账号登录。 |
| `unverified`、`handle_required` | 403 | 用户要验证邮箱或绑定 GitHub、X、Discord 登录，或在「账号 → 资料」选一个 handle。 |
| `browser_required` | 403 | 只有用户能在发布台里做这件事。 |
| `not_bound` | 403 | GitHub Actions 所在的仓库没有绑定这个 gizlet，或者不是默认分支上的 push。 |
| `bad_slug`、`bad_id`、`bad_version` | 400 | 修正 slug 或 `gizlet.toml` 的 `id`，或使用纯 `X.Y.Z` 版本号。 |
| `not_found` | 404 | 账号下没有这个托管 gizlet：检查 `hosted`，或运行 `status`。 |
| `exists`、`id_taken`、`too_many_gizlets` | 409 | 账号已有这个 slug；别的 gizlet 已经用了这个 `id`，换一个；账号已有 20 个。 |
| `bad_toml`、`id_mismatch`、`hosted_mismatch` | 422 | 修正 `gizlet.toml`：格式无效、`id` 不是这个 gizlet 的，或 `hosted` 不是它的 key。 |
| `missing_package`、`extra_package`、`missing_file`、`extra_file`、`bad_file` | 422 | 打齐声明的每个包，只发送 `gizlet.toml` 列出的文件；大小或 sha256 不对时重新打包。 |
| `bad_part`、`unknown_blob`、`incomplete` | 400、404、409 | 重新运行 `upload`。 |
| `build_expired` | 410 | build 开了 24 小时没有提交：重新上传。 |
| `too_many_builds` | 429 | 一天最多 50 个 build：明天再试。 |
| `not_promotable` | 409 | 选一个保留着、已就绪、属于下一版本的开发版（见 `status`），或者上传新的 build。 |
| `stable_in_progress` | 409 | 等正在检查的正式版完成。 |
| `version_not_higher` | 409 | 新版本必须高于下一版本。 |

依据：[docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)、[release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md)、[gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py)。');
    INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      VALUES (21, 'agent-local-publish-v1', 'zh-TW', '託管 gizlet：不用 GitHub，從這台電腦發布', '寫給 AI agent：先問使用者走哪條發布路線，再用 gizlet-publish.py 在 gizlet.io 上建立託管 gizlet、上傳開發版 build、發布正式版。另有版本規則、登入、鏡像、綁定儲存庫，以及 API 和錯誤碼。', '不用 GitHub，agent 要怎麼發布 gizlet？在使用者的電腦上打包，再用 [Gizlet skill](https://github.com/gizlet/skill) 裡的 `gizlet-publish.py` 把套件上傳到 gizlet.io，成為一個**託管 gizlet**。版本號由 gizlet.io 維護。skill 的 `references/release-local.md` 給 agent 的說明與本文一致。

## 先問路線

gizlet 透過兩條路線之一進入 Store，並且一直走開始時的那條，因為 Store 在那條路線上登記它的 `id`。兩條路線共用 Store 的通道、檢查、下載、鏡像、網頁播放器和安裝連結。第一次發布前，先看專案：

| 專案裡有 | 路線 |
| --- | --- |
| `gizlet.toml` 頂層的 `hosted = "gizlet.io/<owner>/<slug>"` | 從這台電腦發布，見本文 |
| `.github/workflows/` 裡呼叫 `gizlet/.github/.github/workflows/store-channels.yml` 的工作流程 | 用 GitHub 發布，見[發佈到 Gizlet Store](/blog/publish-to-store) |
| 都沒有 | 還沒選：問使用者 |

呼叫 `hosted-build.yml` 的工作流程屬於託管 gizlet。專案兩樣都沒有時，用使用者的語言問一次，每條路線一句話：

- **從這台電腦直接發布：** 只需要 Gizlet 帳號；我在本機打包，把每個 build 上傳到 gizlet.io，你說發正式版時再把它發成正式版。
- **用 GitHub 發布：** 程式碼放在 GitHub 上，每次推送到 `main` 自動出開發版，打 tag 出正式版；需要 GitHub 帳號。

使用者沒有 GitHub 帳號，或 `bash scripts/github-ready.sh` 沒有通過時，推薦從這台電腦發布。選定後不再問：`create` 會把選擇寫成 `gizlet.toml` 的 `hosted`；在那之前，把選擇和確認過的目標一起記在 `README.md` 或 `AGENTS.md` 裡。

## 託管 gizlet 與網址

託管 gizlet 的 key 是 `gizlet.io/<owner>/<slug>`，例如 `gizlet.io/idy/rocket-snail`。`<owner>` 是建立它的帳號的 handle；`<slug>` 遵循 GitHub 儲存庫名稱規則（1 到 100 個字母、數字、`.`、`-` 或 `_`），存成小寫。兩者都不會再變，只有 owner 能發布這個 gizlet。

| 用途 | 形式 |
| --- | --- |
| key：`gizlet.toml` 的 `hosted`、API 的 `{repo}` | `gizlet.io/<owner>/<slug>` |
| 頁面和分享連結 | `https://gizlet.io/<owner>/<slug>`，或 `upload` 印出的短連結 |
| 網頁播放器 | `https://gizlet.io/play/gizlet.io/<owner>/<slug>` |
| API | `https://gizlet.io/api/v1/gizlets/gizlet.io/<owner>/<slug>/…` |

建立託管 gizlet 的帳號要有 handle，並且已驗證電子郵件，或連結了 GitHub、X 或 Discord 登入。每個帳號最多 20 個。`gizlet.toml` 的 `id` 不能和任何其他 gizlet（GitHub 的或託管的）重複，之後也不能改。掌機把質子 OS 更新到最新版本後就能安裝託管 gizlet，新的 macOS 和 Windows 啟動器以及網頁播放器也都支援。

## 版本

gizlet.io 為每個託管 gizlet 記錄下一版本（`X.Y.Z`）和 build 計數，上傳檔案裡的 `version` 一律會被改寫。`gizlet-publish.py` 每次執行後都把下一版本寫回 `gizlet.toml`，不要手動修改。

| 動作 | 結果 |
| --- | --- |
| 上傳 | build N，tag 為 `v<下一版本>-dev.N`，檢查通過後進入 dev 通道。下一版本不變。 |
| 發布正式版 | 一個保留著、屬於下一版本的開發版 build 原樣成為 `v<下一版本>`，只改 manifest 裡的版本號。正式版就緒後，下一版本自動 +1 patch：`0.2.0` 變成 `0.2.1`。 |
| 新版本 | 下一版本只能往上調：minor 用 `0.3.0`，major 用 `1.0.0`。 |

Store 保留最新的 2 個正式版和 2 個開發版。dev 通道只安裝最新的開發版；上一個留作備用，最新的有問題時，仍可以把備用的發成正式版。

## gizlet-publish.py

腳本是 Gizlet skill 裡的 `skills/gizlet-dev/scripts/gizlet-publish.py`，只需要 Python 3.11 或更新版本，不依賴其他東西。在專案目錄（有 `gizlet.toml` 的那個）裡執行，或者傳入 `--project DIR`。

| 指令 | 作用 |
| --- | --- |
| `login` | 開始瀏覽器授權：印出網址和代碼，開啟瀏覽器，等使用者點 **允許發布**。把只能發布的權杖存進 `~/.config/gizlet/publish.json`（權限 0600），Windows 上是 `%APPDATA%\Gizlet\publish.json`。 |
| `create SLUG` | 依 `gizlet.toml` 的 `id`、`name` 和 `version` 建立 `gizlet.io/<handle>/SLUG`，並把 `hosted = "gizlet.io/<handle>/SLUG"` 寫進 `gizlet.toml`。提交這一行。 |
| `upload [--dist DIR]` | 依 manifest 裡的 `target` 和 `tier`，為每個 `[[packages]]` 取 `dist/` 裡最新的 `.gzl`。開 build，只上傳 gizlet.io 還沒有的內容，提交，最多等 10 分鐘直到檢查完成。印出 tag、分享頁和短連結。 |
| `stable [--build N]` | 把一個保留著的開發版 build（預設最新的）發成正式版，並等它就緒。 |
| `version X.Y.Z` | 調高下一版本。 |
| `status` | 顯示下一版本、正式版和開發版、綁定的儲存庫，以及每個保留的 build 和失敗原因。不在託管專案裡時，列出帳號的託管 gizlet。 |
| `logout` | 刪除權杖。 |

失敗時印出一行，含伺服器的錯誤碼和處理方式，並以非零狀態結束。兩個環境變數可以改變它使用的東西：

- `GIZLET_API_KEY`：帶 `publish` 權限的個人金鑰 `gzk_…`，取代權杖，供 CI 和其他腳本使用。使用者在「帳號 → 安全性 → API keys」建立。不要放進儲存庫。
- `GIZLET_SITE`：要使用的站點，例如 `https://gizlet.cc`，取代自動選擇的站點。

## 登入：什麼時候請使用者點「允許發布」

第一次發布時執行 `login`；之後哪個指令回報 `Not signed in` 或 `unauthorized`，就再執行一次。它要等使用者操作，所以放到背景執行，或者給至少 15 分鐘的逾時。用使用者的語言轉告它印出的代碼，例如：「我已經在瀏覽器裡開啟了 gizlet.io 的授權頁。請確認頁面上的代碼是 WDJB-MJHT，然後點『允許發布』。」這個瀏覽器要已經登入使用者的 Gizlet 帳號；沒有帳號的使用者先在 gizlet.io 註冊。`login` 中斷時再執行一次，代碼有效期內會沿用同一個代碼。絕對不要問使用者密碼。

權杖來自 client 為 `gizlet-publish` 的裝置碼登入。它只能為帳號的託管 gizlet 上傳 build、發布正式版和修改版本號，其他都不能做。90 天未使用會自動失效，使用者也可以在帳號的裝置列表裡撤銷。

## 打包、上傳、發布正式版

1. 完善 Store 頁面，修完 `check-project.py` 回報的所有錯誤。託管專案不需要 Store CI 工作流程。
2. 和使用者商定 slug，例如儲存庫名稱。執行一次 `create SLUG`，然後提交 `gizlet.toml`。
3. 用 `./scripts/dev.sh package` 為每個 `[[packages]]` 打包：質子 OS，以及 Windows、macOS 和網頁，除非 README 說明了不提供的原因。這台電腦打不了的目標，在能打的電腦上打好，再複製到 `dist/`。
4. 執行 `upload`，把它印出的 build 編號、tag、平台和連結告訴使用者。
5. 使用者要發正式版時執行 `stable`；要發備用的 build，用 `stable --build N`。用 `version` 調高下一版本之後，要先上傳新的 build。

```sh
publish="python3 path/to/skill/skills/gizlet-dev/scripts/gizlet-publish.py"
$publish login
$publish create rocket-snail
./scripts/dev.sh package TARGET...
$publish upload
$publish stable    # 使用者要發正式版時
```

`upload` 和 `stable` 會等檢查結束，失敗時回報伺服器的錯誤。要再確認一次，執行 `status`，或者讀取這個版本和對應通道的安裝回應（正式版不帶 `channel`）：

```sh
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/releases/v0.1.0-dev.1''
curl -fsS ''https://gizlet.io/api/v1/gizlets/gizlet.io/OWNER/SLUG/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev''
```

要求狀態是 `ready`，安裝回應指向這個 tag。然後把分享頁或短連結給使用者，有網頁套件時再給網頁播放器的連結，並回報 `status` 顯示的可見性。失敗的 build 會一直列出，直到有更新的 build 就緒：修好、重新打包、再上傳。`upload` 可以放心重跑；每次執行開一個新 build，每天最多 50 個。

## 鏡像

key 永遠是 `gizlet.io/<owner>/<slug>`，在鏡像上也一樣；存取網址跟著目前使用的站點走。`gizlet-publish.py` 設了 `GIZLET_SITE` 就用它，否則用 `publish.json` 裡記下的站點。第一次執行時先連 gizlet.io（5 秒逾時），連不上就經 DNS-over-HTTPS 讀取 `sites.gizlet.io` 的 TXT 記錄，選一個鏡像。之後授權頁、上傳和印出的連結都用這個站點，例如 `https://gizlet.cc/idy/rocket-snail`，而 `hosted` 仍是 `gizlet.io/idy/rocket-snail`。權杖在 gizlet.io 和每個鏡像上都能用。

## 綁定 GitHub 儲存庫：由使用者操作

託管 gizlet 還可以接收一個 GitHub 儲存庫的 Actions 上傳的開發版 build。只有使用者能在發布台裡綁定儲存庫：[gizlet.io/publish](/publish) 的「GitHub 儲存庫」頁，或 macOS、Windows 啟動器的「發佈」頁。agent 的權杖和 API key 會得到 `403 browser_required`，所以請使用者來做。使用者連結的 GitHub 登入要對儲存庫有 admin 或 maintain 權限；私人儲存庫要安裝 Gizlet GitHub App；已經作為 GitHub gizlet 發布的儲存庫不能綁定。

綁定後，把 skill 的 `assets/hosted-ci.yml` 加為 `.github/workflows/hosted-ci.yml`，依專案調整其中的打包 job。之後每次推送到預設分支，都會經 `gizlet/.github/.github/workflows/hosted-build.yml@latest` 上傳一個開發版 build（需要 `id-token: write`）；PR 只建置和測試。正式版和新版本仍然從這台電腦或發布台發出。不要再加 `store-ci.yml` 或 `store-channels.yml`。

## API 速查

`gizlet-publish.py` 呼叫的就是這套 API；只有腳本無法執行時才直接呼叫。路徑相對於 `https://gizlet.io/api/v1`，`H` 代表 `/gizlets/gizlet.io/{owner}/{slug}`。請求帶 `Authorization: Bearer`（權杖或 `gzk_` 金鑰）和 `X-Gizlet-Client: script`。完整約定見 [docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)。

| 請求 | 用途 |
| --- | --- |
| `POST /auth/device/code`、`POST /auth/device/token` | 用 `client_id` `gizlet-publish` 登入：開啟 `verification_uri_complete`，然後每隔 `interval` 秒帶上 `device_code` 和 `grant_type` `urn:ietf:params:oauth:grant-type:device_code` 輪詢，直到取得 `access_token`。 |
| `POST /hosted/inspect` | 讀取以 `{"gizlet_toml":"…"}` 傳送的 `gizlet.toml`：它的 `id`、`hosted`、要上傳的商店檔案 `files` 和 `packages`。無需憑證。 |
| `GET /hosted`、`POST /hosted` | 列出帳號的託管 gizlet，或用 `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail","version":"0.1.0"}` 建立一個。 |
| `GET H/builds` | 全部狀態：下一版本和 build 編號、正式版和開發版 tag、綁定的儲存庫、分享連結，以及每個保留的 build 的 `status` 和 `role`。 |
| `POST H/builds` | 帶 `gizlet_toml`、`files`（`path`、`size`、`sha256`）和 `packages`（`target`、`tier`、`size`、`sha256`）開一個 build。回傳 `build`、`tag`、`part_size` 和缺少的檔案 `missing`。 |
| `PUT H/blobs/{sha256}/{part}` | 以原始請求內容上傳缺少的檔案的第 1 到 `parts` 片；除最後一片外，每片正好 `part_size` 位元組。 |
| `POST H/builds/{build}/submit` | 檢查並發布這個 build。輪詢 `status_url`，直到 `ready` 或 `failed`。 |
| `POST H/stable` | `{"build":9}`：把這個保留著的開發版發成 `v<下一版本>`。 |
| `PUT H/version` | `{"version":"0.3.0"}`：調高下一版本。 |

錯誤格式是 `{"error":{"code":"…","message":"…"}}`。

| 錯誤碼 | 狀態 | 處理 |
| --- | --- | --- |
| `unauthorized` | 401 | 重新執行 `login`，或檢查 `GIZLET_API_KEY`。 |
| `scope` | 403 | 憑證沒有發布權限，或 GitHub Actions 想發正式版、改版本：改用發布權杖或帶 `publish` 權限的金鑰。 |
| `not_owner` | 403 | 只有建立這個 gizlet 的帳號能發布它：用那個帳號登入。 |
| `unverified`、`handle_required` | 403 | 使用者要驗證電子郵件或連結 GitHub、X、Discord 登入，或在「帳號 → 個人資料」選一個 handle。 |
| `browser_required` | 403 | 只有使用者能在發布台裡做這件事。 |
| `not_bound` | 403 | GitHub Actions 所在的儲存庫沒有綁定這個 gizlet，或者不是預設分支上的 push。 |
| `bad_slug`、`bad_id`、`bad_version` | 400 | 修正 slug 或 `gizlet.toml` 的 `id`，或使用純 `X.Y.Z` 版本號。 |
| `not_found` | 404 | 帳號下沒有這個託管 gizlet：檢查 `hosted`，或執行 `status`。 |
| `exists`、`id_taken`、`too_many_gizlets` | 409 | 帳號已有這個 slug；其他 gizlet 已經用了這個 `id`，換一個；帳號已有 20 個。 |
| `bad_toml`、`id_mismatch`、`hosted_mismatch` | 422 | 修正 `gizlet.toml`：格式無效、`id` 不是這個 gizlet 的，或 `hosted` 不是它的 key。 |
| `missing_package`、`extra_package`、`missing_file`、`extra_file`、`bad_file` | 422 | 打齊宣告的每個套件，只傳送 `gizlet.toml` 列出的檔案；大小或 sha256 不對時重新打包。 |
| `bad_part`、`unknown_blob`、`incomplete` | 400、404、409 | 重新執行 `upload`。 |
| `build_expired` | 410 | build 開了 24 小時沒有提交：重新上傳。 |
| `too_many_builds` | 429 | 一天最多 50 個 build：明天再試。 |
| `not_promotable` | 409 | 選一個保留著、已就緒、屬於下一版本的開發版（見 `status`），或者上傳新的 build。 |
| `stable_in_progress` | 409 | 等正在檢查的正式版完成。 |
| `version_not_higher` | 409 | 新版本必須高於下一版本。 |

依據：[docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)、[release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md)、[gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py)。');
    INSERT INTO blog_featured (position, post_id) VALUES (1, 1);
    INSERT INTO blog_featured (position, post_id) VALUES (2, 7);
    PERFORM setval(pg_get_serial_sequence('blog_posts', 'id'), COALESCE((SELECT MAX(id) FROM blog_posts), 1), true);
  END IF;
END
$blog_seed$;
