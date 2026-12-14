GET {{base}}/api/v1/social/contributors/github
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.platform" == "github"
jsonpath "$.official.rank" == 0
jsonpath "$.official.name" == "Gizlet"
jsonpath "$.official.url" == "https://github.com/gizlet"
jsonpath "$.official.page" == "/github.com/gizlet"
jsonpath "$.official.fame" not exists
jsonpath "$.official.gizlets" not exists
jsonpath "$.contributors" exists

GET {{base}}/api/v1/social/contributors/discord
HTTP 200
[Asserts]
jsonpath "$.official.rank" == 0
jsonpath "$.official.url" == "https://discord.gg/G4yxaAPPfa"
jsonpath "$.official.page" == "/github.com/gizlet"
jsonpath "$.official.fame" not exists
jsonpath "$.official.gizlets" not exists

GET {{base}}/api/v1/social/contributors/x
HTTP 200
[Asserts]
jsonpath "$.official" == null
jsonpath "$.contributors" exists

GET {{base}}/api/v1/social/contributors/youtube
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

GET {{base}}/api/v1/fame/leaderboard
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.scope" == "season"
jsonpath "$.season" == 0
jsonpath "$.users" exists

GET {{base}}/api/v1/fame/leaderboard?scope=total
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.scope" == "total"
jsonpath "$.season" == null
jsonpath "$.users" exists

GET {{base}}/api/v1/fame/leaderboard?scope=weekly
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

GET {{base}}/blog/earn-fame?lang=en
HTTP 200
[Asserts]
# Rewritten for seasons of Fame (D1 migration 0030_fame_seasons_guide.sql).
xpath "string(//main//h1)" == "Earn Fame: seasons, cards and the contributor leaderboard"
body contains "1 + 5 + 10"
body contains "/account#fame"
xpath "count(//nav[@class='blog-toc'])" == 1

GET {{base}}/blog/earn-fame?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//main//h1)" == "获得 Fame：赛季、卡片和贡献榜"
body contains "组织仓库的作品归组织"

GET {{base}}/blog/earn-fame?lang=zh-TW
HTTP 200
[Asserts]
xpath "string(//main//h1)" == "獲得 Fame：賽季、卡片和貢獻榜"

GET {{base}}/blog/earn-fame?lang=ja
HTTP 200
[Asserts]
xpath "string(//main//h1)" == "Fame を獲得する：シーズン、カード、貢献ランキング"

GET {{base}}/_data/zh-CN/blog/earn-fame
HTTP 200
[Asserts]
jsonpath "$.view" == "post"
jsonpath "$.data.locale" == "zh-CN"
jsonpath "$.data.html" contains "16 Fame"
jsonpath "$.data.html" contains "/account#security"

GET {{base}}/blog/feed.xml
HTTP 200
[Asserts]
body contains "/blog/earn-fame"
