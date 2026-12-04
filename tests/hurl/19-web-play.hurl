# The web player: a gizlet with a web package (wasm32-unknown-emscripten) plays at /play/...; its
# files come from gameplay.<host>, sandboxed; the input module is at /sdk/input/; and each account
# keeps its key mapping at /api/v1/me/input.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/web-game
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/web-game/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# Play online points at the player once the shown release has a web package.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/web-game
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.targets" contains "wasm32-unknown-emscripten"
jsonpath "$.play_url" == "/play/github.com/fixture-org/web-game"

GET {{base}}/play/github.com/fixture-org/web-game
HTTP 200
[Asserts]
header "Content-Type" contains "text/html"
header "Content-Security-Policy" contains "frame-src https:"
header "Content-Security-Policy" contains "frame-ancestors 'none'"
body contains "data-entry=\"index.html\""
body contains "sandbox=\"allow-scripts allow-pointer-lock\""
body contains "/app/player.js"

# A gizlet without a web package has no player.
GET {{base}}/play/github.com/fixture-org/hello-gizlet
HTTP 404

# The game's files, unpacked from the mirrored package, from any origin and never with this host's origin.
GET {{base}}/github.com/fixture-org/web-game/v1.0.0/index.html
X-Forwarded-Host: gameplay.mirror.test
HTTP 200
[Asserts]
header "Content-Type" == "text/html; charset=utf-8"
header "Access-Control-Allow-Origin" == "*"
header "Cache-Control" == "no-cache"
header "Content-Security-Policy" startsWith "sandbox allow-scripts allow-pointer-lock; default-src https://gameplay.mirror.test data: blob:;"
header "Content-Security-Policy" not contains "gizlet.io"
body contains "<title>web game</title>"

GET {{base}}/github.com/fixture-org/web-game/v1.0.0/assets/level.txt
X-Forwarded-Host: gameplay.mirror.test
HTTP 200
[Asserts]
header "Content-Type" == "text/plain; charset=utf-8"
body == "level 1\n"

# Any file a browser can open as a document is sandboxed too, such as an SVG with a script.
GET {{base}}/github.com/fixture-org/web-game/v1.0.0/art/badge.svg
X-Forwarded-Host: gameplay.mirror.test
HTTP 200
[Asserts]
header "Content-Type" == "image/svg+xml"
header "Content-Security-Policy" startsWith "sandbox allow-scripts allow-pointer-lock;"

GET {{base}}/github.com/fixture-org/web-game/v1.0.0/assets/level.txt
X-Forwarded-Host: gameplay.mirror.test
HTTP 200
[Asserts]
header "Content-Security-Policy" startsWith "sandbox "

# The package's own records, other files, and other gizlets' packages are not served.
GET {{base}}/github.com/fixture-org/web-game/v1.0.0/manifest.json
X-Forwarded-Host: gameplay.mirror.test
HTTP 404

GET {{base}}/github.com/fixture-org/web-game/v1.0.0/missing.js
X-Forwarded-Host: gameplay.mirror.test
HTTP 404

GET {{base}}/github.com/fixture-org/hello-gizlet/v0.2.0/game
X-Forwarded-Host: gameplay.mirror.test
HTTP 404

# gizlet-input on the gameplay host, so games load it from the mirror they are played on.
GET {{base}}/sdk/input/1.js
X-Forwarded-Host: gameplay.mirror.test
HTTP 200
[Asserts]
header "Access-Control-Allow-Origin" == "*"
body contains "export * from"

# Nothing else of the site is on the gameplay host.
GET {{base}}/api/v1/me
X-Forwarded-Host: gameplay.mirror.test
HTTP 404

# A forwarded gameplay host that is not a listed mirror is the site.
GET {{base}}/github.com/fixture-org/web-game/v1.0.0/index.html
X-Forwarded-Host: gameplay.evil.example
HTTP 404
[Asserts]
header "Content-Security-Policy" not contains "sandbox allow-scripts"

GET {{base}}/sdk/input/1.js
HTTP 200
[Asserts]
header "Access-Control-Allow-Origin" == "*"
header "Content-Type" contains "text/javascript"
body contains "export * from"

GET {{base}}/sdk/input/1.2.1/index.js
HTTP 200
[Asserts]
header "Cache-Control" contains "immutable"
body contains "guest"

GET {{base}}/sdk/input/../wrangler.jsonc
HTTP 404

# The account's mapping.
GET {{base}}/api/v1/me/input
HTTP 401

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email": "player-{{run}}@example.com", "password": "correct horse battery", "name": "Player", "callbackURL": "/controllers"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=player-{{run}}@example.com
HTTP 200
[Captures]
player_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{player_verify}}&callbackURL=%2Fcontrollers
HTTP 302
[Captures]
player: header "set-auth-token"

GET {{base}}/api/v1/me/input
Authorization: Bearer {{player}}
HTTP 200
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.mapping" == null

# K moved from A to B; Escape is reserved and dropped; every target is listed once stored.
PUT {{base}}/api/v1/me/input
Authorization: Bearer {{player}}
{"mapping": {"version": 1, "keyboard": {"a": ["Space", "Enter"], "b": ["Backspace", "KeyJ", "KeyK", "Escape"]}}}
HTTP 200
[Asserts]
jsonpath "$.mapping.version" == 1
jsonpath "$.mapping.keyboard.b" count == 3
jsonpath "$.mapping.keyboard.b[2]" == "KeyK"
jsonpath "$.mapping.keyboard.start[0]" == "KeyP"
jsonpath "$.mapping.sticks.left.deadzone" == 0.2

GET {{base}}/api/v1/me/input
Authorization: Bearer {{player}}
HTTP 200
[Asserts]
jsonpath "$.mapping.keyboard.b[2]" == "KeyK"

PUT {{base}}/api/v1/me/input
Authorization: Bearer {{player}}
{"mapping": {"version": 2}}
HTTP 400

# The defaults are not kept: the row goes.
PUT {{base}}/api/v1/me/input
Authorization: Bearer {{player}}
{"mapping": {"version": 1}}
HTTP 200
[Asserts]
jsonpath "$.mapping" == null

DELETE {{base}}/api/v1/me/input
Authorization: Bearer {{player}}
HTTP 200

GET {{base}}/controllers
HTTP 200
[Asserts]
body contains "id=\"ctl-keys\""
body contains "id=\"player-i18n\""
