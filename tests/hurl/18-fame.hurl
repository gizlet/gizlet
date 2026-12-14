# Seasons of Fame (src/fame.ts): a fan and a handheld act on fame-dev/fame-game before and after it is
# listed, its developer acts on their own gizlet, and the gizlet's flame, the contributor ranking and
# the developer's card add up the same points. Then handles, cards, public history and seasons.
# Logging happens after each answer (waitUntil), so reads that follow a write retry.

# --- The gizlet, published and checked ----------------------------------------------------------

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"
jsonpath "$.fame" == 0

# Season 0 starts with what was there before it (nothing of this gizlet's yet).
POST {{base}}/api/v1/admin/fame/maintain
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/api/v1/seasons
HTTP 200
[Asserts]
jsonpath "$.seasons[0].number" == 0
jsonpath "$.seasons[0].current" == true
jsonpath "$.seasons[0].tiers" count == 7
jsonpath "$.tiers[6]" == "prism"

# --- A fan, and the developer with GitHub linked -----------------------------------------------

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.18
{"email": "fame-fan-{{run}}@example.com", "password": "correct horse battery", "name": "Fame Fan", "callbackURL": "/account"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=fame-fan-{{run}}@example.com
HTTP 200
[Captures]
fan_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{fan_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
fan: header "set-auth-token"

GET {{base}}/api/v1/me
Authorization: Bearer {{fan}}
HTTP 200
[Captures]
fan_id: jsonpath "$.user.id"
[Asserts]
# Without GitHub linked, an account has no handle until it chooses one.
jsonpath "$.user.handle" == null
jsonpath "$.user.page_url" == null

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.19
{"email": "fame-dev-{{run}}@example.com", "password": "correct horse battery", "name": "Fame Dev", "callbackURL": "/account"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=fame-dev-{{run}}@example.com
HTTP 200
[Captures]
dev_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{dev_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
dev: header "set-auth-token"

POST {{base}}/api/v1/auth/link-social
Origin: {{site}}
Authorization: Bearer {{dev}}
{"provider": "github", "callbackURL": "/account#fame"}
HTTP 200
[Captures]
dev_authorize: jsonpath "$.url"
dev_state_cookie: cookie "better-auth.state"

GET {{dev_authorize}}&fixture_login=fame-dev
HTTP 302
[Captures]
dev_code: header "Location" regex "code=([^&]+)"
dev_state: header "Location" regex "state=([^&]+)"

GET {{base}}/api/v1/auth/callback/github?code={{dev_code}}&state={{dev_state}}
Cookie: better-auth.state={{dev_state_cookie}}
HTTP 302
[Asserts]
header "Location" not contains "error"

# Linking GitHub gives the account its login as its handle; the card says it is verified.
GET {{base}}/api/v1/me
Authorization: Bearer {{dev}}
HTTP 200
[Asserts]
jsonpath "$.user.github_login" == "fame-dev"
jsonpath "$.user.handle" == "fame-dev"
jsonpath "$.user.page_url" == "{{site}}/@fame-dev"

# --- Before the listing: nothing counts --------------------------------------------------------

PUT {{base}}/api/v1/me/likes/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
HTTP 200

# A handheld downloads it before it signs in: the download is its own.
GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Captures]
sha: jsonpath "$.package.sha256"

# Neither a probe nor a resume counts toward the two downloads asserted below.
HEAD {{base}}/assets/github.com/fame-dev/fame-game/v1.0.0/dev.fixture.famegame-1.0.0-aarch64-unknown-linux-gnu-lite.gzl?sha256={{sha}}
Authorization: Bearer {{fan}}
HTTP 200

GET {{base}}/assets/github.com/fame-dev/fame-game/v1.0.0/dev.fixture.famegame-1.0.0-aarch64-unknown-linux-gnu-lite.gzl?sha256={{sha}}
Authorization: Bearer {{fan}}
Range: bytes=0-15
HTTP 206

GET {{base}}/assets/github.com/fame-dev/fame-game/v1.0.0/dev.fixture.famegame-1.0.0-aarch64-unknown-linux-gnu-lite.gzl?sha256={{sha}}
X-Gizlet-Device: handheld-fame-{{run}}
HTTP 200

GET {{base}}/api/v1/me/fame/history
Authorization: Bearer {{fan}}
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.events" count == 1
jsonpath "$.events[0].action" == "like"
jsonpath "$.events[0].outcome" == "not_listed"
jsonpath "$.events[0].points" == 0

GET {{base}}/api/v1/me/fame
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
jsonpath "$.handle" == null
jsonpath "$.card.fame" == 0
jsonpath "$.card.tier.key" == "graphite"

# --- Listed: +50, and the like that waited counts now ------------------------------------------

POST {{base}}/api/v1/admin/gizlets/github.com/fame-dev/fame-game/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "listed"}
HTTP 200

GET {{base}}/api/v1/me/fame/history
Authorization: Bearer {{fan}}
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.events[0].action" == "like"
jsonpath "$.events[0].outcome" == "scored"
jsonpath "$.events[0].points" == 1
jsonpath "$.events[0].gizlet_points" == 5

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game
HTTP 200
[Asserts]
jsonpath "$.visibility" == "listed"
jsonpath "$.fame" == 55

# The developer's own actions never count.
PUT {{base}}/api/v1/me/likes/github.com/fame-dev/fame-game
Authorization: Bearer {{dev}}
HTTP 200

GET {{base}}/api/v1/me/fame/history
Authorization: Bearer {{dev}}
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.events[0].action" == "like"
jsonpath "$.events[0].outcome" == "author"

# --- One score per kind a season ----------------------------------------------------------------

POST {{base}}/api/v1/me/comments/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Lovely game."}
HTTP 201
[Captures]
first_comment: jsonpath "$.id"

POST {{base}}/api/v1/me/comments/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Still lovely."}
HTTP 201

POST {{base}}/api/v1/me/comments/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Replying to myself.", "parent_id": {{first_comment}}}
HTTP 201

PUT {{base}}/api/v1/me/ratings/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
{"stars": 4}
HTTP 200

PUT {{base}}/api/v1/me/ratings/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
{"stars": 5}
HTTP 200

# Taking the like back takes nothing away; liking again counts nothing more.
DELETE {{base}}/api/v1/me/likes/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
HTTP 200

PUT {{base}}/api/v1/me/likes/github.com/fame-dev/fame-game
Authorization: Bearer {{fan}}
HTTP 200

GET {{base}}/api/v1/me/fame/history
Authorization: Bearer {{fan}}
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.events" count == 8
jsonpath "$.events[0].action" == "like"
jsonpath "$.events[0].outcome" == "repeat"
jsonpath "$.events[1].action" == "unlike"
jsonpath "$.events[1].outcome" == "no_points"
jsonpath "$.events[2].action" == "rerate"
jsonpath "$.events[2].outcome" == "no_points"
jsonpath "$.events[2].stars" == 5
jsonpath "$.events[3].action" == "rate"
jsonpath "$.events[3].outcome" == "scored"
jsonpath "$.events[4].action" == "comment"
jsonpath "$.events[4].reply" == true
jsonpath "$.events[4].outcome" == "reply"
jsonpath "$.events[5].outcome" == "repeat"
jsonpath "$.events[6].action" == "comment"
jsonpath "$.events[6].outcome" == "scored"
jsonpath "$.events[6].points" == 2

GET {{base}}/api/v1/me/fame
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
jsonpath "$.card.fame" == 4

# --- The handheld signs in to the fan's account: its download counts for them ------------------

POST {{base}}/api/v1/auth/device/code
{"client_id": "gizlet-os"}
HTTP 200
[Captures]
device_code: jsonpath "$.device_code"
user_code: jsonpath "$.user_code"

GET {{base}}/api/v1/auth/device?user_code={{user_code}}
Authorization: Bearer {{fan}}
HTTP 200

POST {{base}}/api/v1/auth/device/approve
Origin: {{site}}
Authorization: Bearer {{fan}}
{"userCode": "{{user_code}}"}
HTTP 200

POST {{base}}/api/v1/auth/device/token
X-Gizlet-Device: handheld-fame-{{run}}
[Options]
delay: 5500
{"grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "{{device_code}}", "client_id": "gizlet-os"}
HTTP 200
[Captures]
handheld: jsonpath "$.access_token"

GET {{base}}/api/v1/me/fame
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
jsonpath "$.card.fame" == 5
jsonpath "$.card.collected" == 1

# Signed in, the same handheld downloads it again: once a season.
GET {{base}}/assets/github.com/fame-dev/fame-game/v1.0.0/dev.fixture.famegame-1.0.0-aarch64-unknown-linux-gnu-lite.gzl?sha256={{sha}}
Authorization: Bearer {{handheld}}
X-Gizlet-Device: handheld-fame-{{run}}
HTTP 200

GET {{base}}/api/v1/me/fame/history
Authorization: Bearer {{fan}}
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.events[0].action" == "download"
jsonpath "$.events[0].outcome" == "repeat"
jsonpath "$.events[0].device" startsWith "…"
jsonpath "$.events[?(@.outcome == 'scored')].action" contains "download"

# --- Awesome: +100, once -----------------------------------------------------------------------

PUT {{base}}/api/v1/admin/gizlets/github.com/fame-dev/fame-game/marks/awesome
Authorization: Bearer {{admin_token}}
{}
HTTP 200
[Asserts]
jsonpath "$.marks" contains "awesome"

# --- Three numbers that agree: the flame, the ranking and the developer's card ------------------
# 50 listed + 5 like + 10 comment + 0 rating + 1 download + 100 awesome.

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game
[Options]
retry: 20
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.fame" == 166
jsonpath "$.marks" contains "awesome"

GET {{base}}/api/v1/social/contributors/github
HTTP 200
[Asserts]
jsonpath "$.scope" == "season"
jsonpath "$.contributors[?(@.login == 'fame-dev')].fame" == 166
jsonpath "$.contributors[?(@.login == 'fame-dev')].gizlets" == 1
# Its entry opens the developer's own page on the site, and its icon their GitHub profile.
jsonpath "$.contributors[?(@.login == 'fame-dev')].page" == "/@fame-dev"
jsonpath "$.contributors[?(@.login == 'fame-dev')].url" == "https://github.com/fame-dev"

GET {{base}}/api/v1/social/contributors/github?scope=total
HTTP 200
[Asserts]
jsonpath "$.scope" == "total"
jsonpath "$.contributors[?(@.login == 'fame-dev')].fame" == 166

GET {{base}}/api/v1/social/contributors/github?scope=forever
HTTP 400

# Gizlet user Fame leaderboard: fame-dev appears with the same Fame and tier as their card;
# the pure player (fan) has no handle yet, so they do not appear until they choose one.
GET {{base}}/api/v1/fame/leaderboard
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.scope" == "season"
jsonpath "$.season" == 0
jsonpath "$.users[?(@.handle == 'fame-dev')].fame" == 166
jsonpath "$.users[?(@.handle == 'fame-dev')].tier" == "bronze"
jsonpath "$.users[?(@.handle == 'fame-dev')].gizlets" == 1
jsonpath "$.users[?(@.handle == 'fame-dev')].verified" == true
jsonpath "$.users[?(@.handle == 'fame-dev')].page" == "/@fame-dev"
body not contains "Fame Fan"

GET {{base}}/api/v1/fame/leaderboard?scope=total
HTTP 200
[Asserts]
jsonpath "$.scope" == "total"
jsonpath "$.season" == null
jsonpath "$.users[?(@.handle == 'fame-dev')].fame" == 166
jsonpath "$.users[?(@.handle == 'fame-dev')].tier" == null

GET {{base}}/api/v1/users/fame-dev/card
HTTP 200
[Asserts]
jsonpath "$.handle" == "fame-dev"
jsonpath "$.verified" == true
jsonpath "$.fame" == 166
jsonpath "$.tier.key" == "bronze"
jsonpath "$.next.key" == "silver"
jsonpath "$.role" == "creator"
jsonpath "$.crafted_downloads" == 1
jsonpath "$.crafted_likes" == 1
jsonpath "$.ring.days" == 30
jsonpath "$.ring.values" count == 30
jsonpath "$.page_url" == "{{site}}/@fame-dev"
jsonpath "$.png.front" matches /\/@fame-dev\?format=png&v=[0-9a-f]{12}$/
jsonpath "$.png.og" contains "frame=og"
jsonpath "$.id" not exists
jsonpath "$.user_id" not exists

GET {{base}}/api/v1/me
Authorization: Bearer {{dev}}
HTTP 200
[Asserts]
jsonpath "$.contribution.fame" == 166
jsonpath "$.contribution.gizlets" == 1

# --- The gizlet's public history: no ids, handhelds or stars, nothing taken back -----------------

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game/history
HTTP 200
[Asserts]
jsonpath "$.days" count == 1
jsonpath "$.days[0].downloads" == 2
jsonpath "$.days[0].events[*].action" contains "like"
jsonpath "$.days[0].events[*].action" contains "comment"
jsonpath "$.days[0].events[*].action" contains "rate"
jsonpath "$.days[0].events[*].action" contains "list"
jsonpath "$.days[0].events[*].action" contains "awesome"
body not contains "unlike"
body not contains "uncomment"
body not contains "{{fan_id}}"
body not contains "handheld-fame-{{run}}"
body not contains "stars"
body not contains "Replying to myself"

# --- Handles ------------------------------------------------------------------------------------

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: application/json
{"handle": "fame-dev"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "handle_taken"

# A developer's GitHub login is only for the account linked to it.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: application/json
{"handle": "Fixture-Org"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "handle_protected"

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: application/json
{"handle": "account"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "handle_reserved"

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: application/json
{"handle": "-bad--name"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "handle_format"

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: text/plain
`{"handle": "fan-{{run}}"}`
HTTP 400

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: application/json
{"handle": "fan-{{run}}"}
HTTP 200
[Asserts]
jsonpath "$.handle" == "fan-{{run}}"
jsonpath "$.verified" == false
jsonpath "$.page_url" == "{{site}}/@fan-{{run}}"

# The first handle starts no wait; the change after it starts 30 days.
PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: application/json
{"handle": "fan-two-{{run}}"}
HTTP 200

# Once the pure player chooses a handle, they appear on the Gizlet user Fame leaderboard too.
GET {{base}}/api/v1/fame/leaderboard
HTTP 200
[Asserts]
jsonpath "$.users[?(@.handle == 'fan-two-{{run}}')].name" == "Fame Fan"
jsonpath "$.users[?(@.handle == 'fan-two-{{run}}')].fame" == 5
jsonpath "$.users[?(@.handle == 'fan-two-{{run}}')].tier" == "graphite"
jsonpath "$.users[?(@.handle == 'fan-two-{{run}}')].gizlets" == 0
jsonpath "$.users[?(@.handle == 'fan-two-{{run}}')].verified" == false
jsonpath "$.users[?(@.handle == 'fan-two-{{run}}')].page" == "/@fan-two-{{run}}"

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{fan}}
Content-Type: application/json
{"handle": "fan-three-{{run}}"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "too_soon"
jsonpath "$.error.retry_at" isIsoDate

# The old handle leads to the new one, and nobody else can take it meanwhile.
GET {{base}}/@fan-{{run}}?side=back
HTTP 302
[Asserts]
header "Location" == "/@fan-two-{{run}}?side=back"

GET {{base}}/api/v1/users/fan-{{run}}/card
HTTP 302
[Asserts]
header "Location" == "/api/v1/users/fan-two-{{run}}/card"

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{dev}}
Content-Type: application/json
{"handle": "fan-{{run}}"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "handle_taken"

# --- The page -----------------------------------------------------------------------------------

GET {{base}}/@fame-dev?lang=en
HTTP 200
[Asserts]
header "Content-Type" contains "text/html"
xpath "string(//main/@data-view)" == "card"
xpath "string(//h1)" == "@fame-dev"
xpath "string(//meta[@property='og:image']/@content)" matches /\/@fame-dev\?format=png&frame=og&v=[0-9a-f]{12}$/
xpath "string(//meta[@name='twitter:card']/@content)" == "summary_large_image"
xpath "count(//button[contains(@class, 'fame-card')])" == 1
xpath "string(//a[contains(@href, 'side=back')]/@download)" == "gizlet-fame-dev-s0-back.png"
xpath "count(//script[@id='card-data'])" == 1
body contains "href=\"/github.com/fame-dev/fame-game\""
xpath "string(//p[@class='card-facts'])" contains "GitHub verified"

GET {{base}}/_data/en/@fame-dev
HTTP 200
[Asserts]
jsonpath "$.view" == "card"
jsonpath "$.data.card.fame" == 166
jsonpath "$.data.works[0].repo" == "github.com/fame-dev/fame-game"

# Handles match whatever their case; the page answers at the handle as written.
GET {{base}}/@FAME-DEV
HTTP 302
[Asserts]
header "Location" == "/@fame-dev"

# The bare face Browser Run photographs.
GET {{base}}/@fame-dev?capture=1&side=back&frame=og
HTTP 200
[Asserts]
header "Cache-Control" == "no-store"
xpath "string(//body/@class)" == "card-capture frame-og"
xpath "string(//canvas/@width)" == "1200"

# Asked for a version it no longer shows, it says so: a PNG is kept only under the version it shows.
GET {{base}}/@fame-dev?capture=1&side=back&frame=og&v=0000000000000000
HTTP 409

GET {{base}}/@fame-dev?format=gif
HTTP 400

GET {{base}}/@fame-dev?side=top
HTTP 400

GET {{base}}/@fame-dev?season=x
HTTP 400

GET {{base}}/@fame-dev?season=9
HTTP 404

GET {{base}}/@nobody-at-all-{{run}}
HTTP 404

# A developer with no account here: their developer page.
GET {{base}}/@fixture-org
HTTP 302
[Asserts]
header "Location" == "/github.com/fixture-org"

# The gizlet's page: its awesome mark, stars to rate it and its activity.
GET {{base}}/github.com/fame-dev/fame-game?lang=en
HTTP 200
[Asserts]
xpath "count(//p[contains(@class, 'gz-awesome')])" == 1
xpath "count(//div[@class='rating']//button[@data-stars])" == 5
xpath "count(//section[@id='history']//li[contains(@class, 'history-download')])" == 1
xpath "string(//dd[@class='gz-flame'])" contains "166"

# The account's Fame tab: its card, handle and history.
GET {{base}}/account?lang=en
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
xpath "count(//section[@id='panel-fame'])" == 1
xpath "string(//form[@id='handle-form']/@data-current)" == "fan-two-{{run}}"
xpath "count(//ul[@class='fame-history']/li)" >= 8

# --- Seasons ------------------------------------------------------------------------------------

PUT {{base}}/api/v1/admin/seasons/1
{"starts_at": "2099-01-01T00:00:00Z"}
HTTP 401

PUT {{base}}/api/v1/admin/seasons/2
Authorization: Bearer {{admin_token}}
{"starts_at": "2099-01-01T00:00:00Z"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "not_next"

PUT {{base}}/api/v1/admin/seasons/1
Authorization: Bearer {{admin_token}}
{"starts_at": "2020-01-01T00:00:00Z"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "too_early"

PUT {{base}}/api/v1/admin/seasons/1
Authorization: Bearer {{admin_token}}
{"starts_at": "2099-01-01T00:00:00Z", "tiers": [0, 50, 40, 400, 1000, 2500, 5000]}
HTTP 400

PUT {{base}}/api/v1/admin/seasons/1
Authorization: Bearer {{admin_token}}
{"starts_at": "2099-01-01T00:00:00Z", "tiers": [0, 50, 150, 400, 1000, 2500, 5000]}
HTTP 200
[Asserts]
jsonpath "$.seasons" count == 2
jsonpath "$.seasons[0].ends_at" == "2099-01-01T00:00:00.000Z"
jsonpath "$.seasons[1].tiers[1]" == 50
jsonpath "$.seasons[1].current" == false

# Season 1 has not started: asking for it finds nothing yet, and the card shows season 0.
GET {{base}}/api/v1/users/fame-dev/card?season=1
HTTP 404

GET {{base}}/api/v1/users/fame-dev/card
HTTP 200
[Asserts]
jsonpath "$.season" == 0
jsonpath "$.seasons" count == 1
