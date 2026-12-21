# Handheld Store Installers shelf: assets.scan & store.install permissions, disjoint category=installer
# shelf, platform_awesome_counts.installer, Web Explore exclusion, and PortMaster filter UI removal.

# Index and list the store-installer fixture, ensure permissions-launcher is indexed, and mark installer awesome.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/permissions-launcher
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/permissions-launcher/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

GET {{base}}/api/v1/gizlets/github.com/fixture-org/store-installer
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/store-installer/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

GET {{base}}/api/v1/gizlets/github.com/fixture-org/store-installer
HTTP 200
[Asserts]
jsonpath "$.kind" == "app"
jsonpath "$.category" == "app"
jsonpath "$.tags[0]" == "installer"
jsonpath "$.permissions" count == 4
jsonpath "$.permissions[0]" == "apps.read"
jsonpath "$.permissions[1]" == "apps.launch"
jsonpath "$.permissions[2]" == "assets.scan"
jsonpath "$.permissions[3]" == "store.install"

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/store-installer/visibility
{"visibility": "listed"}
HTTP 200

POST {{base}}/api/v1/dev/gizlets/github.com/fixture-org/store-installer/awesome
{"awesome": true}
HTTP 200

# Handheld Store queries the installer shelf directly via category=installer or tag=installer.
GET {{base}}/api/v1/gizlets?category=installer&limit=10
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/store-installer"

GET {{base}}/api/v1/gizlets?tag=installer&limit=10
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" exists

GET {{base}}/api/v1/gizlets?category=app&tag=installer&limit=10
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" exists

# Ordinary category=app, category=game, and platform=native exclude installers (and launchers).
GET {{base}}/api/v1/gizlets?category=app&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/permissions-launcher')]" not exists

GET {{base}}/api/v1/gizlets?category=game&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/api/v1/gizlets?platform=native&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

# Unfiltered device scope still lists the installer (for handheld "All"), while web scope hides it by default.
GET {{base}}/api/v1/gizlets?limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" exists

GET {{base}}/api/v1/gizlets?scope=web&limit=100
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/api/v1/gizlets?scope=web&category=installer&limit=10
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" exists

GET {{base}}/api/v1/gizlets?scope=web&repo=github.com/fixture-org/store-installer
HTTP 200
[Asserts]
jsonpath "$.gizlets" count == 1
jsonpath "$.gizlets[0].repo" == "github.com/fixture-org/store-installer"

GET {{base}}/api/v1/gizlets?scope=web&category=launcher&limit=10
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/permissions-launcher')]" exists
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/api/v1/gizlets?scope=web&kind=app&category=app&tag=launcher&limit=10
HTTP 200
[Asserts]
jsonpath "$.gizlets[?(@.repo == 'github.com/fixture-org/permissions-launcher')]" exists

GET {{base}}/api/v1/gizlets?category=unknown
HTTP 400

# featured and store/home include installer in platform_awesome_counts and keep apps section disjoint.
GET {{base}}/api/v1/featured?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.platform_awesome_counts.installer" >= 1
jsonpath "$.sections[?(@.id == 'apps')].gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/api/v1/store/home?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Asserts]
jsonpath "$.platform_awesome_counts.installer" >= 1

# Web Homepage and Web Explore exclude installers from lists/featured/facets and remove PortMaster from platform filter UI.
GET {{base}}/_data/en/
HTTP 200
[Asserts]
body not contains "github.com/fixture-org/store-installer"
jsonpath "$.data.sections[*].gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/_data/en/explore
HTTP 200
[Asserts]
jsonpath "$.data.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists
jsonpath "$.data.featured[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists
jsonpath "$.data.platforms[?(@.id == 'portmaster')]" not exists
jsonpath "$.data.gamePlatforms[?(@.id == 'portmaster')]" not exists
jsonpath "$.data.genres.app[?(@.id == 'installer')]" not exists

GET {{base}}/_data/en/explore?category=installer
HTTP 200
[Asserts]
jsonpath "$.data.f.category" not exists
jsonpath "$.data.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists
jsonpath "$.data.featured[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/_data/en/explore?genre=installer
HTTP 200
[Asserts]
jsonpath "$.data.f.genre" not exists
jsonpath "$.data.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/_data/en/explore?q=store-installer
HTTP 200
[Asserts]
jsonpath "$.data.gizlets[?(@.repo == 'github.com/fixture-org/store-installer')]" not exists

GET {{base}}/explore?kind=app&category=game&lang=en
HTTP 200
[Asserts]
xpath "count(//nav[contains(@class,'explore-platforms')]//a[@data-platform='portmaster'])" == 0
xpath "count(//nav[contains(@class,'explore-categories')]//a[contains(@href,'category=installer')])" == 0
body not contains "/github.com/fixture-org/store-installer"

# Direct item URL renders cleanly with localized assets.scan and store.install permissions.
GET {{base}}/github.com/fixture-org/store-installer?lang=en
HTTP 200
[Asserts]
xpath "count(//ul[@class='gz-permissions']/li)" == 4
xpath "string(//ul[@class='gz-permissions']/li[3]/span[@class='gz-permission'])" == "Scan local game and ROM indexes"
xpath "string(//ul[@class='gz-permissions']/li[3]/code)" == "assets.scan"
xpath "string(//ul[@class='gz-permissions']/li[4]/span[@class='gz-permission'])" == "Request Store package installs"
xpath "string(//ul[@class='gz-permissions']/li[4]/code)" == "store.install"

GET {{base}}/github.com/fixture-org/store-installer?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//ul[@class='gz-permissions']/li[3]/span[@class='gz-permission'])" == "扫描本地游戏与 ROM 索引"
xpath "string(//ul[@class='gz-permissions']/li[4]/span[@class='gz-permission'])" == "请求从商店安装应用包"

GET {{base}}/github.com/fixture-org/store-installer?lang=zh-TW
HTTP 200
[Asserts]
xpath "string(//ul[@class='gz-permissions']/li[3]/span[@class='gz-permission'])" == "掃描本機遊戲與 ROM 索引"
xpath "string(//ul[@class='gz-permissions']/li[4]/span[@class='gz-permission'])" == "請求從商店安裝應用程式包"

GET {{base}}/github.com/fixture-org/store-installer?lang=ja
HTTP 200
[Asserts]
xpath "string(//ul[@class='gz-permissions']/li[3]/span[@class='gz-permission'])" == "ローカルのゲーム・ROM 索引をスキャン"
xpath "string(//ul[@class='gz-permissions']/li[4]/span[@class='gz-permission'])" == "ストアからのパッケージ導入を要求"
