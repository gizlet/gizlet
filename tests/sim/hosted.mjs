// End-to-end simulation of a hosted gizlet (src/hosted.ts, docs/hosted-publish.md), run by
// tests/run-local.sh after the Hurl suite, with HOSTED_PART_SIZE at R2's 5 MiB minimum:
//
//   developer  signs up, approves an agent's gizlet-publish device code, creates a hosted gizlet,
//              uploads three builds (one in several parts, one part sent twice), publishes the spare
//              one as stable, raises the next version, and checks every refusal on the way
//   device     installs it on the dev and stable channels, checks the package's manifest version
//              against the release, and asks for updates by its gizlet.io key
//   actions    the GitHub Actions of a repository bound to it upload a build; others are refused
//
//   BASE=http://127.0.0.1:18787 FIXTURE=http://127.0.0.1:18788 SITE=http://gizlet.test node tests/sim/hosted.mjs
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";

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
  // Account endpoints are rate limited per address; the Hurl suite before this used up the window.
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
// Without a handle there is no owner for a hosted gizlet's address.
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
await refused(await call("GET", "/_data/en/account", { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token reading /_data/en/account");
await refused(await call("GET", "/account/cloud/fake", { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token opening /account/cloud");
await refused(await call("GET", "/_data/en/account/cloud/fake", { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token reading /_data/en/account/cloud");
await refused(await call("GET", `/account/gizlets/${KEY}`, { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token opening /account/gizlets");
await refused(await call("GET", `/_data/en/account/gizlets/${KEY}`, { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token reading /_data/en/account/gizlets");
await refused(await call("GET", "/device?user_code=AAAA-BBBB", { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token opening /device");
await refused(await call("GET", "/_data/en/device?user_code=AAAA-BBBB", { token: agent, headers: { "x-gizlet-host": new URL(SITE).host } }), 403, "scope", "a publish token reading /_data/en/device");
log("agent", "the token reaches nothing but publishing");

// --- inspect and create --------------------------------------------------------------------------
const toml = (version = "0.0.1", { hosted = KEY, id = ID, packages = [OS, MAC] } = {}) =>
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
if (created.repo !== KEY || created.version !== "0.1.0" || created.next_build !== 1 || created.repository_id < 1e12 || created.gizlet_id !== GIZLET_ID) fail(`created: ${JSON.stringify(created)}`);
// Reserved Gizlet ID is held before the first build (404 available: false) and appears in /api/v1/me/gizlets without GitHub.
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

// --- builds ------------------------------------------------------------------------------------
// A 256×256 PNG, as store art must be.
const icon = Buffer.from(await (await fetch(`${FIXTURE}/_fixture/png`)).arrayBuffer());
async function fixturePackage(p, { pad = 0, version = "0.0.1" } = {}) {
  const q = new URLSearchParams({ id: ID, name: "Hosted Snail", version, target: p.target, tier: p.tier, entry: p.entry, pad: String(pad) });
  return Buffer.from(await (await fetch(`${FIXTURE}/_fixture/gzl?${q}`)).arrayBuffer());
}
async function upload(open, files, { twice = false } = {}) {
  const byHash = new Map(files.map((f) => [sha(f), f]));
  for (const m of open.missing) {
    const bytes = byHash.get(m.sha256);
    for (let part = 1; part <= m.parts; part++) {
      const slice = bytes.subarray((part - 1) * open.part_size, part * open.part_size);
      const res = await call("PUT", `${H}/blobs/${m.sha256}/${part}`, { token: agent, raw: slice, headers: { "content-type": "application/octet-stream" } });
      const want = part === m.parts ? 201 : 204;
      await json(res, want, `part ${part}/${m.parts}`);
      if (twice && part === 1) await json(await call("PUT", `${H}/blobs/${m.sha256}/${part}`, { token: agent, raw: slice }), want === 201 ? 201 : 204, "a part sent twice");
    }
  }
}
async function build({ pad = 0, twice = false, expectMissing } = {}) {
  const pkgs = [await fixturePackage(OS, { pad }), await fixturePackage(MAC)];
  const open = await json(
    await call("POST", `${H}/builds`, {
      token: agent,
      body: {
        gizlet_toml: toml(),
        files: [{ path: "store/icon.png", size: icon.length, sha256: sha(icon) }],
        packages: [OS, MAC].map((p, i) => ({ target: p.target, tier: p.tier, size: pkgs[i].length, sha256: sha(pkgs[i]) })),
      },
    }),
    201,
    "opening a build",
  );
  if (expectMissing !== undefined && open.missing.length !== expectMissing) fail(`expected ${expectMissing} missing blobs, got ${JSON.stringify(open.missing)}`);
  if (open.missing.length) await refused(await call("POST", `${H}/builds/${open.build}/submit`, { token: agent }), 409, "incomplete", "submitting before uploading");
  await upload(open, [icon, ...pkgs], { twice });
  const submitted = await json(await call("POST", `${H}/builds/${open.build}/submit`, { token: agent }), 202, "submitting");
  await json(await call("POST", `${H}/builds/${open.build}/submit`, { token: agent }), 202, "submitting again");
  return { ...submitted, open, pkgs };
}
async function waitFor(tag) {
  for (let i = 0; i < 120; i++) {
    const rel = await json(await call("GET", `${H}/releases/${encodeURIComponent(tag)}`), 200);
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
async function installed(channel, wantVersion) {
  const got = await json(await call("GET", `${H}/install?target=${OS.target}&tier=${OS.tier}&channel=${channel}`), 200, `install on ${channel}`);
  if (got.version !== wantVersion || got.repository_id !== created.repository_id) fail(`install on ${channel}: ${JSON.stringify(got)}`);
  const pkg = Buffer.from(await (await fetch(`${BASE}${new URL(got.package.url).pathname}${new URL(got.package.url).search}`)).arrayBuffer());
  if (sha(pkg) !== got.package.sha256) fail("the package's bytes do not match its sha256");
  const manifest = JSON.parse(unzipEntry(pkg, "manifest.json").toString());
  if (manifest.version !== wantVersion || manifest.id !== ID) fail(`manifest says ${manifest.id} ${manifest.version}, not ${wantVersion}`);
  const sums = unzipEntry(pkg, "CHECKSUMS").toString();
  if (!sums.includes(`${sha(unzipEntry(pkg, "manifest.json"))}  manifest.json`)) fail("CHECKSUMS does not match the rewritten manifest");
  return got;
}

const first = await build({ pad: 6 * 1024 * 1024, twice: true });
if (first.tag !== "v0.1.0-dev.1") fail(`first build is ${first.tag}`);
await waitFor(first.tag);
await installed("dev", "0.1.0-dev.1");
const shortRedirect = await fetch(`${BASE}/${GIZLET_ID}`, { redirect: "manual", headers: { "x-gizlet-host": new URL(SITE).host } });
if (shortRedirect.status !== 302 || shortRedirect.headers.get("location") !== `/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`) {
  fail(`/${GIZLET_ID} answered ${shortRedirect.status} ${shortRedirect.headers.get("location")}`);
}
log("developer", `build 1 (${first.pkgs[0].length} bytes, ${first.open.missing.find((m) => m.parts > 1)?.parts} parts) is ready as ${first.tag}, and /${GIZLET_ID} resolves`);

const second = await build({ expectMissing: 2 });
await waitFor(second.tag);
const third = await build({ expectMissing: 2 });
await waitFor(third.tag);
let state = await json(await call("GET", `${H}/builds`, { token: agent }), 200);
const roles = state.builds.filter((b) => b.channel === "dev").map((b) => `${b.build}:${b.role}`).join(" ");
if (roles !== "3:latest 2:spare") fail(`dev builds after three uploads: ${roles}`);
if ((await json(await call("GET", `${H}/releases/v0.1.0-dev.1`))).error?.code !== "not_found") fail("build 1 should be gone after two newer ones");
if (!state.builds.every((b) => b.source.kind === "script")) fail("builds should record the script as their source");
await installed("dev", "0.1.0-dev.3");
log("developer", "builds 2 and 3 are ready; build 3 is on the dev channel, build 2 kept, build 1 gone");

// --- refusals ------------------------------------------------------------------------------------
const pkgs = [await fixturePackage(OS), await fixturePackage(MAC)];
const files = [{ path: "store/icon.png", size: icon.length, sha256: sha(icon) }];
const packages = [OS, MAC].map((p, i) => ({ target: p.target, tier: p.tier, size: pkgs[i].length, sha256: sha(pkgs[i]) }));
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml("0.0.1", { id: "io.gizlet.other" }), files, packages } }), 422, "id_mismatch", "another id");
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml("0.0.1", { hosted: `gizlet.io/${OWNER.toLowerCase()}/other` }), files, packages } }), 422, "hosted_mismatch", "another hosted key");
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml(), files, packages: packages.slice(0, 1) } }), 422, "missing_package", "a missing package");
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml("0.0.1", { packages: [OS] }), files, packages } }), 422, "extra_package", "an extra package");
await refused(await call("POST", `${H}/builds`, { token: agent, body: { gizlet_toml: toml(), files: [], packages } }), 422, "missing_file", "missing art");
await refused(await call("PUT", `${H}/blobs/${"0".repeat(64)}/1`, { token: agent, raw: "x" }), 404, "unknown_blob", "an unknown blob");
await refused(await call("POST", `${H}/stable`, { token: agent, body: { build: 1 } }), 409, "not_promotable", "promoting a deleted build");
await refused(await call("PUT", `${H}/github`, { token: agent, body: { repo: "fixture-org/hello-gizlet" } }), 403, "browser_required", "binding with a publish token");
await refused(await call("DELETE", H, { token: agent, body: { confirm: SLUG.toLowerCase() } }), 403, "browser_required", "deleting with a publish token");
await refused(await call("PUT", `${H}/version`, { token: agent, body: { version: "0.0.9" } }), 409, "version_not_higher", "lowering the version");

const peerEmail = `hosted-peer-${RUN}@example.test`;
await json(await call("POST", "/api/v1/auth/sign-up/email", { origin: SITE, body: { email: peerEmail, password: "hosted gizlet sim 2", name: "Peer" } }), 200);
const peerMail = await json(await call("GET", `/api/v1/dev/mail?to=${encodeURIComponent(peerEmail)}`), 200);
const peer = (await call("GET", `/api/v1/auth/verify-email?token=${/token=([^&]+)/.exec(peerMail.link)[1]}&callbackURL=%2Faccount`)).headers.get("set-auth-token");
await refused(await call("GET", `${H}/builds`, { token: peer }), 403, "not_owner", "another account reading the builds");
log("developer", "every refusal answers its code");

// --- stable --------------------------------------------------------------------------------------
const [promoA, promoB] = await Promise.all([
  call("POST", `${H}/stable`, { token: agent, body: { build: 2 } }),
  call("POST", `${H}/stable`, { token: agent, body: { build: 2 } }),
]);
const [won, lost] = promoA.status === 202 ? [promoA, promoB] : [promoB, promoA];
const promoted = await json(won, 202, "publishing build 2 as stable");
if (promoted.tag !== "v0.1.0" || promoted.from !== "v0.1.0-dev.2" || promoted.next_version !== "0.1.1") fail(`stable: ${JSON.stringify(promoted)}`);
const lostData = await json(lost, 409, "a competing concurrent promotion");
if (!["stable_in_progress", "not_promotable"].includes(lostData?.error?.code)) fail(`competing promotion: ${JSON.stringify(lostData)}`);
await waitFor("v0.1.0");
await installed("stable", "0.1.0");
// Email-only hosted owner cannot rate their own gizlet; another account can.
await refused(await call("PUT", `/api/v1/me/ratings/${KEY}`, { token: web, origin: SITE, body: { stars: 5 } }), 403, "own_gizlet", "hosted owner rating their own gizlet");
const peerRated = await json(await call("PUT", `/api/v1/me/ratings/${KEY}`, { token: peer, origin: SITE, body: { stars: 5 } }), 200, "peer rating hosted gizlet");
if (peerRated.stars !== 5) fail(`peer rating: ${JSON.stringify(peerRated)}`);
state = await json(await call("GET", `${H}/builds`, { token: agent }), 200);
if (state.version !== "0.1.1" || state.stable !== "v0.1.0") fail(`after stable: ${JSON.stringify({ version: state.version, stable: state.stable })}`);
if (state.builds.some((b) => b.promotable)) fail("no build of 0.1.1 exists, so none can be published");
log("developer", "build 2 is the stable 0.1.0, unchanged but for its version; the next version is 0.1.1");

const updates = await json(
  await call("POST", "/api/v1/updates", { body: { target: OS.target, tier: OS.tier, installed: [{ repo: KEY, repository_id: created.repository_id, id: ID, version: "0.1.0-dev.3", channel: "stable" }] } }),
  200,
);
if (updates.gizlets[0]?.status !== "update" || updates.gizlets[0].version !== "0.1.0" || updates.gizlets[0].downgrade !== undefined) fail(`updates: ${JSON.stringify(updates.gizlets[0])}`);
log("device", "a device on the dev build that switches to stable updates to 0.1.0 by its gizlet.io key");

const raised = await json(await call("PUT", `${H}/version`, { token: agent, body: { version: "0.2.0" } }), 200);
if (raised.version !== "0.2.0") fail(`version: ${JSON.stringify(raised)}`);
const fourth = await build({ expectMissing: 2 });
if (fourth.tag !== "v0.2.0-dev.4") fail(`after raising the version, the next build is ${fourth.tag}`);
await waitFor(fourth.tag);
log("developer", "the next version is 0.2.0, and the next build is v0.2.0-dev.4");

// --- pages ---------------------------------------------------------------------------------------
const page = await fetch(`${BASE}/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`, { headers: { "x-gizlet-host": new URL(SITE).host } });
if (page.status !== 200 || !(await page.text()).includes("Hosted Snail")) fail(`the hosted gizlet's page answered ${page.status}`);
const keyPage = await fetch(`${BASE}/${KEY}`, { redirect: "manual", headers: { "x-gizlet-host": new URL(SITE).host } });
if (keyPage.status !== 301 || keyPage.headers.get("location") !== `/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`) fail(`/${KEY} answered ${keyPage.status} ${keyPage.headers.get("location")}`);
const shown = await json(await call("GET", H), 200);
if (!shown.hosted || shown.github_url !== null || shown.share_url !== `${SITE}/${OWNER.toLowerCase()}/${SLUG.toLowerCase()}`) fail(`gizlet: ${JSON.stringify({ hosted: shown.hosted, github: shown.github_url, share: shown.share_url })}`);
const oldList = await json(await call("GET", "/api/v1/gizlets?scope=web&limit=100"), 200);
if (oldList.gizlets.some((g) => g.repo === KEY)) fail("lists without hosted=1 must leave hosted gizlets out");
log("device", "its page is its key's path, and old clients' lists leave it out");

// --- leaderboard ---------------------------------------------------------------------------------
// Each row of the GitHub leaderboard is a GitHub account. The owner of hosted gizlets with no GitHub
// linked has none, so it is not on it, under its handle or otherwise.
const board = await json(await call("GET", "/api/v1/social/contributors/github"), 200);
const stray = board.contributors.find((e) => e.login === OWNER.toLowerCase() || e.page === `/@${OWNER}`);
if (stray) fail(`an owner without GitHub on the GitHub leaderboard: ${JSON.stringify(stray)}`);
log("developer", "the GitHub leaderboard lists GitHub accounts only, so an owner without GitHub is not on it");

// --- GitHub Actions of a bound repository ----------------------------------------------------------
const actions = async (repo, ref = "refs/heads/main", event = "push") => (await (await fetch(`${FIXTURE}/token?${new URLSearchParams({ repo, ref, event })}`)).json()).value;
const openBody = { gizlet_toml: toml(), files, packages };
await refused(await call("POST", `${H}/builds`, { token: await actions("fixture-org/hello-gizlet"), body: openBody }), 403, "not_bound", "an unbound repository's Actions");
await refused(await call("PUT", `${H}/github`, { token: web, origin: SITE, body: { repo: "fixture-org/hello-gizlet" } }), 403, "github_not_linked", "binding without GitHub linked");
log("actions", "an unbound repository cannot upload, and binding needs a linked GitHub account");

// --- GitHub-linked gizlet: in-page dev-to-stable promotion & manual dev build upload ---------------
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
  await json(
    await call("POST", "/api/v1/publish", { token: await actions(ghRepo, `refs/tags/${tag}`, "push"), body: { tag } }),
    202,
    `publishing ${ghRepo} ${tag}`,
  );
  for (let i = 0; i < 120; i++) {
    const rel = await json(await call("GET", `${apiPath}/releases/${encodeURIComponent(tag)}`), 200);
    if (rel.status === "ready") return;
    if (rel.status === "failed") fail(`${ghRepo} ${tag} failed: ${rel.error}`);
    await sleep(250);
  }
  fail(`${ghRepo} ${tag} timed out`);
}

// 1) Promote the newest mirrored dev release on github.com/fixture-org/two-channels to stable v0.4.2.
const TC = "/api/v1/gizlets/github.com/fixture-org/two-channels";
let tcCheck = await call("GET", `${TC}/manage`, { token: ghAdmin });
if (tcCheck.status === 404) {
  await tcCheck.body?.cancel();
  await ensurePublished("fixture-org/two-channels", "v0.4.2-dev.17");
  tcCheck = await call("GET", `${TC}/manage`, { token: ghAdmin });
}
const tcManage = await json(tcCheck, 200, "two-channels manage");
if (tcManage.kind !== "github" || !tcManage.can_manage) fail(`two-channels manage: ${JSON.stringify(tcManage)}`);
const tcDev = tcManage.builds.find((b) => b.channel === "dev" && b.promotable);
if (!tcDev) fail(`two-channels should have a promotable dev release: ${JSON.stringify(tcManage.builds)}`);
await refused(
  await call("POST", `${TC}/stable`, { token: ghPushOnly, origin: SITE, body: { from_tag: tcDev.tag, version: "0.4.2" } }),
  403,
  "forbidden",
  "non-maintainer promoting GitHub gizlet",
);
await refused(
  await call("POST", `${TC}/builds`, { token: await actions("fixture-org/two-channels"), body: openBody }),
  403,
  "scope",
  "Actions OIDC calling manual build upload on github.com gizlet",
);
const tcPromoted = await json(
  await call("POST", `${TC}/stable`, { token: ghAdmin, origin: SITE, body: { from_tag: tcDev.tag, version: "0.4.2" } }),
  202,
  `promoting two-channels ${tcDev.tag} to stable v0.4.2`,
);
if (tcPromoted.tag !== "v0.4.2" || tcPromoted.from !== tcDev.tag) fail(`tcPromoted: ${JSON.stringify(tcPromoted)}`);
for (let i = 0; i < 120; i++) {
  const rel = await json(await call("GET", `${TC}/releases/v0.4.2`), 200);
  if (rel.status === "ready") break;
  if (rel.status === "failed") fail(`two-channels v0.4.2 failed: ${rel.error}`);
  await sleep(250);
}
const tcInstall = await json(await call("GET", `${TC}/install?target=${OS.target}&tier=${OS.tier}&channel=stable`), 200, "install promoted stable 0.4.2");
if (tcInstall.version !== "0.4.2" || tcInstall.tag !== "v0.4.2") fail(`tcInstall: ${JSON.stringify(tcInstall)}`);
const tcPkg = Buffer.from(await (await fetch(`${BASE}${new URL(tcInstall.package.url).pathname}${new URL(tcInstall.package.url).search}`)).arrayBuffer());
if (sha(tcPkg) !== tcInstall.package.sha256) fail("promoted stable package sha256 mismatch");
const tcManifest = JSON.parse(unzipEntry(tcPkg, "manifest.json").toString());
if (tcManifest.version !== "0.4.2") fail(`promoted manifest version is ${tcManifest.version}, not 0.4.2`);
const tcSums = unzipEntry(tcPkg, "CHECKSUMS").toString();
if (!tcSums.includes(`${sha(unzipEntry(tcPkg, "manifest.json"))}  manifest.json`)) fail("promoted CHECKSUMS mismatch");
const tcAfter = await json(await call("GET", `${TC}/manage`, { token: ghAdmin }), 200);
const stable42 = tcAfter.builds.find((b) => b.tag === "v0.4.2");
if (stable42?.source?.kind !== "promoted" || stable42?.source?.from_tag !== tcDev.tag) fail(`promoted source metadata: ${JSON.stringify(stable42)}`);
log("developer", `promoted github.com/fixture-org/two-channels ${tcDev.tag} -> stable v0.4.2 without GitHub tag`);

// 2) Manual dev build upload on github.com/fixture-org/hello-gizlet, then promote that upload to stable v0.3.0.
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
const hgPkgQ = new URLSearchParams({ id: hgDetail.id, name: "Hello Gizlet", version: "0.3.0", target: OS.target, tier: OS.tier, entry: OS.entry });
const hgPkgBytes = Buffer.from(await (await fetch(`${FIXTURE}/_fixture/gzl?${hgPkgQ}`)).arrayBuffer());
const hgOpen = await json(
  await call("POST", `${HG}/builds`, {
    token: ghAdmin,
    origin: SITE,
    body: {
      gizlet_toml: hgToml,
      files: [{ path: "store/icon.png", size: icon.length, sha256: sha(icon) }],
      packages: [{ target: OS.target, tier: OS.tier, size: hgPkgBytes.length, sha256: sha(hgPkgBytes) }],
    },
  }),
  201,
  "opening manual build on github.com/fixture-org/hello-gizlet",
);
for (const m of hgOpen.missing) {
  const bytes = m.sha256 === sha(icon) ? icon : hgPkgBytes;
  await json(await call("PUT", `${HG}/blobs/${m.sha256}/1`, { token: ghAdmin, origin: SITE, raw: bytes, headers: { "content-type": "application/octet-stream" } }), 201, "uploading blob to github.com gizlet");
}
const hgSub = await json(await call("POST", `${HG}/builds/${hgOpen.build}/submit`, { token: ghAdmin, origin: SITE }), 202, "submitting github.com manual build");
for (let i = 0; i < 120; i++) {
  const rel = await json(await call("GET", `${HG}/releases/${encodeURIComponent(hgSub.tag)}`), 200);
  if (rel.status === "ready") break;
  if (rel.status === "failed") fail(`hello-gizlet manual build failed: ${rel.error}`);
  await sleep(250);
}
const hgDevInstall = await json(await call("GET", `${HG}/install?target=${OS.target}&tier=${OS.tier}&channel=dev`), 200, "install manually uploaded dev build on github.com");
if (hgDevInstall.tag !== hgSub.tag) fail(`expected dev ${hgSub.tag}, got ${hgDevInstall.tag}`);
// Now promote that manually uploaded dev build to stable v0.3.0!
const hgPromoted = await json(
  await call("POST", `${HG}/stable`, { token: ghAdmin, origin: SITE, body: { from_tag: hgSub.tag, version: "0.3.0" } }),
  202,
  "promoting manually uploaded build on github.com to stable v0.3.0",
);
for (let i = 0; i < 120; i++) {
  const rel = await json(await call("GET", `${HG}/releases/v0.3.0`), 200);
  if (rel.status === "ready") break;
  if (rel.status === "failed") fail(`hello-gizlet v0.3.0 failed: ${rel.error}`);
  await sleep(250);
}
const hgStableInstall = await json(await call("GET", `${HG}/install?target=${OS.target}&tier=${OS.tier}&channel=stable`), 200, "install promoted v0.3.0 on hello-gizlet");
if (hgStableInstall.version !== "0.3.0") fail(`hello-gizlet stable install: ${JSON.stringify(hgStableInstall)}`);
log("developer", `uploaded manual build ${hgSub.tag} on github.com/fixture-org/hello-gizlet and promoted it to stable v0.3.0`);

// 3) Bidirectional quarantine propagation:
//    - Reporting the source dev release of an already-ready promotion as infected quarantines the promoted stable release too.
//    - Reporting a promoted stable release as infected quarantines its manually uploaded source dev release too.
if (process.env.ADMIN_TOKEN) {
  const devDetail = await json(await call("GET", `${TC}/releases/${encodeURIComponent(tcDev.tag)}`), 200);
  await json(
    await call("POST", `/api/v1/admin/gizlets/github.com/fixture-org/two-channels/releases/${encodeURIComponent(tcDev.tag)}/scan`, {
      token: process.env.ADMIN_TOKEN,
      body: { result: "infected", revision: devDetail.revision, engine: "TestAV", note: "eicar-in-dev" },
    }),
    200,
    "reporting source dev release infected",
  );
  const stableAfterScan = await json(await call("GET", `${TC}/releases/v0.4.2`), 200);
  if (stableAfterScan.status !== "failed") fail(`promoted v0.4.2 stayed ${stableAfterScan.status} after source dev was quarantined`);
  const dlAfterScan = await fetch(`${BASE}${new URL(tcInstall.package.url).pathname}${new URL(tcInstall.package.url).search}`, { redirect: "manual" });
  await dlAfterScan.body?.cancel();
  if (dlAfterScan.status !== 410) fail(`promoted v0.4.2 package returned ${dlAfterScan.status}, expected 410 after quarantine`);

  const hgStableDetail = await json(await call("GET", `${HG}/releases/v0.3.0`), 200);
  await json(
    await call("POST", `/api/v1/admin/gizlets/github.com/fixture-org/hello-gizlet/releases/v0.3.0/scan`, {
      token: process.env.ADMIN_TOKEN,
      body: { result: "infected", revision: hgStableDetail.revision, engine: "TestAV", note: "eicar-in-promoted" },
    }),
    200,
    "reporting promoted stable release infected",
  );
  const hgDevAfterScan = await json(await call("GET", `${HG}/releases/${encodeURIComponent(hgSub.tag)}`), 200);
  if (hgDevAfterScan.status !== "failed") fail(`source dev ${hgSub.tag} stayed ${hgDevAfterScan.status} after promoted v0.3.0 was quarantined`);
  const hgDevDl = await fetch(`${BASE}${new URL(hgDevInstall.package.url).pathname}${new URL(hgDevInstall.package.url).search}`, { redirect: "manual" });
  await hgDevDl.body?.cancel();
  if (hgDevDl.status !== 410) fail(`source dev ${hgSub.tag} package returned ${hgDevDl.status}, expected 410 after reverse quarantine`);
  log("admin", `bidirectional quarantine propagated: ${tcDev.tag} -> v0.4.2 (410) and v0.3.0 -> ${hgSub.tag} (410)`);
}

// 4) Hosted Schema 3 runtime + runner-backed hosted game (gizlet.io/<handle>/...)
const rtSlug = `rt-${Date.now()}`;
const rtId = `io.gizlet.rt${Date.now()}`;
const rtRepo = `gizlet.io/${OWNER.toLowerCase()}/${rtSlug}`;
await json(
  await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: rtSlug, id: rtId, name: "Hosted Runtime" } }),
  201,
  "creating hosted runtime",
);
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
const rtPkgRes = await fetch(
  `${FIXTURE}/_fixture/gzl?${new URLSearchParams({
    id: rtId,
    name: "Hosted Runtime",
    version: "0.1.0",
    kind: "runtime",
    target: OS.target,
    tier: OS.tier,
    rootfs: "rt.sqfs",
    entry: "bin/runner",
    mount_names: JSON.stringify(["hosted_rt.sqfs"]),
  })}`,
);
if (!rtPkgRes.ok) fail(`fixture hosted runtime package: ${rtPkgRes.status}`);
const rtPkgBytes = Buffer.from(await rtPkgRes.arrayBuffer());
const rtOpen = await json(
  await call("POST", `/api/v1/gizlets/${rtRepo}/builds`, {
    token: web,
    origin: SITE,
    body: {
      gizlet_toml: rtToml,
      files: [],
      packages: [{ target: OS.target, tier: OS.tier, size: rtPkgBytes.length, sha256: sha(rtPkgBytes) }],
    },
  }),
  201,
  "opening hosted runtime build",
);
await json(
  await call("PUT", `/api/v1/gizlets/${rtRepo}/blobs/${sha(rtPkgBytes)}/1`, {
    token: web,
    origin: SITE,
    raw: rtPkgBytes,
    headers: { "content-type": "application/octet-stream" },
  }),
  201,
  "uploading hosted runtime blob",
);
const rtSub = await json(await call("POST", `/api/v1/gizlets/${rtRepo}/builds/${rtOpen.build}/submit`, { token: web, origin: SITE }), 202, "submitting hosted runtime build");
for (let i = 0; i < 120; i++) {
  const rel = await json(await call("GET", `/api/v1/gizlets/${rtRepo}/releases/${encodeURIComponent(rtSub.tag)}`), 200);
  if (rel.status === "ready") break;
  if (rel.status === "failed") fail(`hosted runtime failed: ${rel.error}`);
  await sleep(250);
}

const pmSlug = `pm-${Date.now()}`;
const pmId = `io.gizlet.pm${Date.now()}`;
const pmRepo = `gizlet.io/${OWNER.toLowerCase()}/${pmSlug}`;
await json(
  await call("POST", "/api/v1/hosted", { token: web, origin: SITE, body: { slug: pmSlug, id: pmId, name: "Hosted PM Game" } }),
  201,
  "creating hosted runner game",
);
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
const pmPkgRes = await fetch(
  `${FIXTURE}/_fixture/gzl?${new URLSearchParams({
    id: pmId,
    name: "Hosted PM Game",
    version: "0.1.0",
    platform: "portmaster",
    target: OS.target,
    tier: OS.tier,
    entry: "Sample Game.sh",
    runner: rtRepo,
    args: JSON.stringify(["--hosted"]),
  })}`,
);
if (!pmPkgRes.ok) fail(`fixture hosted runner game package: ${pmPkgRes.status}`);
const pmPkgBytes = Buffer.from(await pmPkgRes.arrayBuffer());
const pmOpen = await json(
  await call("POST", `/api/v1/gizlets/${pmRepo}/builds`, {
    token: web,
    origin: SITE,
    body: {
      gizlet_toml: pmToml,
      files: [],
      packages: [{ target: OS.target, tier: OS.tier, size: pmPkgBytes.length, sha256: sha(pmPkgBytes) }],
    },
  }),
  201,
  "opening hosted runner game build",
);
await json(
  await call("PUT", `/api/v1/gizlets/${pmRepo}/blobs/${sha(pmPkgBytes)}/1`, {
    token: web,
    origin: SITE,
    raw: pmPkgBytes,
    headers: { "content-type": "application/octet-stream" },
  }),
  201,
  "uploading hosted runner game blob",
);
const pmSub = await json(await call("POST", `/api/v1/gizlets/${pmRepo}/builds/${pmOpen.build}/submit`, { token: web, origin: SITE }), 202, "submitting hosted runner game build");
for (let i = 0; i < 120; i++) {
  const rel = await json(await call("GET", `/api/v1/gizlets/${pmRepo}/releases/${encodeURIComponent(pmSub.tag)}`), 200);
  if (rel.status === "ready") break;
  if (rel.status === "failed") fail(`hosted runner game failed: ${rel.error}`);
  await sleep(250);
}

// Promoting consumer game to stable while hosted-rt only has dev MUST fail (422 bad_toml).
const badPromote = await call("POST", `/api/v1/gizlets/${pmRepo}/stable`, { token: web, origin: SITE, body: { build: pmOpen.build } });
if (badPromote.status !== 422) fail(`expected 422 promoting game with dev-only runtime, got ${badPromote.status}`);

// Promote runtime to stable, then promote game to stable.
await json(await call("POST", `/api/v1/gizlets/${rtRepo}/stable`, { token: web, origin: SITE, body: { build: rtOpen.build } }), 202, "promoting hosted runtime to stable");
for (let i = 0; i < 120; i++) {
  const rel = await json(await call("GET", `/api/v1/gizlets/${rtRepo}/releases/v0.1.0`), 200);
  if (rel.status === "ready") break;
  if (rel.status === "failed") fail(`hosted runtime stable failed: ${rel.error}`);
  await sleep(250);
}
await json(await call("POST", `/api/v1/gizlets/${pmRepo}/stable`, { token: web, origin: SITE, body: { build: pmOpen.build } }), 202, "promoting hosted runner game to stable");
for (let i = 0; i < 120; i++) {
  const rel = await json(await call("GET", `/api/v1/gizlets/${pmRepo}/releases/v0.1.0`), 200);
  if (rel.status === "ready") break;
  if (rel.status === "failed") fail(`hosted runner game stable failed: ${rel.error}`);
  await sleep(250);
}

const pmInstall = await json(await call("GET", `/api/v1/gizlets/${pmRepo}/install?target=${OS.target}&tier=${OS.tier}`), 200, "installing hosted runner game");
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
log("developer", `hosted Schema 3 runtime (${rtRepo}) and runner game (${pmRepo}) passed install, stable promotion gating, and /updates`);

console.log(`hosted simulation passed: ${step} steps`);
