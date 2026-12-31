# Trusted mirror IP forwarding isolates Better Auth rate limits per end-user IP,
# while untrusted callers cannot spoof X-Gizlet-Client-IP or X-Gizlet-Resolved-IP.
# Better Auth's sign-in/email default limit is 3 requests per 10 seconds per IP.

# 1) Exhaust sign-in rate limit for end-user 203.0.113.10 arriving via trusted mirror 198.51.100.250
POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.10
X-Forwarded-Host: mirror.test
{"email": "rate-a-{{run}}@example.com", "password": "wrong password one"}
HTTP 401

POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.10
X-Forwarded-Host: mirror.test
{"email": "rate-a-{{run}}@example.com", "password": "wrong password two"}
HTTP 401

POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.10
X-Forwarded-Host: mirror.test
{"email": "rate-a-{{run}}@example.com", "password": "wrong password three"}
HTTP 401

POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.10
X-Forwarded-Host: mirror.test
{"email": "rate-a-{{run}}@example.com", "password": "wrong password four"}
HTTP 429

# 2) A different end-user 203.0.113.11 via the SAME trusted mirror is NOT blocked by .10's limit
POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.11
X-Forwarded-Host: mirror.test
{"email": "rate-b-{{run}}@example.com", "password": "wrong password one"}
HTTP 401

# 3) An UNTRUSTED caller (198.51.100.249) trying to rotate spoofed headers still hits its own IP limit
POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.249
X-Gizlet-Client-IP: 203.0.113.201
X-Gizlet-Resolved-IP: 203.0.113.201
{"email": "spoof-{{run}}@example.com", "password": "wrong password one"}
HTTP 401

POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.249
X-Gizlet-Client-IP: 203.0.113.202
X-Gizlet-Resolved-IP: 203.0.113.202
{"email": "spoof-{{run}}@example.com", "password": "wrong password two"}
HTTP 401

POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.249
X-Gizlet-Client-IP: 203.0.113.203
X-Gizlet-Resolved-IP: 203.0.113.203
{"email": "spoof-{{run}}@example.com", "password": "wrong password three"}
HTTP 401

POST {{base}}/api/v1/auth/sign-in/email
Origin: {{site}}
CF-Connecting-IP: 198.51.100.249
X-Gizlet-Client-IP: 203.0.113.204
X-Gizlet-Resolved-IP: 203.0.113.204
{"email": "spoof-{{run}}@example.com", "password": "wrong password four"}
HTTP 429

# 4) GET /api/v1/auth/device overrides Better Auth's 5-per-15m plugin limit via customRules (30/60s)
GET {{base}}/api/v1/auth/device?user_code=NOTACODE
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.42
X-Forwarded-Host: mirror.test
HTTP 400

GET {{base}}/api/v1/auth/device?user_code=NOTACODE
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.42
X-Forwarded-Host: mirror.test
HTTP 400

GET {{base}}/api/v1/auth/device?user_code=NOTACODE
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.42
X-Forwarded-Host: mirror.test
HTTP 400

GET {{base}}/api/v1/auth/device?user_code=NOTACODE
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.42
X-Forwarded-Host: mirror.test
HTTP 400

GET {{base}}/api/v1/auth/device?user_code=NOTACODE
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.42
X-Forwarded-Host: mirror.test
HTTP 400

GET {{base}}/api/v1/auth/device?user_code=NOTACODE
CF-Connecting-IP: 198.51.100.250
X-Gizlet-Client-IP: 203.0.113.42
X-Forwarded-Host: mirror.test
HTTP 400
