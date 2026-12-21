# Virtual LAN Gateways: control-plane routes are live and require authentication.
GET https://gizlet.io/api/v1/me/gateways
HTTP 401

POST https://gizlet.io/api/v1/gateways
{"name": "Smoke"}
HTTP 401

GET https://gizlet.io/api/v1/gateways/gw_000000000000/peers
HTTP 401

PUT https://gizlet.io/api/v1/gateways/gw_000000000000/peers/me
{"endpoint_id": "1111111111111111111111111111111111111111111111111111111111111111", "direct_addrs": ["203.0.113.10:54321"]}
HTTP 401

DELETE https://gizlet.io/api/v1/gateways/gw_000000000000/peers/me
HTTP 401
