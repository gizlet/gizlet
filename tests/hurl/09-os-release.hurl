# A handheld's guide: four steps, each at its own address, and a bar of links to them, the first current.
GET {{base}}/install/r36s?lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//h1)" == "R36S"
xpath "string(//main/@data-view)" == "handheld"
xpath "string(//section[contains(@class,'device-band')]//p[@class='lede'])" contains "R36S"
body not contains "flash.sh"
body not contains "flash.ps1"
xpath "count(//ol[@class='flash-flow']/li[@class='flow-step'])" == 4
# Without its script the page shows all four, one after another.
xpath "count(//ol[@class='flash-flow']/li[@hidden])" == 0
xpath "string(//ol[@class='flash-flow']/li[1]/@id)" == "step-1"
xpath "string(//ol[@class='flash-flow']/li[4]/@id)" == "step-4"
xpath "count(//ol[@class='flow-steps']//a[@class='flow-link'])" == 4
xpath "string(//ol[@class='flow-steps']//a[@aria-current='step']/@href)" == "#step-1"
xpath "string(//ol[@class='flow-steps']//a[@aria-current='step']//b)" == "R36S"
# Step 1: the original Panel 0 is supported alongside V30 and the other verified boards.
xpath "string(//li[@id='step-1']//ul[@class='fit-list'])" contains "R36S V30 主板，NV3051D"
xpath "string(//li[@id='step-1']//ul[@class='fit-list'])" contains "Panel 0（ST7703）"
xpath "string(//li[@id='step-1']//ul[@class='fit-list'])" contains "G80C / G80CA"
xpath "count(//li[@id='step-1']//li[@class='unfit'])" == 0
xpath "string(//li[@id='step-1']//a[contains(@href, 'handhelds.wiki')]/@href)" == "https://handhelds.wiki/R36S"
xpath "string(//li[@id='step-1']//a[@class='flow-back']/@href)" == "/install"
# Step 2: the desktop downloads.
xpath "count(//li[@id='step-2']//a[@href='/assets/macos/download/arm64'])" == 1
xpath "count(//li[@id='step-2']//a[@href='/assets/windows/latest/x64'])" == 1
# Step 3: the R36 image, shared with R36MAX2 and Kinhank K36; its file only in the details.
xpath "string(//li[@id='step-3']//div[@class='image-pick']/b)" == "R36 镜像"
xpath "string(//li[@id='step-3']//div[@class='image-pick'])" contains "R36MAX2"
xpath "string(//li[@id='step-3']//div[@class='image-pick'])" contains "Kinhank K36"
xpath "string(//li[@id='step-3']//div[@class='image-pick'])" contains "Powkiddy RGB20S"
xpath "string(//li[@id='step-3']//div[@class='image-pick'])" contains "Powkiddy RGB10X"
body contains "质子 OS 发布版本 <b>v0.2.10</b>"
xpath "count(//a[contains(@href, '.img.gz')])" == 1
xpath "string(//li[@id='step-3']//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz"
xpath "string(//li[@id='step-3']//details[@class='manual']//a[contains(@href, 'SHA256SUMS')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/rockchip/rk3326/SHA256SUMS"
# Step 4: its card slot and its own note, then on to the gizlets.
xpath "string(//li[@id='step-4']//div[@class='boot-txt']/p)" contains "TF1"
xpath "string(//li[@id='step-4']//dl[@class='boot-notes'])" contains "原厂卡"
xpath "string(//li[@id='step-4']//dl[@class='boot-notes'])" contains "RK3326"
xpath "count(//li[@id='step-4']//a[@href='/explore'])" == 1
body not contains "Gizlet OS"
body not contains "/releases/v0.3.0/"

# The R36MAX2 boots the same R36 family image, and has nothing it does not drive.
GET {{base}}/install/r36max2?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "R36MAX2"
xpath "string(//section[contains(@class,'device-band')]//p[@class='lede'])" == "Four steps put Gizlet OS on your R36MAX2. You need a computer and a spare microSD card."
xpath "string(//dl[@class='spec-grid'])" contains "4.5\", 1024×768 IPS"
xpath "string(//li[@id='step-1']//li[@class='fits'])" contains "R36MAX2, 1024×768"
xpath "count(//li[@id='step-1']//li[@class='unfit'])" == 0
xpath "string(//li[@id='step-1']//a[contains(@href, 'handhelds.wiki')]/@href)" == "https://handhelds.wiki/R36MAX_2"
xpath "string(//li[@id='step-3']//div[@class='image-pick']/b)" == "R36 image"
xpath "string(//li[@id='step-3']//div[@class='image-pick'])" contains "Shared with the R36S"
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz"
xpath "string(//details[@class='manual']//a[contains(@href, 'SHA256SUMS')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/rockchip/rk3326/SHA256SUMS"
body contains "Gizlet OS release <b>v0.2.10</b>"
xpath "string(//li[@id='step-4']//dl[@class='boot-notes'])" contains "1024×768"

# Powkiddy RK3326 handhelds use the shared R36 image with manual Start board selection.
GET {{base}}/install/rgb20s?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Powkiddy RGB20S"
xpath "string(//li[@id='step-3']//div[@class='image-pick']/b)" == "R36 image"
xpath "count(//details[@class='manual']//a[contains(@href, '.img.gz')])" == 1
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz"

GET {{base}}/install/rgb10x?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "Powkiddy RGB10X"
xpath "string(//li[@id='step-3']//div[@class='image-pick']/b)" == "R36 image"
xpath "count(//details[@class='manual']//a[contains(@href, '.img.gz')])" == 1
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz"

# RK3566 handhelds use the shared RK3566 image with manual Start board selection.
GET {{base}}/install/rg353v?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "RG353V"
xpath "string(//li[@id='step-3']//div[@class='image-pick']/b)" == "RK3566 image"
xpath "count(//details[@class='manual']//a[contains(@href, '.img.gz')])" == 1
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/rockchip/rk3566/gizlet-os-rk3566.img.gz"

# H700 handhelds ship both LPDDR4 and LPDDR3 downloads and require manual Start board selection.
GET {{base}}/install/rg-35xx-pro?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "RG35XX Pro"
xpath "string(//li[@id='step-3']//div[@class='image-pick']/b)" == "H700 image"
xpath "count(//details[@class='manual']//a[contains(@href, '.img.gz')])" == 2
xpath "string((//details[@class='manual']//a[contains(@href, '.img.gz')])[1]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/allwinner/h700/gizlet-os-h700.img.gz"
xpath "string((//details[@class='manual']//a[contains(@href, '.img.gz')])[2]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/allwinner/h700-lpddr3/gizlet-os-h700-lpddr3.img.gz"

# TRIMUI Brick Pro uses the A133 image with no unsupported variants.
GET {{base}}/install/trimui-brick-pro?lang=en
HTTP 200
[Asserts]
xpath "string(//h1)" == "TRIMUI Brick Pro"
xpath "count(//li[@id='step-1']//li[@class='unfit'])" == 0
xpath "string(//details[@class='manual']//a[contains(@href, '.img.gz')]/@href)" == "https://gizlet.io/assets/releases/v0.2.10/soc/allwinner/a133/gizlet-os-a133.img.gz"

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
