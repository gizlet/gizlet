# Schema 3 runtimes, runner-backed games, dependency validation/closure, discovery hiding,
# Games platform filtering, and /updates for installed runtimes (including hosted gizlet.io).

# 1. Publish leaf runtime (no entry, mount_names) and intermediate runner runtime (entry in rootfs, depends on mesa-rt).
GET {{fixture}}/token?repo=fixture-org/mesa-rt&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
mesa_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{mesa_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/mesa-rt/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.packages[0].entry" == null
jsonpath "$.packages[0].mount_names[0]" == "mesa_1.0.sqfs"

GET {{fixture}}/token?repo=fixture-org/godot-runner&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
godot_v100_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{godot_v100_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/godot-runner/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.packages[0].entry" == "usr/bin/frt"
jsonpath "$.packages[0].runtimes[0]" == "github.com/fixture-org/mesa-rt"
jsonpath "$.packages[0].mount_names[0]" == "frt_3.5.2.squashfs"

# Even if an admin explicitly lists a runtime, it is FORCED out of discovery, Explore, featured, and rankings.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/mesa-rt/visibility
{"visibility": "listed"}
HTTP 200

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/godot-runner/visibility
{"visibility": "listed"}
HTTP 200

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.hero[?(@.kind == 'runtime')]" not exists
jsonpath "$.sections[*].gizlets[?(@.kind == 'runtime')]" not exists

GET {{base}}/api/v1/gizlets?q=godot&scope=web
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/godot-runner')]" not exists

GET {{base}}/api/v1/gizlets?q=mesa
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/explore?q=godot&lang=en
HTTP 200
[Asserts]
body not contains "href=\"/github.com/fixture-org/godot-runner\""

# Direct exact-key API access & /install still work for runtimes.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/godot-runner
HTTP 200
[Asserts]
jsonpath "$.kind" == "runtime"
jsonpath "$.category" == null

GET {{base}}/api/v1/gizlets/github.com/fixture-org/godot-runner/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Captures]
godot_repo_id: jsonpath "$.repository_id"
[Asserts]
jsonpath "$.kind" == "runtime"
jsonpath "$.category" == null
jsonpath "$.version" == "1.0.0"
jsonpath "$.package.entry" == "usr/bin/frt"
jsonpath "$.runtimes" count == 1
jsonpath "$.runtimes[0].repo" == "github.com/fixture-org/mesa-rt"
jsonpath "$.runtimes[0].version" == "1.0.0"

# 2. Publish validation failures: runner without entry, self-cycle, stable release depending on dev-only runtime.
GET {{fixture}}/token?repo=fixture-org/bad-runner-no-entry&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
no_entry_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{no_entry_token}}
{}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "entry"

GET {{fixture}}/token?repo=fixture-org/self-cycle-rt&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
cycle_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{cycle_token}}
{}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "cycle"

GET {{fixture}}/token?repo=fixture-org/dev-rt&ref=refs/tags/v1.0.0-dev.1
HTTP 200
[Captures]
dev_rt_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{dev_rt_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/dev-rt/releases/v1.0.0-dev.1
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{fixture}}/token?repo=fixture-org/bad-stable-dev-rt&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
stable_dev_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{stable_dev_token}}
{}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "stable"

# Dev consumer release CAN depend on dev-rt.
GET {{fixture}}/token?repo=fixture-org/bad-stable-dev-rt&ref=refs/tags/v1.0.0-dev.2
HTTP 200
[Captures]
dev_dev_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{dev_dev_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/bad-stable-dev-rt/releases/v1.0.0-dev.2
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/bad-stable-dev-rt/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
jsonpath "$.version" == "1.0.0-dev.2"
jsonpath "$.runtimes[0].repo" == "github.com/fixture-org/dev-rt"
jsonpath "$.runtimes[0].version" == "1.0.0-dev.1"

# 3. Runner-backed PortMaster game (non-ELF .sh) & NES game (SquashFS payload) + topological deduplicated closure + platform filtering.
GET {{fixture}}/token?repo=fixture-org/portmaster-game&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
pm_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{pm_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/portmaster-game/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

GET {{fixture}}/token?repo=fixture-org/nes-payload-game&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
nes_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{nes_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/nes-payload-game/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

# Non-game foreground app (category = "app") with platform = "nes" + runner + payload.
GET {{fixture}}/token?repo=fixture-org/nes-tracker-app&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
nes_app_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{nes_app_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/nes-tracker-app/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

GET {{base}}/api/v1/gizlets/github.com/fixture-org/nes-tracker-app
HTTP 200
[Asserts]
jsonpath "$.kind" == "app"
jsonpath "$.category" == "app"
jsonpath "$.platform" == "nes"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/nes-tracker-app/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Captures]
nes_app_repo_id: jsonpath "$.repository_id"
[Asserts]
jsonpath "$.kind" == "app"
jsonpath "$.category" == "app"
jsonpath "$.platform" == "nes"
jsonpath "$.package.payload" == "tracker.squashfs"
jsonpath "$.runtimes" count == 2

GET {{base}}/api/v1/gizlets/github.com/fixture-org/portmaster-game/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Captures]
pm_repo_id: jsonpath "$.repository_id"
[Asserts]
jsonpath "$.platform" == "portmaster"
jsonpath "$.package.runner" == "github.com/fixture-org/godot-runner"
jsonpath "$.package.args[0]" == "--fullscreen"
jsonpath "$.runtimes" count == 2
jsonpath "$.runtimes[0].repo" == "github.com/fixture-org/mesa-rt"
jsonpath "$.runtimes[1].repo" == "github.com/fixture-org/godot-runner"

# Dev fallback resolves stable runtimes when consumer asks for dev channel.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/nes-payload-game/install?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
jsonpath "$.platform" == "nes"
jsonpath "$.package.payload" == "game.squashfs"
jsonpath "$.runtimes" count == 2
jsonpath "$.runtimes[0].repo" == "github.com/fixture-org/mesa-rt"
jsonpath "$.runtimes[1].repo" == "github.com/fixture-org/godot-runner"

# Platform filtering for Games.
GET {{base}}/api/v1/gizlets?scope=web&category=game&platform=portmaster
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/portmaster-game')].platform" contains "portmaster"
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-payload-game')]" not exists

GET {{base}}/api/v1/gizlets?scope=web&category=game&platform=nes
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-payload-game')].platform" contains "nes"
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/portmaster-game')]" not exists

# Platform = native matches games with NULL platform too, excluding portmaster/nes and non-game apps.
GET {{base}}/api/v1/gizlets?scope=web&category=game&platform=native
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/rocket-snail')].platform" contains "native"
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/portmaster-game')]" not exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-payload-game')]" not exists
jsonpath "$.gizlets[?(@.category != 'game')]" not exists

# Platform filtering for Apps (category = "app") and cross-category (no category param).
GET {{base}}/api/v1/gizlets?scope=web&category=app&platform=nes
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-tracker-app')].platform" contains "nes"
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-payload-game')]" not exists
jsonpath "$.gizlets[?(@.category != 'app')]" not exists

GET {{base}}/api/v1/gizlets?scope=web&category=app&platform=native
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-tracker-app')]" not exists
jsonpath "$.gizlets[?(@.category != 'app')]" not exists

GET {{base}}/api/v1/gizlets?scope=web&platform=nes
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-payload-game')]" exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/nes-tracker-app')]" exists

# Services still reject platform filter with 400.
GET {{base}}/api/v1/gizlets?scope=web&kind=service&platform=nes
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

# Explore HTML renders Games and Apps platform bars and filters by platform.
GET {{base}}/explore?kind=app&category=game&platform=portmaster&lang=en
HTTP 200
[Asserts]
body contains "explore-platforms"
body contains "href=\"/github.com/fixture-org/portmaster-game\""
body not contains "href=\"/github.com/fixture-org/nes-payload-game\""

GET {{base}}/explore?kind=app&category=app&platform=nes&lang=en
HTTP 200
[Asserts]
body contains "explore-platforms"
body contains "href=\"/github.com/fixture-org/nes-tracker-app\""
body not contains "href=\"/github.com/fixture-org/nes-payload-game\""

GET {{base}}/explore?platform=nes&lang=en
HTTP 200
[Asserts]
body contains "explore-platforms"
body contains "href=\"/github.com/fixture-org/nes-tracker-app\""
body contains "href=\"/github.com/fixture-org/nes-payload-game\""

# Detail page HTML renders platform badge (with matching category) + clickable runtime-* badges; runtime page renders mount_names.
GET {{base}}/github.com/fixture-org/nes-tracker-app?lang=en
HTTP 200
[Asserts]
body contains "category=app&platform=nes"
body contains "href=\"/github.com/fixture-org/godot-runner\""
GET {{base}}/github.com/fixture-org/portmaster-game?lang=en
HTTP 200
[Asserts]
body contains "platform=portmaster"
body contains "href=\"/github.com/fixture-org/godot-runner\""
body contains "href=\"/github.com/fixture-org/mesa-rt\""
body contains "--fullscreen"

GET {{base}}/github.com/fixture-org/godot-runner?lang=en
HTTP 200
[Asserts]
body contains "frt_3.5.2.squashfs"
body contains "href=\"/github.com/fixture-org/mesa-rt\""

GET {{base}}/api/v1/developers/github.com/fixture-org
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/portmaster-game')]" exists
jsonpath "$.gizlets[?(@.kind == 'runtime')]" not exists

# 4. Updates: installed runtime updates to v1.1.0, and installed app keeps resolved runtimes closure.
GET {{fixture}}/token?repo=fixture-org/godot-runner&ref=refs/tags/v1.1.0
HTTP 200
[Captures]
godot_v110_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{godot_v110_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/godot-runner/releases/v1.1.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

POST {{base}}/api/v1/updates
{
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "installed": [
    {"repo": "github.com/fixture-org/godot-runner", "repository_id": {{godot_repo_id}}, "id": "dev.fixture.godotrunner", "version": "1.0.0"},
    {"repo": "github.com/fixture-org/portmaster-game", "repository_id": {{pm_repo_id}}, "id": "dev.fixture.portmastergame", "version": "0.9.0"},
    {"repo": "github.com/fixture-org/nes-tracker-app", "repository_id": {{nes_app_repo_id}}, "id": "dev.fixture.nestrackerapp", "version": "0.9.0"}
  ]
}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "update"
jsonpath "$.gizlets[0].kind" == "runtime"
jsonpath "$.gizlets[0].version" == "1.1.0"
jsonpath "$.gizlets[0].runtimes" count == 1
jsonpath "$.gizlets[0].runtimes[0].repo" == "github.com/fixture-org/mesa-rt"
jsonpath "$.gizlets[1].status" == "update"
jsonpath "$.gizlets[1].version" == "1.0.0"
jsonpath "$.gizlets[1].runtimes" count == 2
jsonpath "$.gizlets[1].runtimes[0].repo" == "github.com/fixture-org/mesa-rt"
jsonpath "$.gizlets[1].runtimes[1].repo" == "github.com/fixture-org/godot-runner"
jsonpath "$.gizlets[1].runtimes[1].version" == "1.1.0"
jsonpath "$.gizlets[2].status" == "update"
jsonpath "$.gizlets[2].category" == "app"
jsonpath "$.gizlets[2].platform" == "nes"
jsonpath "$.gizlets[2].version" == "1.0.0"
jsonpath "$.gizlets[2].runtimes" count == 2

# 5. Expanded platform whitelist & Explore directory aliases.
GET {{base}}/api/v1/gizlets?scope=web&category=game&platform=fbneo
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/gizlets?scope=web&category=game&platform=easyrpg
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/asset-rules?platform=saturn
HTTP 200
[Asserts]
jsonpath "$.upserts" isCollection

GET {{base}}/_data/en/explore?platform=genesis
HTTP 200
[Asserts]
jsonpath "$.data.f.platform" == "md"

GET {{base}}/_data/en/explore?platform=ps1
HTTP 200
[Asserts]
jsonpath "$.data.f.platform" == "psx"

GET {{base}}/_data/en/explore?platform=cps2
HTTP 200
[Asserts]
jsonpath "$.data.f.platform" == "fbneo"

GET {{base}}/_data/en/explore?platform=pico-8
HTTP 200
[Asserts]
jsonpath "$.data.f.platform" == "pico8"

GET {{base}}/_data/en/explore?platform=32x
HTTP 200
[Asserts]
jsonpath "$.data.f.platform" == "sega32x"

GET {{base}}/_data/en/explore?platform=java
HTTP 200
[Asserts]
jsonpath "$.data.f.platform" == "j2me"

