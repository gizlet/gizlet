# A fresh publication is scored asynchronously. No external AI calls in local test mode.
GET {{fixture}}/token?repo=fixture-org/hello-gizlet&ref=refs/tags/v0.2.0
HTTP 200
[Captures]
token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/releases/v0.2.0/review
[Options]
retry: 60
retry-interval: 500ms
HTTP 200
[Asserts]
header "cache-control" contains "no-store"
jsonpath "$.packages[0].report.judger_name" == "Firefly"
jsonpath "$.packages[0].report.judger_version" == "1.0.0"
jsonpath "$.packages[0].report.score" >= 0
jsonpath "$.packages[0].report.score" <= 100
jsonpath "$.packages[0].report.meta" not exists
jsonpath "$.packages[0].report.appeals" not exists

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/review.svg
HTTP 200
[Asserts]
header "content-type" contains "image/svg+xml"
body contains "Gizlet Quality"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/manage/review
HTTP 401

GET {{base}}/api/v1/gizlets/github.com/fixture-org/unknown-quality-package/review
HTTP 404
