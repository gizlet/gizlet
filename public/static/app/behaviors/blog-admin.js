// The account page's Blog editor tab (views/account.js), on /api/v1/me/blog (src/api.ts).
// Posts are saved as drafts; publishing and withdrawing change what readers see at once, as pinning
// posts to the overview and ordering them does. Only one load or write runs at a time, with the
// editor and the lists inert meanwhile, so no answer overwrites newer edits.
import { fmt } from "../auth.js";
import { router } from "../nav.js";
import { busy, caller, el, say, strings } from "../staff.js";
import { selectTab } from "../tabs.js";
import { plural } from "../text.js";
import { frameHtml, liveBlocks, PREVIEW_FRAME } from "../frames.js";

const STATE_PILL = { draft: "wait", published: "ok", changed: "warn" };

/** As src/blog.ts allows. */
const FEATURED_MAX = 12;

/** As src/blog-images.ts takes them. */
const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(?:png|jpeg|webp|avif|gif)$/;
/**
 * A line break as text, made when the script runs. Minifying writes a "\n" string (or one esbuild can
 * work out, like String.fromCharCode(10)) as a template literal holding a real break, which
 * scripts/minify.ts then folds into a space like the views' markup.
 */
const NL = JSON.parse('"\\n"');

/** An address from a title: Latin letters and digits, the rest as hyphens. */
const slugOf = (title) =>
  title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");

export async function mount(root, signal) {
  if (!root.querySelector("#blog-admin")) return;
  const lang = document.documentElement.lang;
  const { blog } = await strings();
  if (signal.aborted) return;
  const t = blog.js;
  const when = (iso) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const api = caller(t);

  // --- Posts -------------------------------------------------------------------------------------

  const list = root.querySelector("#blog-posts");
  const none = root.querySelector("#blog-none");
  const pinList = root.querySelector("#blog-pins");
  const pinsNone = root.querySelector("#blog-pins-none");
  const editor = root.querySelector("#blog-editor");
  const f = editor.elements;
  const state = root.querySelector("#blog-state");
  const view = root.querySelector("#blog-view");
  const problem = root.querySelector("#blog-problem");
  const slugHint = root.querySelector("#blog-slug-hint");
  const publish = root.querySelector("#blog-publish");
  const withdraw = root.querySelector("#blog-withdraw");
  const remove = root.querySelector("#blog-delete");
  const write = root.querySelector("#blog-write");
  const show = root.querySelector("#blog-show");
  const preview = root.querySelector("#blog-preview");
  const newPost = root.querySelector("#blog-new");
  const imageButton = root.querySelector("#blog-image");
  const imageFile = root.querySelector("#blog-image-file");
  const syntax = root.querySelector(".blog-syntax");

  let posts = [];
  /** The ids of the posts pinned to the overview, in their order. */
  let featured = [];
  /** The post open in the editor: its JSON, `{}` for a new one, or null when closed. */
  let current = null;
  let copies = {};
  let edition = lang;
  let source = lang;
  let dirty = false;
  /** A new post's address follows its title until edited by hand. */
  let slugByHand = false;
  /** Edits so far, to tell whether the fields changed while a save was out. */
  let edits = 0;

  /**
   * One load or write at a time. Meanwhile the editor and the post list are inert, so nothing can be
   * typed or opened that its answer would then overwrite.
   */
  let working = false;
  async function exclusive(button, action) {
    if (working) return;
    working = true;
    editor.inert = list.inert = pinList.inert = true;
    newPost.disabled = true;
    try {
      await busy(button, action);
    } finally {
      working = false;
      editor.inert = list.inert = pinList.inert = false;
      newPost.disabled = false;
      refresh();
      if (document.activeElement === document.body && button.isConnected && !button.closest("[hidden]")) button.focus({ preventScroll: true });
    }
  }

  const readCopy = () => ({ title: f.title.value, summary: f.summary.value, body: f.body.value });
  /** The post's format, shared by its languages: Markdown, or HTML that runs in a sandboxed frame. */
  const isHtml = () => f.format.value === "html";
  /** Markdown's formatting help is no help with HTML. */
  const showFormat = () => {
    syntax.hidden = isHtml();
  };
  const hasText = (copy) => copy && Object.values(copy).some((value) => value.trim());

  function showCopy(locale) {
    edition = f.edition.value = locale;
    f.edition.dispatchEvent(new Event("change"));
    for (const field of ["title", "summary", "body"]) {
      f[field].value = copies[locale]?.[field] ?? "";
      f[field].lang = locale;
    }
    showWrite();
  }

  function fields() {
    copies[edition] = readCopy();
    const translations = Object.fromEntries(Object.entries(copies).filter(([locale, copy]) => locale !== source && hasText(copy)));
    return {
      ...copies[source], slug: f.slug.value.trim().toLowerCase(), source_locale: source, translations,
      // None chosen yet: a new post is refused (no_category); a saved one keeps its section.
      category: f.category.value || undefined, format: f.format.value || "markdown", tags: f.tags.value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean),
    };
  }

  const where = (p) => `${blog.sections[p.category]?.name ?? p.category} · /blog/${p.published_slug ?? p.slug}`;

  function helpfulStat(p) {
    const n = p.helpful_count ?? 0;
    const text = plural(lang, blog.post.helpfulCount, n);
    return el(
      "span",
      { class: `blog-row-helpful${n ? " has-votes" : ""}`, "data-helpful-count": n },
      el("span", { class: "ph-icon ph-thumbs-up", "aria-hidden": "true" }),
      text,
    );
  }

  function row(p) {
    const pinned = featured.includes(p.id);
    return el(
      "li",
      { class: "blog-row", "data-id": p.id },
      el("div", { class: "blog-row-txt" }, el("b", {}, p.title), el("small", {}, `${where(p)} · ${fmt(t.edited, { date: when(p.updated_at) })} · `, helpfulStat(p))),
      el("span", { class: `pill ${STATE_PILL[p.state]}` }, t.states[p.state]),
      el(
        "span",
        { class: "blog-row-acts" },
        // A draft has nothing for readers to see yet; a pinned one can be unpinned from the list above.
        p.state !== "draft" && !pinned && el("button", { type: "button", class: "secondary small blog-pin", onclick: (e) => pin([...featured, p.id], e.currentTarget, t.pinned) }, t.pin),
        el("button", { type: "button", class: "secondary small", onclick: (e) => open(p.id, e.currentTarget) }, t.edit),
      ),
    );
  }

  /** A pinned post, with buttons to move it and to unpin it. */
  function pinRow(id, i) {
    const p = posts.find((x) => x.id === id);
    if (!p) return null;
    const move = (by) => (e) => {
      const order = [...featured];
      [order[i], order[i + by]] = [order[i + by], order[i]];
      pin(order, e.currentTarget, t.moved);
    };
    return el(
      "li",
      { class: "blog-row", "data-id": p.id },
      el("div", { class: "blog-row-txt" }, el("b", {}, p.title), el("small", {}, p.state === "draft" ? `${where(p)} · ${t.notShown}` : where(p))),
      el(
        "span",
        { class: "blog-row-acts" },
        el("button", { type: "button", class: "secondary small blog-move", "aria-label": fmt(t.moveUp, { title: p.title }), disabled: i === 0, onclick: move(-1) }, "↑"),
        el("button", { type: "button", class: "secondary small blog-move", "aria-label": fmt(t.moveDown, { title: p.title }), disabled: i === featured.length - 1, onclick: move(1) }, "↓"),
        el("button", { type: "button", class: "secondary small", onclick: (e) => pin(featured.filter((x) => x !== id), e.currentTarget, t.unpinned) }, t.unpin),
      ),
    );
  }

  function renderList() {
    list.replaceChildren(...posts.map(row));
    list.hidden = !posts.length;
    none.hidden = posts.length > 0;
    const pins = featured.map(pinRow).filter(Boolean);
    pinList.replaceChildren(...pins);
    pinList.hidden = !pins.length;
    pinsNone.hidden = pins.length > 0;
  }

  async function loadPosts() {
    ({ posts, featured } = await api("GET", "/api/v1/me/blog/posts"));
    renderList();
  }

  /** Pin these posts to the overview, in this order; readers see the change at once. */
  function pin(order, button, done) {
    if (order.length > FEATURED_MAX) return say(fmt(t.pinsFull, { max: FEATURED_MAX }));
    return exclusive(button, async () => {
      ({ featured } = await api("PUT", "/api/v1/me/blog/featured", { featured: order }));
      renderList();
      say(done);
    });
  }

  function keep(p) {
    const { body, translations, ...summary } = p;
    posts = [summary, ...posts.filter((x) => x.id !== p.id)];
    renderList();
  }

  function setProblem(err) {
    for (const input of editor.querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
    problem.textContent = err?.message ?? "";
    let field = err?.field;
    if (field?.startsWith("translations.")) {
      const [, locale, name] = field.split(".");
      showCopy(locale);
      field = name;
    } else if (["title", "summary", "body"].includes(field)) showCopy(source);
    if (field === "category") {
      root.querySelector("#blog-categories").setAttribute("aria-invalid", "true");
      f.category[0].focus();
      return;
    }
    const input = field && f[field];
    if (input) {
      input.setAttribute("aria-invalid", "true");
      if (input === f.body) showWrite();
      input.focus();
    }
  }

  function refresh() {
    const s = current?.state ?? "draft";
    state.className = `pill ${STATE_PILL[s]}`;
    state.textContent = t.states[s];
    view.hidden = !current?.url;
    // A post without a published copy has no link: not the one an earlier post left.
    if (current?.url) view.href = current.url;
    else view.removeAttribute("href");
    publish.textContent = s === "draft" ? t.publish : t.publishUpdate;
    publish.disabled = s === "published" && !dirty;
    withdraw.hidden = s === "draft";
    remove.hidden = !current?.id;
    slugHint.textContent = fmt(t.slugHint, { slug: f.slug.value.trim().toLowerCase() || "…" });
  }

  const discard = () => !dirty || confirm(t.discard);

  async function open(id, button) {
    if (working || !discard()) return;
    let opened = false;
    await exclusive(button, async () => {
      const p = id ? await api("GET", `/api/v1/me/blog/posts/${id}`) : {};
      current = p;
      source = f.source_locale.value = p.source_locale ?? lang;
      f.source_locale.dispatchEvent(new Event("change"));
      copies = { ...p.translations, [source]: { title: p.title ?? "", summary: p.summary ?? "", body: p.body ?? "" } };
      showCopy(source);
      f.slug.value = p.slug ?? "";
      // A new post has no section until one is chosen.
      for (const choice of f.category) choice.checked = choice.value === p.category;
      for (const choice of f.format) choice.checked = choice.value === (p.format ?? "markdown");
      showFormat();
      f.tags.value = (p.tags ?? []).join(", ");
      slugByHand = Boolean(p.id);
      dirty = false;
      setProblem(null);
      showWrite();
      editor.hidden = false;
      opened = true;
    });
    if (!opened) return;
    editor.scrollIntoView({ block: "start", behavior: "smooth" });
    f.title.focus({ preventScroll: true });
  }

  function close() {
    if (!discard()) return;
    current = null;
    dirty = false;
    stopPreview();
    editor.hidden = true;
  }

  editor.addEventListener("input", (e) => {
    if (e.target === f.edition || e.target === f.source_locale) return;
    // Changing the format changes no text: the post is read the other way from then on.
    if (e.target.name === "format") showFormat();
    if (e.target === f.slug) slugByHand = true;
    if (e.target === f.title && edition === source && !slugByHand) f.slug.value = slugOf(f.title.value);
    edits++;
    dirty = true;
    refresh();
  }, { signal });

  f.edition.addEventListener("change", () => {
    if (edition === f.edition.value) return;
    copies[edition] = readCopy();
    setProblem(null);
    showCopy(f.edition.value);
  }, { signal });

  f.source_locale.addEventListener("change", () => {
    if (source === f.source_locale.value) return;
    copies[edition] = readCopy();
    const next = f.source_locale.value;
    if (!hasText(copies[next])) {
      copies[next] = copies[source];
      delete copies[source];
    }
    source = next;
    setProblem(null);
    showCopy(next);
    dirty = true;
    edits++;
    refresh();
  }, { signal });

  async function save() {
    const sent = edits;
    try {
      const p = current?.id ? await api("PUT", `/api/v1/me/blog/posts/${current.id}`, { ...fields(), revision: current.revision }) : await api("POST", "/api/v1/me/blog/posts", fields());
      current = p;
      dirty = edits !== sent;
      slugByHand = true;
      setProblem(null);
      keep(p);
      refresh();
      return p;
    } catch (err) {
      setProblem(err);
      throw err;
    }
  }

  editor.addEventListener("submit", (e) => {
    e.preventDefault();
    exclusive(editor.querySelector('button[type="submit"]'), async () => {
      await save();
      say(t.saved);
    });
  }, { signal });

  publish.addEventListener("click", () =>
    exclusive(publish, async () => {
      if (dirty || !current?.id) await save();
      current = await api("POST", `/api/v1/me/blog/posts/${current.id}/publish`, { revision: current.revision });
      keep(current);
      say(fmt(t.publishedNow, { url: current.url }));
    }), { signal });

  withdraw.addEventListener("click", () => {
    if (!confirm(fmt(t.confirmWithdraw, { title: current.title }))) return;
    exclusive(withdraw, async () => {
      // Readers' copy changed; the fields are still the revision they were opened at, which later saves name.
      current = { ...(await api("POST", `/api/v1/me/blog/posts/${current.id}/withdraw`, {})), revision: current.revision };
      keep(current);
      say(t.withdrawn);
    });
  }, { signal });

  remove.addEventListener("click", () => {
    if (!confirm(fmt(t.confirmDelete, { title: current.title }))) return;
    exclusive(remove, async () => {
      await api("DELETE", `/api/v1/me/blog/posts/${current.id}`);
      posts = posts.filter((p) => p.id !== current.id);
      // Its pin goes with it (src/blog.ts).
      featured = featured.filter((id) => id !== current.id);
      renderList();
      current = null;
      dirty = false;
      stopPreview();
      editor.hidden = true;
      say(t.deleted);
    });
  }, { signal });

  root.querySelector("#blog-close").addEventListener("click", close, { signal });
  newPost.addEventListener("click", () => open(null, newPost), { signal });

  // Write and Preview (tabs.js): the preview is the server's rendering, exactly as readers will see it,
  // so its tab waits for it. HTML, and a Markdown post's live blocks, run as readers' do, in a sandboxed
  // frame (frames.js): a fresh /blog-frame/preview each time, sent its HTML once it has loaded.
  // A preview's frames are taken down as soon as it is no longer shown (back to Write, another post or
  // language, the editor closed), so nothing a post's scripts started, sound or timers, keeps running.
  const stopPreview = () => preview.replaceChildren();
  const showWrite = () => {
    stopPreview();
    selectTab(write);
  };
  write.addEventListener("tabselect", stopPreview, { signal });
  /** Send `source` to a preview frame when it has loaded; it writes it into itself (/static/blog-frame.js). */
  const fill = (frame, source) =>
    frame.addEventListener("load", () => frame.contentWindow?.postMessage({ type: "gizlet:preview", lang: edition, body: source }, "*"), { once: true, signal });
  show.addEventListener("tabselect", (e) => {
    e.preventDefault();
    exclusive(show, async () => {
      const body = f.body.value;
      if (!body.trim()) preview.replaceChildren(el("p", { class: "note" }, t.previewEmpty));
      else if (isHtml()) {
        preview.innerHTML = frameHtml(PREVIEW_FRAME, f.title.value || t.preview);
        fill(preview.querySelector("iframe"), body);
      } else {
        // In the edition's language: its callouts' titles, and the posts it links to as cards.
        const { html } = await api("POST", "/api/v1/me/blog/preview", { body, locale: edition });
        // The server escapes everything and lets no HTML through (src/markdown.ts); live blocks are
        // preview frames, numbered as liveBlocks numbers them.
        preview.innerHTML = html;
        const blocks = liveBlocks(body);
        for (const frame of preview.querySelectorAll("iframe[data-live]")) fill(frame, blocks[Number(frame.dataset.live) - 1] ?? "");
      }
      preview.style.minHeight = `${f.body.offsetHeight}px`;
      selectTab(show);
    });
  }, { signal });

  addEventListener("beforeunload", (e) => {
    if (dirty) e.preventDefault();
  }, { signal });

  // Images: chosen, pasted or dropped into the post, uploaded (src/blog-images.ts) and written into
  // the Markdown where the cursor was, each on its own line, so readers see it as a figure.
  const imagesOf = (list) => [...(list ?? [])].filter((file) => file.type.startsWith("image/"));

  function insertImage(markdown, at) {
    const text = f.body.value;
    const before = text.slice(0, at).replace(/[ \t]+$/, "");
    // A blank line on either side, adding only the breaks that are missing.
    const lead = before ? NL.repeat(2 - /\n{0,2}$/.exec(before)[0].length) : "";
    const after = text.slice(at);
    const trail = NL.repeat(after ? 2 - /^\n{0,2}/.exec(after)[0].length : 1);
    f.body.value = `${before}${lead}${markdown}${trail}${after}`;
    const end = before.length + lead.length + markdown.length;
    f.body.setSelectionRange(end, end);
    return end;
  }

  function upload(files) {
    if (!files.length || working || !current) return;
    const bad = files.find((file) => !IMAGE_TYPES.test(file.type) || file.size > IMAGE_MAX_BYTES);
    if (bad) return say(fmt(bad.size > IMAGE_MAX_BYTES ? t.imageTooLarge : t.imageType, { name: bad.name }));
    showWrite();
    let at = f.body.selectionEnd ?? f.body.value.length;
    exclusive(imageButton, async () => {
      for (const file of files) {
        const { path } = await api("POST", "/api/v1/me/blog/images", file);
        const alt = file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[[\]\n]+/g, " ").trim().slice(0, 200) || t.image;
        at = insertImage(isHtml() ? `<img src="${path}" alt="${alt.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`)}">` : `![${alt}](${path})`, at);
        edits++;
        dirty = true;
      }
      say(files.length > 1 ? fmt(t.imagesAdded, { count: files.length }) : t.imageAdded);
    }).then(() => f.body.focus());
  }

  imageButton.addEventListener("click", () => imageFile.click(), { signal });
  imageFile.addEventListener("change", () => {
    upload(imagesOf(imageFile.files));
    imageFile.value = "";
  }, { signal });
  f.body.addEventListener("paste", (e) => {
    const files = imagesOf(e.clipboardData?.files);
    if (!files.length) return;
    e.preventDefault();
    upload(files);
  }, { signal });
  f.body.addEventListener("dragover", (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes("Files")) return;
    e.preventDefault();
    f.body.classList.add("dropping");
  }, { signal });
  f.body.addEventListener("dragleave", () => f.body.classList.remove("dropping"), { signal });
  f.body.addEventListener("drop", (e) => {
    f.body.classList.remove("dropping");
    const files = imagesOf(e.dataTransfer?.files);
    if (!files.length) return;
    e.preventDefault();
    f.body.focus();
    upload(files);
  }, { signal });

  // Leaving the page in place (router.js) with unsaved edits asks first, as closing the tab does:
  // links, Back and Forward alike.
  const guard = () => {
    if (!dirty || !confirm(t.discard)) return !dirty;
    dirty = false;
    return true;
  };
  router.mayLeave = guard;
  signal.addEventListener("abort", () => {
    if (router.mayLeave === guard) router.mayLeave = () => true;
  });

  // Loaded before router.js mounts the next tab's script: one request at a time.
  await loadPosts().catch((err) => say(err.message));
}
