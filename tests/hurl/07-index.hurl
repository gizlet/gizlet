# Indexing through the GitHub App, private repositories, and refreshing on views.
# The suite runs with REFRESH_AFTER_SECONDS=3.

# hello-gizlet has the app installed: 02-publish read it through the API, and its packages
# came from short-lived signed URLs, which refuse our Authorization header.
GET {{fixture}}/_fixture/hits?key=api:fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.count" > 0

GET {{fixture}}/_fixture/hits?key=signed:fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.count" > 0

# --- A private repository with the app installed --------------------------------------------

# Not on the public web at all.
GET {{fixture}}/fixture-org/secret-gizlet/releases/latest
HTTP 404

# Opening its link indexes the latest release through the app.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet
HTTP 200
[Asserts]
jsonpath "$.version" == "1.2.0"
jsonpath "$.private" == true
jsonpath "$.readme_url" == null

GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/releases/v1.2.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.mirrored" == true

# Private artwork stays on the original asset route, even behind the CDN-enabled mirror.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.11
X-Forwarded-Host: gizlet.cc
X-Gizlet-Store-Art-CDN: dl.gizway.com
HTTP 200
[Asserts]
body not contains "dl.gizway.com"
jsonpath "$.device_icon_url" == "https://gizlet.io/assets/github.com/fixture-org/secret-gizlet/v1.2.0/~device/icon.png"

GET {{base}}/assets/github.com/fixture-org/secret-gizlet/v1.2.0/~device/icon.png
HTTP 200
[Asserts]
header "cache-control" == "private, no-store"

GET {{base}}/assets/github.com/fixture-org/secret-gizlet/v1.2.0/store/icon.png
HTTP 200
[Asserts]
header "cache-control" == "private, no-store"

# Its CI can publish: the token says private, and the app can read it.
GET {{fixture}}/token?repo=fixture-org/secret-gizlet&ref=refs/tags/v1.0.0&visibility=private
HTTP 200
[Captures]
secret_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{secret_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

POST {{base}}/api/v1/publish
Authorization: Bearer {{secret_token}}
{"tag": "v1.1.0"}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/releases/v1.1.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# Installs and downloads work like a public gizlet's, from R2.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Captures]
secret_url: jsonpath "$.package.url" replace "https://gizlet.io" "{{base}}"
[Asserts]
jsonpath "$.version" == "1.2.0"

GET {{secret_url}}
HTTP 200
[Asserts]
header "x-checksum-sha256" exists

# Only the newest two stay in R2. A pruned private release has no public GitHub URL, so the
# download redirects to a fresh signed one, never cached.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.mirrored" == false

GET {{base}}/assets/github.com/fixture-org/secret-gizlet/v1.0.0/dev.fixture.secretgizlet-1.0.0-aarch64-unknown-linux-gnu-lite.gzl
HTTP 302
[Captures]
signed_url: header "location"
[Asserts]
header "location" startsWith "{{fixture}}/_signed/"
header "cache-control" == "no-store"

GET {{signed_url}}
HTTP 200

# GitHub may answer an asset request with the bytes instead of a redirect. Indexing and
# mirroring read them, and a pruned private download passes them on, never cached.
POST {{fixture}}/_fixture/direct?repo=fixture-org/secret-gizlet
HTTP 200

POST {{fixture}}/_fixture/release?repo=fixture-org/secret-gizlet&version=1.3.0
HTTP 201

GET {{fixture}}/token?repo=fixture-org/secret-gizlet&ref=refs/tags/v1.3.0&visibility=private
HTTP 200
[Captures]
secret_token_13: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{secret_token_13}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/releases/v1.3.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.mirrored" == true

GET {{base}}/assets/github.com/fixture-org/secret-gizlet/v1.0.0/dev.fixture.secretgizlet-1.0.0-aarch64-unknown-linux-gnu-lite.gzl
HTTP 200
[Asserts]
header "cache-control" == "no-store"
header "content-type" == "application/vnd.gizlet.package+zip"
bytes startsWith hex,504b0304;

# A resume of that download: the Range goes through to GitHub and its 206 comes back.
GET {{base}}/assets/github.com/fixture-org/secret-gizlet/v1.0.0/dev.fixture.secretgizlet-1.0.0-aarch64-unknown-linux-gnu-lite.gzl
Range: bytes=0-3
HTTP 206
[Asserts]
header "content-range" startsWith "bytes 0-3/"
header "content-length" == "4"
header "cache-control" == "no-store"
bytes == hex,504b0304;

# After a rename or transfer, the asset API redirects within itself, to
# /repositories/<id>/releases/assets/<id>; that is followed with the token and Accept header.
POST {{fixture}}/_fixture/relocate?repo=fixture-org/secret-gizlet
HTTP 200

POST {{fixture}}/_fixture/release?repo=fixture-org/secret-gizlet&version=1.4.0
HTTP 201

GET {{fixture}}/token?repo=fixture-org/secret-gizlet&ref=refs/tags/v1.4.0&visibility=private
HTTP 200
[Captures]
secret_token_14: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{secret_token_14}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/releases/v1.4.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

# The package came through the relocated asset API; gizlet.toml and the art, being repository
# files, through the Contents API, since the private repository is not on the web.
GET {{fixture}}/_fixture/hits?key=relocated:fixture-org/secret-gizlet
HTTP 200
[Asserts]
jsonpath "$.count" >= 1

GET {{fixture}}/_fixture/hits?key=contents:fixture-org/secret-gizlet
HTTP 200
[Asserts]
jsonpath "$.count" > 2

GET {{fixture}}/_fixture/hits?key=direct:fixture-org/secret-gizlet
HTTP 200
[Asserts]
jsonpath "$.count" > 2

# --- A public repository whose installation is suspended ------------------------------------

# GitHub refuses the app a token there; the public web is used instead.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/suspended
HTTP 200
[Asserts]
jsonpath "$.version" == "1.0.0"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/suspended/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# --- A private repository without the app ---------------------------------------------------

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hidden
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"

GET {{fixture}}/token?repo=fixture-org/hidden&ref=refs/tags/v1.0.0&visibility=private
HTTP 200
[Captures]
hidden_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{hidden_token}}
{}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "app_not_installed"
jsonpath "$.error.install_url" == "https://github.com/apps/gizlet/installations/new"

# --- Refreshing on views ----------------------------------------------------------------------

# First sight indexes the latest release (a public repository without the app: the web).
GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me
HTTP 200
[Asserts]
jsonpath "$.version" == "1.0.0"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# The developer releases 1.1.0 without publishing it to Gizlet.
POST {{fixture}}/_fixture/release?repo=fixture-org/refresh-me&version=1.1.0
HTTP 201

GET {{fixture}}/_fixture/hits?key=latest:fixture-org/refresh-me
HTTP 200
[Captures]
hits_before: jsonpath "$.count"

# Once the interval has passed, a burst of views on every host refreshes it once.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me
[Options]
delay: 3500ms
HTTP 200
[Asserts]
jsonpath "$.version" == "1.0.0"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me
HTTP 200

GET {{base}}/github.com/fixture-org/refresh-me
HTTP 200

GET {{base}}/assets/github.com/fixture-org/refresh-me?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 302

GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me/releases
HTTP 200

GET {{fixture}}/_fixture/hits?key=latest:fixture-org/refresh-me&since={{hits_before}}
[Options]
delay: 500ms
HTTP 200
[Asserts]
jsonpath "$.since" == 1

# Within the interval, views are answered from the registry and ask GitHub nothing.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me
HTTP 200

GET {{fixture}}/_fixture/hits?key=latest:fixture-org/refresh-me&since={{hits_before}}
[Options]
delay: 200ms
HTTP 200
[Asserts]
jsonpath "$.since" == 1

# The new release was found, mirrored and checked, and the gizlet moved to it.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me/releases/v1.1.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/refresh-me
HTTP 200
[Asserts]
jsonpath "$.version" == "1.1.0"
