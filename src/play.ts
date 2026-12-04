/**
 * gameplay.gizlet.io (and gameplay.<mirror>): the files of web packages (`wasm32-unknown-emscripten`), unpacked from the
 * mirrored `.gzl` in R2 as they are asked for, for the game frame of the player at /play/... The
 * frame is sandboxed without `allow-same-origin`, and every page here also carries a CSP `sandbox`,
 * so a game never runs with this host's origin: sign-in cookies, which gizlet.io shares with its
 * subdomains, are out of its reach even when a page is opened on its own. Every response allows any
 * origin, since the frame's origin is opaque.
 */
import { entryStream, readDirectory, WEB_TARGET, type Entry } from "./check";
import { isRemoved } from "./db";
import type { Env } from "./env";
import { repoRef } from "./repo";
import { sdkAsset } from "./sdk";
import { siteDomains } from "./auth";

const PATH = /^\/github\.com\/([^/]+)\/([^/]+)\/([A-Za-z0-9._+-]{1,100})\/(.*)$/;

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
 * only its own package's files and gizlet-input from this host's /sdk/input/: nothing from elsewhere.
 * `self` is this host's origin; 'self' would not match it, since the page's origin is opaque.
 */
export const pageCsp = (self: string) =>
  `sandbox allow-scripts allow-pointer-lock; default-src ${self} data: blob:; script-src ${self} blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src ${self} 'unsafe-inline'; base-uri 'none'; form-action 'none'`;

/** The central directories of packages read lately, by R2 key, in this isolate. */
const directories = new Map<string, Map<string, Entry>>();
const MAX_DIRECTORIES = 32;

async function directory(env: Env, key: string, size: number): Promise<Map<string, Entry>> {
  const cached = directories.get(key);
  if (cached) return cached;
  const entries = new Map((await readDirectory(env, key, size)).map((e) => [e.name, e]));
  if (directories.size >= MAX_DIRECTORIES) directories.delete(directories.keys().next().value!);
  directories.set(key, entries);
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
 * Whether a request is for the gameplay host: gameplay.gizlet.io itself, or gameplay.<mirror> for a
 * mirror listed in SITE_DOMAINS, which its proxy names in X-Forwarded-Host (src/auth.ts linkOrigin).
 */
export function isGameplayRequest(request: Request, env: Pick<Env, "SITE_ORIGIN" | "SITE_DOMAINS">): boolean {
  return gameplayOrigin(request, env) !== null;
}

/** The gameplay origin a request came in on: a listed mirror's, else this Worker's own, else null. */
function gameplayOrigin(request: Request, env: Pick<Env, "SITE_ORIGIN" | "SITE_DOMAINS">): string | null {
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded && siteDomains(env).some((d) => forwarded === `gameplay.${d}`)) return `https://${forwarded}`;
  const url = new URL(request.url);
  return url.hostname === `gameplay.${new URL(env.SITE_ORIGIN).hostname}` ? url.origin : null;
}

/** GET /github.com/<owner>/<repo>/<tag>/<path> on the gameplay host. */
export async function gameplay(request: Request, env: Env & { ASSETS: Fetcher }): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: headers({ "access-control-allow-methods": "GET, HEAD", "access-control-max-age": "86400" }) });
  }
  if (request.method !== "GET" && request.method !== "HEAD") return text(405, "Method not allowed");
  const url = new URL(request.url);
  // gizlet-input, which games load from the host they are served by: this one, or a mirror's.
  if (url.pathname.startsWith("/sdk/")) return sdkAsset(request, env);
  const m = PATH.exec(url.pathname);
  if (!m) return text(404, "Not found");
  let path: string;
  try {
    path = decodeURIComponent(m[4]!);
  } catch {
    return text(404, "Not found");
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  const ref = repoRef(m[1]!, m[2]!);
  if (!ref) return text(404, "Not found");
  const tag = m[3]!;
  const row = await env.DB.prepare(
    `SELECT g.visibility, g.private, r.status, p.object, p.size, p.sha256 FROM gizlets g
       JOIN releases r ON r.repo = g.repo AND r.tag = ?
       JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision AND p.target = ?
      WHERE g.repo = ?
      ORDER BY p.tier = 'full' DESC LIMIT 1`,
  )
    .bind(tag, WEB_TARGET, ref.key)
    .first<{ visibility: string; private: number; status: string; object: string | null; size: number | null; sha256: string | null }>();
  if (!row || row.private) return text(404, "Not found");
  if (isRemoved(row.visibility)) return text(403, `${ref.key} is ${row.visibility}`);
  if (row.status !== "ready") return text(409, `${ref.key} ${tag} is not ready`);
  if (!row.object || !row.size) return text(404, "Not found");
  const entry = (await directory(env, row.object, row.size)).get(path);
  // The package's own records are not part of the game.
  if (!entry || path === "manifest.json" || path === "CHECKSUMS") return text(404, "Not found");
  const etag = `"${row.sha256 ?? row.object}-${entry.offset}"`;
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
  Object.assign(out, { "content-security-policy": pageCsp(gameplayOrigin(request, env) ?? url.origin) });
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: out });
  if (request.method === "HEAD") return new Response(null, { headers: out });
  return new Response(await entryStream(env, row.object, entry), { headers: out });
}
