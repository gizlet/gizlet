/**
 * Per-post static assets for blog posts, uploaded by editors through `dashboard.gizlet.io`
 * and served from R2 at `/assets/blog/posts/<post_id>/<name>` (src/dl.ts).
 *
 * Each (post_id, name) is write-once: uploading an existing or previously deleted filename
 * fails with 409 Conflict, guaranteeing immutable edge and mirror caching without stale reads.
 */

export const BLOG_ASSET_MAX_BYTES = 5 * 1024 * 1024;
export const BLOG_POST_ASSET_QUOTA_BYTES = 20 * 1024 * 1024;
export const BLOG_POST_ID = /^[1-9][0-9]{0,14}$/;
export const BLOG_ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

/** Allowed lowercase extensions and their authoritative Content-Type values (HTML/XML excluded). */
export const BLOG_ASSET_CONTENT_TYPES: Readonly<Record<string, string>> = {
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  svg: "image/svg+xml",
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  wasm: "application/wasm",
  glb: "model/gltf-binary",
  bin: "application/octet-stream",
  gz: "application/gzip",
  br: "application/brotli",
};

export function blogAssetContentType(name: string): string | null {
  if (!BLOG_ASSET_NAME.test(name) || name.includes("..")) return null;
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return null;
  const ext = name.slice(dot + 1);
  // Require strict lowercase extension matching the allowlist.
  return Object.prototype.hasOwnProperty.call(BLOG_ASSET_CONTENT_TYPES, ext)
    ? BLOG_ASSET_CONTENT_TYPES[ext]!
    : null;
}

export const isValidBlogAssetName = (name: string): boolean => blogAssetContentType(name) !== null;
export const blogAssetKey = (postId: number | string, name: string): string => `blog/posts/${postId}/${name}`;
export const blogAssetPath = (postId: number | string, name: string): string => `/assets/blog/posts/${postId}/${name}`;
