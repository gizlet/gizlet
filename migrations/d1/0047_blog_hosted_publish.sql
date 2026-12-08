-- Hosted gizlets (docs/hosted-publish.md): a developer publishes packages built on their own computer
-- to gizlet.io/<owner>/<slug> without GitHub. The agent docs on the blog learn it, in en, zh-CN,
-- zh-TW and ja, drafted and published; whatever editors changed in them stays.
--   agent-local-publish (new, agents): the whole guide for agents. Published once, as 0042 publishes
--   agent-user-api, unless an editor already owns the address.
--   publish-to-store: opens with the two routes and how to choose; gains "Publish from your computer".
--   agent-user-api: the publish scope and publish-only device tokens in place of "publishing requires
--   GitHub Actions OIDC", hosted keys in {repo}, hosted=1, and a table of the hosted requests.
--   skill-for-agents: the agent asks for the route before the first publication.
--   your-first-gizlet-in-one-sentence: its publish step splits into "from this computer (no GitHub
--   account)" and GitHub. (create-your-first-gizlet, which the design named, is now the /create page.)
-- skill-for-agents and your-first-gizlet-in-one-sentence were written on gizlet.io, so a database
-- without them changes nothing for them; publish-to-store is 0038's, edited there since, and
-- agent-user-api is 0042's. Each change replaces a sentence or paragraph of the
-- live text, only in a copy in its language, in the order of hosted_publish_blog (n = 1, 2, ...). A row
-- with `unless` inserts text before a sentence it keeps, so it is skipped for a copy that already has
-- that text; no other row's new text holds its old one, so a second run changes nothing. A copy that
-- changes is revised: the published one gets a new revised_at, the draft a new revision.

-- The guide, published, in English.
WITH guide(slug, title, summary, body) AS (VALUES (
  'agent-local-publish', 'Hosted gizlets: publish from this computer without GitHub',
  'For AI agents: ask the user which route to publish on, then create a hosted gizlet on gizlet.io, upload dev builds and publish stable releases with gizlet-publish.py. Versions, sign-in, mirrors, repository binding, and the API with its error codes.',
  'How does an agent publish a gizlet without GitHub? It builds the packages on the user''s computer and uploads them to gizlet.io as a **hosted gizlet**, with `gizlet-publish.py` from the [Gizlet skill](https://github.com/gizlet/skill). gizlet.io numbers the versions. The skill''s `references/release-local.md` gives agents the same instructions.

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

Sources: [docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md), [release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md), [gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py).'
))
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT slug, title, summary, body, 'en', 'agents', '["release","store","hosted","API"]', 'agent-local-publish-v1',
  slug, title, summary, body, 'en', 'agents', '["release","store","hosted","API"]', 'agent-local-publish-v1',
  unixepoch() * 1000, unixepoch() * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', unixepoch() * 1000, unixepoch() * 1000
FROM guide WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'agent-local-publish' OR published_slug = 'agent-local-publish');

-- Its translations, for the guide this migration made.
WITH copies(locale, title, summary, body) AS (VALUES
('zh-CN', '托管 gizlet：不用 GitHub，从这台电脑发布',
 '写给 AI agent：先问用户走哪条发布路线，再用 gizlet-publish.py 在 gizlet.io 上建立托管 gizlet、上传开发版 build、发布正式版。另有版本规则、登录、镜像、绑定仓库，以及 API 和错误码。',
 '不用 GitHub，agent 怎么发布 gizlet？在用户的电脑上打包，再用 [Gizlet skill](https://github.com/gizlet/skill) 里的 `gizlet-publish.py` 把包上传到 gizlet.io，成为一个**托管 gizlet**。版本号由 gizlet.io 维护。skill 的 `references/release-local.md` 给 agent 的说明与本文一致。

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

依据：[docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)、[release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md)、[gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py)。'),
('zh-TW', '託管 gizlet：不用 GitHub，從這台電腦發布',
 '寫給 AI agent：先問使用者走哪條發布路線，再用 gizlet-publish.py 在 gizlet.io 上建立託管 gizlet、上傳開發版 build、發布正式版。另有版本規則、登入、鏡像、綁定儲存庫，以及 API 和錯誤碼。',
 '不用 GitHub，agent 要怎麼發布 gizlet？在使用者的電腦上打包，再用 [Gizlet skill](https://github.com/gizlet/skill) 裡的 `gizlet-publish.py` 把套件上傳到 gizlet.io，成為一個**託管 gizlet**。版本號由 gizlet.io 維護。skill 的 `references/release-local.md` 給 agent 的說明與本文一致。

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

依據：[docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)、[release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md)、[gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py)。'),
('ja', 'ホスト型 gizlet：GitHub なしでこのコンピュータから公開する',
 'AI エージェント向け：公開の経路をユーザーに尋ね、gizlet-publish.py で gizlet.io にホスト型 gizlet を作り、開発版ビルドのアップロードと安定版の公開を行います。バージョンの規則、サインイン、ミラー、リポジトリの紐付け、API とエラーコードもまとめます。',
 'GitHub を使わずに、エージェントはどうやって gizlet を公開するのでしょうか。ユーザーのコンピュータでパッケージをビルドし、[Gizlet skill](https://github.com/gizlet/skill) の `gizlet-publish.py` で gizlet.io にアップロードして、**ホスト型 gizlet** にします。バージョン番号は gizlet.io が管理します。skill の `references/release-local.md` もエージェントに同じ手順を示しています。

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

出典：[docs/hosted-publish.md](https://github.com/gizlet/gizlet/blob/main/docs/hosted-publish.md)、[release-local.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/release-local.md)、[gizlet-publish.py](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/scripts/gizlet-publish.py)。')
)
INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT p.id, p.translation_key, c.locale, c.title, c.summary, c.body
FROM blog_posts p CROSS JOIN copies c
WHERE p.slug = 'agent-local-publish' AND p.translation_key = 'agent-local-publish-v1' AND p.created_by = 'system:blog-guide';

-- The changes to the other posts: in the post `slug`, in its copy in `locale`.
CREATE TABLE hosted_publish_blog (n INTEGER PRIMARY KEY, slug TEXT NOT NULL, locale TEXT NOT NULL, old TEXT NOT NULL, new TEXT NOT NULL, unless TEXT);
INSERT INTO hosted_publish_blog (n, slug, locale, old, new, unless) VALUES
  (1, 'publish-to-store', 'en',
      'Publishing to the Gizlet Store runs completely through GitHub Actions and OIDC—once wired up, pushing to `main` publishes a dev release and pushing a `v<version>` tag publishes a stable release.',
      'A gizlet reaches the Gizlet Store by one of two routes. Both share the Store''s channels, checks, downloads, mirrors, web player and install links; they differ in where releases come from and who numbers them. A gizlet keeps the route it starts on.

- **With GitHub:** the code lives on GitHub, and GitHub Actions publishes through OIDC. Once wired up, pushing to `main` publishes a dev release and pushing a `v<version>` tag publishes a stable release. It needs a GitHub account.
- **From your computer:** only a Gizlet account is needed. You build the packages on your computer and upload them to gizlet.io as a hosted gizlet, `gizlet.io/<owner>/<slug>`, and gizlet.io numbers the versions. See [Publish from your computer](/blog/publish-to-store#publish-from-your-computer) below.

Choose GitHub when the code is on GitHub and every push should publish. Choose your computer when you have no GitHub account or would rather not set up CI; you can still bind a GitHub repository later so that its pushes upload builds. An AI agent that publishes for you asks which route you want before the first release. Section 1 applies to both routes; sections 2 to 4 set up GitHub.',
      NULL),
  (2, 'publish-to-store', 'zh-CN',
      '向 Gizlet Store 发布全程通过 GitHub Actions 和 OIDC 完成——接好工作流之后，推 `main` 自动发开发版，打 `v<version>` tag 自动发稳定版。',
      'gizlet 有两条路线进入 Gizlet Store。两条路线共用 Store 的通道、检查、下载、镜像、网页播放器和安装链接，区别只在版本从哪里来、由谁编版本号。一个 gizlet 会一直走它开始时的那条路线。

- **用 GitHub 发布：** 代码放在 GitHub 上，由 GitHub Actions 通过 OIDC 发布。接好工作流之后，推 `main` 自动发开发版，打 `v<version>` tag 自动发稳定版。需要 GitHub 账号。
- **从你的电脑发布：** 只需要 Gizlet 账号。你在自己的电脑上打包，把包上传到 gizlet.io，成为托管 gizlet `gizlet.io/<owner>/<slug>`，版本号由 gizlet.io 维护。见下文的[从你的电脑发布](/blog/publish-to-store#publish-from-your-computer)。

代码已经在 GitHub 上、希望每次推送都自动发布，就选 GitHub；没有 GitHub 账号，或不想配置 CI，就选从你的电脑发布，以后仍可以绑定 GitHub 仓库，让推送也上传 build。让 AI agent 替你发布时，它会在第一次发布前问你走哪条路线。第一节两条路线都适用，第二到第四节是 GitHub 路线的设置。',
      NULL),
  (3, 'publish-to-store', 'zh-TW',
      '發佈到 Gizlet Store 全程透過 GitHub Actions 與 OIDC 完成——設定好工作流程後，推送 `main` 自動發佈開發版，打上 `v<version>` tag 自動發佈穩定版。',
      'gizlet 有兩條路線進入 Gizlet Store。兩條路線共用 Store 的通道、檢查、下載、鏡像、網頁播放器和安裝連結，差別只在版本從哪裡來、由誰編版本號。一個 gizlet 會一直走它開始時的那條路線。

- **用 GitHub 發佈：** 程式碼放在 GitHub 上，由 GitHub Actions 透過 OIDC 發佈。設定好工作流程後，推送 `main` 自動發佈開發版，打上 `v<version>` tag 自動發佈穩定版。需要 GitHub 帳號。
- **從你的電腦發佈：** 只需要 Gizlet 帳號。你在自己的電腦上打包，把套件上傳到 gizlet.io，成為託管 gizlet `gizlet.io/<owner>/<slug>`，版本號由 gizlet.io 維護。見下文的[從你的電腦發佈](/blog/publish-to-store#publish-from-your-computer)。

程式碼已經在 GitHub 上、希望每次推送都自動發佈，就選 GitHub；沒有 GitHub 帳號，或不想設定 CI，就選從你的電腦發佈，之後仍可以綁定 GitHub 倉庫，讓推送也上傳 build。讓 AI agent 替你發佈時，它會在第一次發佈前問你走哪條路線。第一節兩條路線都適用，第二到第四節是 GitHub 路線的設定。',
      NULL),
  (4, 'publish-to-store', 'ja',
      'Gizlet Store への公開はすべて GitHub Actions と OIDC で完結します。一度ワークフローを組み込めば、`main` へのプッシュで開発版、`v<version>` タグのプッシュで安定版が自動公開されます。',
      'gizlet が Gizlet Store に届く経路は 2 つあります。どちらもストアのチャンネル、チェック、ダウンロード、ミラー、Web プレイヤー、インストールリンクを共有し、違うのはリリースの出どころとバージョン番号を付ける側です。gizlet は最初に選んだ経路を使い続けます。

- **GitHub で公開：** コードを GitHub に置き、GitHub Actions が OIDC で公開します。一度ワークフローを組み込めば、`main` へのプッシュで開発版、`v<version>` タグのプッシュで安定版が自動公開されます。GitHub アカウントが必要です。
- **自分のコンピュータから公開：** Gizlet アカウントだけで公開できます。手元でパッケージをビルドして gizlet.io にアップロードし、ホスト型 gizlet `gizlet.io/<owner>/<slug>` にします。バージョン番号は gizlet.io が付けます。後半の[自分のコンピュータから公開する](/blog/publish-to-store#publish-from-your-computer)を参照してください。

コードが GitHub にあり、プッシュのたびに公開したいなら GitHub を選びます。GitHub アカウントがない、または CI を用意したくないなら自分のコンピュータを選びます。後から GitHub リポジトリを紐付けて、プッシュでもビルドをアップロードできます。AI エージェントに公開を任せると、最初の公開の前にどちらの経路にするか尋ねてきます。1 章は両方の経路に共通で、2〜4 章は GitHub の設定です。',
      NULL),
  (5, 'publish-to-store', 'en',
      'For the exhaustive schema and error rules, see the ',
      '# Publish from your computer {#publish-from-your-computer}

A hosted gizlet needs no GitHub repository and no CI. Prepare `gizlet.toml` and the Store art as in section 1, then:

1. **Create it.** Sign in to the publish console at [gizlet.io/publish](/publish), or on the Publish page of the macOS or Windows Launcher, and choose **New gizlet**. Its address is `gizlet.io/<your handle>/<slug>`; neither the address nor `gizlet.toml`''s `id` can change later. Add the line the console shows, `hosted = "gizlet.io/<handle>/<slug>"`, near the top of `gizlet.toml`.
2. **Build every package** that `[[packages]]` lists, for example with `./scripts/dev.sh package`.
3. **Upload a build.** Drop the project folder on the console; only files that differ from earlier builds are sent. Each upload is a development build, `v<next>-dev.<N>`, on the dev channel once its checks pass.
4. **Publish stable.** Choose **Publish stable** on a ready build. It becomes `v<next>`, unchanged but for the version in its manifest, and the next version moves to the next patch. Use **New version…** for a minor or major release.

gizlet.io numbers the versions, so leave `version` in `gizlet.toml` alone, and keeps the newest 2 stable and 2 development releases. Handhelds install hosted gizlets after updating to the newest Gizlet OS release, and the new macOS and Windows Launchers and the web player handle them too. For pushes to GitHub to upload builds as well, bind the repository on the console''s **GitHub repository** tab. AI agents do all of this with the Gizlet skill''s `gizlet-publish.py`, as [Hosted gizlets: publish from this computer without GitHub](/blog/agent-local-publish) describes.

For the exhaustive schema and error rules, see the ',
      '{#publish-from-your-computer}'),
  (6, 'publish-to-store', 'zh-CN',
      '完整字段和包检查规则请查阅',
      '# 从你的电脑发布 {#publish-from-your-computer}

托管 gizlet 不需要 GitHub 仓库，也不需要 CI。按第一节准备好 `gizlet.toml` 和商店素材，然后：

1. **建立：** 在 [gizlet.io/publish](/publish) 的发布台，或 macOS、Windows 启动器的「发布」页登录，点「新建 gizlet」。地址是 `gizlet.io/<你的 handle>/<slug>`，地址和 `gizlet.toml` 的 `id` 之后都不能改。把发布台显示的那一行 `hosted = "gizlet.io/<handle>/<slug>"` 加到 `gizlet.toml` 开头附近。
2. **打包：** 为 `[[packages]]` 列出的每个包打好包，例如用 `./scripts/dev.sh package`。
3. **上传 build：** 把项目文件夹拖进发布台，只有和之前的 build 不同的文件才会上传。每次上传是一个开发版 build `v<下一版本>-dev.<N>`，检查通过后进入 dev 通道。
4. **发布稳定版：** 在就绪的 build 上点「发布正式版」。它原样成为 `v<下一版本>`，只改 manifest 里的版本号，之后下一版本自动 +1 patch。要发 minor 或 major 版本，用「新版本…」。

版本号由 gizlet.io 维护，`gizlet.toml` 里的 `version` 不用改；Store 保留最新的 2 个稳定版和 2 个开发版。掌机把质子 OS 更新到最新版本后就能安装托管 gizlet，新的 macOS 和 Windows 启动器以及网页播放器也都支持。想让推送到 GitHub 也上传 build，在发布台的「GitHub 仓库」页绑定仓库。AI agent 用 Gizlet skill 的 `gizlet-publish.py` 完成这一切，见[托管 gizlet：不用 GitHub，从这台电脑发布](/blog/agent-local-publish)。

完整字段和包检查规则请查阅',
      '{#publish-from-your-computer}'),
  (7, 'publish-to-store', 'zh-TW',
      '完整欄位與檢查規範請參閱',
      '# 從你的電腦發佈 {#publish-from-your-computer}

託管 gizlet 不需要 GitHub 倉庫，也不需要 CI。依第一節準備好 `gizlet.toml` 與商店素材，然後：

1. **建立：** 在 [gizlet.io/publish](/publish) 的發布台，或 macOS、Windows 啟動器的「發佈」頁登入，點「新建 gizlet」。網址是 `gizlet.io/<你的 handle>/<slug>`，網址和 `gizlet.toml` 的 `id` 之後都不能改。把發布台顯示的那一行 `hosted = "gizlet.io/<handle>/<slug>"` 加到 `gizlet.toml` 開頭附近。
2. **打包：** 為 `[[packages]]` 列出的每個套件打好包，例如用 `./scripts/dev.sh package`。
3. **上傳 build：** 把專案資料夾拖進發布台，只有和之前的 build 不同的檔案才會上傳。每次上傳是一個開發版 build `v<下一版本>-dev.<N>`，檢查通過後進入 dev 通道。
4. **發佈穩定版：** 在就緒的 build 上點「發布正式版」。它原樣成為 `v<下一版本>`，只改 manifest 裡的版本號，之後下一版本自動 +1 patch。要發 minor 或 major 版本，用「新版本…」。

版本號由 gizlet.io 維護，`gizlet.toml` 裡的 `version` 不用改；Store 保留最新的 2 個穩定版和 2 個開發版。掌機把質子 OS 更新到最新版本後就能安裝託管 gizlet，新的 macOS 和 Windows 啟動器以及網頁播放器也都支援。想讓推送到 GitHub 也上傳 build，在發布台的「GitHub 儲存庫」頁綁定倉庫。AI agent 用 Gizlet skill 的 `gizlet-publish.py` 完成這一切，見[託管 gizlet：不用 GitHub，從這台電腦發布](/blog/agent-local-publish)。

完整欄位與檢查規範請參閱',
      '{#publish-from-your-computer}'),
  (8, 'publish-to-store', 'ja',
      'すべてのスキーマと検証ルールは ',
      '# 自分のコンピュータから公開する {#publish-from-your-computer}

ホスト型 gizlet には GitHub リポジトリも CI も要りません。1 章のとおり `gizlet.toml` とストア素材を用意してから、次の手順で進めます。

1. **作成する：** [gizlet.io/publish](/publish) の公開コンソール、または macOS・Windows ランチャーの「公開」ページでサインインし、「新しい gizlet」を選びます。アドレスは `gizlet.io/<自分のハンドル>/<slug>` で、アドレスも `gizlet.toml` の `id` も後から変更できません。コンソールに表示される `hosted = "gizlet.io/<handle>/<slug>"` の行を `gizlet.toml` の先頭近くに追加します。
2. **パッケージをビルドする：** `[[packages]]` に並べたものをすべて、例えば `./scripts/dev.sh package` でビルドします。
3. **ビルドをアップロードする：** プロジェクトのフォルダをコンソールにドロップします。前のビルドと違うファイルだけが送られます。アップロードのたびに開発版ビルド `v<次のバージョン>-dev.<N>` ができ、チェックに通ると dev チャンネルに入ります。
4. **安定版を公開する：** 準備ができたビルドで「安定版を公開」を選びます。manifest のバージョン以外はそのまま `v<次のバージョン>` になり、次のバージョンはパッチが 1 つ上がります。マイナーやメジャーのリリースには「新しいバージョン…」を使います。

バージョン番号は gizlet.io が付けるので、`gizlet.toml` の `version` は変更しません。Store は最新の安定版 2 つと開発版 2 つを残します。携帯機は Gizlet OS を最新のリリースに更新するとホスト型 gizlet をインストールでき、新しい macOS・Windows ランチャーと Web プレイヤーも対応しています。GitHub へのプッシュでもビルドをアップロードしたいときは、コンソールの「GitHub リポジトリ」タブでリポジトリを紐付けます。AI エージェントは Gizlet skill の `gizlet-publish.py` でこれをすべて行います。[ホスト型 gizlet：GitHub なしでこのコンピュータから公開する](/blog/agent-local-publish)を参照してください。

すべてのスキーマと検証ルールは ',
      '{#publish-from-your-computer}'),
  (9, 'agent-user-api', 'en',
      'In a path, `{repo}` stands for the entire repository key, for example `github.com/gizlet/overeaten`.',
      'In a path, `{repo}` stands for the entire repository key, for example `github.com/gizlet/overeaten`, or `gizlet.io/idy/rocket-snail` for a hosted gizlet.',
      NULL),
  (10, 'agent-user-api', 'zh-CN',
      '路径中的 `{repo}` 是完整仓库标识，例如 `github.com/gizlet/overeaten`。',
      '路径中的 `{repo}` 是完整仓库标识，例如 `github.com/gizlet/overeaten`；托管 gizlet 的则形如 `gizlet.io/idy/rocket-snail`。',
      NULL),
  (11, 'agent-user-api', 'zh-TW',
      '路徑中的 `{repo}` 是完整的儲存庫識別字，例如 `github.com/gizlet/overeaten`。',
      '路徑中的 `{repo}` 是完整的儲存庫識別字，例如 `github.com/gizlet/overeaten`；託管 gizlet 的則形如 `gizlet.io/idy/rocket-snail`。',
      NULL),
  (12, 'agent-user-api', 'ja',
      'パス内の `{repo}` は `github.com/gizlet/overeaten` のようなリポジトリ識別子全体を表します。',
      'パス内の `{repo}` は `github.com/gizlet/overeaten`、ホスト型 gizlet なら `gizlet.io/idy/rocket-snail` のような、リポジトリ識別子全体を表します。',
      NULL),
  (13, 'agent-user-api', 'en',
      'Release publishing requires GitHub Actions OIDC.',
      'A key does what the scopes chosen when it was created allow: `account` for your account, Fame, community, cloud saves and AI (keys created before scopes have it), and `publish` for the hosted gizlet requests below. A GitHub gizlet''s releases are published by its repository''s GitHub Actions through OIDC. A [hosted gizlet](/blog/agent-local-publish) is published with a `publish` key, or with the publish-only token of a device sign-in with client `gizlet-publish`, which can call only the hosted publish requests below.',
      NULL),
  (14, 'agent-user-api', 'zh-CN',
      '发布软件版本需要 GitHub Actions OIDC，服务端运维需要专用管理员令牌。',
      '密钥能做什么由创建时勾选的权限决定：`account` 用于账号、Fame、社区、云存档和 AI（有权限设置之前创建的密钥都有这一项），`publish` 用于下面的托管 gizlet 请求。GitHub gizlet 的版本由仓库的 GitHub Actions 通过 OIDC 发布；[托管 gizlet](/blog/agent-local-publish) 用带 `publish` 权限的密钥发布，或用 client 为 `gizlet-publish` 的设备码登录得到的发布令牌发布，这种令牌只能调用下面的托管发布请求。服务端运维需要专用管理员令牌。',
      NULL),
  (15, 'agent-user-api', 'zh-TW',
      '發布軟體版本需要 GitHub Actions OIDC，伺服器維運需要專用的管理員權杖。',
      '金鑰能做什麼由建立時勾選的權限決定：`account` 用於帳號、Fame、社群、雲端存檔和 AI（有權限設定之前建立的金鑰都有這一項），`publish` 用於下面的託管 gizlet 請求。GitHub gizlet 的版本由儲存庫的 GitHub Actions 透過 OIDC 發布；[託管 gizlet](/blog/agent-local-publish) 用帶 `publish` 權限的金鑰發布，或用 client 為 `gizlet-publish` 的裝置碼登入取得的發布權杖發布，這種權杖只能呼叫下面的託管發布請求。伺服器維運需要專用的管理員權杖。',
      NULL),
  (16, 'agent-user-api', 'ja',
      'ソフトウェアのリリース公開には GitHub Actions OIDC、サーバーの運用には専用の管理トークンを使用します。',
      'キーにできることは、作成時に選んだスコープで決まります。`account` はアカウント、Fame、コミュニティ、クラウドセーブ、AI 用（スコープ導入前に作ったキーはこれを持ちます）、`publish` は下のホスト型 gizlet のリクエスト用です。GitHub の gizlet のリリースは、そのリポジトリの GitHub Actions が OIDC で公開します。[ホスト型 gizlet](/blog/agent-local-publish) は `publish` スコープ付きのキーか、client `gizlet-publish` のデバイスサインインで得た公開専用トークンで公開します。このトークンが呼べるのは下のホスト型の公開リクエストだけです。サーバーの運用には専用の管理トークンを使用します。',
      NULL),
  (17, 'agent-user-api', 'en',
      'Pass `next_cursor` as `cursor` for the next page.',
      'Pass `next_cursor` as `cursor` for the next page. Add `hosted=1` to include hosted gizlets.',
      '`hosted=1`'),
  (18, 'agent-user-api', 'zh-CN',
      '用返回的 `next_cursor` 作为下一页的 `cursor`。',
      '用返回的 `next_cursor` 作为下一页的 `cursor`。加上 `hosted=1` 才会包含托管 gizlet。',
      '`hosted=1`'),
  (19, 'agent-user-api', 'zh-TW',
      '用回傳的 `next_cursor` 作為下一頁的 `cursor`。',
      '用回傳的 `next_cursor` 作為下一頁的 `cursor`。加上 `hosted=1` 才會包含託管 gizlet。',
      '`hosted=1`'),
  (20, 'agent-user-api', 'ja',
      '続きは `next_cursor` を次の `cursor` に渡します。',
      '続きは `next_cursor` を次の `cursor` に渡します。ホスト型 gizlet も含めるには `hosted=1` を付けます。',
      '`hosted=1`'),
  (21, 'agent-user-api', 'en',
      '## Handling errors',
      '## Publish hosted gizlets

Send the bearer header of a key with the `publish` scope or of a `gizlet-publish` token, and `X-Gizlet-Client: script`. Below, `H` stands for `/gizlets/gizlet.io/{owner}/{slug}`. Only the owner may publish; binding a GitHub repository and deleting a gizlet need the publish console. The skill''s `gizlet-publish.py` makes these requests, and [Hosted gizlets: publish from this computer without GitHub](/blog/agent-local-publish) has the workflow and every error code.

| Request | Use |
| --- | --- |
| `POST /hosted/inspect` | Read a `gizlet.toml` sent as `{"gizlet_toml":"…"}`: its `id`, `hosted`, the Store files to upload and its packages. No credential needed. |
| `GET /hosted`, `POST /hosted` | List your hosted gizlets, or create one with `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}`. |
| `GET H/builds` | Read the next version, the stable and dev releases, the bound repository and every kept build. |
| `POST H/builds`, `PUT H/blobs/{sha256}/{part}`, `POST H/builds/{build}/submit` | Open a build with `gizlet_toml`, `files` and `packages`, upload the parts of the blobs it lists as `missing`, then submit it and poll its `status_url`. |
| `POST H/stable`, `PUT H/version` | Publish a kept dev build as stable with `{"build":9}`, or raise the next version with `{"version":"0.3.0"}`. |

## Handling errors',
      '`POST /hosted/inspect`'),
  (22, 'agent-user-api', 'zh-CN',
      '## 处理错误',
      '## 发布托管 gizlet

带上有 `publish` 权限的密钥或 `gizlet-publish` 令牌的 Bearer 标头，以及 `X-Gizlet-Client: script`。下表的 `H` 代表 `/gizlets/gizlet.io/{owner}/{slug}`。只有 owner 能发布；绑定 GitHub 仓库和删除 gizlet 要在发布台操作。skill 的 `gizlet-publish.py` 会发这些请求，完整流程和全部错误码见[托管 gizlet：不用 GitHub，从这台电脑发布](/blog/agent-local-publish)。

| 请求 | 用途 |
| --- | --- |
| `POST /hosted/inspect` | 读取以 `{"gizlet_toml":"…"}` 发送的 `gizlet.toml`：`id`、`hosted`、要上传的商店文件和安装包。无需凭据。 |
| `GET /hosted`、`POST /hosted` | 列出自己的托管 gizlet，或用 `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}` 建立一个。 |
| `GET H/builds` | 读取下一版本、正式版和开发版、绑定的仓库，以及每个保留的 build。 |
| `POST H/builds`、`PUT H/blobs/{sha256}/{part}`、`POST H/builds/{build}/submit` | 带 `gizlet_toml`、`files` 和 `packages` 开一个 build，分片上传返回的 `missing` 中的文件，然后提交并轮询 `status_url`。 |
| `POST H/stable`、`PUT H/version` | 用 `{"build":9}` 把保留的开发版发成正式版，或用 `{"version":"0.3.0"}` 调高下一版本。 |

## 处理错误',
      '`POST /hosted/inspect`'),
  (23, 'agent-user-api', 'zh-TW',
      '## 處理錯誤',
      '## 發布託管 gizlet

帶上有 `publish` 權限的金鑰或 `gizlet-publish` 權杖的 Bearer 標頭，以及 `X-Gizlet-Client: script`。下表的 `H` 代表 `/gizlets/gizlet.io/{owner}/{slug}`。只有 owner 能發布；綁定 GitHub 儲存庫和刪除 gizlet 要在發布台操作。skill 的 `gizlet-publish.py` 會發出這些請求，完整流程和全部錯誤碼見[託管 gizlet：不用 GitHub，從這台電腦發布](/blog/agent-local-publish)。

| 請求 | 用途 |
| --- | --- |
| `POST /hosted/inspect` | 讀取以 `{"gizlet_toml":"…"}` 傳送的 `gizlet.toml`：`id`、`hosted`、要上傳的商店檔案和安裝套件。無需憑證。 |
| `GET /hosted`、`POST /hosted` | 列出自己的託管 gizlet，或用 `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}` 建立一個。 |
| `GET H/builds` | 讀取下一版本、正式版和開發版、綁定的儲存庫，以及每個保留的 build。 |
| `POST H/builds`、`PUT H/blobs/{sha256}/{part}`、`POST H/builds/{build}/submit` | 帶 `gizlet_toml`、`files` 和 `packages` 開一個 build，分片上傳回傳的 `missing` 中的檔案，然後提交並輪詢 `status_url`。 |
| `POST H/stable`、`PUT H/version` | 用 `{"build":9}` 把保留的開發版發成正式版，或用 `{"version":"0.3.0"}` 調高下一版本。 |

## 處理錯誤',
      '`POST /hosted/inspect`'),
  (24, 'agent-user-api', 'ja',
      '## エラーの扱い',
      '## ホスト型 gizlet を公開する

`publish` スコープ付きのキーか `gizlet-publish` トークンの Bearer ヘッダーと、`X-Gizlet-Client: script` を付けます。表の `H` は `/gizlets/gizlet.io/{owner}/{slug}` を表します。公開できるのは owner だけで、GitHub リポジトリの紐付けと gizlet の削除は公開コンソールで行います。skill の `gizlet-publish.py` がこれらのリクエストを送ります。手順とすべてのエラーコードは[ホスト型 gizlet：GitHub なしでこのコンピュータから公開する](/blog/agent-local-publish)にあります。

| リクエスト | 用途 |
| --- | --- |
| `POST /hosted/inspect` | `{"gizlet_toml":"…"}` で送った `gizlet.toml` の `id`、`hosted`、アップロードするストア用ファイルとパッケージを取得。認証は不要です。 |
| `GET /hosted`、`POST /hosted` | 自分のホスト型 gizlet の一覧、または `{"slug":"rocket-snail","id":"io.gizlet.rocket-snail","name":"Rocket Snail"}` で作成。 |
| `GET H/builds` | 次のバージョン、安定版と開発版、紐付けたリポジトリ、保持されている各ビルドを取得。 |
| `POST H/builds`、`PUT H/blobs/{sha256}/{part}`、`POST H/builds/{build}/submit` | `gizlet_toml`、`files`、`packages` でビルドを開き、`missing` に挙がったファイルを分割してアップロードし、提出して `status_url` をポーリング。 |
| `POST H/stable`、`PUT H/version` | `{"build":9}` で保持中の開発版を安定版として公開、または `{"version":"0.3.0"}` で次のバージョンを上げる。 |

## エラーの扱い',
      '`POST /hosted/inspect`'),
  (25, 'agent-user-api', 'en',
      'For `401 unauthorized`, check the bearer header and whether the key was revoked.',
      'For `401 unauthorized`, check the bearer header and whether the key was revoked. `403 scope` means the key or token lacks the scope the request needs.',
      '`403 scope`'),
  (26, 'agent-user-api', 'zh-CN',
      '遇到 `401 unauthorized`，检查 Bearer 标头和密钥是否已撤销。',
      '遇到 `401 unauthorized`，检查 Bearer 标头和密钥是否已撤销。`403 scope` 表示密钥或令牌没有这个请求需要的权限。',
      '`403 scope`'),
  (27, 'agent-user-api', 'zh-TW',
      '遇到 `401 unauthorized`，檢查 Bearer 標頭及金鑰是否已撤銷。',
      '遇到 `401 unauthorized`，檢查 Bearer 標頭及金鑰是否已撤銷。`403 scope` 表示金鑰或權杖沒有這個請求需要的權限。',
      '`403 scope`'),
  (28, 'agent-user-api', 'ja',
      '`401 unauthorized` では Bearer ヘッダーとキーの失効を確認してください。',
      '`401 unauthorized` では Bearer ヘッダーとキーの失効を確認してください。`403 scope` は、キーやトークンにそのリクエストに必要なスコープがないことを示します。',
      '`403 scope`'),
  (29, 'skill-for-agents', 'en',
      '- Check GitHub access early, while local work continues. Ask the user for the owner, name and visibility, then create the GitHub repository. If an account or sign-in is needed, guide the user through the browser.',
      '- Before the first publication, ask the user once which route to take, unless the project already shows it: a top-level `hosted` in `gizlet.toml` means from this computer, a workflow calling `store-channels.yml` means GitHub. Offer each route in one sentence. **From this computer:** only a Gizlet account is needed; you package the app here, upload each build to gizlet.io and publish one as the stable release when the user says so. **With GitHub:** the code lives on GitHub, every push to `main` publishes a development release and a tag publishes the stable release; it needs a GitHub account. Recommend this computer when the user has no GitHub account or `scripts/github-ready.sh` fails. Record the choice and do not ask again.
- From this computer: publish with the skill''s `scripts/gizlet-publish.py` as [Hosted gizlets: publish from this computer without GitHub](/blog/agent-local-publish) describes. When its `login` prints a code, ask the user to check it in their signed-in browser and click **Allow publishing**; never ask for a password.
- With GitHub: check GitHub access early, while local work continues. Ask the user for the owner, name and visibility, then create the GitHub repository. If an account or sign-in is needed, guide the user through the browser.',
      NULL),
  (30, 'skill-for-agents', 'zh-CN',
      '- 尽早检查 GitHub 权限，同时继续本地工作。向用户确认所有者、名称和可见性，再创建 GitHub 仓库。需要账号或登录时，带用户在浏览器里完成。',
      '- 第一次发布前，问用户一次走哪条路线，除非项目里已经看得出来：`gizlet.toml` 顶层有 `hosted` 就是从这台电脑发布，有调用 `store-channels.yml` 的工作流就是 GitHub。每条路线用一句话说明。**从这台电脑直接发布：** 只需要 Gizlet 账号，你在本机打包、把每个 build 上传到 gizlet.io，用户说发正式版时再把它发成正式版。**用 GitHub 发布：** 代码放在 GitHub 上，每次推到 `main` 自动出开发版，打 tag 出正式版，需要 GitHub 账号。用户没有 GitHub 账号，或 `scripts/github-ready.sh` 没有通过时，推荐从这台电脑发布。记下选择，之后不再问。
- 从这台电脑发布：按[托管 gizlet：不用 GitHub，从这台电脑发布](/blog/agent-local-publish)使用 skill 的 `scripts/gizlet-publish.py`。`login` 打印出代码时，请用户在已登录的浏览器里核对代码并点 **允许发布**；绝不要问密码。
- 用 GitHub 发布：尽早检查 GitHub 权限，同时继续本地工作。向用户确认所有者、名称和可见性，再创建 GitHub 仓库。需要账号或登录时，带用户在浏览器里完成。',
      NULL),
  (31, 'skill-for-agents', 'zh-TW',
      '- 儘早檢查 GitHub 權限，同時繼續本機工作。向使用者確認擁有者、名稱和可見性，再建立 GitHub 儲存庫。需要帳號或登入時，帶使用者在瀏覽器裡完成。',
      '- 第一次發布前，問使用者一次走哪條路線，除非專案裡已經看得出來：`gizlet.toml` 頂層有 `hosted` 就是從這台電腦發布，有呼叫 `store-channels.yml` 的工作流程就是 GitHub。每條路線用一句話說明。**從這台電腦直接發布：** 只需要 Gizlet 帳號，你在本機打包、把每個 build 上傳到 gizlet.io，使用者說發正式版時再把它發成正式版。**用 GitHub 發布：** 程式碼放在 GitHub 上，每次推送到 `main` 自動出開發版，打 tag 出正式版，需要 GitHub 帳號。使用者沒有 GitHub 帳號，或 `scripts/github-ready.sh` 沒有通過時，推薦從這台電腦發布。記下選擇，之後不再問。
- 從這台電腦發布：依[託管 gizlet：不用 GitHub，從這台電腦發布](/blog/agent-local-publish)使用 skill 的 `scripts/gizlet-publish.py`。`login` 印出代碼時，請使用者在已登入的瀏覽器裡核對代碼並點 **允許發布**；絕對不要問密碼。
- 用 GitHub 發布：儘早檢查 GitHub 權限，同時繼續本機工作。向使用者確認擁有者、名稱和可見性，再建立 GitHub 儲存庫。需要帳號或登入時，帶使用者在瀏覽器裡完成。',
      NULL),
  (32, 'skill-for-agents', 'ja',
      '- ローカルの作業を続けながら、早めに GitHub へのアクセスを確認します。所有者、名前、公開範囲をユーザーに確認してから GitHub リポジトリを作ります。アカウントやサインインが必要なら、ブラウザでの操作を案内します。',
      '- 最初の公開の前に、どの経路で公開するかをユーザーに一度だけ尋ねます。ただしプロジェクトから分かる場合は尋ねません。`gizlet.toml` のトップレベルに `hosted` があればこのコンピュータから、`store-channels.yml` を呼ぶワークフローがあれば GitHub です。経路はそれぞれ一文で示します。**このコンピュータから公開：** Gizlet アカウントだけで公開でき、ここでアプリをパッケージにして各ビルドを gizlet.io にアップロードし、ユーザーの指示でそれを安定版として公開します。**GitHub で公開：** コードを GitHub に置き、`main` へのプッシュごとに開発版、タグで安定版が公開され、GitHub アカウントが必要です。ユーザーに GitHub アカウントがないときや `scripts/github-ready.sh` が通らないときは、このコンピュータからの公開を勧めます。選んだ経路を記録し、二度と尋ねません。
- このコンピュータから公開する場合：[ホスト型 gizlet：GitHub なしでこのコンピュータから公開する](/blog/agent-local-publish)のとおり、skill の `scripts/gizlet-publish.py` を使います。`login` がコードを表示したら、サインイン済みのブラウザでコードを確かめて **公開を許可** をクリックするようユーザーに頼みます。パスワードは決して尋ねません。
- GitHub で公開する場合：ローカルの作業を続けながら、早めに GitHub へのアクセスを確認します。所有者、名前、公開範囲をユーザーに確認してから GitHub リポジトリを作ります。アカウントやサインインが必要なら、ブラウザでの操作を案内します。',
      NULL),
  (33, 'skill-for-agents', 'en',
      '- Releases reach the Store from GitHub Actions, which publishes with its own identity.',
      '- On that route, releases reach the Store from GitHub Actions, which publishes with its own identity.',
      NULL),
  (34, 'skill-for-agents', 'zh-CN',
      '- 版本由 GitHub Actions 以它自己的身份发布到 Store。',
      '- 走这条路线时，版本由 GitHub Actions 以它自己的身份发布到 Store。',
      NULL),
  (35, 'skill-for-agents', 'zh-TW',
      '- 版本由 GitHub Actions 以它自己的身分發布到 Store。',
      '- 走這條路線時，版本由 GitHub Actions 以它自己的身分發布到 Store。',
      NULL),
  (36, 'skill-for-agents', 'ja',
      '- リリースは GitHub Actions が自身の ID で Store に公開します。',
      '- この経路では、リリースは GitHub Actions が自身の ID で Store に公開します。',
      NULL),
  (37, 'your-first-gizlet-in-one-sentence', 'en',
      '- **It publishes to the Gizlet Store.** Once the owner, name and visibility are clear, it creates the GitHub repository, and GitHub Actions then publishes each release to the Store. If you need an account or a sign-in, it walks you through the browser.',
      '- **It asks how to publish.** Before the first release it offers two routes, and you choose once.
- **Publish from this computer (no GitHub account):** only a Gizlet account is needed. It packages the game on your computer and uploads each build to gizlet.io. You click **Allow publishing** once in your browser, and tell it when a build should become the stable release.
- **Or publish with GitHub:** once the owner, name and visibility are clear, it creates the GitHub repository, and GitHub Actions then publishes each release to the Store. If you need an account or a sign-in, it walks you through the browser.',
      NULL),
  (38, 'your-first-gizlet-in-one-sentence', 'zh-CN',
      '- **它会发布到 Gizlet Store。** 等所有者、名称和可见性都确定，它就创建 GitHub 仓库，之后每个版本由 GitHub Actions 发布到 Store。需要账号或登录时，它会带你在浏览器里完成。',
      '- **它会先问你怎么发布。** 第一次发布前，它给出两条路线，你选一次就行。
- **从这台电脑直接发布（不需要 GitHub 账号）：** 只要有 Gizlet 账号。它在你的电脑上打包，把每个 build 上传到 gizlet.io；你在浏览器里点一次 **允许发布**，想发正式版时告诉它。
- **或者用 GitHub 发布：** 等所有者、名称和可见性都确定，它就创建 GitHub 仓库，之后每个版本由 GitHub Actions 发布到 Store。需要账号或登录时，它会带你在浏览器里完成。',
      NULL),
  (39, 'your-first-gizlet-in-one-sentence', 'zh-TW',
      '- **它會發布到 Gizlet Store。** 等擁有者、名稱和可見性都確定，它就建立 GitHub 儲存庫，之後每個版本由 GitHub Actions 發布到 Store。需要帳號或登入時，它會帶你在瀏覽器裡完成。',
      '- **它會先問你怎麼發布。** 第一次發布前，它給出兩條路線，你選一次就好。
- **從這台電腦直接發布（不需要 GitHub 帳號）：** 只要有 Gizlet 帳號。它在你的電腦上打包，把每個 build 上傳到 gizlet.io；你在瀏覽器裡點一次 **允許發布**，想發正式版時告訴它。
- **或者用 GitHub 發布：** 等擁有者、名稱和可見性都確定，它就建立 GitHub 儲存庫，之後每個版本由 GitHub Actions 發布到 Store。需要帳號或登入時，它會帶你在瀏覽器裡完成。',
      NULL),
  (40, 'your-first-gizlet-in-one-sentence', 'ja',
      '- **Gizlet Store に公開します。** 所有者、名前、公開範囲が決まったら GitHub リポジトリを作り、以降のリリースは GitHub Actions が Store に公開します。アカウントやサインインが必要なときは、ブラウザでの操作を案内します。',
      '- **公開の方法を尋ねます。** 最初のリリースの前に 2 つの経路を示すので、一度選べば済みます。
- **このコンピュータから公開（GitHub アカウント不要）：** Gizlet アカウントだけで公開できます。エージェントが手元でゲームをパッケージにし、ビルドごとに gizlet.io へアップロードします。ブラウザで一度 **公開を許可** をクリックし、安定版にしたいときはエージェントに伝えます。
- **GitHub で公開：** 所有者、名前、公開範囲が決まったら GitHub リポジトリを作り、以降のリリースは GitHub Actions が Store に公開します。アカウントやサインインが必要なときは、ブラウザでの操作を案内します。',
      NULL);

-- The published copies, with their translations' changes (made below) counted.
WITH RECURSIVE edited(n, id, slug, locale, summary, body) AS (
  SELECT 0, id, published_slug, coalesce(published_source_locale, source_locale), published_summary, published_body FROM blog_posts
  WHERE published_slug IN ('agent-user-api', 'publish-to-store', 'skill-for-agents', 'your-first-gizlet-in-one-sentence')
  UNION ALL
  SELECT e.n + 1, e.id, e.slug, e.locale,
    CASE WHEN g.slug = e.slug AND g.locale = e.locale AND (g.unless IS NULL OR instr(e.summary, g.unless) = 0)
      THEN replace(e.summary, g.old, g.new) ELSE e.summary END,
    CASE WHEN g.slug = e.slug AND g.locale = e.locale AND (g.unless IS NULL OR instr(e.body, g.unless) = 0)
      THEN replace(e.body, g.old, g.new) ELSE e.body END
  FROM edited e JOIN hosted_publish_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET published_summary = e.summary, published_body = e.body, revised_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM hosted_publish_blog)
  AND (e.summary IS NOT blog_posts.published_summary OR e.body IS NOT blog_posts.published_body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN hosted_publish_blog g
      ON g.slug = blog_posts.published_slug AND g.locale = t.locale AND instr(t.summary || char(10) || t.body, g.old) > 0
        AND (g.unless IS NULL OR instr(t.summary || char(10) || t.body, g.unless) = 0)
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.published_translation_key));

-- The drafts, the same way.
WITH RECURSIVE edited(n, id, slug, locale, summary, body) AS (
  SELECT 0, id, slug, source_locale, summary, body FROM blog_posts
  WHERE slug IN ('agent-user-api', 'publish-to-store', 'skill-for-agents', 'your-first-gizlet-in-one-sentence')
  UNION ALL
  SELECT e.n + 1, e.id, e.slug, e.locale,
    CASE WHEN g.slug = e.slug AND g.locale = e.locale AND (g.unless IS NULL OR instr(e.summary, g.unless) = 0)
      THEN replace(e.summary, g.old, g.new) ELSE e.summary END,
    CASE WHEN g.slug = e.slug AND g.locale = e.locale AND (g.unless IS NULL OR instr(e.body, g.unless) = 0)
      THEN replace(e.body, g.old, g.new) ELSE e.body END
  FROM edited e JOIN hosted_publish_blog g ON g.n = e.n + 1
)
UPDATE blog_posts SET summary = e.summary, body = e.body, revision = blog_posts.revision + 1, updated_at = unixepoch() * 1000
FROM edited e
WHERE e.id = blog_posts.id AND e.n = (SELECT max(n) FROM hosted_publish_blog)
  AND (e.summary != blog_posts.summary OR e.body != blog_posts.body
    OR EXISTS (SELECT 1 FROM blog_translations t JOIN hosted_publish_blog g
      ON g.slug = blog_posts.slug AND g.locale = t.locale AND instr(t.summary || char(10) || t.body, g.old) > 0
        AND (g.unless IS NULL OR instr(t.summary || char(10) || t.body, g.unless) = 0)
      WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.translation_key));

-- The translations of both copies.
WITH RECURSIVE edited(n, post_id, translation_key, locale, slug, published_slug, summary, body) AS (
  SELECT 0, t.post_id, t.translation_key, t.locale, p.slug, p.published_slug, t.summary, t.body
  FROM blog_translations t JOIN blog_posts p ON p.id = t.post_id
  WHERE (p.slug IN ('agent-user-api', 'publish-to-store', 'skill-for-agents', 'your-first-gizlet-in-one-sentence') OR p.published_slug IN ('agent-user-api', 'publish-to-store', 'skill-for-agents', 'your-first-gizlet-in-one-sentence'))
    AND (t.translation_key = p.translation_key OR t.translation_key = p.published_translation_key)
  UNION ALL
  SELECT e.n + 1, e.post_id, e.translation_key, e.locale, e.slug, e.published_slug,
    CASE WHEN g.slug IN (e.slug, e.published_slug) AND g.locale = e.locale AND (g.unless IS NULL OR instr(e.summary, g.unless) = 0)
      THEN replace(e.summary, g.old, g.new) ELSE e.summary END,
    CASE WHEN g.slug IN (e.slug, e.published_slug) AND g.locale = e.locale AND (g.unless IS NULL OR instr(e.body, g.unless) = 0)
      THEN replace(e.body, g.old, g.new) ELSE e.body END
  FROM edited e JOIN hosted_publish_blog g ON g.n = e.n + 1
)
UPDATE blog_translations SET summary = e.summary, body = e.body
FROM edited e
WHERE e.post_id = blog_translations.post_id AND e.translation_key = blog_translations.translation_key AND e.locale = blog_translations.locale
  AND e.n = (SELECT max(n) FROM hosted_publish_blog)
  AND (e.summary != blog_translations.summary OR e.body != blog_translations.body);

DROP TABLE hosted_publish_blog;
