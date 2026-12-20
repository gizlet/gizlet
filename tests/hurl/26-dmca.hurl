# DMCA copyright policy page (/dmca), takedown metadata & repeat-infringer strike counting,
# and strict isolation of curated/official Store picks from self-published content.

# 1. Public /dmca page in multiple languages + CSR data endpoint.
GET {{base}}/dmca?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Copyright & Intellectual Property Policy"
xpath "string(//h2[@id='game-compatibility'])" == "Third-party games and compatibility"
body contains "Local game data required"
body contains "game ROMs, disc images, original game data"
body contains "Intellectual property notice"
body contains "remove, replace or restrict access"
xpath "string(//*[@id='copyright-contact'])" contains "within 72 hours of receiving your email"
xpath "string(//*[@id='copyright-contact']//a/@href)" == "mailto:dmca@gizlet.io"
body contains "Submitting a DMCA Takedown Notice"
body contains "dmca@gizlet.io"
body contains "Repeat-Infringer Policy"
body contains "Editorial picks and community submissions"

GET {{base}}/dmca?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//h1)" == "版权与知识产权政策"
xpath "string(//h2[@id='game-compatibility'])" == "第三方游戏与兼容性"
body contains "需本地游戏资源"
body contains "不提供游戏 ROM"
body contains "知识产权声明"
body contains "删除、替换或限制访问"
xpath "string(//*[@id='copyright-contact'])" contains "收到投诉邮件后 72 小时内核实并处理"
body contains "dmca@gizlet.io"

GET {{base}}/dmca?lang=zh-TW
HTTP 200
[Asserts]
xpath "string(//h1)" == "著作權與智慧財產權政策"
xpath "string(//h2[@id='game-compatibility'])" == "第三方遊戲與相容性"
body contains "需本機遊戲資源"
body contains "不提供遊戲 ROM"
body contains "智慧財產權聲明"
body contains "移除或替換相關內容，或限制存取"
xpath "string(//*[@id='copyright-contact'])" contains "收到申訴郵件後 72 小時內查證並處理"
body contains "dmca@gizlet.io"

GET {{base}}/dmca?lang=ja
HTTP 200
[Asserts]
xpath "string(//h1)" == "著作権・知的財産権ポリシー"
xpath "string(//h2[@id='game-compatibility'])" == "第三者のゲームと互換性"
body contains "ローカルゲームデータが必要"
body contains "ゲームの ROM"
body contains "知的財産権について"
body contains "削除または差し替えるか、アクセスを制限"
xpath "string(//*[@id='copyright-contact'])" contains "メールを受信してから 72 時間以内"
body contains "dmca@gizlet.io"

GET {{base}}/_data/en/dmca
HTTP 200
[Asserts]
jsonpath "$.view" == "dmca"
jsonpath "$.data.contactEmail" == "dmca@gizlet.io"

# Short link word `dmca` is reserved.
GET {{base}}/api/v1/links/dmca
HTTP 400
[Asserts]
jsonpath "$.error.code" == "reserved"

# 2. Curated vs user self-published isolation.
GET {{fixture}}/token?repo=dmca-dev/rom-1&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
rom1_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{rom1_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-1/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# Self-published gizlet (`curated: false`) appears in Explore All Published (`scope=web`), NEVER in curated Store picks (`featured`, default `scope=device`, or `picks=1`).
GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-1
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"
jsonpath "$.curated" == false

GET {{base}}/api/v1/gizlets?q=rom-1&scope=web
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].repo" == "github.com/dmca-dev/rom-1"
jsonpath "$.gizlets[0].curated" == false

GET {{base}}/api/v1/gizlets?q=rom-1
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.hero[?(@.repo == 'github.com/dmca-dev/rom-1')]" not exists
jsonpath "$.sections[*].gizlets[?(@.repo == 'github.com/dmca-dev/rom-1')]" not exists

GET {{base}}/explore?q=rom-1&picks=1&lang=en
HTTP 200
[Asserts]
body not contains "href=\"/github.com/dmca-dev/rom-1\""

# 3. DMCA takedowns leverage unpublished/blocked, track metadata, and trigger repeat-infringer block after 3 strikes.
# Unpublished hides every web/store surface while allowing private ID-based installs; blocked prohibits all distribution.
POST {{base}}/api/v1/dev/gizlets/github.com/dmca-dev/rom-1/dmca
{"visibility": "unpublished", "claimant": "Rights Org", "reference": "DMCA-2026-01", "reason": "Copyrighted ROM pack"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "unpublished"
jsonpath "$.contact_email" == "dmca@gizlet.io"
jsonpath "$.repeat_infringer_count" == 1
jsonpath "$.repeat_infringer" == false

GET {{base}}/github.com/dmca-dev/rom-1?lang=en
HTTP 403

GET {{base}}/explore?q=rom-1&lang=en
HTTP 200
[Asserts]
body not contains "href=\"/github.com/dmca-dev/rom-1\""

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-1
HTTP 200
[Asserts]
jsonpath "$.visibility" == "unpublished"
jsonpath "$.share_url" == null

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-1/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200

# Second DMCA strike on rom-2 via /visibility with takedown metadata.
GET {{fixture}}/token?repo=dmca-dev/rom-2&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
rom2_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{rom2_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-2/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

POST {{base}}/api/v1/dev/gizlets/github.com/dmca-dev/rom-2/visibility
{"visibility": "unpublished", "takedown_kind": "dmca", "claimant": "Rights Org", "reference": "DMCA-2026-02", "reason": "Second copyrighted ROM"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "unpublished"
jsonpath "$.repeat_infringer_count" == 2
jsonpath "$.repeat_infringer" == false

# Third DMCA strike on rom-3 with `blocked` (deletes R2 files & blocks owner as repeat infringer).
GET {{fixture}}/token?repo=dmca-dev/rom-3&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
rom3_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{rom3_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-3/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

POST {{base}}/api/v1/dev/gizlets/github.com/dmca-dev/rom-3/visibility
{"visibility": "blocked", "dmca": true, "claimant": "Rights Org", "reference": "DMCA-2026-03", "reason": "Repeat copyright infringement"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "blocked"
jsonpath "$.repeat_infringer_count" == 3
jsonpath "$.repeat_infringer" == true

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-3
HTTP 403
[Asserts]
jsonpath "$.error.code" == "blocked"

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-3/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 403
[Asserts]
jsonpath "$.error.code" == "blocked"

GET {{base}}/api/v1/dev/dmca?owner=github:dmca-dev
HTTP 200
[Asserts]
jsonpath "$.contact_email" == "dmca@gizlet.io"
jsonpath "$.takedowns" count == 3
jsonpath "$.strikes[0].owner_key" == "github:dmca-dev"
jsonpath "$.strikes[0].strike_count" == 3

# Repeat infringer cannot publish rom-4 or passively index it via share-link lookup.
GET {{fixture}}/token?repo=dmca-dev/rom-4&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
rom4_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{rom4_token}}
{}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "repeat_infringer"

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-4
HTTP 404

# Restoring one DMCA takedown (counter-notice) drops active strikes to 2 and lifts the owner block.
POST {{base}}/api/v1/dev/gizlets/github.com/dmca-dev/rom-2/visibility
{"visibility": "published", "reason": "valid counter-notice accepted"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"

GET {{base}}/api/v1/dev/dmca?owner=github:dmca-dev&active=1
HTTP 200
[Asserts]
jsonpath "$.takedowns" count == 2
jsonpath "$.strikes[0].strike_count" == 2

GET {{base}}/api/v1/gizlets/github.com/dmca-dev/rom-4
HTTP 200
[Asserts]
jsonpath "$.repo" == "github.com/dmca-dev/rom-4"
