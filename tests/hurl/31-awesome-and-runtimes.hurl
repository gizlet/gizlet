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

GET {{base}}/api/v1/featured?target=aarch64-unknown-linux-gnu&tier=lite&channel=dev
HTTP 200
[Asserts]
jsonpath "$.platform_awesome_counts.native" >= 1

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
