# Apps and services that run without root (docs/gizlet-toml.md#users-and-permissions): an app's
# `rootfs` and a service's `capabilities` in gizlet.toml and manifest.json.

# An app with its own SquashFS root filesystem passes its checks.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/rootfs-app
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/rootfs-app/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"
jsonpath "$.warnings" count == 0

# A `rootfs` that is not a SquashFS image fails them.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/rootfs-text
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/rootfs-text/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "failed"
jsonpath "$.error" contains "rootfs \"runtime.sqfs\" is not a SquashFS image"

# A service with a network capability passes.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/net-service
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/net-service/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# An app whose manifest.json declares capabilities fails, though its gizlet.toml declares none.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/app-with-capabilities
HTTP 200

GET {{base}}/api/v1/gizlets/github.com/fixture-org/app-with-capabilities/releases/v1.0.0
[Options]
retry: 40
retry-interval: 250ms
HTTP 200
[Asserts]
jsonpath "$.status" == "failed"
jsonpath "$.error" contains "manifest.json capabilities is for services; an app runs with none"

# A service that asks for any other capability is refused at publish.
GET {{fixture}}/token?repo=fixture-org/sys-admin-service&ref=refs/tags/v1.0.0
HTTP 200
[Captures]
sys_admin_token: jsonpath "$.value"

POST {{base}}/api/v1/publish
Authorization: Bearer {{sys_admin_token}}
{}
HTTP 422
[Asserts]
jsonpath "$.error.code" == "invalid_index"
jsonpath "$.error.message" contains "packages[0].capabilities[0] \"CAP_SYS_ADMIN\" is not allowed; a service may only declare CAP_NET_ADMIN, CAP_NET_BIND_SERVICE, CAP_NET_RAW"

# With src/no-root.ts empty, no update carries min_unprivileged.
GET {{base}}/api/v1/gizlets/github.com/fixture-org/rootfs-app/install?target=aarch64-unknown-linux-gnu&tier=lite
HTTP 200
[Captures]
rootfs_repository_id: jsonpath "$.repository_id"

POST {{base}}/api/v1/updates
{"target": "aarch64-unknown-linux-gnu", "tier": "lite", "installed": [{"repo": "github.com/fixture-org/rootfs-app", "repository_id": {{rootfs_repository_id}}, "id": "dev.fixture.rootfsapp", "version": "0.9.0"}]}
HTTP 200
[Asserts]
jsonpath "$.gizlets[0].status" == "update"
jsonpath "$.gizlets[0].version" == "1.0.0"
jsonpath "$.gizlets[0].min_unprivileged" not exists
