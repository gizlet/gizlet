/**
 * /play/github.com/<owner>/<repo>/<tag>/<file>: the files of web packages (`wasm32-unknown-emscripten`),
 * unpacked from the mirrored `.gzl` in R2 as they are asked for, for the game frame of the player at
 * /play/github.com/<owner>/<repo>. They are on the site's own host, so on a mirror they come through
 * the mirror like any page. The sandbox isolates them, not the host: the frame is sandboxed without
 * `allow-same-origin`, and every response here also carries a CSP `sandbox`, so a game never runs
 * with the site's origin, even when one of its files is opened on its own. It cannot read the
 * site's cookies or storage, or act as the player. Every response allows any origin, since the
 * frame's origin is opaque. The service worker leaves these paths alone (public/static/app/sw.js).
 */
import { entryStream, MAX_WEB_PACKAGE, readDirectory, WEB_TARGET, type Entry } from "./check";
import { getReleaseAssets, isWebHidden, parse } from "./db";
import type { Env } from "./env";
import { pgWrite, queryOne } from "./pg.ts";
import { hostedRef, repoRef } from "./repo";
import { siteDomains } from "./auth";

const PATH = /^\/play\/(?:(github\.com)|gizlet\.io)\/([^/]+)\/([^/]+)\/([A-Za-z0-9._+-]{1,100})\/(.*)$/;

/** Whether a path is a web package's file (the player page itself is /play/github.com/<owner>/<repo>). */
export const isPlayFile = (pathname: string) => PATH.test(pathname);

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  wasm: "application/wasm",
  css: "text/css; charset=utf-8",
  json: "application/json",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
};

export function webContentType(file: string): string {
  const ext = file.includes(".") ? file.split(".").pop()!.toLowerCase() : "";
  return TYPES[ext] ?? "application/octet-stream";
}

/**
 * A page is sandboxed whatever frames it: scripts run, but with no origin of their own. It loads
 * only files from this host (its own package's, gizlet-input at /sdk/input/), data: and blob:.
 * `self` is this host's origin; 'self' would not match it, since the page's origin is opaque.
 */
export const pageCsp = (self: string) =>
  `sandbox allow-scripts allow-pointer-lock; default-src ${self} data: blob:; script-src ${self} blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src ${self} 'unsafe-inline'; base-uri 'none'; form-action 'none'`;

/**
 * The central directories of packages read lately, by R2 key, in this isolate, kept under a budget
 * of their estimated memory (names plus a fixed cost per entry): an isolate has 128 MiB, and one
 * package's directory may list 20,000 files. The oldest go first; a directory larger than the whole
 * budget is used but not kept.
 */
const directories = new Map<string, { entries: Map<string, Entry>; cost: number }>();
export const DIRECTORY_BUDGET = 16 * 1024 * 1024;
const ENTRY_COST = 160;
let directoriesCost = 0;
/** Directories being read, so requests that miss the same one at once share a read. */
const reading = new Map<string, Promise<Map<string, Entry>>>();

export function directoryCost(entries: Iterable<Entry>): number {
  let cost = 0;
  for (const e of entries) cost += ENTRY_COST + 2 * e.name.length;
  return cost;
}

async function directory(env: Env, key: string, size: number): Promise<Map<string, Entry>> {
  const cached = directories.get(key);
  if (cached) {
    // Most recently used last.
    directories.delete(key);
    directories.set(key, cached);
    return cached.entries;
  }
  let read = reading.get(key);
  if (!read) {
    read = readAndKeep(env, key, size).finally(() => reading.delete(key));
    reading.set(key, read);
  }
  return read;
}

async function readAndKeep(env: Env, key: string, size: number): Promise<Map<string, Entry>> {
  const list = await readDirectory(env, key, size);
  const entries = new Map(list.map((e) => [e.name, e]));
  const cost = directoryCost(list);
  if (cost <= DIRECTORY_BUDGET && !directories.has(key)) {
    for (const [oldest, held] of directories) {
      if (directoriesCost + cost <= DIRECTORY_BUDGET) break;
      directories.delete(oldest);
      directoriesCost -= held.cost;
    }
    directories.set(key, { entries, cost });
    directoriesCost += cost;
  }
  return entries;
}

const headers = (extra: Record<string, string> = {}) => ({
  "access-control-allow-origin": "*",
  "cross-origin-resource-policy": "cross-origin",
  "x-content-type-options": "nosniff",
  ...extra,
});
const text = (status: number, body: string) => new Response(body, { status, headers: headers({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }) });

/**
 * The origin the browser sees: a mirror's listed in SITE_DOMAINS, which its proxy names in
 * X-Forwarded-Host, else this Worker's own.
 */
export function browserOrigin(request: Request, env: Pick<Env, "SITE_DOMAINS">): string {
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded && siteDomains(env).includes(forwarded)) return `https://${forwarded}`;
  return new URL(request.url).origin;
}

/** GET /play/github.com/<owner>/<repo>/<tag>/<path>. */
export async function playFile(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: headers({ "access-control-allow-methods": "GET, HEAD", "access-control-max-age": "86400" }) });
  }
  if (request.method !== "GET" && request.method !== "HEAD") return text(405, "Method not allowed");
  const url = new URL(request.url);
  const m = PATH.exec(url.pathname);
  if (!m) return text(404, "Not found");
  let path: string;
  try {
    path = decodeURIComponent(m[5]!);
  } catch {
    return text(404, "Not found");
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  // github.com/<owner>/<repo>, or a hosted gizlet's gizlet.io/<owner>/<slug>.
  const ref = m[1] ? repoRef(m[2]!, m[3]!) : hostedRef(m[2]!, m[3]!);
  if (!ref) return text(404, "Not found");
  const tag = m[4]!;
  const row = await queryOne<{
    visibility: string;
    private: boolean;
    status: string;
    revision: number;
    object: string | null;
    size: number | null;
    sha256: string | null;
    split: number;
    assets_json: string[] | string;
    has_local_required: boolean;
    is_infected: boolean;
  }>(
    pgWrite(env),
    `SELECT g.visibility, g.private, r.status, r.revision, p.object, p.size, p.sha256, p.split, p.assets_json,
            EXISTS (
              SELECT 1 FROM release_assets a
               WHERE a.repo = r.repo AND a.tag = r.tag AND a.revision = r.revision
                 AND NOT a.download AND a.required
            ) AS has_local_required,
            (
              EXISTS (SELECT 1 FROM packages ip JOIN infected i ON i.sha256 = ip.sha256 WHERE ip.repo = r.repo AND ip.tag = r.tag AND ip.revision = r.revision)
              OR EXISTS (SELECT 1 FROM release_assets ia JOIN infected i ON i.sha256 = ia.sha256 WHERE ia.repo = r.repo AND ia.tag = r.tag AND ia.revision = r.revision AND ia.sha256 IS NOT NULL)
              OR EXISTS (SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256 WHERE l.repo = r.repo AND l.tag = r.tag)
            ) AS is_infected
       FROM gizlets g
       JOIN releases r ON r.repo = g.repo AND r.tag = $1
       JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision AND p.target = $2
      WHERE g.repo = $3
      ORDER BY (p.tier = 'full') DESC LIMIT 1`,
    [tag, WEB_TARGET, ref.key],
  );
  if (!row || row.private) return text(404, "Not found");
  if (isWebHidden(row.visibility)) return text(403, `${ref.key} is ${row.visibility}`);
  if (row.has_local_required) return text(404, "Not found");
  if (row.is_infected || row.status === "failed") return text(410, `${ref.key} ${tag} failed its checks`);
  if (row.status !== "ready") return text(409, `${ref.key} ${tag} is not ready`);
  if (!row.object || !row.size) return text(404, "Not found");
  // Package metadata records are never served to the game frame.
  if (path === "manifest.json" || path === "CHECKSUMS" || path === ".gizlet" || path.startsWith(".gizlet/")) {
    return text(404, "Not found");
  }
  let hitObject = row.object;
  let hitSha = row.sha256 ?? row.object;
  let entry = (await directory(env, row.object, row.size)).get(path);
  if (!entry && row.split >= 1) {
    const assetNames = parse<string[]>(row.assets_json, []);
    if (assetNames.length) {
      const assets = await getReleaseAssets(env, ref.key, tag, row.revision);
      const byName = new Map(assets.map((a) => [a.name, a]));
      for (const name of assetNames) {
        const asset = byName.get(name);
        if (!asset || !asset.download || !asset.object || !asset.size) continue;
        let inner: string;
        if (!asset.mount) {
          inner = path;
        } else if (path.startsWith(`${asset.mount}/`)) {
          inner = path.slice(asset.mount.length + 1);
        } else {
          continue;
        }
        if (!inner || inner === "manifest.json" || inner === "asset.json" || inner === "CHECKSUMS" || inner === ".gizlet" || inner.startsWith(".gizlet/")) {
          continue;
        }
        const found = (await directory(env, asset.object, asset.size)).get(inner);
        if (found) {
          entry = found;
          hitObject = asset.object;
          hitSha = asset.sha256 ?? asset.object;
          break;
        }
      }
    }
  }
  if (!entry) return text(404, "Not found");
  // No file of a web package is larger than the package may be (src/check.ts entryStream holds it to this).
  if (entry.size > MAX_WEB_PACKAGE) return text(404, "Not found");
  const etag = `"${hitSha}-${entry.offset}"`;
  const type = webContentType(path);
  const out = headers({
    "content-type": type,
    "content-length": String(entry.size),
    etag,
    // Kept, but asked about each time (a 304 when unchanged), so a gizlet blocked or a release
    // failed stops playing at once rather than from caches.
    "cache-control": "no-cache",
  });
  // Every response, not only pages: an SVG, XML or any other file a browser can open as a document
  // must never run with this host's origin either.
  Object.assign(out, { "content-security-policy": pageCsp(browserOrigin(request, env)) });
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: out });
  if (request.method === "HEAD") return new Response(null, { headers: out });
  return new Response(await entryStream(env, hitObject, entry), { headers: out });
}
