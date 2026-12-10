# Wi-Fi Access: the ticket key is set, and it is the one Gizlet OS has built in (src/lan.ts).
GET https://gizlet.io/api/v1/lan/keys
HTTP 200
[Asserts]
jsonpath "$.keys[0].kid" == "Qws6A0BSw_UuSe1oKN6OgxX5DnTKCmy7InBbReAl6Fs"
jsonpath "$.keys[0].x" == "QcMsfXrEyg2hc5eE5E4PpS4lCk1vR6n5A9SoqAti3pk"
jsonpath "$.keys[0].d" not exists

# Tickets need a signed-in desktop Launcher.
POST https://gizlet.io/api/v1/me/devices/x/lan-ticket
{"nonce": "AAAAAAAAAAAAAAAAAAAAAA"}
HTTP 401

# The consent page sends a signed-out browser to sign in first.
GET https://gizlet.io/device/lan?k=0000000000000000000000000000000000000000000000000000000000000000&n=AAAAAAAAAAAAAAAAAAAAAA&r=http%3A%2F%2Fgizlet-0000.local
HTTP 302
[Asserts]
header "location" startsWith "/login?next=%2Fdevice%2Flan"
