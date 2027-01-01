# Schema 5 asset slots: GitHub Release mirroring (skipping download = false), empty-shell runner
# entry in local slot, split=1 vs split=2 gating, and Store HTML badges + optional DLCs.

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

# 3. List both Schema 5 gizlets, then verify split=0/1/2 catalog & featured gating
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/pm-gta-fixture/visibility
{"visibility": "listed"}
HTTP 200

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/rom-gba-fixture/visibility
{"visibility": "listed"}
HTTP 200

# Explore reads the current game platform and links the rights policy even without JavaScript.
GET {{base}}/explore?lang=zh-CN&category=game&platform=GBA
[Options]
retry: 10
retry-interval: 300ms
HTTP 200
[Asserts]
xpath "count(//*[@data-platform-selector]//a[@data-platform='gba' and @aria-current='page'])" == 1
xpath "count(//aside[@class='launcher-note']//a[@href='mailto:dmca@gizlet.io'])" == 1
xpath "count(//aside[@class='launcher-note']//a[@href='/dmca?lang=zh-CN#copyright-contact'])" == 1
body contains "仅展示启动器信息，不提供下载。"
body contains "可能包含用户上传的 ROM。"

GET {{base}}/_data/en/explore?category=game&platform=gba&device=handheld
HTTP 200
[Asserts]
jsonpath "$.data.f.device" == "handheld"
jsonpath "$.data.f.platform" == "gba"
jsonpath "$.data.hasPlatforms" == true
jsonpath "$.data.gizlets[*].repo" contains "github.com/fixture-org/rom-gba-fixture"
jsonpath "$.data.counts.shown" >= 1

GET {{base}}/_data/ja/explore?platform=GBC&device=windows
HTTP 200
[Asserts]
jsonpath "$.data.f.platform" == "gb"
jsonpath "$.data.f.device" == "windows"

GET {{base}}/explore?category=game&platform=portmaster
HTTP 200
[Asserts]
xpath "count(//aside[@class='launcher-note'])" == 0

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

# Device scope excludes gizlets requiring user-supplied local assets even with split=2 (they belong in My ROMs)
GET {{base}}/api/v1/gizlets?target=aarch64-unknown-linux-gnu&tier=lite&split=2&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')]" not exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')]" not exists

# Web scope still exposes them with requires_local_assets = true, and awesome/hero curation is rejected
GET {{base}}/api/v1/gizlets?scope=web&requires_local_assets=1&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/pm-gta-fixture')].requires_local_assets" == true
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')].requires_local_assets" == true

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/rom-gba-fixture/awesome
{"awesome": true}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/rom-gba-fixture/hero
{"hero": true}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

# Public DB-backed platforms catalog with ETag / 304 support
GET {{base}}/api/v1/platforms
HTTP 200
[Captures]
platforms_etag: header "etag"
[Asserts]
header "cache-control" == "public, max-age=60"
jsonpath "$.platforms[?(@.id == 'native')].system" == true
jsonpath "$.platforms[?(@.id == 'portmaster')].enabled" == false
jsonpath "$.platforms[?(@.id == 'gba')].folder_hints" exists
jsonpath "$.platforms[?(@.id == 'fbneo')].preserves_rom_stem" == true
jsonpath "$.platforms[?(@.id == 'gba')].save_import.target_ext" == ".srm"
jsonpath "$.platforms[?(@.id == 'psp')].save_import" == null

GET {{base}}/api/v1/platforms
If-None-Match: {{platforms_etag}}
HTTP 304
[Asserts]
header "etag" == "{{platforms_etag}}"

# 4. /install gating: omitted & split=1 -> 409 launcher_upgrade_required; split=2 -> 200 with full assets[]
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

# 5. POST /api/v1/updates gating: split: true / split: 1 -> launcher_upgrade_required; split: 2 -> update with assets[]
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
jsonpath "$.gizlets[0].requires_local_assets" == true
jsonpath "$.gizlets[0].package.assets" count == 2
jsonpath "$.gizlets[0].package.assets[0].download" == false
jsonpath "$.gizlets[0].package.assets[1].download" == true
jsonpath "$.gizlets[1].status" == "update"
jsonpath "$.gizlets[1].requires_local_assets" == true
jsonpath "$.gizlets[1].package.assets" count == 1
jsonpath "$.gizlets[1].package.assets[0].kind" == "file"

# 6. Store HTML detail page: local-data badge, My ROMs compatibility status, no /play/ button, optional DLC card (en & zh-CN)
GET {{base}}/github.com/fixture-org/pm-gta-fixture?lang=en
HTTP 200
[Asserts]
body contains "Local game data required"
body contains "My ROMs compatibility"
body not contains "Picked for the Store on every handheld"
body contains "Optional add-ons"
body contains "Chinese Patch"
body not contains "gz-play"

GET {{base}}/github.com/fixture-org/pm-gta-fixture?lang=zh-CN
HTTP 200
[Asserts]
body contains "需本地游戏资源"
body contains "我的 ROM 兼容"
body not contains "已选进所有掌机的商店"
body contains "可选扩展包"
body contains "中文补丁"
body not contains "gz-play"

# 6b. Web Explore Store vs My ROMs partition & recovery flow for local-asset platforms
GET {{base}}/_data/zh-CN/explore?kind=app&category=game&platform=gba
HTTP 200
[Asserts]
jsonpath "$.data.libraryCounts.all" >= 1
jsonpath "$.data.libraryCounts.roms" >= 1
jsonpath "$.data.libraryCounts.store" == 0
jsonpath "$.data.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')].requires_local_assets" == true

GET {{base}}/explore?kind=app&category=game&platform=gba&lang=zh-CN
HTTP 200
[Asserts]
body contains "explore-library"
body contains "library-note"
body contains "cart-roms-badge"
body contains "我的 ROM 兼容库"

GET {{base}}/explore?kind=app&category=game&platform=gba&picks=1&lang=zh-CN
HTTP 200
[Asserts]
body contains "查看我的 ROM 兼容库"
body contains "library=roms"

GET {{base}}/_data/zh-CN/explore?kind=app&category=game&library=store
HTTP 200
[Asserts]
jsonpath "$.data.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')]" not exists

GET {{base}}/_data/zh-CN/explore?kind=app&category=game&library=roms
HTTP 200
[Asserts]
jsonpath "$.data.gizlets[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')]" exists

# 7. Incremental /api/v1/asset-rules diff endpoint: validation, scoped snapshot, ETag 304, and incremental catch-up
GET {{base}}/api/v1/asset-rules?since=-1
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

GET {{base}}/api/v1/asset-rules?platform=not-a-platform
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

GET {{base}}/api/v1/asset-rules?platform=GBA
HTTP 200
[Captures]
rules_etag: header "etag"
rules_rev: jsonpath "$.rev"
[Asserts]
header "cache-control" == "public, max-age=30"
jsonpath "$.epoch" == 1
jsonpath "$.has_more" == false
jsonpath "$.deletes" count == 0
jsonpath "$.upserts[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')].can_direct_launch" == true

GET {{base}}/api/v1/asset-rules?platform=GBA
If-None-Match: {{rules_etag}}
HTTP 304
[Asserts]
header "etag" == "{{rules_etag}}"

GET {{base}}/api/v1/asset-rules?platform=gba&since={{rules_rev}}
HTTP 200
[Asserts]
jsonpath "$.rev" == {{rules_rev}}
jsonpath "$.has_more" == false
jsonpath "$.upserts" count == 0
jsonpath "$.deletes" count == 0

# 8. Per-platform /api/v1/asset-rules/summary endpoint (ETag + 304) and ?generic= validation
GET {{base}}/api/v1/asset-rules/summary
HTTP 200
[Captures]
summary_etag: header "etag"
[Asserts]
header "cache-control" == "public, max-age=30"
jsonpath "$.schema" == 1
jsonpath "$.epoch" == 1
jsonpath "$.latest_rev" >= {{rules_rev}}
jsonpath "$.platforms[?(@.platform == 'gba')].rule_count" >= 1
jsonpath "$.platforms[?(@.platform == 'gba')].generic_count" == 0
jsonpath "$.platforms[?(@.platform == 'gba')].latest_rev" == {{rules_rev}}

GET {{base}}/api/v1/asset-rules/summary
If-None-Match: {{summary_etag}}
HTTP 304
[Asserts]
header "etag" == "{{summary_etag}}"

GET {{base}}/api/v1/asset-rules?generic=maybe
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

GET {{base}}/api/v1/asset-rules?platform=gba&generic=1
HTTP 200
[Asserts]
jsonpath "$.epoch" == 1
jsonpath "$.upserts[?(@.repo == 'github.com/fixture-org/rom-gba-fixture')].can_direct_launch" == true
