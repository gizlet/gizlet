-- Seed the core developer guides (en, zh-CN, zh-TW, ja).

-- how-gizlet-works (developers)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'how-gizlet-works',
  'How Gizlet works: from GitHub repository to handheld',
  'A complete picture of how a gizlet travels from gizlet.toml and GitHub Releases through gizlet.io''s automated checks and R2 mirror onto handhelds, desktops and the browser.',
  'A gizlet does not live in a closed portal—its source of truth is your own GitHub repository. Understanding how the pieces connect makes building, debugging and publishing much easier.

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
- When you are ready to ship, follow [Publishing to the Gizlet Store](/blog/publish-to-store).',
  'en',
  'developers',
  '["architecture","store","getting-started"]',
  'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51',
  'how-gizlet-works',
  'How Gizlet works: from GitHub repository to handheld',
  'A complete picture of how a gizlet travels from gizlet.toml and GitHub Releases through gizlet.io''s automated checks and R2 mirror onto handhelds, desktops and the browser.',
  'A gizlet does not live in a closed portal—its source of truth is your own GitHub repository. Understanding how the pieces connect makes building, debugging and publishing much easier.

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
- When you are ready to ship, follow [Publishing to the Gizlet Store](/blog/publish-to-store).',
  'en',
  'developers',
  '["architecture","store","getting-started"]',
  'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51',
  (unixepoch() - 15) * 1000, (unixepoch() - 15) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 15) * 1000, (unixepoch() - 15) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'how-gizlet-works' OR published_slug = 'how-gizlet-works');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  'Gizlet 怎么运作：从 GitHub 仓库到掌机',
  '一张链路讲清 gizlet 如何从 gizlet.toml 和 GitHub Release 出发，经过 gizlet.io 的自动检查与 R2 镜像，到达掌机、桌面端和浏览器。',
  'Gizlet 没有封闭的后台上传系统——你的 GitHub 仓库本身就是唯一事实来源。摸清整条链路后，开发、排错和发布都会顺手很多。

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
- 准备正式上线：[发布到 Gizlet Store](/blog/publish-to-store)。'
FROM blog_posts
WHERE slug = 'how-gizlet-works' AND translation_key = 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  'Gizlet 怎麼運作：從 GitHub 倉庫到掌機',
  '完整說明一個 gizlet 如何從 gizlet.toml 與 GitHub Release 出發，經過 gizlet.io 自動檢查與 R2 鏡像，送到掌機、電腦與瀏覽器。',
  'Gizlet 沒有封閉的上傳後台——你的 GitHub 倉庫本身就是唯一資料來源。理解整條流程後，開發、除錯與發佈都會更順手。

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
- 準備正式發佈：[發佈到 Gizlet Store](/blog/publish-to-store)。'
FROM blog_posts
WHERE slug = 'how-gizlet-works' AND translation_key = 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'Gizlet の仕組み：GitHub リポジトリから携帯機まで',
  'gizlet.toml と GitHub Release から始まり、gizlet.io の自動チェックと R2 ミラーを経て、携帯機・PC・ブラウザへ届くまでの全体像を解説します。',
  'Gizlet には閉じたアップロード画面はありません。あなた自身の GitHub リポジトリが唯一の正本です。全体の流れを押さえておくと、開発・デバッグ・公開がぐっとスムーズになります。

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
- ストアへ公開する：[Gizlet Store へ公開する](/blog/publish-to-store)'
FROM blog_posts
WHERE slug = 'how-gizlet-works' AND translation_key = 'a7b242853470aa5a2b6ec9b03e28b872c118f88c582ac3c8fb61435b41d7bd51' AND created_by = 'system:blog-guide';

-- choose-a-stack (developers)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'choose-a-stack',
  'Choosing a stack: Rust + raylib, Flutter, or porting',
  'Which stack to pick for a Gizlet game, controller-first app, background service, or Linux port—with real example repositories and the standard scripts/dev.sh workflow.',
  'Gizlet OS runs native arm64 Linux programs over DRM/KMS and OpenGL ES 3.0. Choosing a stack that fits the RK3326 handheld''s hardware (1.5 GHz quad Cortex-A35, Mali-G31 MP2, 1 GB RAM) saves weeks of fighting performance or packaging later.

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

Next: plan your gameplay and screen flow in [Designing games and apps for retro handhelds](/blog/handheld-game-design), or check the full [Gizlet repository map](/blog/agent-repo-map).',
  'en',
  'developers',
  '["rust","raylib","flutter","getting-started"]',
  '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2',
  'choose-a-stack',
  'Choosing a stack: Rust + raylib, Flutter, or porting',
  'Which stack to pick for a Gizlet game, controller-first app, background service, or Linux port—with real example repositories and the standard scripts/dev.sh workflow.',
  'Gizlet OS runs native arm64 Linux programs over DRM/KMS and OpenGL ES 3.0. Choosing a stack that fits the RK3326 handheld''s hardware (1.5 GHz quad Cortex-A35, Mali-G31 MP2, 1 GB RAM) saves weeks of fighting performance or packaging later.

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

Next: plan your gameplay and screen flow in [Designing games and apps for retro handhelds](/blog/handheld-game-design), or check the full [Gizlet repository map](/blog/agent-repo-map).',
  'en',
  'developers',
  '["rust","raylib","flutter","getting-started"]',
  '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2',
  (unixepoch() - 25) * 1000, (unixepoch() - 25) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 25) * 1000, (unixepoch() - 25) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'choose-a-stack' OR published_slug = 'choose-a-stack');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '选技术栈：Rust + raylib、Flutter 还是移植',
  '开发 Gizlet 游戏、手柄应用、后台服务或移植开源项目时怎么选技术栈，附现成的参考仓库和统一的 scripts/dev.sh 约定。',
  '质子 OS 在掌机上通过 DRM/KMS 与 OpenGL ES 3.0 直接运行原生 arm64 Linux 程序。对照 RK3326 的硬件条件（四核 Cortex-A35 1.5 GHz、Mali-G31 MP2、1 GB 内存）选好路线，能省掉后面大量性能和打包上的弯路。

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

接下来可以看[掌机游戏的玩法设计](/blog/handheld-game-design)，或查阅完整的[仓库地图](/blog/agent-repo-map)。'
FROM blog_posts
WHERE slug = 'choose-a-stack' AND translation_key = '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '選技術棧：Rust + raylib、Flutter 還是移植',
  '開發 Gizlet 遊戲、手把應用、背景服務或移植開源專案時該如何選路線，附實際範例倉庫與統一的 scripts/dev.sh 規範。',
  '質子 OS 在掌機上透過 DRM/KMS 與 OpenGL ES 3.0 直接執行原生 arm64 Linux 程式。先對照 RK3326 的硬體條件（四核心 Cortex-A35 1.5 GHz、Mali-G31 MP2、1 GB 記憶體）選好路線，可以省下後續大量效能與打包的試錯成本。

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

接著可以閱讀[掌機遊戲的玩法設計](/blog/handheld-game-design)，或查看完整的[倉庫地圖](/blog/agent-repo-map)。'
FROM blog_posts
WHERE slug = 'choose-a-stack' AND translation_key = '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  '技術スタックの選び方：Rust + raylib・Flutter・移植',
  'Gizlet のゲーム、コントローラー向けアプリ、バックグラウンドサービス、オープンソース移植でどのスタックを選ぶべきかを、実例リポジトリと scripts/dev.sh の共通ルールとともに解説します。',
  'Gizlet OS では DRM/KMS と OpenGL ES 3.0 の上でネイティブな arm64 Linux バイナリがそのまま動きます。RK3326 携帯機（クアッド Cortex-A35 1.5 GHz、Mali-G31 MP2、RAM 1 GB）の制約に合うスタックを最初に選んでおくと、あとから性能やパッケージングでつまずきにくくなります。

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

次は[携帯機向けゲームとアプリの設計](/blog/handheld-game-design)を読むか、[リポジトリマップ](/blog/agent-repo-map)で公式リポジトリ全体を確認してください。'
FROM blog_posts
WHERE slug = 'choose-a-stack' AND translation_key = '9f94fd386e2bcd907bfc57dc758af555af02a7ca27fc6f0aebab8798f17fd2a2' AND created_by = 'system:blog-guide';

-- handheld-game-design (developers)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'handheld-game-design',
  'Designing games and apps for retro handhelds',
  'What plays well on a 4:3 pocket screen with physical buttons: short loops, meaningful variation, legible controller UI, narrative flow, and three-layer Store cartridge art.',
  'A retro handheld sits in a pocket and gets pulled out for five minutes on a train or twenty minutes on the couch. Designing around a **640×480 (or 1024×768) 4:3 screen** and **physical buttons**—rather than shrinking a desktop mouse interface—makes the difference between something people open once and something they star on Home.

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
- **`cover` & `screenshots`** — Use a 16:9 image (at least 1280×720) for `cover` key art, and up to eight real 4:3 captures (640×480 or 1280×960) for `screenshots`.

Ready to build and ship? See [Publishing to the Gizlet Store](/blog/publish-to-store) and [Publish one Gizlet game to the web, desktop and handhelds](/blog/publish-a-playable-gizlet).',
  'en',
  'developers',
  '["design","games","store-art"]',
  '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0',
  'handheld-game-design',
  'Designing games and apps for retro handhelds',
  'What plays well on a 4:3 pocket screen with physical buttons: short loops, meaningful variation, legible controller UI, narrative flow, and three-layer Store cartridge art.',
  'A retro handheld sits in a pocket and gets pulled out for five minutes on a train or twenty minutes on the couch. Designing around a **640×480 (or 1024×768) 4:3 screen** and **physical buttons**—rather than shrinking a desktop mouse interface—makes the difference between something people open once and something they star on Home.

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
- **`cover` & `screenshots`** — Use a 16:9 image (at least 1280×720) for `cover` key art, and up to eight real 4:3 captures (640×480 or 1280×960) for `screenshots`.

Ready to build and ship? See [Publishing to the Gizlet Store](/blog/publish-to-store) and [Publish one Gizlet game to the web, desktop and handhelds](/blog/publish-a-playable-gizlet).',
  'en',
  'developers',
  '["design","games","store-art"]',
  '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0',
  (unixepoch() - 35) * 1000, (unixepoch() - 35) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 35) * 1000, (unixepoch() - 35) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'handheld-game-design' OR published_slug = 'handheld-game-design');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '掌机游戏的玩法设计：小屏、手柄与卡带美术',
  '在 4:3 口袋屏幕和实体按键上什么更好玩：短局循环、有意义的变化、清晰的手柄界面、叙事节奏，以及三层结构的商店卡带美术。',
  '掌机装在口袋里，经常是在地铁上玩五分钟，或者窝在沙发上玩二十分钟。面向 **640×480（或 1024×768）的 4:3 屏幕**和**实体按键**来设计，而不是把电脑鼠键界面硬缩进去，作品才容易被玩家收藏在首页反复打开。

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
- **`cover` 与 `screenshots`** — `cover` 用 16:9 主视觉图（至少 1280×720），`screenshots` 放最多 8 张 4:3 实机截图（640×480 或 1280×960）。

做好之后，接着看[发布到 Gizlet Store](/blog/publish-to-store) 和[把同一款 Gizlet 游戏发布到网页、电脑和掌机](/blog/publish-a-playable-gizlet)。'
FROM blog_posts
WHERE slug = 'handheld-game-design' AND translation_key = '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '掌機遊戲的玩法設計：小螢幕、手把與卡帶美術',
  '在 4:3 口袋螢幕與實體按鍵上什麼更好玩：短局循環、有意義的變化、清晰的手把介面、敘事節奏，以及三層結構的商店卡帶美術。',
  '掌機放進口袋裡，常在通勤時玩五分鐘，或在沙發上玩二十分鐘。針對 **640×480（或 1024×768）的 4:3 螢幕**與**實體按鍵**來設計，而不是把電腦滑鼠介面縮小硬塞，作品才會讓玩家願意收藏在首頁反覆開啟。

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
- **`cover` 與 `screenshots`** — `cover` 使用 16:9 主視覺（至少 1280×720），`screenshots` 放最多 8 張 4:3 實機截圖（640×480 或 1280×960）。

完成後可接著看[發佈到 Gizlet Store](/blog/publish-to-store) 與[把同一款 Gizlet 遊戲發佈到網頁、電腦和掌機](/blog/publish-a-playable-gizlet)。'
FROM blog_posts
WHERE slug = 'handheld-game-design' AND translation_key = '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  '携帯機向けゲームとアプリの設計：小画面・ボタン操作・カートリッジアート',
  '4:3 のポケット画面と物理ボタンで心地よく遊ぶための設計ポイントです。短いループ、意味のある変化、コントローラー前提の UI、3 層構造のストアアートをまとめます。',
  'レトロ携帯機はポケットから取り出して電車で 5 分、ソファで 20 分遊ぶ道具です。PC 向けのマウス操作を縮小するのではなく、**640×480（または 1024×768）の 4:3 画面**と**物理ボタン**に合わせて設計することで、ホームにお気に入り登録される作品になります。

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
- **`cover` と `screenshots`** — `cover` に 16:9 のキーアート（1280×720 以上）、`screenshots` に 4:3 の実機スクリーンショット（640×480 または 1280×960）を最大 8 枚登録します。

準備ができたら[Gizlet Store へ公開する](/blog/publish-to-store)と[ひとつの Gizlet ゲームを Web・PC・携帯機へ同時に公開する](/blog/publish-a-playable-gizlet)へ進んでください。'
FROM blog_posts
WHERE slug = 'handheld-game-design' AND translation_key = '4c6757afbb71c5c1e4f38324f9f990a6c5996d5e21427fcef5319166954852c0' AND created_by = 'system:blog-guide';

-- publish-to-store (developers)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'publish-to-store',
  'Publishing to the Gizlet Store',
  'Step-by-step guide to preparing gizlet.toml, running check-project.py, wiring store-channels.yml CI, shipping dev and stable releases, and verifying your release on gizlet.io.',
  'Publishing to the Gizlet Store runs completely through GitHub Actions and OIDC—once wired up, pushing to `main` publishes a dev release and pushing a `v<version>` tag publishes a stable release.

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

For the exhaustive schema and error rules, see the [gizlet.toml reference](/blog/agent-gizlet-toml).',
  'en',
  'developers',
  '["release","ci","store"]',
  '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385',
  'publish-to-store',
  'Publishing to the Gizlet Store',
  'Step-by-step guide to preparing gizlet.toml, running check-project.py, wiring store-channels.yml CI, shipping dev and stable releases, and verifying your release on gizlet.io.',
  'Publishing to the Gizlet Store runs completely through GitHub Actions and OIDC—once wired up, pushing to `main` publishes a dev release and pushing a `v<version>` tag publishes a stable release.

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

For the exhaustive schema and error rules, see the [gizlet.toml reference](/blog/agent-gizlet-toml).',
  'en',
  'developers',
  '["release","ci","store"]',
  '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385',
  (unixepoch() - 45) * 1000, (unixepoch() - 45) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 45) * 1000, (unixepoch() - 45) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'publish-to-store' OR published_slug = 'publish-to-store');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  '发布到 Gizlet Store',
  '从准备 gizlet.toml、运行 check-project.py、配置 store-channels.yml CI，到发布开发版与稳定版并用 API 验收的完整步骤。',
  '向 Gizlet Store 发布全程通过 GitHub Actions 和 OIDC 完成——接好工作流之后，推 `main` 自动发开发版，打 `v<version>` tag 自动发稳定版。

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

完整字段和包检查规则请查阅[gizlet.toml 字段参考](/blog/agent-gizlet-toml)。'
FROM blog_posts
WHERE slug = 'publish-to-store' AND translation_key = '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '發佈到 Gizlet Store',
  '從準備 gizlet.toml、執行 check-project.py、設定 store-channels.yml CI，到發佈開發版與穩定版並以 API 驗證的完整流程。',
  '發佈到 Gizlet Store 全程透過 GitHub Actions 與 OIDC 完成——設定好工作流程後，推送 `main` 自動發佈開發版，打上 `v<version>` tag 自動發佈穩定版。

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

完整欄位與檢查規範請參閱[gizlet.toml 欄位參考](/blog/agent-gizlet-toml)。'
FROM blog_posts
WHERE slug = 'publish-to-store' AND translation_key = '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'Gizlet Store へ公開する',
  'gizlet.toml の準備、check-project.py による事前検証、store-channels.yml を使った CI 連携、Dev／Stable 公開、API での最終確認までの手順をまとめます。',
  'Gizlet Store への公開はすべて GitHub Actions と OIDC で完結します。一度ワークフローを組み込めば、`main` へのプッシュで開発版、`v<version>` タグのプッシュで安定版が自動公開されます。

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

すべてのスキーマと検証ルールは [gizlet.toml リファレンス](/blog/agent-gizlet-toml) を参照してください。'
FROM blog_posts
WHERE slug = 'publish-to-store' AND translation_key = '79f4c534ae31bb75dc1616899ffd01798d261ae6bda51801a2f51a8ac33a8385' AND created_by = 'system:blog-guide';
