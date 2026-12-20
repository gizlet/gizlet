# Independent hero carousel flag on GET /api/v1/gizlets, GET /api/v1/featured, and dev hook.

# API index advertises hero= on /api/v1/gizlets.
GET {{base}}/api/v1
HTTP 200
[Asserts]
jsonpath "$.endpoints[*]" contains "GET /api/v1/gizlets?q=&repo=&kind=&category=&platform=&tag=&target=&tier=&mark=&awesome=&hero=&sort=&scope=&channel=&limit=&cursor="

# Invalid hero query parameter is rejected.
GET {{base}}/api/v1/gizlets?hero=maybe
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

# Runtimes cannot be marked hero via dev hook.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/mesa-rt/hero
{"hero": true}
HTTP 400

# Capture baseline score/marks/awesome of hello-gizlet before toggling hero.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Captures]
before_score: jsonpath "$.score"
before_marks_count: jsonpath "$.marks" count
before_awesome: jsonpath "$.awesome"
[Asserts]
jsonpath "$.hero" == false

# Before marking, hero=1 excludes hello-gizlet.
GET {{base}}/api/v1/gizlets?hero=1
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" not exists

# Mark hello-gizlet hero and verify score/marks/awesome stay unchanged while hero=1 and featured().hero include it.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/hello-gizlet/hero
{"hero": true}
HTTP 200
[Asserts]
jsonpath "$.hero" == true

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.hero" == true
jsonpath "$.awesome" == {{before_awesome}}
jsonpath "$.score" == {{before_score}}
jsonpath "$.marks" count == {{before_marks_count}}

GET {{base}}/api/v1/gizlets?hero=1&sort=fame
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" exists
jsonpath "$.gizlets[?(@.kind == 'runtime')]" not exists

GET {{base}}/api/v1/gizlets?hero=0
HTTP 200
[Captures]
second: jsonpath "$.gizlets[0].repo"
[Asserts]
jsonpath "$.gizlets[?(@.hero == true)]" not exists
jsonpath "$.gizlets[0].hero" == false

GET {{base}}/api/v1/gizlets?hero=false
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" not exists

GET {{base}}/api/v1/gizlets?hero=1&sort=downloads
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" exists

GET {{base}}/api/v1/featured?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.hero" count == 1
jsonpath "$.hero[0].repo" == "github.com/fixture-org/hello-gizlet"
jsonpath "$.hero[0].hero" == true

# The handheld reads both shelves and the same platform counts in one request.
GET {{base}}/api/v1/store/home
HTTP 400

GET {{base}}/api/v1/store/home?target=aarch64-unknown-linux-gnu&compat=aarch64-unknown-linux-musl&tier=lite&channel=dev&hosted=1&split=2
HTTP 200
[Captures]
home_etag: header "ETag"
[Asserts]
jsonpath "$.compat" == "aarch64-unknown-linux-musl"
jsonpath "$.hero.gizlets" count == 1
jsonpath "$.hero.gizlets[0].repo" == "github.com/fixture-org/hello-gizlet"
jsonpath "$.hero.gizlets[0].channels" exists
jsonpath "$.hero.gizlets[0].effective_rank_score" isFloat
jsonpath "$.hero.gizlets[0].api_url" not exists
jsonpath "$.hero.next_cursor" == null
jsonpath "$.featured.gizlets[?(@.awesome == false)]" not exists
jsonpath "$.platform_awesome_counts.native" isInteger

GET {{base}}/api/v1/store/home?target=aarch64-unknown-linux-gnu&compat=aarch64-unknown-linux-musl&tier=lite&channel=dev&hosted=1&split=2
If-None-Match: {{home_etag}}
HTTP 304
[Asserts]
body isEmpty

GET {{base}}/api/v1/gizlets?view=launcher&target=aarch64-unknown-linux-gnu&compat=aarch64-unknown-linux-musl&tier=lite&channel=dev&hosted=1&split=2&limit=1
HTTP 200
[Captures]
launcher_cursor: jsonpath "$.next_cursor"
first_repo: jsonpath "$.gizlets[0].repo"

GET {{base}}/api/v1/gizlets?view=launcher&target=aarch64-unknown-linux-gnu&compat=aarch64-unknown-linux-musl&tier=lite&channel=dev&hosted=1&split=2&limit=1&sort=default&cursor={{launcher_cursor}}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].repo" != "{{first_repo}}"

GET {{base}}/api/v1/gizlets?view=launcher&target=aarch64-unknown-linux-gnu&tier=lite&channel=dev&hosted=1&split=2&limit=1&cursor={{launcher_cursor}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "stale_cursor"

# One marked card is static. Two produce a working first link and one more slide.
GET {{base}}/_data/en/
HTTP 200
[Asserts]
jsonpath "$.data.star.repo" == "github.com/fixture-org/hello-gizlet"
jsonpath "$.data.moreStars" count == 0

POST {{base}}/api/v1/dev/gizlets/{{second}}/hero
{"hero": true}
HTTP 200

GET {{base}}/_data/en/
HTTP 200
[Asserts]
jsonpath "$.data.moreStars" count == 1

GET {{base}}/
HTTP 200
[Asserts]
xpath "count(//div[@class='hero-pager'])" == 1
xpath "count(//template[@data-hero-slide])" == 1

POST {{base}}/api/v1/dev/gizlets/{{second}}/hero
{"hero": false}
HTTP 200

# Clearing hero removes it from hero=1 while featured().hero falls back to default listed rows.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/hello-gizlet/hero
{"hero": false}
HTTP 200
[Asserts]
jsonpath "$.hero" == false

GET {{base}}/api/v1/gizlets?hero=1
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" not exists

GET {{base}}/api/v1/featured?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.hero" count >= 1

GET {{base}}/_data/en/
HTTP 200
[Asserts]
jsonpath "$.data.star.repo" exists
jsonpath "$.data.moreStars" count == 0
