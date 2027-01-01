// End-to-end simulation of the unified 4-step upload protocol and explicit stable pointer
// (src/hosted.ts, docs/hosted-publish.md), run by tests/run-local.sh after the Hurl suite,
// with HOSTED_PART_SIZE at R2's 5 MiB minimum:
//
//   developer  signs up, approves an agent's gizlet-publish device code, creates a hosted gizlet,
//              patches ZIPs locally with patchZipVersion, uploads builds via the 4-step protocol
//              (with upload_token, multi-part concurrency, duplicate part idempotency, bad_part
//              checksum refusal, 409 incomplete missing list, and store art reuse: true), sets
//              stable synchronously (200 OK), verifies dev-pruning protection & instant rollback,
//              and checks SHA-256 byte-for-byte identity across local === R2 === /install === download.
//   device     installs on dev and stable channels, verifies /api/v1/updates upgrade + downgrade rollback.
//   github     switches stable pointer synchronously on github.com/* without creating tags, uploads a
//              manual build reusing GitHub Release store art, verifies direct-hash quarantine & rollback.
//   schema3    verifies Schema 3 runtime dependency gating on POST .../stable.
//
//   BASE=http://127.0.0.1:18787 FIXTURE=http://127.0.0.1:18788 SITE=http://gizlet.test node tests/sim/hosted.mjs
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { crc32, patchZipVersion } from "../../public/static/app/zip-patch.js";

const BASE = process.env.BASE ?? "http://127.0.0.1:18787";
const FIXTURE = process.env.FIXTURE ?? "http://127.0.0.1:18788";
const SITE = process.env.SITE ?? "http://gizlet.test";
const RUN = Date.now().toString(36);
const ID = `io.gizlet.hosted-${RUN}`;
const SLUG = `Snail-${RUN}`;
const OS = { target: "aarch64-unknown-linux-gnu", tier: "lite", entry: "bin/game" };
const MAC = { target: "aarch64-apple-darwin", tier: "full", entry: "bin/game" };

let step = 0;
const log = (who, msg) => console.log(`${String(++step).padStart(2)}. [${who}] ${msg}`);
const fail = (msg) => {
  throw new Error(msg);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => createHash("sha256").update(b).digest("hex");

async function call(method, path, { body, token, cookie, origin, raw, headers = {} } = {}) {
  const h = { "x-gizlet-client": "script", "cf-connecting-ip": "192.0.2.157", ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  if (token) h.authorization = `Bearer ${token}`;
  if (cookie) h.cookie = `better-auth.session_token=${cookie}`;
  if (origin) h.origin = origin;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}${path}`, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: "manual" });
    if (res.status !== 429 || attempt >= 8) return res;
    await res.body?.cancel();
    await sleep(10_000);
  }
}
async function json(res, want, what = res.url) {
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (want !== undefined && res.status !== want) fail(`${what}: expected ${want}, got ${res.status} ${JSON.stringify(data)}`);
  return data;
}
async function refused(res, status, code, what) {
  const data = await json(res, status, what);
  if (data?.error?.code !== code) fail(`${what}: expected ${code}, got ${JSON.stringify(data)}`);
  return data;
}

// --- developer signs up and authorizes an agent ------------------------------------------------
const email = `hosted-${RUN}@example.test`;
await json(await call("POST", "/api/v1/auth/sign-up/email", { origin: SITE, body: { email, password: "hosted gizlet sim 1", name: "Hosted Dev" } }), 200);
const mail = await json(await call("GET", `/api/v1/dev/mail?to=${encodeURIComponent(email)}`), 200);
const verified = await call("GET", `/api/v1/auth/verify-email?token=${/token=([^&]+)/.exec(mail.link)[1]}&callbackURL=%2Faccount`);
const web = verified.headers.get("set-auth-token");
if (!web) fail("no session after confirming the email");
const early = await json(await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: "early", id: `io.gizlet.early-${RUN}` } }), 403, "creating without a handle");
if (early.error.code !== "handle_required") fail(`creating without a handle: ${JSON.stringify(early)}`);
await json(await call("PUT", "/api/v1/me/handle", { token: web, origin: SITE, body: { handle: `Dev-${RUN}` } }), 200, "choosing a handle");
const me = await json(await call("GET", "/api/v1/me", { token: web }), 200);
const OWNER = me.user.handle;
if (OWNER !== `Dev-${RUN}`) fail(`the account's handle is ${OWNER}`);
const KEY = `gizlet.io/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`;
const H = `/api/v1/gizlets/${KEY}`;
log("developer", `signed up as @${OWNER}`);

const code = await json(await call("POST", "/api/v1/auth/device/code", { body: { client_id: "gizlet-publish" } }), 200);
await json(await call("GET", `/api/v1/auth/device?user_code=${encodeURIComponent(code.user_code)}`, { token: web }), 200, "claiming the code");
await json(await call("POST", "/api/v1/auth/device/approve", { token: web, origin: SITE, body: { userCode: code.user_code } }), 200, "approving the code");
const granted = await json(await call("POST", "/api/v1/auth/device/token", { body: { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: code.device_code, client_id: "gizlet-publish" } }), 200);
const agent = granted.access_token;
log("agent", "got a publish-only token through the device flow");
await refused(await call("GET", "/api/v1/me", { token: agent }), 403, "scope", "a publish token reading /me");
await refused(await call("GET", "/api/v1/me/cloud", { token: agent }), 403, "scope", "a publish token reading cloud saves");
await refused(await call("POST", "/api/v1/auth/device/approve", { token: agent, origin: SITE, body: { userCode: "AAAA-BBBB" } }), 403, "scope", "a publish token approving a device");
await refused(await call("GET", "/account", { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token opening /account");
await refused(await call("GET", `/account/gizlets/${KEY}`, { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token opening /account/gizlets");
log("agent", "the token reaches nothing but publishing");

// --- inspect and create --------------------------------------------------------------------------
const toml = (version = "0.1.0", { hosted = KEY, id = ID, packages = [OS, MAC] } = {}) =>
  [
    `id = "${id}"`,
    `name = "Hosted Snail"`,
    `version = "${version}"`,
    `description = "A gizlet published from a computer."`,
    `icon = "store/icon.png"`,
    hosted ? `hosted = "${hosted}"` : "",
    ...packages.flatMap((p) => ["", "[[packages]]", `target = "${p.target}"`, `tier = "${p.tier}"`, `entry = "${p.entry}"`]),
  ].join("\n");
const inspected = await json(await call("POST", "/api/v1/hosted/inspect", { body: { gizlet_toml: toml() } }), 200);
if (inspected.files.join() !== "store/icon.png" || inspected.packages.map((p) => p.platform).join() !== "gizlet-os,macos") fail(`inspect: ${JSON.stringify(inspected)}`);
await refused(await call("POST", "/api/v1/hosted/inspect", { body: { gizlet_toml: "id = 1" } }), 422, "bad_toml", "inspecting a broken gizlet.toml");

const GIZLET_ID = `snail-${RUN}`;
await refused(await call("POST", "/api/v1/hosted", { token: agent, body: { slug: "bad slug!", id: ID } }), 400, "bad_slug", "a bad slug");
const created = await json(await call("POST", "/api/v1/hosted", { token: agent, body: { slug: SLUG, id: ID, name: "Hosted Snail", gizlet_id: GIZLET_ID } }), 201, "creating");
if (created.repo !== KEY || created.next_build !== 1 || created.repository_id < 1e12 || created.gizlet_id !== GIZLET_ID) fail(`created: ${JSON.stringify(created)}`);
const reserved = await json(await call("GET", `/api/v1/links/${GIZLET_ID}`), 404, "reserved Gizlet ID before first release");
if (reserved?.error?.available !== false) fail(`reserved link should be unavailable: ${JSON.stringify(reserved)}`);
const mineEarly = await json(await call("GET", "/api/v1/me/gizlets", { token: web }), 200, "me/gizlets without GitHub");
const myHosted = mineEarly.gizlets.find((g) => g.repo === KEY);
if (!myHosted || !myHosted.hosted || myHosted.gizlet_id !== GIZLET_ID) fail(`me/gizlets missing hosted gizlet: ${JSON.stringify(mineEarly)}`);
await refused(await call("POST", "/api/v1/hosted", { token: agent, body: { slug: SLUG, id: `${ID}.other` } }), 409, "exists", "the same slug again");
await refused(await call("POST", "/api/v1/hosted", { token: agent, body: { slug: `${SLUG}-2`, id: ID } }), 409, "id_taken", "the same id again");
await refused(await call("POST", "/api/v1/hosted", { token: agent, body: { slug: `${SLUG}-3`, id: `${ID}.three`, gizlet_id: GIZLET_ID } }), 409, "link_taken", "the same gizlet_id again");
const listed = await json(await call("GET", "/api/v1/hosted", { token: agent }), 200);
if (!listed.gizlets.some((g) => g.repo === KEY && g.gizlet_id === GIZLET_ID)) fail("the new gizlet is not in GET /api/v1/hosted");
log("developer", `created ${KEY} (repository ${created.repository_id}, gizlet_id ${GIZLET_ID})`);

// --- 4-step builds with local zero-copy ZIP patching & upload_token ------------------------------
const icon = Buffer.from(await (await fetch(`${FIXTURE}/_fixture/png`)).arrayBuffer());
async function fixturePackage(p, { pad = 0, version = "0.1.0", id = ID, name = "Hosted Snail", extra = {} } = {}) {
  const q = new URLSearchParams({ id, name, version, target: p.target, tier: p.tier, entry: p.entry, pad: String(pad), ...extra });
  return Buffer.from(await (await fetch(`${FIXTURE}/_fixture/gzl?${q}`)).arrayBuffer());
}

async function patchBytes(buf, targetVersion) {
  const { blob } = await patchZipVersion(new Blob([buf]), targetVersion);
  return Buffer.from(await blob.arrayBuffer());
}

async function uploadMissing(repoPrefix, buildNum, uploadToken, partSize, missing, blobsBySha, { twice = false } = {}) {
  for (const m of missing) {
    const bytes = blobsBySha.get(m.sha256);
    if (!bytes) fail(`missing local blob for ${m.sha256}`);
    for (let part = 1; part <= m.parts; part++) {
      const slice = bytes.subarray((part - 1) * partSize, part * partSize);
      const res = await call("PUT", `${repoPrefix}/builds/${buildNum}/blobs/${m.sha256}/${part}`, {
        token: uploadToken,
        raw: slice,
        headers: { "content-type": "application/octet-stream" },
      });
      const want = part === m.parts ? 201 : 204;
      await json(res, want, `part ${part}/${m.parts}`);
      if (twice && part === 1) {
        await json(
          await call("PUT", `${repoPrefix}/builds/${buildNum}/blobs/${m.sha256}/${part}`, {
            token: uploadToken,
            raw: slice,
            headers: { "content-type": "application/octet-stream" },
          }),
          want,
          "a part sent twice",
        );
      }
    }
  }
}

async function build({
  version = "0.1.0",
  pad = 0,
  twice = false,
  reuseArt = false,
  expectMissing,
  testBadPart = false,
  testIncomplete = false,
} = {}) {
  const rawPkgs = [await fixturePackage(OS, { pad, version }), await fixturePackage(MAC, { version })];
  const artPayload = reuseArt ? [{ path: "store/icon.png", reuse: true }] : [{ path: "store/icon.png", size: icon.length, sha256: sha(icon) }];

  // Step 1: Open build
  const open = await json(
    await call("POST", `${H}/builds`, {
      token: agent,
      body: { gizlet_toml: toml(version), art: artPayload },
    }),
    201,
    "opening a build",
  );
  if (!open.upload_token) fail(`open missing upload_token: ${JSON.stringify(open)}`);

  // Submitting before Step 2 (PUT .../packages) MUST return 409 packages_not_registered.
  if (testIncomplete) {
    await refused(await call("POST", `${H}/builds/${open.build}/submit`, { token: open.upload_token }), 409, "packages_not_registered", "submit before registering packages");

    // Omit the Mac package so a valid size reaches missing_package without reserving or uploading a large blob.
    const gib = 1024 ** 3;
    for (const [target, size, code] of [
      [OS.target, gib + 1, "missing_package"],
      [OS.target, 2 * gib, "missing_package"],
      [OS.target, 2 * gib + 1, "bad_file"],
      ["wasm32-unknown-emscripten", gib / 2 + 1, "bad_file"],
    ]) {
      await refused(
        await call("PUT", `${H}/builds/${open.build}/packages`, {
          token: open.upload_token,
          body: { packages: [{ target, tier: OS.tier, size, sha256: sha(icon) }] },
        }),
        422,
        code,
        `checking ${target} package size ${size}`,
      );
    }
  }

  // Step 2: Patch ZIPs locally with open.version, hash final patched bytes, register packages using upload_token ONLY.
  const patchedPkgs = await Promise.all(rawPkgs.map((b) => patchBytes(b, open.version)));
  const reg = await json(
    await call("PUT", `${H}/builds/${open.build}/packages`, {
      token: open.upload_token,
      body: {
        packages: [OS, MAC].map((p, i) => ({ target: p.target, tier: p.tier, size: patchedPkgs[i].length, sha256: sha(patchedPkgs[i]) })),
      },
    }),
    200,
    "registering packages",
  );
  if (expectMissing !== undefined && reg.missing.length !== expectMissing) {
    fail(`expected ${expectMissing} missing blobs, got ${JSON.stringify(reg.missing)}`);
  }

  const blobsBySha = new Map([[sha(icon), icon], ...patchedPkgs.map((b) => [sha(b), b])]);

  // Test 409 incomplete returns structured missing objects [{sha256, size, parts}].
  if (testIncomplete && reg.missing.length) {
    const inc = await refused(await call("POST", `${H}/builds/${open.build}/submit`, { token: open.upload_token }), 409, "incomplete", "submitting before uploading");
    if (!Array.isArray(inc.error.missing) || typeof inc.error.missing[0]?.parts !== "number") {
      fail(`409 incomplete missing should be [{sha256,size,parts}], got ${JSON.stringify(inc)}`);
    }
  }

  // Test invalid upload_token rejected & bad sha256 single-part rejected by R2 native check (400 bad_part).
  if (testBadPart) {
    const single = reg.missing.find((m) => m.parts === 1);
    if (single) {
      await refused(
        await call("PUT", `${H}/builds/${open.build}/blobs/${single.sha256}/1`, {
          token: "invalid-token",
          raw: Buffer.alloc(single.size),
          headers: { "content-type": "application/octet-stream" },
        }),
        401,
        "unauthorized",
        "bad upload_token on blob part",
      );
      const corrupted = Buffer.from(blobsBySha.get(single.sha256));
      corrupted[0] ^= 0xff;
      await refused(
        await call("PUT", `${H}/builds/${open.build}/blobs/${single.sha256}/1`, {
          token: open.upload_token,
          raw: corrupted,
          headers: { "content-type": "application/octet-stream" },
        }),
        400,
        "bad_part",
        "corrupted single-part blob rejected by R2 sha256 check",
      );
    }
  }

  // Step 3: Upload missing blobs using upload_token ONLY.
  await uploadMissing(H, open.build, open.upload_token, reg.part_size, reg.missing, blobsBySha, { twice });

  // Step 4: Submit build using upload_token (idempotent on second submit).
  const submitted = await json(await call("POST", `${H}/builds/${open.build}/submit`, { token: open.upload_token }), 202, "submitting");
  await json(await call("POST", `${H}/builds/${open.build}/submit`, { token: open.upload_token }), 202, "submitting again");
  return { ...submitted, open, reg, patchedPkgs, osSha: sha(patchedPkgs[0]), macSha: sha(patchedPkgs[1]) };
}

async function waitFor(repoPrefix, tag) {
  for (let i = 0; i < 120; i++) {
    const rel = await json(await call("GET", `${repoPrefix}/releases/${encodeURIComponent(tag)}`), 200);
    if (rel.status === "ready") return rel;
    if (rel.status === "failed") fail(`${tag} failed: ${rel.error}`);
    await sleep(250);
  }
  fail(`${tag} never became ready`);
}

function unzipEntry(zip, name) {
  const at = zip.length - 22;
  const count = zip.readUInt16LE(at + 10);
  let p = zip.readUInt32LE(at + 16);
  for (let i = 0; i < count; i++) {
    const n = zip.readUInt16LE(p + 28);
    const entry = zip.subarray(p + 46, p + 46 + n).toString();
    const offset = zip.readUInt32LE(p + 42);
    const compressed = zip.readUInt32LE(p + 20);
    if (entry === name) {
      const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
      const data = zip.subarray(start, start + compressed);
      return zip.readUInt16LE(p + 10) === 8 ? inflateRawSync(data) : data;
    }
    p += 46 + n + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  fail(`no ${name} in the package`);
}

async function installed(repoPrefix, channel, wantVersion, wantSha, wantRepoId) {
  const got = await json(await call("GET", `${repoPrefix}/install?target=${OS.target}&tier=${OS.tier}&channel=${channel}`), 200, `install on ${channel}`);
  if (got.version !== wantVersion) fail(`install on ${channel}: expected version ${wantVersion}, got ${JSON.stringify(got)}`);
  if (wantRepoId && got.repository_id !== wantRepoId) fail(`install repo_id mismatch: ${JSON.stringify(got)}`);
  if (wantSha && got.package.sha256 !== wantSha) fail(`zero-rewrite SHA-256 mismatch on ${channel}: /install=${got.package.sha256} vs local=${wantSha}`);
  const pkg = Buffer.from(await (await fetch(`${BASE}${new URL(got.package.url).pathname}${new URL(got.package.url).search}`)).arrayBuffer());
  if (sha(pkg) !== got.package.sha256) fail("downloaded package bytes do not match /install sha256");
  const manifest = JSON.parse(unzipEntry(pkg, "manifest.json").toString());
  if (manifest.version !== wantVersion) fail(`manifest says ${manifest.version}, expected ${wantVersion}`);
  const sums = unzipEntry(pkg, "CHECKSUMS").toString();
  if (!sums.includes(`${sha(unzipEntry(pkg, "manifest.json"))}  manifest.json`)) fail("CHECKSUMS does not match manifest.json");
  return got;
}

// Build #1: multi-part upload (>5 MiB), duplicate part idempotency, bad_part test, 409 incomplete test.
const first = await build({ pad: 6 * 1024 * 1024, twice: true, testBadPart: true, testIncomplete: true });
if (first.tag !== "v0.1.0-dev.1") fail(`first build is ${first.tag}`);
await waitFor(H, first.tag);
await installed(H, "dev", "0.1.0-dev.1", first.osSha, created.repository_id);
const shortRedirect = await fetch(`${BASE}/${GIZLET_ID}`, { redirect: "manual", headers: { "x-gizlet-host": new URL(SITE).host } });
if (shortRedirect.status !== 302 || shortRedirect.headers.get("location") !== `/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`) {
  fail(`/${GIZLET_ID} answered ${shortRedirect.status} ${shortRedirect.headers.get("location")}`);
}
log("developer", `build 1 (${first.patchedPkgs[0].length} bytes, ${first.reg.missing.find((m) => m.parts > 1)?.parts} parts) ready as ${first.tag} with exact SHA-256 identity`);

// Build #2 & #3: reuse store/icon.png via { path, reuse: true } -> only 2 package blobs missing!
const second = await build({ reuseArt: true, expectMissing: 2 });
await waitFor(H, second.tag);
const third = await build({ reuseArt: true, expectMissing: 2 });
await waitFor(H, third.tag);
let state = await json(await call("GET", `${H}/manage`, { token: agent }), 200);
const roles = state.builds.map((b) => `${b.build}:${b.role}`).join(" ");
if (roles !== "3:latest 2:spare") fail(`dev builds after three uploads: ${roles}`);
if (!state.latest_art?.some((a) => a.path === "store/icon.png")) fail(`latest_art missing store/icon.png: ${JSON.stringify(state.latest_art)}`);
if ((await json(await call("GET", `${H}/releases/v0.1.0-dev.1`))).error?.code !== "not_found") fail("build 1 should be pruned after two newer unpinned dev builds");
if (!state.builds.every((b) => b.source.kind === "script")) fail("builds should record script source");
await installed(H, "dev", "0.1.0-dev.3", third.osSha, created.repository_id);
log("developer", "builds 2 & 3 reused store art; build 3 is latest dev, build 2 spare, build 1 pruned");

// --- refusals ------------------------------------------------------------------------------------
const artFiles = [{ path: "store/icon.png", size: icon.length, sha256: sha(icon) }];
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml("0.1.0", { id: "io.gizlet.other" }), art: artFiles } }), 422, "id_mismatch", "another id");
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml("0.1.0", { hosted: `gizlet.io/${OWNER.toLowerCase()}/other` }), art: artFiles } }), 422, "hosted_mismatch", "another hosted key");
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml("0.1.0-dev.1"), art: artFiles } }), 422, "bad_toml", "prerelease version in gizlet.toml");
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml(), art: [] } }), 422, "missing_file", "missing art");
await refused(await call("POST", `${H}/stable`, { token: agent, body: { build: 1 } }), 409, "not_promotable", "setting stable to a pruned build");
await refused(await call("PUT", `${H}/github`, { token: agent, body: { repo: "fixture-org/hello-gizlet" } }), 403, "browser_required", "binding with a publish token");
await refused(await call("DELETE", H, { token: agent, body: { confirm: SLUG.toLowerCase() } }), 403, "browser_required", "deleting with a publish token");
// PUT H/version has been removed -> 404.
const verRes = await call("PUT", `${H}/version`, { token: agent, body: { version: "0.2.0" } });
await verRes.body?.cancel();
if (verRes.status !== 404) fail(`PUT H/version should be 404 (removed), got ${verRes.status}`);

const peerEmail = `hosted-peer-${RUN}@example.test`;
await json(await call("POST", "/api/v1/auth/sign-up/email", { origin: SITE, body: { email: peerEmail, password: "hosted gizlet sim 2", name: "Peer" } }), 200);
const peerMail = await json(await call("GET", `/api/v1/dev/mail?to=${encodeURIComponent(peerEmail)}`), 200);
const peer = (await call("GET", `/api/v1/auth/verify-email?token=${/token=([^&]+)/.exec(peerMail.link)[1]}&callbackURL=%2Faccount`)).headers.get("set-auth-token");
await refused(await call("GET", `${H}/manage`, { token: peer }), 403, "not_owner", "another account reading manage");
log("developer", "all refusals and removed PUT /version answered expected codes");

// --- synchronous 200 stable pointer, pruning protection, and rollback ----------------------------
const st1 = await json(await call("POST", `${H}/stable`, { token: agent, body: { tag: second.tag } }), 200, "setting build 2 as stable");
if (st1.stable !== second.tag || st1.previous_stable !== null || st1.status !== "ready") fail(`stable 1: ${JSON.stringify(st1)}`);
await installed(H, "stable", "0.1.0-dev.2", second.osSha, created.repository_id);
await refused(await call("PUT", `/api/v1/me/ratings/${KEY}`, { token: web, origin: SITE, body: { stars: 5 } }), 403, "own_gizlet", "hosted owner rating own gizlet");
const peerRated = await json(await call("PUT", `/api/v1/me/ratings/${KEY}`, { token: peer, origin: SITE, body: { stars: 5 } }), 200, "peer rating hosted gizlet");
if (peerRated.stars !== 5) fail(`peer rating: ${JSON.stringify(peerRated)}`);

// Upload 3 new builds at version 0.2.0 -> v0.2.0-dev.4, .5, .6. Build 2 (stable_tag) MUST NOT be pruned!
const fourth = await build({ version: "0.2.0", reuseArt: true, expectMissing: 2 });
await waitFor(H, fourth.tag);
const fifth = await build({ version: "0.2.0", reuseArt: true, expectMissing: 2 });
await waitFor(H, fifth.tag);
const sixth = await build({ version: "0.2.0", reuseArt: true, expectMissing: 2 });
await waitFor(H, sixth.tag);

state = await json(await call("GET", `${H}/manage`, { token: agent }), 200);
if (state.stable_tag !== second.tag || !state.builds.some((b) => b.tag === second.tag && b.role === "stable")) {
  fail(`stable build 2 should be protected from dev pruning: ${JSON.stringify(state.builds)}`);
}
// Build 3 and 4 were unpinned and superseded by 5 and 6, so only 6 (latest), 5 (spare), and 2 (stable) remain.
if ((await json(await call("GET", `${H}/releases/${encodeURIComponent(fourth.tag)}`))).error?.code !== "not_found") {
  fail(`unpinned build 4 should have been pruned`);
}
await installed(H, "stable", "0.1.0-dev.2", second.osSha, created.repository_id);
log("developer", "build 2 marked stable synchronously (200 OK) with exact SHA-256 and protected across 3 newer dev uploads");

// Move stable forward to build 5 (v0.2.0-dev.5) -> build 2 becomes previous_stable.
const st2 = await json(await call("POST", `${H}/stable`, { token: agent, body: { build: 5 } }), 200, "moving stable to build 5");
if (st2.stable !== fifth.tag || st2.previous_stable !== second.tag) fail(`stable 2: ${JSON.stringify(st2)}`);
await installed(H, "stable", "0.2.0-dev.5", fifth.osSha, created.repository_id);

// Upload build 7 -> BOTH stable_tag (5) and previous_stable_tag (2) survive cleanup.
const seventh = await build({ version: "0.2.0", reuseArt: true, expectMissing: 2 });
await waitFor(H, seventh.tag);
state = await json(await call("GET", `${H}/manage`, { token: agent }), 200);
if (state.stable_tag !== fifth.tag || state.previous_stable_tag !== second.tag) fail(`stable/prev mismatch: ${JSON.stringify(state)}`);
if (!state.builds.some((b) => b.tag === second.tag && b.role === "previous_stable" && b.promotable)) {
  fail(`previous_stable build 2 should stay listed and promotable: ${JSON.stringify(state.builds)}`);
}

// Roll back stable to previous_stable (build 2, v0.1.0-dev.2) -> synchronous 200 OK!
const rollback = await json(await call("POST", `${H}/stable`, { token: agent, body: { tag: second.tag } }), 200, "rolling back stable to build 2");
if (rollback.stable !== second.tag || rollback.previous_stable !== fifth.tag) fail(`rollback: ${JSON.stringify(rollback)}`);
await installed(H, "stable", "0.1.0-dev.2", second.osSha, created.repository_id);

// Device explicitly on stable channel running 0.2.0-dev.5 gets downgrade: true to 0.1.0-dev.2!
const rollbackUpdates = await json(
  await call("POST", "/api/v1/updates", {
    body: {
      target: OS.target,
      tier: OS.tier,
      installed: [{ repo: KEY, repository_id: created.repository_id, id: ID, version: "0.2.0-dev.5", channel: "stable" }],
    },
  }),
  200,
  "updates after stable rollback",
);
if (rollbackUpdates.gizlets[0]?.status !== "update" || rollbackUpdates.gizlets[0].version !== "0.1.0-dev.2" || rollbackUpdates.gizlets[0].downgrade !== true) {
  fail(`rollback updates: ${JSON.stringify(rollbackUpdates.gizlets[0])}`);
}
log("device", "explicit stable pointer rollback returned downgrade: true on /api/v1/updates");

// --- pages & lists -------------------------------------------------------------------------------
const page = await fetch(`${BASE}/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`, { headers: { "x-gizlet-host": new URL(SITE).host } });
if (page.status !== 200 || !(await page.text()).includes("Hosted Snail")) fail(`the hosted gizlet's page answered ${page.status}`);
const keyPage = await fetch(`${BASE}/${KEY}`, { redirect: "manual", headers: { "x-gizlet-host": new URL(SITE).host } });
if (keyPage.status !== 301 || keyPage.headers.get("location") !== `/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`) fail(`/${KEY} answered ${keyPage.status} ${keyPage.headers.get("location")}`);
const shown = await json(await call("GET", H), 200);
if (!shown.hosted || shown.github_url !== null || shown.share_url !== `${SITE}/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`) fail(`gizlet: ${JSON.stringify(shown)}`);
const oldList = await json(await call("GET", "/api/v1/gizlets?scope=web&limit=100"), 200);
if (oldList.gizlets.some((g) => g.repo === KEY)) fail("lists without hosted=1 must leave hosted gizlets out");
log("device", "pages and legacy gizlet list filtering verified");

// --- leaderboard ---------------------------------------------------------------------------------
const board = await json(await call("GET", "/api/v1/social/contributors/github"), 200);
if (board.contributors.some((e) => e.login === OWNER.toLowerCase() || e.page === `/@${OWNER}`)) {
  fail("owner without GitHub should not appear on GitHub leaderboard");
}
// Before listing, the hosted gizlet has earned 0 Fame, so its owner does not appear yet.
const fameBefore = await json(await call("GET", "/api/v1/fame/leaderboard"), 200);
if (fameBefore.users.some((u) => u.handle.toLowerCase() === OWNER.toLowerCase())) {
  fail(`zero-Fame hosted owner should not appear on Gizlet Fame leaderboard: ${JSON.stringify(fameBefore.users)}`);
}
{
  await json(
    await call("POST", `/api/v1/dev/gizlets/${KEY}/visibility`, { body: { visibility: "listed" } }),
    200,
    "listing hosted gizlet for Fame leaderboard",
  );
  // Still absent from GitHub leaderboard, now ranked on Gizlet's user Fame leaderboard.
  const ghAfter = await json(await call("GET", "/api/v1/social/contributors/github"), 200);
  if (ghAfter.contributors.some((e) => e.login === OWNER.toLowerCase() || e.page === `/@${OWNER}`)) {
    fail("listed owner without GitHub should still not appear on GitHub leaderboard");
  }
  const fameAfter = await json(await call("GET", "/api/v1/fame/leaderboard"), 200);
  const hostedEntry = fameAfter.users.find((u) => u.handle.toLowerCase() === OWNER.toLowerCase());
  if (!hostedEntry || hostedEntry.page !== `/@${OWNER}` || hostedEntry.gizlets < 1 || hostedEntry.fame < 50 || hostedEntry.verified !== false) {
    fail(`listed hosted-only owner missing or wrong on Gizlet Fame leaderboard: ${JSON.stringify(fameAfter.users)}`);
  }
  // Hosted-only creator links Bilibili (no GitHub required): appears on /api/v1/social/contributors/bilibili
  // AND exposes developer.socials on GET /api/v1/gizlets/gizlet.io/<owner>/<slug>.
  await json(
    await call("PUT", "/api/v1/me/socials/bilibili", {
      token: web,
      origin: SITE,
      body: { url: "https://space.bilibili.com/77889900", handle: "HostedBili" },
    }),
    200,
    "setting Bilibili social link for hosted-only creator",
  );
  const biliBoard = await json(await call("GET", "/api/v1/social/contributors/bilibili"), 200);
  const biliEntry = biliBoard.contributors.find((e) => e.login === "HostedBili");
  if (!biliEntry || biliEntry.page !== `/@${OWNER}` || biliEntry.mention !== "@HostedBili" || biliEntry.verified !== false || biliEntry.fame < 50) {
    fail(`hosted-only creator missing from Bilibili leaderboard: ${JSON.stringify(biliBoard)}`);
  }
  const hostedDetail = await json(await call("GET", H), 200);
  const detailBili = hostedDetail.developer?.socials?.find((s) => s.platform === "bilibili");
  if (!hostedDetail.developer || hostedDetail.developer.handle?.toLowerCase() !== OWNER.toLowerCase() || detailBili?.mention !== "@HostedBili") {
    fail(`hosted gizlet detail missing creator socials: ${JSON.stringify(hostedDetail.developer)}`);
  }
  await call("DELETE", "/api/v1/me/socials/bilibili", { token: web, origin: SITE });
  log("admin", `listed hosted-only owner @${OWNER} appeared on Gizlet Fame & Bilibili leaderboards (${hostedEntry.fame} Fame) and exposed developer.socials while staying off GitHub board`);
}

// --- GitHub Actions of unbound repo --------------------------------------------------------------
const actions = async (repo, ref = "refs/heads/main", event = "push") => (await (await fetch(`${FIXTURE}/token?${new URLSearchParams({ repo, ref, event })}`)).json()).value;
await refused(await call("POST", `${H}/builds`, { token: await actions("fixture-org/hello-gizlet"), body: { gizlet_toml: toml(), art: artFiles } }), 403, "not_bound", "unbound repo Actions");
await refused(await call("PUT", `${H}/github`, { token: web, origin: SITE, body: { repo: "fixture-org/hello-gizlet" } }), 403, "github_not_linked", "binding without GitHub linked");
log("actions", "unbound repo rejected and binding requires linked GitHub");

// --- GitHub-linked gizlet: instant stable pointer switch & 4-step upload reusing GitHub art ------
async function githubSignIn(login) {
  const start = await call("POST", "/api/v1/auth/sign-in/social", { origin: SITE, body: { provider: "github", callbackURL: "/account#gizlets" } });
  const { url: authUrl } = await json(start, 200, `sign-in social ${login}`);
  const stateCookie = /better-auth\.state=([^;]+)/.exec(start.headers.get("set-cookie") ?? "")?.[1];
  const cb = await fetch(`${authUrl}&fixture_login=${encodeURIComponent(login)}`, { redirect: "manual" });
  const loc = new URL(cb.headers.get("location"));
  const fin = await fetch(`${BASE}${loc.pathname}${loc.search}`, {
    redirect: "manual",
    headers: { cookie: `better-auth.state=${stateCookie}`, "cf-connecting-ip": "192.0.2.157" },
  });
  const token = fin.headers.get("set-auth-token");
  if (!token) fail(`no session token for ${login}`);
  return token;
}

const ghAdmin = await githubSignIn("fixture-dev");
const ghPushOnly = await githubSignIn("fixture-maintainer");

async function ensurePublished(ghRepo, tag) {
  const apiPath = `/api/v1/gizlets/github.com/${ghRepo}`;
  const cur = await call("GET", `${apiPath}/releases/${encodeURIComponent(tag)}`);
  if (cur.status === 200) {
    const body = await cur.json();
    if (body.status === "ready") return;
  } else {
    await cur.body?.cancel();
  }
  await json(await call("POST", "/api/v1/publish", { token: await actions(ghRepo, `refs/tags/${tag}`, "push"), body: { tag } }), 202, `publishing ${ghRepo} ${tag}`);
  await waitFor(apiPath, tag);
}

// 1) Instant stable pointer switch on github.com/fixture-org/two-channels (no ZIP rewrite, sync 200 OK!)
const TC = "/api/v1/gizlets/github.com/fixture-org/two-channels";
let tcCheck = await call("GET", `${TC}/manage`, { token: ghAdmin });
if (tcCheck.status === 404) {
  await tcCheck.body?.cancel();
  await ensurePublished("fixture-org/two-channels", "v0.4.2-dev.17");
  tcCheck = await call("GET", `${TC}/manage`, { token: ghAdmin });
}
const tcManage = await json(tcCheck, 200, "two-channels manage");
if (tcManage.kind !== "github" || !tcManage.can_manage) fail(`two-channels manage: ${JSON.stringify(tcManage)}`);
const tcDev = tcManage.builds.find((b) => !b.is_stable && b.promotable);
if (!tcDev) fail(`two-channels should have a promotable dev release: ${JSON.stringify(tcManage.builds)}`);
const tcDevInstall = await json(await call("GET", `${TC}/install?target=${OS.target}&tier=${OS.tier}&channel=dev`), 200, "two-channels dev install before stable switch");
await refused(await call("POST", `${TC}/stable`, { token: ghPushOnly, origin: SITE, body: { tag: tcDev.tag } }), 403, "forbidden", "non-maintainer switching stable pointer");
await refused(await call("POST", `${TC}/builds`, { token: await actions("fixture-org/two-channels"), body: { gizlet_toml: toml(), art: artFiles } }), 403, "scope", "Actions OIDC on github.com builds");

const tcStable = await json(await call("POST", `${TC}/stable`, { token: ghAdmin, origin: SITE, body: { tag: tcDev.tag } }), 200, `setting two-channels stable to ${tcDev.tag}`);
if (tcStable.stable !== tcDev.tag || tcStable.status !== "ready") fail(`tcStable: ${JSON.stringify(tcStable)}`);
const tcInstall = await installed(TC, "stable", tcDev.version, tcDevInstall.package.sha256);
if (tcInstall.tag !== tcDev.tag) fail(`expected stable tag ${tcDev.tag}, got ${tcInstall.tag}`);
log("developer", `github.com/fixture-org/two-channels stable pointer switched synchronously to ${tcDev.tag} with identical SHA-256`);

// 2) Manual 4-step upload on github.com/fixture-org/hello-gizlet reusing GitHub Release store art, then mark stable.
const HG = "/api/v1/gizlets/github.com/fixture-org/hello-gizlet";
await ensurePublished("fixture-org/hello-gizlet", "v0.2.0");
const hgDetail = await json(await call("GET", HG), 200);
const hgToml = [
  `id = "${hgDetail.id}"`,
  `name = "Hello Gizlet"`,
  `version = "0.3.0"`,
  `description = "Manual upload onto a GitHub gizlet."`,
  `icon = "store/icon.png"`,
  "",
  "[[packages]]",
  `target = "${OS.target}"`,
  `tier = "${OS.tier}"`,
  `entry = "${OS.entry}"`,
].join("\n");
const hgOpen = await json(
  await call("POST", `${HG}/builds`, {
    token: ghAdmin,
    origin: SITE,
    body: { gizlet_toml: hgToml, art: [{ path: "store/icon.png", reuse: true }] },
  }),
  201,
  "opening manual build on github.com/fixture-org/hello-gizlet with art reuse",
);
const hgRawPkg = await fixturePackage(OS, { id: hgDetail.id, name: "Hello Gizlet", version: "0.3.0" });
const hgPatchedPkg = await patchBytes(hgRawPkg, hgOpen.version);
const hgSha = sha(hgPatchedPkg);
const hgReg = await json(
  await call("PUT", `${HG}/builds/${hgOpen.build}/packages`, {
    token: hgOpen.upload_token,
    body: { packages: [{ target: OS.target, tier: OS.tier, size: hgPatchedPkg.length, sha256: hgSha }] },
  }),
  200,
  "registering github.com manual build package",
);
await uploadMissing(HG, hgOpen.build, hgOpen.upload_token, hgReg.part_size, hgReg.missing, new Map([[hgSha, hgPatchedPkg]]));
const hgSub = await json(await call("POST", `${HG}/builds/${hgOpen.build}/submit`, { token: hgOpen.upload_token }), 202, "submitting github.com manual build");
await waitFor(HG, hgSub.tag);
await installed(HG, "dev", hgOpen.version, hgSha);

const hgStable = await json(await call("POST", `${HG}/stable`, { token: ghAdmin, origin: SITE, body: { tag: hgSub.tag } }), 200, "setting hello-gizlet stable to uploaded build");
if (hgStable.stable !== hgSub.tag || hgStable.previous_stable !== "v0.2.0") fail(`hgStable: ${JSON.stringify(hgStable)}`);
const hgStableInstall = await installed(HG, "stable", hgOpen.version, hgSha);
log("developer", `manual 4-step upload ${hgSub.tag} on github.com/fixture-org/hello-gizlet reused GitHub art and became stable synchronously`);

// 3) Direct-hash quarantine + automatic stable_tag rollback when infected
{
  const hgRel = await json(await call("GET", `${HG}/releases/${encodeURIComponent(hgSub.tag)}`), 200);
  await json(
    await call("POST", `/api/v1/dev/gizlets/github.com/fixture-org/hello-gizlet/releases/${encodeURIComponent(hgSub.tag)}/scan`, {
      body: { result: "infected", revision: hgRel.revision, engine: "TestAV", note: "eicar-direct" },
    }),
    200,
    "reporting stable uploaded release infected",
  );
  const afterScan = await json(await call("GET", `${HG}/releases/${encodeURIComponent(hgSub.tag)}`), 200);
  if (afterScan.status !== "failed") fail(`quarantined release stayed ${afterScan.status}`);
  const dlAfterScan = await fetch(`${BASE}${new URL(hgStableInstall.package.url).pathname}${new URL(hgStableInstall.package.url).search}`, { redirect: "manual" });
  await dlAfterScan.body?.cancel();
  if (dlAfterScan.status !== 410) fail(`quarantined package returned ${dlAfterScan.status}, expected 410`);
  // stable_tag MUST have automatically rolled back to v0.2.0!
  const hgManageAfter = await json(await call("GET", `${HG}/manage`, { token: ghAdmin }), 200);
  if (hgManageAfter.stable_tag !== "v0.2.0") fail(`stable_tag did not roll back to v0.2.0 after quarantine: ${JSON.stringify(hgManageAfter)}`);
  log("admin", `quarantine marked ${hgSub.tag} failed (410) and rolled stable_tag back to v0.2.0`);
}

// 4) Hosted Schema 3 runtime + runner-backed hosted game (synchronous stable gating)
const rtSlug = `rt-${Date.now()}`;
const rtId = `io.gizlet.rt${Date.now()}`;
const rtRepo = `gizlet.io/${OWNER.toLowerCase()}/${rtSlug}`;
const RT = `/api/v1/gizlets/${rtRepo}`;
await json(await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: rtSlug, id: rtId, name: "Hosted Runtime" } }), 201, "creating hosted runtime");
const rtToml = [
  `id = "${rtId}"`,
  'name = "Hosted Runtime"',
  'version = "0.1.0"',
  'kind = "runtime"',
  "",
  "[[packages]]",
  `target = "${OS.target}"`,
  `tier = "${OS.tier}"`,
  'rootfs = "rt.sqfs"',
  'entry = "bin/runner"',
  'mount_names = ["hosted_rt.sqfs"]',
].join("\n");
const rtOpen = await json(await call("POST", `${RT}/builds`, { token: web, origin: SITE, body: { gizlet_toml: rtToml, art: [] } }), 201, "opening hosted runtime build");
const rtRaw = await fixturePackage(OS, { id: rtId, name: "Hosted Runtime", version: "0.1.0", extra: { kind: "runtime", rootfs: "rt.sqfs", entry: "bin/runner", mount_names: JSON.stringify(["hosted_rt.sqfs"]) } });
const rtPatched = await patchBytes(rtRaw, rtOpen.version);
const rtReg = await json(
  await call("PUT", `${RT}/builds/${rtOpen.build}/packages`, {
    token: rtOpen.upload_token,
    body: { packages: [{ target: OS.target, tier: OS.tier, size: rtPatched.length, sha256: sha(rtPatched) }] },
  }),
  200,
  "registering runtime package",
);
await uploadMissing(RT, rtOpen.build, rtOpen.upload_token, rtReg.part_size, rtReg.missing, new Map([[sha(rtPatched), rtPatched]]));
const rtSub = await json(await call("POST", `${RT}/builds/${rtOpen.build}/submit`, { token: rtOpen.upload_token }), 202, "submitting hosted runtime");
await waitFor(RT, rtSub.tag);

const pmSlug = `pm-${Date.now()}`;
const pmId = `io.gizlet.pm${Date.now()}`;
const pmRepo = `gizlet.io/${OWNER.toLowerCase()}/${pmSlug}`;
const PM = `/api/v1/gizlets/${pmRepo}`;
await json(await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: pmSlug, id: pmId, name: "Hosted PM Game" } }), 201, "creating hosted runner game");
const pmToml = [
  `id = "${pmId}"`,
  'name = "Hosted PM Game"',
  'version = "0.1.0"',
  'category = "game"',
  'platform = "portmaster"',
  "",
  "[[packages]]",
  `target = "${OS.target}"`,
  `tier = "${OS.tier}"`,
  'entry = "Sample Game.sh"',
  `runner = "${rtRepo}"`,
  'args = ["--hosted"]',
].join("\n");
const pmOpen = await json(await call("POST", `${PM}/builds`, { token: web, origin: SITE, body: { gizlet_toml: pmToml, art: [] } }), 201, "opening hosted runner game build");
const pmRaw = await fixturePackage(OS, { id: pmId, name: "Hosted PM Game", version: "0.1.0", extra: { platform: "portmaster", entry: "Sample Game.sh", runner: rtRepo, args: JSON.stringify(["--hosted"]) } });
const pmPatched = await patchBytes(pmRaw, pmOpen.version);
const pmReg = await json(
  await call("PUT", `${PM}/builds/${pmOpen.build}/packages`, {
    token: pmOpen.upload_token,
    body: { packages: [{ target: OS.target, tier: OS.tier, size: pmPatched.length, sha256: sha(pmPatched) }] },
  }),
  200,
  "registering runner game package",
);
await uploadMissing(PM, pmOpen.build, pmOpen.upload_token, pmReg.part_size, pmReg.missing, new Map([[sha(pmPatched), pmPatched]]));
const pmSub = await json(await call("POST", `${PM}/builds/${pmOpen.build}/submit`, { token: pmOpen.upload_token }), 202, "submitting hosted runner game");
await waitFor(PM, pmSub.tag);

// Setting consumer game stable while runtime has no stable_tag MUST fail (422 bad_toml).
await refused(await call("POST", `${PM}/stable`, { token: web, origin: SITE, body: { tag: pmSub.tag } }), 422, "bad_toml", "setting game stable while runtime only has dev");

// Mark runtime stable (200 OK), then mark game stable (200 OK)!
await json(await call("POST", `${RT}/stable`, { token: web, origin: SITE, body: { tag: rtSub.tag } }), 200, "setting hosted runtime stable");
await json(await call("POST", `${PM}/stable`, { token: web, origin: SITE, body: { tag: pmSub.tag } }), 200, "setting hosted runner game stable");

const rtManage = await json(await call("GET", `${RT}/manage`, { token: web }), 200, "reading hosted runtime manage state");
if (rtManage.kind !== "hosted" || rtManage.gizlet_kind !== "runtime" || rtManage.category !== null || rtManage.platform !== null || !rtManage.mount_names?.includes("hosted_rt.sqfs")) {
  fail(`unexpected hosted runtime manage state: ${JSON.stringify(rtManage)}`);
}
const pmManage = await json(await call("GET", `${PM}/manage`, { token: web }), 200, "reading hosted runner game manage state");
if (pmManage.kind !== "hosted" || pmManage.gizlet_kind !== "app" || pmManage.category !== "game" || pmManage.platform !== "portmaster" || pmManage.runner !== rtRepo || pmManage.args?.[0] !== "--hosted") {
  fail(`unexpected hosted runner game manage state: ${JSON.stringify(pmManage)}`);
}

const pmInstall = await json(await call("GET", `${PM}/install?target=${OS.target}&tier=${OS.tier}`), 200, "installing hosted runner game");
if (pmInstall.platform !== "portmaster" || pmInstall.runtimes?.length !== 1 || pmInstall.runtimes[0].repo !== rtRepo) {
  fail(`unexpected hosted runner install answer: ${JSON.stringify(pmInstall)}`);
}
const hostedUpdates = await json(
  await call("POST", "/api/v1/updates", {
    body: {
      target: OS.target,
      tier: OS.tier,
      installed: [
        { repo: rtRepo, repository_id: pmInstall.runtimes[0].repository_id, id: rtId, version: "0.0.1" },
        { repo: pmRepo, repository_id: pmInstall.repository_id, id: pmId, version: "0.0.1" },
      ],
    },
  }),
  200,
  "hosted runtime & runner game /updates",
);
if (hostedUpdates.gizlets[0].status !== "update" || hostedUpdates.gizlets[1].status !== "update" || hostedUpdates.gizlets[1].runtimes[0].repo !== rtRepo) {
  fail(`unexpected hosted updates answer: ${JSON.stringify(hostedUpdates)}`);
}
log("developer", `hosted Schema 3 runtime (${rtRepo}) and runner game (${pmRepo}) passed synchronous stable gating, install, and /updates`);

// 5) Hosted category = "app" supports platform inspection (explicit platform + default native)
const inspectNesApp = await json(
  await call("POST", "/api/v1/hosted/inspect", {
    token: web,
    origin: SITE,
    body: {
      gizlet_toml: [
        'id = "dev.sim.nesapp"',
        'name = "NES Tracker"',
        'version = "0.1.0"',
        'kind = "app"',
        'category = "app"',
        'platform = "nes"',
        "",
        "[[packages]]",
        `target = "${OS.target}"`,
        `tier = "${OS.tier}"`,
        'entry = "tracker.nes"',
        `runner = "${rtRepo}"`,
      ].join("\n"),
    },
  }),
  200,
  "inspecting hosted NES app",
);
if (inspectNesApp.kind !== "app" || inspectNesApp.category !== "app" || inspectNesApp.platform !== "nes") {
  fail(`unexpected hosted NES app inspect answer: ${JSON.stringify(inspectNesApp)}`);
}
const inspectDefaultApp = await json(
  await call("POST", "/api/v1/hosted/inspect", {
    token: web,
    origin: SITE,
    body: {
      gizlet_toml: [
        'id = "dev.sim.plainapp"',
        'name = "Plain App"',
        'version = "0.1.0"',
        'category = "app"',
        "",
        "[[packages]]",
        `target = "${OS.target}"`,
        `tier = "${OS.tier}"`,
        'entry = "bin/app"',
      ].join("\n"),
    },
  }),
  200,
  "inspecting hosted default native app",
);
if (inspectDefaultApp.kind !== "app" || inspectDefaultApp.category !== "app" || inspectDefaultApp.platform !== "native") {
  fail(`unexpected hosted default app inspect answer: ${JSON.stringify(inspectDefaultApp)}`);
}

// 6) Schema 4 split asset packages (.gzl + .gzla): 4-step upload, 0 B reuse, ?split=1 gating, Web Player layered serving, and single-version R2 GC
{
  const makeStoredZip = (entries) => {
    const locals = [];
    const cds = [];
    let off = 0;
    for (const [name, content, mode = 0o100644] of entries) {
      const nameB = Buffer.from(name, "utf8");
      const data = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
      const c = crc32(data);
      const lfh = Buffer.alloc(30 + nameB.length);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt32LE(c, 14);
      lfh.writeUInt32LE(data.length, 18);
      lfh.writeUInt32LE(data.length, 22);
      lfh.writeUInt16LE(nameB.length, 26);
      nameB.copy(lfh, 30);
      locals.push(lfh, data);
      const cd = Buffer.alloc(46 + nameB.length);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(0x031e, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt32LE(c, 16);
      cd.writeUInt32LE(data.length, 20);
      cd.writeUInt32LE(data.length, 24);
      cd.writeUInt16LE(nameB.length, 28);
      cd.writeUInt32LE((mode << 16) >>> 0, 38);
      cd.writeUInt32LE(off, 42);
      nameB.copy(cd, 46);
      cds.push(cd);
      off += lfh.length + data.length;
    }
    const dir = Buffer.concat(cds);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(dir.length, 12);
    eocd.writeUInt32LE(off, 16);
    return Buffer.concat([...locals, dir, eocd]);
  };
  const makeGzlaBuf = (id, name, mount, files) => {
    const meta = Buffer.from(`${JSON.stringify({ schema: 1, id, name, mount }, null, 2)}\n`);
    const all = [["asset.json", meta], ...Object.entries(files).map(([k, v]) => [k, Buffer.from(v)])];
    const cs = `${all
      .slice()
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, d]) => `${sha(d)}  ${k}`)
      .join("\n")}\n`;
    return makeStoredZip([...all, ["CHECKSUMS", cs]]);
  };
  const makeWebGzlBuf = (id, version, html) => {
    const manifest = Buffer.from(
      `${JSON.stringify({ schema: 2, kind: "app", id, name: "Split Sim", version, runtime: 1, target: "wasm32-unknown-emscripten", tier: "full", entry: "index.html" }, null, 2)}\n`,
    );
    const body = Buffer.from(html, "utf8");
    const cs = `${sha(body)}  index.html\n${sha(manifest)}  manifest.json\n`;
    return makeStoredZip([
      ["index.html", body],
      ["manifest.json", manifest],
      ["CHECKSUMS", cs],
    ]);
  };

  const spSlug = `split-${Date.now()}`;
  const spId = `io.gizlet.split${Date.now()}`;
  const spRepo = `gizlet.io/${OWNER.toLowerCase()}/${spSlug}`;
  const SP = `/api/v1/gizlets/${spRepo}`;
  await json(await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: spSlug, id: spId, name: "Split Sim" } }), 201, "creating split hosted gizlet");

  const spToml = [
    `id = "${spId}"`,
    'name = "Split Sim"',
    'version = "0.1.0"',
    `hosted = "${spRepo}"`,
    "",
    "[[assets]]",
    'name = "audio"',
    'mount = "assets/audio"',
    "",
    "[[packages]]",
    `target = "${OS.target}"`,
    `tier = "${OS.tier}"`,
    'entry = "bin/game"',
    'assets = ["audio"]',
    "",
    "[[packages]]",
    'target = "wasm32-unknown-emscripten"',
    'tier = "full"',
    'entry = "index.html"',
    'assets = ["audio"]',
  ].join("\n");

  const patchSplit = async (buf, version, resolvedAssets) => {
    const { blob } = await patchZipVersion(new Blob([buf]), version, resolvedAssets);
    return Buffer.from(await blob.arrayBuffer());
  };

  async function uploadSplitBuild(audioBufOrReuse, salt) {
    const open = await json(
      await call("POST", `${SP}/builds`, {
        token: agent,
        body: {
          gizlet_toml: spToml,
          art: [],
          assets: [
            audioBufOrReuse === "reuse"
              ? { name: "audio", reuse: true }
              : { name: "audio", size: audioBufOrReuse.length, sha256: sha(audioBufOrReuse) },
          ],
        },
      }),
      201,
      "opening split build",
    );
    const osRaw = await fixturePackage(OS, { id: spId, name: "Split Sim", version: "0.1.0", pad: salt });
    const webRaw = makeWebGzlBuf(spId, "0.1.0", `<!doctype html><p>build-${salt}</p>`);
    const osPatched = await patchSplit(osRaw, open.version, open.resolved_assets);
    const webPatched = await patchSplit(webRaw, open.version, open.resolved_assets);
    const reg = await json(
      await call("PUT", `${SP}/builds/${open.build}/packages`, {
        token: open.upload_token,
        body: {
          packages: [
            { target: OS.target, tier: OS.tier, size: osPatched.length, sha256: sha(osPatched) },
            { target: "wasm32-unknown-emscripten", tier: "full", size: webPatched.length, sha256: sha(webPatched) },
          ],
        },
      }),
      200,
      "registering split packages",
    );
    const blobs = new Map([
      [sha(osPatched), osPatched],
      [sha(webPatched), webPatched],
    ]);
    if (audioBufOrReuse !== "reuse") blobs.set(sha(audioBufOrReuse), audioBufOrReuse);
    await uploadMissing(SP, open.build, open.upload_token, reg.part_size, reg.missing, blobs);
    const sub = await json(await call("POST", `${SP}/builds/${open.build}/submit`, { token: open.upload_token }), 202, "submitting split build");
    await waitFor(SP, sub.tag);
    return { open, reg, sub };
  }

  const audioV1 = makeGzlaBuf(spId, "audio", "assets/audio", { "bgm.txt": "audio-v1-payload" });
  const sb1 = await uploadSplitBuild(audioV1, 1);
  if (sb1.open.missing_assets.length !== 1) fail(`expected 1 missing asset on build 1: ${JSON.stringify(sb1.open)}`);
  await json(await call("POST", `${SP}/stable`, { token: web, origin: SITE, body: { tag: sb1.sub.tag } }), 200, "setting split build 1 stable");

  // Old launcher without split=1 gets 409 launcher_upgrade_required; new launcher with split=1 gets assets[].
  await refused(await call("GET", `${SP}/install?target=${OS.target}&tier=${OS.tier}`), 409, "launcher_upgrade_required", "split install without split=1");
  const spInstall = await json(await call("GET", `${SP}/install?target=${OS.target}&tier=${OS.tier}&split=1`), 200, "split install with split=1");
  if (spInstall.package.assets?.length !== 1 || spInstall.package.assets[0].sha256 !== sha(audioV1)) {
    fail(`unexpected split install assets: ${JSON.stringify(spInstall.package)}`);
  }

  // .gzla immutable Range download (pinned ?sha256= is immutable; unpinned revalidates)
  const assetUrl = new URL(spInstall.package.assets[0].url);
  const gzlaRange = await fetch(`${BASE}${assetUrl.pathname}${assetUrl.search}`, { headers: { range: "bytes=0-15" } });
  if (gzlaRange.status !== 206 || !(gzlaRange.headers.get("cache-control") ?? "").includes("immutable")) {
    fail(`unexpected gzla Range response: ${gzlaRange.status} ${gzlaRange.headers.get("cache-control")}`);
  }
  await gzlaRange.arrayBuffer();
  const gzlaUnpinned = await fetch(`${BASE}${assetUrl.pathname}`, { headers: { range: "bytes=0-15" } });
  if (gzlaUnpinned.status !== 206 || (gzlaUnpinned.headers.get("cache-control") ?? "").includes("immutable")) {
    fail(`unpinned gzla URL must revalidate: ${gzlaUnpinned.status} ${gzlaUnpinned.headers.get("cache-control")}`);
  }
  await gzlaUnpinned.arrayBuffer();

  // Web Player layered serving from .gzl + .gzla, blocking asset.json
  const playHtml = await fetch(`${BASE}/play/${spRepo}/${encodeURIComponent(sb1.sub.tag)}/index.html`);
  if (playHtml.status !== 200 || !(await playHtml.text()).includes("build-1")) fail(`unexpected /play/ index.html: ${playHtml.status}`);
  const playAsset = await fetch(`${BASE}/play/${spRepo}/${encodeURIComponent(sb1.sub.tag)}/assets/audio/bgm.txt`);
  if (playAsset.status !== 200 || (await playAsset.text()) !== "audio-v1-payload") fail(`unexpected /play/ gzla file: ${playAsset.status}`);
  const playBlocked = await fetch(`${BASE}/play/${spRepo}/${encodeURIComponent(sb1.sub.tag)}/assets/audio/asset.json`);
  await playBlocked.body?.cancel();
  if (playBlocked.status !== 404) fail(`expected 404 for /play/ asset.json, got ${playBlocked.status}`);

  // /v1/updates gating: without split: true -> launcher_upgrade_required; with split: true -> update with assets
  const oldUpd = await json(
    await call("POST", "/api/v1/updates", {
      body: { target: OS.target, tier: OS.tier, installed: [{ repo: spRepo, repository_id: spInstall.repository_id, id: spId, version: "0.0.1" }] },
    }),
    200,
    "updates without split: true",
  );
  if (oldUpd.gizlets[0].status !== "launcher_upgrade_required") fail(`expected launcher_upgrade_required: ${JSON.stringify(oldUpd)}`);
  const newUpd = await json(
    await call("POST", "/api/v1/updates", {
      body: { target: OS.target, tier: OS.tier, split: true, installed: [{ repo: spRepo, repository_id: spInstall.repository_id, id: spId, version: "0.0.1" }] },
    }),
    200,
    "updates with split: true",
  );
  if (newUpd.gizlets[0].status !== "update" || newUpd.gizlets[0].package?.assets?.[0]?.sha256 !== sha(audioV1)) {
    fail(`expected split update with assets: ${JSON.stringify(newUpd)}`);
  }

  // Build 2: code-only update reusing audioV1 (0 B asset upload!) -> promote keeps previous_stable_tag
  const sb2 = await uploadSplitBuild("reuse", 2);
  if (sb2.open.missing_assets.length !== 0 || sb2.open.resolved_assets[0].reused !== true || sb2.reg.missing.length !== 2) {
    fail(`expected 0 B asset reuse on build 2: ${JSON.stringify({ open: sb2.open, reg: sb2.reg })}`);
  }
  await json(await call("POST", `${SP}/stable`, { token: web, origin: SITE, body: { tag: sb2.sub.tag } }), 200, "promoting code-only split build 2");
  const spManageCode = await json(await call("GET", `${SP}/manage`, { token: web }), 200);
  if (spManageCode.previous_stable_tag !== sb1.sub.tag || spManageCode.latest_reusable_assets?.[0]?.sha256 !== sha(audioV1)) {
    fail(`expected previous_stable_tag & latest_reusable_assets after code-only promote: ${JSON.stringify(spManageCode)}`);
  }

  // Build 3: new audioV2 -> promote immediately GCs old audioV1 (single-version steady state)
  const audioV2 = makeGzlaBuf(spId, "audio", "assets/audio", { "bgm.txt": "audio-v2-payload" });
  const sb3 = await uploadSplitBuild(audioV2, 3);
  await json(await call("POST", `${SP}/stable`, { token: web, origin: SITE, body: { tag: sb3.sub.tag } }), 200, "promoting new-asset split build 3");
  const spManageGc = await json(await call("GET", `${SP}/manage`, { token: web }), 200);
  if (spManageGc.previous_stable_tag !== null || spManageGc.latest_reusable_assets?.[0]?.sha256 !== sha(audioV2)) {
    fail(`expected single-version asset GC after asset-changing promote: ${JSON.stringify(spManageGc)}`);
  }
  const oldAssetGone = await fetch(`${BASE}${assetUrl.pathname}${assetUrl.search}`);
  await oldAssetGone.body?.cancel();
  if (oldAssetGone.status !== 404) fail(`expected 404 for GC'd old .gzla, got ${oldAssetGone.status}`);
  log("developer", `Schema 4 split asset packages (${spRepo}) passed 4-step upload, 0 B reuse, ?split=1 gating, Web Player layering, and R2 single-version GC`);

  // 7) Schema 5 asset slots: local download=false slot + optional hosted DLC, 422 extra_asset,
  //    split=1 -> 409 / split=2 -> 200, /play/ block for required local slots, and layered /play/ for split=2 hosted DLC
  const s5Slug = `s5-${Date.now()}`;
  const s5Id = `io.gizlet.s5${Date.now()}`;
  const s5Repo = `gizlet.io/${OWNER.toLowerCase()}/${s5Slug}`;
  const S5 = `/api/v1/gizlets/${s5Repo}`;
  await json(await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: s5Slug, id: s5Id, name: "Schema5 Hosted" } }), 201, "creating Schema 5 hosted gizlet");

  const s5Toml = [
    `id = "${s5Id}"`,
    'name = "Schema5 Hosted"',
    'version = "0.1.0"',
    `hosted = "${s5Repo}"`,
    "",
    "[[assets]]",
    'name = "gamedata"',
    'title = "Game Data"',
    'titles = { "zh-CN" = "游戏数据" }',
    'mount = ""',
    'kind = "dir"',
    "download = false",
    "required = true",
    "",
    "[[assets.detect]]",
    'dirs = ["s5data"]',
    'files = ["data.pak"]',
    'checks = [{ file = "data.pak", min_bytes = 128 }]',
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
    `target = "${OS.target}"`,
    `tier = "${OS.tier}"`,
    'entry = "bin/game"',
    'assets = ["gamedata", "zh-patch"]',
    "",
    "[[packages]]",
    'target = "wasm32-unknown-emscripten"',
    'tier = "full"',
    'entry = "index.html"',
    'assets = ["gamedata", "zh-patch"]',
  ].join("\n");

  const s5Inspect = await json(
    await call("POST", "/api/v1/hosted/inspect", { token: web, origin: SITE, body: { gizlet_toml: s5Toml } }),
    200,
    "inspecting Schema 5 gizlet.toml",
  );
  if (
    s5Inspect.assets?.length !== 2 ||
    s5Inspect.assets[0].download !== false ||
    "file" in s5Inspect.assets[0] ||
    s5Inspect.assets[1].download !== true ||
    s5Inspect.assets[1].required !== false ||
    s5Inspect.packages?.[0]?.schema !== 5
  ) {
    fail(`unexpected Schema 5 inspect answer: ${JSON.stringify(s5Inspect)}`);
  }

  const dlcV1 = makeGzlaBuf(s5Id, "zh-patch", "patches/zh", { "text.txt": "zh-dlc-v1" });
  // Passing a download = false slot in assets[] MUST be rejected (422 extra_asset).
  await refused(
    await call("POST", `${S5}/builds`, {
      token: agent,
      body: {
        gizlet_toml: s5Toml,
        art: [],
        assets: [
          { name: "gamedata", size: dlcV1.length, sha256: sha(dlcV1) },
          { name: "zh-patch", size: dlcV1.length, sha256: sha(dlcV1) },
        ],
      },
    }),
    422,
    "extra_asset",
    "uploading download=false slot",
  );
  // Omitting a download = true slot MUST be rejected (422 missing_asset).
  await refused(
    await call("POST", `${S5}/builds`, {
      token: agent,
      body: { gizlet_toml: s5Toml, art: [], assets: [] },
    }),
    422,
    "missing_asset",
    "omitting hosted DLC slot",
  );

  // Build #1: pass only download = true slot (zh-patch); gamedata (download = false) is auto-resolved with 0 B upload.
  const s5Open1 = await json(
    await call("POST", `${S5}/builds`, {
      token: agent,
      body: {
        gizlet_toml: s5Toml,
        art: [],
        assets: [{ name: "zh-patch", size: dlcV1.length, sha256: sha(dlcV1) }],
      },
    }),
    201,
    "opening Schema 5 build 1",
  );
  if (
    s5Open1.missing_assets.length !== 1 ||
    s5Open1.missing_assets[0].sha256 !== sha(dlcV1) ||
    s5Open1.resolved_assets.length !== 2 ||
    s5Open1.resolved_assets[0].download !== false ||
    "sha256" in s5Open1.resolved_assets[0] ||
    s5Open1.resolved_assets[1].sha256 !== sha(dlcV1)
  ) {
    fail(`unexpected Schema 5 open build answer: ${JSON.stringify(s5Open1)}`);
  }
  const s5Os1 = await patchSplit(await fixturePackage(OS, { id: s5Id, name: "Schema5 Hosted", version: "0.1.0", pad: 101 }), s5Open1.version, s5Open1.resolved_assets);
  const s5Web1Raw = (() => {
    const manifest = Buffer.from(
      `${JSON.stringify({ schema: 2, kind: "app", id: s5Id, name: "Schema5 Hosted", version: "0.1.0", runtime: 1, target: "wasm32-unknown-emscripten", tier: "full", entry: "index.html" }, null, 2)}\n`,
    );
    const body = Buffer.from("<!doctype html><p>s5-web</p>", "utf8");
    const cs = `${sha(body)}  index.html\n${sha(manifest)}  manifest.json\n`;
    return makeStoredZip([["index.html", body], ["manifest.json", manifest], ["CHECKSUMS", cs]]);
  })();
  const s5Web1 = await patchSplit(s5Web1Raw, s5Open1.version, s5Open1.resolved_assets);
  const s5Reg1 = await json(
    await call("PUT", `${S5}/builds/${s5Open1.build}/packages`, {
      token: s5Open1.upload_token,
      body: {
        packages: [
          { target: OS.target, tier: OS.tier, size: s5Os1.length, sha256: sha(s5Os1) },
          { target: "wasm32-unknown-emscripten", tier: "full", size: s5Web1.length, sha256: sha(s5Web1) },
        ],
      },
    }),
    200,
    "registering Schema 5 build 1 packages",
  );
  await uploadMissing(
    S5,
    s5Open1.build,
    s5Open1.upload_token,
    s5Reg1.part_size,
    s5Reg1.missing,
    new Map([
      [sha(s5Os1), s5Os1],
      [sha(s5Web1), s5Web1],
      [sha(dlcV1), dlcV1],
    ]),
  );
  const s5Sub1 = await json(await call("POST", `${S5}/builds/${s5Open1.build}/submit`, { token: s5Open1.upload_token }), 202, "submitting Schema 5 build 1");
  await waitFor(S5, s5Sub1.tag);
  await json(await call("POST", `${S5}/stable`, { token: web, origin: SITE, body: { tag: s5Sub1.tag } }), 200, "promoting Schema 5 build 1 to stable");

  // split omitted or split=1 -> 409 launcher_upgrade_required; split=2 -> 200 with full Schema 5 assets[]
  await refused(await call("GET", `${S5}/install?target=${OS.target}&tier=${OS.tier}`), 409, "launcher_upgrade_required", "Schema 5 install without split");
  await refused(await call("GET", `${S5}/install?target=${OS.target}&tier=${OS.tier}&split=1`), 409, "launcher_upgrade_required", "Schema 5 install with split=1");
  const s5Install = await json(await call("GET", `${S5}/install?target=${OS.target}&tier=${OS.tier}&split=2`), 200, "Schema 5 install with split=2");
  if (
    s5Install.package.assets?.length !== 2 ||
    s5Install.package.assets[0].download !== false ||
    "url" in s5Install.package.assets[0] ||
    "sha256" in s5Install.package.assets[0] ||
    s5Install.package.assets[1].download !== true ||
    s5Install.package.assets[1].required !== false ||
    s5Install.package.assets[1].sha256 !== sha(dlcV1)
  ) {
    fail(`unexpected Schema 5 install assets: ${JSON.stringify(s5Install.package)}`);
  }

  // Direct /assets/<repo> redirect gating: split=1 -> 409, split=2 -> 302
  const dlSplit1 = await fetch(`${BASE}/assets/${s5Repo}?target=${OS.target}&tier=${OS.tier}&split=1`, { redirect: "manual" });
  await dlSplit1.body?.cancel();
  if (dlSplit1.status !== 409) fail(`expected 409 for Schema 5 /assets/?split=1, got ${dlSplit1.status}`);
  const dlSplit2 = await fetch(`${BASE}/assets/${s5Repo}?target=${OS.target}&tier=${OS.tier}&split=2`, { redirect: "manual" });
  await dlSplit2.body?.cancel();
  if (dlSplit2.status !== 302) fail(`expected 302 for Schema 5 /assets/?split=2, got ${dlSplit2.status}`);

  // /play/ MUST be blocked for apps with required && download=false (both page and asset file)
  const blockedPlayPage = await fetch(`${BASE}/play/${s5Repo}`);
  await blockedPlayPage.body?.cancel();
  if (blockedPlayPage.status !== 404) fail(`expected 404 for /play/${s5Repo} with required local slot, got ${blockedPlayPage.status}`);
  const blockedPlayFile = await fetch(`${BASE}/play/${s5Repo}/${encodeURIComponent(s5Sub1.tag)}/index.html`);
  await blockedPlayFile.body?.cancel();
  if (blockedPlayFile.status !== 404) fail(`expected 404 for /play/.../index.html with required local slot, got ${blockedPlayFile.status}`);

  // Store HTML page shows local-data badge, hides gz-play, and lists optional DLC
  const s5HtmlRes = await fetch(`${BASE}/${s5Repo}?lang=en`);
  const s5Html = await s5HtmlRes.text();
  if (s5HtmlRes.status !== 200 || !s5Html.includes("Local game data required") || !s5Html.includes("Chinese Patch") || s5Html.includes("gz-play")) {
    fail(`unexpected Schema 5 store HTML: status=${s5HtmlRes.status}`);
  }

  // /updates gating: split: true / split: 1 -> launcher_upgrade_required; split: 2 -> update
  const s5Upd1 = await json(
    await call("POST", "/api/v1/updates", {
      body: { target: OS.target, tier: OS.tier, split: 1, installed: [{ repo: s5Repo, repository_id: s5Install.repository_id, id: s5Id, version: "0.0.1" }] },
    }),
    200,
    "Schema 5 updates with split: 1",
  );
  if (s5Upd1.gizlets[0].status !== "launcher_upgrade_required") fail(`expected launcher_upgrade_required for split: 1: ${JSON.stringify(s5Upd1)}`);
  const s5Upd2 = await json(
    await call("POST", "/api/v1/updates", {
      body: { target: OS.target, tier: OS.tier, split: 2, installed: [{ repo: s5Repo, repository_id: s5Install.repository_id, id: s5Id, version: "0.0.1" }] },
    }),
    200,
    "Schema 5 updates with split: 2",
  );
  if (s5Upd2.gizlets[0].status !== "update" || s5Upd2.gizlets[0].package?.assets?.length !== 2) {
    fail(`expected Schema 5 update for split: 2: ${JSON.stringify(s5Upd2)}`);
  }

  // Build #2: reuse zh-patch (0 B) while keeping gamedata (download=false)
  const s5Open2 = await json(
    await call("POST", `${S5}/builds`, {
      token: agent,
      body: { gizlet_toml: s5Toml, art: [], assets: [{ name: "zh-patch", reuse: true }] },
    }),
    201,
    "opening Schema 5 build 2 with DLC reuse",
  );
  if (s5Open2.missing_assets.length !== 0 || s5Open2.resolved_assets[1].reused !== true) {
    fail(`expected 0 B DLC reuse on Schema 5 build 2: ${JSON.stringify(s5Open2)}`);
  }

  // Schema 5 web app with ONLY optional hosted DLC (no required local slots) MUST serve layered /play/ files!
  const w5Slug = `w5-${Date.now()}`;
  const w5Id = `io.gizlet.w5${Date.now()}`;
  const w5Repo = `gizlet.io/${OWNER.toLowerCase()}/${w5Slug}`;
  const W5 = `/api/v1/gizlets/${w5Repo}`;
  await json(await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: w5Slug, id: w5Id, name: "Web DLC Hosted" } }), 201, "creating Schema 5 web DLC gizlet");
  const w5Toml = [
    `id = "${w5Id}"`,
    'name = "Web DLC Hosted"',
    'version = "0.1.0"',
    `hosted = "${w5Repo}"`,
    "",
    "[[assets]]",
    'name = "bonus"',
    'title = "Bonus Pack"',
    'mount = "dlc/bonus"',
    'kind = "dir"',
    "download = true",
    "required = false",
    "",
    "[[packages]]",
    'target = "wasm32-unknown-emscripten"',
    'tier = "full"',
    'entry = "index.html"',
    'assets = ["bonus"]',
  ].join("\n");
  const bonusGzla = makeGzlaBuf(w5Id, "bonus", "dlc/bonus", { "hello.txt": "schema5-web-dlc-ok" });
  const w5Open = await json(
    await call("POST", `${W5}/builds`, {
      token: agent,
      body: { gizlet_toml: w5Toml, art: [], assets: [{ name: "bonus", size: bonusGzla.length, sha256: sha(bonusGzla) }] },
    }),
    201,
    "opening Schema 5 web DLC build",
  );
  const w5Raw = (() => {
    const manifest = Buffer.from(
      `${JSON.stringify({ schema: 2, kind: "app", id: w5Id, name: "Web DLC Hosted", version: "0.1.0", runtime: 1, target: "wasm32-unknown-emscripten", tier: "full", entry: "index.html" }, null, 2)}\n`,
    );
    const body = Buffer.from("<!doctype html><p>w5-layered</p>", "utf8");
    const cs = `${sha(body)}  index.html\n${sha(manifest)}  manifest.json\n`;
    return makeStoredZip([["index.html", body], ["manifest.json", manifest], ["CHECKSUMS", cs]]);
  })();
  const w5Patched = await patchSplit(w5Raw, w5Open.version, w5Open.resolved_assets);
  const w5Reg = await json(
    await call("PUT", `${W5}/builds/${w5Open.build}/packages`, {
      token: w5Open.upload_token,
      body: { packages: [{ target: "wasm32-unknown-emscripten", tier: "full", size: w5Patched.length, sha256: sha(w5Patched) }] },
    }),
    200,
    "registering Schema 5 web DLC package",
  );
  await uploadMissing(W5, w5Open.build, w5Open.upload_token, w5Reg.part_size, w5Reg.missing, new Map([[sha(w5Patched), w5Patched], [sha(bonusGzla), bonusGzla]]));
  const w5Sub = await json(await call("POST", `${W5}/builds/${w5Open.build}/submit`, { token: w5Open.upload_token }), 202, "submitting Schema 5 web DLC");
  await waitFor(W5, w5Sub.tag);
  await json(await call("POST", `${W5}/stable`, { token: web, origin: SITE, body: { tag: w5Sub.tag } }), 200, "promoting Schema 5 web DLC");
  const w5PlayFile = await fetch(`${BASE}/play/${w5Repo}/${encodeURIComponent(w5Sub.tag)}/dlc/bonus/hello.txt`);
  if (w5PlayFile.status !== 200 || (await w5PlayFile.text()) !== "schema5-web-dlc-ok") {
    fail(`expected 200 layered /play/ file for split=2 hosted DLC, got ${w5PlayFile.status}`);
  }
  log("developer", `Schema 5 asset slots (${s5Repo}, ${w5Repo}) passed hosted upload, 422 extra_asset, split=2 gating, /play/ gating, and layered DLC serving`);
}

// --- admin hosted gizlet quota -----------------------------------------------------------------
{
  const owned = await json(await call("GET", "/api/v1/hosted", { token: web }), 200, "listing owned hosted gizlets for quota check");
  const existing = Array.isArray(owned.gizlets) ? owned.gizlets.length : 0;
  for (let i = existing; i < 20; i++) {
    await json(
      await call("POST", "/api/v1/hosted", {
        token: web,
        origin: SITE,
        body: { slug: `cap-${RUN}-${i}`, id: `io.gizlet.cap${RUN}.g${i}`, name: `Cap ${i}` },
      }),
      201,
      `creating hosted gizlet #${i + 1} up to standard cap`,
    );
  }
  await refused(
    await call("POST", "/api/v1/hosted", {
      token: web,
      origin: SITE,
      body: { slug: `cap-${RUN}-over`, id: `io.gizlet.cap${RUN}.over`, name: "Cap Over" },
    }),
    409,
    "too_many_gizlets",
    "non-admin exceeding 20 hosted gizlets",
  );
  await json(await call("PUT", `/api/v1/dev/users/${encodeURIComponent(me.user.id)}/roles/admin`), 200, "granting admin role");
  const adminExtra = await json(
    await call("POST", "/api/v1/hosted", {
      token: web,
      origin: SITE,
      body: { slug: `cap-${RUN}-over`, id: `io.gizlet.cap${RUN}.over`, name: "Cap Over" },
    }),
    201,
    "admin creating hosted gizlet past standard cap",
  );
  if (adminExtra.repo !== `gizlet.io/${OWNER.toLowerCase()}/cap-${RUN}-over`) {
    fail(`unexpected admin hosted repo: ${JSON.stringify(adminExtra)}`);
  }
  await json(await call("DELETE", `/api/v1/dev/users/${encodeURIComponent(me.user.id)}/roles/admin`), 200, "revoking admin role");
  log("admin", "verified standard 20-gizlet cap and lifted admin hosted quota");
}

console.log(`hosted simulation passed: ${step} steps`);
