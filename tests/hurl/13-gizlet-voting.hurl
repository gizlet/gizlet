GET {{base}}/api/v1/gizlets/github.com/fixture-org/voting-demo
HTTP 200
[Asserts]
jsonpath "$.publication_status" == "published"
jsonpath "$.visibility" == "unlisted"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/voting-demo/releases/v1.0.0
[Options]
retry: 20
retry-interval: 500
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/explore?lang=en&q=voting-demo
HTTP 200
[Asserts]
xpath "count(//a[@href='/explore/voting'])" == 1
xpath "count(//a[@href='/github.com/fixture-org/voting-demo'])" == 0

GET {{base}}/explore/voting?lang=en&q=voting-demo
HTTP 200
[Asserts]
xpath "string(//main//a[@aria-current='page' and @href='/explore/voting'])" == "Voting"
xpath "string(//button[@data-gizlet='github.com/fixture-org/voting-demo']/span[@class='want-n'])" == "0"

PUT {{base}}/api/v1/me/gizlet-votes/github.com/fixture-org/voting-demo
HTTP 401

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email": "gizlet-voter-{{run}}@example.com", "password": "correct horse battery", "name": "Gizlet Voter"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=gizlet-voter-{{run}}@example.com
HTTP 200
[Captures]
verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify}}&callbackURL=%2Fexplore%2Fvoting
HTTP 302
[Captures]
voter: header "set-auth-token"

PUT {{base}}/api/v1/me/gizlet-votes/github.com/fixture-org/voting-demo
Authorization: Bearer {{voter}}
HTTP 200
[Asserts]
jsonpath "$.voted" == true
jsonpath "$.votes" == 1

PUT {{base}}/api/v1/me/gizlet-votes/github.com/fixture-org/voting-demo
Authorization: Bearer {{voter}}
HTTP 200
[Asserts]
jsonpath "$.votes" == 1

GET {{base}}/api/v1/me/gizlet-votes
Authorization: Bearer {{voter}}
HTTP 200
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.votes[0]" == "github.com/fixture-org/voting-demo"

GET {{base}}/explore/voting?lang=en
HTTP 200
[Asserts]
xpath "string((//button[@data-gizlet])[1]/@data-gizlet)" == "github.com/fixture-org/voting-demo"
xpath "string((//button[@data-gizlet])[1]/span[@class='want-n'])" == "1"

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/voting-demo/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "listing"}
HTTP 200
[Asserts]
jsonpath "$.publication_status" == "listing"

GET {{base}}/explore/voting?q=voting-demo
HTTP 200
[Asserts]
xpath "count(//button[@data-gizlet])" == 0

GET {{base}}/explore?q=voting-demo
HTTP 200
[Asserts]
xpath "count(//a[@href='/github.com/fixture-org/voting-demo'])" == 1

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/voting-demo/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "unpublished", "reason": "adult content"}
HTTP 200
[Asserts]
jsonpath "$.publication_status" == "unpublished"

GET {{base}}/explore/voting?q=voting-demo
HTTP 200
[Asserts]
xpath "count(//button[@data-gizlet])" == 0

GET {{base}}/api/v1/gizlets?q=voting-demo
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/me/gizlet-votes
Authorization: Bearer {{voter}}
HTTP 200
[Asserts]
jsonpath "$.votes" count == 0

PUT {{base}}/api/v1/me/gizlet-votes/github.com/fixture-org/voting-demo
Authorization: Bearer {{voter}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "voting_closed"

GET {{base}}/github.com/fixture-org/voting-demo?lang=en
HTTP 200
[Asserts]
xpath "normalize-space(//p[@class='gz-notice'])" contains "Unpublished"
body contains "You can still install and use this gizlet from its link."

GET {{base}}/api/v1/gizlets/github.com/fixture-org/voting-demo/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.package.url" isString

GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet
HTTP 200
[Asserts]
jsonpath "$.private" == true

GET {{base}}/api/v1/gizlets/github.com/fixture-org/secret-gizlet/install?target=aarch64-unknown-linux-gnu&tier=lite
[Options]
retry: 20
retry-interval: 500
HTTP 200

GET {{base}}/explore/voting?q=secret-gizlet
HTTP 200
[Asserts]
xpath "count(//button[@data-gizlet])" == 0

PUT {{base}}/api/v1/me/gizlet-votes/github.com/fixture-org/secret-gizlet
Authorization: Bearer {{voter}}
HTTP 409

POST {{base}}/api/v1/admin/gizlets/github.com/fixture-org/voting-demo/visibility
Authorization: Bearer {{admin_token}}
{"visibility": "published"}
HTTP 200

GET {{base}}/explore/voting?q=voting-demo
HTTP 200
[Asserts]
xpath "string(//button[@data-gizlet]/span[@class='want-n'])" == "1"

DELETE {{base}}/api/v1/me/gizlet-votes/github.com/fixture-org/voting-demo
Authorization: Bearer {{voter}}
HTTP 200
[Asserts]
jsonpath "$.voted" == false
jsonpath "$.votes" == 0
