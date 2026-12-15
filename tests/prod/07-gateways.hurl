# Virtual LAN Gateways: control-plane routes are live and require authentication.
GET https://gizlet.io/api/v1/me/gateways
HTTP 401

POST https://gizlet.io/api/v1/gateways
{"name": "Smoke"}
HTTP 401
