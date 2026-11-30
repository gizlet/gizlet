/**
 * Store art resized for where it is shown. For handhelds (`~device`): small PNGs the launcher can
 * decode (its raylib reads PNG, not JPEG or WebP) at the size it draws them, made from the release's
 * art when it is mirrored, and on first request for releases mirrored before they existed. For the
 * website (`~web`): WebP no larger than the site draws it on a 2x or 3x screen, made on first request.
 */
import type { Env } from "./env";
import type { GizletToml } from "./schema";

/** The path segment device art is served under; `~` is never in a repository path. */
export const DEVICE_DIR = "~device";

const SIZES = {
  icon: { width: 128, height: 128 },
  cover: { width: 640, height: 360 },
  screenshot: { width: 640, height: 480 },
} as const;

/** The path segment web art is served under. */
export const WEB_DIR = "~web";

/** Largest web art: cartridge labels are drawn up to 169 CSS pixels, covers 222, screenshots 424. */
const WEB_SIZES = {
  icon: { width: 448, height: 448 },
  cover: { width: 960, height: 960 },
  screenshot: { width: 960, height: 960 },
} as const;

export interface DeviceArt {
  /** The art it is made from: a repository path gizlet.toml names. */
  source: string;
  width: number;
  height: number;
  /** Device art fills its size; web art keeps its shape and is only ever made smaller. */
  fit?: "cover" | "scale-down";
  format?: "image/png" | "image/webp";
  /** Lossy quality for web art: without one, Cloudflare Images may write lossless WebP, many times larger. */
  quality?: number;
}

/** Web art's encoding; part of where it is kept, so art made another way is made again. */
const WEB_QUALITY = 82;

/** Device art of a release by file name: icon.png, cover.png, screenshot-1.png ... */
export function deviceArt(spec: Pick<GizletToml, "icon" | "cover" | "screenshots">): Map<string, DeviceArt> {
  const art = new Map<string, DeviceArt>();
  if (spec.icon) art.set("icon.png", { source: spec.icon, ...SIZES.icon });
  if (spec.cover) art.set("cover.png", { source: spec.cover, ...SIZES.cover });
  spec.screenshots.forEach((source, i) => art.set(`screenshot-${i + 1}.png`, { source, ...SIZES.screenshot }));
  return art;
}

/** Web art of a release by file name: icon.webp, cover.webp, screenshot-1.webp ... */
export function webArt(spec: Pick<GizletToml, "icon" | "cover" | "screenshots">): Map<string, DeviceArt> {
  const art = new Map<string, DeviceArt>();
  const web = { fit: "scale-down", format: "image/webp", quality: WEB_QUALITY } as const;
  if (spec.icon) art.set("icon.webp", { source: spec.icon, ...WEB_SIZES.icon, ...web });
  if (spec.cover) art.set("cover.webp", { source: spec.cover, ...WEB_SIZES.cover, ...web });
  spec.screenshots.forEach((source, i) => art.set(`screenshot-${i + 1}.webp`, { source, ...WEB_SIZES.screenshot, ...web }));
  return art;
}

/** Where a tag's device art lives in R2: under the tag, so pruning a release removes it too. */
export const deviceRoot = (repo: string, tag: string) => `${repo}/${tag}/device/`;

/** Where a tag's web art lives in R2, beside its device art. */
export const webRoot = (repo: string, tag: string) => `${repo}/${tag}/web/`;

/** R2 key of a web art file of one release revision. */
export const webArtKey = (repo: string, tag: string, revision: number, name: string) => `${webRoot(repo, tag)}r${revision}/q${WEB_QUALITY}-${name}`;

export const webArtUrl = (env: Env, repo: string, tag: string, name: string) => `${env.DL_ORIGIN}/${repo}/${encodeURIComponent(tag)}/${WEB_DIR}/${name}`;

/**
 * R2 key of a device art file of one release revision: a re-index whose art cannot be made again
 * never leaves the previous revision's art in place.
 */
export const deviceArtKey = (repo: string, tag: string, revision: number, name: string) => `${deviceRoot(repo, tag)}r${revision}/${name}`;

export const deviceArtUrl = (env: Env, repo: string, tag: string, name: string) => `${env.DL_ORIGIN}/${repo}/${encodeURIComponent(tag)}/${DEVICE_DIR}/${name}`;

/** Scale (and for device art, crop) `bytes` to the art's size and format; null when it is not an image Images can read. */
export async function renderDeviceArt(env: Env, bytes: Uint8Array | ReadableStream<Uint8Array>, art: DeviceArt): Promise<ArrayBuffer | null> {
  const stream = bytes instanceof ReadableStream ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
  try {
    const out = await env.IMAGES.input(stream)
      .transform({ width: art.width, height: art.height, fit: art.fit ?? "cover" })
      .output({ format: art.format ?? "image/png", ...(art.quality ? { quality: art.quality } : {}) });
    return await out.response().arrayBuffer();
  } catch (e) {
    console.error("device art failed", art.source, e);
    return null;
  }
}

/** Make and store one device or web art file at `key`; false when its source is not a readable image. */
export async function storeDeviceArt(env: Env, key: string, art: DeviceArt, bytes: Uint8Array | ReadableStream<Uint8Array>): Promise<boolean> {
  const out = await renderDeviceArt(env, bytes, art);
  if (!out) return false;
  await env.BUCKET.put(key, out, { httpMetadata: { contentType: art.format ?? "image/png" } });
  return true;
}
