/**
 * A small, safe Markdown renderer for a gizlet's about pages: headings, paragraphs, lists,
 * block quotes, code, **strong**, *emphasis*, `code` and [links](https://...). Everything is
 * escaped first and no HTML passes through; links must be http(s). Headings start at h3, under
 * the page's own h2. Blog posts (`{ blog: true }`) also have images, from https: or this site's
 * paths, and horizontal rules.
 */
const escape = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export interface MarkdownOptions {
  blog?: boolean;
}

function inline(text: string, { blog = false }: MarkdownOptions = {}): string {
  const codes: string[] = [];
  // Tags made here wait as placeholders until the end, so emphasis never reaches into their
  // attributes: an underscore or asterisk in a URL stays part of it.
  const tags: string[] = [];
  const hold = (tag: string) => `\u0001${tags.push(tag) - 1}\u0001`;
  let s = escape(text.replace(/[\u0000\u0001]/g, "")).replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  // Before links, so an image can be a link's text: [![alt](https://img)](https://page).
  if (blog) s = s.replace(/!\[([^[\]\n]{0,200})\]\((https:\/\/[^)\s]{1,500}|\/[^/)\s][^)\s]{0,499})\)/g, (_, alt: string, src: string) => hold(`<img src="${src}" alt="${alt}" loading="lazy">`));
  s = s
    // Bounded, and link text cannot hold "[": every attempt stops within a few hundred characters,
    // so text full of unmatched brackets renders in linear time.
    .replace(/\[([^[\]\n]{1,200})\]\((https?:\/\/[^)\s]{1,500})\)/g, (_, label: string, href: string) => `${hold(`<a href="${href}" rel="nofollow noopener">`)}${label}${hold("</a>")}`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>");
  return s.replace(/\u0001(\d+)\u0001/g, (_, i: string) => tags[Number(i)]!).replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${codes[Number(i)]}</code>`);
}

export function renderMarkdown(src: string, options: MarkdownOptions = {}): string {
  const span = (text: string) => inline(text, options);
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => {
    if (para.length) out.push(`<p>${span(para.join(" "))}</p>`);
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
      out.push(`<h${level}>${span(h[2]!)}</h${level}>`);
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
