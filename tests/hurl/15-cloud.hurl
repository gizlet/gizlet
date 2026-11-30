# Cloud storage (src/cloud.ts): an account's cloud profiles, files uploaded by sha256, revisions
# that a device commits from the one it last synced, history, restoring, and isolation between
# accounts. The suite runs with CLOUD_QUOTA_BYTES=32768 (tests/run-local.sh).

GET {{base}}/api/v1/me/cloud
HTTP 401

# --- Two accounts ---------------------------------------------------------------------------------

# Better Auth allows 3 sign-ups from one address within 10 s of the last one; 14-publish-field has
# just made one, so let the window lapse first.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email": "cloud-a-{{run}}@example.com", "password": "correct horse battery", "name": "Cloud A"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=cloud-a-{{run}}@example.com
HTTP 200
[Captures]
verify_a: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_a}}&callbackURL=%2Faccount
HTTP 302
[Captures]
a: header "set-auth-token"

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email": "cloud-b-{{run}}@example.com", "password": "correct horse battery", "name": "Cloud B"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=cloud-b-{{run}}@example.com
HTTP 200
[Captures]
verify_b: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{verify_b}}&callbackURL=%2Faccount
HTTP 302
[Captures]
b: header "set-auth-token"

# --- Storage and profiles -------------------------------------------------------------------------

GET {{base}}/api/v1/me/cloud
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.quota_bytes" == 32768
jsonpath "$.used_bytes" == 0
jsonpath "$.max_file_bytes" == 67108864
jsonpath "$.keep_revisions" == 20
jsonpath "$.profiles" count == 0

# Only JSON creates one, so another site's form cannot.
POST {{base}}/api/v1/me/cloud/profiles
Authorization: Bearer {{a}}
Content-Type: text/plain
```
{"name": "Mine"}
```
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

POST {{base}}/api/v1/me/cloud/profiles
Authorization: Bearer {{a}}
{"name": " Mine"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_name"

POST {{base}}/api/v1/me/cloud/profiles
Authorization: Bearer {{a}}
{"name": "Living room"}
HTTP 201
[Captures]
profile: jsonpath "$.id"
[Asserts]
jsonpath "$.id" matches /^[0-9a-f]{24}$/
jsonpath "$.name" == "Living room"
jsonpath "$.revision" == 0
jsonpath "$.files" == 0
jsonpath "$.synced_at" == null

# An empty profile's newest revision is 0, with no files.
GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions/latest
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
jsonpath "$.revision" == 0
jsonpath "$.files" count == 0

# --- Uploading: files are named by their sha256, which R2 checks ---------------------------------

# "hello" is 2cf24d..., "world" is 486ea4...
PUT {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7
Authorization: Bearer {{a}}
`hello`
HTTP 400
[Asserts]
jsonpath "$.error.code" == "checksum_mismatch"

PUT {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/not-a-hash
Authorization: Bearer {{a}}
`hello`
HTTP 400

# Nothing is committed with files the profile lacks.
POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 0, "files": [{"path": "launcher/settings.ini", "size": 5, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"}]}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "missing_blobs"
jsonpath "$.error.missing" count == 1
jsonpath "$.error.missing[0]" == "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

PUT {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
Authorization: Bearer {{a}}
`hello`
HTTP 201
[Asserts]
jsonpath "$.stored" == true
jsonpath "$.size" == 5

# The same file again is not stored twice.
PUT {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
Authorization: Bearer {{a}}
`hello`
HTTP 200
[Asserts]
jsonpath "$.stored" == false

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/missing
Authorization: Bearer {{a}}
{"sha256": ["2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7"]}
HTTP 200
[Asserts]
jsonpath "$.missing" count == 1
jsonpath "$.missing[0]" == "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7"

# More than the account's storage is refused before anything is stored.
PUT {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/0000000000000000000000000000000000000000000000000000000000000000
Authorization: Bearer {{a}}
file,fixtures/server.mjs;
HTTP 507
[Asserts]
jsonpath "$.error.code" == "quota_exceeded"
jsonpath "$.error.quota_bytes" == 32768
jsonpath "$.error.used_bytes" == 5

# --- Revisions ------------------------------------------------------------------------------------

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 0, "files": [{"path": "../settings.ini", "size": 5, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"}]}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_manifest"

# A modification time a date cannot hold.
POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 0, "files": [{"path": "launcher/settings.ini", "size": 5, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", "mtime": 8640000000000001}]}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_manifest"

# A path that is not well-formed Unicode (a lone surrogate), which no page could link to.
POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
Content-Type: application/json
```
{"base_revision": 0, "files": [{"path": "home/\ud800.srm", "size": 5, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"}]}
```
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_manifest"

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 0, "files": [{"path": "launcher/settings.ini", "size": 6, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"}]}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "size_mismatch"
jsonpath "$.error.path" == "launcher/settings.ini"

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 0, "device": "Handheld\nOne", "files": [{"path": "launcher/settings.ini", "size": 5, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", "mtime": 1764547200000, "mode": 420}]}
HTTP 201
[Asserts]
jsonpath "$.created" == true
jsonpath "$.revision" == 1
jsonpath "$.files" == 1
jsonpath "$.bytes" == 5
jsonpath "$.device" == "Handheld One"
jsonpath "$.synced_at" exists

# Another device that started from revision 0 is told the profile moved on.
POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 0, "files": []}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "conflict"
jsonpath "$.error.revision" == 1

# The same files again make no revision.
POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 1, "files": [{"path": "launcher/settings.ini", "size": 5, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", "mtime": 1764547200000, "mode": 420}]}
HTTP 200
[Asserts]
jsonpath "$.created" == false
jsonpath "$.revision" == 1

PUT {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7
Authorization: Bearer {{a}}
`world`
HTTP 201

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{a}}
{"base_revision": 1, "files": [{"path": "launcher/settings.ini", "size": 5, "sha256": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"}, {"path": "apps/io.gizlet.retroarch/saves/Snail Quest.srm", "size": 5, "sha256": "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7"}]}
HTTP 201
[Asserts]
jsonpath "$.revision" == 2
jsonpath "$.files" == 2
jsonpath "$.bytes" == 10
jsonpath "$.device" == null

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
jsonpath "$.revision" == 2
jsonpath "$.revisions" count == 2
jsonpath "$.revisions[0].revision" == 2
jsonpath "$.revisions[1].revision" == 1
jsonpath "$.revisions[1].device" == "Handheld One"

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions/1
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
jsonpath "$.revision" == 1
jsonpath "$.files" count == 1
jsonpath "$.files[0].path" == "launcher/settings.ini"
jsonpath "$.files[0].mtime" == 1764547200000
jsonpath "$.files[0].mode" == 420

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions/9
Authorization: Bearer {{a}}
HTTP 404

# --- Downloading ----------------------------------------------------------------------------------

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/files?path=apps%2Fio.gizlet.retroarch%2Fsaves%2FSnail%20Quest.srm
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
header "content-disposition" == "attachment; filename=\"Snail Quest.srm\"; filename*=UTF-8''Snail%20Quest.srm"
header "x-checksum-sha256" == "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7"
header "cache-control" == "private, no-store"
body == "world"

# Revision 1 had no save yet.
GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/files?path=apps%2Fio.gizlet.retroarch%2Fsaves%2FSnail%20Quest.srm&revision=1
Authorization: Bearer {{a}}
HTTP 404

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
Authorization: Bearer {{a}}
Range: bytes=1-2
HTTP 206
[Asserts]
header "content-range" == "bytes 1-2/5"
body == "el"

# --- Another account sees none of it --------------------------------------------------------------

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}
Authorization: Bearer {{b}}
HTTP 404

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
Authorization: Bearer {{b}}
HTTP 404

PUT {{base}}/api/v1/me/cloud/profiles/{{profile}}/blobs/2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
Authorization: Bearer {{b}}
`hello`
HTTP 404

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions
Authorization: Bearer {{b}}
{"base_revision": 2, "files": []}
HTTP 404

DELETE {{base}}/api/v1/me/cloud/profiles/{{profile}}
Authorization: Bearer {{b}}
HTTP 404

GET {{base}}/api/v1/me/cloud
Authorization: Bearer {{b}}
HTTP 200
[Asserts]
jsonpath "$.used_bytes" == 0
jsonpath "$.profiles" count == 0

# --- Restoring, renaming, deleting ----------------------------------------------------------------

# Restoring revision 1 makes its files the newest revision; revision 2 stays in the history.
POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions/1/restore
Authorization: Bearer {{a}}
HTTP 400

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions/1/restore
Authorization: Bearer {{a}}
{"base_revision": 1}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "conflict"

POST {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions/1/restore
Authorization: Bearer {{a}}
{"base_revision": 2}
HTTP 201
[Asserts]
jsonpath "$.revision" == 3
jsonpath "$.files" == 1

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/revisions/latest
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
jsonpath "$.revision" == 3
jsonpath "$.restored_from" == 1
jsonpath "$.files[0].path" == "launcher/settings.ini"

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}/files?path=apps%2Fio.gizlet.retroarch%2Fsaves%2FSnail%20Quest.srm&revision=2
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
body == "world"

PATCH {{base}}/api/v1/me/cloud/profiles/{{profile}}
Authorization: Bearer {{a}}
{"name": "小朋友"}
HTTP 200
[Asserts]
jsonpath "$.name" == "小朋友"

GET {{base}}/api/v1/me/cloud
Authorization: Bearer {{a}}
HTTP 200
[Asserts]
jsonpath "$.profiles" count == 1
jsonpath "$.profiles[0].name" == "小朋友"
jsonpath "$.profiles[0].revision" == 3
jsonpath "$.profiles[0].bytes" == 5
# The files and the three revisions' manifests.
jsonpath "$.used_bytes" > 10

DELETE {{base}}/api/v1/me/cloud/profiles/{{profile}}
Authorization: Bearer {{a}}
HTTP 204

GET {{base}}/api/v1/me/cloud/profiles/{{profile}}
Authorization: Bearer {{a}}
HTTP 404

# The device simulation signs up next: let the sign-up window lapse.
GET {{base}}/api/v1/me/cloud
Authorization: Bearer {{a}}
[Options]
delay: 10000
HTTP 200
[Asserts]
jsonpath "$.used_bytes" == 0
jsonpath "$.profiles" count == 0
