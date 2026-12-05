GET {{base}}/install/r36s?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//h1)" == "R36S"
xpath "string(//a[@href='/install#desktop'])" contains "Gizlet"
body not contains "flash.sh"
body not contains "flash.ps1"
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/boards/gameconsole/r36s/gizlet-os-r36s.img.gz"
xpath "string(//details[@class='manual']//a[contains(@href, 'SHA256SUMS')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/boards/gameconsole/r36s/SHA256SUMS"
body contains "烧录质子 OS"
body not contains "Gizlet OS"
body not contains "/releases/v0.3.0/"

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
