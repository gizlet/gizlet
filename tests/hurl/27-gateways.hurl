# Virtual LAN Gateways (src/gateways.ts): CRUD, mutual-consent membership, single-active-host
# endpoint discovery, kick revocation, and offline EdDSA admission tickets.

# --- Sign up Owner (web + desktop + handheld) and Member Alice (web + handheld) ---
POST {{base}}/api/v1/auth/sign-up/email
CF-Connecting-IP: 198.51.100.27
Origin: {{site}}
{"email": "gw-owner-{{run}}@example.com", "password": "correct horse battery", "name": "Owner"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=gw-owner-{{run}}@example.com
HTTP 200
[Captures]
owner_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{owner_verify}}&callbackURL=%2F
CF-Connecting-IP: 198.51.100.27
HTTP 302

POST {{base}}/api/v1/auth/sign-in/email
CF-Connecting-IP: 198.51.100.27
Origin: {{site}}
{"email": "gw-owner-{{run}}@example.com", "password": "correct horse battery"}
HTTP 200
[Captures]
owner_web: header "set-auth-token"

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{owner_web}}
{"handle": "gwowner{{run}}"}
HTTP 200

GET {{base}}/api/v1/me
Authorization: Bearer {{owner_web}}
HTTP 200
[Captures]
owner_id: jsonpath "$.user.id"

POST {{base}}/api/v1/auth/sign-up/email
CF-Connecting-IP: 198.51.100.28
Origin: {{site}}
{"email": "gw-alice-{{run}}@example.com", "password": "correct horse battery", "name": "Alice"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=gw-alice-{{run}}@example.com
HTTP 200
[Captures]
alice_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{alice_verify}}&callbackURL=%2F
CF-Connecting-IP: 198.51.100.28
HTTP 302

POST {{base}}/api/v1/auth/sign-in/email
CF-Connecting-IP: 198.51.100.28
Origin: {{site}}
{"email": "gw-alice-{{run}}@example.com", "password": "correct horse battery"}
HTTP 200
[Captures]
alice_web: header "set-auth-token"

PUT {{base}}/api/v1/me/handle
Authorization: Bearer {{alice_web}}
{"handle": "gwalice{{run}}"}
HTTP 200

GET {{base}}/api/v1/me
Authorization: Bearer {{alice_web}}
HTTP 200
[Captures]
alice_id: jsonpath "$.user.id"

# Sign in handheld for Alice via device flow so /connect gets client="gizlet-os"
POST {{base}}/api/v1/auth/device/code
CF-Connecting-IP: 198.51.100.28
{"client_id": "gizlet-os"}
HTTP 200
[Captures]
alice_os_code: jsonpath "$.device_code"
alice_os_user_code: jsonpath "$.user_code"

GET {{base}}/api/v1/auth/device?user_code={{alice_os_user_code}}
CF-Connecting-IP: 198.51.100.28
Authorization: Bearer {{alice_web}}
HTTP 200

POST {{base}}/api/v1/auth/device/approve
CF-Connecting-IP: 198.51.100.28
Origin: {{site}}
Authorization: Bearer {{alice_web}}
{"userCode": "{{alice_os_user_code}}"}
HTTP 200

POST {{base}}/api/v1/auth/device/token
CF-Connecting-IP: 198.51.100.28
[Options]
delay: 5500
{"grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "{{alice_os_code}}", "client_id": "gizlet-os"}
HTTP 200
[Captures]
alice_os: jsonpath "$.access_token"

# --- Unauthenticated & sandboxed frame rejections ---
GET {{base}}/api/v1/me/gateways
HTTP 401

POST {{base}}/api/v1/gateways
Origin: null
Authorization: Bearer {{owner_web}}
{"name": "Blocked"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

# --- Owner creates a Gateway ---
POST {{base}}/api/v1/gateways
Authorization: Bearer {{owner_web}}
{"name": "Weekend Co-op"}
HTTP 201
[Captures]
gw_id: jsonpath "$.id"
join_code: jsonpath "$.join_code"
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.role" == "admin"
jsonpath "$.online" == false
jsonpath "$.shared" == false
jsonpath "$.max_devices" == 32
jsonpath "$.rev" == 1

# --- Alice applies using the join code -> pending_admin ---
POST {{base}}/api/v1/gateways/apply
Authorization: Bearer {{alice_os}}
{"join_code": "{{join_code}}"}
HTTP 201
[Asserts]
jsonpath "$.gateway_id" == "{{gw_id}}"
jsonpath "$.status" == "pending_admin"

# Pending member cannot connect or self-approve
POST {{base}}/api/v1/gateways/{{gw_id}}/connect
Authorization: Bearer {{alice_os}}
{}
HTTP 403

POST {{base}}/api/v1/gateways/{{gw_id}}/members/{{alice_id}}/approve
Authorization: Bearer {{alice_os}}
{}
HTTP 403

# Owner lists members and approves Alice
GET {{base}}/api/v1/gateways/{{gw_id}}/members
Authorization: Bearer {{owner_web}}
HTTP 200
[Asserts]
jsonpath "$.members" count == 2
jsonpath "$.members[?(@.user_id == '{{alice_id}}')].status" == "pending_admin"

POST {{base}}/api/v1/gateways/{{gw_id}}/members/{{alice_id}}/approve
Authorization: Bearer {{owner_web}}
{}
HTTP 200
[Asserts]
jsonpath "$.status" == "active"

# Gateway is offline -> /connect returns 409 gateway_offline
POST {{base}}/api/v1/gateways/{{gw_id}}/connect
Authorization: Bearer {{alice_os}}
{}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "gateway_offline"

# --- Owner registers direct endpoint; single-active-host conflict enforced ---
PUT {{base}}/api/v1/gateways/{{gw_id}}/endpoint
Authorization: Bearer {{owner_web}}
{"endpoint_id": "1111111111111111111111111111111111111111111111111111111111111111", "direct_addrs": ["10.199.0.1:51821"]}
HTTP 400

PUT {{base}}/api/v1/gateways/{{gw_id}}/endpoint
Authorization: Bearer {{owner_web}}
{"endpoint_id": "1111111111111111111111111111111111111111111111111111111111111111", "direct_addrs": ["203.0.113.42:51822", "10.199.2.1:51822"]}
HTTP 400

PUT {{base}}/api/v1/gateways/{{gw_id}}/endpoint
Authorization: Bearer {{owner_web}}
{"endpoint_id": "1111111111111111111111111111111111111111111111111111111111111111", "direct_addrs": ["[240e:390::1]:51821", "203.0.113.42:51821", "192.168.1.18:51821"], "takeover": false}
HTTP 200
[Asserts]
jsonpath "$.subnet_v4" == "10.199.0.0/24"
jsonpath "$.max_devices" == 32
jsonpath "$.rev" == 1
jsonpath "$.shared" == true
jsonpath "$.kicked" count == 0

PUT {{base}}/api/v1/gateways/{{gw_id}}/endpoint
Authorization: Bearer {{owner_web}}
{"endpoint_id": "2222222222222222222222222222222222222222222222222222222222222222", "direct_addrs": ["203.0.113.99:51821"], "takeover": false}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "host_conflict"

PUT {{base}}/api/v1/gateways/{{gw_id}}/endpoint
Authorization: Bearer {{owner_web}}
{"endpoint_id": "2222222222222222222222222222222222222222222222222222222222222222", "direct_addrs": ["203.0.113.99:51821"], "takeover": true}
HTTP 200

# --- Alice connects from Gizlet OS and receives a valid gizlet-gw+jwt ticket ---
GET {{base}}/api/v1/lan/keys
HTTP 200
[Captures]
kid: jsonpath "$.keys[0].kid"

POST {{base}}/api/v1/gateways/{{gw_id}}/connect
Authorization: Bearer {{alice_os}}
{}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.gateway.id" == "{{gw_id}}"
jsonpath "$.gateway.shared" == true
jsonpath "$.gateway.endpoint_id" == "2222222222222222222222222222222222222222222222222222222222222222"
jsonpath "$.gateway.direct_addrs[0]" == "203.0.113.99:51821"
jsonpath "$.ticket" split "." nth 0 base64UrlSafeDecode decode "utf-8" jsonpath "$.alg" == "EdDSA"
jsonpath "$.ticket" split "." nth 0 base64UrlSafeDecode decode "utf-8" jsonpath "$.kid" == "{{kid}}"
jsonpath "$.ticket" split "." nth 0 base64UrlSafeDecode decode "utf-8" jsonpath "$.typ" == "gizlet-gw+jwt"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.iss" == "gizlet.io"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.aud" == "gateway:{{gw_id}}"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.sub" == "{{alice_id}}"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.handle" == "gwalice{{run}}"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.client" == "gizlet-os"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.rev" == 1

# Non-admin does not see join_code in GET /api/v1/me/gateways
GET {{base}}/api/v1/me/gateways
Authorization: Bearer {{alice_os}}
HTTP 200
[Asserts]
jsonpath "$.gateways[0].id" == "{{gw_id}}"
jsonpath "$.gateways[0].join_code" == null
jsonpath "$.gateways[0].online" == true

# --- A removal conditional on the status the caller saw: Alice is active now, not an open invite ---
DELETE {{base}}/api/v1/gateways/{{gw_id}}/members/{{alice_id}}?status=pending_user
Authorization: Bearer {{owner_web}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "status_changed"
jsonpath "$.error.status" == "active"

DELETE {{base}}/api/v1/gateways/{{gw_id}}/members/{{alice_id}}?status=member
Authorization: Bearer {{owner_web}}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

# --- Owner kicks Alice (no status: as older clients do) -> rev bumps to 2, Alice blocked, then re-invited & accepted ---
DELETE {{base}}/api/v1/gateways/{{gw_id}}/members/{{alice_id}}
Authorization: Bearer {{owner_web}}
HTTP 200
[Asserts]
jsonpath "$.action" == "kicked"
jsonpath "$.rev" == 2

POST {{base}}/api/v1/gateways/{{gw_id}}/connect
Authorization: Bearer {{alice_os}}
{}
HTTP 403

POST {{base}}/api/v1/gateways/apply
Authorization: Bearer {{alice_os}}
{"join_code": "{{join_code}}"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "kicked"

# Host heartbeat receives kicked list
PUT {{base}}/api/v1/gateways/{{gw_id}}/endpoint
Authorization: Bearer {{owner_web}}
{"endpoint_id": "2222222222222222222222222222222222222222222222222222222222222222", "direct_addrs": ["203.0.113.99:51821"]}
HTTP 200
[Asserts]
jsonpath "$.rev" == 2
jsonpath "$.shared" == false
jsonpath "$.kicked[0].user_id" == "{{alice_id}}"
jsonpath "$.kicked[0].kicked_at" isInteger

# Owner re-invites Alice -> pending_user, rev bumps to 3 -> Alice sees invite & accepts
POST {{base}}/api/v1/gateways/{{gw_id}}/invite
Authorization: Bearer {{owner_web}}
{"handle": "@gwalice{{run}}"}
HTTP 201
[Asserts]
jsonpath "$.status" == "pending_user"
jsonpath "$.rev" == 3

GET {{base}}/api/v1/me/gateways
Authorization: Bearer {{alice_os}}
HTTP 200
[Asserts]
jsonpath "$.invites" count == 1
jsonpath "$.invites[0].gateway_id" == "{{gw_id}}"

POST {{base}}/api/v1/gateways/{{gw_id}}/members/{{alice_id}}/approve
Authorization: Bearer {{alice_os}}
{}
HTTP 200
[Asserts]
jsonpath "$.status" == "active"

# --- Host stops immediately -> Alice gets 409 gateway_offline ---
DELETE {{base}}/api/v1/gateways/{{gw_id}}/endpoint?endpoint_id=2222222222222222222222222222222222222222222222222222222222222222
Authorization: Bearer {{owner_web}}
HTTP 204

POST {{base}}/api/v1/gateways/{{gw_id}}/connect
Authorization: Bearer {{alice_os}}
{}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "gateway_offline"

# --- Owner updates and deletes the Gateway ---
PATCH {{base}}/api/v1/gateways/{{gw_id}}
Authorization: Bearer {{owner_web}}
{"name": "Renamed LAN", "accept_applies": false, "reset_join_code": true}
HTTP 200
[Asserts]
jsonpath "$.name" == "Renamed LAN"
jsonpath "$.accept_applies" == false
jsonpath "$.join_code" != "{{join_code}}"

DELETE {{base}}/api/v1/gateways/{{gw_id}}
Authorization: Bearer {{owner_web}}
HTTP 204

GET {{base}}/api/v1/me/gateways
Authorization: Bearer {{owner_web}}
HTTP 200
[Asserts]
jsonpath "$.gateways" count == 0
