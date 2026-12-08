import assert from "node:assert/strict";
import { test } from "node:test";
import { linkedPosts, readingMinutes, renderBlogPost, renderMarkdown } from "../../src/markdown.ts";
import { readingOrder } from "../../public/static/app/blog-categories.js";

test("blog links can stay on this site without accepting external URL shortcuts", () => {
  const links = "[Explore](/explore) [Account](/account#security) [Home](/)";
  const rendered = renderBlogPost(links).html;
  assert.match(rendered, /href="\/explore"/);
  assert.match(rendered, /href="\/account#security"/);
  assert.match(rendered, /href="\/"/);
  assert.doesNotMatch(renderMarkdown(links), /<a /);
  for (const target of ["//evil.test/path", "/\\evil.test/path", "javascript:alert(1)", "data:text/html,hello"]) {
    assert.doesNotMatch(renderBlogPost(`[Unsafe](${target})`).html, /<a /, target);
  }
});

test("about pages: blocks and inline markup", () => {
  const out = renderMarkdown("# Title\n\nSome **bold**, *em* and `x < y`.\n\n- one\n- two\n  wrapped\n\n1. first\n\n> quoted\n\n```\na <b>\n```");
  assert.equal(
    out,
    [
      "<h2>Title</h2>",
      "<p>Some <strong>bold</strong>, <em>em</em> and <code>x &#60; y</code>.</p>",
      "<ul><li>one</li><li>two wrapped</li></ul>",
      "<ol><li>first</li></ol>",
      "<blockquote><p>quoted</p></blockquote>",
      "<pre><code>a &#60;b&#62;</code></pre>",
    ].join("\n"),
  );
});

test("about pages: no HTML and only http(s) links", () => {
  assert.equal(renderMarkdown('<script>alert(1)</script> <img src=x onerror="y">'), "<p>&#60;script&#62;alert(1)&#60;/script&#62; &#60;img src=x onerror=&#34;y&#34;&#62;</p>");
  assert.equal(renderMarkdown("[a](https://x.test/?a=1&b=2)"), '<p><a href="https://x.test/?a=1&#38;b=2" rel="nofollow noopener">a</a></p>');
  assert.equal(renderMarkdown("[a](javascript:alert(1))"), "<p>[a](javascript:alert(1))</p>");
  assert.equal(renderMarkdown('[a](https://x.test/"onmouseover="y)'), '<p><a href="https://x.test/&#34;onmouseover=&#34;y" rel="nofollow noopener">a</a></p>');
  assert.equal(renderMarkdown("snake_case_name"), "<p>snake_case_name</p>");
});

test("about pages: adversarial input renders in linear time", () => {
  const n = 64 * 1024;
  for (const src of ["[".repeat(n), "[a](https://".repeat(n / 12), "*".repeat(n), "**a".repeat(n / 3), "_a".repeat(n / 2), "`".repeat(n - 1)]) {
    const start = performance.now();
    renderMarkdown(src);
    const ms = performance.now() - start;
    assert.ok(ms < 250, `${JSON.stringify(src.slice(0, 12))}… took ${ms.toFixed(0)} ms`);
  }
  // Links still work, and one with text over the bound is left as text.
  assert.equal(renderMarkdown("[a](https://x.test)"), '<p><a href="https://x.test" rel="nofollow noopener">a</a></p>');
  assert.equal(renderMarkdown(`[${"a".repeat(201)}](https://x.test)`), `<p>[${"a".repeat(201)}](https://x.test)</p>`);
});

test("blog posts: images and rules, about pages without them", () => {
  const src = "![A handheld](https://x.test/a.png)\n\n---\n\n[![logo](/static/icon.svg)](https://gizlet.io)";
  assert.equal(
    renderMarkdown(src, { blog: true }),
    [
      '<figure><img src="https://x.test/a.png" alt="A handheld" loading="lazy" decoding="async"></figure>',
      "<hr>",
      '<p><a href="https://gizlet.io" rel="nofollow noopener"><img src="/static/icon.svg" alt="logo" loading="lazy" decoding="async"></a></p>',
    ].join("\n"),
  );
  assert.equal(renderMarkdown("![a](https://x.test/a.png)\n\n---"), '<p>!<a href="https://x.test/a.png" rel="nofollow noopener">a</a></p>\n<p>---</p>');
});

test("blog posts: images only from https: and this site, never scripts or other schemes", () => {
  assert.equal(renderMarkdown("![a](javascript:alert(1))", { blog: true }), "<p>![a](javascript:alert(1))</p>");
  assert.equal(renderMarkdown("![a](http://x.test/a.png)", { blog: true }), '<p>!<a href="http://x.test/a.png" rel="nofollow noopener">a</a></p>');
  assert.equal(renderMarkdown("![a](//evil.test/a.png)", { blog: true }), "<p>![a](//evil.test/a.png)</p>");
  assert.equal(renderMarkdown('![a" onerror="x](https://x.test/a.png)', { blog: true }), '<figure><img src="https://x.test/a.png" alt="a&#34; onerror=&#34;x" loading="lazy" decoding="async"></figure>');
  assert.equal(
    renderMarkdown('![a](https://x.test/a.png "<b onclick=x>hi</b>")', { blog: true }),
    '<figure><img src="https://x.test/a.png" alt="a" loading="lazy" decoding="async"><figcaption>&#60;b onclick=x&#62;hi&#60;/b&#62;</figcaption></figure>',
  );
  // A title is text, never a replacement pattern: "$`" and "$&" stay as they are.
  assert.equal(
    renderMarkdown('See ![x](/bad "$` onerror=alert a $&") here', { blog: true }),
    '<p>See <img src="/bad" alt="x" loading="lazy" decoding="async" title="$` onerror=alert a $&#38;"> here</p>',
  );
});

test("blog posts: an image alone in its paragraph is a figure, captioned by its title", () => {
  assert.equal(
    renderMarkdown('![Home](/assets/blog/images/a.webp "The *home* screen")', { blog: true }),
    '<figure><img src="/assets/blog/images/a.webp" alt="Home" loading="lazy" decoding="async"><figcaption>The <em>home</em> screen</figcaption></figure>',
  );
  assert.equal(
    renderMarkdown('See ![x](https://x.test/x.png "Tip") here', { blog: true }),
    '<p>See <img src="https://x.test/x.png" alt="x" loading="lazy" decoding="async" title="Tip"> here</p>',
  );
  // A caption may hold parentheses.
  assert.equal(
    renderMarkdown('![Home](/image.webp "Home (dark mode)")', { blog: true }),
    '<figure><img src="/image.webp" alt="Home" loading="lazy" decoding="async"><figcaption>Home (dark mode)</figcaption></figure>',
  );
  assert.equal(
    renderMarkdown('![a](/a.webp "A (1)") and ![b](/b.webp "B")', { blog: true }),
    '<p><img src="/a.webp" alt="a" loading="lazy" decoding="async" title="A (1)"> and <img src="/b.webp" alt="b" loading="lazy" decoding="async" title="B"></p>',
  );
});

test("blog posts: headings get anchors, unique and never the page's own ids", () => {
  const { html, headings } = renderBlogPost("# 安装 Gizlet\n\n## Setup `x`\n\n## Setup x\n\n## main\n\n## ???\n\n## Blog TOC title");
  assert.equal(
    html,
    ['<h2 id="安装-gizlet">安装 Gizlet</h2>', '<h3 id="setup-x">Setup <code>x</code></h3>', '<h3 id="setup-x-2">Setup x</h3>', '<h3 id="main-2">main</h3>', '<h3 id="section">???</h3>', '<h3 id="blog-toc-title-2">Blog TOC title</h3>'].join("\n"),
  );
  assert.deepEqual(headings, [
    { id: "安装-gizlet", text: "安装 Gizlet", level: 2 },
    { id: "setup-x", text: "Setup x", level: 3 },
    { id: "setup-x-2", text: "Setup x", level: 3 },
    { id: "main-2", text: "main", level: 3 },
    { id: "section", text: "???", level: 3 },
    { id: "blog-toc-title-2", text: "Blog TOC title", level: 3 },
  ]);
  // Previews and the feed keep plain headings.
  assert.equal(renderMarkdown("## Setup", { blog: true }), "<h3>Setup</h3>");
  // Nor the heading of what to read next after it (views/post.js), even when a post names it.
  assert.equal(renderBlogPost("## More {#blog-next-title}").html, '<h3 id="blog-next-title-2">More</h3>');
  const translated = "## 日期与时间 {#time}";
  assert.equal(renderBlogPost(translated).html, '<h3 id="time">日期与时间</h3>');
  assert.equal(renderMarkdown(translated, { blog: true }), "<h3>日期与时间</h3>");
});

test("blog posts: many repeated headings render in linear time", () => {
  const src = "## Same\n\n".repeat(20_000) + "## Same 3\n";
  const start = performance.now();
  const { headings } = renderBlogPost(src);
  const ms = performance.now() - start;
  assert.ok(ms < 500, `${ms.toFixed(0)} ms`);
  assert.equal(headings[1]!.id, "same-2");
  assert.equal(headings[19_999]!.id, "same-20000");
  // A heading that names a number already taken by a repeat still gets an anchor of its own.
  assert.equal(headings[20_000]!.id, "same-3-2");
  assert.equal(new Set(headings.map((h) => h.id)).size, headings.length);
});

test("underscores and asterisks in URLs stay in them", () => {
  assert.equal(renderMarkdown("![Screenshot](https://images.example/_cover_.png)", { blog: true }), '<figure><img src="https://images.example/_cover_.png" alt="Screenshot" loading="lazy" decoding="async"></figure>');
  assert.equal(renderMarkdown("x ![a *b*](/static/*x*.png)", { blog: true }), '<p>x <img src="/static/*x*.png" alt="a *b*" loading="lazy" decoding="async"></p>');
  assert.equal(renderMarkdown("[the _notes_](https://x.test/_a_/**b**)"), '<p><a href="https://x.test/_a_/**b**" rel="nofollow noopener">the <em>notes</em></a></p>');
  assert.equal(renderMarkdown("**[bold](https://x.test/_y_)**"), '<p><strong><a href="https://x.test/_y_" rel="nofollow noopener">bold</a></strong></p>');
  // The placeholders' markers never come from the text.
  assert.equal(renderMarkdown("a\u00010\u0001 b\u00000\u0000"), "<p>a0 b0</p>");
});

test("blog callouts: GitHub's four kinds, titled in the post's language, holding any blocks", () => {
  const src = "> [!WARNING]\n> Back up **TF1**.\n>\n> - one\n> - two";
  assert.equal(renderBlogPost(src).html,
    '<aside class="callout callout-warning"><p class="callout-title"><span class="ph-icon ph-warning" aria-hidden="true"></span>Warning</p><p>Back up <strong>TF1</strong>.</p>\n<ul><li>one</li><li>two</li></ul></aside>');
  const titles = { note: "说明", tip: "提示", important: "重要", warning: "注意" };
  assert.match(renderBlogPost("> [!tip]\n> 按 A。", { callouts: titles }).html, /^<aside class="callout callout-tip"><p class="callout-title"><span class="ph-icon ph-lightbulb"[^>]*><\/span>提示<\/p><p>按 A。<\/p><\/aside>$/);
  // Consecutive quoted lines are one quote; another kind, or an about page, is a plain quote.
  assert.equal(renderBlogPost("> a\n> b").html, "<blockquote><p>a b</p></blockquote>");
  assert.equal(renderBlogPost("> [!CAUTION]\n> x").html, "<blockquote><p>[!CAUTION] x</p></blockquote>");
  assert.doesNotMatch(renderMarkdown("> [!NOTE]\n> x"), /callout/);
  assert.doesNotMatch(renderBlogPost("> [!NOTE]\n> <script>x</script>").html, /<script>/);
});

test("blog callouts: Obsidian's titles and folding, and the AI kind", () => {
  const robot = '<span class="ph-icon ph-robot" aria-hidden="true"></span>';
  // `-` folds it into a <details>, closed until opened; the text after it is its title.
  assert.equal(renderBlogPost("> [!AI]- AI 做了这些（你不用管）\n> 改了 **gizlet.toml**。\n>\n> - 一\n> - 二").html,
    `<details class="callout callout-ai"><summary class="callout-title">${robot}AI 做了这些（你不用管）</summary><p>改了 <strong>gizlet.toml</strong>。</p>\n<ul><li>一</li><li>二</li></ul></details>`);
  // Folded without a title, the kind's own in the post's language, or English without one.
  const zhCN = { note: "说明", tip: "提示", important: "重要", warning: "注意", ai: "AI 做的事" };
  assert.equal(renderBlogPost("> [!ai]-\n> x", { callouts: zhCN }).html, `<details class="callout callout-ai"><summary class="callout-title">${robot}AI 做的事</summary><p>x</p></details>`);
  assert.equal(renderBlogPost("> [!AI]-\n> x").html, `<details class="callout callout-ai"><summary class="callout-title">${robot}Done by AI</summary><p>x</p></details>`);
  assert.equal(renderBlogPost("> [!AI]\n> x").html, `<aside class="callout callout-ai"><p class="callout-title">${robot}Done by AI</p><p>x</p></aside>`);
  // Any kind folds, and a title without `-` titles the callout as it was.
  assert.match(renderBlogPost("> [!Warning]- Before you flash\n> x").html, /^<details class="callout callout-warning"><summary class="callout-title"><span class="ph-icon ph-warning"[^>]*><\/span>Before you flash<\/summary>/);
  assert.equal(renderBlogPost("> [!TIP] Press [[A]], *not* B\n> x", { callouts: zhCN }).html,
    '<aside class="callout callout-tip"><p class="callout-title"><span class="ph-icon ph-lightbulb" aria-hidden="true"></span>Press <kbd class="key key-face">A</kbd>, <em>not</em> B</p><p>x</p></aside>');
  // GitHub's form is as before, byte for byte.
  assert.equal(renderBlogPost("> [!NOTE]\n> Hold **START**.").html,
    '<aside class="callout callout-note"><p class="callout-title"><span class="ph-icon ph-info" aria-hidden="true"></span>Note</p><p>Hold <strong>START</strong>.</p></aside>');
  // Another kind, or anything else after the marker, is a plain quote; about pages have no callouts.
  assert.equal(renderBlogPost("> [!CAUTION]- Careful\n> x").html, "<blockquote><p>[!CAUTION]- Careful x</p></blockquote>");
  assert.equal(renderBlogPost("> [!AI]+ Open\n> x").html, "<blockquote><p>[!AI]+ Open x</p></blockquote>");
  assert.equal(renderBlogPost("> [!AI]-Title\n> x").html, "<blockquote><p>[!AI]-Title x</p></blockquote>");
  assert.equal(renderMarkdown("> [!AI]- t\n> x"), "<blockquote><p>[!AI]- t x</p></blockquote>");
  // YOU is what a person says to an AI: titled by its text, else in the post's language.
  const chat = '<span class="ph-icon ph-chat-circle" aria-hidden="true"></span>';
  assert.equal(renderBlogPost("> [!YOU] 你对 AI 说\n> 可以，开工吧。").html,
    `<aside class="callout callout-you"><p class="callout-title">${chat}你对 AI 说</p><p>可以，开工吧。</p></aside>`);
  assert.equal(renderBlogPost("> [!you]\n> Go ahead.").html, `<aside class="callout callout-you"><p class="callout-title">${chat}You say</p><p>Go ahead.</p></aside>`);
  assert.equal(renderBlogPost("> [!YOU]\n> x", { callouts: { ...zhCN, you: "你对 AI 说" } }).html, `<aside class="callout callout-you"><p class="callout-title">${chat}你对 AI 说</p><p>x</p></aside>`);
  // A title is text: escaped, never HTML.
  assert.equal(renderBlogPost("> [!AI]- <b>bold</b> & \"q\"\n> x").html,
    `<details class="callout callout-ai"><summary class="callout-title">${robot}&#60;b&#62;bold&#60;/b&#62; &#38; &#34;q&#34;</summary><p>x</p></details>`);
  // Long runs of spaces before a title cost linear time, whatever ends the line.
  for (const rest of [" ".repeat(100_000), `${" ".repeat(100_000)} x`, `-${"  ".repeat(50_000)}!`]) {
    const started = performance.now();
    assert.match(renderBlogPost(`> [!AI]${rest}\n> x`).html, /^<(?:aside|details) class="callout callout-ai">/);
    assert.ok(performance.now() - started < 100, "linear");
  }
});

test("blog term lists: every item **term** — description, or a plain list", () => {
  assert.equal(renderBlogPost("- **Fame** — counts downloads.\n- **AI** – needs `key`.").html,
    '<dl class="terms"><div><dt>Fame</dt><dd>counts downloads.</dd></div><div><dt>AI</dt><dd>needs <code>key</code>.</dd></div></dl>');
  assert.match(renderBlogPost("- **Fame** — counts.\n- plain").html, /^<ul>/);
  assert.match(renderBlogPost("- **Only** — one").html, /^<ul>/);
  assert.match(renderBlogPost("1. **A** — x\n2. **B** — y").html, /^<ol>/);
  assert.match(renderMarkdown("- **A** — x\n- **B** — y"), /^<ul>/);
});

test("blog menu paths and button caps", () => {
  assert.equal(renderBlogPost("Open **Settings → Wi-Fi**.").html,
    '<p>Open <span class="menu-path"><strong>Settings</strong><span class="menu-sep"> → </span><strong>Wi-Fi</strong></span>.</p>');
  assert.equal(renderMarkdown("**a → b**"), "<p><strong>a → b</strong></p>");
  // A sentence with an arrow is bold text, not a path: a name with code, or longer than a label.
  assert.equal(renderBlogPost("**`DrawRectangleRounded` and shadows (130 v/card → 8 v):**").html, "<p><strong><code>DrawRectangleRounded</code> and shadows (130 v/card → 8 v):</strong></p>");
  assert.equal(renderBlogPost(`**${"a".repeat(25)} → b**`).html, `<p><strong>${"a".repeat(25)} → b</strong></p>`);
  assert.equal(renderBlogPost("**A →**").html, "<p><strong>A →</strong></p>");
  // Long runs of spaces around arrows cost linear time.
  for (const src of [`**${" ".repeat(100_000)}x → y**`, `**x${" →".repeat(50_000)} y**`]) {
    const started = performance.now();
    renderBlogPost(src);
    assert.ok(performance.now() - started < 100, "linear");
  }
  const caps = renderBlogPost("[[A]] [[L1]] [[START]] [[↑]] [[Enter]] [[F12]] [[packages]] [[<b>]] `[[A]]`").html;
  for (const kind of ["face", "shoulder", "pill", "dir", "key"]) assert.match(caps, new RegExp(`<kbd class="key key-${kind}">`), kind);
  assert.equal((caps.match(/<kbd /g) ?? []).length, 6);
  assert.match(caps, /\[\[packages\]\] \[\[&#60;b&#62;\]\] <code>\[\[A\]\]<\/code>/);
  assert.equal(renderMarkdown("[[A]]"), "<p>[[A]]</p>");
});

test("blog tables: GitHub's, aligned, escaped, scrolling in their own box", () => {
  const html = renderBlogPost("| Field | Rule |\n| :--- | ---: |\n| `id` | a \\| <b> |\n| name |").html;
  assert.equal(html, '<div class="table-wrap" tabindex="0"><table><thead><tr><th>Field</th><th class="align-right">Rule</th></tr></thead>'
    + '<tbody><tr><td><code>id</code></td><td class="align-right">a | &#60;b&#62;</td></tr><tr><td>name</td><td colspan="1"></td></tr></tbody></table></div>');
  // A short row ends in one cell spanning the rest; cells past the header's are dropped.
  assert.match(renderBlogPost("| a | b | c |\n| --- | --- | --- |\n| 1 |\n| 1 | 2 | 3 | 4 |").html, /<tbody><tr><td>1<\/td><td colspan="2"><\/td><\/tr><tr><td>1<\/td><td>2<\/td><td>3<\/td><\/tr><\/tbody>/);
  // A wide header over many short rows: the page grows with the text, not with width times rows.
  const sparse = `| ${"h | ".repeat(1000)}\n| ${"--- | ".repeat(1000)}\n${"| x |\n".repeat(1000)}`;
  assert.ok(renderBlogPost(sparse).html.length < sparse.length * 4, "linear in the input");
  // Without its delimiter row, pipes are text.
  assert.equal(renderBlogPost("a | b\nc | d").html, "<p>a | b c | d</p>");
  assert.doesNotMatch(renderMarkdown("| a |\n| --- |\n| b |"), /<table>/);
});

test("blog code blocks are labelled by their file, or else their language", () => {
  assert.equal(renderBlogPost("```toml gizlet.toml\nid = 1\n```").html, '<pre data-label="gizlet.toml"><code>id = 1</code></pre>');
  assert.equal(renderBlogPost("```sh\nls\n```").html, '<pre data-label="sh"><code>ls</code></pre>');
  assert.equal(renderBlogPost("```\nls\n```").html, "<pre><code>ls</code></pre>");
  assert.equal(renderBlogPost('```sh "><x\nls\n```').html, "<pre><code>ls</code></pre>");
  assert.equal(renderMarkdown("```toml a.toml\nx\n```"), "<pre><code>x</code></pre>");
  // Long runs of spaces in a fence's info cost linear time, whatever follows them.
  for (const info of [`${" ".repeat(100_000)}!`, `sh${" ".repeat(100_000)}!`, `${"a".repeat(32)}${" ".repeat(100_000)}${"b".repeat(81)}`]) {
    const started = performance.now();
    assert.equal(renderBlogPost(`\`\`\`${info}\nls\n\`\`\``).html, "<pre><code>ls</code></pre>");
    assert.ok(performance.now() - started < 100, "linear");
  }
});

test("blog images side by side, and posts linked alone as cards", () => {
  const two = renderBlogPost('![a](/a.webp "A")\n![b](https://x.test/b.webp)').html;
  assert.match(two, /^<div class="gallery"><figure><img src="\/a.webp" alt="a"[^>]*><figcaption>A<\/figcaption><\/figure><figure><img src="https:\/\/x.test\/b.webp" alt="b"[^>]*><\/figure><\/div>$/);
  assert.doesNotMatch(renderBlogPost("![a](/a.webp)\nText").html, /gallery/);
  const src = "See:\n\n[Install](/blog/install-it)\n\n[Elsewhere](https://gizlet.io/blog/gone)\n\n[Inline](/blog/install-it) in text.";
  assert.deepEqual(linkedPosts(src), ["install-it", "gone"]);
  const cards = new Map([["install-it", { title: "Install <it>", locale: "en", category: "users", section: "For users", icon: "game-controller" }]]);
  const html = renderBlogPost(src, { cards }).html;
  assert.match(html, /<p class="post-card"><a href="\/blog\/install-it"><span class="post-card-section"><span class="cat-chip cat-users small"[^>]*><span class="ph-icon ph-game-controller"[^>]*><\/span><\/span>For users<\/span><span class="post-card-title" lang="en">Install &#60;it&#62;<\/span>/);
  // A post that is not published, or a link in text, stays a link.
  assert.match(html, /<p><a href="https:\/\/gizlet.io\/blog\/gone" rel="nofollow noopener">Elsewhere<\/a><\/p>/);
  assert.match(html, /<p><a href="\/blog\/install-it" rel="nofollow noopener">Inline<\/a> in text.<\/p>/);
});

test("quotes nested without end render in linear time, on about pages and in posts", () => {
  for (const render of [(s: string) => renderMarkdown(s), (s: string) => renderBlogPost(s).html]) {
    const deep = render(`${">".repeat(10_000)} x`);
    assert.equal((deep.match(/<blockquote>/g) ?? []).length, 5);
    assert.match(deep, /x<\/p>/);
    assert.match(render("> > nested\n> > twice"), /^<blockquote><blockquote><p>nested twice<\/p><\/blockquote><\/blockquote>$/);
    // Unicode line and paragraph separators in a quote are its text.
    for (const separator of ["\u2028", "\u2029"]) assert.match(render(`> a\n> b${separator}c\n>${separator}d`), /^<blockquote><p>a b.c .?d<\/p><\/blockquote>$/s);
  }
});

test("a post's reading time: Chinese and Japanese by characters, other words by words, code not read", () => {
  assert.equal(readingMinutes(""), 1);
  assert.equal(readingMinutes("word ".repeat(440)), 2);
  assert.equal(readingMinutes("字".repeat(801)), 3);
  assert.equal(readingMinutes("ひらがなカタカナ".repeat(100)), 2);
  // 200 words and 200 characters: 0.91 + 0.5 minutes.
  assert.equal(readingMinutes(`${"word ".repeat(200)}${"字".repeat(200)}`), 2);
  assert.equal(readingMinutes(`Intro.\n\n\`\`\`sh\n${"code ".repeat(5000)}\n\`\`\`\n\n![${"alt ".repeat(10)}](/a.webp)\n[link](https://x.test/${"a/".repeat(100)})`), 1);
  assert.equal(readingMinutes(`![a](/a.webp "A caption") and [link](https://x.test/a) here`), 1);
  // Unmatched image and link brackets cost linear time.
  for (const src of ["![".repeat(100_000), "](".repeat(100_000), "![a](x ".repeat(25_000), `![${"a".repeat(150_000)}`, `](${"a".repeat(150_000)}`]) {
    const started = performance.now();
    readingMinutes(src);
    assert.ok(performance.now() - started < 200, "linear");
  }
});

test("a section's reading order: the map's posts in its groups' order, then the others from the oldest", () => {
  const at = (slug: string, day: number) => ({ slug, published_at: new Date(Date.UTC(2026, 11, day)).toISOString() });
  const users = [at("later-note", 9), at("handhelds", 1), at("flash-gizlet-os-r36s", 5), at("old-note", 2), at("device-sign-in", 3)];
  assert.deepEqual(readingOrder("users", users).map((p) => p.slug), ["flash-gizlet-os-r36s", "device-sign-in", "handhelds", "old-note", "later-note"]);
  assert.deepEqual(readingOrder("news", [at("b", 6), at("a", 1), at("c", 9)]).map((p) => p.slug), ["a", "b", "c"]);
  assert.deepEqual(readingOrder("agents", []), []);
});
