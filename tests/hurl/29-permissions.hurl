# Permissions: gizlet.toml's `permissions`, which only apps may declare and every package's
# manifest.json must repeat (as a set). The API returns them for every gizlet, `[]` without, the store
# page lists them before the app is installed, and `launcher` is a subcategory of apps.

# A launcher that declares them in gizlet.toml and, in another order, in its manifest.json.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/permissions-launcher
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/permissions-launcher/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

GET {{base}}/api/v1/gizlets/github.com/fixture-org/permissions-launcher
HTTP 200
[Asserts]
jsonpath "$.kind" == "app"
jsonpath "$.tags[0]" == "launcher"
jsonpath "$.permissions" count == 3
jsonpath "$.permissions[0]" == "apps.read"
jsonpath "$.permissions[1]" == "apps.launch"
jsonpath "$.permissions[2]" == "status.read"

# In lists too, and under the launcher subcategory.
GET {{base}}/api/v1/gizlets?scope=web&q=permissions-launcher
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/permissions-launcher"
jsonpath "$.gizlets[0].permissions" count == 3

GET {{base}}/api/v1/gizlets?scope=web&kind=app&tag=launcher
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/permissions-launcher"

# A gizlet without them has an empty list.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.permissions" count == 0

# The store page lists each, in each language; a gizlet without them has no Permissions card.
GET {{base}}/github.com/fixture-org/permissions-launcher?lang=en
HTTP 200
[Asserts]
xpath "count(//ul[@class='gz-permissions']/li)" == 3
xpath "string(//ul[@class='gz-permissions']/li[1]/span[@class='gz-permission'])" == "Read installed apps"
xpath "string(//ul[@class='gz-permissions']/li[1]/code)" == "apps.read"
xpath "string(//ul[@class='gz-permissions']/li[3]/span[@class='gz-permission'])" == "Read device and playback status"

GET {{base}}/github.com/fixture-org/permissions-launcher?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//ul[@class='gz-permissions']/li[1]/span[@class='gz-permission'])" == "读取本机应用库"

GET {{base}}/github.com/fixture-org/permissions-launcher?lang=zh-TW
HTTP 200
[Asserts]
xpath "string(//ul[@class='gz-permissions']/li[1]/span[@class='gz-permission'])" == "讀取本機應用程式庫"

GET {{base}}/github.com/fixture-org/permissions-launcher?lang=ja
HTTP 200
[Asserts]
xpath "string(//ul[@class='gz-permissions']/li[1]/span[@class='gz-permission'])" == "インストール済みアプリの読み取り"

GET {{base}}/github.com/fixture-org/hello-gizlet?lang=en
HTTP 200
[Asserts]
xpath "count(//ul[@class='gz-permissions'])" == 0

# A package whose manifest.json leaves out one that gizlet.toml declares fails its release.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/permissions-mismatch
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/permissions-mismatch/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "failed"
jsonpath "$.error" contains "manifest.json has permissions [\"apps.read\"], gizlet.toml says [\"apps.read\",\"fs.external\"]"

# Only apps ask for them: a service's gizlet.toml is refused.
GET {{fixture}}/token?repo=fixture-org/permissions-service&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
service_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{service_token}}
{}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "permissions are for apps"
