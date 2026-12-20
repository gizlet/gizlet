# The blog's four sections (src/blog-page.ts), its Markdown for agents and /llms.txt, read-only.
GET https://gizlet.io/blog?lang=en
HTTP 200
[Asserts]
xpath "count(//nav[@class='blog-tabs']/a)" == 6
xpath "string(//nav[@class='blog-tabs']/a[@aria-current='page']/@href)" == "/blog"
# What the editors pin leads, if anything is pinned: which posts, and whether any, is theirs to
# change. The newest of the others are always there.
xpath "count(//article[contains(@class, 'blog-pick') and contains(@class, 'lead')])" <= 1
xpath "count(//article[contains(@class, 'blog-pick')]) = 0 or count(//article[contains(@class, 'blog-pick')][1][contains(@class, 'lead')]) = 1" == true
xpath "count(//ol[@class='blog-latest']/li)" >= 1

GET https://gizlet.io/blog/map?lang=en
HTTP 200
[Asserts]
xpath "string(//nav[@class='blog-tabs']/a[@aria-current='page']/@href)" == "/blog/map"
xpath "count(//div[@class='bmap']/section[contains(@class, 'bmap-branch')])" == 4
xpath "count(//section[contains(@class, 'cat-users')]//li[@class='bmap-group'])" == 3
# The map lists these published user guides even as newer posts push them onto later pages.
xpath "count(//section[contains(@class, 'cat-users')]//a[@href='/blog/earn-fame'])" == 1
xpath "count(//section[contains(@class, 'cat-users')]//a[@href='/blog/launcher-basics'])" == 1
xpath "count(//section[contains(@class, 'cat-users')]//a[@href='/blog/desktop-launcher'])" == 1
xpath "string(//section[contains(@class, 'cat-agents')]//a[@href='/blog/skill-for-agents'])" == "The Gizlet skill"
xpath "string(//section[contains(@class, 'cat-developers')]//a[@href='/blog/your-first-gizlet-in-one-sentence'])" == "Your first Gizlet in one sentence"

GET https://gizlet.io/blog/agents?lang=en
HTTP 200
[Asserts]
xpath "string(//title)" == "For agents · Blog · Gizlet"
xpath "count(//li[@class='blog-item']//h2/a[@href='/blog/skill-for-agents'])" == 1
xpath "count(//li[@class='blog-item']//h2/a[@href='/blog/agent-raylib-performance'])" == 1

GET https://gizlet.io/blog/news?lang=en
HTTP 200
[Asserts]
xpath "count(//li[@class='blog-item']//h2/a[@href='/blog/gizlet-os'])" == 1

GET https://gizlet.io/blog/users?lang=en
HTTP 200
[Asserts]
xpath "count(//li[@class='blog-item']//h2/a[starts-with(@href, '/blog/')])" == 10
xpath "string(//nav[@class='blog-pages']/a[@rel='next']/@href)" == "/blog/users?page=2"

GET https://gizlet.io/blog/users?page=2&lang=en
HTTP 200
[Asserts]
xpath "count(//li[@class='blog-item']//h2/a[starts-with(@href, '/blog/')])" >= 1
xpath "string(//nav[@class='blog-pages']/a[@rel='prev']/@href)" == "/blog/users"

GET https://gizlet.io/blog/earn-fame?lang=en
HTTP 200
[Asserts]
xpath "count(//article[contains(@class, 'cat-users')]//h1[@lang='en'])" == 1
xpath "string(//a[@class='blog-back']/@href)" == "/blog/users"

GET https://gizlet.io/blog/developers?lang=en
HTTP 200
[Asserts]
xpath "count(//li[@class='blog-item']//h2/a[@href='/blog/how-gizlet-works'])" == 1
xpath "count(//li[@class='blog-item']//h2/a[@href='/blog/choose-a-stack'])" == 1

GET https://gizlet.io/blog/publish-a-playable-gizlet.md?lang=en
HTTP 200
[Asserts]
header "content-type" == "text/markdown; charset=utf-8"
body contains "\nlanguage: en\n"

GET https://gizlet.io/blog/skill-for-agents.md?lang=en
HTTP 200
[Asserts]
header "content-type" == "text/markdown; charset=utf-8"
body startsWith "---\ntitle: "
body contains "\ncategory: agents\n"
body contains "\nurl: https://gizlet.io/blog/skill-for-agents\n---\n"

GET https://gizlet.io/llms.txt
HTTP 200
[Asserts]
header "content-type" == "text/plain; charset=utf-8"
body contains "## For agents"
body contains "(https://gizlet.io/blog/skill-for-agents.md)"
body contains "(https://gizlet.io/blog/agent-raylib-performance.md)"

GET https://gizlet.io/blog/feed.xml?category=developers
HTTP 200
[Asserts]
xpath "count(//item[category != 'developers'])" == 0

GET https://gizlet.io/blog?category=Guides
HTTP 301
Location: /blog

# An address that only starts with a section's name is not the section.
GET https://gizlet.io/_data/en/blog/newsletter-for-the-smoke-test
HTTP 404
[Asserts]
jsonpath "$.view" == "message"

# Legacy staff/admin routes and the editor preview frame moved to dashboard.gizlet.io and return 404 here.
GET https://gizlet.io/blog-frame/preview
HTTP 404

GET https://gizlet.io/api/v1/admin/dmca
HTTP 404

GET https://gizlet.io/api/v1/me/blog/posts
HTTP 404

GET https://gizlet.io/api/v1/me/apps
HTTP 404

GET https://gizlet.io/api/v1/me/staff/members
HTTP 404

GET https://gizlet.io/api/v1/dev/mail
HTTP 404

GET https://gizlet.io/blog-frame/en/handhelds
HTTP 404
