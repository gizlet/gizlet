/**
 * A small, safe Markdown renderer for a gizlet's about pages: headings, paragraphs, lists,
 * block quotes, code, **strong**, *emphasis*, `code` and [links](https://...). Everything is
 * escaped first and no HTML passes through; gizlet links must be http(s). Headings start at h3, under
 * the page's own h2. Blog posts (`{ blog: true }`) also have same-origin links and images, from https: or this site's
 * paths, with an optional "title" that captions an image on its own line, and horizontal rules; and
 * blocks that stay plain Markdown for agents but read better on the page:
 *
 * - callouts, GitHub's `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]` and `[!WARNING]`, `[!YOU]` for what a person says to an
 *   AI (a prompt a reader can send), and `[!AI]` for what an AI
 *   did, titled in the post's language; as in Obsidian, text after the kind is the title instead, and a
 *   `-` right after the kind folds the callout, closed until a reader opens it, with no script:
 *   `> [!AI]- What the AI did`;
 * - steps: an ordered list (site.css numbers it);
 * - term lists: a list whose every item starts `**term** — `;
 * - menu paths: bold text with `→` between the names, as on screen;
 * - button caps: `[[A]]`, `[[L1]]`, `[[START]]`, `[[↑]]`, `[[Enter]]`, from a fixed list (KEYS);
 * - tables, GitHub's, with `:---:` alignment;
 * - a code block's label: ```` ```toml gizlet.toml ````, its file name or else its language;
 * - images side by side: two to four images on consecutive lines of one paragraph;
 * - link cards: a link to another post alone in its paragraph, when `cards` has that post;
 * - live blocks: ```` ```html live ```` at the post's top level, its HTML and scripts run in a sandboxed
 *   frame (public/static/app/frames.js), when `frames` says where; else, as in the .md and RSS, code.
 *
 * `renderBlogPost` also gives each heading an id and returns them as the post's contents.
 */
import { frameHtml, isLiveFence } from "../public/static/app/frames.js";

const escape = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export type CalloutKind = "note" | "tip" | "important" | "warning" | "ai" | "you";

/** Another published post, as a link card shows it: its title, its section and that section's name and icon. */
export interface PostCard {
  title: string;
  locale: string;
  category: string;
  section: string;
  icon: string;
}

export interface MarkdownOptions {
  blog?: boolean;
  /** A blog post's callout titles, in its language; English without. */
  callouts?: Record<CalloutKind, string>;
  /** The posts a link alone in its paragraph may show as a card, by address; plain links without. */
  cards?: ReadonlyMap<string, PostCard>;
  /**
   * Where a post's live blocks run: `src` gives the address of its block `n`, from 1, and `title` names
   * the frames; `preview` marks each with its number for the editor, which sends it the block. Code without.
   */
  frames?: { src: (n: number) => string; title: string; preview?: boolean };
}

const CALLOUTS: Record<CalloutKind, string> = { note: "Note", tip: "Tip", important: "Important", warning: "Warning", ai: "Done by AI", you: "You say" };
const CALLOUT_ICONS: Record<CalloutKind, string> = { note: "info", tip: "lightbulb", important: "push-pin", warning: "warning", ai: "robot", you: "chat-circle" };
/**
 * A callout's first line, trimmed: `[!KIND]`, then `-` to fold it, then its title after a space. The
 * space and the title's first character never overlap, so a long run of spaces is read once.
 */
const CALLOUT = /^\[!(note|tip|important|warning|ai|you)\](-?)(?:\s+(\S[\s\S]*))?$/i;

/** A handheld's buttons and a keyboard's keys, as `[[name]]` writes them, and how each is drawn. */
const KEYS: [RegExp, string][] = [
  [/^[ABXY]$/, "face"],
  [/^[LR][123]$/, "shoulder"],
  [/^(?:START|SELECT|HOME|FN|MENU)$/, "pill"],
  [/^[↑↓←→]$/, "dir"],
  [/^(?:Enter|Return|Esc|Space|Tab|Backspace|Delete|Shift|Ctrl|Alt|Cmd|Option|⌘|⌥|F(?:[1-9]|1[0-2])|[A-Z0-9])$/, "key"],
];
const keyCap = (name: string) => {
  const kind = KEYS.find(([re]) => re.test(name))?.[1];
  return kind ? `<kbd class="key key-${kind}">${name}</kbd>` : null;
};

/** A link to a post alone in its paragraph: on this site's path, or at gizlet.io. */
const CARD = /^\[([^[\]\n]{1,200})\]\((?:https:\/\/gizlet\.io)?\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)\)$/;

/** The posts a text links to on lines of their own, which may show as cards: for its caller to look up. */
export function linkedPosts(src: string): string[] {
  const slugs = src.split(/\r?\n/).map((line) => CARD.exec(line.trim())?.[2]).filter((slug): slug is string => !!slug);
  return [...new Set(slugs)].slice(0, 50);
}

/** The longest name a menu path's step may have, as escaped text: longer, it is a sentence. */
const MENU_NAME_MAX = 24;

/** A term list's item: `**term** — description`. */
const TERM = /^\*\*([^*]+)\*\*\s+[—–]\s+(\S.*)$/;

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
  if (blog) {
    // Before menu paths, so a cap's arrow is not a path's.
    s = s.replace(/\[\[([^[\]\n]{1,12})\]\]/g, (match: string, name: string) => {
      const cap = keyCap(name);
      return cap ? hold(cap) : match;
    });
    // Before links, so an image can be a link's text: [![alt](https://img)](https://page).
    s = s.replace(IMAGE, (_, alt: string, src: string, title?: string) => hold(img(src, alt, title)));
  }
  s = s
    // Bounded, and link text cannot hold "[": every attempt stops within a few hundred characters,
    // so text full of unmatched brackets renders in linear time.
    .replace(/\[([^[\]\n]{1,200})\]\((https?:\/\/[^)\s]{1,500}|\/(?![\/\\])[^)\s\\]{0,499})\)/g, (match: string, label: string, href: string) =>
      href.startsWith("/") && !blog ? match : `${hold(`<a href="${href}" rel="nofollow noopener">`)}${label}${hold("</a>")}`)
    .replace(/\*\*([^*]+)\*\*/g, (_, bold: string) => {
      // A menu path: each name its own, the arrows between them kept for readers without the styles.
      // Not one holding a link, whose tags splitting would tear apart.
      const linked = /\u0001(\d+)\u0001/.test(bold) && [...bold.matchAll(/\u0001(\d+)\u0001/g)].some(([, i]) => tags[Number(i)]!.startsWith("<a"));
      // Short names on screen, no code: not a sentence that happens to hold an arrow. Split on the arrow
      // and trimmed, so a long run of spaces is read once.
      const names = blog && !linked && bold.includes("→") ? bold.split("→").map((name) => name.trim()) : [];
      if (names.length < 2 || names.some((name) => !name || name.length > MENU_NAME_MAX || name.includes("\u0000"))) return `<strong>${bold}</strong>`;
      return `${hold('<span class="menu-path">')}${names.map((name) => `<strong>${name.trim()}</strong>`).join(hold('<span class="menu-sep"> → </span>'))}${hold("</span>")}`;
    })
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

/**
 * A blog paragraph that is more than text: one image is a figure, two to four on lines of their own
 * sit side by side, and a link to a post alone is that post's card. Null for text.
 */
function paragraph(lines: string[], options: MarkdownOptions): string | null {
  if (!options.blog) return null;
  if (lines.length === 1) {
    const card = CARD.exec(lines[0]!);
    const post = card && options.cards?.get(card[2]!);
    if (post) {
      return `<p class="post-card"><a href="/blog/${card[2]}"><span class="post-card-section"><span class="cat-chip cat-${escape(post.category)} small" aria-hidden="true">${icon(escape(post.icon))}</span>${escape(post.section)}</span>`
        + `<span class="post-card-title" lang="${escape(post.locale)}">${escape(post.title)}</span>${icon("arrow-right")}</a></p>`;
    }
  }
  if (lines.length >= 2 && lines.length <= 4) {
    const figures = lines.map(figure);
    if (figures.every(Boolean)) return `<div class="gallery">${figures.join("")}</div>`;
  }
  return figure(lines.join(" "));
}

/** Ids the page around a post already uses: the layout's, and its contents list's and Keep reading's (views/post.js). */
const RESERVED = new Set(["main", "message", "i18n", "community-i18n", "blog-toc-title", "blog-next-title"]);

/** Text of rendered inline markup. */
const plain = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

/** A table row's cells: outer pipes dropped, split at pipes that are not escaped (`\|`). */
const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
/** A table's second row: a cell of at least three dashes for each column, colons for alignment. */
const isDelimiter = (line: string | undefined) => !!line && line.includes("|") && cells(line).every((cell) => /^:?-{3,}:?$/.test(cell));
const alignOf = (cell: string) => (cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "");

/**
 * ```` ```lang file ````: a code block's label, its file name or else its language. Matched against the
 * fence's info trimmed, so no two runs of spaces can share the same text and backtracking stays linear.
 */
const FENCE_INFO = /^([A-Za-z0-9_+#.-]{1,32})(?:[ \t]+([A-Za-z0-9_./+#@-]{1,80}))?$/;
const fenceInfo = (line: string) => {
  const info = line.slice(3).trim();
  return info.length <= 120 ? FENCE_INFO.exec(info) : null;
};

const icon = (name: string) => `<span class="ph-icon ph-${name}" aria-hidden="true"></span>`;

/** How deep quotes nest; deeper, the rest is the innermost quote's text, so no text recurses without end. */
const QUOTE_DEPTH = 4;

function render(src: string, options: MarkdownOptions, headings?: Heading[], depth = 0): string {
  const span = (text: string) => inline(text, options);
  const used = new Set(RESERVED);
  /** The next number to try for each heading's anchor, so repeated headings never search from 2 again. */
  const next = new Map<string, number>();
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  let live = 0;
  const flush = () => {
    if (para.length) out.push(paragraph(para, options) ?? `<p>${span(para.join(" "))}</p>`);
    para = [];
    if (list) {
      const terms = options.blog && list.tag === "ul" && list.items.length >= 2 ? list.items.map((item) => TERM.exec(item)) : [];
      out.push(terms.length && terms.every(Boolean)
        ? `<dl class="terms">${terms.map((m) => `<div><dt>${span(m![1]!)}</dt><dd>${span(m![2]!)}</dd></div>`).join("")}</dl>`
        : `<${list.tag}>${list.items.map((i) => `<li>${span(i)}</li>`).join("")}</${list.tag}>`);
    }
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      flush();
      // Numbered as frames.js liveBlocks numbers them: at the top level only.
      const frames = options.blog && depth === 0 && isLiveFence(line) ? options.frames : undefined;
      if (frames) {
        while (++i < lines.length && !/^```/.test(lines[i]!));
        live++;
        out.push(frameHtml(frames.src(live), frames.title, frames.preview ? live : 0));
        continue;
      }
      const info = options.blog ? fenceInfo(line) : null;
      const label = info?.[2] ?? info?.[1];
      const code: string[] = [];
      while (++i < lines.length && !/^```/.test(lines[i]!)) code.push(lines[i]!);
      out.push(`<pre${label ? ` data-label="${escape(label)}"` : ""}><code>${escape(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (options.blog && line.includes("|") && isDelimiter(lines[i + 1])) {
      flush();
      const head = cells(line);
      const aligns = cells(lines[++i]!).map(alignOf);
      const rows: string[][] = [];
      while (i + 1 < lines.length && lines[i + 1]!.includes("|") && lines[i + 1]!.trim()) rows.push(cells(lines[++i]!));
      const cell = (tag: string, text: string, c: number) => `<${tag}${aligns[c] ? ` class="align-${aligns[c]}"` : ""}>${span(text)}</${tag}>`;
      // A short row ends in one cell spanning the rest, so the page grows with the text, not with the
      // table's width times its rows; cells past the header's are dropped.
      const row = (r: string[]) => {
        const shown = r.slice(0, head.length);
        const missing = head.length - shown.length;
        return `<tr>${shown.map((text, c) => cell("td", text, c)).join("")}${missing ? `<td colspan="${missing}"></td>` : ""}</tr>`;
      };
      out.push(`<div class="table-wrap" tabindex="0"><table><thead><tr>${head.map((h, c) => cell("th", h, c)).join("")}</tr></thead>`
        + `<tbody>${rows.map(row).join("")}</tbody></table></div>`);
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
    if (line.startsWith(">")) {
      flush();
      // Consecutive quoted lines are one quote, its blank lines between paragraphs. Any character may
      // follow the marker, a Unicode line separator too.
      const unquote = (text: string) => text.replace(/^>[^\S\n]?/, "");
      const inner = [unquote(line)];
      while (i + 1 < lines.length && lines[i + 1]!.startsWith(">")) inner.push(unquote(lines[++i]!));
      const callout = options.blog ? CALLOUT.exec(inner[0]!.trim()) : null;
      const quoted = callout ? inner.slice(1) : inner;
      const body = depth < QUOTE_DEPTH ? render(quoted.join("\n"), options, undefined, depth + 1) : `<p>${span(quoted.join(" "))}</p>`;
      if (!callout) {
        out.push(`<blockquote>${body}</blockquote>`);
        continue;
      }
      const kind = callout[1]!.toLowerCase() as CalloutKind;
      const [, , folded, own] = callout;
      const title = `${icon(CALLOUT_ICONS[kind])}${own ? span(own) : escape((options.callouts ?? CALLOUTS)[kind])}`;
      // Folded, a <details>: the browser opens and closes it, so it needs no script.
      out.push(folded
        ? `<details class="callout callout-${kind}"><summary class="callout-title">${title}</summary>${body}</details>`
        : `<aside class="callout callout-${kind}"><p class="callout-title">${title}</p>${body}</aside>`);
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
export function renderBlogPost(src: string, options: Omit<MarkdownOptions, "blog"> = {}): { html: string; headings: Heading[] } {
  const headings: Heading[] = [];
  return { html: render(src, { ...options, blog: true }, headings), headings };
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/**
 * Minutes to read a post's Markdown, at least 1: Chinese and Japanese at 400 characters a minute,
 * other words at 220; code blocks, images and link addresses are not read.
 */
export function readingMinutes(src: string): number {
  // Bounded, and no part runs past the next bracket, so text full of unmatched ones is read in linear time.
  const text = src.replace(/^```[^\n]*\n[\s\S]*?(?:^```[^\n]*$|(?![\s\S]))/gm, " ").replace(/!\[[^[\]\n]{0,200}\]\([^()[\]\s]{0,500}(?:\s[^()[\]\n]{0,200})?\)/g, " ").replace(/\]\([^()[\]\s]{0,500}\)/g, "]");
  const characters = text.match(CJK)?.length ?? 0;
  const words = text.replace(CJK, " ").match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  return Math.max(1, Math.ceil(characters / 400 + words / 220));
}
