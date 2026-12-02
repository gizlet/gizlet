/**
 * A small, safe Markdown renderer for a gizlet's about pages: headings, paragraphs, lists,
 * block quotes, code, **strong**, *emphasis*, `code` and [links](https://...). Everything is
 * escaped first and no HTML passes through; gizlet links must be http(s). Headings start at h3, under
 * the page's own h2. Blog posts (`{ blog: true }`) also have same-origin links and images, from https: or this site's
 * paths, with an optional "title" that captions an image on its own line, and horizontal rules.
 * `renderBlogPost` also gives each heading an id and returns them as the post's contents.
 */
const escape = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export interface MarkdownOptions {
  blog?: boolean;
}

/** A heading of a blog post, for its contents list: `level` is the rendered h2-h6. */
export interface Heading {
  id: string;
  text: string;
  level: number;
}

/** `![alt](src "title")` once escaped: https: or this site's paths only, every part bounded. */
const IMAGE = /!\[([^[\]\n]{0,200})\]\((https:\/\/[^)\s]{1,500}|\/[^/)\s][^)\s]{0,499})(?:\s+&#34;((?:(?!&#34;)[^\n]){0,200})&#34;)?\)/g;
const ONLY_IMAGE = new RegExp(`^${IMAGE.source}$`);

/** `src`, `alt` and `title` come escaped; `title` only when the image has one. */
const img = (src: string, alt: string, title?: string) => `<img src="${src}" alt="${alt}" loading="lazy" decoding="async"${title ? ` title="${title}"` : ""}>`;

function inline(text: string, { blog = false }: MarkdownOptions = {}): string {
  const codes: string[] = [];
  // Tags made here wait as placeholders until the end, so emphasis never reaches into their
  // attributes: an underscore or asterisk in a URL stays part of it.
  const tags: string[] = [];
  const hold = (tag: string) => `\u0001${tags.push(tag) - 1}\u0001`;
  let s = escape(text.replace(/[\u0000\u0001]/g, "")).replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  // Before links, so an image can be a link's text: [![alt](https://img)](https://page).
  if (blog) s = s.replace(IMAGE, (_, alt: string, src: string, title?: string) => hold(img(src, alt, title)));
  s = s
    // Bounded, and link text cannot hold "[": every attempt stops within a few hundred characters,
    // so text full of unmatched brackets renders in linear time.
    .replace(/\[([^[\]\n]{1,200})\]\((https?:\/\/[^)\s]{1,500}|\/(?![\/\\])[^)\s\\]{0,499})\)/g, (match: string, label: string, href: string) =>
      href.startsWith("/") && !blog ? match : `${hold(`<a href="${href}" rel="nofollow noopener">`)}${label}${hold("</a>")}`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>");
  return s.replace(/\u0001(\d+)\u0001/g, (_, i: string) => tags[Number(i)]!).replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${codes[Number(i)]}</code>`);
}

/** An image alone in its paragraph: a figure, captioned by its title. */
function figure(para: string): string | null {
  const m = ONLY_IMAGE.exec(escape(para.replace(/[\u0000\u0001]/g, "")));
  if (!m) return null;
  const [, alt, src, title] = m;
  return `<figure>${img(src!, alt!)}${title ? `<figcaption>${inline(title.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))))}</figcaption>` : ""}</figure>`;
}

/** Ids the page around a post already uses: the layout's, and its contents list's (views/post.js). */
const RESERVED = new Set(["main", "message", "i18n", "community-i18n", "blog-toc-title"]);

/** Text of rendered inline markup. */
const plain = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

function render(src: string, options: MarkdownOptions, headings?: Heading[]): string {
  const span = (text: string) => inline(text, options);
  const used = new Set(RESERVED);
  /** The next number to try for each heading's anchor, so repeated headings never search from 2 again. */
  const next = new Map<string, number>();
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => {
    if (para.length) {
      const text = para.join(" ");
      out.push((options.blog && figure(text)) || `<p>${span(text)}</p>`);
    }
    para = [];
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${span(i)}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^```/.test(lines[i]!)) code.push(lines[i]!);
      out.push(`<pre><code>${escape(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (options.blog && /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      out.push("<hr>");
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      const level = Math.min(6, h[1]!.length + 1);
      const label = h[2]!;
      const anchor = options.blog ? / \{#([a-z][a-z0-9-]{0,63})\}$/.exec(label) : null;
      const content = span(anchor ? label.slice(0, anchor.index) : label);
      if (!headings) {
        out.push(`<h${level}>${content}</h${level}>`);
        continue;
      }
      // Letters and digits of any script, so headings in Chinese or Japanese keep readable anchors.
      const text = plain(content).trim();
      const base = anchor?.[1] || text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 64).replace(/-+$/, "") || "section";
      let id = base;
      if (used.has(id)) {
        let n = next.get(base) ?? 2;
        while (used.has(`${base}-${n}`)) n++;
        id = `${base}-${n}`;
        next.set(base, n + 1);
      }
      used.add(id);
      headings.push({ id, text, level });
      out.push(`<h${level} id="${escape(id)}">${content}</h${level}>`);
      continue;
    }
    const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (item) {
      const tag = item[1] ? "ul" : "ol";
      if (para.length || (list && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      list.items.push(item[3]!);
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      out.push(`<blockquote><p>${span(quote[1]!)}</p></blockquote>`);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    // A wrapped list item continues on an indented line.
    if (list && /^\s+\S/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (list) flush();
    para.push(line.trim());
  }
  flush();
  return out.join("\n");
}

export function renderMarkdown(src: string, options: MarkdownOptions = {}): string {
  return render(src, options);
}

/** A blog post: its HTML, with an id on each heading, and its headings in order. */
export function renderBlogPost(src: string): { html: string; headings: Heading[] } {
  const headings: Heading[] = [];
  return { html: render(src, { blog: true }, headings), headings };
}
