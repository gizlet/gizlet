# GitHub returns to the same mirror that set its state cookie. The token exchange must use
# the same redirect URI as authorization. The requests to the Worker model the proxy's headers.
POST {{base}}/api/v1/auth/sign-in/social
Origin: {{site}}
X-Forwarded-Host: mirror.test
{"provider": "github", "callbackURL": "/account", "errorCallbackURL": "/login"}
HTTP 200
[Captures]
authorize: jsonpath "$.url"
state_cookie: cookie "better-auth.state"
[Asserts]
jsonpath "$.url" startsWith "{{fixture}}/login/oauth/authorize?"

GET {{authorize}}&fixture_login=fixture-loner
HTTP 302
[Captures]
code: header "Location" regex "code=([^&]+)"
state: header "Location" regex "state=([^&]+)"
[Asserts]
header "Location" startsWith "https://mirror.test/api/v1/auth/callback/github?"

GET {{base}}/api/v1/auth/callback/github?code={{code}}&state={{state}}
X-Forwarded-Host: mirror.test
Cookie: better-auth.state={{state_cookie}}
HTTP 302
[Captures]
token: header "set-auth-token"
[Asserts]
header "Location" == "/account"

GET {{base}}/api/v1/me
X-Forwarded-Host: mirror.test
Authorization: Bearer {{token}}
HTTP 200
[Asserts]
jsonpath "$.user.github_login" == "fixture-loner"

POST {{base}}/api/v1/auth/sign-in/social
Origin: {{site}}
X-Forwarded-Host: mirror.test.evil.example
{"provider": "github", "callbackURL": "/account"}
HTTP 200
[Asserts]
jsonpath "$.url" contains "redirect_uri=http%3A%2F%2Fgizlet.test%2Fapi%2Fv1%2Fauth%2Fcallback%2Fgithub"
