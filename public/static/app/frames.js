// A blog post's own HTML and scripts run only in a sandboxed frame, at /blog-frame/... (src/blog-frame.ts):
// an HTML post in place of its body (views/post.js), and in a Markdown post each ```html live code block
// (src/markdown.ts). Shared by the Worker and the browser, so both write the same frame and number a
// post's live blocks the same way.
//
// The frame has no allow-same-origin: its document has an opaque origin, so its scripts cannot read
// the site's cookies or storage, or the page around it. The frame's response carries the same sandbox
// as its CSP, for when it is opened on its own.

/** The frame's sandbox, as its `sandbox` attribute and its response's CSP `sandbox` give it. */
export const FRAME_SANDBOX = "allow-scripts allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation";

/** What a post may ask of the browser besides: full screen, sound without a click, and game controllers. */
export const FRAME_ALLOW = "fullscreen; autoplay; gamepad";

/** The editor's preview: an empty page that writes into itself what the editor sends it. */
export const PREVIEW_FRAME = "/blog-frame/preview";

/** A line break as text, made when the script runs (scripts/minify.ts folds a written one into a space). */
const NL = JSON.parse('"\\n"');

const attr = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * A post's frame: `src` its address, `title` the post's; `live`, in the editor's preview, the number of
 * the live block it shows, which the editor sends it.
 */
export function frameHtml(src, title, live = 0) {
  return `<iframe class="blog-frame" src="${attr(src)}" title="${attr(title)}" sandbox="${FRAME_SANDBOX}" allow="${FRAME_ALLOW}"${live ? ` data-live="${live}"` : ""}></iframe>`;
}

/**
 * The frame's response CSP: its sandbox; scripts, styles, images, fonts, media and connections from
 * this site and any https: address; no forms, no <base>, and framed only by this site. `site` is the
 * origin the browser sees: 'self' would not match it, since the document's own origin is opaque.
 */
export const frameCsp = (site) =>
  `sandbox ${FRAME_SANDBOX}; default-src ${site} https: data: blob:; script-src ${site} https: blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; ` +
  `style-src ${site} https: 'unsafe-inline'; connect-src ${site} https: wss: data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors ${site}`;

/**
 * A body as the frame's document: as written when it is a whole document (it starts with `<!doctype` or
 * `<html`), else in a small one of the post's language; and `script` added before its last `</body>`,
 * or at the end without one. /static/blog-frame.js, a classic script, does the same for the preview.
 */
export function frameDocument(body, lang, script) {
  const doc = /^\s*<(?:!doctype|html)(?=[\s>])/i.test(body)
    ? body
    : `<!doctype html><html lang="${attr(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body { margin: 0 }</style></head><body>${body}</body></html>`;
  const tag = `<script src="${attr(script)}"></script>`;
  let at = -1;
  for (const m of doc.matchAll(/<\/body\s*>/gi)) at = m.index;
  return at < 0 ? `${doc}${tag}` : `${doc.slice(0, at)}${tag}${doc.slice(at)}`;
}

/** A code fence's first line that makes it a live block: ```html live. */
export const isLiveFence = (line) => /^html[ \t]+live$/.test(line.slice(3).trim());

/**
 * The sources of a Markdown post's live blocks, in order: a block's number is its place here, from 1.
 * Only those at the post's top level, as src/markdown.ts renders them; one in a quote stays code.
 */
export function liveBlocks(src) {
  const lines = src.split(/\r\n?|\n/);
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("```")) continue;
    const live = isLiveFence(lines[i]);
    const code = [];
    while (++i < lines.length && !lines[i].startsWith("```")) code.push(lines[i]);
    if (live) blocks.push(code.join(NL));
  }
  return blocks;
}
