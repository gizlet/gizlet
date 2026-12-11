import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPackage, manifestMismatches } from "../../src/check.ts";
import { MIN_UNPRIVILEGED, minUnprivileged } from "../../src/no-root.ts";
import { parseGizletToml, sameSpec } from "../../src/schema.ts";
import { bucketEnv, zip } from "./zip-fixture.ts";

const toml = (kind: "app" | "service", pkg: string) =>
  `id = "dev.test"\nname = "Test"\nversion = "1.0.0"\n${kind === "service" ? 'kind = "service"\n' : ""}[[packages]]\ntarget = "aarch64-unknown-linux-gnu"\ntier = "lite"\nentry = "bin/test"\n${pkg}`;

test("gizlet.toml: an app's rootfs", () => {
  assert.equal(parseGizletToml(toml("app", 'rootfs = "runtime.sqfs"')).packages[0]!.rootfs, "runtime.sqfs");
  assert.equal(parseGizletToml(toml("app", 'rootfs = "lib/root.sqfs"')).packages[0]!.rootfs, "lib/root.sqfs");
  assert.ok(!("rootfs" in parseGizletToml(toml("app", "")).packages[0]!), "left out when not declared");
  assert.throws(() => parseGizletToml(toml("service", 'rootfs = "runtime.sqfs"')), /packages\[0\]\.rootfs is for apps/);
  for (const bad of ['"../runtime.sqfs"', '"/runtime.sqfs"', '"a//b.sqfs"', '"./runtime.sqfs"', '""', "1", '["runtime.sqfs"]']) {
    assert.throws(() => parseGizletToml(toml("app", `rootfs = ${bad}`)), /packages\[0\]\.rootfs .* is not a canonical path inside the package/, bad);
  }
});

test("gizlet.toml: a service's capabilities", () => {
  assert.deepEqual(parseGizletToml(toml("service", 'capabilities = ["CAP_NET_ADMIN", "CAP_NET_RAW"]')).packages[0]!.capabilities, ["CAP_NET_ADMIN", "CAP_NET_RAW"]);
  assert.deepEqual(parseGizletToml(toml("service", 'capabilities = ["CAP_NET_BIND_SERVICE"]')).packages[0]!.capabilities, ["CAP_NET_BIND_SERVICE"]);
  assert.ok(!("capabilities" in parseGizletToml(toml("service", "capabilities = []")).packages[0]!), "none is the same as leaving it out");
  assert.throws(() => parseGizletToml(toml("app", 'capabilities = ["CAP_NET_ADMIN"]')), /packages\[0\]\.capabilities is for services/);
  assert.throws(() => parseGizletToml(toml("app", "capabilities = []")), /packages\[0\]\.capabilities is for services/);
  assert.throws(
    () => parseGizletToml(toml("service", 'capabilities = ["CAP_NET_ADMIN", "CAP_SYS_ADMIN"]')),
    /packages\[0\]\.capabilities\[1\] "CAP_SYS_ADMIN" is not allowed; a service may only declare CAP_NET_ADMIN, CAP_NET_BIND_SERVICE, CAP_NET_RAW/,
  );
  assert.throws(() => parseGizletToml(toml("service", 'capabilities = ["cap_net_admin"]')), /capabilities\[0\] "cap_net_admin" is not allowed/);
  assert.throws(() => parseGizletToml(toml("service", 'capabilities = ["CAP_NET_RAW", "CAP_NET_RAW"]')), /packages\[0\]\.capabilities lists CAP_NET_RAW twice/);
  assert.throws(() => parseGizletToml(toml("service", 'capabilities = "CAP_NET_ADMIN"')), /packages\[0\]\.capabilities must be a list/);
});

test("gizlet.toml: releases indexed before rootfs and capabilities keep the same spec", () => {
  for (const kind of ["app", "service"] as const) {
    const spec = parseGizletToml(toml(kind, ""));
    assert.ok(sameSpec(JSON.stringify(spec), spec));
  }
  const before = parseGizletToml(toml("app", ""));
  assert.ok(!sameSpec(JSON.stringify(before), parseGizletToml(toml("app", 'rootfs = "runtime.sqfs"'))), "adding rootfs is a change");
  const service = parseGizletToml(toml("service", ""));
  assert.ok(sameSpec(JSON.stringify(service), parseGizletToml(toml("service", "capabilities = []"))));
  assert.ok(!sameSpec(JSON.stringify(service), parseGizletToml(toml("service", 'capabilities = ["CAP_NET_ADMIN"]'))), "adding capabilities is a change");
});

const app = { id: "dev.test", name: "Test", version: "1.0.0", kind: "app" as const, runtime: 1, target: "aarch64-unknown-linux-gnu", tier: "lite", entry: "bin/test" };
const service = { ...app, kind: "service" as const };
const serviceManifest = { ...service, schema: 2 };

test("manifest.json: rootfs must match gizlet.toml and is for apps", () => {
  assert.deepEqual(manifestMismatches({ ...app, rootfs: "runtime.sqfs" }, { ...app, rootfs: "runtime.sqfs" }), []);
  assert.deepEqual(manifestMismatches(app, { ...app, rootfs: null }), []);
  assert.deepEqual(manifestMismatches(app, { ...app, rootfs: "runtime.sqfs" }), ['manifest.json has rootfs null, gizlet.toml says "runtime.sqfs"']);
  assert.deepEqual(manifestMismatches({ ...app, rootfs: "other.sqfs" }, { ...app, rootfs: "runtime.sqfs" }), ['manifest.json has rootfs "other.sqfs", gizlet.toml says "runtime.sqfs"']);
  assert.deepEqual(manifestMismatches({ ...app, rootfs: "../runtime.sqfs" }, app), ['manifest.json rootfs "../runtime.sqfs" is not a canonical path inside the package']);
  assert.deepEqual(manifestMismatches({ ...serviceManifest, rootfs: "runtime.sqfs" }, service), ["manifest.json rootfs is for apps and runtimes; a service has no root filesystem of its own"]);
});

test("manifest.json: capabilities must match gizlet.toml and are for services", () => {
  const both = ["CAP_NET_ADMIN", "CAP_NET_RAW"];
  assert.deepEqual(manifestMismatches({ ...serviceManifest, capabilities: both }, { ...service, capabilities: both }), []);
  assert.deepEqual(manifestMismatches({ ...serviceManifest, capabilities: ["CAP_NET_RAW", "CAP_NET_ADMIN"] }, { ...service, capabilities: both }), [], "order does not matter");
  assert.deepEqual(manifestMismatches({ ...serviceManifest, capabilities: [] }, service), [], "an empty list is none");
  assert.deepEqual(manifestMismatches(serviceManifest, { ...service, capabilities: ["CAP_NET_ADMIN"] }), ['manifest.json has capabilities [], gizlet.toml says ["CAP_NET_ADMIN"]']);
  assert.deepEqual(manifestMismatches({ ...serviceManifest, capabilities: both }, { ...service, capabilities: ["CAP_NET_ADMIN"] }), [
    'manifest.json has capabilities ["CAP_NET_ADMIN","CAP_NET_RAW"], gizlet.toml says ["CAP_NET_ADMIN"]',
  ]);
  assert.deepEqual(manifestMismatches({ ...app, capabilities: ["CAP_NET_ADMIN"] }, app), ["manifest.json capabilities is for services; an app runs with none"]);
  assert.deepEqual(manifestMismatches({ ...app, capabilities: [] }, app), ["manifest.json capabilities is for services; an app runs with none"]);
  assert.deepEqual(manifestMismatches({ ...serviceManifest, capabilities: ["CAP_SYS_ADMIN"] }, service), [
    'manifest.json capabilities[0] "CAP_SYS_ADMIN" is not allowed; a service may only declare CAP_NET_ADMIN, CAP_NET_BIND_SERVICE, CAP_NET_RAW',
  ]);
  assert.deepEqual(manifestMismatches({ ...serviceManifest, capabilities: ["CAP_NET_RAW", "CAP_NET_RAW"] }, service), ["manifest.json capabilities lists CAP_NET_RAW twice"]);
  assert.deepEqual(manifestMismatches({ ...serviceManifest, capabilities: "CAP_NET_RAW" }, service), ["manifest.json capabilities must be a list of CAP_NET_ADMIN, CAP_NET_BIND_SERVICE, CAP_NET_RAW"]);
});

/** The head of an aarch64 ELF executable. */
function elf(): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  const v = new DataView(b.buffer);
  v.setUint16(16, 2, true);
  v.setUint16(18, 183, true);
  return b;
}

const squashfs = () => Uint8Array.from([0x68, 0x73, 0x71, 0x73, ...new Uint8Array(92)]);
const withRootfs = { ...app, rootfs: "runtime.sqfs" };

async function check(files: Record<string, string | Uint8Array>, modes: Record<string, number> = {}, deflate = false) {
  const bytes = zip({ "manifest.json": JSON.stringify({ schema: 1, ...withRootfs }), "bin/test": elf(), ...files }, deflate, { "bin/test": 0o100755, ...modes });
  return checkPackage(bucketEnv({ k: bytes }), "k", "app.gzl", bytes.length, withRootfs);
}

test("a package's rootfs must be a SquashFS image stored as a regular file", async () => {
  assert.deepEqual(await check({ "runtime.sqfs": squashfs() }), { errors: [], warnings: [] });
  assert.deepEqual(await check({ "runtime.sqfs": squashfs() }, {}, true), { errors: [], warnings: [] }, "deflated");
  assert.deepEqual((await check({})).errors, ['app.gzl has no rootfs file "runtime.sqfs"']);
  assert.deepEqual((await check({ "runtime.sqfs/": "", "runtime.sqfs/bin": "x" })).errors, ['app.gzl has no rootfs file "runtime.sqfs"'], "a folder");
  assert.deepEqual((await check({ "runtime.sqfs": squashfs() }, { "runtime.sqfs": 0o040755 })).errors, ['app.gzl rootfs "runtime.sqfs" is not a regular file']);
  assert.deepEqual((await check({ "runtime.sqfs": "not an image" })).errors, ['app.gzl rootfs "runtime.sqfs" is not a SquashFS image']);
  assert.deepEqual((await check({ "runtime.sqfs": "" })).errors, ['app.gzl rootfs "runtime.sqfs" is not a SquashFS image'], "empty");
});

test("min_unprivileged: installs below a gizlet's lowest release without root", () => {
  for (const [key, min] of Object.entries(MIN_UNPRIVILEGED)) {
    assert.equal(key, key.toLowerCase(), `${key} is in lower case`);
    assert.ok(!min.includes("-"), `${key}'s minimum ${min} is a stable release`);
  }
  const table = { "github.com/gizlet/retroarch": "1.22.2.1", "gizlet.io/someone/tunnel": "0.3.0-dev.4" };
  assert.equal(minUnprivileged("github.com/gizlet/retroarch", "1.22.2", table), "1.22.2.1");
  assert.equal(minUnprivileged("github.com/gizlet/retroarch", "1.22.2.1-dev.3", table), "1.22.2.1", "a prerelease of the minimum is below it");
  assert.equal(minUnprivileged("github.com/gizlet/retroarch", "1.22.2.1", table), null);
  assert.equal(minUnprivileged("github.com/gizlet/retroarch", "1.23.0", table), null);
  assert.equal(minUnprivileged("github.com/Gizlet/RetroArch", "1.0.0", table), "1.22.2.1", "keys are case-insensitive");
  assert.equal(minUnprivileged("gizlet.io/someone/tunnel", "0.3.0-dev.3", table), "0.3.0-dev.4");
  assert.equal(minUnprivileged("gizlet.io/someone/tunnel", "0.3.0-dev.7", table), null);
  assert.equal(minUnprivileged("gizlet.io/someone/tunnel", "0.3.0", table), null);
  assert.equal(minUnprivileged("github.com/gizlet/overeaten", "0.0.1", table), null, "not listed");
  assert.equal(minUnprivileged("constructor", "0.0.1", table), null, "only the table's own keys");
  assert.equal(minUnprivileged("github.com/gizlet/retroarch", "1.22.2.6"), "1.22.2.7", "the shipped table");
  assert.equal(minUnprivileged("github.com/gizlet/retroarch", "1.22.2.7-dev.26"), "1.22.2.7");
  assert.equal(minUnprivileged("github.com/gizlet/retroarch", "1.22.2.7"), null);
  assert.equal(minUnprivileged("github.com/gizlet/overeaten", "0.0.1"), null, "a gizlet that never needed root");
});
