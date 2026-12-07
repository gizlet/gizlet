# Personal API keys. Run locally with pnpm test:hurl 21-api-keys.
# The runner serves 127.0.0.1, so explicitly send the session cookies issued for gizlet.test.

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email":"key-owner-{{run}}@example.test","name":"Key Owner","password":"fixture password for tests"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=key-owner-{{run}}@example.test
HTTP 200
[Captures]
verify_owner: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_owner}}&callbackURL=%2Faccount
HTTP 302
[Captures]
owner: cookie "better-auth.session_token"
web_bearer: header "set-auth-token"

GET {{base}}/api/v1/me
Cookie: better-auth.session_token={{owner}}
HTTP 200
[Captures]
owner_id: jsonpath "$.user.id"
account_id: jsonpath "$.accounts[0].id"
[Asserts]
jsonpath "$.user.email" == "key-owner-{{run}}@example.test"
jsonpath "$.session.expires_at" isIsoDate

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email":"key-peer-{{run}}@example.test","name":"Key Peer","password":"fixture password for tests"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=key-peer-{{run}}@example.test
HTTP 200
[Captures]
verify_peer: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_peer}}&callbackURL=%2Faccount
HTTP 302
[Captures]
peer: cookie "better-auth.session_token"

# Key management requires a browser cookie, even when the bearer authenticates a real web session.
GET {{base}}/api/v1/me/api-keys
HTTP 401

GET {{base}}/api/v1/me
Authorization: Bearer {{web_bearer}}
HTTP 200
[Asserts]
jsonpath "$.user.id" == "{{owner_id}}"

POST {{base}}/api/v1/me/api-keys
Authorization: Bearer {{web_bearer}}
Origin: {{site}}
{"name":"Session bearer"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
{"name":"Missing origin"}
HTTP 403

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
Origin: https://unrelated.test
{"name":"Wrong origin"}
HTTP 403

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
Origin: {{site}}
{"name":"  "}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_name"

GET {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
HTTP 200
[Asserts]
jsonpath "$.keys" count == 0

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
Origin: {{site}}
{"name":"Local client"}
HTTP 201
[Captures]
key: jsonpath "$.key"
key_id: jsonpath "$.id"
prefix: jsonpath "$.prefix"
created: jsonpath "$.created_at"
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.id" isString
jsonpath "$.name" == "Local client"
jsonpath "$.prefix" startsWith "gzk_"
jsonpath "$.created_at" isIsoDate
jsonpath "$.key" startsWith "{{prefix}}"
jsonpath "$.key" != "{{prefix}}"
jsonpath "$.digest" not exists

GET {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.keys" count == 1
jsonpath "$.keys[0].id" == "{{key_id}}"
jsonpath "$.keys[0].name" == "Local client"
jsonpath "$.keys[0].prefix" == "{{prefix}}"
jsonpath "$.keys[0].created_at" == "{{created}}"
jsonpath "$.keys[0].key" not exists
jsonpath "$.keys[0].digest" not exists
body not contains "{{key}}"

GET {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{peer}}
HTTP 200
[Asserts]
jsonpath "$.keys" count == 0

DELETE {{base}}/api/v1/me/api-keys/{{key_id}}
Cookie: better-auth.session_token={{peer}}
Origin: {{site}}
HTTP 404

DELETE {{base}}/api/v1/me/api-keys/{{key_id}}
Cookie: better-auth.session_token={{owner}}
Origin: https://unrelated.test
HTTP 403

# A working device session also lacks key-management permission.
POST {{base}}/api/v1/auth/device/code
{"client_id":"gizlet-os"}
HTTP 200
[Captures]
device_code: jsonpath "$.device_code"
user_code: jsonpath "$.user_code"

GET {{base}}/api/v1/auth/device?user_code={{user_code}}
Cookie: better-auth.session_token={{owner}}
HTTP 200

POST {{base}}/api/v1/auth/device/approve
Cookie: better-auth.session_token={{owner}}
Origin: {{site}}
{"userCode":"{{user_code}}"}
HTTP 200

POST {{base}}/api/v1/auth/device/token
{"grant_type":"urn:ietf:params:oauth:grant-type:device_code","device_code":"{{device_code}}","client_id":"gizlet-os"}
HTTP 200
[Captures]
device: jsonpath "$.access_token"

GET {{base}}/api/v1/me
Authorization: Bearer {{device}}
HTTP 200
[Asserts]
jsonpath "$.user.id" == "{{owner_id}}"

# Better Auth reissues this session's signed cookie on a profile update. The cookie is valid
# for /me and still identifies a device when presented without an Authorization header.
POST {{base}}/api/v1/auth/update-user
Authorization: Bearer {{device}}
Origin: {{site}}
{"name":"Key Owner"}
HTTP 200
[Captures]
device_cookie: cookie "better-auth.session_token"

GET {{base}}/api/v1/me
Cookie: better-auth.session_token={{device_cookie}}
HTTP 200
[Asserts]
jsonpath "$.user.id" == "{{owner_id}}"

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{device_cookie}}
Origin: {{site}}
{"name":"Device client"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"

# Ordinary API calls use the key's owner. A different account's cookie cannot change that identity.
GET {{base}}/api/v1/me
Authorization: Bearer {{key}}
Cookie: better-auth.session_token={{peer}}
HTTP 200
[Asserts]
jsonpath "$.user.id" == "{{owner_id}}"
jsonpath "$.session" == null
jsonpath "$.user.roles" count == 0

POST {{base}}/api/v1/me/cloud/profiles
Authorization: Bearer {{key}}
{"name":"Owner save"}
HTTP 201
[Captures]
profile: jsonpath "$.id"

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}
Cookie: better-auth.session_token={{owner}}
HTTP 200
[Asserts]
jsonpath "$.name" == "Owner save"

POST {{base}}/api/v1/me/cloud/profiles
Cookie: better-auth.session_token={{peer}}
{"name":"Peer save"}
HTTP 201
[Captures]
peer_profile: jsonpath "$.id"

GET {{base}}/api/v1/me/cloud
Authorization: Bearer {{key}}
HTTP 200
[Asserts]
jsonpath "$.profiles" count == 1
jsonpath "$.profiles[0].id" == "{{profile}}"

GET {{base}}/api/v1/me/cloud/profiles/{{peer_profile}}
Authorization: Bearer {{key}}
HTTP 404

POST {{base}}/api/v1/chat/completions
Authorization: Bearer {{key}}
{"model":"gizlet/test","messages":[{"role":"user","content":"Hi"}]}
HTTP 200
[Asserts]
jsonpath "$.choices[0].message.content" == "Hello from Gizlet. The AI gateway works."

# The same key gains and loses the associated capability immediately after each fixture-admin change.
GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{key}}
HTTP 403

GET {{base}}/api/v1/me/apps
Authorization: Bearer {{key}}
HTTP 403

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{key}}
HTTP 403

PUT {{base}}/api/v1/admin/users/{{owner_id}}/roles/editor
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{key}}
HTTP 200
[Asserts]
jsonpath "$.posts" isCollection

DELETE {{base}}/api/v1/admin/users/{{owner_id}}/roles/editor
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{key}}
HTTP 403

PUT {{base}}/api/v1/admin/users/{{owner_id}}/roles/curator
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/api/v1/me/apps
Authorization: Bearer {{key}}
HTTP 200
[Asserts]
jsonpath "$.admin" == false

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{key}}
HTTP 403

DELETE {{base}}/api/v1/admin/users/{{owner_id}}/roles/curator
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/api/v1/me/apps
Authorization: Bearer {{key}}
HTTP 403

PUT {{base}}/api/v1/admin/users/{{owner_id}}/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{key}}
HTTP 200
[Asserts]
jsonpath "$.members[*].user_id" contains "{{owner_id}}"

# Even an account admin's key cannot use account security operations.
GET {{base}}/api/v1/me/api-keys
Authorization: Bearer {{key}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"

POST {{base}}/api/v1/me/api-keys
Authorization: Bearer {{key}}
Origin: {{site}}
{"name":"Nested key"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"

DELETE {{base}}/api/v1/me/api-keys/{{key_id}}
Authorization: Bearer {{key}}
Origin: {{site}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"

GET {{base}}/api/v1/auth/get-session
Cookie: better-auth.session_token={{owner}}
HTTP 200
[Asserts]
jsonpath "$.user.id" == "{{owner_id}}"
jsonpath "$.session.id" isString

GET {{base}}/api/v1/auth/get-session
Authorization: Bearer {{key}}
Cookie: better-auth.session_token={{owner}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"
jsonpath "$.user" not exists
jsonpath "$.session" not exists
header "set-auth-token" not exists

POST {{base}}/api/v1/me/deletion/verify
Origin: {{site}}
Authorization: Bearer {{key}}
{"accountId":"{{account_id}}","password":"fixture password for tests"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"
jsonpath "$.proof" not exists

PUT {{base}}/api/v1/admin/users/{{owner_id}}/roles/curator
Authorization: Bearer {{key}}
HTTP 401

DELETE {{base}}/api/v1/admin/users/{{owner_id}}/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{key}}
HTTP 403

# Fill the remaining nine slots, check the boundary, then release one and issue a replacement.
POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
Origin: {{site}}
[Options]
repeat: 9
{"name":"Local slot"}
HTTP 201

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
Origin: {{site}}
{"name":"Eleventh"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "too_many"

GET {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
HTTP 200
[Asserts]
jsonpath "$.keys" count == 10

GET {{base}}/api/v1/me
Authorization: Bearer gzk_unknown_local_fixture_key
HTTP 401

DELETE {{base}}/api/v1/me/api-keys/{{key_id}}
Cookie: better-auth.session_token={{owner}}
Origin: {{site}}
HTTP 204

GET {{base}}/api/v1/me
Authorization: Bearer {{key}}
HTTP 401

GET {{base}}/api/v1/me
Cookie: better-auth.session_token={{key}}
HTTP 401

# A revoked bearer stays unauthorized, even alongside a working browser cookie.
GET {{base}}/api/v1/me
Authorization: Bearer {{key}}
Cookie: better-auth.session_token={{peer}}
HTTP 401

DELETE {{base}}/api/v1/me/cloud/profiles/{{peer_profile}}
Authorization: Bearer {{key}}
Cookie: better-auth.session_token={{peer}}
HTTP 401

GET {{base}}/api/v1/me/cloud/profiles/{{peer_profile}}
Cookie: better-auth.session_token={{peer}}
HTTP 200
[Asserts]
jsonpath "$.name" == "Peer save"

POST {{base}}/api/v1/me/api-keys
Cookie: better-auth.session_token={{owner}}
Origin: {{site}}
{"name":"Replacement"}
HTTP 201
[Asserts]
jsonpath "$.key" != "{{key}}"
jsonpath "$.id" != "{{key_id}}"
