# Independent awesome flag, sort=newest, multi-tag OR filter, featured.platform_awesome_counts,
# and GET /api/v1/runtimes catalog.

# API index lists GET /api/v1/runtimes and awesome= on /api/v1/gizlets.
GET {{base}}/api/v1
HTTP 200
[Asserts]
jsonpath "$.endpoints[*]" contains "GET /api/v1/runtimes?target=&tier=&channel="

# GET /api/v1/runtimes validates required target and tier/channel.
GET {{base}}/api/v1/runtimes
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

GET {{base}}/api/v1/runtimes?target=invalid
HTTP 400

GET {{base}}/api/v1/runtimes?target=aarch64-unknown-linux-gnu&tier=ultra
HTTP 400

GET {{base}}/api/v1/runtimes?target=aarch64-unknown-linux-gnu&channel=nightly
HTTP 400

# Stable runtimes catalog returns listed ready runtimes (from 25-schema3-runtime.hurl) with max-age=60.
GET {{base}}/api/v1/runtimes?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
header "cache-control" == "public, max-age=60"
jsonpath "$.runtimes" count >= 2
jsonpath "$.runtimes[*].repo" contains "github.com/fixture-org/mesa-rt"
jsonpath "$.runtimes[*].repo" contains "github.com/fixture-org/godot-runner"
jsonpath "$.runtimes[?(@.repo == 'github.com/fixture-org/mesa-rt')].package.url" contains "?sha256="
jsonpath "$.runtimes[?(@.repo == 'github.com/fixture-org/godot-runner')].package.entry" == "usr/bin/frt"

# Dev runtimes catalog uses no-store and attaches channels.
GET {{base}}/api/v1/runtimes?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.runtimes[?(@.repo == 'github.com/fixture-org/mesa-rt')].channels.stable" exists

# Runtimes cannot be marked awesome via dev hook.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/mesa-rt/awesome
{"awesome": true}
HTTP 400

# Invalid awesome query parameter is rejected.
GET {{base}}/api/v1/gizlets?awesome=maybe
HTTP 400

# Capture baseline score/marks of hello-gizlet before toggling awesome.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Captures]
before_score: jsonpath "$.score"
before_marks_count: jsonpath "$.marks" count
[Asserts]
jsonpath "$.awesome" == false

# Before marking, awesome=1 excludes hello-gizlet, while legacy mark=awesome still includes it.
GET {{base}}/api/v1/gizlets?awesome=1
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" not exists

GET {{base}}/api/v1/gizlets?mark=awesome
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" exists

# Mark hello-gizlet awesome and verify score/marks stay unchanged and platform_awesome_counts updates.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/hello-gizlet/awesome
{"awesome": true}
HTTP 200
[Asserts]
jsonpath "$.awesome" == true

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.awesome" == true
jsonpath "$.score" == {{before_score}}
jsonpath "$.marks" count == {{before_marks_count}}

GET {{base}}/api/v1/gizlets?awesome=1
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" exists
jsonpath "$.gizlets[?(@.kind == 'runtime')]" not exists

GET {{base}}/api/v1/featured?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.platform_awesome_counts.native" >= 1
jsonpath "$.platform_awesome_counts.port" isInteger
jsonpath "$.platform_awesome_counts.service" isInteger
jsonpath "$.platform_awesome_counts.launcher" isInteger
jsonpath "$.platform_awesome_counts.installer" not exists

GET {{base}}/api/v1/featured?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
jsonpath "$.platform_awesome_counts.native" >= 1

# A musl primary can also run the GNU fixture when it explicitly includes that target.
GET {{base}}/api/v1/featured?view=counts&target=aarch64-unknown-linux-musl&compat=aarch64-unknown-linux-gnu&tier=lite&channel=dev&hosted=1&split=2
HTTP 200
[Asserts]
jsonpath "$.compat" == "aarch64-unknown-linux-gnu"
jsonpath "$.platform_awesome_counts.native" >= 1
jsonpath "$.hero" not exists
jsonpath "$.sections" not exists

GET {{base}}/api/v1/gizlets?view=launcher&target=aarch64-unknown-linux-musl&compat=aarch64-unknown-linux-gnu&tier=lite&channel=dev&hosted=1&split=2&awesome=1&sort=fame
HTTP 200
[Asserts]
jsonpath "$.compat" == "aarch64-unknown-linux-gnu"
jsonpath "$.gizlets[*].repo" contains "github.com/fixture-org/hello-gizlet"
jsonpath "$.gizlets[0].channels" exists
jsonpath "$.gizlets[0].permissions" exists
jsonpath "$.gizlets[0].names" exists
jsonpath "$.gizlets[0].api_url" not exists
jsonpath "$.gizlets[0].targets" not exists

GET {{base}}/api/v1/gizlets?compat=aarch64-unknown-linux-musl
HTTP 400
GET {{base}}/api/v1/featured?view=counts&target=aarch64-unknown-linux-gnu&compat=invalid
HTTP 400
GET {{base}}/api/v1/gizlets?target=aarch64-unknown-linux-gnu&compat=aarch64-unknown-linux-musl&compat=x86_64-unknown-linux-musl
HTTP 400

# Independent preview and expanded page. No play URLs or downloads in gallery data.
GET {{base}}/_data/en/explore
HTTP 200
[Asserts]
jsonpath "$.data.featured[*].repo" contains "github.com/fixture-org/hello-gizlet"
jsonpath "$.data.featured[0].awesome" == true
jsonpath "$.data.featured[*].play_url" not exists
jsonpath "$.data.featured[*].packages" not exists
jsonpath "$.data.gizlets" count > 0

GET {{base}}/_data/en/explore?awesome=1
HTTP 200
[Asserts]
jsonpath "$.data.onlyFeatured" == true
jsonpath "$.data.gizlets" count == 0
jsonpath "$.data.featured[*].repo" contains "github.com/fixture-org/hello-gizlet"

GET {{base}}/_data/en/explore?q=hello&awesome=1
HTTP 200
[Asserts]
jsonpath "$.data.onlyFeatured" == false
jsonpath "$.data.featured" count == 0
jsonpath "$.data.gizlets[*].repo" contains "github.com/fixture-org/hello-gizlet"

GET {{base}}/_data/en/explore?cursor=2
HTTP 200
[Asserts]
jsonpath "$.data.featured" count == 0

# Saved links retain web visibility. Missing keys and runtimes do not reappear.
GET {{base}}/api/v1/gizlets?scope=web&channel=dev&hosted=1&repo=github.com/fixture-org/hello-gizlet&repo=github.com/fixture-org/mesa-rt&repo=gizlet.io/someone/missing
HTTP 200
[Asserts]
header "cache-control" contains "no-store"
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/hello-gizlet"

GET {{base}}/api/v1/gizlets?repo=badkey
HTTP 400

# sort=newest succeeds and returns listed gizlets without runtimes.
GET {{base}}/api/v1/gizlets?sort=newest&limit=10
HTTP 200
[Asserts]
jsonpath "$.gizlets" count >= 1
jsonpath "$.gizlets[?(@.kind == 'runtime')]" not exists

# Multi-tag repeated and comma-separated OR queries succeed.
GET {{base}}/api/v1/gizlets?tag=action&tag=rpg
HTTP 200
[Asserts]
jsonpath "$.gizlets" isCollection

GET {{base}}/api/v1/gizlets?tag=action,utility
HTTP 200
[Asserts]
jsonpath "$.gizlets" isCollection

# Clearing awesome removes it from awesome=1 while keeping it in listed.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/hello-gizlet/awesome
{"awesome": false}
HTTP 200
[Asserts]
jsonpath "$.awesome" == false

GET {{base}}/api/v1/gizlets?awesome=1
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" not exists

GET {{base}}/api/v1/gizlets
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" exists

GET {{base}}/_data/en/explore
HTTP 200
[Asserts]
jsonpath "$.data.featured[?(@.repo == 'github.com/fixture-org/hello-gizlet')]" not exists
