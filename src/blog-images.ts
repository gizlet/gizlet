/**
 * Images for blog posts, uploaded by the blog's editors (`POST /api/v1/me/blog/images`) and served
 * from R2 at `/assets/blog/images/<name>` (src/dl.ts). Photos and screenshots are made WebP no larger
 * than BLOG_IMAGE_MAX_SIDE by Cloudflare Images, which also drops their metadata (a phone's location,
 * say); GIFs are kept as they are, so they still move. Files are named by their bytes' hash, so the
 * same image uploaded twice is one file, and never change.
 */
import type { Env } from "./env";

export const BLOG_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
/** Wider than the post's column on a 3x screen; larger images are scaled down. */
export const BLOG_IMAGE_MAX_SIDE = 2400;
const QUALITY = 85;

/** A stored image's name: its hash and format. */
export const BLOG_IMAGE_NAME = /^[a-f0-9]{32}\.(?:webp|gif)$/;
export const blogImageKey = (name: string) => `blog/images/${name}`;
export const blogImagePath = (name: string) => `/assets/blog/images/${name}`;

const isGif = (b: Uint8Array) => b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Store an uploaded image; its path on this site, or null when it is not an image Images can read. */
export async function storeBlogImage(env: Env, bytes: Uint8Array): Promise<{ name: string; path: string; type: string } | null> {
  let out: ArrayBuffer;
  let type: string;
  let ext: string;
  if (isGif(bytes)) {
    out = bytes.slice().buffer as ArrayBuffer;
    type = "image/gif";
    ext = "gif";
  } else {
    try {
      const result = await env.IMAGES.input(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream())
        .transform({ width: BLOG_IMAGE_MAX_SIDE, height: BLOG_IMAGE_MAX_SIDE, fit: "scale-down" })
        .output({ format: "image/webp", quality: QUALITY });
      out = await result.response().arrayBuffer();
    } catch (e) {
      console.warn("blog image rejected", e);
      return null;
    }
    type = "image/webp";
    ext = "webp";
  }
  const name = `${hex(await crypto.subtle.digest("SHA-256", out)).slice(0, 32)}.${ext}`;
  const key = blogImageKey(name);
  if (!(await env.BUCKET.head(key))) await env.BUCKET.put(key, out, { httpMetadata: { contentType: type } });
  return { name, path: blogImagePath(name), type };
}
