# Read-only. The catalog and its featured titles change independently of site deployments.
GET https://gizlet.io/explore?lang=zh-CN&kind=app&category=game&platform=gba
HTTP 200
[Captures]
static_root: xpath "string(//script[@type='module']/@src)" regex "^(/static/v-[a-z0-9]+)/"
[Asserts]
xpath "count(//a[@data-platform='gba' and @aria-current='page'])" == 1
xpath "count(//aside[@class='launcher-note']//a[@href='mailto:dmca@gizlet.io'])" == 1
xpath "count(//aside[@class='launcher-note']//a[@href='/dmca?lang=zh-CN#copyright-contact'])" == 1
body contains "仅展示启动器信息，不提供下载。"
body contains "可能包含用户上传的 ROM。"

GET https://gizlet.io{{static_root}}/app/behaviors/platform-gallery.js
HTTP 200

GET https://gizlet.io{{static_root}}/museum/platforms/gba.mesh
HTTP 200
[Asserts]
bytes count > 1024

GET https://gizlet.io{{static_root}}/game-box.css
HTTP 200
[Asserts]
body contains ".gbx-viewer"

GET https://gizlet.io/explore?lang=en&category=game&platform=snes&awesome=1
HTTP 200
[Asserts]
xpath "count(//section[@id='featured'])" == 1
xpath "count(//aside[@class='launcher-note']//a[@href='/dmca?lang=en#copyright-contact'])" == 1

GET https://gizlet.io/explore?lang=zh-TW&category=game&platform=gb
HTTP 200
[Asserts]
xpath "count(//aside[@class='launcher-note']//a[@href='/dmca?lang=zh-TW#copyright-contact'])" == 1

GET https://gizlet.io/explore?lang=ja&category=game&platform=nes
HTTP 200
[Asserts]
xpath "count(//aside[@class='launcher-note']//a[@href='/dmca?lang=ja#copyright-contact'])" == 1

GET https://gizlet.io/explore?lang=en&category=game&platform=native&q=play
HTTP 200
[Asserts]
xpath "count(//aside[@class='launcher-note'] | //section[@id='featured'])" == 0
