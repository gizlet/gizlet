GET https://gizlet.io/api/v1/os/releases/latest
HTTP 200
[Captures]
os_tag: jsonpath "$.tag"
os_manifest: jsonpath "$.manifest_url"
os_signature: jsonpath "$.signature_url"
[Asserts]
jsonpath "$.tag" matches "^v[0-9]+\\.[0-9]+\\.[0-9]+$"
jsonpath "$.manifest_url" == "https://gizlet.io/assets/releases/{{os_tag}}/manifest.json"
jsonpath "$.signature_url" == "https://gizlet.io/assets/releases/{{os_tag}}/manifest.json.sig"

GET {{os_manifest}}
HTTP 200
[Captures]
os_image_path: jsonpath "$.boards['rockchip','gameconsole']['rk3326','r36'].image.path"
[Asserts]
jsonpath "$.schema_version" == 1
jsonpath "$.tag" == "{{os_tag}}"
# The RK3326 / R36 family's one image (rockchip.rk3326 since 0.8.0, gameconsole.r36 in 0.4.50–0.7.x).
variable "os_image_path" matches "^(soc/rockchip/rk3326/gizlet-os-rk3326|boards/gameconsole/r36/gizlet-os-r36)\\.img\\.gz$"

GET {{os_signature}}
HTTP 200
[Asserts]
body contains "BEGIN SSH SIGNATURE"

GET {{os_manifest}}
[Options]
retry: 7
retry-interval: 500ms
HTTP 200
[Asserts]
header "X-Gizlet-Edge-Cache" == "HIT"

GET {{os_manifest}}
Range: bytes=0-15
HTTP 206
[Asserts]
header "Content-Range" matches "^bytes 0-15/[0-9]+$"
header "X-Gizlet-Edge-Cache" == "HIT"
bytes count == 16

GET https://gizlet.io/install/r36s?lang=en
HTTP 200
[Captures]
os_version: regex "Gizlet OS release <b>(v[0-9]+\\.[0-9]+\\.[0-9]+)</b>"
[Asserts]
# The guide's four steps; step 2 has the desktop downloads, step 3 the image in its details.
xpath "count(//ol[@class='flash-flow']/li[@class='flow-step'])" == 4
xpath "count(//li[@id='step-2']//a[@href='/assets/macos/download/arm64'])" == 1
xpath "count(//li[@id='step-2']//a[@href='/assets/windows/latest/x64'])" == 1
xpath "count(//a[contains(@href, '.img.gz')])" == 1
body not contains "flash.sh"
body not contains "flash.ps1"
xpath "string(//li[@id='step-3']//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" startsWith "https://gizlet.io/assets/releases/{{os_version}}/"
xpath "string(//details[@class='manual']//a[contains(@href, 'SHA256SUMS')]/@href)" startsWith "https://gizlet.io/assets/releases/{{os_version}}/"

GET https://gizlet.io/install/r36max2?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "R36MAX2"
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/{{os_version}}/{{os_image_path}}"

GET https://gizlet.io/install/rgb20s?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Powkiddy RGB20S"
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/{{os_version}}/{{os_image_path}}"

GET https://gizlet.io/install/rgb10x?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Powkiddy RGB10X"
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/{{os_version}}/{{os_image_path}}"

GET https://gizlet.io/install/rg353v?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "RG353V"
xpath "count(//details[@class='manual']//a[contains(@href, '.img.gz')])" == 1

GET https://gizlet.io/install/rg-35xx-pro?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "RG35XX Pro"
xpath "count(//details[@class='manual']//a[contains(@href, '.img.gz')])" >= 1

GET https://gizlet.io/install/trimui-brick-pro?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "TRIMUI Brick Pro"
xpath "count(//details[@class='manual']//a[contains(@href, '.img.gz')])" == 1

# Install is the first step: four cartridge decks leading to four-step guides, with no raw image links.
GET https://gizlet.io/install?lang=en
HTTP 200
[Asserts]
xpath "count(//section[@id='choose']//*[@data-deck])" == 4
xpath "count(//a[contains(@class,'m-card')][@href='/install/r36s'])" == 4
xpath "count(//a[contains(@class,'m-card')][@href='/install/r36max2'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rgb20s'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rgb10x'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rg353v'])" == 1
xpath "count(//a[contains(@class,'m-card')][@href='/install/rg-35xx-pro'])" == 1
xpath "count(//a[contains(@class,'deck-cart')][@href='/install/trimui-brick-pro'])" == 1
xpath "count(//section[@id='choose']//a[contains(@href, '.img.gz')])" == 0
