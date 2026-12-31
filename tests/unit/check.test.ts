import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPackage, hostedGameProblem, iconImageProblem, landingName, manifestKind, manifestMismatches, parseManifest, pathProblem, WEB_TARGET } from "../../src/check.ts";
import { bucketEnv, zip } from "./zip-fixture.ts";

test("hosted game entries must be valid import-free core Wasm", () => {
  const header = [0, 97, 115, 109, 1, 0, 0, 0];
  assert.equal(hostedGameProblem(Uint8Array.from(header)), null);
  const type = [1, 4, 1, 96, 0, 0];
  const imported = [2, 7, 1, 1, 103, 1, 107, 0, 0];
  assert.match(hostedGameProblem(Uint8Array.from([...header, ...type, ...imported]))!, /zero imports/);
  assert.match(hostedGameProblem(Uint8Array.from([...header, 2, 127]))!, /not a valid/);
  assert.match(hostedGameProblem(new Uint8Array(4 * 1024 * 1024 + 1))!, /4 MiB/);
});

const expected = { id: "dev.test", name: "Test", version: "1.0.0", kind: "app" as const, runtime: 1, target: "aarch64-unknown-linux-gnu", tier: "lite", entry: "bin/game" };

test("manifest.json: must be a JSON object", () => {
  assert.deepEqual(parseManifest('{"id": "dev.test"}'), { id: "dev.test" });
  assert.throws(() => parseManifest("id = 'dev.test'"), /not valid JSON/);
  assert.throws(() => parseManifest("[1]"), /not a JSON object/);
  assert.throws(() => parseManifest("null"), /not a JSON object/);
});

test("manifest.json: must match gizlet.toml, runtime defaulting to 1", () => {
  const { runtime: _, ...rest } = expected;
  assert.deepEqual(manifestMismatches({ ...rest, color: "#000000" }, expected), []);
  assert.deepEqual(manifestMismatches({ ...expected, tier: "full", entry: "game" }, expected), [
    'manifest.json has tier "full", gizlet.toml says "lite"',
    'manifest.json has entry "game", gizlet.toml says "bin/game"',
  ]);
  assert.deepEqual(manifestMismatches({ ...expected, runtime: "1" }, expected), ['manifest.json has runtime "1", gizlet.toml says 1']);
  assert.equal(manifestMismatches({}, expected).length, 6);
});

test("manifest.json: a service's settings must match gizlet.toml", () => {
  const service = { ...expected, schema: 2, kind: "service" as const };
  assert.deepEqual(manifestMismatches({ ...service, settings: "bin/settings" }, { ...service, settings: "bin/settings" }), []);
  assert.deepEqual(manifestMismatches(service, { ...service, settings: null }), []);
  assert.deepEqual(manifestMismatches(service, { ...service, settings: "bin/settings" }), ['manifest.json has settings null, gizlet.toml says "bin/settings"']);
  assert.deepEqual(manifestMismatches({ ...service, settings: "bin/other" }, service), ['manifest.json has settings "bin/other", gizlet.toml says null']);
});

test("manifest.json: background must match gizlet.toml, missing meaning none", () => {
  const audio = { ...expected, background: ["audio"] };
  assert.deepEqual(manifestMismatches({ ...expected, background: ["audio"] }, audio), []);
  assert.deepEqual(manifestMismatches(expected, expected), []);
  assert.deepEqual(manifestMismatches({ ...expected, background: [] }, expected), []);
  assert.deepEqual(manifestMismatches(expected, { ...expected, background: [] }), []);
  assert.deepEqual(manifestMismatches(expected, audio), ['manifest.json has background [], gizlet.toml says ["audio"]']);
  assert.deepEqual(manifestMismatches({ ...expected, background: ["audio"] }, expected), ['manifest.json has background ["audio"], gizlet.toml says []']);
  assert.deepEqual(manifestMismatches({ ...expected, background: "audio" }, audio), ['manifest.json has background "audio", gizlet.toml says ["audio"]']);
  assert.deepEqual(manifestMismatches({ ...expected, background: null }, expected), ['manifest.json has background null, gizlet.toml says []']);
});

test("manifest.json: permissions must match gizlet.toml as a set, each once, missing meaning none", () => {
  const launcher = { ...expected, permissions: ["apps.read", "apps.launch"] };
  assert.deepEqual(manifestMismatches({ ...expected, permissions: ["apps.read", "apps.launch"] }, launcher), []);
  // The order grants nothing more or less.
  assert.deepEqual(manifestMismatches({ ...expected, permissions: ["apps.launch", "apps.read"] }, launcher), []);
  assert.deepEqual(manifestMismatches(expected, expected), []);
  assert.deepEqual(manifestMismatches({ ...expected, permissions: [] }, expected), []);
  assert.deepEqual(manifestMismatches(expected, { ...expected, permissions: [] }), []);
  assert.deepEqual(manifestMismatches(expected, launcher), ['manifest.json has permissions [], gizlet.toml says ["apps.launch","apps.read"]']);
  assert.deepEqual(manifestMismatches({ ...expected, permissions: ["apps.read"] }, launcher), ['manifest.json has permissions ["apps.read"], gizlet.toml says ["apps.launch","apps.read"]']);
  assert.deepEqual(manifestMismatches({ ...expected, permissions: ["apps.read", "fs.external"] }, launcher), ['manifest.json has permissions ["apps.read","fs.external"], gizlet.toml says ["apps.launch","apps.read"]']);
  // Gizlet OS refuses a manifest that names one twice, and reads only a list of strings.
  assert.deepEqual(manifestMismatches({ ...expected, permissions: ["apps.read", "apps.launch", "apps.read"] }, launcher), ['manifest.json lists the permission "apps.read" twice']);
  assert.deepEqual(manifestMismatches({ ...expected, permissions: "apps.read" }, { ...expected, permissions: ["apps.read"] }), ['manifest.json has permissions "apps.read", gizlet.toml says ["apps.read"]']);
  assert.deepEqual(manifestMismatches({ ...expected, permissions: null }, expected), ["manifest.json has permissions null, gizlet.toml says []"]);
  assert.deepEqual(manifestMismatches({ ...expected, permissions: [1] }, expected), ["manifest.json has permissions [1], gizlet.toml says []"]);
});

test("manifest.json: desktop_session must be valid and match gizlet.toml", () => {
  const guarded = { ...expected, desktop_session: "guarded" as const };
  const container = { ...expected, rootfs: "desktop.sqfs", desktop_session: "container" as const };
  assert.deepEqual(manifestMismatches({ ...expected, desktop_session: "guarded" }, guarded), []);
  assert.deepEqual(manifestMismatches({ ...expected, rootfs: "desktop.sqfs", desktop_session: "container" }, container), []);
  assert.deepEqual(manifestMismatches(expected, expected), []);
  assert.deepEqual(manifestMismatches({ ...expected, desktop_session: null }, expected), []);
  assert.deepEqual(manifestMismatches(expected, guarded), ['manifest.json has desktop_session null, gizlet.toml says "guarded"']);
  assert.deepEqual(manifestMismatches({ ...expected, desktop_session: "guarded" }, expected), ['manifest.json has desktop_session "guarded", gizlet.toml says null']);
  assert.deepEqual(manifestMismatches({ ...expected, desktop_session: "container" }, { ...expected, desktop_session: "container" as const }), [
    'manifest.json desktop_session "container" requires rootfs',
  ]);
  assert.deepEqual(manifestMismatches({ ...expected, desktop_session: "xfce" }, guarded), ['manifest.json desktop_session "xfce" must be one of guarded, container']);
  const service = { ...expected, schema: 2, kind: "service" as const };
  assert.deepEqual(manifestMismatches({ ...service, desktop_session: "guarded" }, service), ["manifest.json desktop_session is for apps; a service has none"]);
});

test("manifest.json: schema 1 (or none) is an app, schema 2 and 3 name their kind", () => {
  assert.equal(manifestKind({}), "app");
  assert.equal(manifestKind({ schema: 1 }), "app");
  assert.equal(manifestKind({ schema: 1, kind: "app" }), "app");
  assert.equal(manifestKind({ schema: 2, kind: "app" }), "app");
  assert.equal(manifestKind({ schema: 2, kind: "service" }), "service");
  assert.equal(manifestKind({ schema: 3, kind: "app" }), "app");
  assert.equal(manifestKind({ schema: 3, kind: "service" }), "service");
  assert.equal(manifestKind({ schema: 3, kind: "runtime" }), "runtime");
  assert.deepEqual(manifestKind({ schema: 1, kind: "service" }), { problem: 'manifest.json schema 1 is always an app, but it has kind "service"; use schema 2' });
  assert.deepEqual(manifestKind({ schema: 2 }), { problem: "manifest.json schema 2 must name its kind (app or service)" });
  assert.deepEqual(manifestKind({ schema: 2, kind: "rom" }), { problem: 'manifest.json has kind "rom", not app or service' });
  assert.deepEqual(manifestKind({ schema: 2, kind: "runtime" }), { problem: 'manifest.json has kind "runtime", not app or service' });
  assert.deepEqual(manifestKind({ schema: 3 }), { problem: "manifest.json schema 3 must name its kind (app, service or runtime)" });
  assert.deepEqual(manifestKind({ schema: 3, kind: "rom" }), { problem: 'manifest.json has kind "rom", not app, service or runtime' });
  assert.equal(manifestKind({ schema: 4, kind: "app" }), "app");
  assert.equal(manifestKind({ schema: 4, kind: "service" }), "service");
  assert.deepEqual(manifestKind({ schema: 4 }), { problem: "manifest.json schema 4 must name its kind (app or service)" });
  assert.deepEqual(manifestKind({ schema: 4, kind: "runtime" }), { problem: 'manifest.json schema 4 has kind "runtime", not app or service' });
  assert.equal(manifestKind({ schema: 5, kind: "app" }), "app");
  assert.equal(manifestKind({ schema: 5, kind: "service" }), "service");
  assert.deepEqual(manifestKind({ schema: 5 }), { problem: "manifest.json schema 5 must name its kind (app or service)" });
  assert.deepEqual(manifestKind({ schema: 5, kind: "runtime" }), { problem: 'manifest.json schema 5 has kind "runtime", not app or service' });
  assert.deepEqual(manifestKind({ schema: 6, kind: "app" }), { problem: "manifest.json has schema 6; only 1, 2, 3, 4 and 5 are supported" });
  assert.deepEqual(manifestKind({ schema: "2", kind: "app" }), { problem: 'manifest.json has schema "2"; only 1, 2, 3, 4 and 5 are supported' });
});

test("manifest.json: its kind must match gizlet.toml", () => {
  const service = { ...expected, kind: "service" as const };
  const { runtime: _, kind: __, ...rest } = expected;
  assert.deepEqual(manifestMismatches({ schema: 2, kind: "service", ...rest }, service), []);
  assert.deepEqual(manifestMismatches({ schema: 2, kind: "app", ...rest }, expected), []);
  assert.deepEqual(manifestMismatches({ schema: 1, ...rest }, service), ['manifest.json is an app, gizlet.toml says kind "service"']);
  assert.deepEqual(manifestMismatches({ schema: 2, kind: "service", ...rest }, expected), ['manifest.json is a service, gizlet.toml says kind "app"']);
  assert.deepEqual(manifestMismatches({ schema: 2, ...rest }, expected), ["manifest.json schema 2 must name its kind (app or service)"]);
});

test("zip paths must be canonical", () => {
  for (const ok of ["game", "assets/", "assets/level.txt", "a/b/c.png", ".hidden", "a..b"]) assert.equal(pathProblem(ok), null, ok);
  for (const bad of ["", "./game", "a/./b", "a//b", "/etc/passwd", "a/../b", "..", "a\\b", "C:/x", "a\nb", "assets//"]) assert.notEqual(pathProblem(bad), null, JSON.stringify(bad));
});

test("names that extract to the same place collide", () => {
  assert.equal(landingName("game"), landingName("Game"));
  assert.equal(landingName("assets/"), landingName("assets"));
  assert.equal(landingName("caf\u00e9"), landingName("cafe\u0301"));
  assert.notEqual(landingName("game"), landingName("game2"));
});

test("manifest.json: icon must be declared when gizlet.toml declares one and use a canonical image path", () => {
  const withIcon = { ...expected, icon: true };
  assert.deepEqual(manifestMismatches({ ...expected, icon: "icon.png" }, withIcon), []);
  assert.deepEqual(manifestMismatches({ ...expected, icon: "assets/icon.webp" }, withIcon), []);
  assert.deepEqual(manifestMismatches({ ...expected, icon: "icon.jpg" }, withIcon), []);
  assert.deepEqual(manifestMismatches(expected, withIcon), ["manifest.json has no icon, but gizlet.toml declares one"]);
  assert.deepEqual(manifestMismatches({ ...expected, icon: null }, withIcon), ["manifest.json has no icon, but gizlet.toml declares one"]);
  // Services with gizlet.toml icon must also declare icon in manifest.json.
  const serviceWithIcon = { ...expected, schema: 2, kind: "service" as const, icon: true };
  assert.deepEqual(manifestMismatches({ ...serviceWithIcon, icon: undefined }, serviceWithIcon), ["manifest.json has no icon, but gizlet.toml declares one"]);
  // Runtimes and web packages may omit manifest.icon even when gizlet.toml has an icon.
  const runtimeWithIcon = { ...expected, kind: "runtime" as const, entry: null, rootfs: "rt.sqfs", icon: true };
  assert.deepEqual(manifestMismatches({ schema: 3, kind: "runtime", id: expected.id, name: expected.name, version: expected.version, target: expected.target, tier: expected.tier, rootfs: "rt.sqfs" }, runtimeWithIcon), []);
  const webWithIcon = { ...expected, target: WEB_TARGET, entry: "index.html", icon: true };
  assert.deepEqual(manifestMismatches({ ...expected, target: WEB_TARGET, entry: "index.html" }, webWithIcon), []);
  // Invalid icon values are rejected even when gizlet.toml declares no icon.
  for (const bad of ["", "./icon.png", "../icon.png", "/icon.png", "icon.png/", "icon.txt", "icon.svg", 123, ["icon.png"]]) {
    assert.match(manifestMismatches({ ...expected, icon: bad }, expected).join("; "), /canonical relative \.png, \.jpg or \.webp path/);
  }
});

test("manifest.json: optional metadata fields must match device-expected types", () => {
  assert.deepEqual(
    manifestMismatches(
      {
        ...expected,
        color: "#7b4dff",
        description: "A test app.",
        names: { "zh-CN": "测试" },
        descriptions: { "zh-CN": "测试简介" },
        category: "game",
        tags: ["arcade"],
        memory_tier: "heavy",
      },
      expected,
    ),
    [],
  );
  assert.deepEqual(manifestMismatches({ ...expected, color: "red" }, expected), ['manifest.json color "red" must be #RRGGBB']);
  assert.deepEqual(manifestMismatches({ ...expected, color: 123 }, expected), ["manifest.json color 123 must be #RRGGBB"]);
  assert.deepEqual(manifestMismatches({ ...expected, description: 42 }, expected), ["manifest.json description must be a string"]);
  assert.deepEqual(manifestMismatches({ ...expected, names: ["Test"] }, expected), ["manifest.json names must be an object mapping language tags to strings"]);
  assert.deepEqual(manifestMismatches({ ...expected, names: { "zh-CN": 1 } }, expected), ["manifest.json names must be an object mapping language tags to strings"]);
  assert.deepEqual(manifestMismatches({ ...expected, descriptions: { "": "empty key" } }, expected), ["manifest.json descriptions must be an object mapping language tags to strings"]);
  assert.deepEqual(manifestMismatches({ ...expected, category: "" }, expected), ["manifest.json category must be a non-empty string"]);
  assert.deepEqual(manifestMismatches({ ...expected, category: 1 }, expected), ["manifest.json category must be a non-empty string"]);
  assert.deepEqual(manifestMismatches({ ...expected, tags: "arcade" }, expected), ["manifest.json tags must be a list of strings"]);
  assert.deepEqual(manifestMismatches({ ...expected, tags: [1] }, expected), ["manifest.json tags must be a list of strings"]);
  assert.deepEqual(manifestMismatches({ ...expected, memory_tier: true }, expected), ["manifest.json memory_tier must be a string"]);
});

test("iconImageProblem accepts PNG, JPEG and WebP magic headers and rejects others", () => {
  assert.equal(iconImageProblem(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), null);
  assert.equal(iconImageProblem(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), null);
  assert.equal(iconImageProblem(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), null);
  assert.match(iconImageProblem(new TextEncoder().encode("not an image"))!, /PNG, JPEG or WebP/);
  assert.match(iconImageProblem(new Uint8Array([0x89, 0x50]))!, /PNG, JPEG or WebP/);
});

test("checkPackage verifies manifest.icon declaration, presence in archive, and image header", async () => {
  const elf = new Uint8Array(64);
  elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 0);
  elf[16] = 2;
  elf[18] = 183;
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const withIcon = { ...expected, icon: true };

  // Package bundles icon.png at root, but manifest.json forgot `"icon": "icon.png"` (Topic #73 repro).
  const omittedZip = zip(
    { "manifest.json": JSON.stringify(expected), "bin/game": elf, "icon.png": png },
    false,
    { "bin/game": 0o100755 },
  );
  const omittedRes = await checkPackage(bucketEnv({ "omitted.gzl": omittedZip }), "omitted.gzl", "omitted.gzl", omittedZip.length, withIcon);
  assert.deepEqual(omittedRes.errors, ["omitted.gzl manifest.json has no icon, but gizlet.toml declares one"]);

  // manifest.json declares `"icon": "icon.png"`, but the archive does not contain it.
  const missingFileZip = zip(
    { "manifest.json": JSON.stringify({ ...expected, icon: "icon.png" }), "bin/game": elf },
    false,
    { "bin/game": 0o100755 },
  );
  const missingFileRes = await checkPackage(bucketEnv({ "missing.gzl": missingFileZip }), "missing.gzl", "missing.gzl", missingFileZip.length, withIcon);
  assert.deepEqual(missingFileRes.errors, ['missing.gzl has no icon file "icon.png"']);

  // manifest.json declares `"icon": "icon.png"`, but the file is not a valid image.
  const badBytesZip = zip(
    { "manifest.json": JSON.stringify({ ...expected, icon: "icon.png" }), "bin/game": elf, "icon.png": "<html>404</html>" },
    false,
    { "bin/game": 0o100755 },
  );
  const badBytesRes = await checkPackage(bucketEnv({ "bad.gzl": badBytesZip }), "bad.gzl", "bad.gzl", badBytesZip.length, withIcon);
  assert.deepEqual(badBytesRes.errors, ['bad.gzl icon "icon.png" is not a PNG, JPEG or WebP image']);

  // Valid icon declaration + valid PNG file passes cleanly.
  const okZip = zip(
    { "manifest.json": JSON.stringify({ ...expected, icon: "icon.png" }), "bin/game": elf, "icon.png": png },
    false,
    { "bin/game": 0o100755 },
  );
  const okRes = await checkPackage(bucketEnv({ "ok.gzl": okZip }), "ok.gzl", "ok.gzl", okZip.length, withIcon);
  assert.deepEqual(okRes, { errors: [], warnings: [] });
});
