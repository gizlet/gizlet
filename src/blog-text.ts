/**
 * An HTML post's text, as Markdown, for those who do not run its scripts: its .md for agents, its
 * RSS item and its reading time (src/blog-page.ts). Nothing of its code comes through, only what a
 * reader would read:
 *
 * - script, style, template, noscript, svg, canvas, iframe and the like, the document's head, and form
 *   controls are dropped with all they hold;
 * - h1-h6 become headings of the same level, p, li (`- `), blockquote (`> `) and pre (a fenced code
 *   block) a block each, and any other text joins the block it is in, its white space folded;
 * - a link to https: or to this site's paths stays a link, `[text](address)`.
 *
 * A small tokenizer, not a full HTML parser: enough for text, in time linear in the post's length,
 * and it runs in the Worker and in Node's tests alike.
 */

/** Elements dropped with everything in them. */
const DROPPED = new Set([
  "head", "title", "script", "style", "template", "noscript", "svg", "math", "canvas", "iframe", "object", "embed",
  "audio", "video", "select", "textarea", "button", "datalist", "option", "optgroup", "output", "meter", "progress",
]);
/**
 * What a document's head may hold. Any other element, or text, ends a head left open, as `</head>`
 * may be left out: `<head><title>Demo</title><body><p>Text</p>` has its text in the body.
 */
const IN_HEAD = new Set(["base", "basefont", "bgsound", "link", "meta", "noscript", "script", "style", "template", "title"]);
/** Elements whose content is text up to their end tag, never tags. */
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);
/** Elements with no end tag. */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
/** Elements that end the block before them and start a new one. */
const BLOCKS = new Set([
  "p", "li", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "div", "section", "article", "header", "footer",
  "main", "nav", "aside", "figure", "figcaption", "ul", "ol", "dl", "dt", "dd", "table", "thead", "tbody", "tr", "td", "th",
  "caption", "details", "summary", "address", "hr", "br", "body", "html", "fieldset", "legend",
]);

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (whole, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Where a link may lead and still be one: https:, or this site's own paths. */
const LINKABLE = /^(?:https:\/\/|\/(?![/\\]))[^\s()<>[\]]{0,499}$/;
const HREF = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

type Token = { text: string } | { tag: string; end: boolean; attrs: string };

/** The post's text and tags in order; comments, doctypes and the text of raw elements' are told apart. */
function* tokens(html: string): Generator<Token> {
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      yield { text: html.slice(i) };
      return;
    }
    if (lt > i) yield { text: html.slice(i, lt) };
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end < 0) return;
      i = end + 3;
      continue;
    }
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const end = html.indexOf(">", lt);
      if (end < 0) return;
      i = end + 1;
      continue;
    }
    const end = html[lt + 1] === "/";
    const name = /^[a-zA-Z][a-zA-Z0-9-]*/.exec(html.slice(lt + (end ? 2 : 1), lt + (end ? 2 : 1) + 64))?.[0];
    if (!name) {
      yield { text: "<" };
      i = lt + 1;
      continue;
    }
    // The tag runs to the first `>` outside a quoted attribute value; unclosed, to the end of the post.
    let k = lt + (end ? 2 : 1) + name.length;
    const from = k;
    let quote = "";
    let afterEquals = false;
    for (; k < html.length; k++) {
      const c = html[k]!;
      if (quote) {
        if (c === quote) quote = "";
        continue;
      }
      if (c === ">") break;
      if ((c === '"' || c === "'") && afterEquals) quote = c;
      if (c === "=") afterEquals = true;
      else if (!/\s/.test(c)) afterEquals = false;
    }
    if (k >= html.length) return;
    const tag = name.toLowerCase();
    yield { tag, end, attrs: html.slice(from, k) };
    i = k + 1;
    if (!end && RAW.has(tag)) {
      // Its text runs to its end tag, whatever looks like a tag in between.
      const close = new RegExp(`</${tag}(?=[\\s/>])[^>]*>`, "gi");
      close.lastIndex = i;
      const found = close.exec(html);
      yield { text: html.slice(i, found ? found.index : html.length) };
      yield { tag, end: true, attrs: "" };
      i = found ? found.index + found[0].length : html.length;
    }
  }
}

export interface TextBlock {
  kind: "p" | "h" | "pre" | "item";
  /** A heading's level, 1-6; 0 for the others. */
  level: number;
  /** In a blockquote. */
  quote: boolean;
  text: string;
}

/** An HTML post's blocks of text, in order. */
export function htmlBlocks(html: string): TextBlock[] {
  const out: TextBlock[] = [];
  // The open elements; how many of each are open, and the open headings and pres, innermost last, so
  // no step looks through them all: a post of nothing but unclosed tags is read in linear time.
  const open: string[] = [];
  const opened = new Map<string, number>();
  const within: string[] = [];
  const isOpen = (name: string) => (opened.get(name) ?? 0) > 0;
  const outer = (name: string) => /^h[1-6]$/.test(name) || name === "pre";
  let dropped = 0;
  let current: TextBlock | null = null;
  let link: { block: TextBlock; at: number; href: string } | null = null;

  const flush = () => {
    if (current) {
      const text = current.kind === "pre" ? current.text.replace(/^\n/, "").replace(/\s+$/, "") : current.text.replace(/\s+/g, " ").trim();
      if (text) out.push({ ...current, text });
    }
    current = null;
    link = null;
  };
  /** The block that text here goes into: of the heading or pre it is in, else an item, else a paragraph. */
  const start = (): TextBlock => {
    const inner = within.at(-1);
    const kind = inner === "pre" ? "pre" : inner ? "h" : isOpen("li") ? "item" : "p";
    return { kind, level: kind === "h" ? Number(inner![1]) : 0, quote: isOpen("blockquote"), text: "" };
  };
  const add = (raw: string) => {
    if (dropped || !raw) return;
    const value = decode(raw);
    if (!current) {
      if (!value.trim() && !isOpen("pre")) return;
      current = start();
    }
    current.text += value;
  };

  /**
   * Close `tag` and the elements opened since it. Searched only when open, and everything it passes is
   * closed: each element is passed once.
   */
  const close = (tag: string) => {
    for (const closed of open.splice(open.lastIndexOf(tag))) {
      opened.set(closed, opened.get(closed)! - 1);
      if (outer(closed)) within.pop();
      if (DROPPED.has(closed)) dropped--;
    }
  };

  for (const token of tokens(html)) {
    if ("text" in token) {
      // Text right in a head left open is the body's.
      if (open.at(-1) === "head" && token.text.trim()) close("head");
      add(token.text);
      continue;
    }
    const { tag, end, attrs } = token;
    // Right in it, not in a template there.
    if (!end && open.at(-1) === "head" && !IN_HEAD.has(tag)) close("head");
    if (end) {
      // An end tag closes the elements opened since its start tag, if there is one.
      if (!isOpen(tag)) continue;
      close(tag);
      if (tag === "a" && link && current === link.block) {
        const block: TextBlock = current;
        const label = block.text.slice(link.at).replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
        if (label) block.text = `${block.text.slice(0, link.at)}[${label}](${link.href})`;
        link = null;
      }
      if (BLOCKS.has(tag)) flush();
      continue;
    }
    if (BLOCKS.has(tag)) flush();
    if (VOID.has(tag)) continue;
    open.push(tag);
    opened.set(tag, (opened.get(tag) ?? 0) + 1);
    if (outer(tag)) within.push(tag);
    if (DROPPED.has(tag)) dropped++;
    if (tag === "a" && !dropped) {
      const href = HREF.exec(attrs);
      const target = href ? decode(href[1] ?? href[2] ?? href[3] ?? "").trim() : "";
      if (LINKABLE.test(target)) {
        current ??= start();
        link = { block: current, at: current.text.length, href: target };
      }
    }
  }
  flush();
  return out;
}

/** An HTML post's text as Markdown; `first`, if any, is its first paragraph. */
export function htmlMarkdown(html: string, first = ""): string {
  const parts: string[] = first ? [first] : [];
  let previous: TextBlock | null = null;
  for (const b of htmlBlocks(html)) {
    const quote = b.quote && b.kind !== "pre" ? "> " : "";
    const line = b.kind === "h" ? `${"#".repeat(b.level)} ${b.text}` : b.kind === "item" ? `${quote}- ${b.text}` : b.kind === "pre" ? `\`\`\`\n${b.text}\n\`\`\`` : `${quote}${b.text}`;
    // A list's items are one list; anything else is a paragraph of its own.
    if (previous?.kind === "item" && b.kind === "item" && previous.quote === b.quote) parts[parts.length - 1] += `\n${line}`;
    else parts.push(line);
    previous = b;
  }
  return parts.join("\n\n");
}
