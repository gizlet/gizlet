# gizlet.toml and manifest.json

A gizlet is described by one file its developer writes, `gizlet.toml` at the root of its repository (or of its project folder, for a [hosted gizlet](hosted-publish.md) published from a computer). Its build generates `manifest.json` inside each `.gzl` package from it. Nothing else describes a gizlet: the registry reads `gizlet.toml` at the release's tag, and a device reads only the package's `manifest.json`.

| File | Written by | Where | Read by |
| --- | --- | --- | --- |
| `gizlet.toml` | The developer | Repository root, at the release tag | The build, and the registry (the store page, search, which packages exist) |
| `manifest.json` | The build | Root of each `.gzl` | The device (installing and running), and the registry's checks |

A worked example is [tests/fixtures/repos/rocket-snail/gizlet.toml](../tests/fixtures/repos/rocket-snail/gizlet.toml). The parser is `parseGizletToml` in [src/schema.ts](../src/schema.ts).

## gizlet.toml

```toml
id = "io.gizlet.rocket-snail"
name = "Rocket Snail"
version = "0.1.0"
category = "game"
description = "The slowest racer in the galaxy straps on a rocket."
subcategories = ["racing", "arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"
cover = "store/cover.jpg"
pattern = "store/pattern.png"
screenshots = ["store/screenshots/planet.jpg", "store/screenshots/slingshot.jpg"]

[names]
zh-CN = "火箭蜗牛"

[descriptions]
zh-CN = "银河系最慢的赛车手绑上了火箭。"

[links]
website = "https://rocket-snail.example"
x = "https://x.com/rocketsnail"
discord = "https://discord.gg/rocketsnail"

[about]
en = "store/about.en.md"
zh-CN = "store/about.zh-CN.md"

[[controls]]
button = "a"
action = "Fire the rocket"
actions = { zh-CN = "点火加速" }

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/rocket-snail"
```

### Fields

| Field | Required | Rules |
| --- | --- | --- |
| `id` | yes | Reverse-DNS, lowercase: `io.gizlet.rocket-snail`. Never changes; a device keeps saves under it |
| `name` | yes | At most 80 characters |
| `version` | yes | The tag `v<version>` is a stable release. When `version` has no `-` or `+` suffix, the tag `v<version>-<prerelease>` (such as `v0.4.2-dev.17`, as CI tags a development release) is a development release of it. Either way the release's version is its tag without the `v`, and so is the version in its package names and `manifest.json`. See [Channels](#channels) |
| `kind` | no | `app`, `service`, or `runtime`; `app` if left out. See [Kinds](#kinds) |
| `category` | no | How the store groups a foreground app. Choose `game` or `app` (default). Services and runtimes omit this field. |
| `platform` | no | Foreground apps (`kind = "app"`, both `category = "game"` and `category = "app"`): `native` (default when omitted), `port`, `portmaster`, `nes`, `snes`, `gb`, `gba`, `pce`, `wswan`, `psp`, `dc`, `naomi`, `atomiswave`, `fbneo`, `neogeo`, `mame`, `md`, `sms`, `gg`, `sega32x`, `segacd`, `saturn`, `psx`, `n64`, `nds`, `atari2600`, `lynx`, `ngp`, `msx`, `vb`, `gw`, `pico8`, `dos`, `j2me`, `openbor`, or `easyrpg`. Use `port` for ported games whose game data is separate and supplied via `[[assets]]` (copyrighted data must use `download = false` local slots; `supertux` and self-contained apps remain `native`); `portmaster` is kept for backwards compatibility. Disallowed for `service` and `runtime`. Stored for platform filtering and copied into `manifest.json` |
| `description` | no | One or two sentences, at most 500 characters. Without one the gizlet is not listed |
| `subcategories` | no | List of supported IDs for the gizlet's kind and category. See [Subcategories](#subcategories) |
| `tags` | no | Deprecated. When `subcategories` is absent, the registry maps recognised legacy tags to subcategory IDs and ignores the rest |
| `color` | no | `#RRGGBB`: the gizlet's own colour, for its cartridge on the store's shelves, its page and the launcher. Without one, the store picks one of five shell colours per repository |
| `license` | no | An SPDX expression (`MIT`, `Apache-2.0 OR MIT`), at most 64 characters |
| `runtime` | no | The Gizlet runtime a dynamically linked entry needs; `1`, the only one today, if left out |
| `publish` | no | `true` (the default) or `false`. `false` keeps the gizlet out of every list: the Store's search and featured lists on handhelds, Explore and its Store picks, and the developer's page, even if an admin listed it. Its page, installing by link and updates keep working. See [Listing](#listing) |
| `icon` | no | Repository path of a square PNG, JPEG or WebP, at least 256×256. Without one the gizlet is not listed |
| `cover` | no | Repository path of a 16:9 image, at least 1280×720: the top of the store page |
| `pattern` | no | Repository path of a square PNG or WebP tile with transparency, 512×512, repeated over `color` across the top of the gizlet's page (every 256 CSS pixels) and on its cartridge's shell (every 128). Keep it faint and light (a few tens of KB): the page's text sits on the left, over a scrim |
| `screenshots` | no | Up to 8 repository paths of 4:3 images: real captures of the game at 1024×768 (or a larger 4:3 size such as 1280×960), which the Store scales down to 640×480 for the R36S. Not renders or key art; that belongs in `cover` |
| `[names]`, `[descriptions]` | no | `name` and `description` per language tag (`zh-CN`, `ja`, ...) |
| `[links]` | no | The gizlet's site and accounts, shown on its page before the website and social accounts of its developer's GitHub profile: `website`, `x`, `bluesky`, `mastodon`, `youtube`, `twitch`, `discord`, `bilibili`, `weibo`, `xiaohongshu`, `itch`, `steam`, `patreon`, `kofi`, `afdian`. Each is an `https://` URL of at most 300 characters; except for `website` and `mastodon`, it must be on that service's own domain (`x` on x.com or twitter.com, `discord` on discord.gg or discord.com, ...) |
| `[about]` | no | Per language tag, the repository path of a Markdown file: the long description on the store page |
| `[[controls]]` | no | Up to 12: `button` (`dpad`, `a`, `b`, `x`, `y`, `l`, `r`, `start`, `select`), `action` (at most 60 characters) and `actions` per language |
| `[[assets]]` | no | Up to 8 asset slots mounted across one or more `[[packages]]` entries: `{ name, mount?, kind?, download?, required?, title?, titles?, detect? }`. Disallowed for `kind = "runtime"`. Every declared slot must be referenced by at least one package. See [Asset slots and optional DLC](#shared-asset-packs) |
| `[[packages]]` | yes | 1 to 32 packages, below |
| `hosted` | no | `gizlet.io/<owner>/<slug>`, in lower case: this project is a [hosted gizlet](hosted-publish.md), published by uploading it to that address rather than from GitHub. A build uploaded there must have it or leave it out; a GitHub release that has it fails to index. Its `version` must be a plain `X.Y.Z`; each upload becomes the development release `<version>-dev.<build>` (see [Versions and builds](hosted-publish.md#versions-builds-and-the-explicit-stable-pointer)). It is not written into `manifest.json` |
| `web_play` | no | A public app without a web package can set `true` to add **Play online** to its cartridge, opening the repository's GitHub Pages game (`https://OWNER.github.io/REPO/`) in a separate window. An app whose release has a [web package](#web-packages) gets **Play online** for the gizlet.io player instead, and needs no `web_play`. Disallowed for `service` and `runtime` |
| `background` | no | Apps only: `["audio"]` lets the app keep playing on Gizlet OS after the player leaves it for the home screen. `audio` is the only value; a service or runtime with this field, or any other value, is an error. Copied into `manifest.json`. See [Background](#background) |
| `permissions` | no | Apps only: what the app may ask of Gizlet OS beyond what every app may, from `apps.read`, `apps.launch`, `status.read`, `system.open`, `device.control`, `fs.external`, `saves.manage`, `packages.manage`, `assets.scan` and `store.install`, each listed once. A service or runtime with this field, or any other value, is an error. Copied into `manifest.json`. See [Permissions](#permissions) |

Unknown keys are refused, so a misspelt field is an error rather than silently ignored.

Repository paths are relative to the repository root, `/`-separated, with no empty, `.` or `..` parts, and each part made of letters, digits and `._+-`. The registry reads them at the release tag and mirrors them, at most 10 MiB each. Art may be anywhere in the repository; `store/` is the convention.

### Game compatibility and artwork

For a launcher that needs the player's copy of a game, identify the supported title and version in plain text. Use `description` to say what the launcher provides and which files the player needs. Declare those files in [local asset slots](#shared-asset-packs) with `download = false` and `required = true`. Do not bundle or link to unauthorized copies.

Check the rights to `icon`, `cover`, `screenshots` and images in `about` separately. A launcher’s open-source license and the absence of a ROM do not grant permission to display third-party artwork. Check that you own the rights, have permission for that use or can rely on an applicable legal exception. When in doubt, use an original icon and omit unverified images. See the [Copyright & Intellectual Property Policy](https://gizlet.io/dmca#game-compatibility).

### Kinds

`kind` says what a gizlet's packages are, and so how a device treats them:

| Kind | Is | On a device |
| --- | --- | --- |
| `app` | A foreground program the player opens, including games and learning apps | Installed and shown on the launcher's shelf; it takes the screen while it runs |
| `service` | A background program with no screen of its own | Never shown or started as an app. From Gizlet OS v0.4.0, `gizlet install` installs it, systemd runs it in the background, and it starts at boot unless that is turned off in Settings → Services or with `gizlet service`. Earlier releases refuse to install one. The folders and environment it gets, its update and uninstall behavior are in [Services](https://github.com/gizlet/os/blob/main/launcher/README.md#services) |
| `runtime` | A shared runtime, interpreter, engine or emulator rootfs mounted for apps or other runtimes | Forced out of Store discovery (Explore, featured lists, search and rankings), yet installable and resolvable by exact key as a dependency of `runner` or `runtimes`. Disallows `category`, `subcategories`, `tags`, `background`, `permissions`, `web_play`, `settings`, `capabilities`, `runner`, `args`, `payload` and `platform` |

### Background

```toml
background = ["audio"]
```

An app that plays music, radio or other audio declares `background = ["audio"]`. On Gizlet OS its FN menu then offers to go back to the home screen and keep playing: the app's process keeps running with its sound while the launcher takes the screen, and comes back where it was. Only an app that declares it is ever sent to the background. The app reports what it plays and handles play, pause and the other media commands through the raylib (`gizlet_app.h`), rayui (`media`) or Flutter (`GizletMediaSession`) media session API; see the [gizlet-dev skill](https://github.com/gizlet/skill/tree/main/skills/gizlet-dev). Gizlet OS keeps one app in the background at a time, only while it plays, and ends it after 10 minutes paused or stopped.

`audio` is the only value. Only `kind = "app"` may have the field: a service already runs in the background. The build copies it into each package's `manifest.json` as `"background": ["audio"]`. The API returns it for every gizlet (`"background": ["audio"]`, or `[]` without one), and the store page shows a **Background audio** badge. Gizlet OS releases from before background play ignore the field.

### Permissions

```toml
permissions = ["apps.read", "apps.launch", "status.read", "system.open"]
subcategories = ["launcher"]
```

An app lists what it will ask of Gizlet OS beyond what every app may. Installing grants none of them: on the handheld, each profile turns them on one by one in the app's details, a permission a new version adds starts off, and kids mode never gives `fs.external`, `saves.manage`, `packages.manage`, `assets.scan` or `store.install`. The app asks for what it was granted over the socket in `GIZLET_HOST_SOCK`, or with `gizlet host`; see [Custom launchers](https://github.com/gizlet/os/blob/main/launcher/README.md#custom-launchers).

| Permission | Lets the app |
| --- | --- |
| `apps.read` | List the installed apps, with their icons and last play, and hear how the last app it started ended |
| `apps.launch` | Hand the screen to another installed app, or bring back the one playing in the background |
| `status.read` | Read the battery, network, Bluetooth, volume, brightness, what plays and the Store's downloads |
| `system.open` | Open a page of the built-in Launcher: its home, Settings, the Store, profiles, power |
| `device.control` | Set the volume and brightness, control what plays, cancel a download, sleep |
| `fs.external` | Manage files on the TF2 card, USB drives and, on handhelds with a `GIZLETDATA` partition, the system card's data partition (`/media/tf1`), except its top-level `apps/` folder |
| `saves.manage` | Back up, restore and clear any app's saves in the profile, each after the player confirms |
| `packages.manage` | Install a `.gzl` from a file and uninstall apps, each after the player confirms |
| `assets.scan` | List mounted storage volumes' L1 file index status, trigger an L1 index refresh, and run stateless read-only rule matching from a rules file inside the app's own package without modifying system asset rules or bindings |
| `store.install` | Request sequential installation of one or more Store packages through the handheld's `store_jobs` queue, after a single player confirmation |

An app that declares `apps.read` or `apps.launch` can be chosen as a profile's home screen, in place of Gizlet OS's own; give such an app the `launcher` subcategory. The subcategory puts it on the Launchers shelf, of its own beside apps and services: Explore's Launchers category and the Launchers shelf in the handheld's Store and My Pocket, and on no runtime platform (not under Native). An app with the `launcher` subcategory (or a legacy `launchers` or `home-screen` tag) and neither of those two permissions is refused, so everything on the shelf can be a home screen. An app that only reads or starts apps, such as a game collection or installer, leaves the `launcher` subcategory out. Browsing the public Store API at the origin `gizlet network site` prints needs no permission; queuing Store installs through the handheld's `store_jobs` broker uses `store.install`.

Only `kind = "app"` may have the field, each permission once. The build copies it into each package's `manifest.json` as the same list, and Gizlet OS refuses a package whose manifest names a permission it does not know or names one twice. The API returns it for every gizlet (`"permissions": ["apps.read", ...]`, or `[]` without one), and the store page lists them before the app is installed. Gizlet OS releases from before permissions ignore the field, so the app gets none of them there.

### Subcategories

Choose zero or more IDs from the row for your gizlet. Explore shows them as tag filters below the category list. Publishing refuses unknown IDs and IDs under a different category. Omitting the field, or setting `subcategories = []`, leaves the gizlet in its main category unless legacy `tags` supply a subcategory when the field is absent.

| Main category | Subcategory IDs |
| --- | --- |
| `category = "game"` | `action`, `adventure`, `arcade`, `puzzle`, `platformer`, `rpg`, `racing`, `shooter`, `strategy`, `sports`, `simulation`, `casual`, `emulator` |
| `category = "app"` (default) | `media`, `reading`, `productivity`, `learning`, `utility`, `developer`, `launcher` (needs `apps.read` or `apps.launch` in [`permissions`](#permissions)), `installer` (handheld Store Installers shelf) |
| `kind = "service"` | `network`, `sync`, `server` |

The registry defines the IDs, their translated names and the legacy tag aliases in [src/categories.ts](../src/categories.ts). For example, the old game tag `logic` maps to `puzzle`. Write `subcategories = ["puzzle"]` for new releases.

Learning apps use `category = "app"` and `subcategories = ["learning"]`. The registry also reads earlier releases that used the category `learning` or the subcategory `education` and returns the canonical app category and learning tag.

Handheld Store installers use `category = "app"` and `subcategories = ["installer"]` (legacy alias `installers`), typically alongside `permissions = ["apps.read", "apps.launch", "assets.scan", "store.install"]`. Like `launcher`, `installer` occupies a disjoint shelf of its own: it is counted separately under `platform_awesome_counts.installer`, queried via `GET /api/v1/gizlets?category=installer` (or `tag=installer`), and excluded from runtime platform filters (`platform=native`, etc.) and ordinary `category=app` / `category=game` queries. Installers are intended only for the handheld Store and are omitted from Web Explore's default views and counts (direct item URLs and explicit API `category=installer` queries remain accessible).

### Packages

```toml
[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/rocket-snail"
```

| Field | Rules |
| --- | --- |
| `target` | A target triple: `aarch64-unknown-linux-gnu`, `aarch64-unknown-linux-musl`, `x86_64-unknown-linux-gnu`, `aarch64-apple-darwin`, ... |
| `tier` | `lite` (runs on every device) or `full` (needs a full-tier device) |
| `entry` | Canonical relative path to the executable (`app` and `service` required; optional for `runtime`, which may live inside `rootfs`). When an `app` declares `runner`, `entry` may be a script, ROM, ISO or data path (no ELF check); if `payload` is declared, `entry` lives inside `payload` and need not appear in the outer zip. On macOS and Windows without `runner`, `.wasm` must be a hosted game module; for `wasm32-unknown-emscripten`, the HTML page the web player opens |
| `settings` | Services: the path inside the package of the service's settings program, its own full-screen interface for signing in and changing its configuration, which the launcher opens like an app. Gizlet OS v0.4.30 and newer require one: they refuse to install a service without it and show an installed one as needing an update. Earlier releases ignore it. What it gets and how it runs are in [Settings](https://github.com/gizlet/os/blob/main/launcher/README.md#settings). Apps and runtimes have none |
| `rootfs` | Apps (optional) and runtimes (required): a canonical relative path inside the package to a SquashFS image (`hsqs` magic, stored as a regular file), such as `rootfs = "runtime.sqfs"`. Services have none |
| `capabilities` | Services: the kernel capabilities the service runs with, from `CAP_NET_ADMIN`, `CAP_NET_BIND_SERVICE` and `CAP_NET_RAW` only, each at most once, such as `capabilities = ["CAP_NET_ADMIN"]`. A service that leaves it out (or lists none) runs with none. Publishing refuses any other capability, and so do handhelds when installing. Apps and runtimes have none |
| `runner` | Apps only: canonical lowercase Gizlet source key (`github.com/<owner>/<repo>` or `gizlet.io/<owner>/<slug>`) of a `kind = "runtime"` package that declares an `entry`. Auto-included in the package's runtime dependencies |
| `runtimes` | Apps and runtimes: deduplicated list of up to 16 canonical lowercase source keys referencing `kind = "runtime"` dependencies. Transitive dependencies are resolved topologically without cycles on publish/submit and in `/install` and `/updates` |
| `args` | Apps with `runner` only: list of up to 32 string arguments passed to the runner |
| `payload` | Apps with `runner` only: canonical relative path inside the `.gzl` to a SquashFS payload (`hsqs` magic, regular file) holding the game assets and `entry` |
| `mount_names` | Runtimes only: list of up to 16 single-segment filenames (no `/` or `..`, e.g. `["frt_3.5.2.squashfs"]`) for mounting the runtime SquashFS image |
| `assets` | Apps and services: deduplicated list of `[[assets]]` slot names mounted into this package. Uses `schema = 4` when all referenced slots are hosted required directories with no Schema 5 metadata, and automatically upgrades to `schema = 5` otherwise |

Each `target` and `tier` pair appears once. Its package is the release asset named

```
<id>-<version>-<target>-<tier>.gzl
```

for example `io.gizlet.rocket-snail-0.1.0-aarch64-unknown-linux-gnu-lite.gzl`, and for the development release tagged `v0.1.0-dev.12`, `io.gizlet.rocket-snail-0.1.0-dev.12-aarch64-unknown-linux-gnu-lite.gzl`: `<version>` is the release's version, from its tag. The registry finds packages by that name, so it needs no GitHub API. It learns their size and sha256 while it mirrors them; a release becomes installable once every package is mirrored and checked. For `kind = "app"`, the compressed sizes of all `.gzl` packages in one release, across targets and tiers, must add up to the publishing user's configured limit. The default is 100 MiB, and staff can change it per user or per gizlet in the Dashboard. This aggregate cap does not include separate `.gzla` asset packs.

### Shared asset packs

Large cross-platform assets (textures, audio, levels, models), optional DLC packs, and local user-supplied game data / ROMs are declared under `[[assets]]` (up to 8 slots per gizlet). A port whose copyrighted game data the player supplies sets `platform = "port"`, ships its own launcher as `entry`, and mounts the data from a `download = false` slot:

```toml
platform = "port"

[[assets]]
name = "gamedata"
title = "Game Data"
titles = { zh-CN = "游戏数据" }
mount = "gamedata"
kind = "dir"
download = false
required = true

[[assets.detect]]
dirs = ["gtasa", "gtasa_zh"]
files = ["libGTASA.so", "CINFO.BIN"]

[[assets]]
name = "zh-patch"
title = "Chinese UI Pack"
titles = { zh-CN = "简体中文界面扩展包" }
mount = "patches/zh"
download = true
required = false

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/launch"
assets = ["gamedata", "zh-patch"]
```

- Each `[[assets]]` slot has a lowercase `name` (`^[a-z0-9][a-z0-9._-]{0,31}$`) and an optional relative `mount` path (default `""`, never `.gizlet` or `.gizlet/*`; must be non-empty when `kind = "file"`).
- `kind` defaults to `"dir"`; `"file"` targets a single local file (or single-file ROM inside a `.zip`) and requires `download = false` (hosted `.gzla` Schema 1 packs are directory archives; to host a single file online, use `kind = "dir"` with its parent directory as `mount`).
- `download` defaults to `true` (hosted as versionless `<id>-assets-<name>.gzla`, validated as `.gzla` Schema 1 with `asset.json` and `CHECKSUMS`, up to 2 GiB compressed; combined unpacked size across `.gzl` + mounted `.gzla` is at most 4 GiB and 20,000 entries, or 512 MiB for `wasm32-unknown-emscripten`). When `download = false`, no `.gzla` is built or uploaded (0 B R2 storage), `manifest.json` omits `size`/`sha256`, and non-empty `mount` paths must not collide with `.gzl` entries (`mount = ""` overlays cleanly at the app root). When a package sets `runner` without `payload`, `entry` may live inside a required (`required = true`) `download = false` slot's `mount` or a required hosted `.gzla` pack.
- `required` defaults to `true`. Setting `required = false` marks an optional DLC slot (not downloaded automatically on install; listed on the Store page with its title and size). Apps with any `required = true` + `download = false` slot show a "Local game data required" badge, stay out of Store/Home/Awesome shelves (appearing in My ROMs instead), and disable `/play/`.
- `generic` defaults to `false`. Setting `generic = true` on a single `[[assets]]` slot defines a **platform-wide ROM auto-discovery descriptor** GZL: a runtime author publishes one descriptor per non-native `platform` (with `kind = "app"`, `kind = "file"`, `download = false`, `required = true`, non-empty `[[assets.detect]]`, and every referencing package declaring `runner`, `entry == mount`, and no `rootfs`/`payload`) so Gizlet OS automatically discovers and launches unmatched local ROMs for that platform using the shared runner—each with isolated saves—while exact game gizlets still take precedence. In `generic = true` mode, `[[assets.detect]]` allows optional `dirs` (<= 8 single-segment folder hints) and `exclude` (<= 8 filenames/relative paths, e.g. BIOS archives) alongside `extensions` and `checks`, and forbids `sha256`.
- `title` (<= 80 chars) and `titles` (language map, <= 80 chars each) label the slot in Launcher UIs.
- `[[assets.detect]]` (up to 4 declarative rules) lets Launchers discover local directories or files (including `.zip` ROMs) without running code. In `dir` mode, `files` (1–16 normalized relative paths) is required, with optional `dirs` (<= 8 single-segment names), `exclude` (<= 8), `root`, `steam_app_id`, and `checks` (<= 4, each naming a `file` from `files`). In `file` mode, `extensions` (1–8 lowercase dot-prefixed strings) is required, with optional `sha256` (<= 16 lowercase 64-hex digests) and `checks` (<= 4, no `file`). Each check specifies one or more O(1) primitives: `min_bytes`/`max_bytes`, `offset` (0–1 MiB) + `equals` (string or 1–16 strings, each <= 64 UTF-8 bytes), `contains` (<= 64 UTF-8 bytes) + optional `head_bytes` (1–65536, default 4096), `zip_entries` (1–8 paths), or `head_sha256` (1–16 digests). Within one package, locally mountable slots (`download = false` or declaring `detect`) must have non-overlapping `mount` paths.
- **Minimal schema & client gating**: packages referencing only pure Schema 4 slots (`download = true`, `required = true`, `kind = "dir"`, no `title`/`titles`/`detect`) stay `schema = 4` (`packages.split = 1`); packages using any Schema 5 feature automatically upgrade to `schema = 5` (`packages.split = 2`). Clients pass `split=1` (Schema 4) or `split=2` (Schema 5) on Store list/install endpoints and `"split": 1 | true | 2` on `POST /api/v1/updates`; older clients receive `409 launcher_upgrade_required` on `/install` and `status: "launcher_upgrade_required"` on `/updates`.

### Web packages

An app can add a package for the browser:

```toml
[[packages]]
target = "wasm32-unknown-emscripten"
tier = "full"
entry = "index.html"
```

It holds the page `entry` names and every file the page loads, with `manifest.json` and `CHECKSUMS` like any package, at most 512 MiB. When the shown release has one, **Play online** opens `gizlet.io/play/github.com/<owner>/<repo>`: a handheld case around the game, whose files the same host serves out of the mirrored package under `/play/github.com/<owner>/<repo>/<tag>/`. Refer to the package's own files with relative paths; the one root path a page uses is `/sdk/input/1.js`.

- The game runs in a frame sandboxed without `allow-same-origin`: it has no cookies, `localStorage` or IndexedDB of its own, and its page may load only files from the site's host (its own package's, and gizlet-input from `/sdk/input/1.js`), `data:` and `blob:` URLs.
- It reads the controls through gizlet-input, [gizlet/device-input](https://github.com/gizlet/device-input)'s web module: `guest().poll()` gives the Gizlet buttons, sticks and triggers, mapped by the player's settings at `gizlet.io/controllers`. The player page keeps the focus and reads the keyboard, controllers and on-screen buttons; a game never reads keys itself. Text entry inside web packages uses the app's own on-screen keyboard driven by `guest().poll()`; starting in `2.0.0`, `/sdk/input/1.js` intentionally removed host `textMode` / `nextChar()` forwarding (keeping no-op stubs so older packages never throw) to prevent IME and keyboard lockups.
- It keeps saves through `guest().storage`, which the player stores for it; wait for `guest().ready` before reading them.

## manifest.json

Desktop packages can use a [hosted game](https://github.com/gizlet/skill/tree/main/skills/gizlet-dev/assets/hosted-game) entry. The Store checks that its core WebAssembly module is at most 4 MiB and has zero imports. The Launcher supplies the game window and profile's logical controls through the bundled player.

The build writes it at the root of each `.gzl`, beside `CHECKSUMS` (the SHA-256 of every other file in the package, one `<hex>  <path>` line each). It is `gizlet.toml`'s device-facing fields plus the package's own `target`, `tier`, `entry` and, when its `[[packages]]` entry declares them, `rootfs` for an app and `settings` and `capabilities` for a service, under a `schema` number that says how to read it. A packer that copies a fixed list of fields from `[[packages]]` must include `rootfs` and `capabilities`.

### Schemas

| `schema` | `kind` | Means |
| --- | --- | --- |
| `1`, or left out | Not needed; if present, it must be `app` | An app. Every package built before schema 2 is one, and stays valid |
| `2` | Required: `app` or `service` | The kind it names |
| `3` | Required: `app`, `service`, or `runtime` | Schema 3 format supporting `kind = "runtime"`, `platform`, `runner`, `runtimes`, `args`, `payload` and `mount_names` |
| `4` | Required: `app` or `service` (disallowed for `runtime`) | Split asset packages: adds required non-empty `assets: [{ name, mount, sha256, size }]` referencing the mounted hosted `.gzla` packs |
| `5` | Required: `app` or `service` (disallowed for `runtime`) | Schema 5 asset slots: extends `assets[]` with `kind`, `download`, `required`, `title`, `titles`, and `detect` (`download = false` slots omit `size` and `sha256`) |

A build writes schema 1 or 3 for an app (schema 2 with `"kind": "app"` is equally valid), schema 2 or 3 for a service, **must write schema 3** for a `runtime`, **must write schema 4** when the package references only Schema 4 hosted `assets`, and **must write schema 5** when any referenced `[[assets]]` slot uses Schema 5 fields (`kind = "file"`, `download = false`, `required = false`, `title`, `titles`, or `detect`). Readers refuse any other schema, a schema 2/3/4/5 manifest without `kind`, a schema 4/5 `runtime`, a schema 4/5 manifest without `assets`, and a schema 1 manifest whose `kind` is not `app`. The kind must match `gizlet.toml`'s, and all declared schema 3/4/5 fields (`platform`, `runner`, `runtimes`, `args`, `payload`, `mount_names`, `assets`) must match `gizlet.toml` and the release's `.gzla` digests.

An app, schema 1:

```json
{
  "schema": 1,
  "id": "io.gizlet.rocket-snail",
  "name": "Rocket Snail",
  "names": { "zh-CN": "火箭蜗牛" },
  "version": "0.1.0",
  "description": "The slowest racer in the galaxy straps on a rocket.",
  "descriptions": { "zh-CN": "银河系最慢的赛车手绑上了火箭。" },
  "color": "#7b4dff",
  "runtime": 1,
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "entry": "bin/rocket-snail",
  "icon": "icon.png"
}
```

An app with `background = ["audio"]` in `gizlet.toml` has the same line in its manifest:

```json
{
  "schema": 1,
  "id": "io.gizlet.night-radio",
  "name": "Night Radio",
  "version": "1.0.0",
  "runtime": 1,
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "entry": "bin/night-radio",
  "icon": "icon.png",
  "background": ["audio"]
}
```

An app with `permissions` has the same list in its manifest, such as `"permissions": ["apps.read", "apps.launch"]`.

A service, schema 2:

```json
{
  "schema": 2,
  "kind": "service",
  "id": "io.gizlet.clock-sync",
  "name": "Clock Sync",
  "version": "1.0.0",
  "runtime": 1,
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "entry": "bin/clock-sync",
  "settings": "bin/clock-sync-settings"
}
```

An app whose `[[packages]]` entry declares a root filesystem has `"rootfs": "runtime.sqfs"` beside its `entry`, and a service that declares capabilities has them as a list, such as `"capabilities": ["CAP_NET_ADMIN"]`.

`icon` is a canonical relative `.png`, `.jpg` or `.webp` path inside the package (the build copies `gizlet.toml`'s icon there). Whenever `gizlet.toml` declares `icon`, every installable app or service package (non-`runtime`, non-`wasm32-unknown-emscripten`) must set `icon` in `manifest.json` and include that image file in the `.gzl`. The other fields have the same names and rules as in `gizlet.toml`. An app can include its `category` so the Launcher can group sideloaded packages. Store-only fields (`subcategories`, `tags`, `cover`, `screenshots`, `about`, `controls`, `license`, `publish`) are left out.

The registry fails a package whose `manifest.json` is missing, is not a JSON object, has a schema or kind it cannot read (above), differs from the release's tag in `version` (the tag without its `v`, `0.4.2-dev.17` for `v0.4.2-dev.17`), or differs from `gizlet.toml` in `kind`, `id`, `name`, `platform`, `runtime`, `target`, `tier`, `entry`, `settings`, `background` (left out on either side means `[]`), `permissions` (compared as a set, left out meaning `[]`; the manifest must list each once), `rootfs`, `capabilities` (compared as a set), `runner`, `runtimes`, `args`, `payload` or `mount_names`, omits `icon` when `gizlet.toml` declares one (for installable apps and services), has malformed `icon`, `color`, `description`, `names`, `descriptions`, `category`, `tags` or `memory_tier` fields, names an `icon` file missing from the package or not a valid PNG/JPEG/WebP image, one whose `entry` (when required and not runner-backed) is not an executable for its target, one without its `settings` file, and a `rootfs` or `payload` that is not a SquashFS image stored as a regular file in the package. It also fails an app whose manifest declares `capabilities`, a service whose manifest declares `rootfs`, `capabilities` outside the three allowed or listed twice. Invalid `gizlet.toml` fields, or unresolved/non-ready/non-`runtime`/cyclic dependencies on `POST /api/v1/publish` or hosted submit/promote, are refused before mirroring.

## Users and permissions

On Gizlet OS releases that run apps and services without root (their `device/info.json` has `"unprivileged": true`), every app and every service runs as its own non-root user. The device gives each package ID its own user and group when it is installed and keeps them for that ID, also across uninstalling and installing again. Root is left to Gizlet OS itself: the Launcher, the Store's download queue, updates and networking.

| | An app | A service |
| --- | --- | --- |
| Its save folder (app) or state folder (service), in each profile | Only it can open it | Only it can open it |
| The profile's home folder | Shared with every app through the home group: folders are setgid and group-writable, and apps run with umask `007`, so what one app creates there the others can read and write | Not in the home group |
| Controls, display, GPU, sound | The `input`, `video`, `render` and `audio` groups | Its settings program gets the same groups as an app; the service itself none |
| Its package folder | Readable, not writable | Readable, not writable |
| Other apps' and services' folders, other profiles, the device's Store data and Gizlet account | No access | No access |
| Kernel capabilities | None | Those in `capabilities`, nothing else; without any, it also cannot gain privileges (`NoNewPrivileges`) |

The Store on the handheld and the desktop launchers list a service's `capabilities` when they ask before installing it.

**Calling `gizlet` from an app.** An app keeps running `gizlet` as before. The CLI, finding itself without root, forwards the command line to the Launcher that started the app, which knows the app by its user (not by anything the app passes) and allows only:

- what reads: `list`, `target`, `network site`, `input resolve`, `ai status`, `store search`, `store info`, `store updates`, `print printers`, `print jobs`, `print status`, `print discover`, and the reading forms of `print default` and `print paper`;
- `print submit` (a file it names is read as the app) and `print cancel` of its own jobs;
- `run ID [ARGS]`: the other app starts as its own user, and kids mode's list still applies;
- `store install LINK [--dev]` and `store upgrade ID`, for Store apps only (never services or local files) and never in kids mode. Each install waits for the user to confirm it on screen, over the running app, with A to install and B to cancel; on a handheld without that overlay the command exits with status 75 and the Launcher asks when it is back on screen;
- `service start|stop|restart|status|logs|enable|disable ID` from a service's settings program, for its own service only.

Anything else is refused with a message naming the command.

**An app with `rootfs`.** Before the app starts, Gizlet OS loop-mounts its image read-only (`nodev`, `nosuid`) and sets `GIZLET_ROOTFS` to the mount point; it unmounts it after the app exits. The app is already its own user with its groups, so it builds its tree in an unprivileged user namespace rather than switching users: `unshare --user --map-root-user --mount` (with `--pid --fork` if it wants), `mount --rbind "$GIZLET_ROOTFS"` onto a root, tmpfs on its `tmp`, `run` and `dev`, binds of the `/dev` nodes it uses, `/sys`, `/run/udev`, `/home`, `/media`, `/mnt` and its save folder, then `pivot_root` or `chroot`. If mounting a fresh `proc` is refused, bind `/proc` instead (`mount --rbind /proc`). A remount must keep the source's locked flags (`nosuid`, `nodev`, `noexec`): add `ro` with util-linux's new mount API or pass every original flag.

**Earlier Gizlet OS releases** ignore `rootfs` and `capabilities` and run every app and service as root, without `GIZLET_ROOTFS`. A package must keep working there: an app with `rootfs` mounts its image itself when `GIZLET_ROOTFS` is not set. A release that still needs root stops working once a handheld runs apps without root; when a gizlet publishes one that does not, gizlet.io tells handhelds the lowest such version (`min_unprivileged` in `POST /api/v1/updates`, from [src/no-root.ts](../src/no-root.ts)) and the Launcher marks older installs "Needs update".

## Channels

The Store offers each gizlet on two channels. Devices, the API and download links that name no channel get `stable`.

| Channel | Installs |
| --- | --- |
| `stable` | The release the gizlet's stable pointer names. A ready stable release (tag `v<version>` with no prerelease part, such as `v0.4.1`) moves the pointer forward when its version is higher. A gizlet whose pointer is unset has nothing to install on this channel |
| `dev` | The highest ready release by SemVer, development releases included (tagged `v<version>-<prerelease>`, such as `v0.4.2-dev.17` or `v1.0.0-rc.1`): after `0.4.1` is released, `0.4.1-dev.20` is lower, so `dev` installs `0.4.1` |

The owner can also point `stable` at any ready release, a development build included, or roll it back to the previous one, with `POST …/stable`: nothing is repackaged or checked again. Uploaded builds ([hosted gizlets](hosted-publish.md), and direct uploads to a GitHub gizlet) are always development releases `v<version>-dev.<build>` and reach `stable` this way; see [Versions, builds and the explicit stable pointer](hosted-publish.md#versions-builds-and-the-explicit-stable-pointer).

A GitHub gizlet keeps one development release: once a newer one is ready, the older ones are removed from the Store and are no longer downloadable. Its page, Explore, its score and its checks follow its stable release, or its newest development release while it has none. GitHub's latest release is never a pre-release, so development releases from GitHub reach the Store only through `POST /api/v1/publish`.

## Listing

Explore shows **Featured** first and **All** below it. Featured contains listed, ready gizlets marked `awesome` by an editor. The separate `hero` flag controls the homepage carousel. A featured gizlet can also appear in All. Search and later pages of All omit the preview. `platform` selects a game family (GB includes GBC), and the separate `device` filter selects a build target or web play.

The Explore heart saves a repository key in the current browser. Opening Saved resolves up to 24 keys per request with repeated `repo` parameters on `GET /api/v1/gizlets?scope=web&hosted=1&channel=dev`. Each key must be a lowercase `github.com/owner/repo` or `gizlet.io/owner/slug`. The normal visibility, channel and host filters apply. A missing result displays an unavailable entry without a title, image or link. Saving leaves account likes unchanged.

Passing the checks makes a release installable by its link, by anyone, on any device, and publishes the gizlet on the web: its page, and Explore once it passes them with no warnings, where people like it and comment on it. Listing it in the Store on handhelds and the featured lists is an editorial decision, which those likes and comments inform: an admin lists it through the dashboard. Until then the API gives it `visibility` `published` and a `visibility_reason`: its check warnings, or `awaiting editorial approval`. A gizlet hidden from all public web pages and store lists is `unpublished`: it has no web page or community features, yet still resolves, downloads, installs and updates by short ID or repository address as the owner's private file. A gizlet banned from distribution is `blocked`: its mirrored files are deleted and neither web pages nor ID installs work.

A developer keeps a gizlet out of the lists with `publish = false`, for example one that another app installs. The API then gives it `visibility` `unpublished`, `publish` `false` and the `visibility_reason` `publish = false in gizlet.toml`, while keeping its page and installs and updates by link. It applies as soon as a release saying so is indexed, the one the store shows or the newest one, even while that is being checked or after it fails them. It outranks an admin's listing and holds for every later release that keeps it. Remove it, or set `publish = true`, in a new release to return to the flow above, including an earlier listing. An admin's `unpublished` still hides its web pages, and `blocked` stops all installs and updates.
