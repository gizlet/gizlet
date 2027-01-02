/** Package, art and OS downloads from R2, with GitHub fallback for store files. */
import { Hono, type Context } from "hono";
import { withAuth } from "./api";
import { downloadStats, downloadUser } from "./download-session";
import { ART_REVISION_SQL, dlUrl, isBlocked, isWebHidden, packageUrl, parse, publicStoreArt, type GizletRow, type ReleaseRow } from "./db";
import { pgRead, pgWrite, queryOne } from "./pg.ts";
import { deviceArt, deviceArtKey, storeDeviceArt, WEB_DIR, webArt, webArtKey } from "./device-art";
import type { Env } from "./env";
import { deviceIdOf, linkDevice, recordEvent } from "./fame";
import { authorCheck, authorOf } from "./fame-authors";
import { BLOG_IMAGE_NAME, blogImageKey } from "./blog-images";
import { BLOG_POST_ID, blogAssetKey, isValidBlogAssetName } from "./blog-assets";
import { assetUrl, rawUrl, readCapped, reader } from "./github";
import { readUploadedArt } from "./hosted";
import { artKey, contentType, indexedFiles, MAX_ART_BYTES } from "./mirror";
import { OS_DEV_TAG, OS_FILE, OS_TAG } from "./os-release";
import { latestMacosRelease, MACOS_FILE, MACOS_LATEST, macosKey } from "./macos-release";
import { channelState, ensureGizlet, pickInstallRecovering } from "./registry";
import { HOSTED_HOST, hostedRef, pagePath, repoRef } from "./repo";
import { CHANNELS, isAssetName, isRepoPath, parseSplitQuery, TARGET, type Channel, type GizletToml, type Tier } from "./schema";
import { VIDEO_FILENAME_RE } from "./videos";

type App = { Bindings: Env };
export const dl = new Hono<App>();

const TAG = /^[A-Za-z0-9._+-]{1,100}$/;
const EDGE_CACHE_MAX_BYTES = 512_000_000;
const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * Log a package download for Fame (src/fame.ts): by the signed-in account, from the handheld that
 * names itself in X-Gizlet-Device. A handheld's download before it signs in waits for it to.
 */
async function logDownload(c: Context<App>, repo: string, tag: string, file: string): Promise<void> {
  const deviceId = deviceIdOf(c.req.header("x-gizlet-device"));
  const detail = { tag, file };
  const headers = c.req.raw.headers;
  const stats = downloadStats(headers);
  const anonymous = () => recordEvent(c.env, { action: "download", repo, actor: null, deviceId, detail });
  let sessionAcquires = 0;
  try {
    if (stats.credential === "anonymous") {
      await anonymous();
      return;
    }
    await withAuth(c, async ({ auth, pool }) => {
      const acquired = () => { sessionAcquires++; };
      pool.on("acquire", acquired);
      const u = await downloadUser(headers, auth, stats).finally(() => pool.off("acquire", acquired));
      if (!u) {
        await anonymous();
        return;
      }
      if (deviceId) await linkDevice(c.env, deviceId, u, authorCheck(c.env, pool));
      const author = await authorOf(c.env, pool, u, repo, { stats });
      await recordEvent(c.env, {
        action: "download", repo, deviceId, detail, author,
        actor: { id: u.id, name: u.name || u.githubLogin || null, image: u.image ?? null, github: u.githubLogin ?? null, handle: u.handle ?? null },
      });
    });
  } finally {
    console.log({ event: "download attribution", ...stats, sessionAcquires });
  }
}

/** Serve an R2 object with Range, conditional and immutable caching headers; null when it is not in R2. */
async function fromR2(c: Context<App>, key: string, file: string, cacheControl: string, sha256: string | null, onDownload: () => void, edgeCache = false, artRevision?: number): Promise<Response | null> {
  const request = c.req.raw;
  const cacheKey = edgeCache ? new Request(`${c.env.SITE_ORIGIN}/assets/_cache/v1/${key.split("/").map(encodeURIComponent).join("/")}`) : null;
  if (cacheKey && !request.headers.has("if-range") && !request.headers.has("if-match") && !request.headers.has("if-unmodified-since")) {
    const headers = new Headers();
    for (const name of ["range", "if-none-match", "if-modified-since"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const cached = await caches.default.match(new Request(cacheKey, { headers })).catch(() => undefined);
    if (cached) {
      const response = new Response(request.method === "HEAD" ? null : cached.body, cached);
      if (request.method === "HEAD") await cached.body?.cancel();
      response.headers.set("cache-control", cacheControl);
      response.headers.set("x-gizlet-edge-cache", "HIT");
      if (response.status === 200 || response.status === 206) onDownload();
      return response;
    }
  }
  const obj = await c.env.BUCKET.get(key, { range: request.headers, onlyIf: request.headers });
  if (!obj) return null;
  // Originals have one R2 key per tag. A replacement may race this read. Never
  // store the wrong revision under an immutable URL, even on a conditional GET.
  if (artRevision !== undefined && obj.customMetadata?.revision !== String(artRevision)) {
    if (obj.customMetadata?.revision !== undefined) {
      if ("body" in obj) await obj.body.cancel();
      return staleArt(c);
    }
    cacheControl = "no-store"; // Older mirrors did not record a revision.
  }
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("accept-ranges", "bytes");
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-security-policy", "sandbox; default-src 'none'");
  headers.set("cache-control", cacheControl);
  headers.set("access-control-allow-origin", "*");
  if (!headers.has("content-type")) headers.set("content-type", contentType(file));
  if (sha256) headers.set("x-checksum-sha256", sha256);
  if (!("body" in obj)) return new Response(null, { status: 304, headers });
  let status = 200;
  if (obj.range && c.req.header("range")) {
    const range = obj.range as { offset?: number; length?: number; suffix?: number };
    const offset = range.suffix !== undefined ? obj.size - range.suffix : (range.offset ?? 0);
    const length = range.suffix ?? range.length ?? obj.size - offset;
    headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set("content-length", String(length));
    status = 206;
  } else {
    headers.set("content-length", String(obj.size));
  }
  onDownload();
  const response = new Response(request.method === "HEAD" ? null : obj.body, { status, headers });
  if (request.method === "HEAD") await obj.body.cancel();
  if (cacheKey && request.method === "GET" && status === 200 && obj.size <= EDGE_CACHE_MAX_BYTES && !request.headers.has("range")) {
    const stored = new Response(response.clone().body, response);
    stored.headers.set("cache-control", IMMUTABLE);
    c.executionCtx.waitUntil(caches.default.put(cacheKey, stored).catch((error) => console.warn("download cache write failed", error)));
  }
  if (cacheKey) response.headers.set("x-gizlet-edge-cache", "MISS");
  return response;
}

dl.on(["GET", "HEAD"], "/releases/:tag/:file{.+}", async (c) => {
  const tag = c.req.param("tag");
  const file = c.req.param("file");
  if (!(OS_TAG.test(tag) || OS_DEV_TAG.test(tag)) || !OS_FILE.test(file)) return c.text("Not found", 404);
  const prefix = `releases/${tag}/`;
  if (file !== "manifest.json" && !(await c.env.BUCKET.head(`${prefix}manifest.json`))) {
    return c.text("Not found", 404);
  }
  const response = await fromR2(c, prefix + file, file, IMMUTABLE, null, () => {}, true);
  return response ?? c.text("Not found", 404);
});

/** The Launcher's update manifest: revalidated on every request, so a new release shows at once. */
dl.on(["GET", "HEAD"], "/macos/latest.json", async (c) => {
  const response = await fromR2(c, MACOS_LATEST, "latest.json", "no-cache", null, () => {});
  return response ?? c.text("Not found", 404);
});

dl.on(["GET", "HEAD"], ["/macos/download", "/macos/download/:arch"], async (c) => {
  const arch = c.req.param("arch");
  if (arch !== undefined && arch !== "arm64" && arch !== "x86_64") return c.text("Not found", 404);
  const latest = await latestMacosRelease(c.env.BUCKET);
  if (!latest) return c.text("Not found", 404);
  c.header("cache-control", "no-cache");
  if (!("universal" in latest) && arch === undefined) return c.redirect(`${c.env.SITE_ORIGIN}/install#macos`, 302);
  const file = "universal" in latest ? latest.universal : arch === "arm64" ? latest.arm64 : latest.x86_64;
  return c.redirect(`${c.env.SITE_ORIGIN}/assets/${macosKey(latest.tag, file)}`, 302);
});

/** A version's files, which never change; served once its manifest, uploaded last, is there. */
dl.on(["GET", "HEAD"], "/macos/releases/:tag/:file", async (c) => {
  const tag = c.req.param("tag");
  const file = c.req.param("file");
  if (!OS_TAG.test(tag) || !MACOS_FILE.test(file)) return c.text("Not found", 404);
  if (file !== "manifest.json" && !(await c.env.BUCKET.head(macosKey(tag, "manifest.json")))) {
    return c.text("Not found", 404);
  }
  const response = await fromR2(c, macosKey(tag, file), file, IMMUTABLE, null, () => {}, true);
  return response ?? c.text("Not found", 404);
});

/**
 * Gizlet Launcher for Windows, published by gizlet/windows's Release workflow under `windows/` in
 * R2. `update.json` is the signed manifest running Launchers poll, revalidated on every request;
 * installers are immutable, and served only when their name matches their release's tag.
 */
const WINDOWS_INSTALLER = /^GizletSetup-((?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2})-(x64|arm64)\.exe$/;

dl.on(["GET", "HEAD"], "/windows/update.json", async (c) => {
  const response = await fromR2(c, "windows/update.json", "update.json", "no-cache", null, () => {});
  return response ?? c.text("Not found", 404);
});

dl.on(["GET", "HEAD"], "/windows/releases/:tag/:file", async (c) => {
  const tag = c.req.param("tag");
  const file = c.req.param("file");
  const match = WINDOWS_INSTALLER.exec(file);
  if (!OS_TAG.test(tag) || !match || `v${match[1]}` !== tag) return c.text("Not found", 404);
  const response = await fromR2(c, `windows/releases/${tag}/${file}`, file, IMMUTABLE, null, () => {}, true);
  return response ?? c.text("Not found", 404);
});

/** The newest installer for an architecture, as the published update manifest names it. */
dl.get("/windows/latest/:arch", async (c) => {
  const arch = c.req.param("arch");
  if (arch !== "x64" && arch !== "arm64") return c.text("Not found", 404);
  const object = await c.env.BUCKET.get("windows/update.json");
  const envelope = await object?.json<{ manifest?: unknown }>().catch(() => null);
  let manifest: { tag?: unknown; installers?: Record<string, { path?: unknown }> } | null = null;
  try {
    manifest = typeof envelope?.manifest === "string" ? JSON.parse(envelope.manifest) : null;
  } catch {
    manifest = null;
  }
  const tag = manifest?.tag;
  const path = manifest?.installers?.[arch]?.path;
  const match = typeof path === "string" ? WINDOWS_INSTALLER.exec(path) : null;
  if (typeof tag !== "string" || !OS_TAG.test(tag) || !match || `v${match[1]}` !== tag || match[2] !== arch) return c.text("Not found", 404);
  c.header("cache-control", "public, max-age=60");
  return c.redirect(`${c.env.SITE_ORIGIN}/assets/windows/releases/${tag}/${path}`, 302);
});

/** A gizlet's key in a path: github.com/<owner>/<repo>, or gizlet.io/<owner>/<slug> for a hosted gizlet. */
const KEY = ":host{github\\.com|gizlet\\.io}/:owner/:repo";
const keyRef = (c: Context<App>) =>
  c.req.param("host") === HOSTED_HOST ? hostedRef(c.req.param("owner") ?? "", c.req.param("repo") ?? "") : repoRef(c.req.param("owner") ?? "", c.req.param("repo") ?? "");

/**
 * Redirect to the newest compatible package, given ?target= (and ?tier=) or X-Gizlet-Target, on
 * ?channel= (`stable` by default, or `dev`).
 */
dl.get(`/${KEY}`, async (c) => {
  const r = keyRef(c);
  if (!r) return c.text("Not a GitHub repository", 400);
  const target = c.req.query("target") ?? c.req.header("x-gizlet-target");
  const tier = (c.req.query("tier") ?? c.req.header("x-gizlet-tier") ?? "full") as Tier;
  const channel = (c.req.query("channel") || "stable") as Channel;
  if (!target) return c.redirect(`${c.env.SITE_ORIGIN}${pagePath(r.key)}`, 302);
  if (!TARGET.test(target) || (tier !== "lite" && tier !== "full")) return c.text("target or tier is invalid", 400);
  if (!CHANNELS.includes(channel)) return c.text("channel must be stable or dev", 400);
  const g = await ensureGizlet(c.env, r, c.executionCtx);
  if (!g) return c.text(`${r.key} has no Gizlet release`, 404);
  if (isBlocked(g.visibility)) return c.text(`${r.key} is ${g.visibility}`, 403);
  const pkg = await pickInstallRecovering(c.env, g, target, tier, channel);
  if (!pkg) {
    const on = await channelState(c.env, g.repo, channel);
    if (on.pending) return c.text(`${g.name} is still being checked; try again in a minute`, 409);
    // A gizlet with only development releases has nothing on the stable channel.
    if (!on.ready) return c.text(`${r.key} has no ${channel === "stable" ? "stable " : ""}Gizlet release`, 404);
    return c.text(`${g.name} has no package for ${target} (${tier})`, 404);
  }
  const maxSplit = parseSplitQuery(c.req.query("split"));
  const pkgSplit = pkg.split ?? 0;
  if (pkgSplit > maxSplit) {
    return c.text(
      pkgSplit >= 2
        ? `${g.name} requires Gizlet Schema 5 asset slot support; upgrade Gizlet Launcher or pass split=2`
        : `${g.name} uses shared asset packages (.gzla); upgrade Gizlet Launcher or pass split=1`,
      409,
    );
  }
  return c.redirect(packageUrl(c.env, pkg), 302);
});

/** A developer's picture (src/developers.ts), named by its hash, so it never changes. */
dl.on(["GET", "HEAD"], "/developers/github.com/:login/:file", async (c) => {
  const login = c.req.param("login").toLowerCase();
  const file = c.req.param("file");
  if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(login) || !/^[0-9a-f]{16}\.png$/.test(file)) return c.text("Not found", 404);
  const key = `developers/github.com/${login}/${file}`;
  return (await fromR2(c, key, file, IMMUTABLE, null, () => {})) ?? c.text("Not found", 404);
});

/** An account's picture as Fame cards draw it (src/card.ts), named by its hash, so it never changes. */
dl.on(["GET", "HEAD"], "/avatars/:file", async (c) => {
  const file = c.req.param("file");
  if (!/^[0-9a-f]{16}\.png$/.test(file)) return c.text("Not found", 404);
  return (await fromR2(c, `avatars/${file}`, file, IMMUTABLE, null, () => {}, true)) ?? c.text("Not found", 404);
});

/** An image of a blog post (src/blog-images.ts), named by its hash, so it never changes. */
dl.on(["GET", "HEAD"], "/blog/images/:file", async (c) => {
  const file = c.req.param("file");
  if (!BLOG_IMAGE_NAME.test(file)) return c.text("Not found", 404);
  return (await fromR2(c, blogImageKey(file), file, IMMUTABLE, null, () => {}, true)) ?? c.text("Not found", 404);
});

/** A write-once static asset of a blog post (src/blog-assets.ts), immutable once uploaded. */
dl.on(["GET", "HEAD"], "/blog/posts/:postId/:file", async (c) => {
  const postId = c.req.param("postId");
  const file = c.req.param("file");
  if (!BLOG_POST_ID.test(postId) || !isValidBlogAssetName(file)) return c.text("Not found", 404);
  return (await fromR2(c, blogAssetKey(postId, file), file, IMMUTABLE, null, () => {}, true)) ?? c.text("Not found", 404);
});

type ArtRelease = Pick<GizletRow, "visibility" | "publish" | "private"> & Pick<ReleaseRow, "status" | "revision"> & { art_revision: string };

function staleArt(c: Context<App>) {
  return c.text("Image revision changed", 404, { "cache-control": "no-store" });
}

/** Only the exact image URL issued by the Store can acquire an immutable cache entry. */
function artCacheControl(c: Context<App>, row: ArtRelease, image = true): string | null {
  const pinned = image && c.req.query("rev") !== undefined;
  if (pinned && new URL(c.req.url).search !== `?rev=${row.art_revision}`) return null;
  if (row.status !== "ready" || !publicStoreArt(row)) return "private, no-store";
  return pinned ? IMMUTABLE : "public, max-age=3600";
}

/**
 * A release's art as handhelds draw it (`~device`) or as the website shows it (`~web`), both in
 * src/device-art.ts, for the release's current revision. Made on first request (device art also when
 * the release is mirrored) from the art, mirrored or else read from the repository at the tag. Web
 * art that cannot be made sends the browser to the art itself, so a page never misses a picture.
 */
async function resizedArt(c: Context<App>, web: boolean) {
  const r = keyRef(c);
  const tag = c.req.param("tag")!;
  const name = c.req.param("name")!;
  if (!r || !TAG.test(tag)) return c.text("Not found", 404);
  const row = await queryOne<ArtRelease & {
    owner: string;
    name_repo: string;
    spec_json: GizletToml | string;
    source: ReleaseRow["source"];
    is_infected: boolean;
  }>(
    pgWrite(c.env),
    `SELECT g.owner, g.name_repo, g.visibility, g.publish, g.private, r.status, r.revision, ${ART_REVISION_SQL} AS art_revision, r.spec_json, r.source,
            (
              EXISTS (SELECT 1 FROM packages p JOIN infected i ON i.sha256 = p.sha256 WHERE p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision)
              OR EXISTS (SELECT 1 FROM release_assets a JOIN infected i ON i.sha256 = a.sha256 WHERE a.repo = r.repo AND a.tag = r.tag AND a.revision = r.revision AND a.sha256 IS NOT NULL)
              OR EXISTS (SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256 WHERE l.repo = r.repo AND l.tag = r.tag)
            ) AS is_infected
       FROM gizlets g
       JOIN releases r ON r.repo = g.repo AND r.tag = $2
      WHERE g.repo = $1`,
    [r.key, tag],
  );
  if (!row) return c.text("Not found", 404);
  const g = row;
  const rel = row;
  if (web ? isWebHidden(g.visibility) : isBlocked(g.visibility)) return c.text(`${r.key} is ${g.visibility}`, 403);
  if (rel.status === "failed" || rel.is_infected) return c.text(`${r.key} ${tag} failed its checks`, 410);
  const spec = parse<GizletToml>(rel.spec_json, {} as GizletToml);
  const art = (web ? webArt(spec) : deviceArt(spec)).get(name);
  if (!art) return c.text("Not found", 404);
  const key = web ? webArtKey(r.key, tag, rel.revision, name) : deviceArtKey(r.key, tag, rel.revision, name);
  const policy = artCacheControl(c, row);
  if (!policy) return staleArt(c);
  const serve = (cacheControl: string) => fromR2(c, key, name, cacheControl, null, () => {});
  const found = await serve(policy);
  if (found) return found;
  // The mirrored copy only if this revision wrote it: a re-index that could not copy the art
  // leaves the previous revision's in place. Otherwise the file in the repository at the tag, and
  // failing that a copy mirrored before copies were labelled with their revision.
  const mirrored = await c.env.BUCKET.get(artKey(r.key, tag, art.source));
  const labelled = mirrored?.customMetadata?.revision;
  let source: Uint8Array | ReadableStream<Uint8Array> | null = null;
  if (labelled === String(rel.revision)) source = mirrored!.body;
  else await mirrored?.body.cancel();
  if (!source) {
    if (rel.source === "uploaded") {
      source = await readUploadedArt(c.env, r.key, tag, art.source);
    } else {
      const ref = { owner: g.owner, name: g.name_repo, key: r.key };
      const src = await reader(c.env, ref);
      const got = await src.file(tag, art.source);
      if (got.ok) source = await readCapped(got, MAX_ART_BYTES).catch(() => null);
      else await got.body?.cancel();
    }
  }
  if (!source && mirrored && labelled === undefined) source = (await c.env.BUCKET.get(artKey(r.key, tag, art.source)))?.body ?? null;
  if (source && (await storeDeviceArt(c.env, key, art, source))) {
    // Blocked (or hidden from web for ~web art) while the art was being made: none is served, and a blocked gizlet's is not kept.
    const current = await queryOne<ArtRelease>(
      pgWrite(c.env),
      `SELECT g.visibility, g.publish, g.private, r.status, r.revision, ${ART_REVISION_SQL} AS art_revision
         FROM gizlets g JOIN releases r ON g.repo = r.repo WHERE g.repo = $1 AND r.tag = $2`,
      [r.key, tag],
    );
    if (!current) {
      await c.env.BUCKET.delete(key);
      return c.text("Not found", 404);
    }
    if (web ? isWebHidden(current.visibility) : isBlocked(current.visibility)) {
      if (isBlocked(current.visibility)) await c.env.BUCKET.delete(key);
      return c.text(`${r.key} is ${current.visibility}`, 403);
    }
    if (current.art_revision !== row.art_revision || current.status === "failed") return staleArt(c);
    return (await serve(artCacheControl(c, current)!)) ?? c.text("Not found", 404);
  }
  if (!web) return c.text("Not found", 404);
  c.header("cache-control", "no-store");
  return c.redirect(dlUrl(c.env, r.key, tag, art.source), 302);
}
dl.on(["GET", "HEAD"], `/${KEY}/:tag/~device/:name`, (c) => resizedArt(c, false));
dl.on(["GET", "HEAD"], `/${KEY}/:tag/${WEB_DIR}/:name`, (c) => resizedArt(c, true));

/** Preview videos attached to a gizlet (src/videos.ts), served with Range and immutable caching. */
dl.on(["GET", "HEAD"], `/${KEY}/~videos/:file`, async (c) => {
  const r = keyRef(c);
  const file = c.req.param("file");
  if (!r || !VIDEO_FILENAME_RE.test(file)) return c.text("Not found", 404);
  const row = await queryOne<{
    visibility: GizletRow["visibility"];
    publish: boolean | number;
    private: boolean | number;
    object: string;
    sha256: string;
  }>(
    pgWrite(c.env),
    `SELECT g.visibility, g.publish, g.private, v.object, v.sha256
       FROM gizlets g
       JOIN gizlet_videos v ON v.repo = g.repo AND v.filename = $2
      WHERE g.repo = $1
      LIMIT 1`,
    [r.key, file],
  );
  if (!row) return c.text("Not found", 404);
  if (isBlocked(row.visibility)) return c.text(`${r.key} is ${row.visibility}`, 403);
  const isPublic = publicStoreArt(row);
  const cacheControl = isPublic ? IMMUTABLE : "private, no-store";
  const res = await fromR2(c, row.object, file, cacheControl, row.sha256, () => {}, isPublic);
  return res ?? c.text("Not found", 404);
});

/** A package (a release asset name) or store art (a repository path) of a release. */
dl.on(["GET", "HEAD"], `/${KEY}/:tag/:file{.+}`, async (c) => {
  const r = keyRef(c);
  const tag = c.req.param("tag");
  let file: string;
  try {
    file = c.req.param("file").split("/").map(decodeURIComponent).join("/");
  } catch {
    return c.text("Not found", 404);
  }
  if (!r || !TAG.test(tag) || !isRepoPath(file)) return c.text("Not found", 404);
  // Single JOIN query via uncached HYPERDRIVE so blocked gizlets, failed releases, and infected hashes are refused immediately.
  const row = await queryOne<ArtRelease & {
    owner: string;
    name_repo: string;
    spec_json: GizletToml | string;
    source: ReleaseRow["source"];
    sha256: string | null;
    object: string | null;
    asset_sha256: string | null;
    asset_object: string | null;
    is_infected: boolean;
  }>(
    pgWrite(c.env),
    `SELECT g.owner, g.name_repo, g.visibility, g.publish, g.private,
            r.status, r.revision, ${ART_REVISION_SQL} AS art_revision, r.spec_json, r.source,
            p.sha256, p.object,
            a.sha256 AS asset_sha256, a.object AS asset_object,
            (
              EXISTS (SELECT 1 FROM packages ip JOIN infected i ON i.sha256 = ip.sha256 WHERE ip.repo = r.repo AND ip.tag = r.tag AND ip.revision = r.revision)
              OR EXISTS (SELECT 1 FROM release_assets ia JOIN infected i ON i.sha256 = ia.sha256 WHERE ia.repo = r.repo AND ia.tag = r.tag AND ia.revision = r.revision AND ia.sha256 IS NOT NULL)
              OR EXISTS (SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256 WHERE l.repo = r.repo AND l.tag = r.tag)
            ) AS is_infected
       FROM gizlets g
       JOIN releases r ON r.repo = g.repo AND r.tag = $3
       LEFT JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision AND p.file = $1
       LEFT JOIN release_assets a ON a.repo = r.repo AND a.tag = r.tag AND a.revision = r.revision AND a.download AND a.file = $1
      WHERE g.repo = $2`,
    [file, r.key, tag],
  );
  if (!row) return c.text("Not found", 404);
  const g = row;
  const rel = row;
  if (isBlocked(g.visibility)) return c.text(`${r.key} is ${g.visibility}`, 403);
  // Nothing of a failed or infected release is served. Of the others, only files gizlet.toml names: its
  // packages and shared asset packs once checked, and its art (images and about pages: see parseSpec).
  if (rel.status === "failed" || rel.is_infected) return c.text(`${r.key} ${tag} failed its checks`, 410);
  const files = indexedFiles(parse<GizletToml>(rel.spec_json, {} as GizletToml));
  const isPackage = files.packages.has(file) && isAssetName(file);
  const isAssetPack = !isPackage && files.assets.has(file) && isAssetName(file);
  let key: string;
  let cacheControl: string;
  let edgeCache = false;
  let checksum: string | null = null;
  if (isPackage) {
    // Packages are served only once their release has passed its checks.
    if (rel.status !== "ready") return c.text(`${r.key} ${tag} is still being checked`, 409);
    if (!rel.sha256 || !rel.object) return c.text("Not found", 404);
    const pinned = c.req.query("sha256");
    // A URL for bytes this tag no longer has: the client should ask the API again.
    if (pinned !== undefined && pinned !== rel.sha256) return c.text(`${file} has changed; its sha256 is now ${rel.sha256}`, 404);
    key = rel.object;
    checksum = rel.sha256;
    cacheControl = "public, max-age=0, must-revalidate";
    edgeCache = pinned !== undefined && !g.private;
  } else if (isAssetPack) {
    // Shared asset packs are served immutable once checked, and never double-count downloads/Fame.
    if (rel.status !== "ready") return c.text(`${r.key} ${tag} is still being checked`, 409);
    if (!rel.asset_sha256 || !rel.asset_object) return c.text("Not found", 404);
    const pinned = c.req.query("sha256");
    if (pinned !== undefined && pinned !== rel.asset_sha256) return c.text(`${file} has changed; its sha256 is now ${rel.asset_sha256}`, 404);
    key = rel.asset_object;
    checksum = rel.asset_sha256;
    cacheControl = pinned !== undefined ? IMMUTABLE : "public, max-age=0, must-revalidate";
    edgeCache = pinned !== undefined && !g.private;
  } else if (files.art.has(file)) {
    key = artKey(r.key, tag, file);
    const policy = artCacheControl(c, row, !file.toLowerCase().endsWith(".md"));
    if (!policy) return staleArt(c);
    cacheControl = policy;
  } else {
    return c.text("Not found", 404);
  }
  const countDownload = () => {
    if (isPackage && c.req.method === "GET" && !c.req.header("range")) {
      const shard = Math.floor(Math.random() * 16);
      c.executionCtx.waitUntil(
        pgWrite(c.env)
          .query(
            `INSERT INTO download_counters (repo, shard, delta) VALUES ($1, $2, 1)
             ON CONFLICT (repo, shard) DO UPDATE SET delta = download_counters.delta + 1`,
            [r.key, shard],
          )
          .catch((e: unknown) => console.error("download counter failed", r.key, e)),
      );
      c.executionCtx.waitUntil(logDownload(c, r.key, tag, file).catch((e: unknown) => console.error("download event failed", r.key, e)));
    }
  };
  const artRevision = !isPackage && !isAssetPack && cacheControl === IMMUTABLE ? row.revision : undefined;
  const res = await fromR2(c, key, file, cacheControl, checksum, isAssetPack ? () => {} : countDownload, edgeCache, artRevision);
  if (res) return res;
  // Hosted and manually uploaded releases are only ever in R2.
  if (r.key.startsWith(`${HOSTED_HOST}/`) || rel.source === "uploaded") return c.text("Not found", 404);
  // Not mirrored (an older ready release, pruned from R2): hand off to GitHub. The client
  // checks the package against the sha256 the API gave it. A private repository's assets have
  // no public URL, so the GitHub App asks for a short-lived one, which is never cached; when
  // GitHub hands over the bytes instead, they are passed on.
  const ref = { owner: g.owner, name: g.name_repo, key: r.key };
  if (!isPackage && !isAssetPack) {
    // Art of a pruned release: the repository file at the tag, never cached for a private one.
    if (!g.private) {
      c.header("cache-control", "no-store");
      return c.redirect(rawUrl(c.env, g.owner, g.name_repo, tag, file), 302);
    }
    const got = await (await reader(c.env, ref)).file(tag, file);
    if (!got.ok) {
      await got.body?.cancel();
      return c.text("Not found", 404);
    }
    const headers = new Headers({ "content-type": contentType(file), "cache-control": "no-store", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" });
    if (c.req.method === "HEAD") {
      await got.body?.cancel();
      return new Response(null, { headers });
    }
    return new Response(got.body, { headers });
  }
  if (g.private) {
    const got = await (await reader(c.env, ref)).download(tag, file, c.req.header("range"));
    if (!got) return c.text("Not found", 404);
    if (!isAssetPack) countDownload();
    if ("url" in got) {
      c.header("cache-control", "no-store");
      return c.redirect(got.url, 302);
    }
    // Passed on as GitHub answered, partial content and range headers included, so resumes work.
    const headers = new Headers({ "content-type": contentType(file), "cache-control": "no-store", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" });
    for (const h of ["content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
      const v = got.response.headers.get(h);
      if (v) headers.set(h, v);
    }
    const status = got.response.status;
    if (c.req.method === "HEAD") {
      await got.response.body?.cancel();
      return new Response(null, { status, headers });
    }
    return new Response(got.response.body, { status, headers });
  }
  if (!isAssetPack) countDownload();
  return c.redirect(assetUrl(c.env, g.owner, g.name_repo, tag, file), 302);
});

dl.notFound((c) => c.text("Not found", 404));
