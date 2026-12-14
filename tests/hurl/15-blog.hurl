# The blog: the first admin is made with the admin token, admins make editors on /account, editors
# write drafts and publish them, and readers see exactly what was published, at once.

# --- Two accounts: the blog's admin and an editor-to-be ------------------------------------------

# Better Auth allows 3 sign-ups from one address within 10 s of the last one: wait out the window
# earlier files leave, so these two and the device simulation's after them fit in one.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email": "boss-{{run}}@example.com", "password": "correct horse battery", "name": "Boss"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=boss-{{run}}@example.com
HTTP 200
[Captures]
boss_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{boss_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
boss: header "set-auth-token"

GET {{base}}/api/v1/me
Authorization: Bearer {{boss}}
HTTP 200
[Captures]
boss_id: jsonpath "$.user.id"
[Asserts]
jsonpath "$.user.roles" count == 0

POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
{"email": "writer-{{run}}@example.com", "password": "correct horse battery", "name": "Writer"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=writer-{{run}}@example.com
HTTP 200
[Captures]
writer_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{writer_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
writer: header "set-auth-token"

GET {{base}}/api/v1/me
Authorization: Bearer {{writer}}
HTTP 200
[Captures]
writer_id: jsonpath "$.user.id"

# --- Without a role: no blog tabs, no blog API ----------------------------------------------------

GET {{base}}/api/v1/me/blog/posts
HTTP 401

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{boss}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_blog_editor"

GET {{base}}/account?lang=en
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
xpath "count(//*[contains(@class,'acct-tabs')]//*[@role='tab'])" == 6
xpath "count(//*[@id='tab-blog'])" == 0
xpath "count(//*[@id='blog-admin'])" == 0

# A user cannot give themselves a role through Better Auth.
POST {{base}}/api/v1/auth/update-user
Origin: {{site}}
Authorization: Bearer {{boss}}
{"blogRole": "admin", "roles": ["admin"], "role": "admin"}

GET {{base}}/api/v1/me
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 0

# --- The first admin, by user id with the admin token (scripts/role.sh) ----------------------

PUT {{base}}/api/v1/admin/users/{{boss_id}}/roles/admin
HTTP 401

PUT {{base}}/api/v1/admin/users/{{boss_id}}/roles/admin
Authorization: Bearer {{boss}}
HTTP 401

PUT {{base}}/api/v1/admin/users/{{boss_id}}/roles/owner
Authorization: Bearer {{admin_token}}
HTTP 400

PUT {{base}}/api/v1/admin/users/no-such-user/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 404

# By id only: an email names no one here.
PUT {{base}}/api/v1/admin/users/boss-{{run}}@example.com/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 404

PUT {{base}}/api/v1/admin/users/{{boss_id}}/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 200
[Asserts]
jsonpath "$.user.user_id" == "{{boss_id}}"
jsonpath "$.user.email" == "boss-{{run}}@example.com"
jsonpath "$.user.roles[0]" == "admin"

GET {{base}}/api/v1/me
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.user.roles[0]" == "admin"

# An admin's account has every staff tab: Blog editor, Apps and Users.
GET {{base}}/account?lang=zh-CN
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
xpath "count(//*[contains(@class,'acct-tabs')]//*[@role='tab'])" == 9
xpath "string(//a[@id='tab-blog'])" == "Blog 编辑"
xpath "string(//a[@id='tab-users'])" == "用户管理"
xpath "count(//section[@id='panel-blog']//form[@id='blog-editor'])" == 1
xpath "count(//section[@id='panel-users']//form[@id='staff-find'])" == 1
xpath "string(//ul[@id='staff-members']/@data-me)" == "{{boss_id}}"
xpath "string(//a[@id='tab-apps'])" == "应用管理"
xpath "string(//main/@data-view)" == "account"

# --- Users: the admin finds an account by email and makes it an editor -----------------------------

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.members" count == 1
jsonpath "$.members[0].user_id" == "{{boss_id}}"
jsonpath "$.members[0].roles[0]" == "admin"

GET {{base}}/api/v1/me/staff/users?email=nobody-{{run}}@example.com
Authorization: Bearer {{boss}}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "no_user"

GET {{base}}/api/v1/me/staff/users?email=WRITER-{{run}}@example.com
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.user.user_id" == "{{writer_id}}"
jsonpath "$.user.name" == "Writer"
jsonpath "$.user.roles" count == 0

PUT {{base}}/api/v1/me/staff/members/{{writer_id}}/roles/admin
Authorization: Bearer {{boss}}
HTTP 400

PUT {{base}}/api/v1/me/staff/members/no-such-user/roles/editor
Authorization: Bearer {{boss}}
HTTP 404

PUT {{base}}/api/v1/me/staff/members/{{writer_id}}/roles/editor
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 1
jsonpath "$.user.roles[0]" == "editor"

# Admins' own roles are the operators' to manage, not other admins'.
DELETE {{base}}/api/v1/me/staff/members/{{boss_id}}/roles/editor
Authorization: Bearer {{boss}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "is_admin"

GET {{base}}/api/v1/me
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
jsonpath "$.user.roles[0]" == "editor"

# An editor has the Blog editor tab, not Users, and cannot manage editors.
GET {{base}}/account?lang=en
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
xpath "count(//*[contains(@class,'acct-tabs')]//*[@role='tab'])" == 7
xpath "string(//a[@id='tab-blog'])" == "Blog editor"
xpath "count(//*[@id='tab-users'])" == 0
xpath "count(//*[@id='tab-apps'])" == 0
xpath "count(//*[@id='staff-find'])" == 0

GET {{base}}/api/v1/me/staff/members
Authorization: Bearer {{writer}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_admin"

PUT {{base}}/api/v1/me/staff/members/{{boss_id}}/roles/editor
Authorization: Bearer {{writer}}
HTTP 403

# --- Posts: drafts until published ----------------------------------------------------------------

POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
Content-Type: text/plain
`{"slug": "hello-{{run}}", "title": "Hello"}`
HTTP 400

POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "Hello World", "title": "Hello"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_slug"
jsonpath "$.error.field" == "slug"

POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "hello-{{run}}", "title": " "}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "no_title"

# Every post is in one of the blog's four sections: a new one names it.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "hello-{{run}}", "title": "Hello, handhelds"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "no_category"
jsonpath "$.error.field" == "category"

POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "hello-{{run}}", "title": "Hello, handhelds", "category": "Guides"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_value"
jsonpath "$.error.field" == "category"

# A section's name is its page's address, never a post's.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "agents", "title": "Agents", "category": "agents"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_slug"

POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "hello-{{run}}", "title": "Hello, handhelds", "category": "news", "summary": "The first post.", "body": "# Why\n\nGizlet runs **native** games.\n\n<script>alert(1)</script>"}
HTTP 201
[Captures]
post: jsonpath "$.id"
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.slug" == "hello-{{run}}"
jsonpath "$.category" == "news"
jsonpath "$.state" == "draft"
jsonpath "$.revision" == 1
jsonpath "$.url" == null
jsonpath "$.published_at" == null

POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{boss}}
{"slug": "hello-{{run}}", "title": "Another", "category": "users"}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "slug_taken"

GET {{base}}/blog/hello-{{run}}
HTTP 404

GET {{base}}/blog?lang=en
HTTP 200
[Asserts]
body not contains "Hello, handhelds"
xpath "string(//header//a[@href='/blog'])" == "Blog"
xpath "string(//header//a[@href='/blog']/@aria-current)" == "page"

# The preview is the blog's own rendering.
POST {{base}}/api/v1/me/blog/preview
Authorization: Bearer {{writer}}
{"body": "![a](https://x.test/a.png) <b>x</b>"}
HTTP 200
[Asserts]
jsonpath "$.html" == "<p><img src=\"https://x.test/a.png\" alt=\"a\" loading=\"lazy\" decoding=\"async\"> &#60;b&#62;x&#60;/b&#62;</p>"

POST {{base}}/api/v1/me/blog/posts/{{post}}/publish
Authorization: Bearer {{writer}}
Content-Type: text/plain
`{}`
HTTP 400

# Publishing names the draft revision its editor saw.
POST {{base}}/api/v1/me/blog/posts/{{post}}/publish
Authorization: Bearer {{writer}}
{}
HTTP 400

POST {{base}}/api/v1/me/blog/posts/{{post}}/publish
Authorization: Bearer {{writer}}
{"revision": 1}
HTTP 200
[Captures]
published_at: jsonpath "$.published_at"
[Asserts]
jsonpath "$.state" == "published"
jsonpath "$.url" == "{{site}}/blog/hello-{{run}}"
jsonpath "$.published_at" isIsoDate

# Readers see it at once.
GET {{base}}/blog/hello-{{run}}?lang=en
HTTP 200
[Asserts]
xpath "string(//title)" == "Hello, handhelds · Gizlet"
xpath "string(//meta[@name='description']/@content)" == "The first post."
xpath "string(//article//h1)" == "Hello, handhelds"
xpath "string(//div[contains(@class, 'blog-body')]/h2)" == "Why"
xpath "string(//div[contains(@class, 'blog-body')]/h2/@id)" == "why"
xpath "count(//nav[@class='blog-toc'])" == 0
xpath "string(//div[contains(@class, 'blog-body')]//strong)" == "native"
xpath "count(//div[contains(@class, 'blog-body')]//script)" == 0
xpath "string(//link[@type='application/rss+xml']/@href)" == "/blog/feed.xml?category=news"
xpath "string(//link[@type='text/markdown']/@href)" == "/blog/hello-{{run}}.md"
xpath "string(//a[@class='blog-back']/@href)" == "/blog/news"
xpath "normalize-space(//a[@class='blog-back'])" == "News & releases"
xpath "string(//a[@class='blog-md']/@href)" == "/blog/hello-{{run}}.md"
body contains "&#60;script&#62;alert(1)&#60;/script&#62;"

# The browser asks for the same page as data, and renders it with the same view.
GET {{base}}/_data/en/blog/hello-{{run}}
HTTP 200
[Asserts]
jsonpath "$.view" == "post"
jsonpath "$.data.title" == "Hello, handhelds"
jsonpath "$.data.html" contains "<strong>native</strong>"
jsonpath "$.data.html" not contains "<script>"

# The overview: the posts the editors pin, in their order, then the newest of the others. Migration
# 0041 pins the install and handhelds guides here (the first-Gizlet guide is only on gizlet.io).
GET {{base}}/_data/en/blog
HTTP 200
[Asserts]
jsonpath "$.view" == "blog"
jsonpath "$.data.featured[0].slug" == "flash-gizlet-os-r36s"
jsonpath "$.data.featured[1].slug" == "handhelds"
jsonpath "$.data.latest[0].slug" == "hello-{{run}}"
jsonpath "$.data.latest[*].slug" not contains "handhelds"

# Editors see the pins with every post, and set them in a new order at once.
GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
HTTP 200
[Captures]
install_id: jsonpath "$.posts[?(@.slug == 'flash-gizlet-os-r36s')].id"
handhelds_id: jsonpath "$.posts[?(@.slug == 'handhelds')].id"
[Asserts]
jsonpath "$.featured" count == 2

GET {{base}}/account?lang=en
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
xpath "count(//ol[@id='blog-pins'])" == 1

PUT {{base}}/api/v1/me/blog/featured
{"featured": [{{post}}]}
HTTP 401

PUT {{base}}/api/v1/me/blog/featured
Authorization: Bearer {{writer}}
Content-Type: text/plain
`{"featured": []}`
HTTP 400

PUT {{base}}/api/v1/me/blog/featured
Authorization: Bearer {{writer}}
{"featured": [{{post}}, {{post}}]}
HTTP 400
[Asserts]
jsonpath "$.error.field" == "featured"

PUT {{base}}/api/v1/me/blog/featured
Authorization: Bearer {{writer}}
{"featured": ["{{post}}"]}
HTTP 400

PUT {{base}}/api/v1/me/blog/featured
Authorization: Bearer {{writer}}
{"featured": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "too_long"

# A post that is gone is left out.
PUT {{base}}/api/v1/me/blog/featured
Authorization: Bearer {{writer}}
{"featured": [{{post}}, {{handhelds_id}}, 999999999]}
HTTP 200
[Asserts]
jsonpath "$.featured" count == 2
jsonpath "$.featured[0]" == {{post}}
jsonpath "$.featured[1]" == {{handhelds_id}}

GET {{base}}/blog?lang=en
HTTP 200
[Asserts]
xpath "string(//title)" == "Blog · Gizlet"
xpath "string(//nav[@class='blog-tabs']/a[@aria-current='page']/@href)" == "/blog"
xpath "count(//nav[@class='blog-tabs']/a)" == 6
xpath "string(//nav[@class='blog-tabs']/a[2]/@href)" == "/blog/map"
xpath "count(//article[contains(@class, 'blog-pick')])" == 2
# The first pinned, large, in its section's colour: its title, summary and section.
xpath "string((//article[contains(@class, 'blog-pick')])[1]/@class)" == "blog-pick cat-news lead"
xpath "string((//article[contains(@class, 'blog-pick')])[1]//h3/a/@href)" == "/blog/hello-{{run}}"
xpath "string((//article[contains(@class, 'blog-pick')])[1]//h3/a)" == "Hello, handhelds"
xpath "string((//article[contains(@class, 'blog-pick')])[1]//p[@class='blog-summary'])" == "The first post."
xpath "string((//article[contains(@class, 'blog-pick')])[1]/a[@class='blog-cat']/@href)" == "/blog/news"
xpath "string((//article[contains(@class, 'blog-pick')])[2]//h3/a/@href)" == "/blog/handhelds"
# The newest of the rest, the guide to publishing from a computer among them now, and not the pinned ones.
xpath "count(//ol[@class='blog-latest']//a[@href='/blog/hello-{{run}}'])" == 0
xpath "count(//ol[@class='blog-latest']//a[@href='/blog/agent-local-publish'])" == 1
xpath "string(//link[@type='application/rss+xml']/@href)" == "/blog/feed.xml"

# The map, a tab of its own: the sections in order, the news with its newest posts, each guide with
# the groups of posts it leads with (BLOG_MAP), and how many posts each has.
GET {{base}}/_data/en/blog/map
HTTP 200
[Asserts]
jsonpath "$.view" == "blog-map"
jsonpath "$.data.sections" count == 4
jsonpath "$.data.sections[0].category" == "news"
jsonpath "$.data.sections[1].category" == "users"
jsonpath "$.data.sections[2].category" == "developers"
jsonpath "$.data.sections[3].category" == "agents"
jsonpath "$.data.sections[0].posts[0].slug" == "hello-{{run}}"
jsonpath "$.data.sections[0].groups" count == 0
jsonpath "$.data.sections[0].count" >= 1
jsonpath "$.data.sections[1].groups[0].group" == "desktop"
jsonpath "$.data.sections[1].groups[1].group" == "website"
jsonpath "$.data.sections[1].groups[1].posts[0].slug" == "device-sign-in"
jsonpath "$.data.sections[1].posts" count == 0

GET {{base}}/blog/map?lang=en
HTTP 200
[Asserts]
xpath "string(//title)" == "Map · Blog · Gizlet"
xpath "string(//h1)" == "Map"
xpath "string(//nav[@class='blog-tabs']/a[@aria-current='page']/@href)" == "/blog/map"
xpath "count(//div[@class='bmap']/section[contains(@class, 'bmap-branch')])" == 4
xpath "count(//div[@class='bmap-hub' and @aria-hidden='true'])" == 1
# The newest news by its title; a guide's posts by their labels on the map, in its groups.
xpath "string((//section[contains(@class, 'cat-news')]//li[@class='bmap-leaf'])[1]/a/@href)" == "/blog/hello-{{run}}"
xpath "string((//section[contains(@class, 'cat-news')]//li[@class='bmap-leaf'])[1]/a)" == "Hello, handhelds"
xpath "string(//section[contains(@class, 'cat-users')]//li[@class='bmap-group'][2]/h3)" == "Website"
xpath "string(//section[contains(@class, 'cat-users')]//li[@class='bmap-group'][2]//a[@href='/blog/device-sign-in'])" == "Device sign-in"
xpath "string(//section[contains(@class, 'cat-users')]//li[contains(@class, 'bmap-all')]/a/@href)" == "/blog/users"
xpath "count(//section[contains(@class, 'cat-agents')]//a[@href='/blog/agent-user-api'])" == 1
xpath "string(//link[@type='application/rss+xml']/@href)" == "/blog/feed.xml"

GET {{base}}/blog/agents?lang=en
HTTP 200
[Asserts]
xpath "count(//li[@class='blog-item']//h2/a[@href='/blog/agent-user-api'])" == 1

GET {{base}}/blog/agent-user-api?lang=en
HTTP 200
[Asserts]
xpath "string(//article//h1)" == "Gizlet user API reference"
xpath "count(//div[contains(@class, 'blog-body')]//a[@href='/account#security'])" == 1

GET {{base}}/blog/agent-user-api.md?lang=zh-CN
HTTP 200
[Asserts]
header "content-type" == "text/markdown; charset=utf-8"
body contains "\ncategory: agents\n"
body contains "\nlanguage: zh-CN\n"
body contains "Authorization: Bearer $GIZLET_API_KEY"

# No post takes the map's address.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "map", "title": "Map", "category": "news"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_slug"

# The news section: its posts as a timeline, with its own feed.
GET {{base}}/blog/news?lang=en
HTTP 200
[Asserts]
xpath "string(//title)" == "News & releases · Blog · Gizlet"
xpath "string(//nav[@class='blog-tabs']/a[@aria-current='page']/@href)" == "/blog/news"
xpath "string(//ol[contains(@class, 'timeline')]/li[1]//h2/a/@href)" == "/blog/hello-{{run}}"
xpath "string(//link[@type='application/rss+xml']/@href)" == "/blog/feed.xml?category=news"

GET {{base}}/_data/en/blog/news
HTTP 200
[Asserts]
jsonpath "$.view" == "blog-section"
jsonpath "$.data.category" == "news"
jsonpath "$.data.posts[0].slug" == "hello-{{run}}"
jsonpath "$.data.page" == 1

GET {{base}}/_data/en/blog/users
HTTP 200
[Asserts]
jsonpath "$.data.category" == "users"
body not contains "hello-{{run}}"

# The filter before the sections leads to the section's page, keeping the tag and the page.
GET {{base}}/blog?category=news&tag=launch&page=2
HTTP 301
Location: /blog/news?tag=launch&page=2

GET {{base}}/blog?category=Guides
HTTP 301
Location: /blog

GET {{base}}/_data/en/blog?category=agents
HTTP 200
[Asserts]
jsonpath "$.redirect" == "/blog/agents"

# All posts, or a section's.
GET {{base}}/blog/feed.xml
HTTP 200
[Asserts]
header "content-type" startsWith "application/rss+xml"
xpath "string(//item[1]/title)" == "Hello, handhelds"
xpath "string(//item[1]/link)" == "{{site}}/blog/hello-{{run}}"
xpath "string(//item[1]/category)" == "news"

GET {{base}}/blog/feed.xml?category=news
HTTP 200
[Asserts]
xpath "string(//channel/title)" == "Gizlet blog · News & releases"
xpath "string(//item[1]/title)" == "Hello, handhelds"
xpath "count(//item[category != 'news'])" == 0

GET {{base}}/blog/feed.xml?category=users
HTTP 200
[Asserts]
body not contains "hello-{{run}}"

GET {{base}}/blog/feed.xml?category=Guides
HTTP 404

# The post as Markdown, for agents: front matter, then the body as written.
GET {{base}}/blog/hello-{{run}}.md?lang=en
HTTP 200
[Asserts]
header "content-type" == "text/markdown; charset=utf-8"
header "link" == "<{{site}}/blog/hello-{{run}}>; rel=\"canonical\""
body startsWith "---\ntitle: \"Hello, handhelds\"\nsummary: \"The first post.\"\ncategory: news\ntags: []\nlanguage: en\n"
body contains "url: {{site}}/blog/hello-{{run}}\n---\n\n# Why\n\nGizlet runs **native** games."
body contains "<script>alert(1)</script>"

GET {{base}}/blog/nowhere-{{run}}.md
HTTP 404
[Asserts]
header "content-type" == "text/markdown; charset=utf-8"

# An address that only starts with a section's name is a post's, not the section's.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "news-roundup-{{run}}", "title": "A roundup", "category": "users"}
HTTP 201
[Captures]
roundup: jsonpath "$.id"

POST {{base}}/api/v1/me/blog/posts/{{roundup}}/publish
Authorization: Bearer {{writer}}
{"revision": 1}
HTTP 200

GET {{base}}/_data/en/blog/news-roundup-{{run}}
HTTP 200
[Asserts]
jsonpath "$.view" == "post"
jsonpath "$.data.slug" == "news-roundup-{{run}}"

GET {{base}}/blog/news-roundup-{{run}}.md
HTTP 200
[Asserts]
header "content-type" == "text/markdown; charset=utf-8"

GET {{base}}/blog/newsletter-{{run}}
HTTP 404

GET {{base}}/blog/news-from-nowhere-{{run}}.md
HTTP 404

GET {{base}}/blog/our-users-{{run}}
HTTP 404

DELETE {{base}}/api/v1/me/blog/posts/{{roundup}}
Authorization: Bearer {{writer}}
HTTP 204

# Every post for agents, by section, linking to its Markdown.
GET {{base}}/llms.txt
HTTP 200
[Asserts]
header "content-type" == "text/plain; charset=utf-8"
body startsWith "# Gizlet\n"
body contains "## For agents"
body contains "## News & releases"
body contains "- [Hello, handhelds]({{site}}/blog/hello-{{run}}.md): The first post."
body contains "({{site}}/blog/gizlet-os.md)"
body contains "[Gizlet user API reference]({{site}}/blog/agent-user-api.md)"

# --- Images and the contents list ------------------------------------------------------------------

# An image is uploaded as its bytes, made WebP and kept under its hash.
POST {{base}}/api/v1/me/blog/images
Authorization: Bearer {{writer}}
Content-Type: image/png
file,fixtures/repos/rocket-snail/store/icon.png;
HTTP 201
[Captures]
image: jsonpath "$.path"
[Asserts]
jsonpath "$.path" matches "^/assets/blog/images/[a-f0-9]{32}\\.webp$"
jsonpath "$.type" == "image/webp"

POST {{base}}/api/v1/me/blog/images
Authorization: Bearer {{writer}}
Content-Type: image/png
file,fixtures/repos/rocket-snail/store/icon.png;
HTTP 201
[Asserts]
jsonpath "$.path" == "{{image}}"

GET {{base}}{{image}}
HTTP 200
[Asserts]
header "content-type" == "image/webp"
header "cache-control" contains "immutable"
header "x-content-type-options" == "nosniff"
bytes startsWith hex,52494646;

GET {{base}}/assets/blog/images/00000000000000000000000000000000.webp
HTTP 404

GET {{base}}/assets/blog/images/icon.svg
HTTP 404

# Only image bytes, and only images.
POST {{base}}/api/v1/me/blog/images
Authorization: Bearer {{writer}}
Content-Type: image/png
```
not an image
```
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_image"

POST {{base}}/api/v1/me/blog/images
Authorization: Bearer {{writer}}
{"body": "x"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_request"

POST {{base}}/api/v1/me/blog/images
Content-Type: image/png
file,fixtures/repos/rocket-snail/store/icon.png;
HTTP 401

# A post with headings lists them beside it; an image alone on its line is a captioned figure.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "guide-{{run}}", "title": "A guide", "category": "users", "tags": ["install-{{run}}"], "body": "## Install\n\n![The home screen]({{image}} \"Home, after the first start\")\n\n### Wi-Fi\n\nText.\n\n## Play\n\nMore."}
HTTP 201
[Captures]
guide: jsonpath "$.id"

POST {{base}}/api/v1/me/blog/posts/{{guide}}/publish
Authorization: Bearer {{writer}}
{"revision": 1}
HTTP 200

GET {{base}}/blog/guide-{{run}}?lang=en
HTTP 200
[Asserts]
xpath "string(//nav[@class='blog-toc']/h2)" == "On this page"
xpath "count(//nav[@class='blog-toc']//a)" == 3
xpath "string(//nav[@class='blog-toc']/ol/li[1]/a/@href)" == "#install"
xpath "string(//nav[@class='blog-toc']/ol/li[1]/ol/li[1]/a/@href)" == "#wi-fi"
xpath "string(//nav[@class='blog-toc']/ol/li[2]/a)" == "Play"
xpath "string(//div[contains(@class, 'blog-body')]/h4/@id)" == "wi-fi"
xpath "string(//figure/img/@src)" == "{{image}}"
xpath "string(//figure/figcaption)" == "Home, after the first start"

GET {{base}}/_data/en/blog/guide-{{run}}
HTTP 200
[Asserts]
jsonpath "$.data.headings" count == 3
jsonpath "$.data.headings[1].id" == "wi-fi"
jsonpath "$.data.headings[1].level" == 4

# The feed links the image from the site, and so does the Markdown.
GET {{base}}/blog/feed.xml
HTTP 200
[Asserts]
body contains "src=&#34;{{site}}{{image}}&#34;"

GET {{base}}/blog/guide-{{run}}.md
HTTP 200
[Asserts]
body contains "![The home screen]({{site}}{{image}} \"Home, after the first start\")"
body contains "tags: [\"install-{{run}}\"]"

# Blocks beyond text (src/markdown.ts): a callout titled in the post's language, steps with a menu
# path and buttons, a table, a labelled code block, and another post's card in the page's language.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "blocks-{{run}}", "title": "写法", "category": "users", "source_locale": "zh-CN", "body": "> [!WARNING]\n> 先收好 **TF1** 卡。\n\n1. 打开**设置 → Gizlet 账号**。\n2. 按 [[A]] 确认。\n\n| 字段 | 规则 |\n| --- | ---: |\n| `id` | 不能改 |\n\n```toml gizlet.toml\nid = 1\n```\n\n[支持的掌机](/blog/handhelds)\n\n[没有这篇](/blog/nowhere-{{run}})\n\n> [!AI]- AI 做了这些\n> 改了 `id`。"}
HTTP 201
[Captures]
blocks: jsonpath "$.id"

# The editor's preview is the same rendering, titled in the edition's language.
POST {{base}}/api/v1/me/blog/preview
Authorization: Bearer {{writer}}
{"body": "> [!TIP]\n> x\n\n[支持的掌机](/blog/handhelds)", "locale": "ja"}
HTTP 200
[Asserts]
jsonpath "$.html" contains "ヒント</p>"
jsonpath "$.html" contains "<p class=\"post-card\"><a href=\"/blog/handhelds\">"
jsonpath "$.html" contains "ユーザー向け"

POST {{base}}/api/v1/me/blog/preview
Authorization: Bearer {{writer}}
{"body": "> [!TIP]\n> x", "locale": "fr"}
HTTP 200
[Asserts]
jsonpath "$.html" contains "Tip</p>"

# A `-` after the kind folds a callout, closed until opened; the text after it is its title, else the
# kind's own in the edition's language. AI is a kind.
POST {{base}}/api/v1/me/blog/preview
Authorization: Bearer {{writer}}
{"body": "> [!AI]- AI 做了这些（你不用管）\n> 改了 **gizlet.toml**。\n\n> [!ai]-\n> x\n\n> [!NOTE] <b>Hi</b>\n> y", "locale": "zh-CN"}
HTTP 200
[Asserts]
jsonpath "$.html" == "<details class=\"callout callout-ai\"><summary class=\"callout-title\"><span class=\"ph-icon ph-robot\" aria-hidden=\"true\"></span>AI 做了这些（你不用管）</summary><p>改了 <strong>gizlet.toml</strong>。</p></details>\n<details class=\"callout callout-ai\"><summary class=\"callout-title\"><span class=\"ph-icon ph-robot\" aria-hidden=\"true\"></span>AI 做的事</summary><p>x</p></details>\n<aside class=\"callout callout-note\"><p class=\"callout-title\"><span class=\"ph-icon ph-info\" aria-hidden=\"true\"></span>&#60;b&#62;Hi&#60;/b&#62;</p><p>y</p></aside>"

POST {{base}}/api/v1/me/blog/preview
Authorization: Bearer {{writer}}
{"body": "> [!AI]-\n> x", "locale": "en"}
HTTP 200
[Asserts]
jsonpath "$.html" contains "Done by AI</summary>"

# YOU is what a person says to an AI, titled in the edition's language without its own title.
POST {{base}}/api/v1/me/blog/preview
Authorization: Bearer {{writer}}
{"body": "> [!YOU]\n> 可以，开工吧。\n\n> [!YOU] Paste this\n> Read the page.", "locale": "zh-CN"}
HTTP 200
[Asserts]
jsonpath "$.html" == "<aside class=\"callout callout-you\"><p class=\"callout-title\"><span class=\"ph-icon ph-chat-circle\" aria-hidden=\"true\"></span>你对 AI 说</p><p>可以，开工吧。</p></aside>\n<aside class=\"callout callout-you\"><p class=\"callout-title\"><span class=\"ph-icon ph-chat-circle\" aria-hidden=\"true\"></span>Paste this</p><p>Read the page.</p></aside>"

POST {{base}}/api/v1/me/blog/posts/{{blocks}}/publish
Authorization: Bearer {{writer}}
{"revision": 1}
HTTP 200

GET {{base}}/blog/blocks-{{run}}?lang=en
HTTP 200
[Asserts]
xpath "string(//article/@class)" contains "cat-users"
xpath "normalize-space(//aside[@class='callout callout-warning']/p[@class='callout-title'])" == "注意"
xpath "string(//aside[@class='callout callout-warning']/p[2]/strong)" == "TF1"
xpath "count(//div[contains(@class, 'blog-body')]/ol/li)" == 2
xpath "count(//ol/li[1]/span[@class='menu-path']/strong)" == 2
xpath "string(//ol/li[2]/kbd[@class='key key-face'])" == "A"
xpath "string(//div[@class='table-wrap']//th[2]/@class)" == "align-right"
xpath "string(//div[@class='table-wrap']//td[1]/code)" == "id"
xpath "string(//pre/@data-label)" == "gizlet.toml"
# The card names the linked post and its section in the page's language; a post that is not there stays a link.
xpath "string(//p[@class='post-card']/a/@href)" == "/blog/handhelds"
xpath "normalize-space(//p[@class='post-card']//span[@class='post-card-section'])" == "For users"
xpath "string(//p[@class='post-card']//span[@class='post-card-title'])" contains "Gizlet OS"
xpath "count(//p[@class='post-card'])" == 1
xpath "string(//a[@href='/blog/nowhere-{{run}}'])" == "没有这篇"
# The folded callout is closed: its title shows, its text waits inside.
xpath "normalize-space(//details[@class='callout callout-ai']/summary[@class='callout-title'])" == "AI 做了这些"
xpath "string(//details[@class='callout callout-ai']/p/code)" == "id"
xpath "count(//details[@class='callout callout-ai'][@open])" == 0

# For agents and feeds it stays the Markdown its editor wrote.
GET {{base}}/blog/blocks-{{run}}.md
HTTP 200
[Asserts]
body contains "> [!WARNING]\n> 先收好 **TF1** 卡。\n\n1. 打开**设置 → Gizlet 账号**。\n2. 按 [[A]] 确认。\n\n| 字段 | 规则 |\n| --- | ---: |"
body contains "```toml gizlet.toml\nid = 1\n```"
body contains "\n> [!AI]- AI 做了这些\n> 改了 `id`。\n"
body not contains "<details"

GET {{base}}/blog/feed.xml?category=users
HTTP 200
[Asserts]
body contains "callout-warning"
body contains "&#60;details class=&#34;callout callout-ai&#34;&#62;&#60;summary class=&#34;callout-title&#34;&#62;"
body not contains "&lt;script"

DELETE {{base}}/api/v1/me/blog/posts/{{blocks}}
Authorization: Bearer {{writer}}
HTTP 204

# A post's reading time, and the posts before and after it in its section: the map's order first
# (BLOG_MAP), then the others from the oldest, so the newest guide comes last.
GET {{base}}/_data/en/blog/device-sign-in
HTTP 200
[Asserts]
jsonpath "$.data.minutes" >= 1
jsonpath "$.data.previous.slug" == "desktop-launcher"
jsonpath "$.data.next.slug" == "openrouter"
jsonpath "$.data.count" >= 8

GET {{base}}/_data/en/blog/flash-gizlet-os-r36s
HTTP 200
[Asserts]
jsonpath "$.data.previous" == null
jsonpath "$.data.next.slug" == "desktop-launcher"

GET {{base}}/_data/en/blog/guide-{{run}}
HTTP 200
[Asserts]
jsonpath "$.data.next" == null
jsonpath "$.data.previous.slug" exists

GET {{base}}/blog/device-sign-in?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//header[@class='blog-post-head']//span[@class='blog-date'])" contains "分钟"
xpath "string(//nav[@class='blog-next']/h2)" == "继续阅读"
xpath "string(//a[@class='blog-next-prev']/@href)" == "/blog/desktop-launcher"
xpath "string(//a[@class='blog-next-next']/@href)" == "/blog/openrouter"
xpath "string(//nav[@class='blog-next']/p/a[2]/@href)" == "/blog/map"

GET {{base}}/blog/flash-gizlet-os-r36s?lang=en
HTTP 200
[Asserts]
xpath "count(//a[@class='blog-next-prev'])" == 0
xpath "string(//a[@class='blog-next-next']/@href)" == "/blog/desktop-launcher"

# Its section's tags narrow the section down; one tag alone lists it from every section.
GET {{base}}/blog/users?tag=install-{{run}}&lang=en
HTTP 200
[Asserts]
xpath "string(//nav[@class='blog-tags']/a[@aria-current='true'])" == "#install-{{run}}"
xpath "string(//nav[@class='blog-tags']/a[@aria-current='true']/@href)" == "/blog/users"
xpath "count(//li[@class='blog-item'])" == 1
xpath "string(//li[@class='blog-item']//h2/a/@href)" == "/blog/guide-{{run}}"

# No news has the tag: it is still there, to let go of.
GET {{base}}/blog/news?tag=install-{{run}}&lang=en
HTTP 200
[Asserts]
xpath "count(//li[@class='blog-item'])" == 0
xpath "string(//nav[@class='blog-tags']/a[@aria-current='true'])" == "#install-{{run}}"
xpath "string(//nav[@class='blog-tags']/a[@aria-current='true']/@href)" == "/blog/news"

GET {{base}}/_data/en/blog?tag=install-{{run}}
HTTP 200
[Asserts]
jsonpath "$.view" == "blog-section"
jsonpath "$.data.category" == ""
jsonpath "$.data.posts[0].slug" == "guide-{{run}}"
jsonpath "$.data.posts[0].category" == "users"

DELETE {{base}}/api/v1/me/blog/posts/{{guide}}
Authorization: Bearer {{writer}}
HTTP 204

# A save names the revision it was made from.
PUT {{base}}/api/v1/me/blog/posts/{{post}}
Authorization: Bearer {{writer}}
{"slug": "hello-{{run}}", "title": "Hello again", "summary": "The first post.", "body": "Rewritten."}
HTTP 400

# A saved change stays a draft: readers keep the published copy.
PUT {{base}}/api/v1/me/blog/posts/{{post}}
Authorization: Bearer {{writer}}
{"slug": "hello-{{run}}", "title": "Hello again", "summary": "The first post.", "body": "Rewritten.", "revision": 1}
HTTP 200
[Asserts]
jsonpath "$.state" == "changed"
jsonpath "$.title" == "Hello again"
jsonpath "$.revision" == 2

# Another editor still at revision 1 can neither overwrite that save nor publish it unseen.
PUT {{base}}/api/v1/me/blog/posts/{{post}}
Authorization: Bearer {{boss}}
{"slug": "hello-{{run}}", "title": "Hello from an old tab", "revision": 1}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "stale"

POST {{base}}/api/v1/me/blog/posts/{{post}}/publish
Authorization: Bearer {{boss}}
{"revision": 1}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "stale"

PUT {{base}}/api/v1/me/blog/posts/987654321
Authorization: Bearer {{boss}}
{"slug": "nowhere-{{run}}", "title": "Nowhere", "revision": 1}
HTTP 404

GET {{base}}/blog/hello-{{run}}
HTTP 200
[Asserts]
xpath "string(//article//h1)" == "Hello, handhelds"

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.posts[0].id" == {{post}}
jsonpath "$.posts[0].state" == "changed"
jsonpath "$.posts[0].body" not exists

# Publishing the change shows it, and the post keeps its first date.
POST {{base}}/api/v1/me/blog/posts/{{post}}/publish
Authorization: Bearer {{boss}}
{"revision": 2}
HTTP 200
[Asserts]
jsonpath "$.state" == "published"
jsonpath "$.published_at" == "{{published_at}}"

GET {{base}}/blog/hello-{{run}}
HTTP 200
[Asserts]
xpath "string(//article//h1)" == "Hello again"

# Another post cannot take its address, published or drafted.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "second-{{run}}", "title": "Second", "category": "developers"}
HTTP 201
[Captures]
second: jsonpath "$.id"

PUT {{base}}/api/v1/me/blog/posts/{{second}}
Authorization: Bearer {{writer}}
{"slug": "hello-{{run}}", "title": "Second", "revision": 1}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "slug_taken"

# --- HTML posts and live blocks, in sandboxed frames ----------------------------------------------

# A post's format is Markdown or HTML, nothing else.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "dpad-{{run}}", "title": "D-pad", "category": "developers", "format": "mdx"}
HTTP 400
[Asserts]
jsonpath "$.error.code" == "bad_value"
jsonpath "$.error.field" == "format"

POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "dpad-{{run}}", "title": "D-pad", "summary": "Try the pad.", "category": "developers", "format": "html", "body": "<h2>Why four</h2><p>One pad, <a href=\"/blog/handhelds\">four ways</a>.</p><canvas id=\"c\"></canvas><script>document.body.append('drawn-' + 'by-script'); alert('x')</script>"}
HTTP 201
[Captures]
dpad: jsonpath "$.id"
[Asserts]
jsonpath "$.format" == "html"

# Unpublished, it has no frame.
GET {{base}}/blog-frame/en/dpad-{{run}}
HTTP 404

POST {{base}}/api/v1/me/blog/posts/{{dpad}}/publish
Authorization: Bearer {{writer}}
{"revision": 1}
HTTP 200

# The page holds a frame, never the post's HTML.
GET {{base}}/blog/dpad-{{run}}?lang=en
HTTP 200
[Asserts]
xpath "count(//iframe[@class='blog-frame'])" == 1
xpath "string(//iframe[@class='blog-frame']/@src)" == "/blog-frame/en/dpad-{{run}}"
xpath "string(//iframe[@class='blog-frame']/@title)" == "D-pad"
xpath "contains(//iframe[@class='blog-frame']/@sandbox, 'allow-scripts')" == true
xpath "contains(//iframe[@class='blog-frame']/@sandbox, 'allow-same-origin')" == false
xpath "count(//nav[@class='blog-toc'])" == 0
xpath "count(//article[contains(@class, 'blog-html')])" == 1
body not contains "drawn-"
body not contains "Why four"

GET {{base}}/blog-frame/en/dpad-{{run}}
HTTP 200
[Asserts]
header "content-type" == "text/html; charset=utf-8"
header "content-security-policy" startsWith "sandbox allow-scripts "
header "content-security-policy" not contains "allow-same-origin"
header "content-security-policy" contains "frame-ancestors "
header "content-security-policy" contains "form-action 'none'"
header "x-robots-tag" == "noindex"
header "cache-control" == "no-cache"
body startsWith "<!doctype html><html lang=\"en\">"
body contains "document.body.append('drawn-' + 'by-script')"
body contains "/static/blog-frame.js\"></script></body></html>"

# Another language falls back as the page does; an unknown one, a Markdown post or a block it lacks is not found.
GET {{base}}/blog-frame/ja/dpad-{{run}}
HTTP 200

GET {{base}}/blog-frame/fr/dpad-{{run}}
HTTP 404

GET {{base}}/blog-frame/en/dpad-{{run}}/1
HTTP 404

GET {{base}}/blog-frame/en/handhelds
HTTP 404

# For agents and feeds, its text: none of its code.
GET {{base}}/blog/dpad-{{run}}.md
HTTP 200
[Asserts]
body contains "format: html"
body contains "This post is interactive. Open {{site}}/blog/dpad-{{run}} to try it."
body contains "# Why four"
body contains "One pad, [four ways]({{site}}/blog/handhelds)."
body not contains "<script"
body not contains "drawn-"

GET {{base}}/blog/feed.xml?category=developers
HTTP 200
[Asserts]
body contains "Why four"
body not contains "drawn-"
body not contains "alert("

# A Markdown post's live blocks: frames, numbered; its .md keeps them as code.
POST {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
{"slug": "live-{{run}}", "title": "Live", "category": "developers", "body": "# Live\n\n```html live\n<p id=\"one\">first live</p>\n```\n\n```html\n<p>plain code</p>\n```\n\n```html live\n<p>second live</p>\n```"}
HTTP 201
[Captures]
live: jsonpath "$.id"

POST {{base}}/api/v1/me/blog/posts/{{live}}/publish
Authorization: Bearer {{writer}}
{"revision": 1}
HTTP 200

GET {{base}}/blog/live-{{run}}?lang=en
HTTP 200
[Asserts]
xpath "count(//div[contains(@class, 'blog-body')]//iframe[@class='blog-frame'])" == 2
xpath "string((//iframe[@class='blog-frame'])[1]/@src)" == "/blog-frame/en/live-{{run}}/1"
xpath "string((//iframe[@class='blog-frame'])[2]/@src)" == "/blog-frame/en/live-{{run}}/2"
xpath "count(//div[contains(@class, 'blog-body')]//pre)" == 1
body not contains "first live"

GET {{base}}/blog-frame/en/live-{{run}}/2
HTTP 200
[Asserts]
header "content-security-policy" startsWith "sandbox allow-scripts "
body contains "<p>second live</p>"

GET {{base}}/blog-frame/en/live-{{run}}/3
HTTP 404

GET {{base}}/blog-frame/en/live-{{run}}
HTTP 404

GET {{base}}/blog/live-{{run}}.md
HTTP 200
[Asserts]
body contains "```html live\n<p id=\"one\">first live</p>\n```"

# The editor's preview: live blocks as numbered preview frames.
POST {{base}}/api/v1/me/blog/preview
Authorization: Bearer {{writer}}
{"body": "```html live\n<p>x</p>\n```"}
HTTP 200
[Asserts]
jsonpath "$.html" contains "src=\"/blog-frame/preview\""
jsonpath "$.html" contains "data-live=\"1\""

GET {{base}}/blog-frame/preview
HTTP 200
[Asserts]
header "content-security-policy" startsWith "sandbox allow-scripts "
header "cache-control" == "no-store"
header "x-robots-tag" == "noindex"
body contains "data-preview="

POST {{base}}/blog-frame/preview
HTTP 405

# A sandboxed frame's scripts (Origin: null) change no account, whatever they carry.
POST {{base}}/api/v1/me/blog/posts
Origin: null
Authorization: Bearer {{writer}}
{"slug": "from-a-frame-{{run}}", "title": "From a frame", "category": "news"}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

GET {{base}}/api/v1/me/blog/posts
Origin: null
Authorization: Bearer {{writer}}
HTTP 200

DELETE {{base}}/api/v1/me/blog/posts/{{dpad}}
Authorization: Bearer {{writer}}
HTTP 204

DELETE {{base}}/api/v1/me/blog/posts/{{live}}
Authorization: Bearer {{writer}}
HTTP 204

# --- Helpful marks on published posts ------------------------------------------------------------

# Signed out: 401.
GET {{base}}/api/v1/me/blog/helpful
HTTP 401

GET {{base}}/api/v1/me/blog/helpful/hello-{{run}}
HTTP 401

PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
HTTP 401

DELETE {{base}}/api/v1/me/blog/helpful/hello-{{run}}
HTTP 401

# A sandboxed frame (Origin: null) cannot change helpful marks.
PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Origin: null
Authorization: Bearer {{boss}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "invalid_origin"

# Draft and nonexistent slugs return 404.
GET {{base}}/api/v1/me/blog/helpful/second-{{run}}
Authorization: Bearer {{boss}}
HTTP 404

PUT {{base}}/api/v1/me/blog/helpful/second-{{run}}
Authorization: Bearer {{boss}}
HTTP 404

GET {{base}}/api/v1/me/blog/helpful/no-such-post-{{run}}
Authorization: Bearer {{boss}}
HTTP 404

# Published post starts at 0.
GET {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.slug" == "hello-{{run}}"
jsonpath "$.helpful" == false
jsonpath "$.helpful_count" == 0

# Mark helpful; marking again is idempotent.
PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.slug" == "hello-{{run}}"
jsonpath "$.helpful" == true
jsonpath "$.helpful_count" == 1

PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.helpful" == true
jsonpath "$.helpful_count" == 1

# Second account increments to 2.
PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
jsonpath "$.helpful" == true
jsonpath "$.helpful_count" == 2

GET {{base}}/api/v1/me/blog/helpful
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.helpful" contains "hello-{{run}}"

# Both the rendered page, its JSON data, and the editor post list report helpful_count = 2.
GET {{base}}/_data/en/blog/hello-{{run}}
HTTP 200
[Asserts]
jsonpath "$.data.helpful_count" == 2

GET {{base}}/blog/hello-{{run}}?lang=en
HTTP 200
[Asserts]
xpath "string(//button[@data-helpful='hello-{{run}}']//span[@class='helpful-n'])" == "2"

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
jsonpath "$.posts[?(@.id=={{post}})].helpful_count" == 2

# Unmarking decrements to 1.
DELETE {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.slug" == "hello-{{run}}"
jsonpath "$.helpful" == false
jsonpath "$.helpful_count" == 1

# --- Withdrawing and deleting --------------------------------------------------------------------

POST {{base}}/api/v1/me/blog/posts/{{post}}/withdraw
Authorization: Bearer {{writer}}
{}
HTTP 200
[Asserts]
jsonpath "$.state" == "draft"
jsonpath "$.url" == null
jsonpath "$.title" == "Hello again"

GET {{base}}/blog/hello-{{run}}
HTTP 404

GET {{base}}/blog/hello-{{run}}.md
HTTP 404

# Once withdrawn, helpful endpoints return 404 and the slug drops from the reader's list.
GET {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{boss}}
HTTP 404

PUT {{base}}/api/v1/me/blog/helpful/hello-{{run}}
Authorization: Bearer {{boss}}
HTTP 404

GET {{base}}/api/v1/me/blog/helpful
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.helpful" not contains "hello-{{run}}"

# Still pinned, but readers no longer see it.
GET {{base}}/blog
HTTP 200
[Asserts]
body not contains "hello-{{run}}"
xpath "string((//article[contains(@class, 'blog-pick')])[1]//h3/a/@href)" == "/blog/handhelds"

PUT {{base}}/api/v1/me/blog/featured
Authorization: Bearer {{writer}}
{"featured": [{{install_id}}, {{handhelds_id}}]}
HTTP 200

DELETE {{base}}/api/v1/me/blog/posts/{{second}}
Authorization: Bearer {{writer}}
HTTP 204

GET {{base}}/api/v1/me/blog/posts/{{second}}
Authorization: Bearer {{writer}}
HTTP 404

# --- Revoking takes effect on the next request ----------------------------------------------------

DELETE {{base}}/api/v1/me/staff/members/{{writer_id}}/roles/editor
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 0

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{writer}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "not_blog_editor"

POST {{base}}/api/v1/me/blog/posts/{{post}}/publish
Authorization: Bearer {{writer}}
{"revision": 2}
HTTP 403

GET {{base}}/account
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
xpath "count(//*[@id='tab-blog'])" == 0

# Taking away a role it no longer has changes nothing.
DELETE {{base}}/api/v1/me/staff/members/{{writer_id}}/roles/editor
Authorization: Bearer {{boss}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 0

# The operators can take the admin role away too.
DELETE {{base}}/api/v1/admin/users/{{boss_id}}/roles/admin
Authorization: Bearer {{admin_token}}
HTTP 200
[Asserts]
jsonpath "$.user.roles" count == 0

GET {{base}}/api/v1/me/blog/posts
Authorization: Bearer {{boss}}
HTTP 403

POST {{base}}/api/v1/me/blog/images
Authorization: Bearer {{boss}}
Content-Type: image/png
file,fixtures/repos/rocket-snail/store/icon.png;
HTTP 403

# Any signed-in reader (with no staff role) can still mark a published post helpful and undo it.
PUT {{base}}/api/v1/me/blog/helpful/handhelds
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
jsonpath "$.slug" == "handhelds"
jsonpath "$.helpful" == true
jsonpath "$.helpful_count" == 1

DELETE {{base}}/api/v1/me/blog/helpful/handhelds
Authorization: Bearer {{writer}}
HTTP 200
[Asserts]
jsonpath "$.slug" == "handhelds"
jsonpath "$.helpful" == false
jsonpath "$.helpful_count" == 0

# --- Pages that are not there ---------------------------------------------------------------------

GET {{base}}/blog?page=0
HTTP 404

GET {{base}}/blog?page=9999
HTTP 404

GET {{base}}/blog/news?page=9999
HTTP 404

GET {{base}}/blog?tag=nothing-{{run}}&page=2
HTTP 404

GET {{base}}/blog/Not_A_Slug
HTTP 404

GET {{base}}/_data/en/blog/hello-{{run}}
HTTP 404
[Asserts]
jsonpath "$.view" == "message"
