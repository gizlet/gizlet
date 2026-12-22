# Wants: handhelds people ask Gizlet OS to support, one want per account and handheld.

GET {{base}}/api/v1/handhelds
HTTP 200
[Asserts]
jsonpath "$.handhelds" count > 10
jsonpath "$.handhelds[?(@.id == 'r36s')].status" == "released"
jsonpath "$.handhelds[?(@.id == 'r36max2')].status" == "released"
jsonpath "$.handhelds[?(@.id == 'r35s')].status" == "voting"
jsonpath "$.handhelds[?(@.id == 'r35s')].wants" == 0

GET {{base}}/api/v1/handhelds?status=supported
HTTP 200
[Asserts]
jsonpath "$.handhelds" count == 22
jsonpath "$.handhelds[*].id" contains "r36s"
jsonpath "$.handhelds[*].id" contains "r36max2"
jsonpath "$.handhelds[*].id" contains "k36"
jsonpath "$.handhelds[*].id" contains "rgb20s"
jsonpath "$.handhelds[*].id" contains "rgb10x"
jsonpath "$.handhelds[*].id" contains "rg353v"
jsonpath "$.handhelds[*].id" contains "rg40xxh"
jsonpath "$.handhelds[*].id" contains "rg-35xx-pro"
jsonpath "$.handhelds[*].id" contains "trimui-brick-pro"
jsonpath "$.handhelds[0].can_vote" == false
jsonpath "$.handhelds[1].can_vote" == false
jsonpath "$.handhelds[?(@.id == 'r36s')].download_url" endsWith "/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz"
jsonpath "$.handhelds[?(@.id == 'r36max2')].download_url" endsWith "/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz"
jsonpath "$.handhelds[?(@.id == 'rg353v')].download_url" endsWith "/soc/rockchip/rk3566/gizlet-os-rk3566.img.gz"
jsonpath "$.handhelds[?(@.id == 'rg-35xx-pro')].download_url" endsWith "/soc/allwinner/h700/gizlet-os-h700.img.gz"
jsonpath "$.handhelds[?(@.id == 'trimui-brick-pro')].download_url" endsWith "/soc/allwinner/a133/gizlet-os-a133.img.gz"

GET {{base}}/api/v1/handhelds?status=released&soc=rk3566
HTTP 200
[Asserts]
jsonpath "$.total" == 5
jsonpath "$.soc" == "rk3566"
jsonpath "$.soc_groups[?(@.id == 'rk3326')].count" == 5
jsonpath "$.soc_groups[?(@.id == 'rk3566')].count" == 5
jsonpath "$.soc_groups[?(@.id == 'h700')].count" == 11
jsonpath "$.soc_groups[?(@.id == 'a133')].count" == 1

GET {{base}}/api/v1/handhelds?status=released&q=max+2
HTTP 200
[Asserts]
jsonpath "$.handhelds" count == 1
jsonpath "$.handhelds[0].id" == "r36max2"
jsonpath "$.handhelds[0].name" == "R36MAX2"
jsonpath "$.handhelds[0].screen" == "4.5\", 1024×768"

GET {{base}}/api/v1/handhelds?status=soon
HTTP 400

# Signed out: nothing to read or change.
GET {{base}}/api/v1/me/wants
HTTP 401

PUT {{base}}/api/v1/me/wants/r35s
HTTP 401

# Better Auth allows 3 sign-ups from one address within 10 s of the last one. 08-marks has just
# made two and the device simulation makes one after this file, so let the window lapse first.
POST {{base}}/api/v1/auth/sign-up/email
Origin: {{site}}
[Options]
delay: 10000
{"email": "wanter-{{run}}@example.com", "password": "correct horse battery", "name": "Wanter", "callbackURL": "/account"}
HTTP 200

GET {{base}}/api/v1/dev/mail?to=wanter-{{run}}@example.com
HTTP 200
[Captures]
wanter_verify: jsonpath "$.link" regex "token=([^&]+)"

GET {{base}}/api/v1/auth/verify-email?token={{wanter_verify}}&callbackURL=%2Faccount
HTTP 302
[Captures]
wanter: header "set-auth-token"

GET {{base}}/api/v1/me/wants
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.wants" count == 0

PUT {{base}}/api/v1/me/wants/r35s
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.handheld" == "r35s"
jsonpath "$.wanted" == true
jsonpath "$.wants" == 1

# Wanting it again changes nothing.
PUT {{base}}/api/v1/me/wants/r35s
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants" == 1

# The site's own pages call it on gizlet.io.
PUT {{base}}/api/v1/me/wants/r36h
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.handheld" == "r36h"
jsonpath "$.wants" == 1

PUT {{base}}/api/v1/me/wants/r36s
Authorization: Bearer {{wanter}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "supported"
jsonpath "$.error.message" contains "/install/r36s"

PUT {{base}}/api/v1/me/wants/r36max2
Authorization: Bearer {{wanter}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "supported"
jsonpath "$.error.message" contains "/install/r36max2"

PUT {{base}}/api/v1/me/wants/rg40xxh
Authorization: Bearer {{wanter}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "supported"
jsonpath "$.error.message" contains "/install/rg40xxh"

PUT {{base}}/api/v1/me/wants/trimui-brick-pro
Authorization: Bearer {{wanter}}
HTTP 409
[Asserts]
jsonpath "$.error.code" == "supported"
jsonpath "$.error.message" contains "/install/trimui-brick-pro"

PUT {{base}}/api/v1/me/wants/gameboy
Authorization: Bearer {{wanter}}
HTTP 404

GET {{base}}/api/v1/me/wants
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants" count == 2
jsonpath "$.wants[*].id" contains "r35s"
jsonpath "$.wants[*].id" contains "r36h"
jsonpath "$.wants[?(@.id == 'r35s')].name" == "R35S"
jsonpath "$.wants[?(@.id == 'r35s')].wants" == 1
jsonpath "$.wants[0].wanted_at" isIsoDate

GET {{base}}/api/v1/handhelds
HTTP 200
[Asserts]
jsonpath "$.handhelds[?(@.id == 'r35s')].wants" == 1

# The table shows how many want each handheld, and has the sign-in dialog for signed-out visitors.
GET {{base}}/install?status=all&lang=en
HTTP 200
[Asserts]
xpath "string(//button[@data-device='r35s']/span[@class='want-n'])" == "1"
xpath "string(//button[@data-device='r35s']/@aria-label)" contains "1 person wants it"
xpath "string(//button[@data-device='rg351p']/span[@class='want-n'])" == "0"
xpath "string(//button[@data-device='r35s']/@data-name)" == "R35S"
xpath "count(//dialog[@id='want-signin']//a[starts-with(@href, '/login?next=')])" == 1

GET {{base}}/install?status=all&lang=zh-CN
HTTP 200
[Asserts]
xpath "string(//button[@data-device='r36h']/span[@class='want-n'])" == "1"

# The account page draws each as a card, newest first, with how many want it.
GET {{base}}/account?lang=en
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
xpath "string((//section[@id='panel-handhelds']//h2)[1])" == "Signed-in handhelds"
xpath "string((//section[@id='panel-handhelds']//h2)[2])" == "Handhelds you want"
xpath "count(//ul[@id='handheld-devices']/li)" == 0
xpath "boolean(//p[@id='no-handheld-devices'])" == true
xpath "count(//ul[@id='wants']/li)" == 2
xpath "string(//ul[@id='wants']/li[1]//h3)" == "R36H"
xpath "count(//ul[@id='wants']//div[contains(@class, 'handheld')])" == 2
xpath "string(//ul[@id='wants']/li[2]//button[contains(@class, 'unwant')]/@data-handheld)" == "r35s"
xpath "string(//a[@id='tab-handhelds']/span[@class='n'])" == "2"

DELETE {{base}}/api/v1/me/wants/r35s
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wanted" == false
jsonpath "$.wants" == 0

DELETE {{base}}/api/v1/me/wants/r35s
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants" == 0

DELETE {{base}}/api/v1/me/wants/gameboy
Authorization: Bearer {{wanter}}
HTTP 404

GET {{base}}/api/v1/me/wants
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants" count == 1
jsonpath "$.wants[0].id" == "r36h"

PUT {{base}}/api/v1/me/wants/batlexp-g350
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants" == 1

PUT {{base}}/api/v1/me/wants/batlexp-g350
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants" == 1

GET {{base}}/api/v1/handhelds?status=all
HTTP 200
[Asserts]
jsonpath "$.handhelds[0].id" == "r36h"
jsonpath "$.handhelds[0].wants" == 1
jsonpath "$.total" == 10

GET {{base}}/api/v1/handhelds?status=catalog
HTTP 200
[Asserts]
jsonpath "$.total" == 573
jsonpath "$.pages" == 15
jsonpath "$.soc" == null
jsonpath "$.soc_groups[0].id" == "rk3326"
jsonpath "$.soc_groups[0].os_deck" == "rk3326"
jsonpath "$.handhelds[0].id" == "batlexp-g350"
jsonpath "$.handhelds[0].soc_group" == "rk3326"
jsonpath "$.handhelds[0].wants" == 1
jsonpath "$.handhelds[*].id" not contains "r36h"
jsonpath "$.handhelds[*].id" not contains "k36"
jsonpath "$.handhelds[*].id" not contains "rgb20s"
jsonpath "$.handhelds[*].id" not contains "rgb10x"
jsonpath "$.handhelds[*].id" not contains "r36s"
jsonpath "$.handhelds[*].id" not contains "rg353v"
jsonpath "$.handhelds[*].id" not contains "rg-353m"
jsonpath "$.handhelds[*].id" not contains "rg-35xx-pro"
jsonpath "$.handhelds[*].id" not contains "wiki:R36MAX_2"
jsonpath "$.handhelds[*].id" not contains "wiki:GameForce_Chi"
jsonpath "$.handhelds[*].id" not contains "wiki:Anbernic_RG_ARC"

GET {{base}}/api/v1/handhelds?status=unpicked&soc=rk3566
HTTP 200
[Asserts]
jsonpath "$.soc" == "rk3566"
jsonpath "$.total" > 20
jsonpath "$.handhelds[0].soc_group" == "rk3566"

GET {{base}}/api/v1/handhelds?status=unpicked&soc=bogus
HTTP 400

GET {{base}}/api/v1/handhelds/catalog
HTTP 200
[Asserts]
jsonpath "$.soc_groups[0].id" == "rk3326"
jsonpath "$.soc_groups[1].id" == "rk3566"
jsonpath "$.soc_groups[1].os_deck" == "rk3566"
jsonpath "$.soc_groups[2].id" == "h700"
jsonpath "$.soc_groups[3].id" == "a133"
jsonpath "$.handhelds[?(@.id == 'r36s')].soc_group" == "rk3326"
jsonpath "$.handhelds[?(@.id == 'rg353v')].soc_group" == "rk3566"
jsonpath "$.handhelds[?(@.id == 'rg40xxh')].soc_group" == "h700"
jsonpath "$.handhelds[?(@.id == 'trimui-brick-pro')].soc_group" == "a133"

GET {{base}}/install?status=catalog&lang=en
HTTP 200
[Asserts]
xpath "string((//li[@data-search])[1]//button/@data-device)" == "batlexp-g350"
xpath "count(//button[@data-device='r36h'])" == 0
xpath "count(//button[@data-device='k36'])" == 0
xpath "string(//button[@data-device='batlexp-g350']/span[@class='want-n'])" == "1"

GET {{base}}/api/v1/me/wants
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants[0].id" == "batlexp-g350"

DELETE {{base}}/api/v1/me/wants/batlexp-g350
Authorization: Bearer {{wanter}}
HTTP 200
[Asserts]
jsonpath "$.wants" == 0
