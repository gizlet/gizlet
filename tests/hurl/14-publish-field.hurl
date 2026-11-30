# `publish = false` in gizlet.toml keeps a gizlet out of every list (the handheld Store's search
# and featured lists, Explore and its Store picks, the developer's page), even one an admin listed,
# and through later releases. It still has its page and installs and updates by link. An admin's
# take-down and block still win.
# Another gizlet of the same developer, so their page exists without opt-out.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/rocket-snail
HTTP 200
[Captures]
snail_tag: jsonpath "$.tag"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/rocket-snail/releases/{{snail_tag}}
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{fixture}}/token?repo=fixture-org/opt-out&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
v1_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{v1_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"
jsonpath "$.publish" == true

GET {{base}}/explore?q=opt-out&lang=en
HTTP 200
[Asserts]
body contains "href=\"/github.com/fixture-org/opt-out\""

GET {{base}}/github.com/fixture-org?lang=en
HTTP 200
[Asserts]
body contains "href=\"/github.com/fixture-org/opt-out\""

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/opt-out/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "listed"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "listed"

GET {{base}}/api/v1/gizlets?q=opt-out
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.sections[*].gizlets[?(@.repo == 'github.com/fixture-org/opt-out')]" exists

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.version" == "1.0.0"
[Captures]
opt_out_repository_id: jsonpath "$.repository_id"

# v2.0.0 says publish = false: out of every list at once, despite the admin's listing.
GET {{fixture}}/token?repo=fixture-org/opt-out&ref=refs/tags/v2.0.0
HTTP 200
[Captures]
v2_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{v2_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out/releases/v2.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.visibility" == "unpublished"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out
HTTP 200
[Asserts]
jsonpath "$.version" == "2.0.0"
jsonpath "$.visibility" == "unpublished"
jsonpath "$.publish" == false

GET {{base}}/api/v1/gizlets?q=opt-out
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.sections[*].gizlets[?(@.repo == 'github.com/fixture-org/opt-out')]" not exists
jsonpath "$.hero[?(@.repo == 'github.com/fixture-org/opt-out')]" not exists

GET {{base}}/explore?q=opt-out&lang=en
HTTP 200
[Asserts]
body not contains "href=\"/github.com/fixture-org/opt-out\""

GET {{base}}/explore?q=opt-out&picks=1&lang=en
HTTP 200
[Asserts]
body not contains "href=\"/github.com/fixture-org/opt-out\""

GET {{base}}/github.com/fixture-org?lang=en
HTTP 200
[Asserts]
body contains "href=\"/github.com/fixture-org/rocket-snail\""
body not contains "href=\"/github.com/fixture-org/opt-out\""

GET {{base}}/github.com/fixture-org/opt-out?lang=en
HTTP 200
[Asserts]
xpath "normalize-space(//p[@class='gz-status'])" contains "Unpublished"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.version" == "2.0.0"

POST {{base}}/api/v1/updates
{"target": "aarch64-unknown-linux-gnu", "tier": "lite", "installed": [{"repo": "github.com/fixture-org/opt-out", "repository_id": {{opt_out_repository_id}}, "id": "dev.fixture.optout", "version": "1.0.0"}]}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "update"
jsonpath "$.gizlets[0].version" == "2.0.0"
jsonpath "$.gizlets[0].visibility" == "unpublished"

# Handing the visibility back to the checks does not put it in the lists either.
POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/opt-out/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "auto"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "unpublished"
jsonpath "$.publish" == false
jsonpath "$.visibility_reason" == "publish = false in gizlet.toml"

GET {{base}}/explore?q=opt-out&lang=en
HTTP 200
[Asserts]
body not contains "href=\"/github.com/fixture-org/opt-out\""

# A newer release that keeps publish = false stays out, and updates devices.
GET {{fixture}}/token?repo=fixture-org/opt-out&ref=refs/tags/v3.0.0
HTTP 200
[Captures]
v3_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{v3_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out/releases/v3.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.visibility" == "unpublished"

GET {{base}}/api/v1/gizlets?q=opt-out
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

POST {{base}}/api/v1/updates
{"target": "aarch64-unknown-linux-gnu", "tier": "lite", "installed": [{"repo": "github.com/fixture-org/opt-out", "repository_id": {{opt_out_repository_id}}, "id": "dev.fixture.optout", "version": "2.0.0"}]}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "update"
jsonpath "$.gizlets[0].version" == "3.0.0"

# An admin's take-down still wins: no install, no update.
POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/opt-out/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "unpublished", "reason": "test"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "unpublished"
jsonpath "$.locked" == true

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 403
[Asserts]
jsonpath "$.error.code" == "unpublished"

# And so does blocking.
POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/opt-out/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "blocked", "reason": "test"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "blocked"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 403
[Asserts]
jsonpath "$.error.code" == "blocked"

POST {{base}}/api/v1/updates
{"target": "aarch64-unknown-linux-gnu", "tier": "lite", "installed": [{"repo": "github.com/fixture-org/opt-out", "repository_id": {{opt_out_repository_id}}, "id": "dev.fixture.optout", "version": "2.0.0"}]}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "blocked"
jsonpath "$.gizlets[0].package" not exists

# Opting out in a release that then fails its checks keeps the older release out of the lists.
GET {{fixture}}/token?repo=fixture-org/opt-out-failed&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
failed_v1_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{failed_v1_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out-failed/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/opt-out-failed/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "listed"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "listed"

GET {{fixture}}/token?repo=fixture-org/opt-out-failed&ref=refs/tags/v2.0.0
HTTP 200
[Captures]
failed_v2_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{failed_v2_token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out-failed/releases/v2.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "failed"
jsonpath "$.visibility" == "unpublished"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out-failed
HTTP 200
[Asserts]
jsonpath "$.version" == "1.0.0"
jsonpath "$.publish" == false

GET {{base}}/api/v1/gizlets?q=opt-out-failed
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/gizlets/github.com/fixture-org/opt-out-failed/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.version" == "1.0.0"
