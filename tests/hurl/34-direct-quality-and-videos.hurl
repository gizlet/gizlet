# Ensure fixture-org/hello-gizlet v0.2.0 is published and mirrored so this test is self-contained.
GET {{fixture}}/token?repo=fixture-org/hello-gizlet&ref=refs/tags/v0.2.0
HTTP 200
[Captures]
token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{token}}
{}
HTTP 202

GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/releases/v0.2.0
[Options]
retry: 60
retry-interval: 500ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.mirrored" == true

# Formula reflects weighted_mean_fill_missing (0.2 / 0.4 / 0.4, missing_score = 50).
GET {{base}}/api/v1/quality/formula
HTTP 200
[Asserts]
jsonpath "$.mode" == "weighted_mean_fill_missing"
jsonpath "$.tracks" count == 3
jsonpath "$.tracks[0].track" == "firefly"
jsonpath "$.tracks[0].weight" == 0.2
jsonpath "$.tracks[0].missing_score" == 50
jsonpath "$.tracks[1].track" == "deep_ai"
jsonpath "$.tracks[1].weight" == 0.4
jsonpath "$.tracks[1].missing_score" == 50
jsonpath "$.tracks[2].track" == "device_perf"
jsonpath "$.tracks[2].weight" == 0.4
jsonpath "$.tracks[2].missing_score" == 50

# Direct quality report submission requires a valid runner token.
POST {{base}}/api/v1/runner/quality/report
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","track":"deep_ai","score":90}
HTTP 401

# Direct Deep AI score submission by Nana-chan with non-deduction score and whitelisted details.
POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{runner_token}}
Content-Type: application/json
{
  "repo": "github.com/fixture-org/hello-gizlet",
  "tag": "v0.2.0",
  "track": "deep_ai",
  "score": 90,
  "summary": "实机运行流畅，核心玩法节奏紧凑",
  "judger_name": "奈奈酱",
  "judger_version": "2027.1",
  "meta": {
    "dimensions": {"playability": 92, "visuals": 88},
    "math_metrics": {"frame_stability": 0.97},
    "craftsmanship": "标题动画与按键提示很贴心",
    "private_debug": "hidden-from-public"
  }
}
HTTP 201
[Asserts]
jsonpath "$.applied" == true
jsonpath "$.track" == "deep_ai"
jsonpath "$.score" == 90
jsonpath "$.grade" == "A"
jsonpath "$.judger_name" == "奈奈酱"
jsonpath "$.composite.score" >= 60

# Public review report surfaces whitelisted details and judger_name while never leaking raw meta.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/releases/v0.2.0/review
HTTP 200
[Asserts]
jsonpath "$.formula.mode" == "weighted_mean_fill_missing"
jsonpath "$.packages[0].tracks.deep_ai.missing_score" == 50
jsonpath "$.packages[0].tracks.deep_ai.report.judger_name" == "奈奈酱"
jsonpath "$.packages[0].tracks.deep_ai.report.score" == 90
jsonpath "$.packages[0].tracks.deep_ai.report.details.dimensions.playability" == 92
jsonpath "$.packages[0].tracks.deep_ai.report.details.craftsmanship" == "标题动画与按键提示很贴心"
jsonpath "$.packages[0].tracks.deep_ai.report.meta" not exists
body not contains "hidden-from-public"

# Video upload requires auth and rejects non-video bytes.
POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 401

POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Authorization: Bearer {{runner_token}}
Content-Type: video/mp4
```
not a real video payload
```
HTTP 415

# Upload a raw MP4 preview clip (generic endpoint, decoupled from Deep AI).
POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos?title=Gameplay+Clip+1&source=deep_ai&duration_ms=12000&width=640&height=480
Authorization: Bearer {{runner_token}}
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 201
[Captures]
video_id_1: jsonpath "$.video.id"
video_filename_1: jsonpath "$.video.filename"
video_url_1: jsonpath "$.video.url"
[Asserts]
jsonpath "$.video.content_type" == "video/mp4"
jsonpath "$.video.title" == "Gameplay Clip 1"
jsonpath "$.video.source" == "deep_ai"
jsonpath "$.video.duration_ms" == 12000
jsonpath "$.video_url" == "{{video_url_1}}"
jsonpath "$.videos" count == 1

# Upload a second clip via multipart/form-data.
POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Authorization: Bearer {{runner_token}}
[MultipartFormData]
file: file,fixtures/sample-clip.mp4; video/mp4
title: Boss Highlight
source: deep_ai
HTTP 201
[Captures]
video_id_2: jsonpath "$.video.id"
[Asserts]
jsonpath "$.videos" count == 2
jsonpath "$.video.sort_order" == 1

# Gizlet detail API exposes primary video_url and ordered videos[].
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
jsonpath "$.video_url" == "{{video_url_1}}"
jsonpath "$.videos" count == 2
jsonpath "$.videos[0].id" == "{{video_id_1}}"
jsonpath "$.videos[1].id" == "{{video_id_2}}"

# Dedicated videos list endpoint matches.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
HTTP 200
[Asserts]
jsonpath "$.video_url" == "{{video_url_1}}"
jsonpath "$.videos" count == 2

# Web store detail page & sheet render the MP4 video preview and emit media-src CSP.
GET {{base}}/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
header "content-security-policy" contains "media-src 'self'"
body contains "<video class=\"shot gz-hero-video\""
body contains "{{video_url_1}}"

GET {{base}}/_data/en/github.com/fixture-org/hello-gizlet?view=sheet
HTTP 200
[Asserts]
jsonpath "$.data.video_url" == "{{video_url_1}}"
jsonpath "$.data.videos" count == 2

# Video download route serves bytes with Range (206 Partial Content).
GET {{base}}/assets/github.com/fixture-org/hello-gizlet/~videos/{{video_filename_1}}
Range: bytes=0-7
HTTP 206
[Asserts]
header "content-type" contains "video/mp4"
header "accept-ranges" == "bytes"
header "content-range" startsWith "bytes 0-7/"

# CORS preflight allows PATCH for cross-origin video metadata updates.
OPTIONS {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos/{{video_id_1}}
Origin: https://example.test
Access-Control-Request-Method: PATCH
Access-Control-Request-Headers: authorization, content-type
HTTP 204
[Asserts]
header "access-control-allow-methods" contains "PATCH"

# Reorder second clip ahead of first via PATCH.
PATCH {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos/{{video_id_1}}
Authorization: Bearer {{runner_token}}
Content-Type: application/json
{"title":"Intro Clip","sort_order":10}
HTTP 200
[Asserts]
jsonpath "$.videos[0].id" == "{{video_id_2}}"
jsonpath "$.videos[1].title" == "Intro Clip"

# Delete both clips and verify the R2 URL returns 404.
DELETE {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos/{{video_id_1}}
Authorization: Bearer {{runner_token}}
HTTP 200
[Asserts]
jsonpath "$.videos" count == 1

DELETE {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos/{{video_id_2}}
Authorization: Bearer {{runner_token}}
HTTP 200
[Asserts]
jsonpath "$.video_url" == null
jsonpath "$.videos" count == 0

GET {{base}}/assets/github.com/fixture-org/hello-gizlet/~videos/{{video_filename_1}}
HTTP 404

# ── Personal API Key staff authentication (account scope + admin/curator role) ──
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email":"qa-staff-{{run}}@example.test","name":"QA Staff","password":"fixture password for tests"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=qa-staff-{{run}}@example.test
HTTP 200
[Captures]
verify_staff: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_staff}}&callbackURL=%2Faccount
HTTP 302
[Captures]
staff_cookie: cookie "better-auth.session_token"

GET {{base}}/api/v1/me
Cookie: better-auth.session_token={{staff_cookie}}
HTTP 200
[Captures]
staff_id: jsonpath "$.user.id"

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{staff_cookie}}
Origin: {{site}}
{"name":"QA Account Key","scopes":["account"]}
HTTP 201
[Captures]
account_key: jsonpath "$.key"

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{staff_cookie}}
Origin: {{site}}
{"name":"QA Publish Key","scopes":["publish"]}
HTTP 201
[Captures]
publish_key: jsonpath "$.key"

# Non-staff user is denied on quality report and non-owned gizlet videos.
POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{account_key}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"deep_ai","score":80,"dry_run":true}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "forbidden"

POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{publish_key}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"deep_ai","score":80,"dry_run":true}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "scope"

POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Authorization: Bearer {{account_key}}
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 403
[Asserts]
jsonpath "$.error.code" == "forbidden"

POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Authorization: Bearer {{publish_key}}
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 403
[Asserts]
jsonpath "$.error.code" == "scope"

# Non-staff browser session is also prohibited from uploading store videos.
POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Cookie: better-auth.session_token={{staff_cookie}}
Origin: {{site}}
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 403
[Asserts]
jsonpath "$.error.code" == "forbidden"

# Editor role is not permitted on quality runner routes.
PUT {{base}}/api/v1/dev/users/{{staff_id}}/roles/editor
HTTP 200

POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{account_key}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"deep_ai","score":80,"dry_run":true}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "forbidden"

DELETE {{base}}/api/v1/dev/users/{{staff_id}}/roles/editor
HTTP 200

# Grant curator role: ambient cookies are ignored on runner routes and invalid keys never fall back to cookies.
PUT {{base}}/api/v1/dev/users/{{staff_id}}/roles/curator
HTTP 200

POST {{base}}/api/v1/runner/quality/report
Cookie: better-auth.session_token={{staff_cookie}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"deep_ai","score":85,"dry_run":true}
HTTP 401
[Asserts]
jsonpath "$.error.code" == "unauthorized"

POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer gzk_unknown_invalid_key
Cookie: better-auth.session_token={{staff_cookie}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"deep_ai","score":85,"dry_run":true}
HTTP 401

POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Authorization: Bearer gzk_unknown_invalid_key
Cookie: better-auth.session_token={{staff_cookie}}
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 401

# Publish-only key held by curator still cannot bypass scope checks.
POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{publish_key}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"deep_ai","score":85,"dry_run":true}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "scope"

POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos
Authorization: Bearer {{publish_key}}
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 403
[Asserts]
jsonpath "$.error.code" == "scope"

# Curator account-scoped Personal API Key succeeds on both quality report and video CRUD.
POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{account_key}}
Content-Type: application/json
{
  "repo": "github.com/fixture-org/hello-gizlet",
  "tag": "v0.2.0",
  "track": "deep_ai",
  "score": 86,
  "judger_name": "奈奈酱",
  "dry_run": true
}
HTTP 201
[Asserts]
jsonpath "$.applied" == true
jsonpath "$.track" == "deep_ai"
jsonpath "$.score" == 86
jsonpath "$.grade" == "B"

POST {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos?title=Staff+Key+Clip&source=deep_ai
Authorization: Bearer {{account_key}}
Content-Type: video/mp4
file,fixtures/sample-clip.mp4;
HTTP 201
[Captures]
staff_video_id: jsonpath "$.video.id"
[Asserts]
jsonpath "$.video.title" == "Staff Key Clip"

PATCH {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos/{{staff_video_id}}
Authorization: Bearer {{account_key}}
Content-Type: application/json
{"title":"Staff Key Clip Updated"}
HTTP 200
[Asserts]
jsonpath "$.video.title" == "Staff Key Clip Updated"

DELETE {{base}}/api/v1/gizlets/github.com/fixture-org/hello-gizlet/videos/{{staff_video_id}}
Authorization: Bearer {{account_key}}
HTTP 200
[Asserts]
jsonpath "$.videos" count == 0

# Switching to admin works, and removing all staff roles immediately revokes access.
DELETE {{base}}/api/v1/dev/users/{{staff_id}}/roles/curator
HTTP 200

PUT {{base}}/api/v1/dev/users/{{staff_id}}/roles/admin
HTTP 200

POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{account_key}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"device_perf","score":82,"dry_run":true}
HTTP 201
[Asserts]
jsonpath "$.applied" == true
jsonpath "$.track" == "device_perf"

DELETE {{base}}/api/v1/dev/users/{{staff_id}}/roles/admin
HTTP 200

POST {{base}}/api/v1/runner/quality/report
Authorization: Bearer {{account_key}}
Content-Type: application/json
{"repo":"github.com/fixture-org/hello-gizlet","tag":"v0.2.0","track":"device_perf","score":82,"dry_run":true}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "forbidden"
