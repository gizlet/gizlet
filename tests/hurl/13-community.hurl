# The community: published gizlets on the web with their developers, likes and comments, Explore's
# sidebar and sheets, and taking a gizlet down (unpublished) or removing it for malware (blocked).

# --- Published: on the web and installable by link, but not in the lists handhelds browse --------

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"
jsonpath "$.likes" == 0
jsonpath "$.comments" == 0
jsonpath "$.owner" == "fixture-org"
# Its developer, as GitHub describes them, read on first sight.
jsonpath "$.developer.login" == "fixture-org"
jsonpath "$.developer.kind" == "organization"
jsonpath "$.developer.name" == "Fixture Org"
jsonpath "$.developer.bio" == "Tiny games for pocket computers."
jsonpath "$.developer.followers" == 1234
jsonpath "$.developer.github_url" == "https://github.com/fixture-org"
jsonpath "$.developer.page_url" == "{{site}}/github.com/fixture-org"
jsonpath "$.developer.avatar_url" matches /^https:\/\/gizlet\.io\/assets\/developers\/github\.com\/fixture-org\/[0-9a-f]{16}\.png$/
jsonpath "$.developer.links" count == 2
jsonpath "$.developer.links[0].kind" == "website"
jsonpath "$.developer.links[0].url" == "https://fixture-org.example/"
jsonpath "$.developer.links[1].kind" == "x"
jsonpath "$.developer.links[1].url" == "https://x.com/fixtureorg"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite
HTTP 200
[Captures]
avatar: jsonpath "$.developer.avatar_url" regex "/assets(/developers/.+)$"

# The picture is a PNG from Gizlet, so handhelds and mirrors load it too.
GET {{base}}/assets{{avatar}}
HTTP 200
[Asserts]
header "content-type" == "image/png"
header "cache-control" contains "immutable"

GET {{base}}/assets/developers/github.com/fixture-org/0000000000000000.png
HTTP 404

# Handhelds browse listed gizlets only; Explore on the web shows published ones too.
GET {{base}}/api/v1/gizlets?q=fan-favourite
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/gizlets?q=fan-favourite&scope=web
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].visibility" == "published"
jsonpath "$.gizlets[0].tags" count == 1
jsonpath "$.gizlets[0].tags[0]" == "puzzle"

GET {{base}}/api/v1/gizlets?tag=logic&q=fan-favourite&scope=web
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].tags[0]" == "puzzle"

GET {{fixture}}/token?repo=fixture-org/wrong-subcategory&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
wrong_subcategory_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{wrong_subcategory_token}}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "utility"
jsonpath "$.error.message" contains "not available under game"

GET {{base}}/api/v1/gizlets?scope=everything
HTTP 400

# Private repositories stay off Explore, though their pages and links work.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet
HTTP 200
[Asserts]
jsonpath "$.private" == true
jsonpath "$.developer.page_url" == null

GET {{base}}/github.com/fixture-org/secret-gizlet?view=sheet&lang=en
HTTP 200
[Asserts]
xpath "string(//a[@class='dev-chip']/@href)" == "https://github.com/fixture-org"
xpath "string(//a[@class='dev-head']/@href)" == "https://github.com/fixture-org"

GET {{base}}/api/v1/gizlets?q=secret-gizlet&scope=web
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

# Explore's Voting tab was Explore sorted by votes; it is Explore, sorted by likes, now.
GET {{base}}/explore/voting?q=fan
HTTP 301
[Asserts]
header "Location" == "/explore?q=fan"

GET {{base}}/explore?q=fan-favourite&lang=en
HTTP 200
[Asserts]
body contains "href=\"/github.com/fixture-org/fan-favourite\""
xpath "string(//p[@class='explore-count'])" == "1 gizlet"
# Categories show counts and the tag list shows the names that match the search.
xpath "string(//nav[@aria-label='Categories']//a[@href='/explore?q=fan-favourite&kind=app&category=game']/span[@class='n'])" == "1"
xpath "string(//nav[@aria-label='Tags']/a[1])" == "All tags"
xpath "string(//nav[@aria-label='Tags']//a[@href='/explore?q=fan-favourite&genre=puzzle'])" == "Puzzle"
xpath "count(//nav[@aria-label='Tags']//span[@class='n'])" == 0
xpath "count(//nav[@aria-label='Tags']//a[@href='/explore?q=fan-favourite&genre=action'])" == 0
# Cartridges open in a sheet over the page (public/static/app/behaviors/sheet.js, on Explore).
xpath "string(//main/@data-view)" == "explore"
xpath "count(//script[@id='community-i18n'])" == 1

GET {{base}}/explore?genre=puzzle&lang=en
HTTP 200
[Asserts]
xpath "string(//nav[@aria-label='Categories']//a[@aria-current='page']/span[1])" == "All categories"
xpath "string(//nav[@aria-label='Tags']//a[@aria-current='page']/span[1])" == "Puzzle"
body contains "href=\"/github.com/fixture-org/fan-favourite\""
body not contains "href=\"/github.com/fixture-org/rocket-snail\""
xpath "string(//form[@role='search']//input[@name='genre']/@value)" == "puzzle"

GET {{base}}/explore?kind=service&genre=puzzle&lang=en
HTTP 200
[Asserts]
xpath "string(//nav[@aria-label='Categories']//a[@aria-current='page']/span[1])" == "Services"
xpath "string(//nav[@aria-label='Tags']//a[@aria-current='page']/span[1])" == "Puzzle"
xpath "string(//p[@class='explore-count'])" == "0 gizlets"
xpath "count(//a[contains(@class, 'cart')])" == 0

# Store picks only: what handhelds browse.
GET {{base}}/explore?q=fan-favourite&picks=1&lang=en
HTTP 200
[Asserts]
xpath "count(//a[contains(@class, 'cart')])" == 0
xpath "string(//nav[@aria-label='Show']//a[@aria-current='page'])" == "Store picks only"

GET {{base}}/explore?genre=nonsense&sort=sideways&lang=en
HTTP 200
[Asserts]
xpath "string(//nav[@aria-label='Categories']//a[@aria-current='page']/span[1])" == "All categories"
xpath "string(//nav[@aria-label='Sort by']//a[@aria-current='page'])" == "Default"

# The sheet: the gizlet in short, without the page around it; and its data, which the browser renders the same.
GET {{base}}/_data/en/github.com/fixture-org/fan-favourite?view=sheet
HTTP 200
[Asserts]
jsonpath "$.view" == "sheet"
jsonpath "$.data.repo" == "github.com/fixture-org/fan-favourite"
jsonpath "$.data.developer.login" == "fixture-org"

GET {{base}}/github.com/fixture-org/fan-favourite?view=sheet&lang=en
HTTP 200
[Asserts]
body not contains "<html"
xpath "string(//article[@class='sheet-body']/@data-repo)" == "github.com/fixture-org/fan-favourite"
xpath "string(//h2[@id='sheet-title'])" == "fan-favourite"
xpath "string(//button[contains(@class, 'like')]/@data-like)" == "github.com/fixture-org/fan-favourite"
xpath "string(//a[@class='dev-chip']/@href)" == "/github.com/fixture-org"
xpath "string(//a[contains(@class, 'sheet-open')]/@href)" == "/github.com/fixture-org/fan-favourite"
xpath "count(//ul[@class='dev-links']/li)" == 2
xpath "string(//div[@class='dev-follow']/a[2]/@href)" == "https://github.com/fixture-org/fan-favourite"

# The developer's page: their profile, links and gizlets.
GET {{base}}/github.com/fixture-org?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Fixture Org"
xpath "string(//p[@class='dev-facts'])" contains "1,234 followers"
xpath "string(//img[contains(@class, 'dev-avatar')]/@src)" startsWith "https://gizlet.io/assets/developers/github.com/fixture-org/"
body contains "href=\"/github.com/fixture-org/fan-favourite\""
body contains "href=\"https://x.com/fixtureorg\""

GET {{base}}/github.com/nobody-here
HTTP 404

GET {{base}}/api/v1/developers/github.com/fixture-org
HTTP 200
[Asserts]
jsonpath "$.developer.login" == "fixture-org"
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/fan-favourite')]" exists

GET {{base}}/api/v1/developers/github.com/nobody-here
HTTP 404

# --- Likes ---------------------------------------------------------------------------------------

GET {{base}}/api/v1/gizlets/github.com/fixture-org/rocket-snail
HTTP 200

GET {{base}}/api/v1/me/likes
HTTP 401

PUT {{base}}/api/v1/me/likes/github.com/fixture-org/fan-favourite
HTTP 401

# Better Auth allows 3 sign-ups from one address within 10 s of the last one.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email": "fan-{{run}}@example.com", "password": "correct horse battery", "name": "Fan", "callbackURL": "/account"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=fan-{{run}}@example.com
HTTP 200
[Captures]
fan_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{fan_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
fan: header "set-auth-token"

PUT {{base}}/api/v1/me/likes/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.liked" == true
jsonpath "$.likes" == 1

# Liking twice changes nothing.
PUT {{base}}/api/v1/me/likes/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
jsonpath "$.likes" == 1

PUT {{base}}/api/v1/me/likes/github.com/fixture-org/rocket-snail
Authorization: Bearer {{fan}}
HTTP 200

GET {{base}}/api/v1/me/likes
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
jsonpath "$.likes" count == 2
jsonpath "$.likes" includes "github.com/fixture-org/fan-favourite"

PUT {{base}}/api/v1/me/likes/github.com/fixture-org/not-a-gizlet
Authorization: Bearer {{fan}}
HTTP 404

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite
HTTP 200
[Asserts]
jsonpath "$.likes" == 1

GET {{base}}/api/v1/gizlets?q=fan-favourite&scope=web&sort=likes
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].likes" == 1
# Its flame counts Fame (src/fame.ts), which only listed gizlets earn: this one is published, not listed.
jsonpath "$.gizlets[0].fame" == 0

# Its cartridge shows a flame only once it has some (tests/hurl/18-fame.hurl).
GET {{base}}/explore?q=fan-favourite&lang=en
HTTP 200
[Asserts]
xpath "count(//a[@href='/github.com/fixture-org/fan-favourite']//span[@class='fame'])" == 0

DELETE {{base}}/api/v1/me/likes/github.com/fixture-org/rocket-snail
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
jsonpath "$.liked" == false
jsonpath "$.likes" == 0

# --- Comments ------------------------------------------------------------------------------------

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite/comments
HTTP 200
[Asserts]
jsonpath "$.count" == 0
jsonpath "$.comments" count == 0
jsonpath "$.next_cursor" == null

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Content-Type: application/json
{"body": "Hello"}
HTTP 401

# JSON only, so another site's form cannot post one.
POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: text/plain
`{"body": "Hello"}`
HTTP 400

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "   \n  "}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "empty"

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "  Love the <b>puzzles</b>!\r\n\r\n\r\n\r\nMore levels please.  "}
HTTP 201
[Captures]
first: jsonpath "$.id"
[Asserts]
jsonpath "$.body" == "Love the <b>puzzles</b>!\n\nMore levels please."
jsonpath "$.author.name" == "Fan"
jsonpath "$.author.developer" == false
jsonpath "$.parent_id" == null

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Me again.", "parent_id": {{first}}}
HTTP 201
[Captures]
reply: jsonpath "$.id"
[Asserts]
jsonpath "$.parent_id" == {{first}}

# A reply to a reply answers the comment.
POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "And again.", "parent_id": {{reply}}}
HTTP 201
[Captures]
reply2: jsonpath "$.id"
[Asserts]
jsonpath "$.parent_id" == {{first}}

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Lost.", "parent_id": 999999}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "no_parent"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite/comments
HTTP 200
[Asserts]
jsonpath "$.count" == 3
jsonpath "$.comments" count == 1
jsonpath "$.comments[0].replies" count == 2
jsonpath "$.comments[0].replies[0].body" == "Me again."

GET {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
HTTP 200
[Asserts]
jsonpath "$.comments" count == 3

# The page renders them as text, with the form for the signed in and sign-in for the rest.
GET {{base}}/github.com/fixture-org/fan-favourite?lang=en
HTTP 200
[Asserts]
xpath "string(//section[@id='comments']//span[@class='comment-count'])" == "3"
xpath "string(//ol[@class='comment-list']/li[1]/p[@class='comment-body'])" == "Love the <b>puzzles</b>!\n\nMore levels please."
xpath "count(//ol[@class='comment-list']/li[1]/ol[@class='replies']/li)" == 2
xpath "count(//section[@id='comments']//b[text()='puzzles'])" == 0
xpath "string(//button[contains(@class, 'like')]/@data-likes)" == "1"
xpath "string(//section[contains(@class, 'dev-card')]//a[@class='dev-head']/@href)" == "/github.com/fixture-org"
xpath "count(//dialog[@id='community-signin'])" == 1
xpath "string(//main/@data-view)" == "gizlet"

# Someone else cannot delete it; its author can, and its replies keep it in place.
DELETE {{base}}/api/v1/me/comments/{{first}}
HTTP 401

DELETE {{base}}/api/v1/me/comments/{{first}}
Authorization: Bearer {{fan}}
HTTP 204

DELETE {{base}}/api/v1/me/comments/{{first}}
Authorization: Bearer {{fan}}
HTTP 404

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite/comments
HTTP 200
[Asserts]
jsonpath "$.count" == 2
jsonpath "$.comments[0].deleted" == true
jsonpath "$.comments[0].body" == null
jsonpath "$.comments[0].author.name" == ""
jsonpath "$.comments[0].replies" count == 2

# Admins delete anyone's; once no reply is left, the deleted comment goes too.
DELETE {{base}}/api/v1/dev/comments/{{reply}}
HTTP 204

DELETE {{base}}/api/v1/dev/comments/{{reply2}}
HTTP 204

DELETE {{base}}/api/v1/dev/comments/{{reply2}}
HTTP 404

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite/comments
HTTP 200
[Asserts]
jsonpath "$.count" == 0
jsonpath "$.comments" count == 0

# A developer's comments are marked as theirs: GitHub is asked whether the linked account manages
# the repository. Fan links GitHub as fan-dev, who administers fan-favourite only.
POST {{base}}/api/v1/auth/link-social
Origin: {{site}}
Authorization: Bearer {{fan}}
{"provider": "github", "callbackURL": "/account"}
HTTP 200
[Captures]
fan_authorize: jsonpath "$.url"
fan_state_cookie: cookie "better-auth.state"

GET {{fan_authorize}}&fixture_login=fan-dev
HTTP 302
[Captures]
fan_code: header "Location" regex "code=([^&]+)"
fan_state: header "Location" regex "state=([^&]+)"

# One Cookie header with the lang cookie Explore set: as two, the Worker would read them joined by a comma.
GET {{base}}/api/v1/auth/callback/github?code={{fan_code}}&state={{fan_state}}
[Cookies]
better-auth.state: {{fan_state_cookie}}
HTTP 302
[Asserts]
header "Location" not contains "error"

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Thanks for playing!"}
HTTP 201
[Asserts]
jsonpath "$.author.developer" == true
jsonpath "$.author.github_login" == "fan-dev"

POST {{base}}/api/v1/me/comments/github.com/fixture-org/rocket-snail
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Nice snail."}
HTTP 201
[Asserts]
jsonpath "$.author.developer" == false

# A private repository's admins too, though their token does not see it: the app asks for them.
POST {{base}}/api/v1/me/comments/github.com/fixture-org/secret-gizlet
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Shh."}
HTTP 201
[Asserts]
jsonpath "$.author.developer" == true

# At most 8 comments an account in 10 minutes, deleted ones included: this is the 9th.

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Seven."}
HTTP 201

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Eight."}
HTTP 201

POST {{base}}/api/v1/me/comments/github.com/fixture-org/fan-favourite
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Nine."}
HTTP 429
[Asserts]
jsonpath "$.error.code" == "rate_limited"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/fan-favourite/comments
HTTP 200
[Asserts]
jsonpath "$.count" == 3

# --- Unpublished: taken down for its content -----------------------------------------------------

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down/install?target=aarch64-unknown-linux-gnu&tier=lite
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Captures]
taken_url: jsonpath "$.package.url" regex "/assets(/.+)$"
taken_path: jsonpath "$.package.url" regex "/assets(/[^?]+)"
taken_sha: jsonpath "$.package.sha256"

PUT {{base}}/api/v1/me/likes/github.com/fixture-org/taken-down
Authorization: Bearer {{fan}}
HTTP 200

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/taken-down/visibility
{"visibility": "unpublished", "reason": "safety review"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "unpublished"
jsonpath "$.locked" == true

# Unpublished: hidden from every web page, sheet, Explore, comments, history and likes,
# while remaining installable, downloadable and updatable by direct API / ID.
GET {{base}}/github.com/fixture-org/taken-down?lang=en
HTTP 403
[Asserts]
xpath "string(//h1)" == "Taken down"
body not contains "safety review"

GET {{base}}/github.com/fixture-org/taken-down?view=sheet
HTTP 403

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down
HTTP 200
[Asserts]
jsonpath "$.visibility" == "unpublished"
jsonpath "$.share_url" == null

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200

GET {{base}}/assets{{taken_url}}
HTTP 200
[Asserts]
header "x-checksum-sha256" == "{{taken_sha}}"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down/comments
HTTP 403
[Asserts]
jsonpath "$.error.code" == "unpublished"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down/history
HTTP 403
[Asserts]
jsonpath "$.error.code" == "unpublished"

PUT {{base}}/api/v1/me/likes/github.com/fixture-org/taken-down
Authorization: Bearer {{fan}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "unpublished"

POST {{base}}/api/v1/me/comments/github.com/fixture-org/taken-down
Authorization: Bearer {{fan}}
Content-Type: application/json
{"body": "Hello?"}
HTTP 403

GET {{base}}/explore?q=taken-down&lang=en
HTTP 200
[Asserts]
body not contains "href=\"/github.com/fixture-org/taken-down\""

# Devices that have it continue checking updates cleanly.
POST {{base}}/api/v1/updates
{"target": "aarch64-unknown-linux-gnu", "tier": "lite", "installed": [{"repo": "github.com/fixture-org/taken-down", "repository_id": 1, "id": "dev.fixture.takendown", "version": "1.0.0"}]}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" != "unpublished"
jsonpath "$.gizlets[0].status" != "blocked"

# Its files stay, so it can come back: the package is still served from R2 then.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/taken-down/visibility
{"visibility": "published"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"

GET {{base}}/assets{{taken_url}}
HTTP 200
[Asserts]
header "x-checksum-sha256" == "{{taken_sha}}"

GET {{base}}/assets{{taken_path}}
HTTP 200
[Asserts]
header "x-checksum-sha256" == "{{taken_sha}}"

# --- Blocked: malware, and every mirrored file deleted --------------------------------------------

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/taken-down/visibility
{"visibility": "blocked", "reason": "malware"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "blocked"

GET {{base}}/github.com/fixture-org/taken-down?lang=en
HTTP 403
[Asserts]
body contains "contained malware"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down
HTTP 403
[Asserts]
jsonpath "$.error.code" == "blocked"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/taken-down/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 403
[Asserts]
jsonpath "$.error.code" == "blocked"

POST {{base}}/api/v1/updates
{"target": "aarch64-unknown-linux-gnu", "tier": "lite", "installed": [{"repo": "github.com/fixture-org/taken-down", "repository_id": 1, "id": "dev.fixture.takendown", "version": "1.0.0"}]}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "blocked"

GET {{base}}/assets{{taken_url}}
HTTP 403

# Handed back, the package is no longer in R2: the download host hands off to GitHub.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/taken-down/visibility
{"visibility": "auto"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"

GET {{base}}/assets{{taken_path}}
HTTP 302
[Asserts]
header "Location" contains "/fixture-org/taken-down/releases/download/v1.0.0/"

# Blocked while its release is being mirrored: the job deletes what it wrote once it sees the block.
POST {{fixture}}/_fixture/hold?repo=fixture-org/held-block
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/held-block
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/held-block/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "mirroring"

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/held-block/visibility
{"visibility": "blocked", "reason": "malware"}
HTTP 200

POST {{fixture}}/_fixture/release-hold?repo=fixture-org/held-block
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/held-block/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "pending"
jsonpath "$.error" == "blocked while mirroring"
# The packages it recorded are forgotten, so mirroring it again starts over.
jsonpath "$.packages[0].sha256" == null
jsonpath "$.packages[0].url" == null

# Handed back, its art is not in R2: the download host sends it to GitHub.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/held-block/visibility
{"visibility": "auto"}
HTTP 200

GET {{base}}/assets/github.com/fixture-org/held-block/v1.0.0/store/icon.png
HTTP 302

# Old names of the states still work.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/taken-down/visibility
{"visibility": "listing"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "listed"

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/taken-down/visibility
{"visibility": "unlisted"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"
