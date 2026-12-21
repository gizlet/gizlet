# gizlet.io pages.
GET {{base}}/
HTTP 200
[Asserts]
header "content-security-policy" contains "script-src 'self' https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/;"
header "content-security-policy" contains "connect-src 'self';"
xpath "string(//h1)" contains "One link."
xpath "string(//footer/div[@class='wrap']/a/@href)" == "/dmca"
xpath "count(//footer/div[@class='wrap']/a)" == 1
body contains "href=\"/github.com/fixture-org/hello-gizlet\""
body not contains "fixture-org/on-demand"
body contains "gizlet/template"

# The home page's link box opens any way of writing a repository.
GET {{base}}/open?url=https%3A%2F%2Fgithub.com%2FFixture-Org%2Fhello-gizlet%2Freleases
HTTP 302
[Asserts]
header "Location" == "/github.com/fixture-org/hello-gizlet"

GET {{base}}/open?url=%3Cb%3Enope
HTTP 400
[Asserts]
body contains "&lt;b&gt;nope"
body not contains "<b>nope"

GET {{base}}/github.com/fixture-org/hello-gizlet
HTTP 200
[Asserts]
xpath "string(//h1)" == "Hello Gizlet"
body contains "aarch64-unknown-linux-gnu"

# A gizlet's page, from its gizlet.toml (tests/fixtures/repos/rocket-snail): indexed on first sight,
# then shown once its packages are mirrored and checked.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/rocket-snail
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/rocket-snail/releases/v0.1.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.visibility" == "published"
jsonpath "$.visibility_reason" == "awaiting editorial approval"

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/rocket-snail/visibility
{"visibility": "listed"}
HTTP 200
[Asserts]
jsonpath "$.visibility" == "listed"

GET {{base}}/github.com/fixture-org/rocket-snail
Accept-Language: zh-CN
HTTP 200
[Asserts]
xpath "string(//h1)" == "火箭蜗牛"
xpath "string(//footer/div[@class='wrap']/a/@href)" == "/dmca"
xpath "count(//footer/div[@class='wrap']/a)" == 1
# One stylesheet for its colour and those of the developer's other gizlets below.
xpath "string(//link[contains(@href, '/_theme/')]/@href)" == "/_theme/2/2fa37a-7b4dff.css"
# The cartridge and the band take the colour from gizlet.toml.
xpath "string(//span[contains(@class, 'rig-cart')]/@class)" contains "theme-7b4dff"
xpath "string(//section[contains(@class, 'gz-band')]/@class)" contains "theme-7b4dff"
xpath "string(//section[contains(@class, 'gz-band')]/@class)" contains "has-pattern"
xpath "string(//link[contains(@href, '/_patterns.css')]/@href)" == "/_patterns.css?r=github.com%2Ffixture-org%2Frocket-snail"
xpath "string(//span[contains(@class, 'rig-cart')]/@class)" contains "has-pattern"
# Art sized for the page (src/device-art.ts, ~web); the full screenshot opens when one is pressed.
xpath "string(//span[contains(@class, 'rig-cart')]//img/@src)" == "https://gizlet.io/assets/github.com/fixture-org/rocket-snail/v0.1.0/~web/icon.webp"
xpath "string(//div[@class='gz-shots']/a[1]/img/@src)" == "https://gizlet.io/assets/github.com/fixture-org/rocket-snail/v0.1.0/~web/screenshot-1.webp"
xpath "string(//div[@class='gz-shots']/a[1]/@href)" == "https://gizlet.io/assets/github.com/fixture-org/rocket-snail/v0.1.0/store/screenshots/planet.jpg"
xpath "count(//div[@class='gz-shots']//img)" == 4
# What to enter on a device is the repository address, not a site URL.
xpath "string(//div[contains(@class, 'gz-get')]//pre)" == "github.com/fixture-org/rocket-snail"
xpath "string(//div[contains(@class, 'gz-get')]//button/@data-copy)" == "github.com/fixture-org/rocket-snail"
# The about page is the zh-CN Markdown, rendered on the server.
xpath "string(//div[@class='prose']/h3[1])" == "慢？那是以前"
xpath "string(//div[@class='prose']//strong[1])" == "火箭蜗牛"
xpath "count(//ul[@class='gz-controls']/li)" == 6
# The gizlet's links, in the store's order, on their own domains, then its developer's from GitHub.
xpath "count(//section[contains(@class, 'dev-card')]//ul[@class='dev-links']/li)" == 6
xpath "string(//ul[@class='dev-links']/li[1]//b)" == "网站"
xpath "string(//ul[@class='dev-links']/li[2]/a/@href)" == "https://x.com/gizletio"
xpath "string(//ul[@class='dev-links']/li[3]/a/@href)" == "https://discord.gg/gizlet"
xpath "string(//ul[@class='dev-links']/li[5]/a/@href)" == "https://fixture-org.example/"
xpath "string(//ul[@class='dev-links']/li[6]/a/@href)" == "https://x.com/fixtureorg"
xpath "string(//ul[@class='gz-controls']/li[2])" contains "点火加速"
body contains "io.gizlet.rocket-snail-0.1.0-aarch64-unknown-linux-gnu-lite.gzl?sha256="
body not contains "raw.githubusercontent.com"

# Pattern tiles come from the registry, never from the request; repositories without one are left out.
GET {{base}}/_patterns.css?r=github.com%2Ffixture-org%2Frocket-snail&r=github.com%2Ffixture-org%2Fhello-gizlet&r=https%3A%2F%2Fevil.test
HTTP 200
[Asserts]
header "content-type" contains "text/css"
body matches /^\.pat-[0-9a-f]{8} \{ --pattern: image-set\(url\("https:\/\/gizlet\.io\/assets\/github\.com\/fixture-org\/rocket-snail\/v0\.1\.0\/store\/pattern\.png"\) 2x\); \}\n$/

GET {{base}}/assets/github.com/fixture-org/rocket-snail/v0.1.0/store/pattern.png
HTTP 200
[Asserts]
header "content-type" == "image/png"

GET {{base}}/_patterns.css
HTTP 404

GET {{base}}/_theme/2/2fa37a-7b4dff.css
HTTP 200
[Asserts]
header "content-type" contains "text/css"
header "cache-control" contains "immutable"
body contains ".theme-7b4dff { --c: #7b4dff; --g: #7b4dff; --g-on: #ffffff; }"
body contains ".theme-2fa37a {"

GET {{base}}/_theme/2/7b4dff.css%7Bx
HTTP 404

# An older version of the stylesheets is gone, not served stale.
GET {{base}}/_theme/1/7b4dff.css
HTTP 404

# Explore links one stylesheet for the colours of the cartridges on it.
GET {{base}}/explore
HTTP 200
[Asserts]
xpath "string(//link[contains(@href, '/_theme/')]/@href)" matches /^\/_theme\/2\/[0-9a-f-]+\.css$/
xpath "count(//a[contains(@class, 'cart') and contains(@class, 'theme-7b4dff')])" == 1
xpath "count(//a[contains(@class, 'cart') and contains(@class, 'has-pattern')])" == 1
xpath "string(//link[contains(@href, '/_patterns.css')]/@href)" == "/_patterns.css?r=github.com%2Ffixture-org%2Frocket-snail"

GET {{base}}/github.com/fixture-org/no-index
HTTP 404

GET {{base}}/login
HTTP 200
[Asserts]
xpath "string(//main/@data-view)" == "login"
xpath "string(//script[@type='module']/@src)" == "/static/v-dev/app/main.js"
xpath "count(//p[@id='login-context'])" == 0

GET {{base}}/login?next=%2Fdevice%3Fuser_code%3DABCD
HTTP 200
[Asserts]
header "cache-control" == "no-store"
xpath "string(//main/@data-view)" == "login"
xpath "count(//p[@id='login-context'])" == 1

# Signed out, /device redirects straight to /login keeping only user_code (never caching or flashing the form).
GET {{base}}/device?user_code=ABCD%3Cscript%3E&extra=1
HTTP 302
[Asserts]
header "cache-control" == "private, no-store"
header "location" == "/login?next=%2Fdevice%3Fuser_code%3DABCD%253Cscript%253E"

GET {{base}}/device
HTTP 302
[Asserts]
header "cache-control" == "private, no-store"
header "location" == "/login?next=%2Fdevice"

GET {{base}}/static/app/behaviors/device.js
HTTP 200
[Asserts]
body contains "/device/"

# The icon: linked from every page, and /favicon.ico for clients that ask for it unlinked.
GET {{base}}/
HTTP 200
[Asserts]
body contains "href=\"/static/icon.svg\""
body contains "href=\"/static/apple-touch-icon.png\""

GET {{base}}/favicon.ico
HTTP 200
[Asserts]
header "content-type" contains "icon"
bytes count == 4632

GET {{base}}/static/icon.svg
HTTP 200
[Asserts]
header "content-type" contains "image/svg+xml"

# Languages: English by default, then Accept-Language, the lang cookie and ?lang=.
GET {{base}}/
HTTP 200
[Asserts]
header "content-language" == "en"
header "vary" contains "Accept-Language"
xpath "string(/html/@lang)" == "en"
xpath "string(//header//details[contains(@class,'langs')]//a[@aria-current])" == "English"
xpath "count(//header//details[contains(@class,'langs')]//a[@hreflang])" == 4

GET {{base}}/
accept-language: fr-FR, zh-HK;q=0.8, en;q=0.5
HTTP 200
[Asserts]
header "content-language" == "zh-TW"
xpath "string(//h1)" contains "一個連結"
header "set-cookie" not exists

GET {{base}}/
accept-language: zh-Hans-SG
HTTP 200
[Asserts]
xpath "string(/html/@lang)" == "zh-CN"
xpath "string(//h1)" contains "一个链接"
body contains "精选"

# A bad ?lang= is ignored, and sets no cookie.
GET {{base}}/open?url=nope&lang=xx
accept-language: ja
HTTP 400
[Asserts]
body contains "は GitHub のリポジトリではありません"
header "set-cookie" not exists

# The lang cookie, as the language switcher leaves it; page scripts get their strings too.
GET {{base}}/login
accept-language: ja
[Cookies]
lang: zh-TW
HTTP 200
[Asserts]
xpath "string(//h1)" == "登入"
xpath "string(//script[@id='i18n'])" contains "建立帳號"

# ?lang= wins over Accept-Language and is remembered in a cookie.
GET {{base}}/?lang=ja
accept-language: zh-CN
HTTP 200
[Asserts]
xpath "string(/html/@lang)" == "ja"
xpath "string(//h1)" contains "リンクひとつ"
header "set-cookie" contains "lang=ja"

# A gizlet's own names are used for its language.
GET {{base}}/github.com/fixture-org/hello-gizlet?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//h1)" == "你好 Gizlet"
body contains "测试用的示例。"

# No zh-TW name: the default, not the Simplified one.
GET {{base}}/github.com/fixture-org/hello-gizlet?lang=zh-TW
HTTP 200
[Asserts]
xpath "string(//h1)" == "Hello Gizlet"

GET {{base}}/os?lang=en
HTTP 301
Location: /blog/gizlet-os?lang=en

GET {{base}}/_data/en/os
HTTP 200
[Asserts]
jsonpath "$.redirect" == "/blog/gizlet-os"

# Create: the sentence to send, four steps and folded help, a tab of the header beside Flash.
# The steps need no GitHub: the buddy publishes from this computer once the user allows it.
GET {{base}}/create?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Create a Gizlet"
xpath "string(//header//nav/a[@aria-current='page']/@href)" == "/create"
xpath "count(//header//nav/a)" == 5
xpath "count(//div[contains(@class, 'create-prompt')]//button[@data-copy])" == 1
xpath "string(//div[contains(@class, 'create-prompt')]//pre)" contains "https://gizlet.io/blog/skill-for-agents"
xpath "count(//ol[@class='create-steps']/li)" == 4
xpath "string((//ol[@class='create-steps']/li)[3])" contains "Allow publishing"
xpath "count(//ol[@class='create-steps']//a[@href='/install'])" == 1
xpath "count(//details[@id='account']//a[@href='/login'])" == 1
xpath "count(//details[@id='buttons']//a[@href='/account#gizlets'])" == 1
xpath "count(//details[@id='github']//a[@href='/blog/publish-to-store'])" == 1
xpath "count(//details[@open])" == 0
body not contains "github.com/signup"

# Old /publish URL redirects to unified /account#gizlets (or the gizlet's management page).
GET {{base}}/publish
HTTP 302
[Asserts]
header "Location" == "/account#gizlets"

GET {{base}}/publish?gizlet=gizlet.io/alice/rocket-snail
HTTP 302
[Asserts]
header "Location" == "/account/gizlets/gizlet.io/alice/rocket-snail"

GET {{base}}/_data/en/publish
HTTP 200
[Asserts]
jsonpath "$.redirect" == "/account#gizlets"

GET {{base}}/create?lang=ja
HTTP 200
[Asserts]
xpath "string(//h1)" == "Gizlet を作る"
xpath "string(//header//nav/a[@href='/create'])" == "作る"

# The guide was a blog post first; its address opens the page.
GET {{base}}/blog/create-your-first-gizlet?lang=zh-CN
HTTP 301
Location: /create?lang=zh-CN

GET {{base}}/_data/en/blog/create-your-first-gizlet
HTTP 200
[Asserts]
jsonpath "$.redirect" == "/create"

# Home's developer section starts from scratch on that page.
GET {{base}}/?lang=en
HTTP 200
[Asserts]
xpath "count(//section[@id='make']//a[@href='/create'])" == 1

GET {{base}}/blog?lang=en
HTTP 200
[Asserts]
xpath "count(//header//nav/a[@href='/os'])" == 0
# The install guide pinned first (migration 0041), and the news among the newest posts.
xpath "string((//article[contains(@class, 'blog-pick')])[1]//h3/a/@href)" == "/blog/flash-gizlet-os-r36s"
xpath "count(//ol[@class='blog-latest']//a[@href='/blog/gizlet-os-on-r36max2'])" == 1

GET {{base}}/blog/map?lang=en
HTTP 200
[Asserts]
# The newest News post first on its branch of the map (migration 0040), then the older ones.
xpath "string((//section[contains(@class, 'cat-news')]//li[@class='bmap-leaf'])[1]/a/@href)" == "/blog/gizlet-os-on-r36max2"
xpath "count(//section[contains(@class, 'cat-news')]//a[@href='/blog/gizlet-os'])" == 1

GET {{base}}/blog/gizlet-os?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Gizlet OS: Linux for the handheld in your pocket"
xpath "string(//header//nav/a[@aria-current='page']/@href)" == "/blog"
xpath "count(//nav[@class='blog-toc']//a)" == 14
xpath "count(//nav[@class='blog-toc']//a[not(substring(@href, 2) = //*[self::h2 or self::h3]/@id)])" == 0
xpath "string(//h3[@id='time'])" == "Date & time"
xpath "string(//img[@src='/static/os/time.webp']/@alt)" contains "Automatic (Public IP)"
xpath "count(//article//a[@href='/install'])" == 1
body contains "<code>timezone=Asia/Shanghai</code>"

GET {{base}}/blog/gizlet-os?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//h1)" == "质子 OS：装进口袋的掌机 Linux"
xpath "string(//h3[@id='time'])" == "日期与时间"
body contains "<em>自动（按公网 IP）</em>"

GET {{base}}/static/os/time.webp
HTTP 200
[Asserts]
header "content-type" == "image/webp"

# Install is the first of the four steps, choosing an OS series cartridge and handheld: three SoC
# cartridges fan out multi-model decks (or link straight to a single-model guide), while raw image
# downloads stay folded inside step 3 of each handheld's guide.
# The others are one list to vote in, "Voting" unless ?status= asks for another; ?q= hides rows
# that do not match. The desktop downloads come last.
GET {{base}}/install?lang=en
HTTP 200
[Asserts]
xpath "string(//main/@data-view)" == "install"
xpath "count(//ol[@class='flow-steps']/li)" == 4
xpath "string(//ol[@class='flow-steps']//*[@aria-current='step']//b)" == "Choose a handheld"
xpath "count(//ol[@class='flow-steps']//span[@class='flow-link wait'])" == 3
xpath "count(//ol[@class='flow-steps']//a)" == 0
xpath "count(//section[@id='choose']//*[@data-deck])" == 4
xpath "count(//button[contains(@class,'deck-cart')][@data-deck='rk3326'])" == 1
xpath "count(//button[contains(@class,'deck-cart')][@data-deck='rk3566'])" == 1
xpath "count(//button[contains(@class,'deck-cart')][@data-deck='h700'])" == 1
xpath "count(//a[contains(@class,'deck-cart')][@data-deck='a133'][@href='/install/trimui-brick-pro'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/r36s'])" == 4
xpath "count(//a[contains(@class,'m-card')][@href='/install/r36max2'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/k36'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rgb20s'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rgb10x'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rg353v'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rg-35xx-pro'])" == 1
xpath "count(//section[@id='choose']//a[contains(@href, '.img.gz')])" == 0
xpath "count(//li[@class='is-released'])" == 0
xpath "count(//ul[@class='hh-list']/li[@class='is-voting'])" == 10
xpath "count(//button[@class='want' and @data-device])" == 10
xpath "count(//div[@id='handheld-results']//table)" == 0
xpath "count(//section[@class='catalog-credits']//li)" == 4
xpath "count(//section[@id='handhelds']//nav[contains(@class,'chips')]/a)" == 3
xpath "string(//section[@id='handhelds']//nav[contains(@class,'chips')]/a[1])" == "Developing"
xpath "string(//section[@id='handhelds']//nav[contains(@class,'chips')]/a[2])" == "Voting"
xpath "string(//section[@id='handhelds']//nav[contains(@class,'chips')]/a[2]/@aria-current)" == "page"
xpath "string(//section[@id='handhelds']//nav[contains(@class,'chips')]/a[2]/@href)" == "/install#handhelds"
xpath "string(//section[@id='handhelds']//nav[contains(@class,'chips')]/a[3])" == "Unpicked"
xpath "count(//section[@id='handhelds']//input[@name='status'])" == 0
xpath "count(//h2[@id='desktop']/following-sibling::div[@class='platforms']//a[@href='/assets/windows/latest/x64'])" == 1

GET {{base}}/install?status=all&q=rg351&lang=en
HTTP 200
[Asserts]
xpath "count(//li[@data-search and not(@hidden)])" == 3
xpath "count(//button[@class='want' and @data-device])" == 10

# The old Released list is the series cartridges now: asking for it shows them and the default list.
GET {{base}}/install?status=supported&lang=en
HTTP 200
[Asserts]
xpath "count(//section[@id='choose']//*[@data-deck])" == 4
xpath "count(//li[@data-search])" == 10
xpath "string(//nav[contains(@class,'chips')]/a[@aria-current='page'])" == "Voting"

GET {{base}}/install?status=catalog&lang=en
HTTP 200
[Asserts]
xpath "count(//li[@data-search])" == 40
xpath "count(//li[@class='is-released'])" == 0
xpath "count(//button[@class='want' and @data-device])" == 40
xpath "string(//nav[@class='catalog-pages']/a[@rel='next']/@href)" == "/install?status=unpicked&page=2#handhelds"

GET {{base}}/install?status=catalog&page=2&lang=en
HTTP 200
[Asserts]
xpath "count(//li[@data-search])" == 40
xpath "count(//li[@class='is-released'])" == 0
xpath "string(//nav[@class='catalog-pages']/span)" == "Page 2 of 15"

GET {{base}}/install?status=unpicked&soc=rk3326&lang=en
HTTP 200
[Asserts]
xpath "count(//nav[@class='soc-tabs']/a[@aria-current='page'])" == 1
xpath "string(//nav[@class='soc-tabs']/a[@aria-current='page'])" contains "RK3326"
xpath "count(//li[@data-search and @data-soc-group='rk3326'])" == 40
xpath "count(//li[@data-search and @data-soc-group!='rk3326'])" == 0
xpath "count(//section[@id='handhelds']//input[@name='soc' and @value='rk3326'])" == 1

GET {{base}}/install?status=unpicked&q=SF2000&lang=en
HTTP 200
[Asserts]
xpath "count(//li[@data-search])" == 1
xpath "count(//li[@data-search]//a[@href='https://handhelds.wiki/SF2000'])" == 1
xpath "count(//li[@data-search]//a[@href='https://handhelds.space/handhelds/data-frog-sf2000'])" == 1
xpath "string(//li[@data-search]//button/@data-device)" == "data-frog-sf2000"

GET {{base}}/install?status=catalog&q=BATLEXP+G350&lang=zh-CN
HTTP 200
[Asserts]
xpath "count(//li[@data-search])" == 1
xpath "count(//li[@data-search]/div[@class='hh-actions'])" == 1
body not contains "未公布计划"
body not contains "待评估"
xpath "count(//li[@data-search]//a[contains(@href, '.img.gz')])" == 0
body not contains "暂无镜像"
xpath "count(//li[@data-search]//a[@href='https://handhelds.wiki/BATLEXP_G350'])" == 1
xpath "count(//li[@data-search]//button[@data-device='batlexp-g350'])" == 1

GET {{base}}/install/rg351p
HTTP 404

GET {{base}}/explore?q=hello&lang=en
HTTP 200
[Asserts]
body contains "href=\"/github.com/fixture-org/hello-gizlet\""

# The old Devices address redirects to Install.
GET {{base}}/devices?q=rg351
HTTP 301
[Asserts]
header "Location" == "/install?q=rg351"

GET {{base}}/status
HTTP 302
[Asserts]
header "Location" == "https://status.gizlet.io/"

GET {{base}}/status?lang=zh-TW
HTTP 302
[Asserts]
header "Location" == "https://status.gizlet.io/?lang=zh-CN"

GET {{base}}/?lang=zh-TW
HTTP 200
[Captures]
phosphor_font: xpath "string(//link[@rel='preload' and starts-with(@href, '/static/fonts/phosphor-regular.')]/@href)"
[Asserts]
variable "phosphor_font" matches /^\/static\/fonts\/phosphor-regular\.[0-9a-f]{12}\.woff2$/
xpath "count(//details[contains(@class,'langs')]//a[@aria-current='true' and @hreflang='zh-TW']/span[@class='ph-icon ph-check-regular'])" == 1

GET {{base}}/static/site.css
HTTP 200
[Asserts]
body contains "{{phosphor_font}}"

GET {{base}}{{phosphor_font}}
HTTP 200
[Asserts]
header "Cache-Control" == "public, max-age=31536000, immutable"
header "Content-Type" == "font/woff2"

# The site changes pages in place (public/static/app/main.js): the next page's data, as JSON, from
# the route that renders it, in the language its path names.
GET {{base}}/_data/zh-CN/github.com/fixture-org/rocket-snail
HTTP 200
[Asserts]
header "Content-Type" contains "application/json"
jsonpath "$.view" == "gizlet"
jsonpath "$.lang" == "zh-CN"
jsonpath "$.version" == "dev"
jsonpath "$.data.repo" == "github.com/fixture-org/rocket-snail"
jsonpath "$.data.icon_url" == "https://gizlet.io/assets/github.com/fixture-org/rocket-snail/v0.1.0/~web/icon.webp"
jsonpath "$.data.about" contains "慢？那是以前"

GET {{base}}/_data/en/explore?q=rocket
HTTP 200
[Asserts]
jsonpath "$.view" == "explore"
jsonpath "$.data.f.q" == "rocket"
jsonpath "$.data.gizlets[0].repo" == "github.com/fixture-org/rocket-snail"

# Where a page would redirect, its data says where to.
GET {{base}}/_data/en/open?url=https%3A%2F%2Fgithub.com%2Ffixture-org%2Fhello-gizlet
HTTP 200
[Asserts]
jsonpath "$.redirect" == "/github.com/fixture-org/hello-gizlet"

GET {{base}}/_data/en/account
HTTP 200
[Asserts]
jsonpath "$.redirect" == "/login?next=%2Faccount"

GET {{base}}/_data/en/device?user_code=ABCD&extra=1
HTTP 200
[Asserts]
header "cache-control" == "private, no-store"
jsonpath "$.redirect" == "/login?next=%2Fdevice%3Fuser_code%3DABCD"

GET {{base}}/_data/en/no-such-page-here
HTTP 404
[Asserts]
jsonpath "$.view" == "message"
jsonpath "$.data.kind" == "notFound"

GET {{base}}/_data/fr/explore
HTTP 404

# The views are plain modules the browser loads as they are, and the Worker renders with.
GET {{base}}/static/v-dev/app/views/gizlet.js
HTTP 200
[Asserts]
header "Content-Type" contains "javascript"
header "Cache-Control" == "no-cache"
body matches /export\s*(?:function render\b|\{[^}]*\brender\b)/

# The service worker, at the root so it can open saved pages offline.
GET {{base}}/sw.js
HTTP 200
[Asserts]
header "Content-Type" contains "javascript"
header "Cache-Control" == "no-cache"
body contains "addEventListener(\"fetch\""

# The empty page it keeps for that.
GET {{base}}/_shell
HTTP 200
[Asserts]
xpath "string(//main/@data-view)" == "shell"

# Art sized for the web: WebP, no larger than the site draws it.
GET {{base}}/assets/github.com/fixture-org/rocket-snail/v0.1.0/~web/icon.webp
HTTP 200
[Asserts]
header "Content-Type" == "image/webp"
bytes count < 60000

GET {{base}}/assets/github.com/fixture-org/rocket-snail/v0.1.0/~web/nope.webp
HTTP 404
