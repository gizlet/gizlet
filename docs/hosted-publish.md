# Publishing from your computer: direct uploads and stable pointer

A gizlet can reach the Store two ways. A **GitHub gizlet** (`github.com/<owner>/<repo>`) is published by its repository's GitHub Actions, as described in [gizlet-toml.md](gizlet-toml.md#channels), and also accepts direct build uploads and instant stable-pointer switching from its management page (`/account/gizlets/github.com/<owner>/<repo>`). A **hosted gizlet** (`gizlet.io/<owner>/<slug>`) needs only a Gizlet account: its developer uploads packages they built on their own computer, from gizlet.io (`/account#gizlets`), the macOS or Windows Launcher's publish console, the skill's `gizlet-publish.py`, or this API.

Both kinds share the same 4-step upload protocol, channels, checks, downloads, R2 object storage, web player and install links. An uploaded build's `gizlet.toml` is read with the same rules, and each package's `manifest.json` must match it as [gizlet-toml.md](gizlet-toml.md#manifestjson) says, `background` and `permissions` included.

## Keys and addresses

| What | Form | Example |
| --- | --- | --- |
| Key (API `repo`, `gizlet.toml` `hosted`, a device's installed origin) | `gizlet.io/<owner>/<slug>`, lower case, always `gizlet.io` even on a mirror | `gizlet.io/idy/rocket-snail` |
| Page and share link | `https://<site>/<owner>/<slug>` | `https://gizlet.io/idy/rocket-snail`, `https://gizlet.cc/idy/rocket-snail` |
| API | `https://<site>/api/v1/gizlets/{gizlet.io|github.com}/<owner>/<repo>/…` | |
| Web player | `https://<site>/play/gizlet.io/<owner>/<slug>` | |
| Downloads | `https://<site>/assets/gizlet.io/<owner>/<slug>/<tag>/<file>` | |

`<owner>` is the handle of the account that created it (GitHub's user-name rules); it never changes, and a handle used as an owner stays that account's. `<slug>` follows GitHub's repository-name rules (`[A-Za-z0-9._-]`, 1 to 100 characters, not `.` or `..`) and is stored in lower case. The site's own URLs in API answers start with `https://`; keys never do, so a mirror rewrites the one and leaves the other.

Each hosted gizlet has a numeric `repository_id` from 10<sup>12</sup> up, which install and update answers carry like a GitHub repository's.

## Versions, builds and the explicit stable pointer

The developer sets the base release version in `gizlet.toml` (`version = "X.Y.Z"`, plain semver with no `-` prerelease suffix). The server maintains only a monotonic **build counter** (`next_build`) and an explicit **stable pointer** (`stable_tag` and `previous_stable_tag` on `gizlets`):

| Action | Result |
| --- | --- |
| Upload (`POST …/builds` → patch ZIP → `PUT …/packages` → `PUT …/blobs` → `POST …/submit`) | Reserves build `#N` with `version = "<X.Y.Z>-dev.N"`, `tag = "v<X.Y.Z>-dev.N"`. The client stamps `version` into each `.gzl`'s `manifest.json` + `CHECKSUMS` before uploading. Once verified, the build is directly served on the `dev` channel — **zero server-side ZIP rewriting**. |
| Set stable (`POST …/stable`) | Synchronously (`200 OK`) moves `gizlets.stable_tag` to any `ready` release (`{"tag": "v0.2.0-dev.9"}` or `{"build": 9}`), saving the previous stable in `previous_stable_tag`. No copying, no repackaging, no re-checking, and instant rollback to `previous_stable_tag`. |
| GitHub formal Release (`v1.2.0`, no `-` suffix) | Once indexed and ready, automatically moves `stable_tag` forward if its version is strictly higher than the current `stable_tag`. |

The server never mutates uploaded `.gzl` bytes: local SHA-256 === uploaded blob SHA-256 === R2 object SHA-256 === `/install` SHA-256 === downloaded bytes. Uploaded blobs are served directly from their R2 content-addressed object (`hosted/<repo>/blobs/<sha256>`).

A gizlet keeps its newest **2 unpinned dev builds** plus both `stable_tag` and `previous_stable_tag` permanently protected from cleanup.

## Credentials

| Caller | Credential | May |
| --- | --- | --- |
| gizlet.io | The site's session cookie; writes need the site's `Origin` (gizlet.io or a mirror) | Everything |
| macOS and Windows Launchers | `Authorization: Bearer <token>` from the device flow with `client_id` `gizlet-desktop` | Everything, and `/api/v1/me` |
| Agents (`gizlet-publish.py`) | `Authorization: Bearer <token>` from the device flow with `client_id` `gizlet-publish` | The publish endpoints below (both hosted and GitHub-linked repos the account manages) except binding a repository and deleting a gizlet; nothing else on the API |
| Scripts and other CI | `Authorization: Bearer gzk_…`, a personal key with the `publish` scope | As the agents' token |
| A bound repository's GitHub Actions | `Authorization: Bearer <GitHub Actions OIDC token>`, audience `https://gizlet.io/api` | Open, upload and submit builds of the gizlet bound to that repository, from a `push` to its default branch; no stable-pointer changes |
| Per-build upload token | `Authorization: Bearer <upload_token>` returned by `POST …/builds` | Only `PUT …/builds/{n}/packages`, `PUT …/builds/{n}/blobs/{sha256}/{part}`, and `POST …/builds/{n}/submit` for that single build until submitted or expired (24 h). Verified purely against Postgres — no session/GitHub lookup per part. |

The device flow (RFC 8628, as Gizlet OS uses it):

```http
POST /api/v1/auth/device/code
Content-Type: application/json

{"client_id": "gizlet-desktop"}
```

answers `device_code`, `user_code`, `verification_uri` (`https://<site>/device`), `verification_uri_complete`, `expires_in` and `interval`. Open `verification_uri_complete` in the browser, then poll every `interval` seconds:

```http
POST /api/v1/auth/device/token
Content-Type: application/json

{"grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "…", "client_id": "gizlet-desktop"}
```

until it answers `access_token` (send it as `Authorization: Bearer <access_token>`), or an `error` other than `authorization_pending` (keep polling) or `slow_down` (add 5 seconds): `access_denied`, `expired_token`. `GET /api/v1/me` gives the account (`user.name`, `user.handle`, `user.image`). A token works on gizlet.io and every mirror. Sign out by forgetting the token.

## Endpoints

Errors are `{"error": {"code": "…", "message": "…"}}`, with extra fields where noted. `H` is `/api/v1/gizlets/{gizlet.io|github.com}/{owner}/{repo}`.

### `POST /api/v1/hosted/inspect`

Reads a `gizlet.toml` without storing anything, so a client need not parse TOML. No credential needed.

```json
{"gizlet_toml": "id = \"io.gizlet.rocket-snail\"\n…"}
```

```json
{
  "id": "io.gizlet.rocket-snail",
  "name": "Rocket Snail",
  "version": "0.1.0",
  "kind": "app",
  "hosted": "gizlet.io/idy/rocket-snail",
  "files": ["store/icon.png", "store/cover.jpg", "store/about.en.md"],
  "assets": [
    {"name": "audio", "mount": "assets/audio", "file": "io.gizlet.rocket-snail-assets-audio.gzla"}
  ],
  "packages": [
    {"target": "aarch64-unknown-linux-gnu", "tier": "lite", "entry": "bin/rocket-snail", "platform": "gizlet-os", "assets": ["audio"]},
    {"target": "x86_64-pc-windows-msvc", "tier": "full", "entry": "rocket-snail.wasm", "platform": "windows"}
  ]
}
```

`files` lists every repository path the file names (icon, cover, pattern, screenshots, about pages), each to upload or reuse with the build. `assets` lists declared `[[assets]]` shared asset packs when present. `platform` is `gizlet-os`, `windows`, `macos` or `web`. 422 `bad_toml` with the parser's message.

### `GET /api/v1/hosted`

The caller's hosted gizlets.

```json
{"gizlets": [{"repo": "gizlet.io/idy/rocket-snail", "owner": "idy", "slug": "rocket-snail", "id": "io.gizlet.rocket-snail",
  "name": "Rocket Snail", "icon_url": "https://gizlet.io/assets/…/icon.png", "version": "0.2.0", "next_build": 11,
  "stable": "v0.1.0-dev.7", "dev": "v0.2.0-dev.10", "github": "github.com/idy/rocket-snail", "share_url": "https://gizlet.io/idy/rocket-snail"}]}
```

### `POST /api/v1/hosted`

Create a hosted gizlet. The account needs a verified email or a linked GitHub, X or Discord sign-in, and has at most 20 (admins 10,000).

```json
{"slug": "rocket-snail", "id": "io.gizlet.rocket-snail", "name": "Rocket Snail", "version": "0.1.0", "gizlet_id": "rocket-snail", "github_repo": "owner/repo"}
```

`name` is shown until the first build. `gizlet_id` is optional for API/CLI clients and reserves `gizlet.io/<gizlet_id>` immediately (if `slug` is omitted, it defaults to `gizlet_id`). `github_repo` is optional for browser/desktop callers and binds a managed GitHub repository on creation. 201 with the manage state below. Errors: 400 `bad_slug`, `bad_id`, `bad_version`, `bad_link`, `reserved`, `too_short`; 403 `unverified`, `handle_required`, `browser_required`; 409 `exists`, `id_taken`, `link_taken`, `repo_taken`, `too_many_gizlets`.

### `GET H/manage` (alias `GET H/builds`)

Unified management state for both hosted gizlets (`gizlet.io/*`, owner only) and GitHub-linked gizlets (`github.com/*`, associated owner/org/collaborator; mutating endpoints require live `admin`/`maintain` permission on GitHub).

```json
{
  "kind": "hosted",
  "can_manage": true,
  "repo": "gizlet.io/idy/rocket-snail", "owner": "idy", "slug": "rocket-snail",
  "id": "io.gizlet.rocket-snail", "name": "Rocket Snail", "repository_id": 1000000000042,
  "version": "0.2.0", "next_build": 11,
  "stable": "v0.1.0-dev.7", "stable_tag": "v0.1.0-dev.7", "previous_stable_tag": "v0.1.0-dev.4", "dev": "v0.2.0-dev.10",
  "github": {"repo": "github.com/idy/rocket-snail", "repository_id": 812345678, "private": false, "bound_by": "idy", "bound_at": "2026-12-07T10:00:00Z"},
  "gizlet_id": "rocket-snail", "short_link": "rocket-snail", "short_url": "https://gizlet.io/rocket-snail", "share_url": "https://gizlet.io/idy/rocket-snail",
  "visibility": "published", "visibility_reason": "awaiting editorial approval", "taken_down": false,
  "latest_art": [
    {"path": "store/icon.png", "url": "https://gizlet.io/assets/gizlet.io/idy/rocket-snail/v0.2.0-dev.10/icon.png", "sha256": "9f2c…", "size": 48213}
  ],
  "latest_reusable_assets": [
    {"name": "audio", "mount": "assets/audio", "file": "io.gizlet.rocket-snail-assets-audio.gzla", "size": 84123456, "sha256": "d1a0…"}
  ],
  "builds": [
    {"build": 10, "tag": "v0.2.0-dev.10", "version": "0.2.0-dev.10", "channel": "dev", "status": "ready", "role": "latest",
     "is_stable": false, "is_previous_stable": false, "promotable": true,
     "source": {"kind": "github-actions", "commit": "3f9c2e1d…"}, "platforms": ["gizlet-os", "windows", "macos", "web"], "error": null,
     "created_at": "2026-12-07T10:02:00Z"},
    {"build": 7, "tag": "v0.1.0-dev.7", "version": "0.1.0-dev.7", "channel": "stable", "status": "ready", "role": "stable",
     "is_stable": true, "is_previous_stable": false, "promotable": false,
     "source": {"kind": "web"}, "platforms": ["gizlet-os", "windows", "macos", "web"], "error": null, "created_at": "…"}
  ]
}
```

`builds` is newest first and unifies uploaded builds and GitHub Releases. `role` is `pending`, `latest`, `spare`, `stable`, `previous_stable` or `failed`. Every `ready` build that is not currently `stable_tag` has `promotable: true` (including `previous_stable`, which enables one-click rollback). `latest_art` lists store art files and `latest_reusable_assets` lists shared `.gzla` asset packs present in the newest ready release so clients can pass `{"path": "…", "reuse": true}` or `{"name": "…", "reuse": true}` with 0 B re-upload.

Clients send `X-Gizlet-Client: web | macos | windows | script` with their requests so builds record where they came from.

### Step 1 — `POST H/builds`

Open a build with `gizlet.toml`, store art metadata, and (for split packages) shared `.gzla` asset pack metadata (packages are registered in Step 2 after the client stamps the returned `version` and `resolved_assets` into each `.gzl`).

```json
{
  "gizlet_toml": "…",
  "art": [
    {"path": "store/icon.png", "reuse": true},
    {"path": "store/cover.jpg", "size": 48213, "sha256": "9f2c…"}
  ],
  "assets": [
    {"name": "audio", "reuse": true},
    {"name": "levels", "size": 52428800, "sha256": "7b0e…"}
  ]
}
```

`art` must match `inspect`'s `files` exactly, and `assets` (when any `[[assets]]` slot has `download = true`) must match the `download = true` slots from `inspect`'s `assets` exactly. Slots with `download = false` must NOT be sent in `assets` (sending one returns 422 `extra_asset`), require 0 B upload, and appear in `resolved_assets` without `file`/`size`/`sha256`. Each hosted item either provides `{size, sha256}` (lower-case hex) or `{reuse: true}` to copy the exact verified blob from the latest ready release (fails with 422 `missing_file` / `missing_asset` if not present there or if an asset pack changed `mount` or `kind`). `gizlet_toml`'s `version` must be a plain release version (`X.Y.Z`, no `-`).

```json
{
  "build": 9,
  "version": "0.2.0-dev.9",
  "tag": "v0.2.0-dev.9",
  "status": "reserved",
  "part_size": 16777216,
  "upload_token": "…",
  "resolved_assets": [
    {"name": "audio", "mount": "assets/audio", "file": "io.gizlet.rocket-snail-assets-audio.gzla", "size": 84123456, "sha256": "d1a0…", "reused": true}
  ],
  "missing_art": [{"sha256": "9f2c…", "size": 48213, "parts": 1}],
  "missing_assets": [{"sha256": "7b0e…", "size": 52428800, "parts": 4}],
  "expires_at": "2026-12-08T09:30:00Z"
}
```

Errors: 422 `bad_toml`, `bad_version`, `id_mismatch`, `hosted_mismatch`, `missing_file`, `extra_file`, `missing_asset`, `extra_asset`, `bad_file`; 429 `too_many_builds` (50 a day); 403 `scope`, `not_owner`, `not_bound`, `forbidden`.

### Step 2 — `PUT H/builds/{build}/packages`

After stamping `manifest.json` (`"version": "<open.version>"`, plus `"schema": 4` or `5` and `"assets"` from `open.resolved_assets` for packages declaring `assets`) and `CHECKSUMS` locally into each `.gzl` (zero-copy over all unchanged ZIP entries), register the final patched package SHA-256 and sizes using `Authorization: Bearer <upload_token>` (or standard publish auth):

```json
{
  "packages": [
    {"target": "aarch64-unknown-linux-gnu", "tier": "lite", "size": 18874368, "sha256": "a41e…"}
  ]
}
```

Returns `200`:

```json
{
  "part_size": 16777216,
  "missing": [
    {"sha256": "9f2c…", "size": 48213, "parts": 1},
    {"sha256": "a41e…", "size": 18874368, "parts": 2}
  ]
}
```

`missing` combines any unstored art blobs, `.gzla` asset blobs and package blobs (deduplicated by `sha256`), skipping blobs already present in R2. Errors: 422 `missing_package`, `extra_package`, `bad_file`; 409 `packages_already_registered`, `build_submitted`; 410 `build_expired`.

### Step 3 — `PUT H/builds/{build}/blobs/{sha256}/{part}`

Upload part `part` (1 to `parts`) of a missing blob as the raw `application/octet-stream` body with `Content-Length` and `Authorization: Bearer <upload_token>` (Postgres token authentication; no cookies or GitHub calls). Every part except the last is `part_size` bytes (default 16 MiB).

- Single-part blobs (`parts == 1`) are written straight to R2 with native `{ sha256 }` validation.
- Multi-part blobs (`parts > 1`) use R2 multipart uploads; parts may be uploaded concurrently (recommended: 3 concurrent requests, 120 s timeout, exponential backoff on 5xx/408/429/network errors).
- Returns `204` while other parts remain, or `201 {"sha256": "…", "size": …}` once complete (idempotent on duplicate part retries).
- Errors: 400 `bad_part`; 401 `unauthorized`; 404 `unknown_blob`; 410 `build_expired`.

### Step 4 — `POST H/builds/{build}/submit`

Verify and index an opened build once every blob is whole. Accepts `Authorization: Bearer <upload_token>` or regular publish credentials. Returns `202`:

```json
{
  "build": 9,
  "tag": "v0.2.0-dev.9",
  "status": "checking",
  "status_url": "https://gizlet.io/api/v1/gizlets/gizlet.io/idy/rocket-snail/releases/v0.2.0-dev.9",
  "share_url": "https://gizlet.io/idy/rocket-snail"
}
```

Poll `status_url` (or `GET H/manage`) until `status` is `ready` or `failed` (with `error`).
Errors: 409 `packages_not_registered`, `incomplete` (with `missing: [{sha256, size, parts}]` so clients retry only missing blobs); 410 `build_expired`. Submitting again is idempotent.

### `POST H/stable`

Synchronously point the gizlet's `stable` channel at any `ready` release (both `gizlet.io/*` and `github.com/*`, including rolling back to `previous_stable_tag`):

```json
{"tag": "v0.2.0-dev.9"}
```

(or `{"build": 9}` to resolve by build number). Returns **`200 OK`** immediately:

```json
{
  "stable": "v0.2.0-dev.9",
  "previous_stable": "v0.1.0-dev.7",
  "version": "0.2.0-dev.9",
  "status": "ready"
}
```

No files are rewritten, copied, or re-checked. The server confirms all package and `.gzla` asset blobs exist in R2, none match `infected`, and (for Schema 3/4 runtime dependencies) any required `runner`/`runtimes` dependency already has a `stable` release. For split-asset gizlets, promoting a build with changed `.gzla` packs immediately reclaims the previous stable's superseded `.gzla` objects from R2 (code-only updates sharing identical `.gzla` packs preserve instant rollback). Errors: 400 `bad_request`; 404 `not_found`; 409 `not_promotable` (not a ready release, its bytes were reported infected, or it changed meanwhile), `source_not_mirrored`; 422 `bad_toml` (an unresolvable runtime dependency); 403 `scope` (forbidden for GitHub Actions OIDC).

### `PUT H/github`, `DELETE H/github`

Bind a GitHub repository: `{"repo": "idy/rocket-snail"}` → 200 the state's `github` object. The account's linked GitHub login needs admin or maintain on it; a private one needs the Gizlet GitHub App installed. One repository per hosted gizlet and one hosted gizlet per repository, and never a repository already published as a GitHub gizlet. `DELETE` unbinds (204). Session cookie or `gizlet-desktop` token only. Errors: 403 `browser_required`, `github_not_linked`, `forbidden`, `app_not_installed` (with `install_url`); 404 `not_found`; 409 `repo_taken`.

### `GET /api/v1/me/github/repos?q=`

The repositories of the account's linked GitHub login and its organizations, for choosing one to bind:

```json
{"linked": true, "login": "idy", "repos": [
  {"repo": "idy/rocket-snail", "permission": "admin", "private": false, "bindable": true, "reason": null, "bound_to": null},
  {"repo": "gizlet/os", "permission": "write", "private": false, "bindable": false, "reason": "permission", "bound_to": null}
]}
```

`reason` is `permission`, `app_not_installed`, `taken` (bound to `bound_to`) or `store_gizlet`. `{"linked": false, "repos": []}` without a linked GitHub login.

### `DELETE H`

`{"confirm": "<slug>"}` → 204. Its page, installs and updates stop; its key is never used again. Session cookie or `gizlet-desktop` token only.

## The Store's lists

`GET /api/v1/featured` and `GET /api/v1/gizlets` include hosted gizlets only with `hosted=1`, which clients that can install them send. `GET H`, `H/install`, `H/releases`, `POST /api/v1/updates` (with `"repo": "gizlet.io/…"`) and downloads work as for GitHub gizlets. Devices pinned to `channel: "stable"` receive `downgrade: true` when `stable_tag` rolls back to a lower version.
