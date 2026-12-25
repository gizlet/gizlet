// A stand-in for github.com, raw.githubusercontent.com, api.github.com (as the GitHub App
// the Gizlet App sees it) and the Actions OIDC issuer, used by tests/run-local.sh. It serves the
// fixture repositories' files at each tag (gizlet.toml and art) and their releases with real
// `.gzl` packages (zips with manifest.json and an entry executable), and signs OIDC tokens with a
// throwaway key. tests/fixtures/repos/<name> are fixture-org/<name> as written by hand; the
// others are generated below.
//
// The app is installed on the repositories in INSTALLED; PRIVATE ones are not on the web at all.
// Its private key is GET /_fixture/app-key, its client id APP_CLIENT_ID. Tests can add a release
// (POST /_fixture/release?repo=&version=), rewrite a release's description in its gizlet.toml
// around the same packages (POST /_fixture/describe?repo=&tag=&description=), make the API hand
// over asset bytes directly instead of redirecting (POST /_fixture/direct?repo=), hold a public
// repository's release downloads until it is let go (POST /_fixture/hold?repo=, then
// /_fixture/release-hold?repo=) and count requests (GET /_fixture/hits?key=&since=).
//
// It is also GitHub for the OAuth app accounts sign in and link with: the users in USERS, their
// organizations and their permissions on the fixture repositories. GET /login/oauth/authorize
// lists them as links in a browser; ?fixture_login=<login> picks one at once. A user's tokens can
// be revoked (POST /_fixture/revoke?login=), as when someone removes the app on GitHub.
// POST /_fixture/replace?repo= gives the repository at a path another GitHub id, as when it is
// deleted and someone creates another at the same path; POST /_fixture/hide?repo=&hidden=1|0 takes
// a public repository off GitHub for a while, as when it is made private; POST
// /_fixture/rename?repo=&to= renames a repository and creates another at its old path. Users' tokens
// have no `repo` scope, so they do not see private repositories; the app reads users' roles on the
// repositories it is installed on.
//
//   node tests/fixtures/server.mjs 18788
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import { exportJWK, jwtVerify, SignJWT } from "jose";
import { parse as parseToml } from "smol-toml";
import { fixtureOpenRouter } from "./openrouter.mjs";

// The web game's page (tests/e2e/player.spec.ts): it posts what gizlet-input gives it to the player.
const WEB_GAME = "<!doctype html><meta charset=\"utf-8\"><title>web game</title>\n<script type=\"module\">\n  import { guest } from \"/sdk/input/1.js\";\n  const input = guest();\n  await input.ready;\n  // A game asks for the focus on its first screen; the player keeps it.\n  document.body.tabIndex = 0;\n  document.body.focus();\n  const seen = { bits: 0, presses: 0, restored: input.storage.getItem(\"best\"), storage: \"unknown\" };\n  try { localStorage.getItem(\"x\"); seen.storage = \"available\"; } catch { seen.storage = \"blocked\"; }\n  input.storage.setItem(\"best\", String(Number(seen.restored ?? 0) + 1));\n  (function frame() {\n    const s = input.poll();\n    seen.bits = s.bits;\n    seen.presses |= s.pressBits;\n    parent.postMessage({ test: seen }, \"*\");\n    requestAnimationFrame(frame);\n  })();\n</script>";

const port = Number(process.argv[2] ?? 18788);
let issuer;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...(await exportJWK(publicKey)), kid: "fixture", alg: "RS256", use: "sig" };

// The GitHub App. GitHub issues PKCS#1 keys.
const APP_CLIENT_ID = "Iv-fixture";
const INSTALLATION = 77;
/** Installed on fixture-org/suspended (public), but suspended: no tokens. */
const SUSPENDED = 78;
const app = generateKeyPairSync("rsa", { modulusLength: 2048 });
const APP_KEY = app.privateKey.export({ type: "pkcs1", format: "pem" });
const INSTALLED = new Set(["fixture-org/hello-gizlet", "fixture-org/secret-gizlet"]);
const PRIVATE = new Set(["fixture-org/secret-gizlet", "fixture-org/hidden"]);
const tokens = new Set();
/** Asset id -> { repo, tag, name }, and signed download URLs: sig -> the same. */
const assets_ = new Map();
const signed = new Map();
/** Repositories whose asset API answers 200 with the bytes, which GitHub may do instead of a 302. */
const DIRECT = new Set();
/** Public repositories whose release downloads wait until the hold is let go: repo -> waiting resolvers. */
const HELD = new Map();
/** Repositories renamed or moved: their asset API redirects to /repositories/<id>/releases/assets/<id>. */
const RELOCATED = new Set();
let nextAssetId = 1000;
/** Request counts by key, e.g. latest:<repo>, api:<repo>, signed:<repo>. */
const hits = new Map();
const hit = (key) => hits.set(key, (hits.get(key) ?? 0) + 1);

/** Repositories replaced by another at the same path (POST /_fixture/replace), with their new id. */
const REPLACED = new Map();
/** Public repositories off GitHub for now (POST /_fixture/hide). */
const HIDDEN = new Set();
/** Public repositories whose metadata the API cannot answer for now (POST /_fixture/api-down); files stay readable. */
const API_DOWN = new Set();
/** A repository's GitHub id, stable per repository (the API, OIDC tokens and asset URLs agree). */
function repoId(key) {
  if (REPLACED.has(key)) return REPLACED.get(key);
  let h = 0x811c9dc5;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return 100000 + (h % 900000);
}

// The OAuth app accounts sign in with, and its users. `perm` is a user's role on a fixture
// repository: admin, maintain, push or pull, or null where they cannot see it.
const OAUTH_CLIENT_ID = "Ov-fixture";
const OAUTH_CLIENT_SECRET = "fixture-oauth-secret";
const USERS = {
  "fixture-dev": { id: 7001, name: "Fixture Dev", email: "dev@fixture.test", orgs: ["fixture-org"], perm: () => "admin" },
  "fixture-maintainer": { id: 7002, name: "Mae Tainer", email: "mae@fixture.test", orgs: ["fixture-org"], perm: (key) => (key === "fixture-org/hello-gizlet" ? "maintain" : "push") },
  "fixture-viewer": { id: 7003, name: "Vi Ewer", email: "vi@fixture.test", orgs: ["fixture-org"], perm: () => "pull" },
  "fixture-loner": { id: 7004, name: "Lone Wolf", email: "lone@fixture.test", orgs: [], perm: () => null },
  "fixture-duplicate": { id: 7006, name: "Same Name", email: "duplicate@fixture.test", orgs: [], perm: () => null },
  // Develops fan-favourite and the private secret-gizlet (13-community: developers' comments are marked as theirs).
  "fan-dev": { id: 7005, name: "Fan Dev", email: "fan-dev@fixture.test", orgs: ["fixture-org"], perm: (key) => (key === "fixture-org/fan-favourite" || key === "fixture-org/secret-gizlet" ? "admin" : "pull") },
  // Develops fame-dev/fame-game, whose Fame tests/hurl/18-fame.hurl counts.
  "fame-dev": { id: 7006, name: "Fame Dev", email: "fame-dev@fixture.test", orgs: [], perm: (key) => (key.startsWith("fame-dev/") ? "admin" : "pull") },
};
/** Public profiles (GET /users/<login>, /users/<login>/social_accounts), as anyone reads them. */
const PROFILES = {
  "fixture-org": { id: 9001, login: "fixture-org", type: "Organization", name: "Fixture Org", bio: "Tiny games for pocket computers.", blog: "fixture-org.example", location: "Pocket City", twitter_username: "fixtureorg", followers: 1234 },
  "fixture-dev": {
    id: 7001,
    login: "fixture-dev",
    type: "User",
    name: "Fixture Dev",
    bio: "Makes things.",
    blog: "https://fixture-dev.example",
    twitter_username: null,
    followers: 1,
    social: [
      { provider: "bluesky", url: "https://bsky.app/profile/fixture.dev" },
      { provider: "mastodon", url: "https://mastodon.example/@fixture" },
      { provider: "generic", url: "https://fixture-dev.example/" },
    ],
  },
};
const ROLES = ["pull", "triage", "push", "maintain", "admin"];
const permissions = (role) => Object.fromEntries(ROLES.map((r) => [r, ROLES.indexOf(r) <= ROLES.indexOf(role)]));
/** One-time codes and access tokens of the OAuth app. */
const oauthCodes = new Map();
const userTokens = new Map();
const xCodes = new Map();
const xTokens = new Map();
const X_USERS = {
  fixturedev: { id: "87001", username: "fixturedev", name: "Fixture Dev on X" },
  fixtureother: { id: "87002", username: "fixtureother", name: "Other Creator on X" },
};
const discordCodes = new Map();
const discordTokens = new Map();
const DISCORD_USERS = {
  fixturedev: { id: "123456789012345678", username: "fixture.discord", global_name: "Fixture Discord", discriminator: "0", avatar: null },
  fixtureother: { id: "223456789012345678", username: "other.discord", global_name: "Other Creator", discriminator: "0", avatar: null },
};

// 1×1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const sha = (b) => createHash("sha256").update(b).digest("hex");
/** The start of a SquashFS image: its superblock magic, enough for the checks. */
const SQUASHFS = Buffer.concat([Buffer.from("hsqs"), Buffer.alloc(92)]);

/** An Info-ZIP Unicode Path extra field (0x7075) that renames an entry from `from` to `to`. */
function unicodePath(from, to) {
  const data = Buffer.concat([Buffer.from([1]), Buffer.alloc(4), Buffer.from(to)]);
  data.writeUInt32LE(crc32(Buffer.from(from)), 1);
  const head = Buffer.alloc(4);
  head.writeUInt16LE(0x7075, 0);
  head.writeUInt16LE(data.length, 2);
  return Buffer.concat([head, data]);
}

/** A zip archive; entries are { name, data, mode, deflate, extra }. Written as on Unix. */
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const extra = e.extra ?? Buffer.alloc(0);
    const data = e.deflate ? deflateRawSync(e.data) : e.data;
    const method = e.deflate ? 8 : 0;
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(extra.length, 28);
    locals.push(local, name, extra, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE((e.mode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name, extra);
    offset += 30 + name.length + extra.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const ELF_MACHINE = { aarch64: 183, x86_64: 62 };

/** The first bytes of an executable for `target`, padded with noise. */
function executable(target) {
  const arch = target.split("-")[0];
  let head;
  if (target.includes("-apple-")) {
    // mach_header_64: magic, cputype, cpusubtype, filetype MH_EXECUTE.
    head = Buffer.alloc(32);
    head.writeUInt32LE(0xfeedfacf, 0);
    head.writeUInt32LE(arch === "x86_64" ? 0x01000007 : 0x0100000c, 4);
    head.writeUInt32LE(2, 12);
  } else {
    head = Buffer.alloc(64);
    head.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 0);
    head.writeUInt16LE(2, 16);
    head.writeUInt16LE(ELF_MACHINE[arch] ?? 0, 18);
  }
  return Buffer.concat([head, randomBytes(8192)]);
}

/** A gizlet.toml for `spec` (the fields of docs/gizlet-toml.md); `literal` writes strings as TOML literal strings. */
function gizletToml(spec, literal = false) {
  const val = (x) => (typeof x === "string" ? (literal ? `'${x}'` : JSON.stringify(x)) : Array.isArray(x) ? `[${x.map(val).join(", ")}]` : String(x));
  const inline = (o) => `{ ${Object.entries(o).map(([k, x]) => `${JSON.stringify(k)} = ${val(x)}`).join(", ")} }`;
  const lines = ["# Written by the fixture server."];
  const tables = [];
  for (const [k, x] of Object.entries(spec)) {
    if (x === undefined || x === null) continue;
    if (k === "controls" || k === "packages") {
      for (const item of x) tables.push("", `[[${k}]]`, ...Object.entries(item).map(([ik, iv]) => `${ik} = ${typeof iv === "object" && !Array.isArray(iv) ? inline(iv) : val(iv)}`));
    } else if (typeof x === "object" && !Array.isArray(x)) {
      tables.push("", `[${k}]`, ...Object.entries(x).map(([ik, iv]) => `${JSON.stringify(ik)} = ${val(iv)}`));
    } else lines.push(`${k} = ${val(x)}`);
  }
  return [...lines, ...tables, ""].join("\n");
}

/**
 * The manifest.json a build writes into a package (docs/gizlet-toml.md): schema 1 for an app,
 * schema 2 for a service, and schema 3 for runtimes or schema 3 fields. `manifest` overrides fields,
 * `undefined` leaving one out.
 */
function manifestJson(spec, pkg, manifest = {}) {
  const kind = spec.kind ?? "app";
  const usesSchema3 = kind === "runtime" || spec.platform !== undefined || ["runner", "runtimes", "args", "payload", "mount_names"].some((k) => pkg[k] !== undefined);
  const head = usesSchema3 ? { schema: 3, kind } : kind === "app" ? { schema: 1 } : { schema: 2, kind };
  const m = {
    ...head,
    id: spec.id,
    name: spec.name,
    names: spec.names ?? {},
    version: spec.version,
    description: spec.description,
    descriptions: spec.descriptions ?? {},
    ...(spec.platform !== undefined ? { platform: spec.platform } : {}),
  };
  const background = spec.background ? { background: spec.background } : {};
  const permissions = spec.permissions ? { permissions: spec.permissions } : {};
  const own = Object.fromEntries(
    ["rootfs", "capabilities", "runner", "runtimes", "args", "payload", "mount_names"]
      .filter((k) => pkg[k] !== undefined)
      .map((k) => [k, pkg[k]]),
  );
  return {
    ...m,
    color: spec.color,
    runtime: spec.runtime ?? 1,
    target: pkg.target,
    tier: pkg.tier,
    ...(pkg.entry !== undefined ? { entry: pkg.entry } : {}),
    ...own,
    icon: "icon.png",
    ...background,
    ...permissions,
    ...manifest,
  };
}

/**
 * A `.gzl` package for one [[packages]] entry. `problem` builds a broken one: symlink | setuid |
 * wrong-arch | traversal | alias (`./<entry>`, an x86-64 build, after the entry) | case (the
 * entry's name capitalized, after it) | unicode-path (an x86-64 `other` that a Unicode Path extra
 * field renames to the entry) | mismatch (manifest.json says another tier) | not-squashfs (the
 * package's `rootfs` is a text file) | payload-not-squashfs. `manifest` overrides manifest.json fields.
 */
function gzl(spec, pkg, { problem, files = {}, manifest: fields, extra = [] } = {}) {
  const manifest = manifestJson(spec, pkg, fields);
  if (problem === "mismatch") manifest.tier = pkg.tier === "lite" ? "full" : "lite";
  const exeTarget = problem === "wrong-arch" ? "x86_64-unknown-linux-gnu" : pkg.target;
  const other = executable("x86_64-unknown-linux-gnu");
  const needOuterEntry =
    pkg.entry !== undefined &&
    !pkg.payload &&
    !(spec.kind === "runtime" && pkg.entryInRootfs);
  const entryData =
    pkg.target === "wasm32-unknown-emscripten"
      ? Buffer.from(WEB_GAME)
      : pkg.runner
        ? Buffer.from(pkg.entryBytes ?? "#!/bin/sh\necho running\n")
        : executable(exeTarget);
  const entries = [
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, 2)), mode: 0o100644, deflate: true },
    ...(needOuterEntry
      ? [{ name: pkg.entry, data: entryData, mode: pkg.target === "wasm32-unknown-emscripten" ? 0o100644 : problem === "setuid" ? 0o104755 : pkg.runner ? 0o100644 : 0o100755, deflate: true }]
      : []),
    ...(pkg.target === "wasm32-unknown-emscripten" ? [{ name: "art/badge.svg", data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>document.cookie = "x=1"</script></svg>'), mode: 0o100644 }] : []),
    { name: "icon.png", data: files.icon ?? PNG, mode: 0o100644 },
    { name: "assets/", data: Buffer.alloc(0), mode: 0o040755 },
    { name: "assets/level.txt", data: Buffer.from("level 1\n"), mode: 0o100644 },
    ...extra,
    ...(pkg.rootfs ? [{ name: pkg.rootfs, data: problem === "not-squashfs" ? Buffer.from("not an image\n") : SQUASHFS, mode: 0o100644 }] : []),
    ...(pkg.payload ? [{ name: pkg.payload, data: problem === "payload-not-squashfs" ? Buffer.from("not a payload\n") : SQUASHFS, mode: 0o100644 }] : []),
  ];
  if (problem === "symlink") entries.push({ name: "assets/passwd", data: Buffer.from("/etc/passwd"), mode: 0o120777 });
  if (problem === "traversal") entries.push({ name: "assets/../../escape", data: Buffer.from("x"), mode: 0o100644 });
  if (problem === "alias") entries.push({ name: `./${pkg.entry}`, data: other, mode: 0o100755 });
  if (problem === "unicode-path") entries.push({ name: "other", data: other, mode: 0o100755, extra: unicodePath("other", pkg.entry) });
  if (problem === "case") entries.push({ name: pkg.entry.replace(/^./, (c) => c.toUpperCase()), data: other, mode: 0o100755 });
  const sums = entries.filter((e) => !e.name.endsWith("/") && (e.mode & 0o170000) === 0o100000).map((e) => `${sha(e.data)}  ${e.name}`);
  entries.push({ name: "CHECKSUMS", data: Buffer.from(`${sums.join("\n")}\n`), mode: 0o100644 });
  return zip(entries);
}

const packageFile = (spec, p) => `${spec.id}-${spec.version}-${p.target}-${p.tier}.gzl`;

/**
 * repo -> { latest, tags: { tag -> { assets: Map<name, Buffer>, ids: Map<name, asset id>,
 * files: Map<path, Buffer>, spec } } }: release assets, and the repository's files at the tag.
 */
const repos = new Map();

/** A tag and its release; a `prerelease` one, as CI publishes development releases, never becomes the latest. */
function addTag(repo, tag, assets, files, spec = null, prerelease = false) {
  const r = repos.get(repo) ?? { tags: {}, latest: null };
  files.set("README.md", Buffer.from(`# ${repo}\n`));
  const ids = new Map();
  for (const name of assets.keys()) {
    const assetId = nextAssetId++;
    ids.set(name, assetId);
    assets_.set(assetId, { repo, tag, name });
  }
  r.tags[tag] = { assets, ids, files, spec };
  if (!prerelease) r.latest = tag;
  repos.set(repo, r);
}

/**
 * A release of a generated fixture gizlet: gizlet.toml and its art in the repository, packages in the
 * release. With `prerelease` (`dev.17`), a development release as CI makes it: gizlet.toml keeps
 * `version`, while the tag (`tag`, by default v<version>-<prerelease>), the package names and their
 * manifest.json carry the full version, and the release is a GitHub pre-release.
 */
function addRelease(repo, version, { kind, category = kind === "service" || kind === "runtime" ? undefined : "game", platform, targets, page = true, problem, manifest, literal, extra = [], icon = true, iconPath = "store/icon.png", description = true, missing = false, subcategories, tags = kind === "runtime" ? undefined : subcategories === undefined ? ["fixture", "arcade"] : undefined, publish, prerelease, tag, background, permissions, packageFields = {}, entry } = {}) {
  const hello = repo === "fixture-org/hello-gizlet";
  const files = new Map();
  if (icon) files.set("store/icon.png", PNG);
  files.set("store/screenshot-1.png", PNG);
  if (page) files.set("store/cover.png", PNG);
  if (page) files.set("store/about.en.md", Buffer.from("## About Hello\n\nServe yourself **sushi** from the belt.\n"));
  const spec = {
    id: `dev.fixture.${repo.split("/")[1].replace(/[^a-z0-9]/g, "")}`,
    name: hello ? "Hello Gizlet" : repo.split("/")[1],
    version,
    kind,
    category,
    platform,
    publish,
    background,
    permissions,
    description: description ? "A fixture gizlet for the tests." : undefined,
    subcategories,
    tags,
    color: "#2fa37a",
    icon: icon ? iconPath : undefined,
    cover: page ? "store/cover.png" : undefined,
    screenshots: ["store/screenshot-1.png"],
    names: hello ? { "zh-CN": "你好 Gizlet" } : undefined,
    descriptions: description ? { "zh-CN": "测试用的示例。" } : undefined,
    about: page ? { en: "store/about.en.md" } : undefined,
    controls: [{ button: "a", action: "Eat", actions: { "zh-CN": "吃" } }],
    packages: (targets ?? [
      ["aarch64-unknown-linux-gnu", "lite"],
      ["aarch64-apple-darwin", "lite"],
      ["aarch64-apple-darwin", "full"],
    ]).map(([target, tier]) => {
      const { entryInRootfs, entryBytes, ...tomlFields } = packageFields;
      const pkgEntry = entry !== undefined ? entry : target === "wasm32-unknown-emscripten" ? "index.html" : kind === "runtime" ? undefined : "game";
      return {
        target,
        tier,
        ...(pkgEntry === undefined ? {} : { entry: pkgEntry }),
        ...tomlFields,
      };
    }),
  };
  files.set("gizlet.toml", Buffer.from(gizletToml(spec, literal)));
  // What CI packages: a development release's packages carry the tag's version.
  const built = prerelease
    ? { ...spec, version: `${version}-${prerelease}`, packages: spec.packages.map((p) => ({ ...p, ...(packageFields.entryInRootfs ? { entryInRootfs: true } : {}), ...(packageFields.entryBytes ? { entryBytes: packageFields.entryBytes } : {}) })) }
    : { ...spec, packages: spec.packages.map((p) => ({ ...p, ...(packageFields.entryInRootfs ? { entryInRootfs: true } : {}), ...(packageFields.entryBytes ? { entryBytes: packageFields.entryBytes } : {}) })) };
  const assets = new Map();
  // `missing`: the first package listed in gizlet.toml was never uploaded.
  for (const p of built.packages.slice(missing ? 1 : 0)) assets.set(packageFile(built, p), gzl(built, p, { problem, manifest }));
  // Release assets gizlet.toml does not name; never served.
  for (const name of extra) assets.set(name, gzl(built, { target: "x86_64-unknown-linux-gnu", tier: "lite", entry: "game" }));
  addTag(repo, tag ?? `v${built.version}`, assets, files, spec, !!prerelease);
}

/** A fixture repository written out under tests/fixtures/repos/<name>, with its own gizlet.toml and art. */
function addRepoDir(name) {
  const root = join(REPOS, name);
  const files = new Map();
  const walk = (dir) => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path);
      else files.set(path, readFileSync(join(root, path)));
    }
  };
  walk("");
  const spec = parseToml(files.get("gizlet.toml").toString());
  const icon = spec.icon ? files.get(spec.icon) : undefined;
  const assets = new Map(spec.packages.map((p) => [packageFile(spec, p), gzl(spec, p, { files: { icon } })]));
  addTag(`fixture-org/${name}`, `v${spec.version}`, assets, files, spec);
}

const REPOS = join(dirname(fileURLToPath(import.meta.url)), "repos");
for (const name of readdirSync(REPOS)) addRepoDir(name);

addRelease("fixture-org/hello-gizlet", "0.1.0");
addRelease("fixture-org/hello-gizlet", "0.2.0", { extra: ["unsafe.gzl"] });
addRelease("fixture-dev/contribution-a", "1.0.0");
// A game with a web package, which the player at /play/... runs (src/play.ts).
addRelease("fixture-org/web-game", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"], ["wasm32-unknown-emscripten", "full"]] });
addRelease("fixture-dev/contribution-b", "1.0.0");
addRelease("fixture-dev/contribution-opt-out", "1.0.0", { publish: false });
addRelease("fixture-dev/contribution-private", "1.0.0");
INSTALLED.add("fixture-dev/contribution-private");
PRIVATE.add("fixture-dev/contribution-private");
// Fine to install, but no icon or description: stays unlisted.
addRelease("fixture-org/on-demand", "1.0.0", { category: "app", page: false, icon: false, description: false, targets: [["x86_64-unknown-linux-gnu", "full"]] });
addRelease("fixture-org/voting-demo", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Used only by the device simulation (tests/sim/device.mjs).
addRelease("fixture-org/pocket-sim", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/missing-package", "0.1.0", { missing: true });
addRelease("fixture-org/symlink", "0.1.0", { problem: "symlink" });
addRelease("fixture-org/setuid", "0.1.0", { problem: "setuid" });
addRelease("fixture-org/wrong-arch", "0.1.0", { problem: "wrong-arch", targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/traversal", "0.1.0", { problem: "traversal", targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/alias", "0.1.0", { problem: "alias", targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/unicode-path", "0.1.0", { problem: "unicode-path", targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/mismatch", "0.1.0", { problem: "mismatch", targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/missing-manifest-icon", "0.1.0", { manifest: { icon: undefined }, targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/missing-icon-file", "0.1.0", { manifest: { icon: "art/icon.png" }, targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Names a package as its icon; refused at publish.
addRelease("fixture-org/gzl-icon", "0.1.0", { iconPath: "store/unchecked.gzl", targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/case", "0.1.0", { problem: "case", targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/literal-toml", "0.1.0", { literal: true, targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Kinds and manifest schemas (tests/hurl/10-kinds.hurl): a schema 2 service, a schema 2 app, an
// app whose manifest.json leaves out its schema, and packages whose manifest.json disagrees.
const handheld = [["aarch64-unknown-linux-gnu", "lite"]];
addRelease("fixture-org/clock-service", "1.0.0", { kind: "service", targets: handheld });
addRelease("fixture-org/v2-app", "1.0.0", { category: "app", manifest: { schema: 2, kind: "app" }, targets: handheld });
addRelease("fixture-org/no-schema", "1.0.0", { manifest: { schema: undefined }, targets: handheld });
addRelease("fixture-org/service-as-v1", "1.0.0", { kind: "service", manifest: { schema: 1, kind: undefined }, targets: handheld });
addRelease("fixture-org/v2-no-kind", "1.0.0", { manifest: { schema: 2 }, targets: handheld });
addRelease("fixture-org/v1-service-kind", "1.0.0", { manifest: { kind: "service" }, targets: handheld });
addRelease("fixture-org/schema-3", "1.0.0", { manifest: { schema: 3, kind: "app" }, targets: handheld });
addRelease("fixture-org/schema-4", "1.0.0", { manifest: { schema: 4, kind: "app" }, targets: handheld });
addRelease("fixture-org/schema-5", "1.0.0", { manifest: { schema: 5, kind: "app" }, targets: handheld });
addRelease("fixture-org/schema-6", "1.0.0", { manifest: { schema: 6, kind: "app" }, targets: handheld });
// Schema 5 asset slots: PortMaster shell + local gamedata + optional hosted DLC, and pure empty-shell GBA ROM (tests/hurl/30-schema5-asset-slots.hurl).
{
  const makeGzla = (id, name, mount, entries) => {
    const meta = Buffer.from(`${JSON.stringify({ schema: 1, id, name, mount }, null, 2)}\n`);
    const files = [
      { name: "asset.json", data: meta, mode: 0o100644, deflate: true },
      ...entries.map(([n, d]) => ({ name: n, data: Buffer.from(d), mode: 0o100644, deflate: true })),
    ];
    const sums = files.map((e) => `${sha(e.data)}  ${e.name}`).join("\n");
    return zip([...files, { name: "CHECKSUMS", data: Buffer.from(`${sums}\n`), mode: 0o100644 }]);
  };
  const makeShellGzl = (manifest, extraEntries = []) => {
    const files = [
      { name: "manifest.json", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), mode: 0o100644, deflate: true },
      { name: "icon.png", data: PNG, mode: 0o100644 },
      ...extraEntries,
    ];
    const sums = files.filter((e) => !e.name.endsWith("/")).map((e) => `${sha(e.data)}  ${e.name}`).join("\n");
    return zip([...files, { name: "CHECKSUMS", data: Buffer.from(`${sums}\n`), mode: 0o100644 }]);
  };

  // 1) fixture-org/pm-gta-fixture: local gamedata (download=false, mount="") + optional hosted zh-patch (.gzla)
  const pmId = "dev.fixture.pmgtafixture";
  const zhPatchBuf = makeGzla(pmId, "zh-patch", "patches/zh", [["font.txd", "zh-font-payload"]]);
  const pmDetect = [{ dirs: ["gtasa_zh"], files: ["libGTASA.so", "CINFO.BIN"], checks: [{ file: "CINFO.BIN", min_bytes: 64 }] }];
  const pmToml = [
    `id = "${pmId}"`,
    'name = "PM GTA Fixture"',
    'version = "1.0.0"',
    'kind = "app"',
    'category = "game"',
    'platform = "portmaster"',
    'description = "Schema 5 PortMaster shell fixture."',
    'color = "#2fa37a"',
    'icon = "store/icon.png"',
    'cover = "store/cover.png"',
    'screenshots = ["store/screenshot-1.png"]',
    "",
    "[names]",
    '"zh-CN" = "圣安地列斯壳子"',
    "",
    "[descriptions]",
    '"zh-CN" = "Schema 5 PortMaster 样板。"',
    "",
    "[[assets]]",
    'name = "gamedata"',
    'title = "GTA Data"',
    'titles = { "zh-CN" = "圣安地列斯游戏数据" }',
    'mount = ""',
    'kind = "dir"',
    "download = false",
    "required = true",
    "",
    "[[assets.detect]]",
    'dirs = ["gtasa_zh"]',
    'files = ["libGTASA.so", "CINFO.BIN"]',
    'checks = [{ file = "CINFO.BIN", min_bytes = 64 }]',
    "",
    "[[assets]]",
    'name = "zh-patch"',
    'title = "Chinese Patch"',
    'titles = { "zh-CN" = "中文补丁" }',
    'mount = "patches/zh"',
    'kind = "dir"',
    "download = true",
    "required = false",
    "",
    "[[packages]]",
    'target = "aarch64-unknown-linux-gnu"',
    'tier = "lite"',
    'entry = "port.sh"',
    'runner = "github.com/fixture-org/godot-runner"',
    'assets = ["gamedata", "zh-patch"]',
    "",
  ].join("\n");
  const pmManifest = {
    schema: 5,
    kind: "app",
    id: pmId,
    name: "PM GTA Fixture",
    names: { "zh-CN": "圣安地列斯壳子" },
    version: "1.0.0",
    description: "Schema 5 PortMaster shell fixture.",
    descriptions: { "zh-CN": "Schema 5 PortMaster 样板。" },
    platform: "portmaster",
    color: "#2fa37a",
    runtime: 1,
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    entry: "port.sh",
    runner: "github.com/fixture-org/godot-runner",
    icon: "icon.png",
    assets: [
      {
        name: "gamedata",
        title: "GTA Data",
        titles: { "zh-CN": "圣安地列斯游戏数据" },
        kind: "dir",
        mount: "",
        download: false,
        required: true,
        detect: pmDetect,
      },
      {
        name: "zh-patch",
        title: "Chinese Patch",
        titles: { "zh-CN": "中文补丁" },
        kind: "dir",
        mount: "patches/zh",
        download: true,
        required: false,
        size: zhPatchBuf.length,
        sha256: sha(zhPatchBuf),
      },
    ],
  };
  const pmGzl = makeShellGzl(pmManifest, [{ name: "port.sh", data: Buffer.from("#!/bin/sh\necho gtasa\n"), mode: 0o100755, deflate: true }]);
  const pmFiles = new Map([
    ["gizlet.toml", Buffer.from(pmToml)],
    ["store/icon.png", PNG],
    ["store/cover.png", PNG],
    ["store/screenshot-1.png", PNG],
  ]);
  // Note: NO .gzla for gamedata (download = false); only code .gzl + hosted zh-patch .gzla!
  const pmAssets = new Map([
    [`${pmId}-1.0.0-aarch64-unknown-linux-gnu-lite.gzl`, pmGzl],
    [`${pmId}-assets-zh-patch.gzla`, zhPatchBuf],
  ]);
  addTag("fixture-org/pm-gta-fixture", "v1.0.0", pmAssets, pmFiles, parseToml(pmToml));

  // 2) fixture-org/rom-gba-fixture: pure empty-shell ROM cartridge (no entry in .gzl, zero .gzla)
  const romId = "dev.fixture.romgbafixture";
  const romDetect = [{ extensions: [".gba"], checks: [{ offset: 160, equals: ["CASTLEVANIA2"] }, { offset: 172, equals: ["A2CE", "A2CJ"] }] }];
  const romToml = [
    `id = "${romId}"`,
    'name = "Aria of Sorrow Shell"',
    'version = "1.0.0"',
    'kind = "app"',
    'category = "game"',
    'platform = "gba"',
    'description = "Schema 5 empty-shell GBA ROM fixture."',
    'color = "#2fa37a"',
    'icon = "store/icon.png"',
    'cover = "store/cover.png"',
    'screenshots = ["store/screenshot-1.png"]',
    "",
    "[names]",
    '"zh-CN" = "晓月圆舞曲空壳"',
    "",
    "[descriptions]",
    '"zh-CN" = "Schema 5 GBA 空壳样板。"',
    "",
    "[[assets]]",
    'name = "rom"',
    'title = "GBA ROM"',
    'mount = "rom/game.gba"',
    'kind = "file"',
    "download = false",
    "required = true",
    "",
    "[[assets.detect]]",
    'extensions = [".gba"]',
    'checks = [{ offset = 160, equals = ["CASTLEVANIA2"] }, { offset = 172, equals = ["A2CE", "A2CJ"] }]',
    "",
    "[[packages]]",
    'target = "aarch64-unknown-linux-gnu"',
    'tier = "lite"',
    'entry = "rom/game.gba"',
    'runner = "github.com/fixture-org/godot-runner"',
    'assets = ["rom"]',
    "",
  ].join("\n");
  const romManifest = {
    schema: 5,
    kind: "app",
    id: romId,
    name: "Aria of Sorrow Shell",
    names: { "zh-CN": "晓月圆舞曲空壳" },
    version: "1.0.0",
    description: "Schema 5 empty-shell GBA ROM fixture.",
    descriptions: { "zh-CN": "Schema 5 GBA 空壳样板。" },
    platform: "gba",
    color: "#2fa37a",
    runtime: 1,
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    entry: "rom/game.gba",
    runner: "github.com/fixture-org/godot-runner",
    icon: "icon.png",
    assets: [
      {
        name: "rom",
        title: "GBA ROM",
        kind: "file",
        mount: "rom/game.gba",
        download: false,
        required: true,
        detect: romDetect,
      },
    ],
  };
  const romGzl = makeShellGzl(romManifest);
  const romFiles = new Map([
    ["gizlet.toml", Buffer.from(romToml)],
    ["store/icon.png", PNG],
    ["store/cover.png", PNG],
    ["store/screenshot-1.png", PNG],
  ]);
  const romAssets = new Map([[`${romId}-1.0.0-aarch64-unknown-linux-gnu-lite.gzl`, romGzl]]);
  addTag("fixture-org/rom-gba-fixture", "v1.0.0", romAssets, romFiles, parseToml(romToml));
}
// Schema 3 runtimes and runner-backed games (tests/hurl/25-schema3-runtime.hurl).
addRelease("fixture-org/mesa-rt", "1.0.0", { kind: "runtime", packageFields: { rootfs: "mesa.sqfs", mount_names: ["mesa_1.0.sqfs"] }, targets: handheld });
addRelease("fixture-org/godot-runner", "1.0.0", {
  kind: "runtime",
  entry: "usr/bin/frt",
  packageFields: { rootfs: "frt.sqfs", entryInRootfs: true, runtimes: ["github.com/fixture-org/mesa-rt"], mount_names: ["frt_3.5.2.squashfs", "frt_3.5.squashfs"] },
  targets: handheld,
});
addRelease("fixture-org/godot-runner", "1.1.0", {
  kind: "runtime",
  entry: "usr/bin/frt",
  packageFields: { rootfs: "frt.sqfs", entryInRootfs: true, runtimes: ["github.com/fixture-org/mesa-rt"], mount_names: ["frt_3.5.2.squashfs", "frt_3.5.squashfs"] },
  targets: handheld,
});
addRelease("fixture-org/dev-rt", "1.0.0", { kind: "runtime", prerelease: "dev.1", entry: "bin/devrt", packageFields: { rootfs: "devrt.sqfs" }, targets: handheld });
addRelease("fixture-org/portmaster-game", "1.0.0", {
  kind: "app",
  category: "game",
  platform: "portmaster",
  entry: "Sample Game.sh",
  packageFields: { runner: "github.com/fixture-org/godot-runner", runtimes: ["github.com/fixture-org/mesa-rt"], args: ["--fullscreen"] },
  targets: handheld,
});
addRelease("fixture-org/nes-payload-game", "1.0.0", {
  kind: "app",
  category: "game",
  platform: "nes",
  entry: "rom/game.nes",
  packageFields: { runner: "github.com/fixture-org/godot-runner", payload: "game.squashfs" },
  targets: handheld,
});
addRelease("fixture-org/nes-tracker-app", "1.0.0", {
  kind: "app",
  category: "app",
  platform: "nes",
  subcategories: ["media"],
  entry: "tracker.nes",
  packageFields: { runner: "github.com/fixture-org/godot-runner", payload: "tracker.squashfs" },
  targets: handheld,
});
addRelease("fixture-org/bad-runner-no-entry", "1.0.0", {
  kind: "app",
  category: "game",
  platform: "portmaster",
  entry: "game.sh",
  packageFields: { runner: "github.com/fixture-org/mesa-rt" },
  targets: handheld,
});
addRelease("fixture-org/bad-stable-dev-rt", "1.0.0", {
  kind: "app",
  category: "game",
  platform: "portmaster",
  entry: "game.sh",
  packageFields: { runner: "github.com/fixture-org/dev-rt" },
  targets: handheld,
});
addRelease("fixture-org/bad-stable-dev-rt", "1.0.0", {
  kind: "app",
  category: "game",
  platform: "portmaster",
  entry: "game.sh",
  prerelease: "dev.2",
  packageFields: { runner: "github.com/fixture-org/dev-rt" },
  targets: handheld,
});
addRelease("fixture-org/self-cycle-rt", "1.0.0", {
  kind: "runtime",
  packageFields: { rootfs: "rt.sqfs", runtimes: ["github.com/fixture-org/self-cycle-rt"] },
  targets: handheld,
});
// DMCA takedown & repeat infringer test fixtures (tests/hurl/26-dmca.hurl).
addRelease("dmca-dev/rom-1", "1.0.0", { category: "game", platform: "nes", targets: handheld });
addRelease("dmca-dev/rom-2", "1.0.0", { category: "game", platform: "snes", targets: handheld });
addRelease("dmca-dev/rom-3", "1.0.0", { category: "game", platform: "gba", targets: handheld });
addRelease("dmca-dev/rom-4", "1.0.0", { category: "game", platform: "psp", targets: handheld });
// Background audio (tests/hurl/23-background.hurl): an app that declares it in gizlet.toml and
// manifest.json, one whose manifest.json leaves it out, and a service that declares it.
addRelease("fixture-org/background-radio", "1.0.0", { category: "app", background: ["audio"], targets: handheld });
addRelease("fixture-org/background-mismatch", "1.0.0", { category: "app", background: ["audio"], manifest: { background: undefined }, targets: handheld });
addRelease("fixture-org/background-service", "1.0.0", { kind: "service", background: ["audio"], targets: handheld });
// Permissions (tests/hurl/29-permissions.hurl): a launcher that declares them in gizlet.toml and, in
// another order, in manifest.json; one whose manifest.json leaves one out; and a service with them.
addRelease("fixture-org/permissions-launcher", "1.0.0", { category: "app", subcategories: ["launcher"], permissions: ["apps.read", "apps.launch", "status.read"], manifest: { permissions: ["status.read", "apps.launch", "apps.read"] }, targets: handheld });
addRelease("fixture-org/store-installer", "1.0.0", { category: "app", subcategories: ["installer"], platform: "native", permissions: ["apps.read", "apps.launch", "assets.scan", "store.install"], manifest: { permissions: ["store.install", "assets.scan", "apps.launch", "apps.read"] }, targets: handheld });
addRelease("fixture-org/permissions-mismatch", "1.0.0", { category: "app", permissions: ["apps.read", "fs.external"], manifest: { permissions: ["apps.read"] }, targets: handheld });
addRelease("fixture-org/permissions-service", "1.0.0", { kind: "service", permissions: ["apps.read"], targets: handheld });
// Apps and services that run without root (tests/hurl/24-no-root.hurl): an app with its own root
// filesystem, a service with a network capability, and packages or gizlet.toml that break the rules.
addRelease("fixture-org/rootfs-app", "1.0.0", { packageFields: { rootfs: "runtime.sqfs" }, targets: handheld });
addRelease("fixture-org/rootfs-text", "1.0.0", { packageFields: { rootfs: "runtime.sqfs" }, problem: "not-squashfs", targets: handheld });
addRelease("fixture-org/net-service", "1.0.0", { kind: "service", packageFields: { capabilities: ["CAP_NET_ADMIN"] }, targets: handheld });
addRelease("fixture-org/sys-admin-service", "1.0.0", { kind: "service", packageFields: { capabilities: ["CAP_SYS_ADMIN"] }, targets: handheld });
addRelease("fixture-org/app-with-capabilities", "1.0.0", { manifest: { capabilities: ["CAP_NET_RAW"] }, targets: handheld });
// A service for handhelds that became an x86-64-only app: a handheld still installs the service.
addRelease("fixture-org/turncoat", "1.0.0", { kind: "service", targets: handheld });
// An arm64 full package and an x86-64 lite one: nothing for an arm64 lite handheld (tests/hurl/11-device-store.hurl).
// Replaced by another repository at its path that publishes the same id (tests/hurl/11-device-store.hurl).
addRelease("fixture-org/path-reuse", "1.0.0", { targets: handheld });
// Deleted and created again at its path with the very same release (tests/hurl/11-device-store.hurl).
addRelease("fixture-org/recreated", "1.0.0", { targets: handheld });
// Taken over by another repository while its release is being mirrored (tests/hurl/11-device-store.hurl).
addRelease("fixture-org/takeover", "1.0.0", { targets: handheld });
// Read from the public web, and taken over before anyone installs it (tests/hurl/11-device-store.hurl).
addRelease("fixture-org/early-reuse", "1.0.0", { targets: handheld });
// Its handheld release is indexed while GitHub cannot say which repository it is, like releases from
// before repository ids; a newer one is built for x86-64 only (tests/hurl/11-device-store.hurl).
addRelease("fixture-org/legacy", "1.0.0", { targets: handheld });
// Published while GitHub's API cannot answer for it (tests/hurl/11-device-store.hurl).
addRelease("fixture-org/quiet-api", "1.0.0", { targets: handheld });
// Its visibility is set on the account page's Apps tab (tests/hurl/16-apps.hurl).
addRelease("fixture-org/curated", "1.0.0", { targets: handheld });
addRelease("fixture-org/mixed-tiers", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "full"], ["x86_64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/turncoat", "2.0.0", { targets: [["x86_64-unknown-linux-gnu", "lite"]] });
// Listed, then opts out of the Store with `publish = false` in two later releases (tests/hurl/14-publish-field.hurl).
addRelease("fixture-org/opt-out", "1.0.0", { targets: handheld });
addRelease("fixture-org/opt-out", "2.0.0", { targets: handheld, publish: false });
addRelease("fixture-org/opt-out", "3.0.0", { targets: handheld, publish: false });
// Listed, then opts out in a release that fails its checks: it stays out of the lists.
addRelease("fixture-org/opt-out-failed", "1.0.0", { targets: handheld });
addRelease("fixture-org/opt-out-failed", "2.0.0", { targets: handheld, publish: false, problem: "wrong-arch" });
addTag("fixture-org/no-index", "v1.0.0", new Map([["other.zip", Buffer.from("x")]]), new Map());
// Visited by tests/hurl/07-index.hurl, which adds releases while it runs.
addRelease("fixture-org/refresh-me", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Private, with the app installed: read only through the API. Three releases, so the oldest is pruned from R2.
addRelease("fixture-org/secret-gizlet", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/secret-gizlet", "1.1.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
addRelease("fixture-org/secret-gizlet", "1.2.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Private, without the app: Gizlet cannot see it.
addRelease("fixture-org/hidden", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Scanned infected by tests/hurl/08-marks.hurl.
addRelease("fixture-org/infected", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Public, with a suspended installation of the app: read through the web.
addRelease("fixture-org/suspended", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// The same files released in two repositories; 08-marks.hurl reports twin-a infected.
addRelease("fixture-org/twin-a", "1.0.0", { targets: [["aarch64-unknown-linux-gnu", "lite"]] });
// Published on the web for likes and comments (13-community), and one taken down there.
addRelease("fixture-org/fan-favourite", "1.0.0", { subcategories: ["puzzle"], category: "game", targets: handheld });
addRelease("fixture-org/flashcards", "1.0.0", { category: "learning", subcategories: [], targets: handheld });
addRelease("fixture-org/wrong-subcategory", "1.0.0", { subcategories: ["utility"], category: "game", targets: handheld });
addRelease("fixture-org/taken-down", "1.0.0", { tags: ["action"], targets: handheld });
// Seasons of Fame (18-fame): listed by the test, with likes, comments, ratings and a handheld's downloads.
addRelease("fame-dev/fame-game", "1.0.0", { targets: handheld });
// Blocked while its downloads are held (13-community).
addRelease("fixture-org/held-block", "1.0.0", { targets: handheld });
// Release channels (tests/hurl/20-channels.hurl, and `pnpm dev`). A stable release and development
// releases after it, the newest for a target the stable one does not build for as well.
addRelease("fixture-org/two-channels", "0.4.1", { targets: handheld });
addRelease("fixture-org/two-channels", "0.4.1", { targets: handheld, prerelease: "dev.12" });
addRelease("fixture-org/two-channels", "0.4.2", { targets: [...handheld, ["x86_64-unknown-linux-gnu", "full"]], prerelease: "dev.17", tags: ["puzzle"] });
// Only development releases so far: the stable channel has nothing to install.
addRelease("fixture-org/dev-only", "0.1.0", { targets: handheld, prerelease: "dev.3" });
// A development release built with the committed version in its manifest.json, and a tag whose version
// is not gizlet.toml's.
addRelease("fixture-org/dev-mismatch", "0.4.2", { targets: handheld, prerelease: "dev.17", manifest: { version: "0.4.2" } });
addRelease("fixture-org/dev-mismatch", "0.4.2", { targets: handheld, prerelease: "dev.18", tag: "v0.5.0-dev.18" });
{
  const src = repos.get("fixture-org/twin-a").tags["v1.0.0"];
  addTag("fixture-org/twin-b", "v1.0.0", new Map(src.assets), new Map(src.files), src.spec);
}

async function token(repo, ref, visibility = "public", event = "push") {
  return new SignJWT({ repository: repo, repository_id: String(repoId(repo.toLowerCase())), repository_owner: repo.split("/")[0], repository_visibility: visibility, ref, event_name: event, sha: "3f9c2e1d0b7a6c5e4f3a2b1c0d9e8f7a6b5c4d3e" })
    .setProtectedHeader({ alg: "RS256", kid: "fixture" })
    .setIssuer(issuer)
    .setAudience("https://gizlet.io/api")
    .setSubject(`repo:${repo}:ref:${ref}`)
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(privateKey);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, issuer);
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const send = (status, body, headers = {}) => {
    res.writeHead(status, headers);
    res.end(body);
  };
  if (url.pathname === "/.well-known/jwks") return send(200, JSON.stringify({ keys: [jwk] }), { "content-type": "application/json" });
  if (url.pathname === "/token") {
    const repo = url.searchParams.get("repo") ?? "fixture-org/hello-gizlet";
    const ref = url.searchParams.get("ref") ?? "refs/tags/v0.1.0";
    const visibility = url.searchParams.get("visibility") ?? "public";
    return send(200, JSON.stringify({ value: await token(repo, ref, visibility, url.searchParams.get("event") ?? "push") }), { "content-type": "application/json" });
  }
  // A hosted gizlet's package as a developer's computer builds it (tests/sim/hosted.mjs): any id,
  // version, target and tier; `pad` adds that many bytes in one more file, to need several upload parts.
  if (url.pathname === "/_fixture/png") return send(200, PNG, { "content-type": "image/png", "content-length": String(PNG.length) });
  if (url.pathname === "/_fixture/gzl") {
    const q = url.searchParams;
    const kind = q.get("kind") || undefined;
    const spec = {
      id: q.get("id"),
      name: q.get("name") ?? "Hosted Fixture",
      version: q.get("version") ?? "0.0.1",
      kind,
      platform: q.get("platform") || undefined,
      description: "A hosted fixture.",
      color: "#336699",
    };
    const pkg = {
      target: q.get("target") ?? "aarch64-unknown-linux-gnu",
      tier: q.get("tier") ?? "lite",
      ...(q.has("entry") ? (q.get("entry") ? { entry: q.get("entry") } : {}) : kind === "runtime" ? {} : { entry: "bin/game" }),
      ...(q.get("rootfs") ? { rootfs: q.get("rootfs") } : {}),
      ...(q.get("runner") ? { runner: q.get("runner") } : {}),
      ...(q.get("runtimes") ? { runtimes: JSON.parse(q.get("runtimes")) } : {}),
      ...(q.get("args") ? { args: JSON.parse(q.get("args")) } : {}),
      ...(q.get("payload") ? { payload: q.get("payload") } : {}),
      ...(q.get("mount_names") ? { mount_names: JSON.parse(q.get("mount_names")) } : {}),
    };
    const pad = Number(q.get("pad") ?? 0);
    const files = pad > 0 ? { padding: randomBytes(pad) } : {};
    const body = gzl(spec, pkg, { files, extra: files.padding ? [{ name: "assets/padding.bin", data: files.padding, mode: 0o100644 }] : [] });
    return send(200, body, { "content-type": "application/octet-stream", "content-length": String(body.length) });
  }
  if (url.pathname === "/healthz") return send(200, "ok");
  const json = (status, body) => send(status, JSON.stringify(body), { "content-type": "application/json" });
  if (url.pathname.startsWith("/openrouter/")) return fixtureOpenRouter(req, url, send, json);

  // Test controls.
  if (url.pathname === "/_fixture/app-key") return send(200, APP_KEY, { "content-type": "text/plain" });
  if (url.pathname === "/_fixture/hits") {
    const count = hits.get(url.searchParams.get("key")) ?? 0;
    return json(200, { count, since: count - Number(url.searchParams.get("since") ?? 0) });
  }
  if (url.pathname === "/_fixture/relocate" && req.method === "POST") {
    RELOCATED.add(url.searchParams.get("repo"));
    return json(200, { relocated: [...RELOCATED] });
  }
  if (url.pathname === "/_fixture/hold" && req.method === "POST") {
    HELD.set(url.searchParams.get("repo"), []);
    return json(200, { held: [...HELD.keys()] });
  }
  if (url.pathname === "/_fixture/release-hold" && req.method === "POST") {
    const waiting = HELD.get(url.searchParams.get("repo")) ?? [];
    HELD.delete(url.searchParams.get("repo"));
    for (const go of waiting) go();
    return json(200, { released: waiting.length });
  }
  if (url.pathname === "/_fixture/direct" && req.method === "POST") {
    DIRECT.add(url.searchParams.get("repo"));
    return json(200, { direct: [...DIRECT] });
  }
  if (url.pathname === "/_fixture/describe" && req.method === "POST") {
    const rel = repos.get(url.searchParams.get("repo"))?.tags[url.searchParams.get("tag")];
    if (!rel?.spec) return json(404, { message: "no such fixture release" });
    rel.spec.description = url.searchParams.get("description");
    rel.files.set("gizlet.toml", Buffer.from(gizletToml(rel.spec)));
    return json(200, rel.spec);
  }
  if (url.pathname === "/_fixture/release" && req.method === "POST") {
    const key = url.searchParams.get("repo");
    if (!repos.has(key)) return json(404, { message: "no such fixture repository" });
    // targets=<triple>:<tier>,... (aarch64-unknown-linux-gnu:lite when left out).
    const targets = (url.searchParams.get("targets") ?? "aarch64-unknown-linux-gnu:lite").split(",").map((t) => t.split(":"));
    // prerelease=dev.18: a development release, as CI publishes one on every push to main.
    addRelease(key, url.searchParams.get("version"), { targets, prerelease: url.searchParams.get("prerelease") ?? undefined });
    return json(201, { latest: repos.get(key).latest });
  }
  if (url.pathname === "/_fixture/api-down" && req.method === "POST") {
    const key = url.searchParams.get("repo");
    if (url.searchParams.get("down") === "0") API_DOWN.delete(key);
    else API_DOWN.add(key);
    return json(200, { repo: key, down: API_DOWN.has(key) });
  }
  if (url.pathname === "/_fixture/revoke" && req.method === "POST") {
    const login = url.searchParams.get("login");
    for (const [token, grant] of userTokens) if (grant.login === login) userTokens.delete(token);
    return json(200, { revoked: login });
  }
  if (url.pathname === "/_fixture/replace" && req.method === "POST") {
    const key = url.searchParams.get("repo");
    REPLACED.set(key, repoId(key) + 1);
    return json(200, { repo: key, id: repoId(key) });
  }
  if (url.pathname === "/_fixture/hide" && req.method === "POST") {
    const key = url.searchParams.get("repo");
    if (url.searchParams.get("hidden") === "0") HIDDEN.delete(key);
    else HIDDEN.add(key);
    return json(200, { repo: key, hidden: HIDDEN.has(key) });
  }
  if (url.pathname === "/_fixture/rename" && req.method === "POST") {
    const [from, to] = [url.searchParams.get("repo"), url.searchParams.get("to")];
    const id = repoId(from);
    repos.set(to, repos.get(from));
    REPLACED.set(to, id);
    REPLACED.set(from, id + 2);
    return json(200, { repo: to, id, reused: { repo: from, id: repoId(from) } });
  }

  // github.com/login/oauth: the OAuth app's authorize page and token exchange.
  if (url.pathname === "/login/oauth/authorize") {
    if (url.searchParams.get("client_id") !== OAUTH_CLIENT_ID) return send(400, "unknown client_id");
    const login = url.searchParams.get("fixture_login");
    if (!USERS[login]) {
      const links = Object.keys(USERS)
        .map((l) => `<li><a href="${url.pathname}${url.search}&amp;fixture_login=${l}">Sign in as ${l}</a></li>`)
        .join("");
      return send(200, `<!doctype html><meta charset="utf-8"><title>Fixture GitHub</title><h1>Authorize the Gizlet fixture app</h1><ul>${links}</ul>`, { "content-type": "text/html; charset=utf-8" });
    }
    const code = randomBytes(10).toString("hex");
    const back = new URL(url.searchParams.get("redirect_uri"));
    oauthCodes.set(code, {
      login,
      redirectUri: back.href,
      failExtraProfileLookup: url.searchParams.has("fixture_fail_extra_profile_lookup"),
    });
    back.searchParams.set("code", code);
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    return send(302, "", { location: back.href });
  }
  if (url.pathname === "/login/oauth/access_token" && req.method === "POST") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    const body = (req.headers["content-type"] ?? "").includes("json") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const [id, secret] = basic ? Buffer.from(basic, "base64").toString().split(":") : [body.client_id, body.client_secret];
    if (id !== OAUTH_CLIENT_ID || secret !== OAUTH_CLIENT_SECRET) return json(200, { error: "incorrect_client_credentials" });
    const grant = oauthCodes.get(body.code);
    if (!grant) return json(200, { error: "bad_verification_code" });
    if (body.redirect_uri !== grant.redirectUri) return json(200, { error: "redirect_uri_mismatch" });
    oauthCodes.delete(body.code);
    const t = `gho_fixture${randomBytes(12).toString("hex")}`;
    userTokens.set(t, { login: grant.login, failExtraProfileLookup: grant.failExtraProfileLookup, profileLookups: 0 });
    return json(200, { access_token: t, token_type: "bearer", scope: "read:org,read:user,user:email" });
  }

  if (url.pathname === "/x/i/oauth2/authorize") {
    if (url.searchParams.get("client_id") !== "fixture-x" || url.searchParams.get("code_challenge_method") !== "S256" || !url.searchParams.get("code_challenge")) return json(400, { error: "invalid_request" });
    const login = url.searchParams.get("fixture_login");
    if (!X_USERS[login]) {
      const links = Object.keys(X_USERS).map((name) => `<li><a href="${url.pathname}${url.search}&amp;fixture_login=${name}">Authorize X as ${name}</a></li>`).join("");
      return send(200, `<!doctype html><meta charset="utf-8"><title>Fixture X</title><h1>Authorize X</h1><ul>${links}</ul>`, { "content-type": "text/html; charset=utf-8" });
    }
    const code = randomBytes(10).toString("hex");
    const back = new URL(url.searchParams.get("redirect_uri"));
    xCodes.set(code, { login, redirectUri: back.href, challenge: url.searchParams.get("code_challenge") });
    back.searchParams.set("code", code);
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    return send(302, "", { location: back.href });
  }
  if (url.pathname === "/x/2/oauth2/token" && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
    const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const credentials = basic ? Buffer.from(basic, "base64").toString() : "";
    if (credentials !== "fixture-x:fixture-x-secret") return json(401, { error: "invalid_client" });
    const grant = xCodes.get(body.code);
    if (!grant || body.redirect_uri !== grant.redirectUri || createHash("sha256").update(body.code_verifier ?? "").digest("base64url") !== grant.challenge) return json(400, { error: "invalid_grant" });
    xCodes.delete(body.code);
    const token = `x_fixture_${randomBytes(12).toString("hex")}`;
    xTokens.set(token, grant.login);
    return json(200, { access_token: token, token_type: "bearer", expires_in: 7200, scope: "users.read tweet.read" });
  }
  if (url.pathname === "/x/2/users/me") {
    const login = xTokens.get(/^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "");
    if (!login) return json(401, { error: "unauthorized" });
    if (url.searchParams.get("user.fields") === "confirmed_email") return json(403, { error: "insufficient_scope" });
    return json(200, { data: X_USERS[login] });
  }

  if (url.pathname === "/discord/api/oauth2/authorize") {
    if (url.searchParams.get("client_id") !== "fixture-discord" || !url.searchParams.get("state") || url.searchParams.get("scope") !== "identify") return json(400, { error: "invalid_request" });
    const login = url.searchParams.get("fixture_login");
    if (!DISCORD_USERS[login]) {
      const links = Object.keys(DISCORD_USERS).map((name) => `<li><a href="${url.pathname}${url.search}&amp;fixture_login=${name}">Authorize Discord as ${name}</a></li>`).join("");
      return send(200, `<!doctype html><meta charset="utf-8"><title>Fixture Discord</title><h1>Authorize Discord</h1><ul>${links}</ul>`, { "content-type": "text/html; charset=utf-8" });
    }
    const code = randomBytes(10).toString("hex");
    const back = new URL(url.searchParams.get("redirect_uri"));
    discordCodes.set(code, { login, redirectUri: back.href });
    back.searchParams.set("code", code);
    back.searchParams.set("state", url.searchParams.get("state"));
    return send(302, "", { location: back.href });
  }
  if (url.pathname === "/discord/api/oauth2/token" && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
    const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const [client, secret] = basic ? Buffer.from(basic, "base64").toString().split(":") : [body.client_id, body.client_secret];
    if (client !== "fixture-discord" || secret !== "fixture-discord-secret") return json(401, { error: "invalid_client" });
    const grant = discordCodes.get(body.code);
    if (!grant || body.redirect_uri !== grant.redirectUri) return json(400, { error: "invalid_grant" });
    discordCodes.delete(body.code);
    const token = `discord_fixture_${randomBytes(12).toString("hex")}`;
    discordTokens.set(token, grant.login);
    return json(200, { access_token: token, token_type: "Bearer", expires_in: 7200, scope: "identify" });
  }
  if (url.pathname === "/discord/api/users/@me" || url.pathname === "/discord/api/users/%40me") {
    const login = discordTokens.get(/^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "");
    return login ? json(200, DISCORD_USERS[login]) : json(401, { error: "unauthorized" });
  }

  // api.github.com as a user who signed in with the OAuth app sees it.
  const grant = userTokens.get(/^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "");
  const asUser = grant?.login;
  const userParts = parts[0] === "user" || (parts[0] === "repos" && /^Bearer gho_/i.test(req.headers.authorization ?? ""));
  if (userParts) {
    const u = USERS[asUser];
    if (!u) return json(401, { message: "Bad credentials" });
    const visible = [...repos.keys()].filter((key) => !key.startsWith("_") && !PRIVATE.has(key) && u.perm(key));
    const repoJson = (key) => {
      const [owner, name] = key.split("/");
      return { id: repoId(key), name, full_name: key, owner: { login: owner }, private: PRIVATE.has(key), default_branch: "main", permissions: permissions(u.perm(key)) };
    };
    const path = parts.join("/");
    if (path === "user") {
      if (grant.failExtraProfileLookup && !req.headers["x-github-api-version"] && ++grant.profileLookups === 2) {
        return json(503, { message: "Temporary outage" });
      }
      return json(200, { id: u.id, login: asUser, name: u.name, email: u.email, avatar_url: `https://avatars.githubusercontent.com/u/${u.id}?v=4` });
    }
    if (path === "user/emails") return json(200, [{ email: u.email, primary: true, verified: true, visibility: "private" }]);
    if (path === "user/orgs") return json(200, u.orgs.map((login) => ({ login })));
    if (path === "user/repos") return json(200, (url.searchParams.get("page") ?? "1") === "1" ? visible.map(repoJson) : []);
    if (parts[0] === "repos" && parts.length === 3) {
      const key = `${parts[1]}/${parts[2]}`.toLowerCase();
      return visible.includes(key) ? json(200, repoJson(key)) : json(404, { message: "Not Found" });
    }
    return json(404, { message: "Not Found" });
  }

  // Public profiles and their pictures, with a token or without one.
  if (parts[0] === "users" && (parts.length === 2 || (parts.length === 3 && parts[2] === "social_accounts"))) {
    hit(`profile:${parts[1].toLowerCase()}`);
    const p = PROFILES[parts[1].toLowerCase()];
    if (!p) return json(404, { message: "Not Found" });
    if (parts[2]) return json(200, p.social ?? []);
    const { social, ...profile } = p;
    return json(200, { location: null, ...profile, avatar_url: `${issuer}/_avatars/u/${p.id}?v=4` });
  }
  if (parts[0] === "_avatars") return send(200, PNG, { "content-type": "image/png", "content-length": String(PNG.length) });

  // api.github.com as the app sees it.
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
  const asApp = async () => {
    try {
      await jwtVerify(bearer ?? "", app.publicKey, { issuer: APP_CLIENT_ID, algorithms: ["RS256"] });
      return true;
    } catch {
      return false;
    }
  };
  if (parts[0] === "app" && parts[1] === "installations" && parts[3] === "access_tokens" && req.method === "POST") {
    if (!(await asApp())) return json(401, { message: "A JSON web token could not be decoded" });
    if (Number(parts[2]) === SUSPENDED) return json(403, { message: "This installation has been suspended" });
    if (Number(parts[2]) !== INSTALLATION) return json(404, { message: "Not Found" });
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { permissions } = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (permissions?.contents !== "read" || permissions.metadata !== "read" || Object.keys(permissions).length !== 2) {
      return json(422, { message: "The index must request only Contents and Metadata read permissions" });
    }
    const t = `ghs_fixture${randomBytes(12).toString("hex")}`;
    tokens.add(t);
    return json(201, { token: t, expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
  }
  if (url.pathname === "/app/installations") {
    if (!(await asApp())) return json(401, { message: "A JSON web token could not be decoded" });
    return json(200, [{ id: INSTALLATION }]);
  }
  if (parts[0] === "repos") {
    const [, owner, name, ...rest] = parts;
    const key = `${owner}/${name}`.toLowerCase();
    if (rest.join("/") === "installation") {
      if (!(await asApp())) return json(401, { message: "A JSON web token could not be decoded" });
      if (key === "fixture-org/suspended") return json(200, { id: SUSPENDED });
      return INSTALLED.has(key) ? json(200, { id: INSTALLATION }) : json(404, { message: "Not Found" });
    }
    if (!bearer || !tokens.has(bearer)) return json(401, { message: "Bad credentials" });
    const repo = repos.get(key);
    // Any token reads a public repository's metadata.
    if (rest.length === 0 && API_DOWN.has(key)) return json(503, { message: "Service unavailable" });
    if (rest.length === 0 && HIDDEN.has(key)) {
      hit(`gone:${key}`);
      return json(404, { message: "Not Found" });
    }
    if (rest.length === 0 && repo && !PRIVATE.has(key) && !INSTALLED.has(key)) return json(200, { id: repoId(key), name, owner: { login: owner }, private: false, default_branch: "main" });
    if (!repo || !INSTALLED.has(key)) return json(404, { message: "Not Found" });
    if (rest[0] === "collaborators" && rest[2] === "permission" && rest.length === 3) {
      const role = USERS[rest[1]]?.perm(key);
      if (!role) return json(404, { message: "Not Found" });
      return json(200, { permission: { maintain: "write", push: "write", pull: "read" }[role] ?? role, role_name: { push: "write", pull: "read" }[role] ?? role });
    }
    hit(`api:${key}`);
    const release = (tag) => ({ tag_name: tag, assets: [...repo.tags[tag].ids].map(([n, assetId]) => ({ id: assetId, name: n })) });
    if (rest.length === 0) return json(200, { id: repoId(key), name, owner: { login: owner }, private: PRIVATE.has(key), default_branch: "main" });
    if (rest.join("/") === "releases/latest") {
      hit(`latest:${key}`);
      return repo.latest ? json(200, release(repo.latest)) : json(404, { message: "Not Found" });
    }
    if (rest[0] === "releases" && rest[1] === "tags" && rest.length === 3) return repo.tags[rest[2]] ? json(200, release(rest[2])) : json(404, { message: "Not Found" });
    if (rest[0] === "contents" && rest.length > 1) {
      hit(`contents:${key}`);
      const file = repo.tags[url.searchParams.get("ref")]?.files.get(rest.slice(1).join("/"));
      if (!file) return json(404, { message: "Not Found" });
      if (req.headers.accept !== "application/vnd.github.raw") return json(200, { type: "file", path: rest.slice(1).join("/"), size: file.length });
      return send(200, file, { "content-length": String(file.length), "content-type": "application/vnd.github.raw" });
    }
    if (rest[0] === "releases" && rest[1] === "assets" && rest.length === 3) {
      const a = assets_.get(Number(rest[2]));
      if (!a || a.repo !== key) return json(404, { message: "Not Found" });
      if (RELOCATED.has(key)) return send(301, "", { location: `${issuer}/repositories/${repoId(key)}/releases/assets/${rest[2]}` });
      return serveAsset(a, Number(rest[2]));
    }
    return json(404, { message: "Not Found" });
  }
  // A relocated repository's asset, by repository id; needs the token and the Accept header again.
  // Where a repository is now, by its id (GET /repositories/<id>), with any token.
  if (parts[0] === "repositories" && parts.length === 2) {
    if (!bearer || !tokens.has(bearer)) return json(401, { message: "Bad credentials" });
    const key = [...repos.keys()].find((k) => !k.startsWith("_") && !HIDDEN.has(k) && !PRIVATE.has(k) && repoId(k) === Number(parts[1]));
    if (!key) return json(404, { message: "Not Found" });
    const [owner, name] = key.split("/");
    return json(200, { id: repoId(key), name, full_name: key, owner: { login: owner }, private: false });
  }
  if (parts[0] === "repositories" && parts[2] === "releases" && parts[3] === "assets" && parts.length === 5) {
    if (!bearer || !tokens.has(bearer)) return json(401, { message: "Bad credentials" });
    const a = assets_.get(Number(parts[4]));
    if (!a || repoId(a.repo) !== Number(parts[1])) return json(404, { message: "Not Found" });
    hit(`relocated:${a.repo}`);
    return serveAsset(a, Number(parts[4]));
  }
  function serveAsset(a, assetId) {
    const key = a.repo;
    const repo = repos.get(key);
    {
      if (req.headers.accept !== "application/octet-stream") return json(200, { id: assetId, name: a.name });
      if (DIRECT.has(key)) {
        hit(`direct:${key}`);
        const file = repo.tags[a.tag].assets.get(a.name);
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
        if (range) {
          const start = Number(range[1]);
          const end = Math.min(range[2] ? Number(range[2]) : file.length - 1, file.length - 1);
          if (start > end) return send(416, "", { "content-range": `bytes */${file.length}` });
          return send(206, file.subarray(start, end + 1), {
            "content-length": String(end - start + 1),
            "content-range": `bytes ${start}-${end}/${file.length}`,
            "accept-ranges": "bytes",
            "content-type": "application/octet-stream",
          });
        }
        return send(200, file, { "content-length": String(file.length), "accept-ranges": "bytes", "content-type": "application/octet-stream" });
      }
      const sig = randomBytes(16).toString("hex");
      signed.set(sig, a);
      return send(302, "", { location: `${issuer}/_signed/${sig}` });
    }
  }
  // A short-lived asset URL from the API. Like GitHub's, it refuses a second credential.
  if (parts[0] === "_signed") {
    const a = signed.get(parts[1]);
    if (!a) return send(404, "Not Found");
    if (req.headers.authorization) return send(400, "Only one auth mechanism allowed");
    hit(`signed:${a.repo}`);
    const file = repos.get(a.repo).tags[a.tag].assets.get(a.name);
    return send(200, file, { "content-length": String(file.length), "content-type": "application/octet-stream" });
  }

  // github.com and raw.githubusercontent.com: public repositories only.
  const [owner, name, ...rest] = parts;
  const key = `${owner}/${name}`.toLowerCase();
  const repo = PRIVATE.has(key) || HIDDEN.has(key) ? undefined : repos.get(key);
  if (!repo) return send(404, "Not Found");
  if (rest.join("/") === "releases/latest") {
    hit(`latest:${key}`);
    // GitHub's latest release is never a pre-release: a repository with only those has none.
    if (!repo.latest) return send(404, "Not Found");
    return send(302, "", { location: `https://github.com/${owner}/${name}/releases/tag/${repo.latest}` });
  }
  // github.com: release assets.
  if (rest[0] === "releases" && rest[1] === "download" && rest.length === 4) {
    const file = repo.tags[rest[2]]?.assets.get(rest[3]);
    if (!file) return send(404, "Not Found");
    if (HELD.has(key)) await new Promise((go) => HELD.get(key).push(go));
    return send(200, file, { "content-length": String(file.length), "content-type": "application/octet-stream" });
  }
  // raw.githubusercontent.com: repository files at a tag.
  const file = repo.tags[rest[0]]?.files.get(rest.slice(1).join("/"));
  if (file) return send(200, file, { "content-length": String(file.length), "content-type": "text/plain; charset=utf-8" });
  send(404, "Not Found");
});
server.listen(port, "127.0.0.1", () => {
  issuer = `http://127.0.0.1:${server.address().port}`;
  console.log(`fixture server on ${issuer}`);
});
