# Release channels: a version with a prerelease part (after `-`) is a development release, others are
# stable. CI tags a development release v<version>-dev.<run> on main, its committed gizlet.toml keeping
# <version>. Clients that name no channel see the stable channel, as before channels.

# --- fixture-org/two-channels: stable 0.4.1, then development releases --------------------------
GET {{fixture}}/token?repo=fixture-org/two-channels&ref=refs/tags/v0.4.1
HTTP 200
[Captures]
stable_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{stable_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/releases/v0.4.1
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# A development release is published from main with its tag in the body.
GET {{fixture}}/token?repo=fixture-org/two-channels&ref=refs/heads/main
HTTP 200
[Captures]
main_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{main_token}}
{"tag": "v0.4.1-dev.12"}
HTTP 202

# gizlet.toml says 0.4.1 at the tag; the release, its packages and their manifest.json are 0.4.1-dev.12.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/releases/v0.4.1-dev.12
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.version" == "0.4.1-dev.12"
jsonpath "$.packages[0].file" == "dev.fixture.twochannels-0.4.1-dev.12-aarch64-unknown-linux-gnu-lite.gzl"

POST {{base}}/api/v1/publish
Authorization: Bearer {{main_token}}
{"tag": "v0.4.2-dev.17"}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/releases/v0.4.2-dev.17
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.version" == "0.4.2-dev.17"

# The newer development release replaced the older one: it is gone from the registry and its downloads.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/releases/v0.4.1-dev.12
[Options]
retry: 40
retry-interval: 250ms
HTTP 404

GET {{base}}/assets/github.com/fixture-org/two-channels/v0.4.1-dev.12/dev.fixture.twochannels-0.4.1-dev.12-aarch64-unknown-linux-gnu-lite.gzl
HTTP 404

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/releases
HTTP 200
[Asserts]
jsonpath "$.releases[*].tag" count == 2
jsonpath "$.releases[*].tag" includes "v0.4.1"
jsonpath "$.releases[*].tag" includes "v0.4.2-dev.17"

# The gizlet shows its stable release, and says what each channel offers.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels
HTTP 200
[Asserts]
jsonpath "$.version" == "0.4.1"
jsonpath "$.tag" == "v0.4.1"
jsonpath "$.packages" count == 1
jsonpath "$.channels.stable.version" == "0.4.1"
jsonpath "$.channels.stable.tag" == "v0.4.1"
jsonpath "$.channels.stable.published_at" exists
jsonpath "$.channels.dev.version" == "0.4.2-dev.17"
jsonpath "$.channels.dev.tag" == "v0.4.2-dev.17"

# Install: the newest stable release without a channel or on stable; the highest by SemVer on dev.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Captures]
rid: jsonpath "$.repository_id"
[Asserts]
jsonpath "$.version" == "0.4.1"
jsonpath "$.tag" == "v0.4.1"
jsonpath "$.channel" not exists
jsonpath "$.tags" count == 1
jsonpath "$.tags[0]" == "arcade"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=stable
HTTP 200
[Asserts]
jsonpath "$.version" == "0.4.1"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
jsonpath "$.version" == "0.4.2-dev.17"
jsonpath "$.tag" == "v0.4.2-dev.17"
jsonpath "$.tags" count == 1
jsonpath "$.tags[0]" == "puzzle"
jsonpath "$.package.file" == "dev.fixture.twochannels-0.4.2-dev.17-aarch64-unknown-linux-gnu-lite.gzl"

GET {{base}}/assets/github.com/fixture-org/two-channels/v0.4.2-dev.17/dev.fixture.twochannels-0.4.2-dev.17-aarch64-unknown-linux-gnu-lite.gzl
HTTP 200

# Only the development release builds for x86-64.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=x86_64-unknown-linux-gnu&tier=full
HTTP 404
[Asserts]
jsonpath "$.error.code" == "no_compatible_package"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=x86_64-unknown-linux-gnu&tier=full&channel=dev
HTTP 200
[Asserts]
jsonpath "$.version" == "0.4.2-dev.17"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=aarch64-unknown-linux-gnu&channel=beta
HTTP 400
[Asserts]
jsonpath "$.error.message" == "channel must be stable or dev"

# The download shortcut follows the same channel.
GET {{base}}/assets/github.com/fixture-org/two-channels?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 302
[Asserts]
header "Location" contains "/v0.4.1/dev.fixture.twochannels-0.4.1-aarch64-unknown-linux-gnu-lite.gzl?sha256="

GET {{base}}/assets/github.com/fixture-org/two-channels?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 302
[Asserts]
header "Location" contains "/v0.4.2-dev.17/dev.fixture.twochannels-0.4.2-dev.17-aarch64-unknown-linux-gnu-lite.gzl?sha256="

GET {{base}}/assets/github.com/fixture-org/two-channels?target=aarch64-unknown-linux-gnu&channel=beta
HTTP 400

# The page shows the stable release, the newer development release in a row of its own, and its
# packages beside the stable ones, with the targets only it builds for.
GET {{base}}/github.com/fixture-org/two-channels
HTTP 200
[Asserts]
body contains "Development build 0.4.2-dev.17"
body contains "/v0.4.2-dev.17/dev.fixture.twochannels-0.4.2-dev.17-aarch64-unknown-linux-gnu-lite.gzl?sha256="
body contains "/v0.4.2-dev.17/dev.fixture.twochannels-0.4.2-dev.17-x86_64-unknown-linux-gnu-full.gzl?sha256="
body not contains "Development builds only"

# --- fixture-org/dev-only: no stable release yet ------------------------------------------------
GET {{fixture}}/token?repo=fixture-org/dev-only&ref=refs/heads/main
HTTP 200
[Captures]
dev_only_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{dev_only_token}}
{"tag": "v0.1.0-dev.3"}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-only/releases/v0.1.0-dev.3
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-only
HTTP 200
[Asserts]
jsonpath "$.version" == "0.1.0-dev.3"
jsonpath "$.channels.stable" == null
jsonpath "$.channels.dev.version" == "0.1.0-dev.3"

# Nothing on the stable channel: answered like a gizlet without a release.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-only/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-only/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Captures]
dev_only_rid: jsonpath "$.repository_id"
[Asserts]
jsonpath "$.version" == "0.1.0-dev.3"

GET {{base}}/assets/github.com/fixture-org/dev-only?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 404

GET {{base}}/assets/github.com/fixture-org/dev-only?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 302
[Asserts]
header "Location" contains "/v0.1.0-dev.3/"

GET {{base}}/github.com/fixture-org/dev-only
HTTP 200
[Asserts]
body contains "Development builds only"

# GitHub's latest release is never a pre-release: a refresh finds none, and keeps the gizlet as it is.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-only
[Options]
delay: 3500
HTTP 200

GET {{fixture}}/_fixture/hits?key=latest:fixture-org/dev-only
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.count" >= 1

GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-only
HTTP 200
[Asserts]
jsonpath "$.version" == "0.1.0-dev.3"
jsonpath "$.channels.dev.tag" == "v0.1.0-dev.3"

# --- Updates -------------------------------------------------------------------------------------
# Without a channel, as before channels. On stable, an installed development release goes back to
# the stable release (`downgrade` when that is older) and stays while there is none; on dev, the highest.
POST {{base}}/api/v1/updates
{
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "installed": [
    {"repo": "github.com/fixture-org/two-channels", "repository_id": {{rid}}, "id": "dev.fixture.twochannels", "version": "0.4.0"},
    {"repo": "github.com/fixture-org/two-channels", "repository_id": {{rid}}, "id": "dev.fixture.twochannels", "version": "0.4.2-dev.17"},
    {"repo": "github.com/fixture-org/two-channels", "repository_id": {{rid}}, "id": "dev.fixture.twochannels", "version": "0.4.2-dev.17", "channel": "stable"},
    {"repo": "github.com/fixture-org/two-channels", "repository_id": {{rid}}, "id": "dev.fixture.twochannels", "version": "0.4.1-dev.12", "channel": "stable"},
    {"repo": "github.com/fixture-org/two-channels", "repository_id": {{rid}}, "id": "dev.fixture.twochannels", "version": "0.4.1", "channel": "dev"},
    {"repo": "github.com/fixture-org/two-channels", "repository_id": {{rid}}, "id": "dev.fixture.twochannels", "version": "0.4.2-dev.17", "channel": "dev"},
    {"repo": "github.com/fixture-org/dev-only", "repository_id": {{dev_only_rid}}, "id": "dev.fixture.devonly", "version": "0.1.0-dev.3"},
    {"repo": "github.com/fixture-org/dev-only", "repository_id": {{dev_only_rid}}, "id": "dev.fixture.devonly", "version": "0.1.0-dev.3", "channel": "stable"},
    {"repo": "github.com/fixture-org/dev-only", "repository_id": {{dev_only_rid}}, "id": "dev.fixture.devonly", "version": "0.1.0-dev.3", "channel": "dev"}
  ]
}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "update"
jsonpath "$.gizlets[0].version" == "0.4.1"
jsonpath "$.gizlets[0].tags" count == 1
jsonpath "$.gizlets[0].tags[0]" == "arcade"
jsonpath "$.gizlets[0].channel" not exists
jsonpath "$.gizlets[0].downgrade" not exists
jsonpath "$.gizlets[1].status" == "current"
jsonpath "$.gizlets[1].version" == "0.4.1"
jsonpath "$.gizlets[2].status" == "update"
jsonpath "$.gizlets[2].version" == "0.4.1"
jsonpath "$.gizlets[2].downgrade" == true
jsonpath "$.gizlets[2].channel" == "stable"
jsonpath "$.gizlets[2].package.file" == "dev.fixture.twochannels-0.4.1-aarch64-unknown-linux-gnu-lite.gzl"
jsonpath "$.gizlets[3].status" == "update"
jsonpath "$.gizlets[3].version" == "0.4.1"
jsonpath "$.gizlets[3].downgrade" not exists
jsonpath "$.gizlets[4].status" == "update"
jsonpath "$.gizlets[4].version" == "0.4.2-dev.17"
jsonpath "$.gizlets[4].channel" == "dev"
jsonpath "$.gizlets[4].tags" count == 1
jsonpath "$.gizlets[4].tags[0]" == "puzzle"
jsonpath "$.gizlets[5].status" == "current"
jsonpath "$.gizlets[5].version" == "0.4.2-dev.17"
jsonpath "$.gizlets[5].tags" count == 1
jsonpath "$.gizlets[5].tags[0]" == "puzzle"
jsonpath "$.gizlets[6].status" == "no_package"
jsonpath "$.gizlets[7].status" == "current"
jsonpath "$.gizlets[7].version" == "0.1.0-dev.3"
jsonpath "$.gizlets[8].status" == "current"
jsonpath "$.gizlets[8].version" == "0.1.0-dev.3"

POST {{base}}/api/v1/updates
{"target": "aarch64-unknown-linux-gnu", "installed": [{"repo": "github.com/fixture-org/two-channels", "repository_id": {{rid}}, "id": "dev.fixture.twochannels", "version": "0.4.1", "channel": "beta"}]}
HTTP 400

# --- Lists ---------------------------------------------------------------------------------------
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/two-channels/visibility
{"visibility": "listed"}
HTTP 200

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/dev-only/visibility
{"visibility": "listed"}
HTTP 200

# Without a channel, only gizlets with a ready stable release, and cards as before channels.
GET {{base}}/api/v1/gizlets?q=two-channels
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].version" == "0.4.1"
jsonpath "$.gizlets[0].channels" not exists

GET {{base}}/api/v1/gizlets?q=dev-only
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/gizlets?q=dev-only&scope=web
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$..repo" includes "github.com/fixture-org/two-channels"
jsonpath "$..repo" not includes "github.com/fixture-org/dev-only"
jsonpath "$.sections[0].gizlets[0].channels" not exists

# On dev, those with only development releases too, each card with its channels.
GET {{base}}/api/v1/gizlets?q=two-channels&channel=dev
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].channels.stable.version" == "0.4.1"
jsonpath "$.gizlets[0].channels.dev.version" == "0.4.2-dev.17"

GET {{base}}/api/v1/gizlets?q=dev-only&channel=dev
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].version" == "0.1.0-dev.3"
jsonpath "$.gizlets[0].channels.stable" == null
jsonpath "$.gizlets[0].channels.dev.version" == "0.1.0-dev.3"

GET {{base}}/api/v1/featured?channel=dev
HTTP 200
[Asserts]
jsonpath "$..repo" includes "github.com/fixture-org/dev-only"
jsonpath "$.sections[0].gizlets[0].channels" exists

GET {{base}}/api/v1/gizlets?channel=nightly
HTTP 400

# A device's target and tier match the shown release's packages, and on dev those of the
# development release too: only it builds for x86-64, which installs from it on dev.
GET {{base}}/api/v1/gizlets?q=two-channels&target=x86_64-unknown-linux-gnu&tier=full
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/gizlets?q=two-channels&target=x86_64-unknown-linux-gnu&tier=full&channel=dev
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1

GET {{base}}/api/v1/gizlets?q=two-channels&target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1

GET {{base}}/api/v1/featured?target=x86_64-unknown-linux-gnu&tier=full
HTTP 200
[Asserts]
jsonpath "$..repo" not includes "github.com/fixture-org/two-channels"

GET {{base}}/api/v1/featured?target=x86_64-unknown-linux-gnu&tier=full&channel=dev
HTTP 200
[Asserts]
jsonpath "$..repo" includes "github.com/fixture-org/two-channels"

# --- A newer development release ------------------------------------------------------------------
POST {{fixture}}/_fixture/release?repo=fixture-org/two-channels&version=0.4.2&prerelease=dev.18
HTTP 201

POST {{base}}/api/v1/publish
Authorization: Bearer {{main_token}}
{"tag": "v0.4.2-dev.18"}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/releases/v0.4.2-dev.18
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/releases/v0.4.2-dev.17
[Options]
retry: 40
retry-interval: 250ms
HTTP 404

GET {{base}}/assets/github.com/fixture-org/two-channels/v0.4.2-dev.17/dev.fixture.twochannels-0.4.2-dev.17-aarch64-unknown-linux-gnu-lite.gzl
HTTP 404

GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
jsonpath "$.version" == "0.4.2-dev.18"

# The stable release is untouched.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/two-channels/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.version" == "0.4.1"

# --- Checks --------------------------------------------------------------------------------------
# A development release's manifest.json must carry the tag's version, not the committed one.
GET {{fixture}}/token?repo=fixture-org/dev-mismatch&ref=refs/heads/main
HTTP 200
[Captures]
mismatch_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{mismatch_token}}
{"tag": "v0.4.2-dev.17"}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-mismatch/releases/v0.4.2-dev.17
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "failed"
jsonpath "$.error" contains "manifest.json has version \"0.4.2\", the release's tag says \"0.4.2-dev.17\""

# A tag adds a prerelease part to gizlet.toml's version; it never names another version.
POST {{base}}/api/v1/publish
Authorization: Bearer {{mismatch_token}}
{"tag": "v0.5.0-dev.18"}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "does not match gizlet.toml version 0.4.2: it must be v0.4.2 or v0.4.2-<prerelease>"

# --- Gizlet OS -----------------------------------------------------------------------------------
# Without a channel only vX.Y.Z; on dev, vX.Y.Z-dev.N too, once its manifest (uploaded last) is there.
GET {{base}}/api/v1/os/releases/latest
HTTP 200
[Asserts]
jsonpath "$.tag" == "v0.2.10"

GET {{base}}/api/v1/os/releases/latest?channel=stable
HTTP 200
[Asserts]
jsonpath "$.tag" == "v0.2.10"

GET {{base}}/api/v1/os/releases/latest?channel=dev
HTTP 200
[Asserts]
jsonpath "$.tag" == "v0.2.11-dev.5"
jsonpath "$.manifest_url" == "https://gizlet.io/assets/releases/v0.2.11-dev.5/manifest.json"
jsonpath "$.signature_url" == "https://gizlet.io/assets/releases/v0.2.11-dev.5/manifest.json.sig"

GET {{base}}/api/v1/os/releases/latest?channel=beta
HTTP 400

GET {{base}}/assets/releases/v0.2.11-dev.5/manifest.json
HTTP 200
[Asserts]
jsonpath "$.tag" == "v0.2.11-dev.5"
jsonpath "$.channel" == "dev"
jsonpath "$.boards.rockchip.rk3326.image.path" == "soc/rockchip/rk3326/gizlet-os-rk3326.img.gz"

GET {{base}}/assets/releases/v0.2.11-dev.5/manifest.json.sig
HTTP 200

GET {{base}}/assets/releases/v0.2.11-dev.5/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz
HTTP 200

GET {{base}}/assets/releases/v0.2.11-dev.5/soc/rockchip/rk3326/SHA256SUMS
HTTP 200

# Web /install stays on the latest stable release even when a newer dev release has card images.
GET {{base}}/install/r36s?lang=en
HTTP 200
[Asserts]
body contains "v0.2.10"
body not contains "v0.2.11-dev.5"

GET {{base}}/assets/releases/v0.2.11-dev.6/manifest.json.sig
HTTP 404

GET {{base}}/assets/releases/v0.2.11-rc.1/manifest.json
HTTP 404
