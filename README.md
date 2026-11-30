# Gizlet

Gizlet turns handhelds into pocket computers. A **gizlet** is one native Linux program or game, written in Rust, Go, Zig, C, Flutter or anything else that builds a native executable, with raylib, Slint or any UI engine. It is released on GitHub and shared by its repository link: `gizlet.io/github.com/<owner>/<repo>`.

- **No review to install.** Anyone with the link can install a gizlet, like a Go module or an npm package.
- **No store tax.** Developers will sell software and services through the platform directly.
- **Open.** This repository is the whole service: registry, downloads and accounts, on Cloudflare.

Every gizlet that passes the automated checks is **published**: it has a page on gizlet.io and appears on Explore, where people like it and comment on it. Editors read those likes and comments to pick gizlets to **list**: only listed gizlets appear in the Store lists handhelds browse and in the featured lists. Installing by link works for any published or listed gizlet. Gizlets taken down for their content are **unpublished**; gizlets with malware are **blocked** and their mirrored files deleted. Neither has a page or installs. A developer can keep a gizlet out of every list with `publish = false` in its `gizlet.toml`: the API shows it as `unpublished`, but it keeps its page and installs and updates by link.

The OS for handhelds is [gizlet/os](https://github.com/gizlet/os). Plans and open work are tracked in [#1](https://github.com/gizlet/gizlet/issues/1).

## How it works

One Cloudflare Worker serves every host:

| Host | Serves |
| --- | --- |
| `gizlet.io` | The home page, `/explore`, developers' pages `/github.com/<owner>`, `/os` (Gizlet OS's layers and the launcher's guide), `/install` (desktop downloads, handhelds and how to flash each), `/flash/<handheld>` (redirects to its card writer in gizlet/os), gizlet pages, sign-in, `/device` (approving a console), `/account` (profile, handhelds and devices, your gizlets, short links, security), and short links `/<id>` that redirect to a gizlet's page |
| `gizlet.io/api/v1/` | The JSON API for both browser and device clients |
| `gizlet.io/assets/` | Downloads from the Worker's private R2 binding. Use `/assets/releases/<tag>/<file>` for OS files and `/assets/github.com/<owner>/<repo>/<tag>/<file>` for store packages and art. `GET /api/v1/os/releases/latest` on `gizlet.io` discovers the latest complete release. |
| `gizlet.io/assets/macos/` | [Gizlet Launcher for macOS](https://github.com/gizlet/macos) reads its signed update manifest at `latest.json`, served with `Cache-Control: no-cache`. Version files are at `releases/<tag>/<file>` once their `manifest.json` is uploaded. `download/arm64` and `download/x86_64` redirect to the corresponding installer, or to the universal installer for earlier releases. `download` opens the installer choices when separate builds are available. |
| `gizlet.io/assets/windows/` | [Gizlet Launcher for Windows](https://github.com/gizlet/windows) reads its signed update manifest at `update.json`, served with `Cache-Control: no-cache`. Installers are at `releases/<tag>/GizletSetup-<version>-<arch>.exe`. `latest/<arch>` redirects to the newest installer. |
| `www.gizlet.io` | Redirects to `gizlet.io` |

- **Describing a gizlet**: its repository has a `gizlet.toml` at the root, and each `.gzl` package carries a `manifest.json` its build generates from it. Both are specified in [docs/gizlet-toml.md](docs/gizlet-toml.md); [tests/fixtures/repos/rocket-snail](tests/fixtures/repos/rocket-snail) is a worked example. A gizlet's `kind` is `app` (games and other foreground programs, presented by `category` `game` or `app`) or `service` (a background program). A manifest of `schema` 1, or with no `schema`, is an app; schema 2 names its `kind`.
- **Publishing** (`src/api.ts`, `src/registry.ts`): a release workflow posts a GitHub Actions OIDC token to `POST /api/v1/publish`. The repository comes from the token, never the body. The Worker reads the repository's `gizlet.toml` at the release tag from GitHub (`src/github.ts`, validated in `src/schema.ts`) and stores it in D1. Its packages are the release assets named `<id>-<version>-<target>-<tier>.gzl`, so they are found without listing the release. A publish always indexes the tag again, since its packages may have been rebuilt. A repository is also indexed on first sight, when someone opens its link.
- **Reading GitHub** (`src/github.ts`): where the [Gizlet GitHub App](https://github.com/apps/gizlet) is installed, the index reads releases, assets and repository files (`gizlet.toml`, art) through the REST API with a token limited to Contents and Metadata read access. Asset downloads follow GitHub's short-lived signed URLs. Without an installation, or when GitHub returns 401, 403 or 404, the index uses public github.com and raw.githubusercontent.com URLs without credentials. Installing the app on a private repository permits Gizlet Store to share its packaged releases, metadata and art by link, with listing subject to approval. GitHub source access stays private (`private: true` in the API, no `readme_url`). A private repository without the app cannot publish (`403 app_not_installed`, with the install link).
- **Mirroring and checks** run on a Queue (`src/mirror.ts`): each package is streamed from GitHub into R2, which is when its size and `sha256` are learnt, then checked (`src/check.ts`) without loading it whole, using R2 range reads. The art and about pages `gizlet.toml` names are copied from the repository, and the icon, cover and screenshots are also scaled and cropped by Cloudflare Images (the `IMAGES` binding, `src/device-art.ts`) into PNGs of 128×128, 640×360 and 640×480 for handhelds, whose launcher decodes only PNG; a release mirrored before that, or pruned from R2, gets them on first request. They are kept per release revision, so a re-index never serves the previous revision's. Files are read by path, so mirroring asks GitHub which repository the path holds before the first file and after the last: a release indexed under a repository id fails if the path now holds another repository, and one indexed without an id takes the id both answers agree on. Devices install only releases of the repository at the path now, and are updated only from the repository id they installed from (`POST /api/v1/updates`). A `.gzl` must be a zip with a `manifest.json` of schema 1 or 2 that matches `gizlet.toml` (`kind`, `id`, `name`, `version`, `runtime`, `target`, `tier`, `entry`) and whose `entry` is an executable for the package's target: an ELF executable of that machine on Linux, a Mach-O executable of that CPU type (or a universal binary with that slice) on macOS, a PE image of that machine on Windows. Packages are at most 1 GiB; icon, cover and screenshots must be PNG, JPEG or WebP. Entry names must be ASCII or flagged UTF-8, match their local headers, carry no renaming extra field (Info-ZIP Unicode Path), be canonical relative paths (no absolute, empty, `.` or `..` segments) and must not land on the same place as another entry by case or Unicode form. No symlinks, devices, setuid files, encryption or ZIP64. Bytes a malware scan found infected (in any release) fail the release they are mirrored for. A release that fails is not served at all; one that passes is `ready`. Each re-index of a tag bumps the release's `revision`; a job only acts on the revision it was queued for, each mirror attempt writes its own R2 object and the first to finish is recorded with its sha256, so duplicate deliveries never pair one attempt's bytes with another's checksum; deciding a revision deletes the objects of the tag's older revisions, and a cron every 10 minutes queues again any release left in `pending`, `mirroring` or `checking` for 30 minutes.
- **Visibility** (`gizlets.visibility`, `src/db.ts`): `published` (it was called `unlisted`) until an admin lists it, which is the editorial approval; the checks never list a gizlet themselves. A published gizlet has its page and installs by link; Explore on the web shows it when its repository is public and its shown release passed the checks with no warnings. Its `visibility_reason` says why it is not listed: no release has passed its checks yet, the newest ready release's warnings (such as no icon or description), or `awaiting editorial approval`. `listed` gizlets are also in the lists handhelds browse (`GET /api/v1/featured`, `GET /api/v1/gizlets`). Admins set `published`, `listed`, `unpublished` (taken down for its content by the safety review) or `blocked` (malware: every file of it in R2 is deleted at once), which locks the visibility through later releases, or hand it back to the checks with `auto`, which leaves it published until it is approved again. Nothing of an unpublished or blocked gizlet is served: no page, sheet, API answer, download, short link, like or comment; `POST /api/v1/updates` reports it as `unpublished` or `blocked`. A blocked gizlet also cannot be published again; handed back, its downloads come from GitHub until it is mirrored again. `publish = false` in `gizlet.toml` (the `publish` column, set by `refreshLatest` from the shown and the newest release, failed or not) keeps a gizlet out of every list (`publicListed`, `webListed` and the developer's page) whatever an admin set, until a release drops it; the API reports it `unpublished` with `publish: false`, yet serves it like a published gizlet, so only a take-down or a block stops its installs and updates. Gizlets listed before approval was required (D1 migration `0005_kinds.sql`) stay listed as approved, and those `unlisted` before became `published` (`0013_community.sql`).
- **Developers** (`src/developers.ts`, the D1 `developers` table): a gizlet's developer is the owner of its repository, which publishing proves, so nobody claims a profile. Their name, bio, location, followers, website and social accounts are read from GitHub (`/users/<login>` and `/users/<login>/social_accounts`, through the Gizlet App's token where it is configured) when a page or the API first needs them, and again a day later in the background of a view. The picture is copied into R2 as a 128×128 PNG named by its hash (`/assets/developers/github.com/<login>/<hash>.png`), so pages, handhelds and mirrors load it from Gizlet. Links are recognised by host (`x.com`, `bsky.app`, `youtube.com`, ...), Mastodon by GitHub's provider name; a gizlet's page shows its own `[links]` first, then its developer's that it does not repeat. `/github.com/<owner>` is the developer's page: their profile, links, "Follow on GitHub" and their gizlets; only developers with a gizlet on the site have one.
- **Likes and comments** (`src/community.ts`, `src/community-ui.ts`, `public/static/community.js`): signed-in people like a published or listed gizlet once (`likes`), and comment on its page (`comments`), with one level of replies; a reply to a reply answers its comment. Comments are plain text of at most 2000 characters, at most 8 an account in 10 minutes and 60 a day; posting one takes `application/json`, so another site's form cannot post with a visitor's cookies. A comment by the gizlet's developer (its GitHub owner, or an admin or maintainer of its repository, by the linked GitHub account) is marked as theirs. Authors delete their own; admins delete anyone's. A deleted comment keeps its place, without its author or text, while it has replies. Each change recounts the gizlet's `like_count` or `comment_count` in the same batch, which gizlets carry as `likes` and `comments`, with their `fame`: downloads, plus 10 a like and 5 a comment, which cartridges show beside a flame.
- **Explore and sheets** (`src/explore.ts`, `src/categories.ts`, `public/static/sheet.js`): Explore shows published gizlets as cartridges beside a sidebar: everything, games, apps and tools, and services. Developers select their `subcategories` in `gizlet.toml` from Gizlet's list for that group. The sidebar counts the matches for each subcategory and offers sorting and a Store picks filter. On Explore, the home page and developers' pages a cartridge opens its gizlet in a sheet over the page, `/github.com/<owner>/<repo>?view=sheet`: its developer with their links, a like button, how to install it and a few screenshots, and the way to its full page and comments. The address becomes the gizlet's page while the sheet is open, so Back closes it.
- **Downloads** (`src/dl.ts`): only files `gizlet.toml` names (its packages once `ready`, and its art under its repository path), from R2. Package URLs from the API carry `?sha256=` and are cached as immutable; a plain package URL is cached for 5 minutes, and one whose sha256 no longer matches is 404. Downloads support `Range` and send `X-Checksum-Sha256`. Only the newest `KEEP_MIRRORED_RELEASES` (2) ready releases stay in R2; older downloads redirect to GitHub (a private repository's to a short-lived signed URL from the app, never cached).
- **Accounts** (`src/auth.ts`): [Better Auth](https://www.better-auth.com) on Postgres ([Neon](https://neon.tech) through Cloudflare Hyperdrive), at `/api/v1/auth/*` on `gizlet.io` (cookies or bearer tokens). Sign-in with email and password, GitHub, and the OAuth device flow for consoles. An email account has no session until its address is confirmed: sign-up mails a link (valid 24 hours) that confirms it and signs the user in, signing in unconfirmed is refused with `EMAIL_NOT_VERIFIED` and mails a new link, and signing up with a taken address answers like a new sign-up and mails the owner instead. Changing the address (`change-email`) mails a link to the new one, and the email changes once it is opened. Account mail goes out through Cloudflare Email Sending (the `MAIL` binding) from `hello@gizlet.io`, in the language of the request that caused it. For consoles, the console calls `POST /api/v1/auth/device/code` with `client_id` `gizlet-os`, shows the code, the user approves it at `gizlet.io/device`, and the console polls `POST /api/v1/auth/device/token` for a bearer token; that session records the client id, so the account lists its devices and can sign each out (`/api/v1/me/devices`). Signing in with GitHub never joins an existing email account implicitly; users link GitHub from `/account` (scopes `read:user`, `user:email`, `read:org`; the GitHub email may differ from the account's) and can unlink it unless it is their only way to sign in. The linked GitHub login and picture become the account's, and its token ties the account to the gizlets in the repositories of the user and their organizations (`GET /api/v1/me/gizlets`).
- **The account page** (`src/account.ts`, `public/static/account.js`): rendered on the server for the signed-in user (signed out, it sends them to sign in), in five tabs: profile (name, picture, email), handhelds (the ones they want, drawn as cards, and the devices signed in), their gizlets as cartridges with visibility and how the newest release's checks went, short links, and security (password, sign-in methods, GitHub, sign out).
- **Short links** (`src/links.ts`, the D1 `links` table): `gizlet.io/<id>` redirects to a gizlet's page. An id is 3 to 32 lowercase letters, digits and single hyphens, starting with a letter and ending with a letter or digit; the site's own paths and some words are reserved. A gizlet has one id at a time, which whoever has admin or maintain on its repository may set (GitHub is asked with their token each time), at least as long as their account's minimum (6 unless an admin changes it; raising it later keeps the ids they have). An id that is changed or removed keeps redirecting for 30 days, and nobody else can take it meanwhile. Links are bound to GitHub's repository id, so they follow a renamed repository and never lead to another repository created at the same path: setting one checks that GitHub's id at the path is the gizlet's (a gizlet indexed from the public web takes that id then), and refreshing a gizlet bound to an id asks GitHub which repository is at its path now, giving the gizlet the new id when it changed. For a private repository, which users' tokens cannot see, the Gizlet App reads the user's role there. A claim checks and writes in one D1 batch, and a unique index keeps one current id per gizlet. An unpublished or blocked gizlet's links lead nowhere. `/open` and `/api/v1/resolve` take short links too. Admins can set or take back any id.
- **Wanted handhelds** (`src/devices.ts`, the D1 `wants` table): signed-in users press *I want it* on handhelds Gizlet OS does not support yet, once per account, and press it again to take it back; we port the most wanted first. Signed out, the button opens a dialog whose sign-in comes back to `/install?want=<id>`, which records the want only if this browser started that sign-in from the dialog (the pending want is kept in `localStorage` for a day, as long as a sign-up's email link works), so opening such a link never records a want by itself. The Install table shows how many people want each handheld, and `/account` lists the user's own. A want outlives its handheld becoming supported until it is taken back; a new want for a supported one is `409 supported`.
- **Refresh** (`refreshGizlet` in `src/registry.ts`): every view of a gizlet (its API, share page or downloads) is answered from the registry at once and, when it was last checked at least `REFRESH_AFTER_SECONDS` (120) ago, refreshes it in the background: the repository's casing and privacy, its latest release (a new tag, or a changed `gizlet.toml` at the tag) and its score. The check time is claimed in one conditional `UPDATE` first, so a burst of views refreshes it once. A cron every 6 hours refreshes gizlets nobody viewed.
- **Marks, ratings and score** (`src/score.ts`): `awesome` is set by an admin; `scanned` means the packages of the newest ready release passed a malware scan, which a scanner reports with the admin token (a re-index of the tag clears it). An `infected` report fails the release in one transaction (a mirror job still running cannot mark it ready again) and records its packages' sha256: every other release with the same bytes (another tag or repository) is failed with it, and no later re-index serves them, whatever its `gizlet.toml` says. Signed-in users rate a gizlet 1 to 5 stars, one rating per account; developers cannot rate their own (by linked GitHub login). The `score` (0 to 100) ranks gizlets: 40 for ratings (the mean pulled towards 3 stars by 5 virtual votes), 25 for downloads (`log10(1 + downloads) / 4`, full at 10,000), 15 for passing the checks with no warnings (half with warnings), 10 for `scanned`, 10 for `awesome`. It is recomputed in one SQL statement whenever one of these changes, and on refresh (D1 has no `log10`, so only the download points are computed in the Worker).

## API

| Request | Answer |
| --- | --- |
| `GET /api/v1/featured?kind=&target=&tier=` | Hand-picked collections and automatic sections, listed gizlets only; a device passes what it can install |
| `GET /api/v1/gizlets?q=&kind=&category=&tag=&target=&tier=&mark=&sort=&scope=&limit=&cursor=` | Search, listed gizlets only (`scope=device`, the default), or what Explore shows (`scope=web`). `kind` is `app` or `service`, `category` (`game` or `app`) selects apps, `tag` selects a subcategory by ID or legacy alias, `mark` is `awesome` or `scanned`, `sort` is `updated` (default), `score`, `rating`, `downloads`, `likes` or `comments`. The `tags` response field lists canonical subcategory IDs. |
| `GET /api/v1/gizlets/github.com/{owner}/{repo}` | One gizlet, published or listed (indexes it on first sight; `403` `unpublished` or `blocked` otherwise), with its `developer` (`login`, `kind`, `name`, `bio`, `location`, `followers`, `github_url`, `page_url`, `avatar_url` as a 128×128 PNG, `links` of `{kind, name, url, shown}`). Gizlets carry `owner`, `kind`, `category` (`null` for a service), `marks`, `rating` (`average`, `count`), `score`, `likes`, `comments`, `fame`, `private` and `publish` (`false` when its `gizlet.toml` opts out of the lists; `visibility` is then `unpublished`, yet it is served) |
| `GET /api/v1/gizlets/github.com/{owner}/{repo}/comments?cursor=` | The newest 20 comments, each with its `replies`, and `next_cursor` for the next page; `count` is every comment that is not deleted |
| `GET /api/v1/developers/github.com/{owner}` | A developer (as in a gizlet's `developer`) and their gizlets with a page; `404` for an owner without one |
| `GET /api/v1/gizlets/github.com/{owner}/{repo}/releases[/{tag}]` | Releases, with `status` (`pending`, `mirroring`, `checking`, `ready`, `failed`), `revision`, `error`, `warnings` and `scan` |
| `GET /api/v1/gizlets/github.com/{owner}/{repo}/install?target=&tier=` | The package to install on a device, with the gizlet's `kind` and GitHub's `repository_id` (`409 not_ready` while checks run) |
| `POST /api/v1/updates` | Body `{"target", "tier", "installed": [{"repo", "repository_id", "id", "version"}]}` (at most 200; `repository_id` is the one `install` answered): each installed gizlet's `status`, `update` (with the `package`), `current`, `not_found`, `unpublished` or `blocked` (taken down), `unverified` (no `repository_id`: install it again), `repository_changed`, `no_package` or `id_changed`. Only the GitHub repository a gizlet was installed from updates it, even after another one takes its path, and only with the same `id` |
| `GET /api/v1/resolve?url=` | Any way of writing a repository, normalized; a short link on the site or a `SITE_DOMAINS` mirror (`gizlet.io/<id>`) resolves to its gizlet's repository, with `short_link` |
| `GET /api/v1/handhelds?status=&q=&page=` | Filters by `released`, `developing`, `voting`, or `unpicked` (40 per page). Each handheld belongs to one status. Old filter URLs still work. With no filter, returns the original tracked list. Results include `status`, its alias `progress`, `wants`, `estimated_release_date`, `can_vote`, and `download_url`. |
| `POST /api/v1/publish` | `202` with `status_url`; body `{"tag": "v1.2.3"}` or the tag from the token's ref |
| `/api/v1/auth/*` | Better Auth: `sign-up/email`, `sign-in/email`, `verify-email`, `send-verification-email`, `sign-in/social`, `link-social`, `sign-out`, `device/code`, `device/token`, `device`, `device/approve`, `device/deny`, ... |
| `GET /api/v1/me` | The signed-in user (with `link_min_length`), sign-in methods and their account ids (`accounts`, for `unlink-account`) |
| `GET /api/v1/me/gizlets` | The gizlets in the repositories of the user's GitHub account and organizations, any visibility, each with `checks` (`ready`, `checking`, `failed`, `none`), `release`, `link` and `can_link`; `github` is `ok`, `relink` (GitHub no longer takes the token) or `unavailable` |
| `PUT`/`DELETE /api/v1/me/gizlets/github.com/{owner}/{repo}/link` | Set (body `{"id"}`) or remove a gizlet's short link: `400 bad_link`, `reserved` or `too_short` (with `min_length`), `403 github_not_linked`, `forbidden` or `github_relink`, `409 taken` |
| `GET /api/v1/me/devices`; `DELETE /api/v1/me/devices/{id}` | Consoles signed in through the device flow; sign one out |
| `GET /api/v1/links/{id}` | Where a short link leads (`repo`, `share_url`, `current`, `expires_at`); a `404` says whether the id is `available` |
| `GET /api/v1/me/ratings`; `GET`/`PUT`/`DELETE /api/v1/me/ratings/github.com/{owner}/{repo}` | The user's ratings; one gizlet's (`PUT` body `{"stars": 1-5}`) |
| `GET /api/v1/me/wants`; `PUT`/`DELETE /api/v1/me/wants/{handheld}` | The handhelds the user wants, newest first (each with `wanted_at`); want one or take it back, answered with `{"handheld", "wanted", "wants"}` |
| `GET /api/v1/me/likes`; `PUT`/`DELETE /api/v1/me/likes/github.com/{owner}/{repo}` | The repositories the user likes, newest first; like a gizlet or take it back, answered with `{"repo", "liked", "likes"}` |
| `GET`/`POST /api/v1/me/comments/github.com/{owner}/{repo}`; `DELETE /api/v1/me/comments/{id}` | The ids of the user's comments on a gizlet; comment on it (`application/json` body `{"body", "parent_id"?}`, `201` with the comment; `400 empty` or `too_long`, `404 no_parent`, `429 rate_limited`); delete one of theirs |
| `POST /api/v1/admin/gizlets/github.com/{owner}/{repo}/visibility` | Listing approval and take-downs with `Authorization: Bearer $ADMIN_TOKEN` and body `{"visibility": "published" \| "listed" \| "unpublished" \| "blocked" \| "auto", "reason"?}` (`listing` and `unlisted` are taken as `listed` and `published`) |
| `DELETE /api/v1/admin/comments/{id}` | Delete anyone's comment, with the admin token |
| `PUT`/`DELETE /api/v1/admin/gizlets/github.com/{owner}/{repo}/marks/awesome` | The `awesome` mark (body `{"note"?}`), with the admin token |
| `POST /api/v1/admin/gizlets/github.com/{owner}/{repo}/releases/{tag}/scan` | A malware scan report, with the admin token: `{"result": "clean" \| "infected", "revision"?, "engine"?, "report_url"?, "note"?}`; `409` when the tag was indexed again since `revision` |
| `PUT`/`DELETE /api/v1/admin/links/{id}` | Set a short link (body `{"repo"}`), whatever its length and whoever has it; or take it back at once. With the admin token |
| `PUT /api/v1/admin/handhelds/{handheld}/port` | Set `{"progress": "developing" \| "voting" \| "unpicked"}` with the admin token. A developing handheld can have an `estimated_release_date` in `YYYY-MM-DD` format. Omit the date to keep it or pass `null` to clear it. Moving the device out of development clears the date. |
| `PUT /api/v1/admin/users/{user id or email}/link-min-length` | An account's shortest short link, body `{"min_length": 3-32}`, with the admin token |

Errors are `{"error": {"code", "message"}}`. A package's `size`, `sha256` and `url` are `null` until it is mirrored.

## Development

Requires Node 24, pnpm (`corepack enable pnpm`) and [Hurl](https://hurl.dev). No Docker: Postgres is [PGlite](https://pglite.dev).

```sh
pnpm install
pnpm dev                  # a local Gizlet with sample gizlets at http://localhost:8787
pnpm typecheck
pnpm test                 # unit tests, the Hurl suite, then the device simulation
pnpm test:unit            # tests/unit only
pnpm test:hurl            # the Hurl suite, then the device simulation
pnpm test:hurl 05-auth    # Hurl files matching a pattern
pnpm test:hurl sim        # the device simulation only
```

`pnpm dev` (`scripts/dev.sh`) needs no network or credentials: GitHub is the fixture server, Postgres is in memory, and a few sample gizlets (Rocket Snail from `tests/fixtures/repos/rocket-snail`, a service, one only published, one that fails its checks) are published and approved for listing on start. Every start is fresh. The local site, API and files use the production paths on `http://localhost:8787`. The admin token is `dev-admin`. Account mail is not sent on local runs: it is printed in the log, and `GET /api/v1/dev/mail?to=<email>` (local runs only) returns the newest one to an address with its link. Linking GitHub on `/account` goes to the fixture's GitHub, which offers its users: `fixture-dev` administers every `fixture-org` repository, `fixture-maintainer` maintains `hello-gizlet`, `fixture-viewer` only reads. On local runs Better Auth's requests to github.com and api.github.com go to the fixture server (`devGithubUrl` in `src/auth.ts`).

`pnpm test:hurl` starts the fixture server (`tests/fixtures/server.mjs`: a fake github.com, raw.githubusercontent.com, api.github.com as the Gizlet App sees it (installed on some repositories, one of them private) and as users of the OAuth app see it, and OIDC issuer serving `gizlet.toml` files and real `.gzl` zips, good and broken), an in-memory Postgres on port 18789 (`hyperdrive.localConnectionString` in `wrangler.jsonc`) and `wrangler dev` on 18787, applies both sets of migrations and runs `tests/hurl/*.hurl`, through the production site, API and asset paths. The Worker gets the fixture's app key, the fixture OAuth app and `REFRESH_AFTER_SECONDS=3`. Then `tests/sim/device.mjs` plays the whole loop as Gizlet OS will: a developer publishes, a player signs up and approves a console's code, and the console signs in with the device flow, opens the share link, downloads the package with a dropped connection and a Range resume, verifies its sha256 and unpacks it.

| Path | Holds |
| --- | --- |
| `src/index.ts` | Host routing, queue consumer, cron |
| `src/api.ts`, `src/dl.ts`, `src/site.ts` | The three hosts |
| `src/i18n.ts` | The site's languages (English, Simplified Chinese, Traditional Chinese, Japanese): `?lang=` (remembered in a `lang` cookie), else the cookie, else `Accept-Language`; every string of the pages and their scripts, and which of a gizlet's own `names`/`descriptions` to show |
| `src/home.ts` | The home page: the featured gizlets as cartridges, a box that opens any repository link (`/open?url=`), and how a gizlet is made |
| `src/explore.ts`, `src/categories.ts` | `/explore`: published gizlets with search and a sidebar of kinds, categories and genres (from tags), the order and the Store's picks, 24 a page (`EXPLORE_PAGE_SIZE`, 2 in the Hurl suite) |
| `src/devices.ts` | `/install`: desktop downloads and a searchable handheld list grouped by release, development, voting and community nomination. `/install/<id>` has the flash guide and `/flash/<id>` redirects to the writer. |
| `src/os-page.ts` | `/os`: Gizlet OS's rootfs, runtime and launcher, and a guide to the launcher (controls, Store, settings, date and time, storage, profiles, power, updates) with a contents list. Its screenshots in `public/static/os/` are WebP copies of Launcher captures from gizlet/os (`docs/screenshots/`, and Date & Time and Storage taken with the launcher's `GIZLET_SCRIPT`) |
| `src/gizlet-page.ts`, `src/markdown.ts` | A gizlet's page: cover, install link, like button, screenshots, its about page rendered from Markdown, comments, controls, its developer with their links, details and the developer's other gizlets, in its `color` (served as `/_theme/<hex>.css`, since the CSP allows no inline styles); and its sheet. Everything comes from the Worker and `dl.`, so it works through a mirror |
| `src/developers.ts`, `src/developer-page.ts` | Developers' GitHub profiles, links and pictures, and their pages |
| `src/community.ts`, `src/community-ui.ts`, `src/community-i18n.ts` | Likes and comments, the pieces of pages that show them and developers, and their strings in the site's languages |
| `src/account.ts`, `public/static/account.js` | `/account` and the data behind `/api/v1/me/gizlets` and `/api/v1/me/devices` |
| `src/links.ts` | Short links: the id rules, reserved words, claiming and resolving |
| `docs/gizlet-toml.md` | `gizlet.toml` and `manifest.json` |
| `src/registry.ts`, `src/mirror.ts`, `src/check.ts` | Indexing, refreshing, mirroring, static checks, visibility |
| `src/github.ts`, `src/pem.ts` | Reading GitHub through the Gizlet App or the public web, and as a signed-in user (their repositories, organizations and permissions); the app's key |
| `src/score.ts` | Marks, rating aggregates and the score |
| `src/auth.ts` | Better Auth options; one instance and connection per request |
| `migrations/d1/` | The registry (D1) |
| `migrations/pg/` | Accounts (Postgres); `node scripts/pg.ts generate <name>` writes the next one after changing `src/auth.ts` |
| `public/static/` | The site's stylesheet (no inline styles, as the CSP requires), Schibsted Grotesk in `fonts/` (SIL OFL), the pages' scripts (`community.js` for likes and comments, `sheet.js` for sheets) and the icon (`/favicon.ico` is served from here) |
| `design/` | Design notes, and the icon's sources and organization avatar in `icon/` |
| `tests/hurl/`, `tests/sim/`, `tests/prod/` | Local suite, device simulation, production smoke checks |
| `tests/fixtures/` | The fake GitHub; `repos/<name>` are fixture repositories written by hand, served as `fixture-org/<name>` |
| `scripts/dev.sh` | `pnpm dev` |

Run a mirror on your own domain with [Gizlet Mirror](https://github.com/gizlet/gizlet-mirror). Account emails use the mirror domain when it is listed in the `SITE_DOMAINS` repository variable and use `gizlet.io` otherwise.

Gizlet OS queries `sites.gizlet.io` for its DNS TXT table of country codes and mirror domains, such as `cn: gizlet.cc`. This hostname is reserved for TXT discovery. The Gizlet Worker serves the default Store API and OS releases at `gizlet.io`.

`/status` redirects to [Gizlet Status](https://status.gizlet.io), which runs independently and shows regional checks of the latest OS release API on `gizlet.io` and `gizlet.cc`.

## Credentials and deployment

Credentials are SOPS files encrypted to one age key:

| File | Contents |
| --- | --- |
| `secrets/deploy.enc.yaml` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `DATABASE_URL` (Neon's direct endpoint, not `-pooler`, for migrations) |
| `secrets/worker.enc.yaml` | Worker secrets, uploaded with each version by `wrangler deploy --secrets-file`: `ADMIN_TOKEN`, `BETTER_AUTH_SECRET`, `GITHUB_APP_PRIVATE_KEY`, and optionally `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |

Set `GITHUB_APP_PRIVATE_KEY` in `secrets/worker.enc.yaml` to the PEM generated in the [Gizlet GitHub App settings](https://github.com/organizations/gizlet/settings/apps/gizlet/key_pairs). Its client ID is `GITHUB_APP_CLIENT_ID` in `wrangler.jsonc`. Install the [Gizlet App](https://github.com/apps/gizlet/installations/new) on each private repository whose releases Gizlet Store should distribute, including repositories previously using gizlet-bot. PR triage uses its own gizlet-bot credentials.

The age identity is in the macOS login Keychain (service `io.gizlet.sops.age`, account = your user name) and in the repository secret `SOPS_AGE_KEY`. `scripts/sops.sh` uses whichever is available:

```sh
scripts/sops.sh edit secrets/worker.enc.yaml
pnpm cf deploy        # wrangler with the decrypted token
pnpm cf tail
```

CI follows the [gizlet/.github](https://github.com/gizlet/.github) setup, as in gizlet/os:

| Workflow | Does |
| --- | --- |
| `triage.yml` | On every pull-request push, gizlet-bot comments `/ci` and `/codex-review` for the head, which starts the two workflows below. A writer's comment with either command runs it again. GitHub-hosted, never checks out PR code. |
| `codex-review.yml` | The `Codex Code Review` check. GitHub-hosted. |
| `ci.yml` | The `CI` check: typecheck, a Worker bundle, the Hurl suite and the device simulation, with no secrets. On `main`, then the deploy: decrypt the credentials, apply the D1 and Postgres migrations, deploy with the Worker secrets and run `tests/prod`. |

Build, test and deploy run on the runner the `RUNNERS` organization variable maps to `linux-x64`, falling back to GitHub's Ubuntu runner. Comment-triggered workflows run their copy on `main`, so a pull request that changes them is tested by the old ones.

Cloudflare resources: Worker `gizlet` with custom domains for `gizlet.io` and `www.gizlet.io`, D1 `gizlet` and R2 bucket `gizlet-assets` (both in APAC), Queues `gizlet-mirror` and `gizlet-mirror-dlq`, Hyperdrive config `gizlet` for the Neon database (Singapore, direct endpoint) with query caching off, so a revoked session is never served from cache. Email Sending is enabled for `gizlet.io` (its bounce MX and SPF on `cf-bounce.gizlet.io`, DKIM and DMARC in the zone). The GitHub OAuth app's callback URL is `https://gizlet.io/api/v1/auth/callback/github`.

## Publishing featured content

Edit the `FEATURED_JSON` repository variable under **Settings → Secrets and variables → Actions → Variables**. The variable follows the same deploy flow as `SITE_DOMAINS`. In **Actions → CI → Run workflow**, select `main` and leave both inputs blank. The workflow validates the JSON before deploying it as a Worker binding. Only repository users with write access or higher can dispatch the workflow.

```json
[
  {
    "id": "hero",
    "title": "Featured",
    "layout": "hero",
    "repos": ["gizlet/little-prince"]
  },
  {
    "id": "staff-picks",
    "title": "Staff picks",
    "titles": { "zh-CN": "编辑精选" },
    "repos": ["gizlet/overeaten", "gizlet/browser"]
  }
]
```

The arrays set collection and repository order. The optional `titles` object supplies translations. Layout defaults to `row` and also accepts `grid` or `hero`, with at most one hero collection. The homepage shows the first eligible hero entry. Repositories must be listed and have a ready release to appear. When the variable is unset or `[]`, the homepage uses its automatic lists and recent hero fallback. The normalized JSON must fit the Worker's 5 KB binding limit.

## License

[Apache-2.0](LICENSE)
