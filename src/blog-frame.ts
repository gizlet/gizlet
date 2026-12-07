/**
 * /blog-frame/...: blog posts' own HTML and scripts, for the sandboxed frames that show them
 * (public/static/app/frames.js). The post page never holds a post's HTML: it frames these.
 *
 * - /blog-frame/<locale>/<slug>: an HTML post's published body in that language, falling back as the
 *   post page does; not found for a Markdown post, a draft or changes not yet published.
 * - /blog-frame/<locale>/<slug>/<n>: a Markdown post's `n`th ```html live block, from 1.
 * - /blog-frame/preview: the editor's preview, an empty page that writes into itself the post the
 *   editor sends it (public/static/blog-frame.js); it reads nothing and needs no account.
 *
 * Each response is sandboxed by its CSP as the frame is by its `sandbox` attribute, so its document has
 * an opaque origin even when opened on its own: its scripts cannot read the site's cookies or storage,
 * reach the page around it, or call the account API as the reader (whose cookie is SameSite=Lax, and
 * src/api.ts refuses writes from `Origin: null`). Only this site, or the mirror it is seen through, may
 * frame it. Each page ends with /static/blog-frame.js, which tells the page around it its height.
 * The service worker leaves these paths alone (public/static/app/sw.js).
 */
import { publishedPost } from "./blog";
import type { Env } from "./env";
import type { Locale } from "./i18n";
import { browserOrigin } from "./play";
import { frameCsp, frameDocument, liveBlocks } from "../public/static/app/frames.js";
import { LOCALES } from "../public/static/app/locales.js";

export const isBlogFrame = (pathname: string) => pathname.startsWith("/blog-frame/");

const POST = /^\/blog-frame\/([A-Za-z-]{2,5})\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/([1-9][0-9]{0,3}))?$/;

const attr = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** The preview's empty page: public/static/blog-frame.js takes the post from `site`, the editor's page. */
const previewPage = (site: string, script: string) =>
  `<!doctype html><html lang="en" data-preview="${attr(site)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview</title><style>body { margin: 0 }</style></head><body><script src="${attr(script)}"></script></body></html>`;

/** GET /blog-frame/... */
export async function blogFrame(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Method not allowed");
  const site = browserOrigin(request, env);
  const script = `${site}/static/blog-frame.js`;
  const { pathname } = new URL(request.url);
  const page = (html: string, cache: string) =>
    new Response(request.method === "HEAD" ? null : html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": frameCsp(site),
        "x-robots-tag": "noindex",
        "cache-control": cache,
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
      },
    });
  if (pathname === "/blog-frame/preview") return page(previewPage(site, script), "no-store");
  const m = POST.exec(pathname);
  const locale = m && (LOCALES.find((l) => l === m[1]) as Locale | undefined);
  if (!m || !locale) return plain(404, "Not found");
  const post = await publishedPost(env, m[2]!, locale);
  if (!post) return plain(404, "Not found");
  const n = m[3] ? Number(m[3]) : 0;
  const body = n ? (post.format === "markdown" ? liveBlocks(post.body)[n - 1] : undefined) : post.format === "html" ? post.body : undefined;
  if (body === undefined) return plain(404, "Not found");
  return page(frameDocument(body, post.locale, script), "no-cache");
}

const plain = (status: number, text: string) =>
  new Response(`${text}\n`, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" } });
