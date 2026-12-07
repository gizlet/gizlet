// HTML blog posts and live blocks: their format, their sandboxed frames, and their text for agents.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePostInput, postState, type PostRow } from "../../src/blog.ts";
import { htmlBlocks, htmlMarkdown } from "../../src/blog-text.ts";
import { renderBlogPost, renderMarkdown } from "../../src/markdown.ts";
import { FRAME_SANDBOX, frameCsp, frameDocument, frameHtml, liveBlocks } from "../../public/static/app/frames.js";

test("a post's format is Markdown or HTML; left out, a new post's is Markdown and a save keeps the post's", () => {
  for (const format of ["markdown", "html"]) assert.equal((parsePostInput({ slug: "a", title: "x", format }) as { format: string }).format, format);
  for (const format of ["", "HTML", "md", "mdx", 1, null]) assert.deepEqual(parsePostInput({ slug: "a", title: "x", format }), { code: "bad_value", field: "format" }, String(format));
  assert.equal("format" in parsePostInput({ slug: "a", title: "x" }), false);
  const published = { slug: "a", title: "A", summary: "", body: "x", format: "markdown", published_slug: "a", published_title: "A", published_summary: "", published_body: "x", published_format: "markdown" } as PostRow;
  assert.equal(postState(published), "published");
  assert.equal(postState({ ...published, format: "html" }), "changed");
});

test("the frame never shares the site's origin, and only the site may frame it", () => {
  assert.doesNotMatch(FRAME_SANDBOX, /allow-same-origin|allow-forms|allow-modals/);
  const csp = frameCsp("https://gizlet.io");
  assert.ok(csp.startsWith(`sandbox ${FRAME_SANDBOX};`));
  assert.match(csp, /frame-ancestors https:\/\/gizlet\.io$/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, /base-uri 'none'/);
  const frame = frameHtml("/blog-frame/en/a\"b", "<Title>");
  assert.match(frame, /^<iframe class="blog-frame" src="\/blog-frame\/en\/a&#34;b" title="&#60;Title&#62;" sandbox="allow-scripts [^"]+" allow="fullscreen; autoplay; gamepad"><\/iframe>$/);
  assert.match(frameHtml("/blog-frame/preview", "t", 2), / data-live="2"><\/iframe>$/);
});

test("a body is wrapped in a document of the post's language, unless it is one, and ends with the height script", () => {
  const script = "https://gizlet.io/static/blog-frame.js";
  const tag = `<script src="${script}"></script>`;
  assert.equal(frameDocument("<p>Hi</p>", "zh-CN", script),
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body { margin: 0 }</style></head><body><p>Hi</p>${tag}</body></html>`);
  // A document as written, the script before its last </body>; without one, at its end.
  assert.equal(frameDocument(" <!DOCTYPE html><html><body><p>a</p></BODY ></html>", "en", script), ` <!DOCTYPE html><html><body><p>a</p>${tag}</BODY ></html>`);
  assert.equal(frameDocument("<html lang=ja><p>a", "en", script), `<html lang=ja><p>a${tag}`);
  // Only a document's own start counts as one.
  assert.match(frameDocument("<htmlish>", "en", script), /^<!doctype html><html lang="en">/);
});

test("```html live blocks become frames, numbered at the top level; elsewhere they stay code", () => {
  const src = "# Demo\n\n```html live\n<p>one</p>\n```\n\n```html\n<p>plain</p>\n```\n\n> ```html live\n> <p>quoted</p>\n> ```\n\n```html  live\n<p>two</p>\n```";
  assert.deepEqual(liveBlocks(src), ["<p>one</p>", "<p>two</p>"]);
  assert.deepEqual(liveBlocks("```html live\r\n<a>\r\n<b>\r\n```"), ["<a>\n<b>"]);
  const frames = { src: (n: number) => `/blog-frame/en/demo/${n}`, title: "Demo" };
  const { html, headings } = renderBlogPost(src, { frames });
  assert.deepEqual(headings.map((h) => h.id), ["demo"]);
  assert.deepEqual([...html.matchAll(/<iframe class="blog-frame" src="([^"]+)"/g)].map((m) => m[1]), ["/blog-frame/en/demo/1", "/blog-frame/en/demo/2"]);
  assert.ok(html.includes('<pre data-label="html"><code>&#60;p&#62;plain&#60;/p&#62;</code></pre>'));
  assert.ok(html.includes("&#60;p&#62;quoted&#60;/p&#62;"));
  assert.doesNotMatch(html, /<p>one<\/p>|<p>two<\/p>/);
  // Without frames (the RSS, the about pages) a live block is code.
  assert.ok(renderBlogPost(src).html.includes('<pre data-label="live"><code>&#60;p&#62;one&#60;/p&#62;</code></pre>'));
  assert.doesNotMatch(renderMarkdown(src, { frames }), /<iframe/);
  // In the editor's preview each frame says which block it shows.
  const preview = renderBlogPost(src, { frames: { src: () => "/blog-frame/preview", title: "Preview", preview: true } }).html;
  assert.deepEqual([...preview.matchAll(/data-live="(\d)"/g)].map((m) => m[1]), ["1", "2"]);
});

test("an HTML post's text: headings, paragraphs, lists, quotes, code and links, none of its code", () => {
  const html = `<!doctype html><html lang="en"><head><title>Not this</title><style>p { color: red }</style>
    <script>const s = "<p>not this</p>";</script></head>
    <body><h1>Four   directions</h1>
    <p>A handheld has <b>one</b>
       pad. <a href="https://gizlet.io/x">Read</a> <a href="/blog/y">more</a> <a href="javascript:alert(1)">no</a> <a href="//evil.test">no</a></p>
    <ul><li><p>Up</p></li><li>Down &amp; out</li></ul>
    <blockquote><p>Press &lt;A&gt;.</p></blockquote>
    <pre><code>let x = 1;
  x += 1;</code></pre>
    <svg><text>not this</text></svg><canvas>not this</canvas><noscript><p>not this</p></noscript>
    <template><p>not this</p></template><iframe src="/x">not this</iframe>
    <form><label>Name <input value="no"></label><select><option>not this</option></select><textarea><p>not this</p></textarea><button>not this</button></form>
    <div>Loose text<h3 id="h">Then a heading</h3>and more</div>
    <!-- <p>not this</p> --></body></html>`;
  assert.equal(htmlMarkdown(html, "First line."), [
    "First line.",
    "# Four directions",
    "A handheld has one pad. [Read](https://gizlet.io/x) [more](/blog/y) no no",
    "- Up\n- Down & out",
    "> Press <A>.",
    "```\nlet x = 1;\n  x += 1;\n```",
    "Name",
    "Loose text",
    "### Then a heading",
    "and more",
  ].join("\n\n"));
  assert.doesNotMatch(htmlMarkdown(html), /not this|alert|color: red/);
  // Rendered for a feed, the text is escaped Markdown: no markup of the post comes through.
  assert.doesNotMatch(renderMarkdown(htmlMarkdown('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p><script>x</script>'), { blog: true }), /<script/);
});

test("a head left open ends where the body starts, as </head> may be left out", () => {
  assert.equal(htmlMarkdown("<head><title>Demo</title><body><p>Article text.</p>"), "Article text.");
  assert.equal(htmlMarkdown("<!doctype html><html><head><meta charset=utf-8><style>p{}</style><title>T</title><h1>Hi</h1><p>There</p>"), "# Hi\n\nThere");
  assert.equal(htmlMarkdown("<head><title>T</title>Loose text</head><p>more</p>"), "Loose text\n\nmore");
  // What a head may hold stays out.
  assert.equal(htmlMarkdown("<head><script>x</script><noscript>no</noscript><template><p>t</p></template></head><p>body</p>"), "body");
});

test("text extraction stays linear and whole on broken markup", () => {
  assert.deepEqual(htmlBlocks("<p>a<p>b</div>c"), [{ kind: "p", level: 0, quote: false, text: "a" }, { kind: "p", level: 0, quote: false, text: "bc" }]);
  // An unclosed tag or quote runs to the end, as in a browser; an unclosed script hides the rest.
  assert.deepEqual(htmlMarkdown('<p>a</p><p title="x>b'), "a");
  assert.deepEqual(htmlMarkdown("<p>a</p><script>b<p>c</p>"), "a");
  // A lone "<" is text; "<d" at the end is a tag that never closes, which a browser drops too.
  assert.equal(htmlMarkdown("a < b and c<d"), "a < b and c");
  const many = '<a title="'.repeat(20_000) + "<p>x".repeat(20_000);
  const started = performance.now();
  htmlMarkdown(many);
  htmlMarkdown("<p ".repeat(50_000));
  assert.ok(performance.now() - started < 1000);
});
