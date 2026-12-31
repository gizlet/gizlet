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
