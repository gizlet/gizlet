# Public blog reading, 4-locale rendering, sandboxed /blog-frame/:locale/:slug frames, helpful marks,
# RSS, /llms.txt, and confirmation that legacy admin/editor routes moved to dashboard.gizlet.io (404 here).

# Better Auth allows 3 sign-ups from one address within 10 s of the last one: wait out the window
# earlier files leave, so this sign-up and the device simulation's after it fit in one.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email": "reader-{{run}}@example.com", "password": "correct horse battery staple", "name": "Reader"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=reader-{{run}}@example.com
HTTP 200
[Captures]
verify_token: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_token}}&callbackURL=%2Faccount
HTTP 302
[Captures]
reader: header "set-auth-token"

GET {{base}}/api/v1/me
Authorization: Bearer {{reader}}
HTTP 200
[Captures]
reader_id: jsonpath "$.user.id"

# Legacy admin/staff endpoints and /blog-frame/preview are removed from gizlet.io (404).
GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{reader}}
HTTP 404

GET {{base}}/api/v1/me/apps
Authorization: Bearer {{reader}}
HTTP 404

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{reader}}
HTTP 404

GET {{base}}/api/v1/admin/dmca
HTTP 404

GET {{base}}/blog-frame/preview
HTTP 404

# Non-staff /account has 7 tabs, no staff dashboard link, and no legacy admin tabs.
GET {{base}}/account?lang=en
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
xpath "count(//*[contains(@class,'acct-tabs')]//*[@role='tab'])" == 7
xpath "count(//*[@id='tab-blog'])" == 0
xpath "count(//*[@id='tab-apps'])" == 0
xpath "count(//*[@id='tab-users'])" == 0
xpath "count(//*[@id='staff-dashboard-link'])" == 0

# A staff account sees a single Staff Dashboard link to dashboard.gizlet.io, still 7 tabs (no inline admin tabs).
PUT {{base}}/api/v1/dev/users/{{reader_id}}/roles/editor
HTTP 200

GET {{base}}/account?lang=en
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
xpath "count(//*[contains(@class,'acct-tabs')]//*[@role='tab'])" == 7
xpath "count(//*[@id='tab-blog'])" == 0
xpath "count(//*[@id='tab-apps'])" == 0
xpath "count(//*[@id='tab-users'])" == 0
xpath "string(//a[@id='staff-dashboard-link']/@href)" == "https://dashboard.gizlet.io"

GET {{base}}/account?lang=zh-CN
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
xpath "string(//a[@id='staff-dashboard-link']/@href)" == "https://dashboard.gizlet.io/?lang=zh-CN"

# A sandboxed frame's Origin: null cannot mutate /api/v1/me/*.
PUT {{base}}/api/v1/me/wants/r36s
Origin: null
Authorization: Bearer {{reader}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

# Seed a multilingual Markdown post + live HTML block via /api/v1/dev/blog/posts and publish it.
POST {{base}}/api/v1/dev/blog/posts
{
  "slug": "hello-{{run}}",
  "title": "Hello Blog",
  "summary": "Intro summary",
  "category": "news",
  "tags": ["release", "os"],
  "source_locale": "en",
  "body": "Welcome to **Gizlet**.\n\n```html live\n<div id=\"demo\">live-block-1</div>\n```\n",
  "translations": {
    "zh-CN": {
      "title": "你好博客",
      "summary": "中文摘要",
      "body": "欢迎来到 **Gizlet**。"
    }
  }
}
HTTP 201
[Captures]
post_id: jsonpath "$.id"

# Unpublished draft is not visible publicly and cannot be marked helpful.
GET {{base}}/blog/hello-{{run}}
HTTP 404

PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{reader}}
HTTP 404

POST {{base}}/api/v1/dev/blog/posts/{{post_id}}/publish
{"revision": 1}
HTTP 200

# Published post renders in English and Chinese, Markdown, RSS, /llms.txt, and live HTML block frame.
GET {{base}}/blog/hello-{{run}}?lang=en
HTTP 200
[Asserts]
body contains "Hello Blog"
body contains "/blog-frame/en/hello-{{run}}/1"

GET {{base}}/blog/hello-{{run}}?lang=zh-CN
HTTP 200
[Asserts]
body contains "你好博客"

GET {{base}}/blog-frame/en/hello-{{run}}/1
HTTP 200
[Asserts]
header "content-security-policy" startsWith "sandbox allow-scripts "
header "content-security-policy" not contains "allow-same-origin"
body contains "live-block-1"

GET {{base}}/blog-frame/en/hello-{{run}}/2
HTTP 404

GET {{base}}/blog-frame/en/hello-{{run}}
HTTP 404

GET {{base}}/blog/hello-{{run}}.md?lang=en
HTTP 200
[Asserts]
header "content-type" == "text/markdown; charset=utf-8"
body contains "title: \"Hello Blog\""

GET {{base}}/blog/feed.xml?category=news
HTTP 200
[Asserts]
body contains "/blog/hello-{{run}}"

GET {{base}}/llms.txt
HTTP 200
[Asserts]
body contains "/blog/hello-{{run}}.md"

# Public readers can mark published posts helpful, list them, and unmark them.
PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.slug" == "hello-{{run}}"
jsonpath "$.helpful" == true
jsonpath "$.helpful_count" == 1

GET {{base}}/api/v1/me/blog/helpful
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
jsonpath "$.helpful" contains "hello-{{run}}"

GET {{base}}/_data/en/blog/hello-{{run}}
HTTP 200
[Asserts]
jsonpath "$.data.helpful_count" == 1

GET {{base}}/blog/hello-{{run}}?lang=en
HTTP 200
[Asserts]
xpath "string(//button[@data-helpful='hello-{{run}}']//span[@class='helpful-n'])" == "1"

DELETE {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
jsonpath "$.slug" == "hello-{{run}}"
jsonpath "$.helpful" == false
jsonpath "$.helpful_count" == 0

# Seed and publish a standalone HTML post; verify sandboxed frame isolation.
POST {{base}}/api/v1/dev/blog/posts
{
  "slug": "dpad-{{run}}",
  "title": "Interactive D-Pad",
  "summary": "HTML demo",
  "category": "developers",
  "format": "html",
  "body": "<h1>D-Pad Demo</h1><script>console.log('isolated');</script>"
}
HTTP 201
[Captures]
dpad_id: jsonpath "$.id"

POST {{base}}/api/v1/dev/blog/posts/{{dpad_id}}/publish
{"revision": 1}
HTTP 200

GET {{base}}/blog/dpad-{{run}}?lang=en
HTTP 200
[Asserts]
body contains "/blog-frame/en/dpad-{{run}}"
body not contains "console.log('isolated')"

GET {{base}}/blog-frame/en/dpad-{{run}}
HTTP 200
[Asserts]
header "content-security-policy" startsWith "sandbox allow-scripts "
header "content-security-policy" not contains "allow-same-origin"
body contains "D-Pad Demo"

GET {{base}}/blog-frame/ja/dpad-{{run}}
HTTP 200

GET {{base}}/blog-frame/fr/dpad-{{run}}
HTTP 404

# Per-post write-once static asset served from R2 with immutable caching and ACAO: * for sandboxed frames.
PUT {{base}}/api/v1/dev/blog/posts/{{dpad_id}}/assets/chunk-v1.json
Content-Type: application/json
{"chunk":"v1","items":[1,2,3]}
HTTP 201
[Asserts]
jsonpath "$.path" == "/assets/blog/posts/{{dpad_id}}/chunk-v1.json"

GET {{base}}/assets/blog/posts/{{dpad_id}}/chunk-v1.json
HTTP 200
[Asserts]
header "content-type" == "application/json; charset=utf-8"
header "cache-control" == "public, max-age=31536000, immutable"
header "access-control-allow-origin" == "*"
header "content-security-policy" == "sandbox; default-src 'none'"
header "x-content-type-options" == "nosniff"
jsonpath "$.chunk" == "v1"

# Disallowed extensions, missing files, and malformed post IDs or filenames are rejected with 404.
GET {{base}}/assets/blog/posts/{{dpad_id}}/page.html
HTTP 404

GET {{base}}/assets/blog/posts/{{dpad_id}}/missing.json
HTTP 404

GET {{base}}/assets/blog/posts/0/chunk-v1.json
HTTP 404

# Deleting an asset removes it from R2 (tested on an uncached file so immutable edge cache stays intact).
PUT {{base}}/api/v1/dev/blog/posts/{{dpad_id}}/assets/chunk-temp.txt
Content-Type: text/plain
```
temporary-chunk
```
HTTP 201

DELETE {{base}}/api/v1/dev/blog/posts/{{dpad_id}}/assets/chunk-temp.txt
HTTP 204

GET {{base}}/assets/blog/posts/{{dpad_id}}/chunk-temp.txt
HTTP 404

DELETE {{base}}/api/v1/dev/blog/posts/{{dpad_id}}/assets/chunk-v1.json
HTTP 204

# Pin and clean up fixture posts.
PUT {{base}}/api/v1/dev/blog/featured
{"featured": [{{post_id}}]}
HTTP 200

GET {{base}}/blog?lang=en
HTTP 200
[Asserts]
body contains "Hello Blog"

PUT {{base}}/api/v1/dev/blog/featured
{"featured": []}
HTTP 200

DELETE {{base}}/api/v1/dev/blog/posts/{{post_id}}
HTTP 204

DELETE {{base}}/api/v1/dev/blog/posts/{{dpad_id}}
HTTP 204

DELETE {{base}}/api/v1/dev/users/{{reader_id}}/roles/editor
HTTP 200

# Signed-in non-staff reader can mark seeded post helpful and undo it.
PUT {{base}}/api/v1/me/blog/helpful/handhelds
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
jsonpath "$.slug" == "handhelds"
jsonpath "$.helpful" == true
jsonpath "$.helpful_count" == 1

DELETE {{base}}/api/v1/me/blog/helpful/handhelds
Authorization: Bearer {{reader}}
HTTP 200
[Asserts]
jsonpath "$.slug" == "handhelds"
jsonpath "$.helpful" == false
jsonpath "$.helpful_count" == 0

# Invalid blog routes return 404.
GET {{base}}/blog?page=0
HTTP 404

GET {{base}}/blog?page=9999
HTTP 404

GET {{base}}/blog/Not_A_Slug
HTTP 404

GET {{base}}/_data/en/blog/hello-{{run}}
HTTP 404

# A verified user matched by BOOTSTRAP_ADMINS receives admin role and Staff Dashboard link with zero staffRole rows.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email": "Bootstrap-Admin@Example.com", "password": "correct horse battery staple", "name": "Bootstrap Admin"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=bootstrap-admin@example.com
HTTP 200
[Captures]
boot_verify_token: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{boot_verify_token}}&callbackURL=%2Faccount
HTTP 302
[Captures]
boot_admin: header "set-auth-token"

GET {{base}}/api/v1/me
Authorization: Bearer {{boot_admin}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 1
jsonpath "$.user.roles[0]" == "admin"

GET {{base}}/account?lang=en
Authorization: Bearer {{boot_admin}}
HTTP 200
[Asserts]
xpath "string(//a[@id='staff-dashboard-link']/@href)" == "https://dashboard.gizlet.io"

