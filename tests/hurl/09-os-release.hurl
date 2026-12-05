GET {{base}}/install/r36s?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//h1)" == "R36S"
xpath "string(//a[@href='/install#desktop'])" contains "Gizlet"
body not contains "flash.sh"
body not contains "flash.ps1"
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/boards/gameconsole/r36/gizlet-os-r36.img.gz"
xpath "string(//details[@class='manual']//a[contains(@href, 'SHA256SUMS')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/boards/gameconsole/r36/SHA256SUMS"
xpath "string(//p[@class='lede'][1])" contains "R36S"
xpath "string(//ul[@class='panel-list'])" == "R36S V30 主板，NV3051D"
body contains "ST7703"
body contains "烧录质子 OS"
body not contains "Gizlet OS"
body not contains "/releases/v0.3.0/"

# The R36MAX2 boots the same R36 family image.
GET {{base}}/install/r36max2?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "R36MAX2"
xpath "string(//section[contains(@class,'device-band')]//p[@class='lede'])" == "Use the Gizlet desktop app to prepare a spare microSD card for your R36MAX2."
xpath "string(//dl[@class='spec-grid'])" contains "4.5\", 1024×768 IPS"
xpath "string(//ul[@class='panel-list'])" == "R36MAX2, 1024×768"
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/boards/gameconsole/r36/gizlet-os-r36.img.gz"
xpath "string(//details[@class='manual']//a[contains(@href, 'SHA256SUMS')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/boards/gameconsole/r36/SHA256SUMS"
body contains "Gizlet OS release <b>v0.2.10</b>"

GET {{base}}/install/wiki:R36MAX_2
HTTP 404

GET {{base}}/assets/releases/latest/manifest.json
HTTP 404

GET {{base}}/api/v1/os/releases/latest
HTTP 200
[Asserts]
jsonpath "$.tag" == "v0.2.10"
jsonpath "$.manifest_url" == "https://gizlet.io/assets/releases/v0.2.10/manifest.json"
jsonpath "$.signature_url" == "https://gizlet.io/assets/releases/v0.2.10/manifest.json.sig"

GET {{base}}/assets/releases/v0.2.10/manifest.json
HTTP 200
[Asserts]
jsonpath "$.tag" == "v0.2.10"

GET {{base}}/assets/releases/v0.3.0/manifest.json.sig
HTTP 404

GET {{base}}/flash/r36s
HTTP 404

GET {{base}}/flash/r36s.ps1
HTTP 404

GET {{base}}/flash/nope
HTTP 404
