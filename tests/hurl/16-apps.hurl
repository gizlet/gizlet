# Apps: curators set gizlets' visibility on the account page's Apps tab (/api/v1/me/apps); admins
# also block. Roles are given with the admin token (scripts/role.sh) or by admins on the Users tab.

GET {{base}}/api/v1/gizlets/github.com/fixture-org/curated
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"

# Better Auth allows 3 sign-ups from one address within 10 s of the last one: wait out the window
# earlier files leave, so these two and the device simulation's after them fit in one.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email": "curator-{{run}}@example.com", "password": "correct horse battery", "name": "Curator"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=curator-{{run}}@example.com
HTTP 200
[Captures]
curator_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{curator_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
curator: header "set-auth-token"

GET {{base}}/api/v1/me
Authorization: Bearer {{curator}}
HTTP 200
[Captures]
curator_id: jsonpath "$.user.id"
[Asserts]
jsonpath "$.user.roles" count == 0

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email": "chief-{{run}}@example.com", "password": "correct horse battery", "name": "Chief"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=chief-{{run}}@example.com
HTTP 200
[Captures]
chief_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{chief_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
chief: header "set-auth-token"

GET {{base}}/api/v1/me
Authorization: Bearer {{chief}}
HTTP 200
[Captures]
chief_id: jsonpath "$.user.id"

# --- Without the role: no Apps tab, no apps API -----------------------------------------------------

GET {{base}}/api/v1/me/apps
Authorization: Bearer {{curator}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_app_curator"

GET {{base}}/account?lang=en
Authorization: Bearer {{curator}}
HTTP 200
[Asserts]
xpath "count(//*[@id='tab-apps'])" == 0

# --- The curator role, with the admin token ----------------------------------------------------------

PUT {{base}}/api/v1/admin/users/{{curator_id}}/roles/owner
Authorization: Bearer {{admin_token}}
HTTP 400

PUT {{base}}/api/v1/admin/users/{{curator_id}}/roles/curator
HTTP 401

PUT {{base}}/api/v1/admin/users/{{curator_id}}/roles/curator
Authorization: Bearer {{admin_token}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 1
jsonpath "$.user.roles[0]" == "curator"

GET {{base}}/api/v1/me
Authorization: Bearer {{curator}}
HTTP 200
[Asserts]
jsonpath "$.user.roles[0]" == "curator"

# A curator has the Apps tab only: not the blog's, nor Users.
GET {{base}}/account?lang=zh-CN
Authorization: Bearer {{curator}}
HTTP 200
[Asserts]
xpath "count(//*[contains(@class,'acct-tabs')]//*[@role='tab'])" == 8
xpath "string(//a[@id='tab-apps'])" == "应用管理"
xpath "count(//*[@id='tab-blog'])" == 0
xpath "count(//*[@id='tab-users'])" == 0
xpath "count(//section[@id='panel-apps']//form[@id='apps-find'])" == 1

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{curator}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_blog_editor"

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{curator}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_admin"

# --- Finding gizlets ---------------------------------------------------------------------------------

GET {{base}}/api/v1/me/apps?q=fixture-org/curated
Authorization: Bearer {{curator}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/curated"
jsonpath "$.gizlets[0].visibility" == "published"
jsonpath "$.gizlets[0].locked" == false
jsonpath "$.gizlets[0].publish" == true
jsonpath "$.admin" == false

DELETE {{base}}/api/v1/me/apps/github.com/fixture-org/curated
HTTP 401

DELETE {{base}}/api/v1/me/apps/github.com/fixture-org/curated
Authorization: Bearer {{curator}}
HTTP 403

GET {{base}}/api/v1/me/apps?q=%25
Authorization: Bearer {{curator}}
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/me/apps?visibility=hidden
Authorization: Bearer {{curator}}
HTTP 400

GET {{base}}/api/v1/me/apps
Authorization: Bearer {{curator}}
HTTP 200
[Asserts]
jsonpath "$.gizlets" count >= 1

# --- Setting visibility ------------------------------------------------------------------------------

POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{curator}}
Content-Type: text/plain
`{"visibility": "listed"}`
HTTP 400

POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{curator}}
{"visibility": "hidden"}
HTTP 400

POST {{base}}/api/v1/me/apps/github.com/fixture-org/not-indexed/visibility
Authorization: Bearer {{curator}}
{"visibility": "listed"}
HTTP 404

POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{curator}}
{"visibility": "listed", "reason": "Editors' pick"}
HTTP 200
[Asserts]
jsonpath "$.gizlet.visibility" == "listed"
jsonpath "$.gizlet.locked" == true
jsonpath "$.gizlet.reason" == "Editors' pick"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/curated
HTTP 200
[Asserts]
jsonpath "$.visibility" == "listed"

GET {{base}}/api/v1/me/apps?q=curated&visibility=listed
Authorization: Bearer {{curator}}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/curated"

# Taken down: nothing of it is served.
POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{curator}}
{"visibility": "unpublished", "reason": "Breaks the rules"}
HTTP 200
[Asserts]
jsonpath "$.gizlet.visibility" == "unpublished"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/curated
HTTP 403

# Back to the checks, which leave it published.
POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{curator}}
{"visibility": "auto"}
HTTP 200
[Asserts]
jsonpath "$.gizlet.visibility" == "published"
jsonpath "$.gizlet.locked" == false

GET {{base}}/api/v1/gizlets/github.com/fixture-org/curated
HTTP 200
[Asserts]
jsonpath "$.visibility" == "published"

# Blocking (malware: it deletes the gizlet's files) is for admins.
POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{curator}}
{"visibility": "blocked"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "admin_only"

# --- An admin: every tab, blocking, and the Users tab ------------------------------------------------

PUT {{base}}/api/v1/admin/users/{{chief_id}}/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 200

GET {{base}}/account?lang=en
Authorization: Bearer {{chief}}
HTTP 200
[Asserts]
xpath "count(//*[contains(@class,'acct-tabs')]//*[@role='tab'])" == 10
xpath "string(//a[@id='tab-blog'])" == "Blog editor"
xpath "string(//a[@id='tab-apps'])" == "Apps"
xpath "string(//a[@id='tab-users'])" == "Users"

POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{chief}}
{"visibility": "blocked", "reason": "malware report"}
HTTP 200
[Asserts]
jsonpath "$.gizlet.visibility" == "blocked"

# A curator cannot unblock it.
POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{curator}}
{"visibility": "auto"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "admin_only"

POST {{base}}/api/v1/me/apps/github.com/fixture-org/curated/visibility
Authorization: Bearer {{chief}}
{"visibility": "auto"}
HTTP 200
[Asserts]
jsonpath "$.gizlet.visibility" == "published"

# Deletion is durable even if the page is revisited or the publisher retries.
DELETE {{base}}/api/v1/me/apps/github.com/fixture-org/never-indexed
Authorization: Bearer {{chief}}
HTTP 404

DELETE {{base}}/api/v1/me/apps/github.com/fixture-org/curated
Authorization: Bearer {{chief}}
HTTP 204

GET {{base}}/api/v1/me/apps?q=fixture-org/curated
Authorization: Bearer {{chief}}
HTTP 200
[Asserts]
jsonpath "$.admin" == true
jsonpath "$.gizlets" count == 0

GET {{base}}/api/v1/gizlets/github.com/fixture-org/curated
HTTP 404

GET {{fixture}}/token?repo=fixture-org/curated&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
deleted_publisher: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{deleted_publisher}}
{}
HTTP 404

DELETE {{base}}/api/v1/me/apps/github.com/fixture-org/curated
Authorization: Bearer {{chief}}
HTTP 204

# The admin makes the curator a blog editor too, and takes the curator role away.
PUT {{base}}/api/v1/me/staff/members/{{curator_id}}/roles/editor
Authorization: Bearer {{chief}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 2

PUT {{base}}/api/v1/me/staff/members/{{curator_id}}/roles/admin
Authorization: Bearer {{chief}}
HTTP 400

DELETE {{base}}/api/v1/me/staff/members/{{curator_id}}/roles/curator
Authorization: Bearer {{chief}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 1
jsonpath "$.user.roles[0]" == "editor"

GET {{base}}/api/v1/me/apps
Authorization: Bearer {{curator}}
HTTP 403

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{curator}}
HTTP 200

# Admins' own roles are the operators'.
DELETE {{base}}/api/v1/me/staff/members/{{chief_id}}/roles/curator
Authorization: Bearer {{chief}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "is_admin"

DELETE {{base}}/api/v1/admin/users/{{chief_id}}/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 0
