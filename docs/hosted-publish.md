# Publishing from your computer: hosted gizlets

A gizlet can reach the Store two ways. A **GitHub gizlet** (`github.com/<owner>/<repo>`) is published by its repository's GitHub Actions, as described in [gizlet-toml.md](gizlet-toml.md#channels), and can also accept manual development build uploads and one-click dev-to-stable promotions in its management page (`/account/gizlets/github.com/<owner>/<repo>`). A **hosted gizlet** (`gizlet.io/<owner>/<slug>`) needs only a Gizlet account: its developer uploads packages they built on their own computer, from gizlet.io (`/account#gizlets`), the macOS or Windows Launcher's publish console, the skill's `gizlet-publish.py`, or this API. Gizlet keeps its version numbers.

Both kinds share the Store's channels, checks, downloads, mirrors, web player and install links. An uploaded build's `gizlet.toml` is read with the same rules, and each package's `manifest.json` must match it as [gizlet-toml.md](gizlet-toml.md#manifestjson) says, `background` included.

## Keys and addresses

| What | Form | Example |
| --- | --- | --- |
| Key (API `repo`, `gizlet.toml` `hosted`, a device's installed origin) | `gizlet.io/<owner>/<slug>`, lower case, always `gizlet.io` even on a mirror | `gizlet.io/idy/rocket-snail` |
| Page and share link | `https://<site>/<owner>/<slug>` | `https://gizlet.io/idy/rocket-snail`, `https://gizlet.cc/idy/rocket-snail` |
| API | `https://<site>/api/v1/gizlets/gizlet.io/<owner>/<slug>/…` | |
| Web player | `https://<site>/play/gizlet.io/<owner>/<slug>` | |
| Downloads | `https://<site>/assets/gizlet.io/<owner>/<slug>/<tag>/<file>` | |

`<owner>` is the handle of the account that created it (GitHub's user-name rules); it never changes, and a handle used as an owner stays that account's. `<slug>` follows GitHub's repository-name rules (`[A-Za-z0-9._-]`, 1 to 100 characters, not `.` or `..`) and is stored in lower case. The site's own URLs in API answers start with `https://`; keys never do, so a mirror rewrites the one and leaves the other.

Each hosted gizlet has a numeric `repository_id` from 10<sup>12</sup> up, which install and update answers carry like a GitHub repository's.

## Versions and builds

The server keeps a hosted gizlet's **next version** (`X.Y.Z`) and a **build counter**. The `version` in uploaded files is ignored and rewritten.

| Action | Result |
| --- | --- |
| Upload | Build N, tag `v<next>-dev.N`, on the dev channel once its checks pass. The next version stays. |
| Publish stable (`POST …/stable`) | One of the kept dev builds whose version is `<next>-dev.*`, unchanged but for its version, becomes `v<next>`. Once it is ready the next version becomes `X.Y.(Z+1)`. |
| New version (`PUT …/version`) | The next version goes up (never down). |

Only `manifest.json`'s `version` and the `manifest.json` line of `CHECKSUMS` change in a package; every other entry is copied byte for byte. A hosted gizlet keeps its newest **2 stable and 2 dev** releases; the dev channel installs only the newest dev release, and the older one is kept so it can still be published as stable.

## Credentials

| Caller | Credential | May |
| --- | --- | --- |
| gizlet.io | The site's session cookie; writes need the site's `Origin` (gizlet.io or a mirror) | Everything |
| macOS and Windows Launchers | `Authorization: Bearer <token>` from the device flow with `client_id` `gizlet-desktop` | Everything, and `/api/v1/me` |
| Agents (`gizlet-publish.py`) | `Authorization: Bearer <token>` from the device flow with `client_id` `gizlet-publish` | The hosted endpoints below except binding a repository and deleting a gizlet; nothing else on the API |
| Scripts and other CI | `Authorization: Bearer gzk_…`, a personal key with the `publish` scope | As the agents' token |
| A bound repository's GitHub Actions | `Authorization: Bearer <GitHub Actions OIDC token>`, audience `https://gizlet.io/api` | Open, upload and submit builds of the gizlet bound to that repository, from a `push` to its default branch; no stable releases or version changes |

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

Errors are `{"error": {"code": "…", "message": "…"}}`, with extra fields where noted. `H` is `/api/v1/gizlets/gizlet.io/{owner}/{slug}`.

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
  "packages": [
    {"target": "aarch64-unknown-linux-gnu", "tier": "lite", "entry": "bin/rocket-snail", "platform": "gizlet-os"},
    {"target": "x86_64-pc-windows-msvc", "tier": "full", "entry": "rocket-snail.wasm", "platform": "windows"}
  ]
}
```

`files` lists every repository path the file names (icon, cover, pattern, screenshots, about pages), each to upload with the build. `platform` is `gizlet-os`, `windows`, `macos` or `web`. 422 `bad_toml` with the parser's message.

### `GET /api/v1/hosted`

The caller's hosted gizlets.

```json
{"gizlets": [{"repo": "gizlet.io/idy/rocket-snail", "owner": "idy", "slug": "rocket-snail", "id": "io.gizlet.rocket-snail",
  "name": "Rocket Snail", "icon_url": "https://gizlet.io/assets/…/icon.png", "version": "0.2.0", "next_build": 11,
  "stable": "v0.1.0", "dev": "v0.2.0-dev.10", "github": "github.com/idy/rocket-snail", "share_url": "https://gizlet.io/idy/rocket-snail"}]}
```

### `POST /api/v1/hosted`

Create one. The account needs a verified email or a linked GitHub, X or Discord sign-in, and has at most 20.

```json
{"slug": "rocket-snail", "id": "io.gizlet.rocket-snail", "name": "Rocket Snail", "version": "0.1.0", "gizlet_id": "rocket-snail", "github_repo": "owner/repo"}
```

`name` is shown until the first build; `version` is the first next version (`0.1.0` if left out). `gizlet_id` is optional for API/CLI clients and reserves `gizlet.io/<gizlet_id>` immediately (if `slug` is omitted, it defaults to `gizlet_id`). `github_repo` is optional for browser/desktop callers and binds a managed GitHub repository on creation. 201 with the state below. Errors: 400 `bad_slug`, `bad_id`, `bad_version`, `bad_link`, `reserved`, `too_short`; 403 `unverified`, `handle_required` (the account has no handle yet: it chooses one in Account → Fame, or `PUT /api/v1/me/handle`), `browser_required`; 409 `exists` (the caller has that slug), `id_taken` (any gizlet has that id), `link_taken`, `repo_taken`, `too_many_gizlets`.

### `GET /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/manage`

Unified management state for both hosted gizlets (`gizlet.io/*`, owner only) and GitHub-linked gizlets (`github.com/*`, associated owner/org/collaborator; mutating endpoints require live `admin`/`maintain` permission on GitHub). Manual build uploads (`POST .../builds`, `PUT .../blobs/{sha256}/{part}`, `POST .../builds/{build}/submit`) and in-page dev-to-stable promotion (`POST .../stable` with `{"from_tag": "v<version>-dev.<n>", "version"?: "<X.Y.Z>"}`) also work on `github.com/*` gizlets without requiring GitHub write permissions or creating GitHub tags.

### `GET H/builds`

The whole state the publish consoles show. Owner only.

```json
{
  "repo": "gizlet.io/idy/rocket-snail", "owner": "idy", "slug": "rocket-snail",
  "id": "io.gizlet.rocket-snail", "name": "Rocket Snail", "repository_id": 1000000000042,
  "version": "0.2.0", "next_build": 11,
  "stable": "v0.1.0", "dev": "v0.2.0-dev.10",
  "github": {"repo": "github.com/idy/rocket-snail", "repository_id": 812345678, "private": false, "bound_by": "idy", "bound_at": "2026-12-07T10:00:00Z"},
  "short_link": "k3x9", "share_url": "https://gizlet.io/idy/rocket-snail",
  "visibility": "published", "visibility_reason": "awaiting editorial approval",
  "builds": [
    {"build": 10, "tag": "v0.2.0-dev.10", "version": "0.2.0-dev.10", "channel": "dev", "status": "ready", "role": "latest", "promotable": true,
     "source": {"kind": "github-actions", "commit": "3f9c2e1d…"}, "platforms": ["gizlet-os", "windows", "macos", "web"], "error": null,
     "created_at": "2026-12-07T10:02:00Z"},
    {"build": 9, "tag": "v0.2.0-dev.9", "version": "0.2.0-dev.9", "channel": "dev", "status": "ready", "role": "spare", "promotable": true,
     "source": {"kind": "macos"}, "platforms": ["gizlet-os", "windows", "macos", "web"], "error": null, "created_at": "…"},
    {"build": 7, "tag": "v0.1.0", "version": "0.1.0", "channel": "stable", "status": "ready", "role": "stable", "promotable": false,
     "source": {"kind": "web"}, "platforms": ["gizlet-os", "windows", "macos", "web"], "error": null, "created_at": "…"}
  ]
}
```

`builds` is newest first. `status` is `uploading` (opened, not submitted), `checking`, `ready` or `failed`. `role` is `pending` (uploading or checking), `latest` (the dev channel's), `spare`, `stable`, `previous_stable` or `failed` (listed until a newer build is ready). A stable entry's `build` is the build it was published from. `source.kind` is `web`, `macos`, `windows`, `script`, `api-key` or `github-actions`. `github`, `stable`, `dev` and `short_link` may be null.

Clients send `X-Gizlet-Client: web | macos | windows | script` with their requests so builds record where they came from.

### `POST H/builds`

Open a build: hand in `gizlet.toml` and what will be uploaded.

```json
{
  "gizlet_toml": "…",
  "files": [{"path": "store/icon.png", "size": 48213, "sha256": "9f2c…"}],
  "packages": [{"target": "aarch64-unknown-linux-gnu", "tier": "lite", "size": 18874368, "sha256": "a41e…"}]
}
```

`files` must be exactly `inspect`'s `files`; `packages` exactly one per `[[packages]]` entry, matched by `target` and `tier` (read from each `.gzl`'s `manifest.json`). sha256 is lower-case hex.

```json
{"build": 9, "version": "0.2.0-dev.9", "tag": "v0.2.0-dev.9", "status": "uploading", "part_size": 67108864,
 "missing": [{"sha256": "a41e…", "size": 18874368, "parts": 1}], "expires_at": "2026-12-08T09:30:00Z"}
```

`missing` lists only what this gizlet has not stored yet, so unchanged files are not sent again. Errors: 422 `bad_toml`, `id_mismatch` (its `id` is not this gizlet's), `hosted_mismatch` (its `hosted`, when set, is not this key), `missing_package`, `extra_package`, `missing_file`, `extra_file`, `bad_file` (a size or sha256 that cannot be right); 429 `too_many_builds` (50 a day); 403 `scope`, `not_owner`, `not_bound`.

### `PUT H/blobs/{sha256}/{part}`

Upload part `part` (1 to `parts`) of a missing blob as the raw body, with `Content-Length`. Every part but the last is exactly `part_size` bytes. 204 while parts are missing; 201 `{"sha256": "…", "size": 18874368}` once the blob is whole (again for a part sent twice). Errors: 400 `bad_part`; 404 `unknown_blob` (no open build of this gizlet needs it).

### `POST H/builds/{build}/submit`

Check and publish an opened build once every blob is whole. 202:

```json
{"build": 9, "tag": "v0.2.0-dev.9", "status": "checking",
 "status_url": "https://gizlet.io/api/v1/gizlets/gizlet.io/idy/rocket-snail/releases/v0.2.0-dev.9",
 "share_url": "https://gizlet.io/idy/rocket-snail"}
```

Poll `status_url` (or `GET H/builds`) until `status` is `ready` or `failed` (with `error`). Errors: 409 `incomplete` (with `missing`: sha256 list); 410 `build_expired` (not submitted within 24 hours). Submitting again answers the same.

### `POST H/stable`

```json
{"build": 9}
```

202 `{"tag": "v0.2.0", "status": "checking", "from": "v0.2.0-dev.9", "next_version": "0.2.1"}`. `next_version` takes effect when the stable release is ready; a failed one leaves the next version as it was. Errors: 409 `not_promotable` (not a kept, ready dev build of the next version), `stable_in_progress`; 403 `scope` for GitHub Actions.

### `PUT H/version`

`{"version": "0.3.0"}` → 200 `{"version": "0.3.0", "next_build": 10}`. Errors: 400 `bad_version`; 409 `version_not_higher`, `stable_in_progress`.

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

`GET /api/v1/featured` and `GET /api/v1/gizlets` include hosted gizlets only with `hosted=1`, which clients that can install them send. `GET H`, `H/install`, `H/releases`, `POST /api/v1/updates` (with `"repo": "gizlet.io/…"`) and downloads work as for GitHub gizlets.
