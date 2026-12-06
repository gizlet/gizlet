-- Seed the user manuals for desktop launcher, gizlet.io website, and handheld launcher (en, zh-CN, zh-TW, ja).

-- launcher-basics (users)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'launcher-basics',
  'Handheld Launcher manual: controls, Home, Store and Settings',
  'How to navigate the Gizlet OS Launcher on your handheld: buttons, Home favorites, Store, Profiles and Kids mode, Settings, and automatic updates.',
  'When your handheld boots into Gizlet OS, the Launcher opens straight to **Home**. Every screen is built for gamepad controls—no keyboard or mouse is needed. This manual covers the Launcher itself; individual games, apps and background services have their own pages in the Store.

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

If a new Launcher ever fails to draw its first frame, Gizlet OS automatically rolls back to the previous working Launcher and Runtime pair and tells you in Settings. To update the read-only OS base, kernel and boot files, use the data-preserving update in the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).',
  'en',
  'users',
  '["launcher","handheld","manual"]',
  'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2',
  'launcher-basics',
  'Handheld Launcher manual: controls, Home, Store and Settings',
  'How to navigate the Gizlet OS Launcher on your handheld: buttons, Home favorites, Store, Profiles and Kids mode, Settings, and automatic updates.',
  'When your handheld boots into Gizlet OS, the Launcher opens straight to **Home**. Every screen is built for gamepad controls—no keyboard or mouse is needed. This manual covers the Launcher itself; individual games, apps and background services have their own pages in the Store.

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

If a new Launcher ever fails to draw its first frame, Gizlet OS automatically rolls back to the previous working Launcher and Runtime pair and tells you in Settings. To update the read-only OS base, kernel and boot files, use the data-preserving update in the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).',
  'en',
  'users',
  '["launcher","handheld","manual"]',
  'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2',
  (unixepoch() - 15) * 1000, (unixepoch() - 15) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 15) * 1000, (unixepoch() - 15) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'launcher-basics' OR published_slug = 'launcher-basics');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '掌机启动器使用说明：按键、首页、商店与设置',
  '质子 OS 启动器本身的功能说明：手柄操作、首页收藏、商店与更新通道、档案与儿童模式、各项设置和系统在线更新。',
  '掌机装好质子 OS 开机后，直接进入的就是启动器的**首页**。整个界面都为手柄操作设计，不需要键盘和鼠标。这篇只讲启动器本身的功能；各个游戏、应用和后台服务请看它们在商店里的详情页。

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

如果新版启动器没能顺利画出第一帧画面，质子 OS 会自动回退到上一个可用版本，并在设置里提示已回滚。需要更新只读系统底座、内核和引导文件时，请在电脑上打开 [Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)，选择保留数据的更新方式。'
FROM blog_posts
WHERE slug = 'launcher-basics' AND translation_key = 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '掌機啟動器使用說明：按鍵、首頁、商店與設定',
  '質子 OS 啟動器本身的功能說明：手把操作、首頁收藏、商店與更新通道、檔案與兒童模式、各項設定和系統線上更新。',
  '掌機裝好質子 OS 開機後，會直接進入啟動器的**首頁**。整個介面皆為手把操作設計，不需要鍵盤或滑鼠。這篇只介紹啟動器本身的功能；個別遊戲、應用程式和背景服務請查看它們在商店裡的詳情頁。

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

若新版啟動器無法順利繪製第一幀畫面，質子 OS 會自動退回先前的可用版本，並在設定畫面通知已還原。如需更新唯讀系統底座、核心與開機檔案，請在電腦開啟 [Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)，選擇保留資料的更新方式。'
FROM blog_posts
WHERE slug = 'launcher-basics' AND translation_key = 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  '携帯機ランチャーの使い方：操作・ホーム・ストア・設定',
  'Gizlet OS ランチャー本体の操作ガイドです。ボタン操作、ホームのお気に入り、ストアと更新チャンネル、プロフィールとキッズモード、各種設定、オンライン更新を説明します。',
  '携帯機で Gizlet OS を起動すると、ランチャーの**ホーム**がそのまま開きます。すべての画面がゲームパッド操作を前提に作られており、キーボードやマウスは不要です。このガイドではランチャー本体の機能だけを扱い、個別のゲームやアプリ、サービスについてはそれぞれのストアページをご覧ください。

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

新しいランチャーが最初のフレームを描画できなかった場合、Gizlet OS は直前の正常なランチャーとランタイムの組み合わせへ自動で戻し、設定画面で通知します。読み取り専用のベースシステムやカーネルを更新するときは、PC の [Gizlet デスクトップアプリ](/blog/flash-gizlet-os-r36s)でデータを保持する更新を実行してください。'
FROM blog_posts
WHERE slug = 'launcher-basics' AND translation_key = 'bd9c5ee694fe6dd613442ed3c232d74b114ab4b42027fed44a7044c6669723a2' AND created_by = 'system:blog-guide';

-- desktop-launcher (users)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'desktop-launcher',
  'Desktop Launcher manual: Library, Store, Profiles and Controllers',
  'How to use the Gizlet Launcher on macOS and Windows: browse and install desktop gizlets, separate saves by profile, switch update channels, remap keys and controllers, and manage updates.',
  'The Gizlet desktop app is not just for writing handheld SD cards—it is also a full Launcher for playing Gizlet games and apps on **macOS (14+, Apple Silicon and Intel)** and **Windows 11 (x64)**. If you have not installed it yet, start with [Install the Gizlet desktop app](/blog/flash-gizlet-os-r36s).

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
- **Logs** — Review and copy recent diagnostics, including card-writing logs, and open the GitHub issue form directly if you run into a problem.',
  'en',
  'users',
  '["desktop","macos","windows","manual"]',
  'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31',
  'desktop-launcher',
  'Desktop Launcher manual: Library, Store, Profiles and Controllers',
  'How to use the Gizlet Launcher on macOS and Windows: browse and install desktop gizlets, separate saves by profile, switch update channels, remap keys and controllers, and manage updates.',
  'The Gizlet desktop app is not just for writing handheld SD cards—it is also a full Launcher for playing Gizlet games and apps on **macOS (14+, Apple Silicon and Intel)** and **Windows 11 (x64)**. If you have not installed it yet, start with [Install the Gizlet desktop app](/blog/flash-gizlet-os-r36s).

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
- **Logs** — Review and copy recent diagnostics, including card-writing logs, and open the GitHub issue form directly if you run into a problem.',
  'en',
  'users',
  '["desktop","macos","windows","manual"]',
  'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31',
  (unixepoch() - 25) * 1000, (unixepoch() - 25) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 25) * 1000, (unixepoch() - 25) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'desktop-launcher' OR published_slug = 'desktop-launcher');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '桌面程序使用说明：库、商店、档案与手柄',
  '在 Mac 和 Windows 上使用 Gizlet 桌面程序：管理游戏库与商店、按档案隔离存档、切换更新通道、设置键盘与手柄，以及系统更新和日志。',
  'Gizlet 桌面程序不只用来给掌机做系统卡，它本身也是 **macOS（14+，Apple 芯片与 Intel）** 和 **Windows 11（x64）** 上的完整启动器，可以直接安装和运行桌面版 Gizlet 游戏与应用。还没安装的话，请先看[安装 Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)。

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
- **日志** — 查看和复制最近的诊断日志（包含写卡过程），遇到问题时可以直接点开对应的 GitHub 问题表单反馈。'
FROM blog_posts
WHERE slug = 'desktop-launcher' AND translation_key = 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '桌面程式使用說明：遊戲庫、商店、檔案與手把',
  '在 Mac 和 Windows 上使用 Gizlet 桌面程式：管理遊戲庫與商店、依檔案隔離存檔、切換更新通道、設定鍵盤與手把，以及系統更新與日誌。',
  'Gizlet 桌面程式不只用來幫掌機製作系統卡，它本身也是 **macOS（14+，Apple 晶片與 Intel）** 和 **Windows 11（x64）** 上的完整啟動器，能直接安裝並執行桌面版 Gizlet 遊戲與應用程式。如果還沒安裝，請先看[安裝 Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)。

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
- **日誌** — 檢視與複製最近的診斷日誌（含寫卡過程），遇到問題時可直接開啟對應的 GitHub 問題表單回報。'
FROM blog_posts
WHERE slug = 'desktop-launcher' AND translation_key = 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'デスクトップ版ランチャーの使い方：ライブラリ・ストア・プロフィール・コントローラー',
  'macOS・Windows 版 Gizlet ランチャーの操作ガイドです。ライブラリとストアの使い方、プロフィール別のセーブ管理、更新チャンネル、キー／コントローラー割り当て、更新とログをまとめます。',
  'Gizlet デスクトップアプリは携帯機用 SD カードの作成だけでなく、**macOS（14 以降、Apple シリコン／Intel）** と **Windows 11（x64）** で Gizlet のゲームやアプリをそのまま遊ぶためのランチャーでもあります。まだ入れていない場合は、先に[Gizlet デスクトップアプリをインストールする](/blog/flash-gizlet-os-r36s)をご覧ください。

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
- **ログ** — カード書き込みの記録を含む最近の診断ログを確認・コピーでき、問題報告用の GitHub フォームもそのまま開けます。'
FROM blog_posts
WHERE slug = 'desktop-launcher' AND translation_key = 'd3884036a24b1588c1afc24e9002f5b06b7629d4e71fb9cb198182ea9cbdfc31' AND created_by = 'system:blog-guide';

-- handhelds (users)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'handhelds',
  'Which handhelds run Gizlet OS, and how to vote for yours',
  'How to check whether your R36S or R36MAX2 is supported today, which image it uses, and how to vote for upcoming handheld ports on gizlet.io/install.',
  'Before buying a handheld or writing a system card, check the [Install page](/install). It shows every handheld Gizlet OS boots today, ports currently in development, and the catalog where you can vote for what comes next.

# Supported handhelds today

Gizlet OS currently supports two RK3326 handhelds using one shared **R36 family image** (`gameconsole.r36`). The handheld picks its own device tree and display configuration automatically at boot:

- **R36S (V30 board, NV3051D panel)** — 3.5" 640×480 IPS screen, Rockchip RK3326 (4× Cortex-A35 1.5 GHz, Mali-G31 MP2), 1 GB DDR3L, microSD (TF1).
- **R36MAX2** — 4.5" 1024×768 IPS screen, Rockchip RK3326 (4× Cortex-A35 1.5 GHz, Mali-G31 MP2), 1 GB RAM, microSD (TF1).

**Important note for older R36S units:** Since Gizlet OS 0.4.50, the shared R36 family image no longer drives the original R36S **ST7703** panel. If you have an original ST7703 R36S that already runs a working card, keep that card rather than overwriting it. Always keep your stock TF1 card as a backup and flash onto a spare microSD card with the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).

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

Open **Account → Handhelds** (`/account#handhelds`) to see every handheld you have voted for as cards, alongside your signed-in Gizlet OS devices. When a handheld moves into development or becomes supported, you can follow the update in [News & releases](/blog/news).',
  'en',
  'users',
  '["handhelds","r36s","r36max2","install"]',
  'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b',
  'handhelds',
  'Which handhelds run Gizlet OS, and how to vote for yours',
  'How to check whether your R36S or R36MAX2 is supported today, which image it uses, and how to vote for upcoming handheld ports on gizlet.io/install.',
  'Before buying a handheld or writing a system card, check the [Install page](/install). It shows every handheld Gizlet OS boots today, ports currently in development, and the catalog where you can vote for what comes next.

# Supported handhelds today

Gizlet OS currently supports two RK3326 handhelds using one shared **R36 family image** (`gameconsole.r36`). The handheld picks its own device tree and display configuration automatically at boot:

- **R36S (V30 board, NV3051D panel)** — 3.5" 640×480 IPS screen, Rockchip RK3326 (4× Cortex-A35 1.5 GHz, Mali-G31 MP2), 1 GB DDR3L, microSD (TF1).
- **R36MAX2** — 4.5" 1024×768 IPS screen, Rockchip RK3326 (4× Cortex-A35 1.5 GHz, Mali-G31 MP2), 1 GB RAM, microSD (TF1).

**Important note for older R36S units:** Since Gizlet OS 0.4.50, the shared R36 family image no longer drives the original R36S **ST7703** panel. If you have an original ST7703 R36S that already runs a working card, keep that card rather than overwriting it. Always keep your stock TF1 card as a backup and flash onto a spare microSD card with the [Gizlet desktop app](/blog/flash-gizlet-os-r36s).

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

Open **Account → Handhelds** (`/account#handhelds`) to see every handheld you have voted for as cards, alongside your signed-in Gizlet OS devices. When a handheld moves into development or becomes supported, you can follow the update in [News & releases](/blog/news).',
  'en',
  'users',
  '["handhelds","r36s","r36max2","install"]',
  'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b',
  (unixepoch() - 35) * 1000, (unixepoch() - 35) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 35) * 1000, (unixepoch() - 35) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'handhelds' OR published_slug = 'handhelds');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '哪些掌机能装质子 OS，以及如何给想要的掌机投票',
  '查看目前支持质子 OS 的 R36S 和 R36MAX2 怎么辨认、用哪份镜像，以及如何在安装页为你拥有的掌机投票。',
  '买掌机或准备刷系统卡前，先看一眼[刷机与安装页](/install)。这里列出了目前能直接运行质子 OS 的机型、正在适配中的机型，以及可以投票的掌机目录。

# 目前支持的掌机

目前质子 OS 支持两款 RK3326 掌机，它们共用同一份 **R36 系列镜像**（`gameconsole.r36`），掌机开机时会自动识别设备树和屏幕配置：

- **R36S（V30 主板，NV3051D 屏幕）** — 3.5 英寸 640×480 IPS 屏，Rockchip RK3326（四核 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB DDR3L，microSD（TF1）。
- **R36MAX2** — 4.5 英寸 1024×768 IPS 屏，Rockchip RK3326（四核 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB 内存，microSD（TF1）。

**原版 R36S 注意事项：** 从 0.4.50 起，R36 系列镜像不再支持原版 R36S 的 **ST7703** 屏幕。如果你手里的是老款 ST7703 屏幕的 R36S，请继续使用原来的系统卡。无论哪款机型，都建议收好原厂 TF1 卡，拿一张备用 microSD 卡用 [Gizlet 桌面程序](/blog/flash-gizlet-os-r36s)写入。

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

打开**账号 → 掌机**（`/account#handhelds`），这里会以卡片列出所有你投过票的掌机，同时显示已登录你账号的掌机设备。机型进入开发中或正式支持时，我们也会在[新闻与发布](/blog/news)里公布。'
FROM blog_posts
WHERE slug = 'handhelds' AND translation_key = 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '哪些掌機可以裝質子 OS，以及如何為想要的掌機投票',
  '確認目前支援質子 OS 的 R36S 與 R36MAX2 怎麼辨認、使用哪一份映像檔，以及如何在安裝頁為你擁有的掌機投票。',
  '購買掌機或準備寫入系統卡前，建議先查看[刷機與安裝頁](/install)。這裡列出目前可直接啟動質子 OS 的機型、正在開發適配的機型，以及開放投票的掌機目錄。

# 目前支援的掌機

目前質子 OS 支援兩款 RK3326 掌機，兩者共用同一份 **R36 系列映像檔**（`gameconsole.r36`），掌機開機時會自動選擇裝置樹與螢幕設定：

- **R36S（V30 主板，NV3051D 螢幕）** — 3.5 吋 640×480 IPS 螢幕，Rockchip RK3326（四核心 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB DDR3L，microSD（TF1）。
- **R36MAX2** — 4.5 吋 1024×768 IPS 螢幕，Rockchip RK3326（四核心 Cortex-A35 1.5 GHz、Mali-G31 MP2），1 GB 記憶體，microSD（TF1）。

**原版 R36S 注意事項：** 自 0.4.50 起，R36 系列映像檔不再支援原版 R36S 的 **ST7703** 螢幕。如果你的裝置是舊款 ST7703 螢幕的 R36S，請繼續使用原本的系統卡。無論哪款機型，都請保留原廠 TF1 卡備份，另用備用 microSD 卡透過 [Gizlet 桌面程式](/blog/flash-gizlet-os-r36s)寫入。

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

前往**帳號 → 掌機**（`/account#handhelds`），這裡會以卡片顯示所有你投過票的掌機，同時列出已登入你帳號的掌機裝置。機型進入開發或正式支援時，我們也會在[新聞與發佈](/blog/news)公告。'
FROM blog_posts
WHERE slug = 'handhelds' AND translation_key = 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'Gizlet OS 対応携帯機の見分け方と、欲しい機種への投票方法',
  '現在 Gizlet OS が動く R36S と R36MAX2 の見分け方や対応イメージ、そして gizlet.io/install で対応してほしい携帯機に投票する手順を説明します。',
  '携帯機を購入したりシステムカードを書き込んだりする前に、[書き込みページ](/install)を確認してください。現在 Gizlet OS が起動する対応機種、移植開発中の機種、そして投票できる携帯機カタログがまとまっています。

# 現在の対応機種

現在、Gizlet OS は共通の **R36 ファミリーイメージ**（`gameconsole.r36`）で 2 機種の RK3326 携帯機に対応しています。起動時に本体が自動でデバイスツリーと画面設定を選びます。

- **R36S（V30 基板・NV3051D パネル）** — 3.5 インチ 640×480 IPS、Rockchip RK3326（4× Cortex-A35 1.5 GHz、Mali-G31 MP2）、1 GB DDR3L、microSD（TF1）。
- **R36MAX2** — 4.5 インチ 1024×768 IPS、Rockchip RK3326（4× Cortex-A35 1.5 GHz、Mali-G31 MP2）、1 GB RAM、microSD（TF1）。

**旧 R36S についての注意：** Gizlet OS 0.4.50 以降、共通の R36 イメージはオリジナルの R36S に搭載されていた **ST7703** パネルには対応していません。該当する機種で動作中のカードがある場合は上書きせず、そのまま保管・使用してください。どちらの機種でも純正 TF1 カードはバックアップとして残し、予備の microSD カードへ [Gizlet デスクトップアプリ](/blog/flash-gizlet-os-r36s)で書き込むことをおすすめします。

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

**アカウント → 携帯機**（`/account#handhelds`）を開くと、投票した機種がカード一覧で表示され、ログイン中の Gizlet OS 端末もあわせて確認できます。対応が決まったり開発が始まったりした際は[ニュース＆リリース](/blog/news)でお知らせします。'
FROM blog_posts
WHERE slug = 'handhelds' AND translation_key = 'ef196224fd50ad6eba7fa03882fc9cf133fe1f3eb063c53e27cbed2d2a418d5b' AND created_by = 'system:blog-guide';

-- device-sign-in (users)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'device-sign-in',
  'Device sign-in: connect your handheld to your Gizlet account',
  'How to link a Gizlet OS handheld to your gizlet.io account with a short code on gizlet.io/device, manage connected handhelds, and unlock Fame and AI.',
  'Browsing the Store and installing apps on a handheld never requires an account. Signing your handheld in is optional, and one Gizlet account covers the entire handheld (every profile on it).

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

A handheld session does not expire on a timer—it stays active until you sign out from the handheld, revoke it from your account page, or delete your account.',
  'en',
  'users',
  '["account","device","fame","manual"]',
  '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74',
  'device-sign-in',
  'Device sign-in: connect your handheld to your Gizlet account',
  'How to link a Gizlet OS handheld to your gizlet.io account with a short code on gizlet.io/device, manage connected handhelds, and unlock Fame and AI.',
  'Browsing the Store and installing apps on a handheld never requires an account. Signing your handheld in is optional, and one Gizlet account covers the entire handheld (every profile on it).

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

A handheld session does not expire on a timer—it stays active until you sign out from the handheld, revoke it from your account page, or delete your account.',
  'en',
  'users',
  '["account","device","fame","manual"]',
  '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74',
  (unixepoch() - 45) * 1000, (unixepoch() - 45) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 45) * 1000, (unixepoch() - 45) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'device-sign-in' OR published_slug = 'device-sign-in');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '设备登录：让掌机用你的 Gizlet 账号',
  '如何在 gizlet.io/device 上用短代码把质子 OS 掌机绑定到你的账号、在账号页管理已登录的掌机，以及登录后解锁的功能。',
  '在掌机上逛商店和安装应用都不需要账号。给掌机登录 Gizlet 账号是可选的；一台掌机只登一个账号，掌机上的所有档案共用它。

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

设备会话不会按时间自动过期，只要你不主动退出、不从账号页移除、也不删除账号，就会一直保持登录。'
FROM blog_posts
WHERE slug = 'device-sign-in' AND translation_key = '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '裝置登入：讓掌機使用你的 Gizlet 帳號',
  '如何在 gizlet.io/device 上以代碼將質子 OS 掌機連結到你的帳號、在帳號頁管理已登入的掌機，以及登入後解鎖的功能。',
  '在掌機瀏覽商店與安裝應用程式都不需要帳號。幫掌機登入 Gizlet 帳號屬於選用功能；一台掌機登入一個帳號，掌機上所有檔案都會共用它。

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

裝置工作階段不會隨時間過期，直到你從掌機登出、在帳號頁移除，或刪除帳號為止。'
FROM blog_posts
WHERE slug = 'device-sign-in' AND translation_key = '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'デバイスログイン：携帯機を Gizlet アカウントに接続する',
  'gizlet.io/device でコードを入力して Gizlet OS 携帯機をアカウントに紐づける手順、接続済み端末の管理、ログインで使えるようになる機能を説明します。',
  '携帯機でストアを閲覧したりアプリをインストールしたりするのにアカウントは不要です。携帯機へのログインは任意で、1 つの Gizlet アカウントが携帯機全体（すべてのプロフィール）に適用されます。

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

デバイスセッションには自動期限切れがなく、携帯機でログアウトするか、アカウントページから解除するか、アカウントを削除するまで有効です。'
FROM blog_posts
WHERE slug = 'device-sign-in' AND translation_key = '2ddefc44992d245c9b5ca0e3ea8b82cbee2b11b4b16c29be98c442534d6e6b74' AND created_by = 'system:blog-guide';

-- openrouter (users)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'openrouter',
  'Connect OpenRouter to use AI in Gizlet apps',
  'Link your OpenRouter account on gizlet.io, turn on built-in AI on your handheld, test it for free with gizlet/test, and unlink anytime.',
  'Gizlet apps on your handheld can offer chat, text-to-speech and voice transcription without asking you to type API keys on a tiny screen. Instead, you connect your **OpenRouter** account once on gizlet.io, and your signed-in handheld forwards requests billed directly to your OpenRouter credits.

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

If you are building an app that calls the AI API, see the developer [runtime contract](/blog/agent-runtime) or explore the interactive Swagger UI at `/api/v1/ai/docs`.',
  'en',
  'users',
  '["account","openrouter","ai","manual"]',
  '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16',
  'openrouter',
  'Connect OpenRouter to use AI in Gizlet apps',
  'Link your OpenRouter account on gizlet.io, turn on built-in AI on your handheld, test it for free with gizlet/test, and unlink anytime.',
  'Gizlet apps on your handheld can offer chat, text-to-speech and voice transcription without asking you to type API keys on a tiny screen. Instead, you connect your **OpenRouter** account once on gizlet.io, and your signed-in handheld forwards requests billed directly to your OpenRouter credits.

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

If you are building an app that calls the AI API, see the developer [runtime contract](/blog/agent-runtime) or explore the interactive Swagger UI at `/api/v1/ai/docs`.',
  'en',
  'users',
  '["account","openrouter","ai","manual"]',
  '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16',
  (unixepoch() - 55) * 1000, (unixepoch() - 55) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 55) * 1000, (unixepoch() - 55) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'openrouter' OR published_slug = 'openrouter');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '连接 OpenRouter，让掌机应用用上 AI',
  '在 gizlet.io 账号里连接 OpenRouter、在掌机打开应用 AI 开关、免费用 gizlet/test 测试，以及随时解除连接。',
  '质子 OS 掌机上的应用可以提供对话、语音朗读和语音转写功能，而且不需要你在掌机小屏幕上折腾各种 API Key。只需在 gizlet.io 账号里连接一次 **OpenRouter**，已登录的掌机就能直接转发请求，费用从你自己的 OpenRouter 余额扣除。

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

如果你是开发者、想在自己的应用里调用这套接口，请看[运行环境约定](/blog/agent-runtime)或在 `/api/v1/ai/docs` 查看交互式 OpenAPI 文档。'
FROM blog_posts
WHERE slug = 'openrouter' AND translation_key = '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '連結 OpenRouter，讓掌機應用程式用上 AI',
  '在 gizlet.io 帳號連結 OpenRouter、在掌機開啟應用程式 AI 開關、免費以 gizlet/test 測試，以及隨時解除連結。',
  '質子 OS 掌機上的應用程式可以提供聊天、語音朗讀與語音轉寫功能，不需要在掌機小螢幕上輸入任何 API Key。只要在 gizlet.io 帳號中連結一次 **OpenRouter**，已登入的掌機就能直接轉發請求，費用從你自己的 OpenRouter 餘額扣款。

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

如果你是開發者、想在自己的應用程式中呼叫這組介面，請參考[執行環境約定](/blog/agent-runtime)或開啟 `/api/v1/ai/docs` 的互動式文件。'
FROM blog_posts
WHERE slug = 'openrouter' AND translation_key = '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'OpenRouter を連携して携帯機アプリで AI を使う',
  'gizlet.io で OpenRouter アカウントを連携し、携帯機でアプリの AI 利用をオンにして gizlet/test で無料テストする方法と、解除手順を説明します。',
  'Gizlet OS のアプリは、小さな画面で API キーを手入力しなくても、チャット・音声読み上げ・文字起こし機能を使えます。gizlet.io のアカウントで **OpenRouter** を一度連携しておけば、ログイン済みの携帯機からのリクエストが自分の OpenRouter 残高で処理されます。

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

自分のアプリからこの API を呼び出す開発者向けの仕様は、[ランタイム仕様](/blog/agent-runtime)や `/api/v1/ai/docs` の Swagger UI で確認できます。'
FROM blog_posts
WHERE slug = 'openrouter' AND translation_key = '26eff3c95f2097c4eef30c47314645e6b9d3bdee66915ca465372db57cb5ee16' AND created_by = 'system:blog-guide';

-- follow-gizlet (users)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'follow-gizlet',
  'Stay up to date: Blog, RSS, community and service status',
  'Where to find Gizlet release news, subscribe to per-section RSS feeds, join the community channels, check mirror uptime, and feed docs to AI agents.',
  'Everything happening across Gizlet—new OS releases, newly supported handhelds, guides, and service uptime—has a clear place on gizlet.io so you do not have to hunt through chat logs.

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

If the Store, downloads or sign-in feel slow or unreachable, check **[status.gizlet.io](https://status.gizlet.io)** (also reachable from `/status` or the **Status** link in the site footer). It probes both `gizlet.io` and the `gizlet.cc` mirror every 10 minutes from Mainland China, Japan and the United States and charts the last 24 hours.',
  'en',
  'users',
  '["blog","rss","community","status","manual"]',
  '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993',
  'follow-gizlet',
  'Stay up to date: Blog, RSS, community and service status',
  'Where to find Gizlet release news, subscribe to per-section RSS feeds, join the community channels, check mirror uptime, and feed docs to AI agents.',
  'Everything happening across Gizlet—new OS releases, newly supported handhelds, guides, and service uptime—has a clear place on gizlet.io so you do not have to hunt through chat logs.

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

If the Store, downloads or sign-in feel slow or unreachable, check **[status.gizlet.io](https://status.gizlet.io)** (also reachable from `/status` or the **Status** link in the site footer). It probes both `gizlet.io` and the `gizlet.cc` mirror every 10 minutes from Mainland China, Japan and the United States and charts the last 24 hours.',
  'en',
  'users',
  '["blog","rss","community","status","manual"]',
  '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993',
  (unixepoch() - 65) * 1000, (unixepoch() - 65) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 65) * 1000, (unixepoch() - 65) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'follow-gizlet' OR published_slug = 'follow-gizlet');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '获取最新消息：Blog、RSS、社区与服务状态',
  '在哪里看 Gizlet 的版本发布和指南、怎么按栏目订阅 RSS、怎么加入社区、怎么看服务状态页，以及怎么把文档交给 AI agent。',
  '质子 OS 的新版本、新支持的掌机、使用说明和线上服务状态在 gizlet.io 上都有固定入口，不用去聊天记录里翻。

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

如果商店、下载或登录打开异常，可以访问 **[status.gizlet.io](https://status.gizlet.io)**（也可直接访问 `/status` 或点击页脚的**服务状态**）。状态页每 10 分钟从中国大陆、日本和美国探测一次 `gizlet.io` 和 `gizlet.cc` 镜像站，展示最近 24 小时的可用性。'
FROM blog_posts
WHERE slug = 'follow-gizlet' AND translation_key = '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '取得最新消息：Blog、RSS、社群與服務狀態',
  '在哪裡看 Gizlet 的版本發佈與指南、如何依分類訂閱 RSS、加入官方社群、查看服務狀態頁，以及如何把文件交給 AI agent。',
  '質子 OS 的新版本、新支援的掌機、使用說明與線上服務狀態在 gizlet.io 都有固定入口，不必在聊天紀錄中翻找。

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

如果商店、下載或登入出現異常，請查看 **[status.gizlet.io](https://status.gizlet.io)**（亦可開啟 `/status` 或點擊頁尾的**服務狀態**）。狀態頁每 10 分鐘從中國大陸、日本與美國探測 `gizlet.io` 與 `gizlet.cc` 鏡像站，顯示最近 24 小時的狀態。'
FROM blog_posts
WHERE slug = 'follow-gizlet' AND translation_key = '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  '最新情報の追い方：ブログ・RSS・コミュニティ・稼働状況',
  'Gizlet のリリース情報やガイドの場所、カテゴリ別 RSS の購読方法、公式コミュニティへの参加、稼働状況ページ、AI エージェント向けドキュメントの渡し方をまとめます。',
  'Gizlet OS の新バージョン、新しく対応した携帯機、使い方ガイド、サービスの稼働状況はすべて gizlet.io 上の決まった場所で見られます。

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

ストアやダウンロード、ログインが重い・つながらないと感じたときは **[status.gizlet.io](https://status.gizlet.io)**（`/status` またはフッターの**サービス稼働状況**）を確認してください。中国本土・日本・アメリカから 10 分ごとに `gizlet.io` とミラーの `gizlet.cc` を監視し、直近 24 時間の状況を表示しています。'
FROM blog_posts
WHERE slug = 'follow-gizlet' AND translation_key = '70e9cb26fdf6421d135a79ba78faf58ca43af309fb9418bf02fb17f85abac993' AND created_by = 'system:blog-guide';
