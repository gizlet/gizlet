# Private account bookmarks: GET / PUT / DELETE / POST merge under /api/v1/me/bookmarks.
# Run locally with pnpm test:hurl 35-bookmarks.

# API discovery lists the bookmarks endpoints.
GET {{base}}/api/v1
HTTP 200
[Asserts]
jsonpath "$.endpoints[*]" contains "GET /api/v1/me/bookmarks"
jsonpath "$.endpoints[*]" contains "POST /api/v1/me/bookmarks/merge"
jsonpath "$.endpoints[*]" contains "PUT|DELETE /api/v1/me/bookmarks/{github.com|gizlet.io}/{owner}/{repo}"

# Ensure self-contained fixture gizlets (public app, second app, and a runtime) are ready.
GET {{fixture}}/token?repo=fixture-org/hello-gizlet&ref=refs/tags/v0.2.0
HTTP 200
[Captures]
hello_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{hello_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/releases/v0.2.0
[Options]
retry: 60
retry-interval: 500ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{fixture}}/token?repo=fixture-org/rocket-snail&ref=refs/tags/v0.1.0
HTTP 200
[Captures]
rocket_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{rocket_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/rocket-snail/releases/v0.1.0
[Options]
retry: 60
retry-interval: 500ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{fixture}}/token?repo=fixture-org/mesa-rt&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
mesa_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{mesa_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/mesa-rt/releases/v1.0.0
[Options]
retry: 60
retry-interval: 500ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# Signed-out requests return 401 even without an Origin header.
GET {{base}}/api/v1/me/bookmarks
HTTP 401

PUT {{base}}/api/v1/me/bookmarks/github.com/fixture-org/hello-gizlet
HTTP 401

POST {{base}}/api/v1/me/bookmarks/merge
Content-Type: application/json
{"repos":["github.com/fixture-org/hello-gizlet"]}
HTTP 401

# Create two independent accounts so we can verify privacy, cookie CSRF, and API-key scopes.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email":"bm-a-{{run}}@example.test","name":"Bookmark A","password":"correct horse battery"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=bm-a-{{run}}@example.test
HTTP 200
[Captures]
verify_a: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_a}}&callbackURL=%2Faccount
HTTP 302
[Captures]
cookie_a: cookie "better-auth.session_token"
bearer_a: header "set-auth-token"

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email":"bm-b-{{run}}@example.test","name":"Bookmark B","password":"correct horse battery"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=bm-b-{{run}}@example.test
HTTP 200
[Captures]
verify_b: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_b}}&callbackURL=%2Faccount
HTTP 302
[Captures]
bearer_b: header "set-auth-token"

# Mint one `account`-scoped key and one `publish`-only key for account A.
POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{cookie_a}}
Origin: {{site}}
{"name":"Bookmark client","scopes":["account"]}
HTTP 201
[Captures]
account_key: jsonpath "$.key"

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{cookie_a}}
Origin: {{site}}
{"name":"Publish only","scopes":["publish"]}
HTTP 201
[Captures]
publish_key: jsonpath "$.key"

# Publish-only key cannot access /api/v1/me/bookmarks; account key can.
GET {{base}}/api/v1/me/bookmarks
Authorization: Bearer {{publish_key}}
HTTP 401

GET {{base}}/api/v1/me/bookmarks
Authorization: Bearer {{account_key}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.bookmarks" count == 0

# Cookie CSRF protection: missing or wrong Origin is rejected on PUT / DELETE / POST merge.
PUT {{base}}/api/v1/me/bookmarks/github.com/fixture-org/hello-gizlet
Cookie: better-auth.session_token={{cookie_a}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

PUT {{base}}/api/v1/me/bookmarks/github.com/fixture-org/hello-gizlet
Cookie: better-auth.session_token={{cookie_a}}
Origin: https://evil.example
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

POST {{base}}/api/v1/me/bookmarks/merge
Cookie: better-auth.session_token={{cookie_a}}
Content-Type: application/json
{"repos":["github.com/fixture-org/hello-gizlet"]}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

POST {{base}}/api/v1/me/bookmarks/merge
Cookie: better-auth.session_token={{cookie_a}}
Origin: https://evil.example
Content-Type: application/json
{"repos":["github.com/fixture-org/hello-gizlet"]}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

DELETE {{base}}/api/v1/me/bookmarks/github.com/fixture-org/hello-gizlet
Cookie: better-auth.session_token={{cookie_a}}
Origin: https://evil.example
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

# Capture initial likes count to prove bookmarking never changes public likes.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Captures]
initial_likes: jsonpath "$.likes"

# Save with mixed-case owner/repo via cookie + valid site Origin -> canonical lowercase returned.
PUT {{base}}/api/v1/me/bookmarks/github.com/Fixture-Org/Hello-Gizlet
Cookie: better-auth.session_token={{cookie_a}}
Origin: {{site}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.repo" == "github.com/fixture-org/hello-gizlet"
jsonpath "$.bookmarked" == true

# Idempotent second PUT via account API key.
PUT {{base}}/api/v1/me/bookmarks/github.com/fixture-org/hello-gizlet
Authorization: Bearer {{account_key}}
HTTP 200
[Asserts]
jsonpath "$.bookmarked" == true

# Public likes count and account likes list are untouched.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.likes" == {{initial_likes}}

GET {{base}}/api/v1/me/likes
Authorization: Bearer {{bearer_a}}
HTTP 200
[Asserts]
jsonpath "$.likes" count == 0

# Runtimes and unknown gizlets cannot be bookmarked.
PUT {{base}}/api/v1/me/bookmarks/github.com/fixture-org/mesa-rt
Authorization: Bearer {{bearer_a}}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

PUT {{base}}/api/v1/me/bookmarks/github.com/fixture-org/not-a-gizlet
Authorization: Bearer {{bearer_a}}
HTTP 404

# Merge endpoint requires application/json and valid string array.
POST {{base}}/api/v1/me/bookmarks/merge
Authorization: Bearer {{bearer_a}}
Content-Type: text/plain
{"repos":[]}
HTTP 400

POST {{base}}/api/v1/me/bookmarks/merge
Authorization: Bearer {{bearer_a}}
Content-Type: application/json
{"repos":"not-an-array"}
HTTP 400

# Merge normalizes mixed-case host/owner/name, keeps existing, skips runtime/unknown/invalid.
POST {{base}}/api/v1/me/bookmarks/merge
Cookie: better-auth.session_token={{cookie_a}}
Origin: {{site}}
Content-Type: application/json
{"repos":["GITHUB.COM/Fixture-Org/Hello-Gizlet","GITHUB.COM/Fixture-Org/Rocket-Snail","github.com/fixture-org/mesa-rt","github.com/fixture-org/no-such-app","bad/key"]}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.added" count == 1
jsonpath "$.added[0]" == "github.com/fixture-org/rocket-snail"
jsonpath "$.bookmarks" count == 2
jsonpath "$.bookmarks[0]" == "github.com/fixture-org/rocket-snail"
jsonpath "$.bookmarks[1]" == "github.com/fixture-org/hello-gizlet"
jsonpath "$.skipped" count == 3
jsonpath "$.limit_reached" == false

# Account B does not see Account A's private bookmarks.
GET {{base}}/api/v1/me/bookmarks
Authorization: Bearer {{bearer_b}}
HTTP 200
[Asserts]
jsonpath "$.bookmarks" count == 0

# Taking a bookmarked gizlet unpublished blocks new PUTs for Account B, but still lets Account A DELETE it.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/rocket-snail/visibility
Content-Type: application/json
{"visibility":"unpublished"}
HTTP 200

PUT {{base}}/api/v1/me/bookmarks/github.com/fixture-org/rocket-snail
Authorization: Bearer {{bearer_b}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "unpublished"

DELETE {{base}}/api/v1/me/bookmarks/github.com/Fixture-Org/Rocket-Snail
Cookie: better-auth.session_token={{cookie_a}}
Origin: {{site}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.repo" == "github.com/fixture-org/rocket-snail"
jsonpath "$.bookmarked" == false

GET {{base}}/api/v1/me/bookmarks
Authorization: Bearer {{bearer_a}}
HTTP 200
[Asserts]
jsonpath "$.bookmarks" count == 1
jsonpath "$.bookmarks[0]" == "github.com/fixture-org/hello-gizlet"

# Restore shared fixture visibility so later tests see rocket-snail listed.
POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/rocket-snail/visibility
Content-Type: application/json
{"visibility":"listed"}
HTTP 200
