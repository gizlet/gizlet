# Background audio: gizlet.toml's `background = ["audio"]`, which only apps may declare and every
# package's manifest.json must repeat. The API returns it for every gizlet, `[]` without one, and the
# store page shows a badge.

# An app that declares it, in gizlet.toml and in its manifest.json.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/background-radio
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/background-radio/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

GET {{base}}/api/v1/gizlets/github.com/fixture-org/background-radio
HTTP 200
[Asserts]
jsonpath "$.kind" == "app"
jsonpath "$.background" count == 1
jsonpath "$.background[0]" == "audio"

# In lists too: what Explore shows.
GET {{base}}/api/v1/gizlets?scope=web&q=background-radio
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/background-radio"
jsonpath "$.gizlets[0].background[0]" == "audio"

# A gizlet without it has an empty list.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.background" count == 0

# The store page shows the badge, in each language; a gizlet without it has none.
GET {{base}}/github.com/fixture-org/background-radio?lang=en
HTTP 200
[Asserts]
xpath "string(//p[@class='gz-facts']/span[@class='gz-background'])" == "Background audio"

GET {{base}}/github.com/fixture-org/background-radio?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//p[@class='gz-facts']/span[@class='gz-background'])" == "后台播放"

GET {{base}}/github.com/fixture-org/background-radio?lang=zh-TW
HTTP 200
[Asserts]
xpath "string(//p[@class='gz-facts']/span[@class='gz-background'])" == "背景播放"

GET {{base}}/github.com/fixture-org/background-radio?lang=ja
HTTP 200
[Asserts]
xpath "string(//p[@class='gz-facts']/span[@class='gz-background'])" == "バックグラウンド再生"

GET {{base}}/github.com/fixture-org/hello-gizlet?lang=en
HTTP 200
[Asserts]
xpath "count(//span[@class='gz-background'])" == 0

# A package whose manifest.json leaves out what gizlet.toml declares fails its release.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/background-mismatch
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/background-mismatch/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "failed"
jsonpath "$.error" contains "manifest.json has background [], gizlet.toml says [\"audio\"]"

# A service already runs in the background: its gizlet.toml is refused.
GET {{fixture}}/token?repo=fixture-org/background-service&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
service_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{service_token}}
{}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "background is for apps"
