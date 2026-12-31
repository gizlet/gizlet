import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compareVersions, DEFAULT_APP_PACKAGE_LIMIT_BYTES, normalizeAppPackageLimit, parseGizletToml, PERMISSIONS, sameSpec, storedSpec, totalPackageBytes } from "../../src/schema.ts";

test("user app package limits normalize in bytes", () => {
  assert.equal(DEFAULT_APP_PACKAGE_LIMIT_BYTES, 100 * 1024 * 1024);
  assert.equal(normalizeAppPackageLimit(1024 * 1024 * 1024), 1024 * 1024 * 1024);
  assert.equal(normalizeAppPackageLimit(null), DEFAULT_APP_PACKAGE_LIMIT_BYTES);
  assert.equal(normalizeAppPackageLimit(0), DEFAULT_APP_PACKAGE_LIMIT_BYTES);
  assert.equal(totalPackageBytes([40 * 1024 * 1024, 60 * 1024 * 1024]), DEFAULT_APP_PACKAGE_LIMIT_BYTES);
  assert.ok(totalPackageBytes([40 * 1024 * 1024, 60 * 1024 * 1024 + 1]) > DEFAULT_APP_PACKAGE_LIMIT_BYTES);
});

test("SemVer precedence", () => {
  // Each version ranks above the one before it (the SemVer 2.0.0 example, plus core cases).
  const ordered = [
    "0.9.9",
    "1.0.0-alpha",
    "1.0.0-alpha.1",
    "1.0.0-alpha.beta",
    "1.0.0-beta",
    "1.0.0-beta.2",
    "1.0.0-beta.11",
    "1.0.0-rc.1",
    "1.0.0-rc.2",
    "1.0.0-rc.10",
    "1.0.0",
    "1.0.1",
    "1.2.0",
    "1.10.0",
  ];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = 0; j < ordered.length; j++) {
      assert.equal(compareVersions(ordered[i]!, ordered[j]!), Math.sign(i - j), `${ordered[i]} vs ${ordered[j]}`);
    }
  }
});

test("prefixes, build metadata and hyphens in prereleases", () => {
  assert.equal(compareVersions("v1.2.3", "1.2.3"), 0);
  assert.equal(compareVersions("1.2.3+build.5", "1.2.3+build.9"), 0);
  assert.equal(compareVersions("1.2", "1.2.0"), 0);
  assert.equal(compareVersions("1.0.0-rc-2", "1.0.0-rc-10"), 1); // alphanumeric: compared as text
  assert.equal(compareVersions("1.0.0-x-y.1", "1.0.0-x-y"), 1);
});

const FIXTURE = new URL("../fixtures/repos/rocket-snail/gizlet.toml", import.meta.url);
const minimal = ['id = "dev.test.game"', 'name = "Game"', 'version = "1.0.0"', "", "[[packages]]", 'target = "aarch64-unknown-linux-gnu"', 'tier = "lite"', 'entry = "bin/game"'].join("\n");

test("project Pages is an opt-in for apps", () => {
  assert.equal(parseGizletToml(`web_play = true\n${minimal}`).web_play, true);
  assert.equal(parseGizletToml(`web_play = false\n${minimal}`).web_play, undefined);
  assert.throws(() => parseGizletToml(`web_play = "https://example.com"\n${minimal}`), /web_play/);
  assert.throws(() => parseGizletToml(`kind = "service"\nweb_play = true\n${minimal}`), /web_play/);
});

test("gizlet.toml: the Rocket Snail fixture", () => {
  const g = parseGizletToml(readFileSync(FIXTURE, "utf8"));
  assert.equal(g.id, "io.gizlet.rocket-snail");
  assert.equal(g.names["zh-CN"], "火箭蜗牛");
  assert.equal(g.category, "game");
  assert.equal(g.runtime, 1);
  assert.equal(g.cover, "store/cover.jpg");
  assert.equal(g.pattern, "store/pattern.png");
  assert.equal(g.screenshots.length, 4);
  assert.equal(g.about["zh-CN"], "store/about.zh-CN.md");
  assert.deepEqual(g.controls[1], { button: "a", action: "Fire the rocket", actions: { "zh-CN": "点火加速", "zh-TW": "點火加速", ja: "ロケット点火" } });
  assert.deepEqual(g.packages[0], { target: "aarch64-unknown-linux-gnu", tier: "lite", entry: "bin/rocket-snail", file: "io.gizlet.rocket-snail-0.1.0-aarch64-unknown-linux-gnu-lite.gzl" });
});

test("gizlet.toml: defaults", () => {
  const g = parseGizletToml(minimal);
  assert.equal(g.kind, "app");
  assert.equal(g.category, "app");
  assert.deepEqual(g.tags, []);
  assert.equal(g.runtime, 1);
  assert.equal(g.icon, null);
  assert.deepEqual(g.screenshots, []);
  assert.equal(g.packages[0]!.file, "dev.test.game-1.0.0-aarch64-unknown-linux-gnu-lite.gzl");
});

test("gizlet.toml: mistakes are refused", () => {
  const bad = (extra: string, pattern: RegExp) => assert.throws(() => parseGizletToml(`${extra}\n${minimal}`), pattern, extra);
  bad('kind = "game"', /kind must be app, service, runtime/);
  bad('kind = "service"\ncategory = "game"', /category is for apps; a service has none/);
  bad('icon = "/etc/icon.png"', /not a canonical repository path/);
  bad('icon = "store/../icon.png"', /not a canonical repository path/);
  bad('cover = "store/cover.gif"', /cover must be a .png, .jpg or .webp file/);
  bad('pattern = "store/tile.svg"', /pattern must be a .png, .jpg or .webp file/);
  bad("runtime = 2", /runtime must be one of 1/);
  bad('color = "red"', /color must be #RRGGBB/);
  bad('category = "tool"', /category must be one of game, app/);
  bad('publish = "no"', /publish must be true or false/);
  assert.throws(() => parseGizletToml(minimal.replace('id = "dev.test.game"', 'id = "Game"')), /reverse-DNS/);
  assert.throws(() => parseGizletToml(minimal.replace('entry = "bin/game"', 'entry = "../game"')), /canonical path inside the package/);
  assert.throws(() => parseGizletToml(`${minimal}\nexec = "game"`), /packages\[0\]\.exec is not a gizlet.toml field/);
  assert.throws(() => parseGizletToml(`${minimal}\n\n[[packages]]\ntarget = "aarch64-unknown-linux-gnu"\ntier = "lite"\nentry = "x"`), /listed twice/);
  assert.throws(() => parseGizletToml(minimal.split("\n").slice(0, 3).join("\n")), /at least one package/);
  assert.throws(() => parseGizletToml("id = "), /not valid TOML/);
});

test("gizlet.toml: kinds", () => {
  const service = parseGizletToml(`kind = "service"\n${minimal}`);
  assert.equal(service.kind, "service");
  assert.equal(service.category, "app");
  const game = parseGizletToml(`kind = "app"\ncategory = "game"\n${minimal}`);
  assert.equal(game.kind, "app");
  assert.equal(game.category, "game");
  const learning = parseGizletToml(`category = "learning"\n${minimal}`);
  assert.equal(learning.kind, "app");
  assert.equal(learning.category, "app");
  assert.deepEqual(learning.tags, ["learning"]);
  const current = parseGizletToml(`category = "app"\nsubcategories = ["learning", "reading"]\n${minimal}`);
  for (const fields of ['category = "learning"\nsubcategories = ["reading"]', 'subcategories = ["education", "reading", "learning"]', 'tags = ["education", "books"]']) {
    assert.deepEqual(parseGizletToml(`${fields}\n${minimal}`), current);
  }
  const snapshot = JSON.stringify({ ...current, category: "learning", tags: ["reading"] });
  assert.deepEqual(storedSpec(snapshot), current);
  assert.ok(sameSpec(snapshot, current));
});

test("gizlet.toml: subcategories use only canonical IDs under their own category", () => {
  assert.deepEqual(parseGizletToml(`subcategories = ["utility", "productivity", "utility"]\n${minimal}`).tags, ["productivity", "utility"]);
  assert.deepEqual(parseGizletToml(`kind = "service"\nsubcategories = ["network"]\n${minimal}`).tags, ["network"]);
  assert.throws(() => parseGizletToml(`subcategories = ["anything"]\n${minimal}`), /anything.*not available under app/);
  assert.throws(() => parseGizletToml(`category = "game"\nsubcategories = ["utility"]\n${minimal}`), /utility.*not available under game/);
  assert.throws(() => parseGizletToml(`kind = "service"\nsubcategories = ["vpn"]\n${minimal}`), /vpn.*choose from network, sync, server/);
});

test("game emulators and their older app listings share the emulator tag", () => {
  const current = parseGizletToml(`category = "game"\nsubcategories = ["emulator"]\n${minimal}`);
  assert.equal(current.category, "game");
  assert.deepEqual(current.tags, ["emulator"]);
  for (const field of ['subcategories = ["utility", "emulator"]', 'tags = ["emulation", "retro", "utilities"]']) {
    assert.deepEqual(parseGizletToml(`category = "app"\n${field}\n${minimal}`), current);
  }
  const snapshot = JSON.stringify({ ...current, category: "app", tags: ["libretro", "utility"] });
  assert.deepEqual(storedSpec(snapshot), current);
  assert.ok(sameSpec(snapshot, current));
  const service = parseGizletToml(`kind = "service"\ntags = ["emulator"]\n${minimal}`);
  assert.deepEqual([service.kind, service.tags], ["service", []]);
});

test("published Browser releases retain their corrected tags on re-index", () => {
  const repo = "github.com/gizlet/browser";
  const browser = minimal.replace("dev.test.game", "io.gizlet.browser").replace("1.0.0", "0.1.3");
  const old = `subcategories = ["utility"]\n${browser}`;
  const current = parseGizletToml(`subcategories = ["productivity", "learning"]\n${browser}`, repo);
  assert.deepEqual(current.tags, ["productivity", "learning"]);
  assert.deepEqual(parseGizletToml(old, repo), current);
  const snapshot = JSON.stringify({ ...current, tags: ["utility"] });
  assert.ok(sameSpec(snapshot, current, repo));
  assert.deepEqual(storedSpec(snapshot, repo), current);
  assert.deepEqual(parseGizletToml(old, "github.com/other/browser").tags, ["utility"]);
  assert.deepEqual(parseGizletToml(old.replace("0.1.3", "0.2.0"), repo).tags, ["utility"]);
});

test("gizlet.toml: legacy tags only provide recognised subcategories", () => {
  const parsed = parseGizletToml(`category = "game"\ntags = ["logic", "PUZZLE", "custom", "utility"]\n${minimal}`);
  assert.deepEqual(parsed.tags, ["puzzle"]);
  assert.deepEqual(parseGizletToml(`category = "game"\ntags = ["logic"]\nsubcategories = ["adventure"]\n${minimal}`).tags, ["adventure"]);
  assert.deepEqual(parseGizletToml(`category = "game"\ntags = ["logic"]\nsubcategories = []\n${minimal}`).tags, []);
  const legacy = JSON.stringify({ ...parsed, tags: ["logic", "puzzle", "custom", "utility"] });
  assert.deepEqual(storedSpec(legacy).tags, ["puzzle"]);
  assert.ok(sameSpec(legacy, parsed), "normalising legacy tags does not trigger re-indexing");
  assert.ok(!sameSpec(legacy, { ...parsed, tags: ["adventure"] }));
});

test("gizlet.toml: background audio, for apps only", () => {
  assert.deepEqual(parseGizletToml(`background = ["audio"]\n${minimal}`).background, ["audio"]);
  assert.deepEqual(parseGizletToml(`kind = "app"\nbackground = ["audio"]\n${minimal}`).background, ["audio"]);
  const none = parseGizletToml(minimal);
  assert.ok(!("background" in none), "left out when not declared");
  assert.ok(!("background" in parseGizletToml(`background = []\n${minimal}`)), "an empty list declares none");
  assert.throws(() => parseGizletToml(`background = ["video"]\n${minimal}`), /background\[0\] must be one of audio/);
  assert.throws(() => parseGizletToml(`background = "audio"\n${minimal}`), /background must be a list/);
  assert.throws(() => parseGizletToml(`background = [1]\n${minimal}`), /background\[0\] must be one of audio/);
  assert.throws(() => parseGizletToml(`background = ["audio", "audio"]\n${minimal}`), /background\[1\] "audio" is listed twice/);
  assert.throws(() => parseGizletToml(`kind = "service"\nbackground = ["audio"]\n${minimal}`), /background is for apps/);
  assert.throws(() => parseGizletToml(`kind = "service"\nbackground = []\n${minimal}`), /background is for apps/);
  assert.ok(sameSpec(JSON.stringify(none), none), "a release without background is not indexed again");
  assert.ok(!sameSpec(JSON.stringify(none), parseGizletToml(`background = ["audio"]\n${minimal}`)), "adding background is a change");
});

test("gizlet.toml: permissions, for apps only, each once", () => {
  const all = `permissions = ${JSON.stringify([...PERMISSIONS])}\n${minimal}`;
  assert.deepEqual(parseGizletToml(all).permissions, [...PERMISSIONS]);
  // Kept in gizlet.toml's order.
  assert.deepEqual(parseGizletToml(`permissions = ["status.read", "apps.read"]\n${minimal}`).permissions, ["status.read", "apps.read"]);
  assert.deepEqual(parseGizletToml(`kind = "app"\npermissions = ["apps.launch"]\n${minimal}`).permissions, ["apps.launch"]);
  const none = parseGizletToml(minimal);
  assert.ok(!("permissions" in none), "left out when not declared");
  assert.ok(!("permissions" in parseGizletToml(`permissions = []\n${minimal}`)), "an empty list declares none");
  assert.equal(PERMISSIONS.length, 10);
  assert.ok(PERMISSIONS.includes("assets.scan"));
  assert.ok(PERMISSIONS.includes("store.install"));
  assert.throws(() => parseGizletToml(`permissions = ["apps.write"]\n${minimal}`), /permissions\[0\] must be one of apps\.read, apps\.launch/);
  assert.throws(() => parseGizletToml(`permissions = ["APPS.READ"]\n${minimal}`), /permissions\[0\] must be one of/);
  assert.throws(() => parseGizletToml(`permissions = "apps.read"\n${minimal}`), /permissions must be a list of at most 10/);
  assert.throws(() => parseGizletToml(`permissions = [1]\n${minimal}`), /permissions\[0\] must be one of/);
  assert.throws(() => parseGizletToml(`permissions = ["apps.read", "status.read", "apps.read"]\n${minimal}`), /permissions\[2\] "apps\.read" is listed twice/);
  assert.throws(() => parseGizletToml(`kind = "service"\npermissions = ["apps.read"]\n${minimal}`), /permissions are for apps; a service has none/);
  assert.throws(() => parseGizletToml(`kind = "service"\npermissions = ["assets.scan"]\n${minimal}`), /permissions are for apps; a service has none/);
  assert.throws(() => parseGizletToml(`kind = "service"\npermissions = ["store.install"]\n${minimal}`), /permissions are for apps; a service has none/);
  assert.throws(() => parseGizletToml(`kind = "service"\npermissions = []\n${minimal}`), /permissions are for apps/);
  assert.ok(sameSpec(JSON.stringify(none), none), "a release without permissions is not indexed again");
  assert.ok(!sameSpec(JSON.stringify(none), parseGizletToml(`permissions = ["apps.read"]\n${minimal}`)), "adding permissions is a change");
});

test("gizlet.toml: desktop_session, for apps only, container requires rootfs and cannot be a launcher", () => {
  const withRootfs = `${minimal}\nrootfs = "desktop.sqfs"`;
  assert.equal(parseGizletToml(`desktop_session = "guarded"\n${minimal}`).desktop_session, "guarded");
  assert.equal(parseGizletToml(`desktop_session = "container"\n${withRootfs}`).desktop_session, "container");
  assert.equal(
    parseGizletToml(`desktop_session = "guarded"\nsubcategories = ["launcher"]\npermissions = ["apps.read", "apps.launch"]\n${minimal}`).desktop_session,
    "guarded",
  );
  const none = parseGizletToml(minimal);
  assert.ok(!("desktop_session" in none), "left out when not declared");
  assert.ok(sameSpec(JSON.stringify(none), none), "a release without desktop_session is not indexed again");
  assert.ok(!sameSpec(JSON.stringify(none), parseGizletToml(`desktop_session = "guarded"\n${minimal}`)), "adding desktop_session is a change");
  assert.throws(() => parseGizletToml(`desktop_session = "container"\n${minimal}`), /packages\[0\]\.rootfs is required when desktop_session = "container"/);
  assert.throws(
    () => parseGizletToml(`desktop_session = "container"\nsubcategories = ["launcher"]\npermissions = ["apps.read", "apps.launch"]\n${withRootfs}`),
    /desktop_session "container" cannot use the "launcher" subcategory/,
  );
  assert.throws(() => parseGizletToml(`desktop_session = "xfce"\n${minimal}`), /desktop_session must be one of guarded, container/);
  assert.throws(() => parseGizletToml(`desktop_session = true\n${minimal}`), /desktop_session must be one of guarded, container/);
  assert.throws(() => parseGizletToml(`kind = "service"\ndesktop_session = "guarded"\n${minimal}`), /desktop_session is for apps; a service has none/);
  assert.throws(
    () => parseGizletToml(`kind = "runtime"\ndesktop_session = "container"\n${withRootfs}`),
    /desktop_session is for apps; a runtime has none/,
  );
});

test("gizlet.toml: apps accept assets.scan + store.install and reject retired installer subcategory", () => {
  const utility = parseGizletToml(
    `category = "app"\nsubcategories = ["utility"]\nplatform = "native"\npermissions = ["apps.read", "apps.launch", "assets.scan", "store.install"]\n${minimal}`,
  );
  assert.deepEqual(utility.tags, ["utility"]);
  assert.equal(utility.category, "app");
  assert.equal(utility.platform, "native");
  assert.deepEqual(utility.permissions, ["apps.read", "apps.launch", "assets.scan", "store.install"]);
  assert.throws(() => parseGizletToml(`category = "app"\nsubcategories = ["installer"]\n${minimal}`), /installer/);
  assert.throws(() => parseGizletToml(`category = "game"\nsubcategories = ["installer"]\n${minimal}`), /installer/);
  assert.throws(() => parseGizletToml(`kind = "service"\nsubcategories = ["installer"]\n${minimal}`), /installer/);
  // Existing portmaster packages remain valid in the schema.
  const pm = parseGizletToml(`category = "game"\nplatform = "portmaster"\n${minimal}`);
  assert.equal(pm.platform, "portmaster");
});

test("gizlet.toml: launcher is a subcategory of apps", () => {
  const launcher = parseGizletToml(`category = "app"\nsubcategories = ["launcher"]\npermissions = ["apps.read"]\n${minimal}`);
  assert.deepEqual(launcher.tags, ["launcher"]);
  assert.equal(launcher.category, "app");
  assert.deepEqual(parseGizletToml(`category = "app"\ntags = ["home-screen"]\npermissions = ["apps.launch"]\n${minimal}`).tags, ["launcher"]);
  assert.throws(() => parseGizletToml(`category = "game"\nsubcategories = ["launcher"]\npermissions = ["apps.read"]\n${minimal}`), /launcher/);
});

test("gizlet.toml: a launcher must be able to be a home screen", () => {
  const needs = /subcategories "launcher" needs permissions with apps\.read or apps\.launch/;
  assert.throws(() => parseGizletToml(`subcategories = ["launcher"]\n${minimal}`), needs);
  assert.throws(() => parseGizletToml(`subcategories = ["launcher"]\npermissions = ["status.read", "system.open"]\n${minimal}`), needs);
  assert.throws(() => parseGizletToml(`tags = ["home-screen"]\n${minimal}`), needs, "legacy tags count too");
  assert.deepEqual(parseGizletToml(`subcategories = ["launcher", "utility"]\npermissions = ["status.read", "apps.launch"]\n${minimal}`).tags, ["utility", "launcher"]);
  assert.deepEqual(parseGizletToml(`subcategories = ["utility"]\npermissions = ["apps.read"]\n${minimal}`).permissions, ["apps.read"], "apps.read alone does not make an app a launcher");
});

test("gizlet.toml: a service's settings program", () => {
  const withSettings = `kind = "service"\n${minimal}\nsettings = "bin/settings"`;
  assert.equal(parseGizletToml(withSettings).packages[0]!.settings, "bin/settings");
  assert.ok(!("settings" in parseGizletToml(`kind = "service"\n${minimal}`).packages[0]!), "left out when not declared");
  assert.throws(() => parseGizletToml(`${minimal}\nsettings = "bin/settings"`), /packages\[0\]\.settings is for services/);
  assert.throws(() => parseGizletToml(`kind = "service"\n${minimal}\nsettings = "../settings"`), /canonical path inside the package/);
  const spec = parseGizletToml(`kind = "service"\n${minimal}`);
  assert.ok(sameSpec(JSON.stringify(spec), spec), "a service without settings is not indexed again");
  assert.ok(!sameSpec(JSON.stringify(spec), parseGizletToml(withSettings)), "adding settings is a change");
});

test("gizlet.toml: releases stored before kinds were apps", () => {
  const spec = parseGizletToml(minimal);
  const { kind: _, ...before } = spec;
  const old = JSON.stringify(before);
  assert.equal(storedSpec(old).kind, "app");
  assert.ok(sameSpec(old, spec), "an unchanged app is not indexed again");
  assert.ok(sameSpec(JSON.stringify(spec), spec));
  assert.ok(!sameSpec(old, parseGizletToml(`kind = "service"\n${minimal}`)), "becoming a service is a change");
  assert.ok(!sameSpec(old, parseGizletToml(minimal.replace('name = "Game"', 'name = "Other"'))));
  assert.ok(!sameSpec("not json", spec));
});

test("gizlet.toml: publish", () => {
  const spec = parseGizletToml(minimal);
  assert.equal(spec.publish, undefined);
  assert.ok(sameSpec(JSON.stringify(spec), parseGizletToml(`publish = true\n${minimal}`)), "publish = true is the default, not a change");
  const hidden = parseGizletToml(`publish = false\n${minimal}`);
  assert.equal(hidden.publish, false);
  assert.equal(storedSpec(JSON.stringify(hidden)).publish, false);
  assert.ok(!sameSpec(JSON.stringify(spec), hidden), "opting out is a change");
});

test("gizlet.toml: links", () => {
  const g = parseGizletToml(readFileSync(FIXTURE, "utf8"));
  // In the store's order, whatever order gizlet.toml gives.
  assert.deepEqual(Object.keys(g.links), ["website", "x", "discord", "bilibili"]);
  assert.equal(g.links.x, "https://x.com/gizletio");
  const links = (body: string) => parseGizletToml(`${minimal}\n\n[links]\n${body}`).links;
  assert.deepEqual(links('mastodon = "https://mastodon.social/@me"\nyoutube = "https://www.youtube.com/@me"'), { mastodon: "https://mastodon.social/@me", youtube: "https://www.youtube.com/@me" });
  assert.throws(() => links('discord = "https://discord.evil.test/x"'), /links.discord must be a link to discord.gg or discord.com/);
  assert.throws(() => links('x = "https://notx.com/me"'), /links.x must be a link to x.com/);
  assert.throws(() => links('website = "http://me.test"'), /https:\/\/ URL/);
  assert.throws(() => links('website = "javascript:alert(1)"'), /https:\/\/ URL/);
  assert.throws(() => links('website = "https://user:pw@me.test"'), /https:\/\/ URL/);
  assert.throws(() => links('facebook = "https://facebook.com/me"'), /links.facebook is not a gizlet.toml field/);
});
