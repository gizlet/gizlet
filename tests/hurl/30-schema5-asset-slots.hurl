# Schema 5 asset slots: GitHub Release mirroring (skipping download = false), empty-shell runner
# entry in local slot, split=1 vs split=2 gating, Store HTML badges + optional DLCs, and
# GET /api/v1/asset-rules.json with ETag / 304 caching.

# 0. Ensure runtime dependency (godot-runner -> mesa-rt) is indexed if this file is run standalone.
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

GET {{fixture}}/token?repo=fixture-org/godot-runner&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
godot_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{godot_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/godot-runner/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# 1. Publish GitHub Schema 5 PortMaster shell (gamedata download=false + optional zh-patch .gzla)
GET {{fixture}}/token?repo=fixture-org/pm-gta-fixture&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
pm_gta_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{pm_gta_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/pm-gta-fixture/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

# 2. Publish GitHub Schema 5 empty-shell GBA ROM (entry = rom/game.gba absent from .gzl, zero .gzla)
GET {{fixture}}/token?repo=fixture-org/rom-gba-fixture&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
rom_gba_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{rom_gba_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/rom-gba-fixture/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

# 3. Unlisted gizlets MUST NOT appear in GET /api/v1/asset-rules.json
GET {{base}}/api/v1/asset-rules.json
HTTP 200
[Asserts]
header "Cache-Control" == "public, max-age=300"
header "ETag" exists
jsonpath "$.schema" == 1
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')]" not exists
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')]" not exists

# 4. List both Schema 5 gizlets, then verify split=0/1/2 catalog & featured gating
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/pm-gta-fixture/visibility
{"visibility": "listed"}
HTTP 200

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/rom-gba-fixture/visibility
{"visibility": "listed"}
HTTP 200

# Device scope with split omitted or split=1 MUST hide Schema 5 (split=2) apps
GET {{base}}/api/v1/gizlets?target=aarch64-unknown-linux-gnu&tier=lite&q=Fixture&limit=50
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')]" not exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')]" not exists

GET {{base}}/api/v1/gizlets?target=aarch64-unknown-linux-gnu&tier=lite&split=1&q=Fixture&limit=50
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')]" not exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')]" not exists

# Device scope with split=2 exposes Schema 5 apps
GET {{base}}/api/v1/gizlets?target=aarch64-unknown-linux-gnu&tier=lite&split=2&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')]" exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')]" exists

# 5. /install gating: omitted & split=1 -> 409 launcher_upgrade_required; split=2 -> 200 with full assets[]
GET {{base}}/api/v1/gizlets/github.com/fixture-org/pm-gta-fixture/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 409
[Asserts]
jsonpath "$.error.code" == "launcher_upgrade_required"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/pm-gta-fixture/install?target=aarch64-unknown-linux-gnu&tier=lite&split=1
HTTP 409
[Asserts]
jsonpath "$.error.code" == "launcher_upgrade_required"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/pm-gta-fixture/install?target=aarch64-unknown-linux-gnu&tier=lite&split=2
HTTP 200
[Captures]
pm_repo_id: jsonpath "$.repository_id"
zh_patch_url: jsonpath "$.package.assets[1].url"
[Asserts]
jsonpath "$.package.assets" count == 2
jsonpath "$.package.assets[0].name" == "gamedata"
jsonpath "$.package.assets[0].title" == "GTA Data"
jsonpath "$.package.assets[0].titles['zh-CN']" == "圣安地列斯游戏数据"
jsonpath "$.package.assets[0].kind" == "dir"
jsonpath "$.package.assets[0].mount" == ""
jsonpath "$.package.assets[0].download" == false
jsonpath "$.package.assets[0].required" == true
jsonpath "$.package.assets[0].detect[0].dirs[0]" == "gtasa_zh"
jsonpath "$.package.assets[0].file" not exists
jsonpath "$.package.assets[0].size" not exists
jsonpath "$.package.assets[0].sha256" not exists
jsonpath "$.package.assets[0].url" not exists
jsonpath "$.package.assets[1].name" == "zh-patch"
jsonpath "$.package.assets[1].title" == "Chinese Patch"
jsonpath "$.package.assets[1].kind" == "dir"
jsonpath "$.package.assets[1].mount" == "patches/zh"
jsonpath "$.package.assets[1].download" == true
jsonpath "$.package.assets[1].required" == false
jsonpath "$.package.assets[1].file" == "dev.fixture.pmgtafixture-assets-zh-patch.gzla"
jsonpath "$.package.assets[1].size" > 0
jsonpath "$.package.assets[1].sha256" exists
jsonpath "$.package.assets[1].url" contains "?sha256="

# Hosted DLC .gzla downloads cleanly with immutable caching; non-hosted gamedata has no download object
GET {{base}}/api/v1/gizlets/github.com/fixture-org/rom-gba-fixture/install?target=aarch64-unknown-linux-gnu&tier=lite&split=2
HTTP 200
[Captures]
rom_repo_id: jsonpath "$.repository_id"
[Asserts]
jsonpath "$.package.entry" == "rom/game.gba"
jsonpath "$.package.assets" count == 1
jsonpath "$.package.assets[0].name" == "rom"
jsonpath "$.package.assets[0].kind" == "file"
jsonpath "$.package.assets[0].mount" == "rom/game.gba"
jsonpath "$.package.assets[0].download" == false
jsonpath "$.package.assets[0].required" == true
jsonpath "$.package.assets[0].detect[0].extensions[0]" == ".gba"
jsonpath "$.package.assets[0].file" not exists
jsonpath "$.package.assets[0].url" not exists

# 6. POST /api/v1/updates gating: split: true / split: 1 -> launcher_upgrade_required; split: 2 -> update with assets[]
POST {{base}}/api/v1/updates
{
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "split": true,
  "installed": [
    { "repo": "github.com/fixture-org/pm-gta-fixture", "repository_id": {{pm_repo_id}}, "id": "dev.fixture.pmgtafixture", "version": "0.1.0" }
  ]
}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "launcher_upgrade_required"

POST {{base}}/api/v1/updates
{
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "split": 1,
  "installed": [
    { "repo": "github.com/fixture-org/rom-gba-fixture", "repository_id": {{rom_repo_id}}, "id": "dev.fixture.romgbafixture", "version": "0.1.0" }
  ]
}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "launcher_upgrade_required"

POST {{base}}/api/v1/updates
{
  "target": "aarch64-unknown-linux-gnu",
  "tier": "lite",
  "split": 2,
  "installed": [
    { "repo": "github.com/fixture-org/pm-gta-fixture", "repository_id": {{pm_repo_id}}, "id": "dev.fixture.pmgtafixture", "version": "0.1.0" },
    { "repo": "github.com/fixture-org/rom-gba-fixture", "repository_id": {{rom_repo_id}}, "id": "dev.fixture.romgbafixture", "version": "0.1.0" }
  ]
}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "update"
jsonpath "$.gizlets[0].package.assets" count == 2
jsonpath "$.gizlets[0].package.assets[0].download" == false
jsonpath "$.gizlets[0].package.assets[1].download" == true
jsonpath "$.gizlets[1].status" == "update"
jsonpath "$.gizlets[1].package.assets" count == 1
jsonpath "$.gizlets[1].package.assets[0].kind" == "file"

# 7. Store HTML detail page: local-data badge, no /play/ button, optional DLC card (en & zh-CN)
GET {{base}}/github.com/fixture-org/pm-gta-fixture?lang=en
HTTP 200
[Asserts]
body contains "Local game data required"
body contains "Optional add-ons"
body contains "Chinese Patch"
body not contains "gz-play"

GET {{base}}/github.com/fixture-org/pm-gta-fixture?lang=zh-CN
HTTP 200
[Asserts]
body contains "需本地游戏资源"
body contains "可选扩展包"
body contains "中文补丁"
body not contains "gz-play"

# 8. GET /api/v1/asset-rules.json: includes both listed gizlets with detect rules, strong ETag, 304 Not Modified
GET {{base}}/api/v1/asset-rules.json
HTTP 200
[Captures]
rules_etag: header "ETag"
[Asserts]
header "Cache-Control" == "public, max-age=300"
header "ETag" matches "^\"[0-9a-f]{64}\"$"
jsonpath "$.schema" == 1
jsonpath "$.generated_at" exists
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')].asset" == "gamedata"
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')].kind" == "dir"
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')].mount" == ""
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')].required" == true
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')].download" == false
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/pm-gta-fixture' && @.asset == 'zh-patch')]" not exists
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')].asset" == "rom"
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')].kind" == "file"
jsonpath "$.entries[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')].mount" == "rom/game.gba"

GET {{base}}/api/v1/asset-rules.json
If-None-Match: {{rules_etag}}
HTTP 304
[Asserts]
header "ETag" == {{rules_etag}}
header "Cache-Control" == "public, max-age=300"
