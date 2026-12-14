# Seasons of Fame and cards (src/fame.ts, src/card.ts), read-only.
GET https://gizlet.io/api/v1/seasons
HTTP 200
[Asserts]
jsonpath "$.seasons[0].number" == 0
jsonpath "$.seasons[0].tiers" count == 7
jsonpath "$.tiers" count == 7

GET https://gizlet.io/api/v1/me/fame
HTTP 401

GET https://gizlet.io/api/v1/users/no-such-handle-for-the-smoke-test/card
HTTP 404

GET https://gizlet.io/api/v1/gizlets?sort=fame&limit=1
HTTP 200
[Captures]
repo: jsonpath "$.gizlets[0].repo"
[Asserts]
jsonpath "$.gizlets[0].fame" >= 0

# A gizlet's public history: downloads by day, no accounts' ids or devices.
GET https://gizlet.io/api/v1/gizlets/{{repo}}/history
HTTP 200
[Asserts]
jsonpath "$.days" exists
body not contains "device"
body not contains "user_id"

GET https://gizlet.io/api/v1/fame/leaderboard
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.scope" == "season"
jsonpath "$.users" exists

GET https://gizlet.io/api/v1/fame/leaderboard?scope=total
HTTP 200
[Asserts]
jsonpath "$.scope" == "total"
jsonpath "$.season" == null
jsonpath "$.users" exists

GET https://gizlet.io/api/v1/fame/leaderboard?scope=invalid
HTTP 400
