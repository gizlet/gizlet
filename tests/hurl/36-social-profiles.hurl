# Multi-platform self-declared social links (src/social-profiles.ts), 9-platform creator leaderboards,
# standalone themed /fame/:platform pages, and structured promo @ handles on public APIs.

# --- Unauthenticated access is rejected on /api/v1/me/socials -----------------------------------

GET {{base}}/api/v1/me/socials
HTTP 401

PUT {{base}}/api/v1/me/socials/bilibili
Content-Type: application/json
{"url": "https://space.bilibili.com/946974", "handle": "CreatorB"}
HTTP 401

# --- Sign in with GitHub as fame-dev (whose handle is always @fame-dev) and ensure fame-game is listed

POST {{base}}/api/v1/auth/sign-in/social
Origin: {{site}}
{"provider": "github", "callbackURL": "/account#profile"}
HTTP 200
[Captures]
auth_url: jsonpath "$.url"
state_cookie: cookie "better-auth.state"

GET {{auth_url}}&fixture_login=fame-dev
HTTP 302
[Captures]
gh_code: header "Location" regex "code=([^&]+)"
gh_state: header "Location" regex "state=([^&]+)"

GET {{base}}/api/v1/auth/callback/github?code={{gh_code}}&state={{gh_state}}
Cookie: better-auth.state={{state_cookie}}
CF-Connecting-IP: 198.51.100.61
HTTP 302
[Captures]
dev: header "set-auth-token"
[Asserts]
header "Location" not contains "error"

GET {{base}}/api/v1/me
Authorization: Bearer {{dev}}
HTTP 200
[Asserts]
jsonpath "$.user.github_login" == "fame-dev"
jsonpath "$.user.handle" == "fame-dev"

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

POST {{base}}/api/v1/dev/gizlets/github.com/fame-dev/fame-game/visibility
{"visibility": "listed"}
HTTP 200

# Capture card PNG version before adding socials: socials must NOT change the card PNG hash.
GET {{base}}/api/v1/users/fame-dev/card
HTTP 200
[Captures]
card_png_before: jsonpath "$.png.front"

# --- Validation & rejections on PUT /api/v1/me/socials/:platform --------------------------------

PUT {{base}}/api/v1/me/socials/github
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://github.com/fame-dev", "handle": "fame-dev"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_platform"

PUT {{base}}/api/v1/me/socials/bilibili
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://evil-bilibili.com/12345", "handle": "Fake"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_url"

PUT {{base}}/api/v1/me/socials/bilibili
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://space.bilibili.com/946974", "handle": ""}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "missing_handle"

PUT {{base}}/api/v1/me/socials/xiaohongshu
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://www.xiaohongshu.com/explore/abcdef123456", "handle": "WrongPath"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_url"

# --- Save Bilibili (with share text + tracking params), Xiaohongshu, Douyin, X, YouTube, TikTok, Discord, Weibo

PUT {{base}}/api/v1/me/socials/bilibili
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "快来关注我的B站 https://space.bilibili.com/946974?spm_id_from=333.1007", "handle": "质子掌机实验室"}
HTTP 200
[Asserts]
jsonpath "$.social.platform" == "bilibili"
jsonpath "$.social.handle" == "质子掌机实验室"
jsonpath "$.social.mention" == "@质子掌机实验室"
jsonpath "$.social.url" == "https://space.bilibili.com/946974"
jsonpath "$.social.verified" == false

PUT {{base}}/api/v1/me/socials/xiaohongshu
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://www.xiaohongshu.com/user/profile/5f8a9b0c0000000001001234?xhsshare=CopyLink", "handle": "@掌机小红书"}
HTTP 200
[Asserts]
jsonpath "$.social.handle" == "掌机小红书"
jsonpath "$.social.mention" == "@掌机小红书"
jsonpath "$.social.url" == "https://www.xiaohongshu.com/user/profile/5f8a9b0c0000000001001234"

PUT {{base}}/api/v1/me/socials/douyin
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://www.douyin.com/user/MS4wLjABAAAA_fixture_test_01?enter_from=share", "handle": "掌机抖音号"}
HTTP 200
[Asserts]
jsonpath "$.social.handle" == "掌机抖音号"
jsonpath "$.social.url" == "https://www.douyin.com/user/MS4wLjABAAAA_fixture_test_01"

PUT {{base}}/api/v1/me/socials/x
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://twitter.com/FameDevX?s=20"}
HTTP 200
[Asserts]
jsonpath "$.social.handle" == "FameDevX"
jsonpath "$.social.mention" == "@FameDevX"
jsonpath "$.social.url" == "https://x.com/FameDevX"

PUT {{base}}/api/v1/me/socials/youtube
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://youtube.com/@FameDevTube"}
HTTP 200
[Asserts]
jsonpath "$.social.handle" == "FameDevTube"
jsonpath "$.social.url" == "https://www.youtube.com/@FameDevTube"

PUT {{base}}/api/v1/me/socials/tiktok
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://www.tiktok.com/@fame_dev_tok?lang=en"}
HTTP 200
[Asserts]
jsonpath "$.social.handle" == "fame_dev_tok"
jsonpath "$.social.url" == "https://www.tiktok.com/@fame_dev_tok"

PUT {{base}}/api/v1/me/socials/discord
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://discord.com/users/123456789012345678", "handle": "fame.dev"}
HTTP 200
[Asserts]
jsonpath "$.social.handle" == "fame.dev"
jsonpath "$.social.url" == "https://discord.com/users/123456789012345678"

PUT {{base}}/api/v1/me/socials/weibo
Authorization: Bearer {{dev}}
Content-Type: application/json
{"url": "https://weibo.com/u/1234567890", "handle": "质子微博君"}
HTTP 200
[Asserts]
jsonpath "$.social.handle" == "质子微博君"
jsonpath "$.social.url" == "https://weibo.com/u/1234567890"

# --- GET /api/v1/me/socials and /api/v1/me expose structured socials (GitHub + 8 platforms) -----

GET {{base}}/api/v1/me/socials
Authorization: Bearer {{dev}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.socials" count == 9

GET {{base}}/api/v1/me
Authorization: Bearer {{dev}}
HTTP 200
[Asserts]
jsonpath "$.user.github_login" == "fame-dev"
jsonpath "$.user.x_login" not exists
jsonpath "$.user.discord_username" not exists
jsonpath "$.socials" count == 9
jsonpath "$.socials[?(@.platform == 'bilibili')].mention" == "@质子掌机实验室"

# --- All 9 platform contributor leaderboards include fame-dev with @mention ---------------------

GET {{base}}/api/v1/social/contributors/bilibili?limit=50
HTTP 200
[Asserts]
jsonpath "$.platform" == "bilibili"
jsonpath "$.contributors[?(@.login == '质子掌机实验室')].mention" == "@质子掌机实验室"
jsonpath "$.contributors[?(@.login == '质子掌机实验室')].url" == "https://space.bilibili.com/946974"
jsonpath "$.contributors[?(@.login == '质子掌机实验室')].verified" == false
jsonpath "$.contributors[?(@.login == '质子掌机实验室')].page" == "/@fame-dev"
jsonpath "$.contributors[?(@.login == '质子掌机实验室')].fame" >= 50

GET {{base}}/api/v1/social/contributors/xiaohongshu
HTTP 200
[Asserts]
jsonpath "$.contributors[?(@.login == '掌机小红书')].url" == "https://www.xiaohongshu.com/user/profile/5f8a9b0c0000000001001234"

GET {{base}}/api/v1/social/contributors/douyin
HTTP 200
[Asserts]
jsonpath "$.contributors[?(@.login == '掌机抖音号')].mention" == "@掌机抖音号"

GET {{base}}/api/v1/social/contributors/youtube
HTTP 200
[Asserts]
jsonpath "$.contributors[?(@.login == 'FameDevTube')].url" == "https://www.youtube.com/@FameDevTube"

GET {{base}}/api/v1/social/contributors/tiktok
HTTP 200
[Asserts]
jsonpath "$.contributors[?(@.login == 'fame_dev_tok')].url" == "https://www.tiktok.com/@fame_dev_tok"

GET {{base}}/api/v1/social/contributors/weibo
HTTP 200
[Asserts]
jsonpath "$.contributors[?(@.login == '质子微博君')].url" == "https://weibo.com/u/1234567890"

GET {{base}}/api/v1/social/contributors/github
HTTP 200
[Asserts]
jsonpath "$.contributors[?(@.login == 'fame-dev')].verified" == true
jsonpath "$.contributors[?(@.login == 'fame-dev')].mention" == "@fame-dev"

# --- Public promo @ APIs: gizlet detail, developer API, card API, overall Fame leaderboard ------

GET {{base}}/api/v1/gizlets/github.com/fame-dev/fame-game
HTTP 200
[Asserts]
jsonpath "$.developer.handle" == "fame-dev"
jsonpath "$.developer.socials[?(@.platform == 'github')].verified" == true
jsonpath "$.developer.socials[?(@.platform == 'bilibili')].mention" == "@质子掌机实验室"
jsonpath "$.developer.socials[?(@.platform == 'xiaohongshu')].mention" == "@掌机小红书"
jsonpath "$.developer.socials[?(@.platform == 'douyin')].mention" == "@掌机抖音号"

GET {{base}}/api/v1/developers/github.com/fame-dev
HTTP 200
[Asserts]
jsonpath "$.developer.handle" == "fame-dev"
jsonpath "$.developer.socials[?(@.platform == 'bilibili')].url" == "https://space.bilibili.com/946974"

GET {{base}}/api/v1/users/fame-dev/card
HTTP 200
[Asserts]
jsonpath "$.png.front" == "{{card_png_before}}"
jsonpath "$.socials[?(@.platform == 'github')].verified" == true
jsonpath "$.socials[?(@.platform == 'bilibili')].mention" == "@质子掌机实验室"

GET {{base}}/api/v1/fame/leaderboard?limit=50
HTTP 200
[Asserts]
jsonpath "$.users[?(@.handle == 'fame-dev')].socials[?(@.platform == 'bilibili')].mention" == "@质子掌机实验室"

# --- Standalone themed leaderboard pages render the ranked creator ------------------------------

GET {{base}}/fame/bilibili?lang=zh-CN
HTTP 200
[Asserts]
body contains "lb-theme-bilibili"
body contains "质子掌机实验室"
body contains "https://space.bilibili.com/946974"

GET {{base}}/fame/xiaohongshu?lang=zh-CN
HTTP 200
[Asserts]
body contains "lb-theme-xiaohongshu"
body contains "掌机小红书"

GET {{base}}/fame/douyin?lang=zh-CN
HTTP 200
[Asserts]
body contains "lb-theme-douyin"
body contains "掌机抖音号"

# --- DELETE removes the platform link immediately from leaderboards and public APIs -------------

DELETE {{base}}/api/v1/me/socials/weibo
Authorization: Bearer {{dev}}
HTTP 200
[Asserts]
jsonpath "$.deleted" == true

GET {{base}}/api/v1/social/contributors/weibo
HTTP 200
[Asserts]
body not contains "质子微博君"

# Clean up the remaining 7 links so later tests see a clean state for fame-dev.
DELETE {{base}}/api/v1/me/socials/bilibili
Authorization: Bearer {{dev}}
HTTP 200

DELETE {{base}}/api/v1/me/socials/xiaohongshu
Authorization: Bearer {{dev}}
HTTP 200

DELETE {{base}}/api/v1/me/socials/douyin
Authorization: Bearer {{dev}}
HTTP 200

DELETE {{base}}/api/v1/me/socials/x
Authorization: Bearer {{dev}}
HTTP 200

DELETE {{base}}/api/v1/me/socials/youtube
Authorization: Bearer {{dev}}
HTTP 200

DELETE {{base}}/api/v1/me/socials/tiktok
Authorization: Bearer {{dev}}
HTTP 200

DELETE {{base}}/api/v1/me/socials/discord
Authorization: Bearer {{dev}}
HTTP 200

GET {{base}}/api/v1/me/socials
Authorization: Bearer {{dev}}
HTTP 200
[Asserts]
jsonpath "$.socials" count == 1
jsonpath "$.socials[0].platform" == "github"
