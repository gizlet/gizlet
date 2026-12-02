INSERT INTO blog_posts
  (slug, title, summary, body, source_locale, category, tags, translation_key,
   created_by, updated_by, created_at, updated_at)
VALUES (
  'gizlet-os', 'Gizlet OS：装进口袋的掌机 Linux', 'Gizlet OS 从 microSD 卡启动，把复古掌机变成一台小小的 Linux 电脑：只读的 Debian 底座、应用共用的运行时，再加上一个用手柄操作的启动器。',
  '[安装到掌机](/install)

# 系统构成 {#system}

系统分三层，各自独立更新：底座保持稳定，运行时和启动器更新得更快；你的应用和存档不放在其中任何一层。

**Launcher — 启动器 · 你看到的界面**

首页、商店和设置，以及 `gizlet` 命令。用 Rust 和 raylib 编写，同一套布局适配 R36S 的 640×480 屏幕、电脑窗口和 4K 显示器。

- 应用、后台服务和商店
- 通过 SSH 使用 `gizlet` 命令
- 签名校验的在线更新

**Runtime — 运行时 · 应用依赖的环境**

启动器和所有应用共用的一组带版本号的库：glibc、Mesa 25.0（GPU 用 Panfrost，没有 GPU 驱动时用 llvmpipe）、libdrm 和 raylib 6.0，通过 OpenGL ES 3.0 绘制。更新底座不会改变应用看到的环境。

- 运行时 1 适用于所有 arm64 的 Gizlet OS 设备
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
- **TF2** — 你自己的卡，比如放游戏的卡，挂载在 `/media/tf2`。Gizlet OS 不会格式化它，也不会往里写东西。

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
- **更新整张卡** — 内核、启动文件和只读底座由刷卡工具更新：再次运行[安装命令](/install/r36s#flash)并选择更新。应用、存档、Wi-Fi 和设置都会保留。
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
- [Gizlet OS 源代码](https://github.com/gizlet/os)',
  'zh-CN', 'Guides', '["Gizlet OS","getting-started"]', 'd68510f666bd1ab8b0ea9d88bfd2d3ad77df8b49a7b6b77e0eaea4900c4ac5b1',
  'gizlet-release', 'gizlet-release', unixepoch() * 1000, unixepoch() * 1000
);

WITH editions(locale, title, summary, body) AS (VALUES
  ('en', 'Gizlet OS: Linux for the handheld in your pocket', 'Gizlet OS boots from a microSD card and turns a retro handheld into a small Linux computer: a read-only Debian base, a shared runtime for apps, and a launcher you drive with the gamepad.',
   '[Install on a handheld](/install)

# How it is built {#system}

Three layers, each updated on its own: the base system stays put while the runtime and the launcher move faster, and your apps and saves stay out of all three.

**Launcher — What you hold**

The home screen, Store and Settings, plus the `gizlet` command. Written in Rust with raylib, it lays out one design for the R36S''s 640×480 panel, a laptop window or a 4K monitor.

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
- **Updating the card** — The kernel, boot files and the read-only base are updated by the card writer: run the [install command](/install/r36s#flash) again and choose Update. Apps, saves, Wi-Fi and settings stay.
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
- [Gizlet OS source](https://github.com/gizlet/os)'),
  ('zh-TW', 'Gizlet OS：裝進口袋的掌機 Linux', 'Gizlet OS 從 microSD 卡開機，把復古掌機變成一台小小的 Linux 電腦：唯讀的 Debian 基底、應用程式共用的執行環境，再加上一個用手把操作的啟動器。',
   '[安裝到掌機](/install)

# 系統構成 {#system}

系統分成三層，各自獨立更新：基底保持穩定，執行環境和啟動器更新得更快；你的應用程式和存檔不放在其中任何一層。

**Launcher — 啟動器 · 你看到的介面**

首頁、商店和設定，以及 `gizlet` 指令。以 Rust 和 raylib 撰寫，同一套版面適用 R36S 的 640×480 螢幕、電腦視窗和 4K 螢幕。

- 應用程式、背景服務和商店
- 透過 SSH 使用 `gizlet` 指令
- 經簽章驗證的線上更新

**Runtime — 執行環境 · 應用程式依賴的環境**

啟動器和所有應用程式共用的一組帶版本號的函式庫：glibc、Mesa 25.0（GPU 用 Panfrost，沒有 GPU 驅動時用 llvmpipe）、libdrm 和 raylib 6.0，透過 OpenGL ES 3.0 繪製。更新基底不會改變應用程式看到的環境。

- 執行環境 1 適用於所有 arm64 的 Gizlet OS 裝置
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
- **TF2** — 你自己的記憶卡，例如放遊戲的卡，掛載在 `/media/tf2`。Gizlet OS 不會格式化它，也不會在裡面寫入東西。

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
- **更新整張卡** — 核心、開機檔案和唯讀基底由燒錄工具更新：再次執行[安裝指令](/install/r36s#flash)並選擇更新。應用程式、存檔、Wi-Fi 和設定都會保留。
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
- [Gizlet OS 原始碼](https://github.com/gizlet/os)'),
  ('ja', 'Gizlet OS：ポケットの携帯機に Linux を', 'Gizlet OS は microSD カードから起動し、レトロ携帯機を小さな Linux コンピューターに変えます。読み取り専用の Debian ベース、アプリが共有するランタイム、そしてゲームパッドで操作するランチャーで構成されています。',
   '[携帯機にインストール](/install)

# 仕組み {#system}

3 つの層はそれぞれ独立してアップデートされます。ベースは安定したまま、ランタイムとランチャーはより頻繁に更新され、アプリやセーブデータはどの層にも含まれません。

**Launcher — ランチャー · 画面に見えるもの**

ホーム画面、ストア、設定、そして `gizlet` コマンド。Rust と raylib で書かれ、R36S の 640×480 画面からパソコンのウィンドウ、4K モニターまで同じレイアウトで表示します。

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
- **カードの更新** — カーネル、ブートファイル、読み取り専用のベースはカード書き込みツールで更新します。[インストールコマンド](/install/r36s#flash)をもう一度実行し、Update を選びます。アプリ、セーブデータ、Wi-Fi、設定は残ります。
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
- [Gizlet OS のソースコード](https://github.com/gizlet/os)')
)
INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT blog_posts.id, blog_posts.translation_key, editions.locale, editions.title, editions.summary, editions.body
FROM editions CROSS JOIN blog_posts WHERE blog_posts.slug = 'gizlet-os';

UPDATE blog_posts SET published_slug = slug, published_title = title, published_summary = summary,
  published_body = body, published_source_locale = source_locale, published_category = category,
  published_tags = tags, published_translation_key = translation_key,
  published_at = created_at, revised_at = created_at, published_by = created_by
WHERE slug = 'gizlet-os';
