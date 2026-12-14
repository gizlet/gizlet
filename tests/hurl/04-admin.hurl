# Without awesome marks yet, /api/v1/featured falls back to listed gizlets in default order
# and omits the staff-picks section.
GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.hero[0].repo" == "github.com/fixture-org/hello-gizlet"
jsonpath "$.sections[?(@.id == 'staff-picks')]" not exists

# Marking a published (not yet listed) gizlet awesome does not put it in /api/v1/featured.
PUT {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/marks/awesome
Authorization: Bearer {{admin_token}}
{"note": "pick for featured test"}
HTTP 200
[Asserts]
jsonpath "$.marks" contains "awesome"

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.hero[?(@.repo == 'github.com/fixture-org/on-demand')]" not exists
jsonpath "$.sections[?(@.id == 'staff-picks')]" not exists

# Once an admin lists it, its awesome mark puts it into /api/v1/featured, /api/v1/gizlets?mark=awesome and home.
POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "listed"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "listed"
jsonpath "$.locked" == true

GET {{base}}/api/v1/gizlets?q=on-demand
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].created_at" isString

GET {{base}}/api/v1/gizlets?mark=awesome
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/on-demand"

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.hero" count == 1
jsonpath "$.hero[0].repo" == "github.com/fixture-org/on-demand"
jsonpath "$.sections[0].id" == "staff-picks"
jsonpath "$.sections[0].gizlets" count == 1
jsonpath "$.sections[0].gizlets[0].repo" == "github.com/fixture-org/on-demand"

GET {{base}}/?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//a[@class='caption']/@href)" == "/github.com/fixture-org/on-demand"
xpath "string(//section[@id='gizlets']//h2[1])" == "编辑精选"

# Removing the awesome mark takes it out of staff-picks immediately.
DELETE {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/marks/awesome
Authorization: Bearer {{admin_token}}
HTTP 200
[Asserts]
jsonpath "$.marks" count == 0

GET {{base}}/api/v1/featured
HTTP 200
[Asserts]
jsonpath "$.sections[?(@.id == 'staff-picks')]" not exists

# Back to the checks' verdict.
POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "auto"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"
jsonpath "$.locked" == false

# Blocking stops everything, links included.
POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "blocked", "reason": "malware report"}
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/on-demand
HTTP 403
[Asserts]
jsonpath "$.error.code" == "blocked"
jsonpath "$.error.message" contains "malware report"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/on-demand/install?target=x86_64-unknown-linux-gnu&tier=full
HTTP 403

GET {{base}}/assets/github.com/fixture-org/on-demand/v1.0.0/dev.fixture.ondemand-1.0.0-x86_64-unknown-linux-gnu-full.gzl
HTTP 403

GET {{base}}/github.com/fixture-org/on-demand
HTTP 403

GET {{fixture}}/token?repo=fixture-org/on-demand&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{token}}
{}
HTTP 403

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "auto"}
HTTP 200

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "gone"}
HTTP 400

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/on-demand/visibility
Authorization: Bearer wrong
{"visibility": "listed"}
HTTP 401
