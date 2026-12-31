# Read-only checks against production after a deploy.
GET https://gizlet.io/api/v1/healthz
HTTP 200
[Asserts]
jsonpath "$.ok" == true

GET https://gizlet.io/api/v1
HTTP 200
[Asserts]
jsonpath "$.name" == "Gizlet API"

GET https://gizlet.io/
HTTP 200
[Captures]
static_root: xpath "string(//script[@type='module']/@src)" regex "^(/static/v-[a-z0-9]+)/"
[Asserts]
header "content-security-policy" contains "script-src 'self' https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/;"
# Deployed minified (scripts/minify.ts): the page's head is not one tag a line.
body not contains "</title>\n"

GET https://gizlet.io{{static_root}}/site.css
HTTP 200
[Asserts]
body not contains "/*"
body not contains "\n  "

GET https://gizlet.io{{static_root}}/app/router.js
HTTP 200
[Asserts]
body not contains "// "
body not matches /\n./

GET https://www.gizlet.io/github.com/gizlet/gizlet
HTTP 301
[Asserts]
header "Location" == "https://gizlet.io/github.com/gizlet/gizlet"

POST https://gizlet.io/api/v1/auth/device/code
{"client_id": "gizlet-os"}
HTTP 200
[Asserts]
jsonpath "$.verification_uri" == "https://gizlet.io/device"

GET https://gizlet.io/api/v1/me
HTTP 401

GET https://gizlet.io/api/v1/gizlets?sort=score&limit=1
HTTP 200
[Asserts]
jsonpath "$.gizlets" exists

# Kinds: every gizlet has one, and the list filters by it.
GET https://gizlet.io/api/v1/gizlets?kind=app&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.kind != 'app')]" not exists

GET https://gizlet.io/api/v1/gizlets?kind=service
HTTP 200
[Asserts]
jsonpath "$.gizlets" exists

GET https://gizlet.io/api/v1/gizlets?kind=rom
HTTP 400

GET https://gizlet.io/api/v1/gizlets?kind=runtime
HTTP 400

GET https://gizlet.io/api/v1/gizlets?category=game&platform=portmaster
HTTP 200
[Asserts]
jsonpath "$.gizlets" exists

GET https://gizlet.io/api/v1/gizlets?category=launcher&limit=1
HTTP 200
[Asserts]
jsonpath "$.gizlets" exists

GET https://gizlet.io/api/v1/gizlets?category=installer&limit=1
HTTP 400

GET https://gizlet.io/dmca
HTTP 200
[Asserts]
body contains "dmca@gizlet.io"

GET https://gizlet.io/dmca?lang=en
HTTP 200
[Asserts]
xpath "string(//h2[@id='game-compatibility'])" == "Third-party games and compatibility"
xpath "string(//*[@id='copyright-contact']//strong)" contains "within 72 hours"
xpath "string(//*[@id='copyright-contact']//a/@href)" == "mailto:dmca@gizlet.io"

GET https://gizlet.io/dmca?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//h2[@id='game-compatibility'])" == "第三方游戏与兼容性"
xpath "string(//*[@id='copyright-contact']//strong)" contains "72 小时内核实并处理"
xpath "string(//*[@id='copyright-contact']//a/@href)" == "mailto:dmca@gizlet.io"

GET https://gizlet.io/dmca?lang=zh-TW
HTTP 200
[Asserts]
xpath "string(//h2[@id='game-compatibility'])" == "第三方遊戲與相容性"
xpath "string(//*[@id='copyright-contact']//strong)" contains "72 小時內查證並處理"
xpath "string(//*[@id='copyright-contact']//a/@href)" == "mailto:dmca@gizlet.io"

GET https://gizlet.io/dmca?lang=ja
HTTP 200
[Asserts]
xpath "string(//h2[@id='game-compatibility'])" == "第三者のゲームと互換性"
xpath "string(//*[@id='copyright-contact']//strong)" contains "72 時間以内"
xpath "string(//*[@id='copyright-contact']//a/@href)" == "mailto:dmca@gizlet.io"

GET https://gizlet.io/explore?kind=service&lang=en
HTTP 200
[Asserts]
xpath "string(//nav[@aria-label='Categories']//a[@aria-current='page']/span[1])" == "Services"

GET https://gizlet.io/api/v1/handhelds/catalog
HTTP 200
[Asserts]
header "cache-control" contains "max-age=300"
jsonpath "$.handhelds" count > 100

GET https://gizlet.io/api/v1/me/ratings
HTTP 401
