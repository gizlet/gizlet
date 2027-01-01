# Gizlet

Gizlet turns your handheld into a Pocket AI device. A **gizlet** is one native Linux program or game, written in Rust, Go, Zig, C, Flutter or anything else that builds a native executable, with raylib, Slint or any UI engine. It is released on GitHub and shared by its repository link, `gizlet.io/github.com/<owner>/<repo>`, or uploaded from a computer as a [hosted gizlet](docs/hosted-publish.md), `gizlet.io/<owner>/<slug>`.

- **No review to install.** Anyone with the link can install a gizlet, like a Go module or an npm package.
- **Free and open source.** Gizlet publishes all its code, charges no fees and makes no profit. This repository contains the registry, downloads and accounts service that runs on Cloudflare.
- **Game compatibility.** Players supply their own game files for launchers marked “Local game data required”. The [copyright policy](https://gizlet.io/dmca#game-compatibility) explains how game names and artwork may appear on Gizlet.

The OS for handhelds is [gizlet/os](https://github.com/gizlet/os). Staff and operator tools (listing approval, take-downs, the blog editor, roles) are the separate [Staff Dashboard](https://github.com/gizlet/gizlet-dashboard) at `dashboard.gizlet.io`.

| Document | Covers |
| --- | --- |
| [docs/gizlet-toml.md](docs/gizlet-toml.md) | `gizlet.toml` and `manifest.json`: kinds, packages, asset slots, schemas, channels, listing |
| [docs/hosted-publish.md](docs/hosted-publish.md) | Uploading builds from a computer, the stable pointer and the publishing API |
| [AGENTS.md](AGENTS.md) | Invariants for coding agents working on this repository |

## Visibility

Every gizlet that passes the automated checks is **published**: it has a page on gizlet.io and appears on Explore, where people like it and comment on it. Editors read those likes and comments to pick gizlets to **list**: only listed gizlets appear in the Store lists handhelds browse and in the featured lists. **Unpublished** gizlets (policy, DMCA) are hidden from every web page, list and community surface, yet still resolve, download, install and update by short ID or address. **Blocked** gizlets are banned from distribution: their mirrored files are deleted and nothing resolves or installs. A developer keeps a gizlet out of every list with `publish = false` in `gizlet.toml`. Details are in [docs/gizlet-toml.md](docs/gizlet-toml.md#listing).

## How it works

One Cloudflare Worker serves every host:

| Host | Serves |
| --- | --- |
| `gizlet.io` | The site: home, `/explore`, gizlet pages, developers' pages `/github.com/<owner>`, people's pages and Fame cards `/@<handle>`, `/install`, `/blog` (with Markdown at `/blog/<slug>.md`, RSS at `/blog/feed.xml` and `/llms.txt`), sign-in, `/device` (approving a console), `/account` and short links `/<id>` |
| `gizlet.io/api/v1/` | The JSON API for browsers, handhelds, desktop Launchers and CI; `GET /api/v1` lists every endpoint |
| `gizlet.io/assets/` | Downloads from the Worker's private R2 bucket: OS releases (`releases/<tag>/<file>`), store packages and art (`github.com/<owner>/<repo>/<tag>/<file>`), and the [macOS](https://github.com/gizlet/macos) and [Windows](https://github.com/gizlet/windows) Launchers' update manifests and installers (`macos/`, `windows/`) |
| `www.gizlet.io` | Redirects to `gizlet.io` |

- **Publishing** (`src/api.ts`, `src/registry.ts`, `src/github.ts`): a release workflow posts a GitHub Actions OIDC token to `POST /api/v1/publish`. The repository comes from the token; the Worker reads `gizlet.toml` at the release tag (validated in `src/schema.ts`) and finds the packages by name. Where the [Gizlet GitHub App](https://github.com/apps/gizlet) is installed, GitHub is read with its token, which also lets private repositories publish; otherwise through public URLs. Hosted gizlets are uploaded instead (`src/hosted.ts`, [docs/hosted-publish.md](docs/hosted-publish.md)).
- **Mirroring and checks** (`src/mirror.ts`, `src/check.ts`): a Queue streams each package from GitHub into R2 and checks it with range reads (zip structure, `manifest.json` against `gizlet.toml`, executables for the target). A release that fails is never served; one that passes is `ready`. Art is resized by Cloudflare Images (`src/device-art.ts`) for handhelds and pages.
- **Channels**: a version with a prerelease part is on `dev`, one without on `stable`; anything that names no channel gets `stable`. See [docs/gizlet-toml.md](docs/gizlet-toml.md#channels).
- **Downloads** (`src/dl.ts`): only files `gizlet.toml` names, from R2, with `Range` and `X-Checksum-Sha256`. Older stable releases redirect to GitHub.
- **Refresh** (`refreshGizlet` in `src/registry.ts`): a view answers from the registry at once and refreshes the gizlet in the background when it is stale; a cron refreshes the rest every 6 hours.
- **Web player** (`src/player-page.ts`, `src/play.ts`): `/play/<key>` runs a release's `wasm32-unknown-emscripten` package in a sandboxed frame without the site's origin.
- **The site** (`src/site.ts`, `src/pages.ts`, `public/static/app/`): one template per page in `public/static/app/views/`, rendered by the Worker for a direct visit and by the browser (`router.js`) from `/_data/<lang>/<path>` when navigating. A service worker (`sw.js`) keeps what was seen for slow and offline use.
- **Accounts** (`src/auth.ts`, `src/social-profiles.ts`): [Better Auth](https://www.better-auth.com) on Postgres, with email and password, GitHub OAuth, and the OAuth device flow for consoles. `/account` has profile (including self-declared creator social links for Bilibili, Xiaohongshu, Douyin, X, YouTube, TikTok, Discord and Weibo), Fame, handhelds, cloud storage, gateways, the user's gizlets (each with a management page, `/account/gizlets/<key>`), and security (sign-in methods, personal API keys, account deletion). Accounts with a staff role (`src/roles.ts`) get a link to the Staff Dashboard.
- **Community, Fame and Leaderboards** (`src/community.ts`, `src/fame-rules.ts`, `src/fame.ts`, `src/card.ts`, `src/contributors.ts`): likes, comments and ratings on gizlets; seasons of Fame for people and gizlets, with cards drawn in the browser and rendered to PNG by Browser Run; plus overall (`/fame`) and per-platform creator leaderboards (`/fame/<platform>`).
- **Blog** (`src/blog.ts`, `src/blog-page.ts`): posts in four sections (`news`, `users`, `developers`, `agents`), each in up to four languages, Markdown or sandboxed HTML (`src/blog-frame.ts`). Posts are written in the Staff Dashboard.
- **Cloud storage** (`src/cloud.ts`): Gizlet OS profiles backed up per account, as content-addressed blobs in the private `CLOUD` bucket.
- **Short links** (`src/links.ts`): `gizlet.io/<id>` for a gizlet, set by whoever administers its repository, bound to GitHub's repository id.
- **AI for apps** (`src/openrouter.ts`, `src/ai-docs.ts`): an OpenAI-compatible API under `/api/v1` billed to the user's linked OpenRouter account, documented at `/api/v1/ai/docs`. The model `gizlet/test` answers without credits.
- **Scheduled jobs** (`src/maintenance.ts`, `src/index.ts`): every 30 minutes, cloud sweeps, account cleanup, download counters, discovery views and Fame; every 6 hours, release checks.

## API

Every route with a gizlet's key takes `github.com/{owner}/{repo}` or, for a hosted gizlet, `gizlet.io/{owner}/{slug}`. `GET /api/v1` lists the endpoints; handlers are in `src/api.ts`. Errors are `{"error": {"code", "message"}}`.

`GET /api/v1/store/home?target=aarch64-unknown-linux-gnu&compat=aarch64-unknown-linux-musl&tier=lite&channel=dev&hosted=1&split=2` returns the first `featured` page (24 `awesome` cards), the independent `hero` page (50 marked slides) and `platform_awesome_counts` together. Each page has `gizlets` and `next_cursor`. Continue on `/api/v1/gizlets` with the same device parameters, `view=launcher&sort=default` and either `awesome=1` or `hero=1`. Append the results in server order. An empty hero page allows the client to show the first three grid items. Save the home response with its `ETag` and send `If-None-Match` to reuse it on `304`. Launcher cursors are scoped to the device, filters and ranking policy. On `409 stale_cursor`, restart at page one.

`GET /api/v1/gizlets?view=launcher` keeps the localized summaries, device artwork and channel information used by the handheld. `GET /api/v1/featured?view=counts` returns just `platform_awesome_counts` without building the shelves. Both discovery routes accept `target` and one optional `compat` target triple. The server matches either target before counting and paging, returns each repository once and echoes `compat` when applied. Use the same filters with `next_cursor`. Older servers ignore these options and omit the echo, so clients can still query the second target separately. Installation always names a single target.

Clients authenticate with a session cookie (writes need the site's `Origin`), a device-flow bearer token, or a personal API key (`Authorization: Bearer gzk_…`, created in Account → Security; scope `account` or `publish`). See the [user API guide](https://gizlet.io/blog/agent-user-api).

## Development

Requires Node 24, pnpm (`corepack enable pnpm`) and [Hurl](https://hurl.dev). No Docker: Postgres is [PGlite](https://pglite.dev).

```sh
pnpm install
pnpm dev                  # a local Gizlet with sample gizlets at http://localhost:8787 (PORT=0 picks a free port)
pnpm typecheck
pnpm test                 # unit tests, the Hurl suite, then the device simulation
pnpm test:unit            # tests/unit only
pnpm test:hurl [pattern]  # the Hurl suite and device simulation (`sim` for the simulation only)
pnpm test:e2e             # the site in Chromium (Playwright); run `pnpm exec playwright install chromium` once
pnpm minify --in-place    # minify public/static as CI does; undo with git checkout public/static
```

`pnpm dev` and the tests need no network or credentials: GitHub, OIDC, OAuth providers and OpenRouter are fixtures (`tests/fixtures/server.mjs`), Postgres is in memory, and every start is fresh. Local runs set `DEV_HOST_OVERRIDE=1`, which enables the `/api/v1/dev/*` hooks tests use in place of the Staff Dashboard. Account mail is printed in the log and returned by `GET /api/v1/dev/mail?to=<email>`.

| Path | Holds |
| --- | --- |
| `src/` | The Worker: `index.ts` (routing, queue, crons), `api.ts`, `site.ts`, `dl.ts` and one module per feature |
| `public/static/` | The site's stylesheet, fonts and scripts; `app/views/` (page templates), `app/behaviors/` (page scripts), `app/i18n/` (strings) |
| `migrations/pg/` | The Postgres schema, applied in order by `scripts/pg.ts migrate` |
| `tests/unit/`, `tests/hurl/`, `tests/sim/`, `tests/e2e/`, `tests/prod/` | Unit tests, the local API suite, the device simulation, browser tests, production smoke checks |
| `tests/fixtures/` | The fake GitHub and other services; `repos/<name>` are fixture repositories ([rocket-snail](tests/fixtures/repos/rocket-snail) is a worked `gizlet.toml` example) |
| `scripts/` | `dev.sh`, `minify.ts`, `pg.ts`, `sops.sh`, `cf.sh` and helpers |
| `design/` | Design notes and the icon's sources |

## Mirrors

Run a mirror with [Gizlet Mirror](https://github.com/gizlet/gizlet-mirror). Gizlet OS and the desktop Launchers use a mirror once its domain is listed in the DNS TXT record `sites.gizlet.io` (country code to domain, such as `cn: gizlet.cc`); `GIZLET_MIRROR` overrides it for one run. OAuth sign-in on a mirror needs its callback registered with GitHub and the domain listed in `GITHUB_OAUTH_MIRRORS` in `wrangler.jsonc`.

`STORE_ART_CDNS` maps a trusted mirror to its public image host. For `gizlet.cc`, API responses and Store pages link directly to `https://dl.gizway.com/assets/` for public icons, covers, screenshots, patterns and developer avatars. Clients fetch images without a token or a redirect through the mirror. The Worker checks the mirror IP and site as for request analytics, and requires `X-Gizlet-Store-Art-CDN` to match the configured host. Unmapped sites and mirrors without this opt-in keep their own asset links.

Original and resized public Store images with a current `?rev=` pin cache for 365 days. The pin combines the release revision with its original publication time so both re-indexing and recreating a tag change the URL. Keep the full query string in the CDN cache key. Legacy unpinned URLs cache for one hour. On takedown, purge the affected CDN paths including all query variants. Private, hidden and opted-out works keep site image URLs and `private, no-store` responses. Markdown, packages and asset packs keep their existing download URLs and mirror policies.

## Credentials and deployment

Credentials are SOPS files encrypted to the `gizlet` age key, edited with `scripts/sops.sh edit <file>`:

| File | Contents |
| --- | --- |
| `secrets/deploy.enc.yaml` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `DATABASE_URL` (Neon's direct endpoint, for migrations) |
| `secrets/worker.enc.yaml` | Worker secrets, uploaded with each deploy |

`pnpm cf <wrangler args>` runs wrangler with the decrypted token (`pnpm cf tail`). Cloudflare resources: Worker `gizlet` on `gizlet.io` and `www.gizlet.io`; R2 buckets `gizlet-assets` and `gizlet-cloud` (both private); Queues `gizlet-mirror` and `gizlet-mirror-dlq`; Hyperdrive configs `HYPERDRIVE` (no caching) and `HYPERDRIVE_READ` (60 s caching for public reads) on the Neon database; Images, Browser Run and Email Sending (`hello@gizlet.io`).

CI follows the [gizlet/.github](https://github.com/gizlet/.github) setup:

| Workflow | Does |
| --- | --- |
| `triage.yml` | On every pull-request push, gizlet-bot comments `/ci` and `/codex-review` for the head, which starts the two workflows below. A writer's comment with either command runs it again. Never checks out PR code |
| `codex-review.yml` | The `Codex Code Review` check, run by the shared reusable workflow on the self-hosted `gizlet-orbstack-arm64` runner |
| `ci.yml` | The `CI` check on pull requests: typecheck, unit tests, minifying the site, a minified Worker bundle, the Hurl suite and the device simulation. On `main`: typecheck, unit tests and bundle, then the deploy, which decrypts the credentials, applies the Postgres migrations, deploys the minified Worker and runs `tests/prod` |

Build, test and deploy use the ARM64 runner mapped by `linux-arm64` in the `RUNNERS` organization variable, falling back to `ubuntu-24.04-arm`. Comment-triggered workflows run their copy on `main`, so a pull request that changes them is tested by the old ones.

## License

[Apache-2.0](LICENSE)
