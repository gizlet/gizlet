# Wi-Fi Access (src/lan.ts): a handheld says how it is reached, the desktop Launcher of the same
# account gets a ticket to open it, and a browser is sent back to the handheld with one. Auth
# requests come from an address of their own, so the earlier files' rate limits do not reach them.

# --- The owner: a browser session, a handheld and a desktop Launcher. ---
POST {{base}}/api/v1/auth/sign-up/email
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
{"email": "lan-{{run}}@example.com", "password": "correct horse battery", "name": "Yan"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=lan-{{run}}@example.com
HTTP 200
[Captures]
verify_token: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_token}}&callbackURL=%2F
CF-Connecting-IP: 198.51.100.22
HTTP 302

POST {{base}}/api/v1/auth/sign-in/email
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
{"email": "lan-{{run}}@example.com", "password": "correct horse battery"}
HTTP 200
[Captures]
web_token: header "set-auth-token"

POST {{base}}/api/v1/auth/device/code
CF-Connecting-IP: 198.51.100.22
{"client_id": "gizlet-os"}
HTTP 200
[Captures]
os_code: jsonpath "$.device_code"
os_user_code: jsonpath "$.user_code"

POST {{base}}/api/v1/auth/device/code
CF-Connecting-IP: 198.51.100.22
{"client_id": "gizlet-desktop"}
HTTP 200
[Captures]
desk_code: jsonpath "$.device_code"
desk_user_code: jsonpath "$.user_code"

GET {{base}}/api/v1/auth/device?user_code={{os_user_code}}
CF-Connecting-IP: 198.51.100.22
Authorization: Bearer {{web_token}}
HTTP 200

POST {{base}}/api/v1/auth/device/approve
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
Authorization: Bearer {{web_token}}
{"userCode": "{{os_user_code}}"}
HTTP 200

GET {{base}}/api/v1/auth/device?user_code={{desk_user_code}}
CF-Connecting-IP: 198.51.100.22
Authorization: Bearer {{web_token}}
HTTP 200

POST {{base}}/api/v1/auth/device/approve
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
Authorization: Bearer {{web_token}}
{"userCode": "{{desk_user_code}}"}
HTTP 200

POST {{base}}/api/v1/auth/device/token
CF-Connecting-IP: 198.51.100.22
[Options]
delay: 5500
{"grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "{{os_code}}", "client_id": "gizlet-os"}
HTTP 200
[Captures]
os_token: jsonpath "$.access_token"

POST {{base}}/api/v1/auth/device/token
CF-Connecting-IP: 198.51.100.22
{"grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "{{desk_code}}", "client_id": "gizlet-desktop"}
HTTP 200
[Captures]
desk_token: jsonpath "$.access_token"

# --- The handheld says how it is reached; only a handheld may, and only with a valid lan. ---
PUT {{base}}/api/v1/me/device
Authorization: Bearer {{os_token}}
{"name": "gizlet-a1b2", "model": "R36S", "os_version": "0.6.0", "lan": {"key": "nothex", "host": "gizlet-a1b2", "addresses": [], "access": true}}
HTTP 400

PUT {{base}}/api/v1/me/device
Authorization: Bearer {{os_token}}
{"name": "gizlet-a1b2", "lan": {"key": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "host": "gizlet-a1b2", "addresses": ["127.0.0.1"], "access": true}}
HTTP 400

PUT {{base}}/api/v1/me/device
Authorization: Bearer {{os_token}}
{"name": "gizlet-a1b2", "lan": {"key": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "host": "gizlet-a1b2", "addresses": ["fe80::1%wlan0"], "access": true}}
HTTP 400

PUT {{base}}/api/v1/me/device
Authorization: Bearer {{desk_token}}
{"name": "Yan's MacBook Pro", "lan": {"key": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "host": "mac", "addresses": [], "access": true}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_a_handheld"

PUT {{base}}/api/v1/me/device
Authorization: Bearer {{os_token}}
{"name": "gizlet-a1b2", "model": "R36S", "os_version": "0.6.0", "lan": {"key": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "host": "Gizlet-A1B2", "addresses": ["10.0.8.23", "10.0.8.23", "169.254.10.137", "2001:DB8::23"], "access": true}}
HTTP 200
[Asserts]
jsonpath "$.lan.key" == "9f3c00000000000000000000000000000000000000000000000000000000e21a"
jsonpath "$.lan.host" == "gizlet-a1b2"
jsonpath "$.lan.addresses" count == 3
jsonpath "$.lan.addresses[0]" == "10.0.8.23"
jsonpath "$.lan.addresses[1]" == "169.254.10.137"
jsonpath "$.lan.addresses[2]" == "2001:db8::23"
jsonpath "$.lan.access" == true

# The desktop Launcher lists it with how to reach it; itself it has none.
GET {{base}}/api/v1/me/devices
Authorization: Bearer {{desk_token}}
HTTP 200
[Captures]
handheld: jsonpath "$.devices[?(@.client_id == 'gizlet-os')].id"
[Asserts]
jsonpath "$.devices" count == 2
jsonpath "$.devices[?(@.client_id == 'gizlet-os')].lan.key" == "9f3c00000000000000000000000000000000000000000000000000000000e21a"
jsonpath "$.devices[?(@.client_id == 'gizlet-desktop')].lan" == null

# --- Tickets for the desktop Launcher. ---
GET {{base}}/api/v1/lan/keys
HTTP 200
[Captures]
kid: jsonpath "$.keys[0].kid"
[Asserts]
jsonpath "$.keys[0].kty" == "OKP"
jsonpath "$.keys[0].crv" == "Ed25519"
jsonpath "$.keys[0].alg" == "EdDSA"
jsonpath "$.keys[0].d" not exists

POST {{base}}/api/v1/me/devices/{{handheld}}/lan-ticket
Authorization: Bearer {{desk_token}}
{"nonce": "short"}
HTTP 400

POST {{base}}/api/v1/me/devices/{{handheld}}/lan-ticket
Authorization: Bearer {{web_token}}
{"nonce": "AAAAAAAAAAAAAAAAAAAAAA"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_a_computer"

POST {{base}}/api/v1/me/devices/{{handheld}}/lan-ticket
Authorization: Bearer {{os_token}}
{"nonce": "AAAAAAAAAAAAAAAAAAAAAA"}
HTTP 403

POST {{base}}/api/v1/me/devices/not-a-session/lan-ticket
Authorization: Bearer {{desk_token}}
{"nonce": "AAAAAAAAAAAAAAAAAAAAAA"}
HTTP 404

POST {{base}}/api/v1/me/devices/{{handheld}}/lan-ticket
Authorization: Bearer {{desk_token}}
{"nonce": "AAAAAAAAAAAAAAAAAAAAAA", "name": "  Yan's\tMacBook Pro "}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.expires_in" == 120
jsonpath "$.ticket" split "." nth 0 base64UrlSafeDecode decode "utf-8" jsonpath "$.alg" == "EdDSA"
jsonpath "$.ticket" split "." nth 0 base64UrlSafeDecode decode "utf-8" jsonpath "$.kid" == "{{kid}}"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.iss" == "gizlet.io"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.aud" == "9f3c00000000000000000000000000000000000000000000000000000000e21a"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.nonce" == "AAAAAAAAAAAAAAAAAAAAAA"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.sub" isString
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.client.kind" == "desktop"
jsonpath "$.ticket" split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.client.name" == "Yan's MacBook Pro"

# --- A browser: the handheld sends it to /device/lan. ---
GET {{base}}/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2Fgizlet-a1b2.local
HTTP 302
[Asserts]
header "location" startsWith "/login?next=%2Fdevice%2Flan%3Fk%3D9f3c"

GET {{base}}/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2Fgizlet-a1b2.local
Authorization: Bearer {{web_token}}
HTTP 200
[Asserts]
header "cache-control" == "private, no-store"
xpath "string(//b[@id='lan-name'])" == "gizlet-a1b2"
xpath "string(//p[@id='lan-account'])" == "As Yan"
xpath "string(//input[@name='r']/@value)" == "http://gizlet-a1b2.local"

GET {{base}}/_data/zh-CN/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2F10.0.8.23%3A80
Authorization: Bearer {{web_token}}
HTTP 200
[Asserts]
jsonpath "$.view" == "lan"
jsonpath "$.data.state" == "ask"
jsonpath "$.data.origin" == "http://10.0.8.23"

# USB CDC-NCM AutoIP (169.254.x.x) reported by the handheld itself is allowed; unreported ones are rejected.
GET {{base}}/_data/zh-CN/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2F169.254.10.137
Authorization: Bearer {{web_token}}
HTTP 200
[Asserts]
jsonpath "$.view" == "lan"
jsonpath "$.data.state" == "ask"
jsonpath "$.data.origin" == "http://169.254.10.137"

GET {{base}}/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2F169.254.99.99
Authorization: Bearer {{web_token}}
HTTP 400

# Not one of its addresses, or not http, or with a path: the page sends nowhere.
GET {{base}}/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2Fevil.example
Authorization: Bearer {{web_token}}
HTTP 400

GET {{base}}/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=https%3A%2F%2Fgizlet-a1b2.local
Authorization: Bearer {{web_token}}
HTTP 400

GET {{base}}/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2Fgizlet-a1b2.local%2Flan%2Fcallback
Authorization: Bearer {{web_token}}
HTTP 400

# A handheld that is not this account's.
GET {{base}}/device/lan?k=1111111111111111111111111111111111111111111111111111111111111111&n=BBBBBBBBBBBBBBBBBBBBBB&r=http%3A%2F%2Fgizlet-a1b2.local
Authorization: Bearer {{web_token}}
HTTP 404
[Asserts]
xpath "string(//button[@id='lan-switch'])" == "Use Another Account"

# Agreeing: only the signed-in browser, only to the handheld's own address.
POST {{base}}/api/v1/me/lan/open
Authorization: Bearer {{desk_token}}
{"k": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "n": "BBBBBBBBBBBBBBBBBBBBBB", "r": "http://gizlet-a1b2.local"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "browser_required"

POST {{base}}/api/v1/me/lan/open
Authorization: Bearer {{web_token}}
{"k": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "n": "BBBBBBBBBBBBBBBBBBBBBB", "r": "http://gizlet-a1b2.local.evil.example"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_address"

POST {{base}}/api/v1/me/lan/open
Authorization: Bearer {{web_token}}
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0
{"k": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "n": "BBBBBBBBBBBBBBBBBBBBBB", "r": "http://169.254.10.137"}
HTTP 200
[Asserts]
jsonpath "$.url" startsWith "http://169.254.10.137/lan/callback#ticket="
jsonpath "$.url" split "#ticket=" nth 1 split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.client.kind" == "browser"
jsonpath "$.url" split "#ticket=" nth 1 split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.client.name" == "Edge"
jsonpath "$.url" split "#ticket=" nth 1 split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.nonce" == "BBBBBBBBBBBBBBBBBBBBBB"

POST {{base}}/api/v1/me/lan/open
Authorization: Bearer {{web_token}}
User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15
{"k": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "n": "BBBBBBBBBBBBBBBBBBBBBB", "r": "http://[2001:db8::23]"}
HTTP 200
[Asserts]
jsonpath "$.url" startsWith "http://[2001:db8::23]/lan/callback#ticket="
jsonpath "$.url" split "#ticket=" nth 1 split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.client.kind" == "browser"
jsonpath "$.url" split "#ticket=" nth 1 split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.client.name" == "Safari"
jsonpath "$.url" split "#ticket=" nth 1 split "." nth 1 base64UrlSafeDecode decode "utf-8" jsonpath "$.nonce" == "BBBBBBBBBBBBBBBBBBBBBB"

# --- Another account cannot open it. ---
POST {{base}}/api/v1/auth/sign-up/email
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
{"email": "lan-other-{{run}}@example.com", "password": "correct horse battery", "name": "Mia"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=lan-other-{{run}}@example.com
HTTP 200
[Captures]
other_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{other_verify}}&callbackURL=%2F
CF-Connecting-IP: 198.51.100.22
HTTP 302

POST {{base}}/api/v1/auth/sign-in/email
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
{"email": "lan-other-{{run}}@example.com", "password": "correct horse battery"}
HTTP 200
[Captures]
other_web: header "set-auth-token"

POST {{base}}/api/v1/auth/device/code
CF-Connecting-IP: 198.51.100.22
{"client_id": "gizlet-desktop"}
HTTP 200
[Captures]
other_code: jsonpath "$.device_code"
other_user_code: jsonpath "$.user_code"

GET {{base}}/api/v1/auth/device?user_code={{other_user_code}}
CF-Connecting-IP: 198.51.100.22
Authorization: Bearer {{other_web}}
HTTP 200

POST {{base}}/api/v1/auth/device/approve
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
Authorization: Bearer {{other_web}}
{"userCode": "{{other_user_code}}"}
HTTP 200

POST {{base}}/api/v1/auth/device/token
CF-Connecting-IP: 198.51.100.22
[Options]
delay: 5500
{"grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "{{other_code}}", "client_id": "gizlet-desktop"}
HTTP 200
[Captures]
other_desk: jsonpath "$.access_token"

POST {{base}}/api/v1/me/devices/{{handheld}}/lan-ticket
Authorization: Bearer {{other_desk}}
{"nonce": "CCCCCCCCCCCCCCCCCCCCCC"}
HTTP 404

GET {{base}}/device/lan?k=9f3c00000000000000000000000000000000000000000000000000000000e21a&n=CCCCCCCCCCCCCCCCCCCCCC&r=http%3A%2F%2Fgizlet-a1b2.local
Authorization: Bearer {{other_web}}
HTTP 404
[Asserts]
body not contains "Yan"
body not contains "R36S"
xpath "count(//div[@class='lan-handheld'])" == 0

POST {{base}}/api/v1/me/lan/open
Authorization: Bearer {{other_web}}
{"k": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "n": "CCCCCCCCCCCCCCCCCCCCCC", "r": "http://gizlet-a1b2.local"}
HTTP 404

# --- With the switch off, or the handheld signed out, there are no tickets. ---
PUT {{base}}/api/v1/me/device
Authorization: Bearer {{os_token}}
{"name": "gizlet-a1b2", "lan": {"key": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "host": "gizlet-a1b2", "addresses": ["10.0.8.23"], "access": false}}
HTTP 200
[Asserts]
jsonpath "$.lan.access" == false

POST {{base}}/api/v1/me/devices/{{handheld}}/lan-ticket
Authorization: Bearer {{desk_token}}
{"nonce": "DDDDDDDDDDDDDDDDDDDDDD"}
HTTP 404

PUT {{base}}/api/v1/me/device
Authorization: Bearer {{os_token}}
{"name": "gizlet-a1b2", "lan": {"key": "9f3c00000000000000000000000000000000000000000000000000000000e21a", "host": "gizlet-a1b2", "addresses": ["10.0.8.23"], "access": true}}
HTTP 200

POST {{base}}/api/v1/auth/sign-out
CF-Connecting-IP: 198.51.100.22
Origin: {{site}}
Authorization: Bearer {{os_token}}
{}
HTTP 200

POST {{base}}/api/v1/me/devices/{{handheld}}/lan-ticket
Authorization: Bearer {{desk_token}}
{"nonce": "DDDDDDDDDDDDDDDDDDDDDD"}
HTTP 404
