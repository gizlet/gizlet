// The account page's Blog editor tab (views/account.js), on /api/v1/me/blog (src/api.ts).
// Posts are saved as drafts; publishing and withdrawing change what readers see at once. Only one
// load or write runs at a time, with the editor inert meanwhile, so no answer overwrites newer edits.
import { fmt } from "../auth.js";
import { router } from "../nav.js";
import { picker } from "../picker.js";
import { busy, caller, el, say, strings } from "../staff.js";

const STATE_PILL = { draft: "wait", published: "ok", changed: "warn" };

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
  const t = (await strings()).blog.js;
  if (signal.aborted) return;
  const when = (iso) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const api = caller(t);

  // --- Posts -------------------------------------------------------------------------------------

  const list = root.querySelector("#blog-posts");
  const none = root.querySelector("#blog-none");
  const editor = root.querySelector("#blog-editor");
  const f = editor.elements;
  for (const select of [f.source_locale, f.edition]) {
    const label = select.labels[0];
    const button = picker(select).querySelector(".pick-button");
    button.id = `${select.id}-button`;
    label.htmlFor = button.id;
  }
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

  let posts = [];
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
    editor.inert = list.inert = true;
    newPost.disabled = true;
    try {
      await busy(button, action);
    } finally {
      working = false;
      editor.inert = list.inert = false;
      newPost.disabled = false;
      refresh();
      if (document.activeElement === document.body && button.isConnected && !button.closest("[hidden]")) button.focus({ preventScroll: true });
    }
  }

  const readCopy = () => ({ title: f.title.value, summary: f.summary.value, body: f.body.value });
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
      category: f.category.value.trim(), tags: f.tags.value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean),
    };
  }

  function row(p) {
    return el(
      "li",
      { class: "blog-row", "data-id": p.id },
      el("div", { class: "blog-row-txt" }, el("b", {}, p.title), el("small", {}, `/blog/${p.published_slug ?? p.slug} · ${fmt(t.edited, { date: when(p.updated_at) })}`)),
      el("span", { class: `pill ${STATE_PILL[p.state]}` }, t.states[p.state]),
      el("button", { type: "button", class: "secondary small", onclick: (e) => open(p.id, e.currentTarget) }, t.edit),
    );
  }

  function renderList() {
    list.replaceChildren(...posts.map(row));
    list.hidden = !posts.length;
    none.hidden = posts.length > 0;
    const categories = [...new Set(posts.map((post) => post.category))].filter((value) => value && value !== "uncategorized").sort();
    root.querySelector("#blog-categories").replaceChildren(...categories.map((value) => el("option", { value })));
  }

  async function loadPosts() {
    posts = (await api("GET", "/api/v1/me/blog/posts")).posts;
    renderList();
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
      f.category.value = p.category === "uncategorized" ? "" : p.category ?? "";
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
    editor.hidden = true;
  }

  editor.addEventListener("input", (e) => {
    if (e.target === f.edition || e.target === f.source_locale) return;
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
      renderList();
      current = null;
      dirty = false;
      editor.hidden = true;
      say(t.deleted);
    });
  }, { signal });

  root.querySelector("#blog-close").addEventListener("click", close, { signal });
  newPost.addEventListener("click", () => open(null, newPost), { signal });

  // Write and Preview: the preview is the server's rendering, exactly as readers will see it.
  function showWrite() {
    write.setAttribute("aria-selected", "true");
    show.setAttribute("aria-selected", "false");
    f.body.hidden = false;
    preview.hidden = true;
  }

  write.addEventListener("click", showWrite, { signal });
  show.addEventListener("click", () =>
    exclusive(show, async () => {
      const body = f.body.value;
      const { html } = body.trim() ? await api("POST", "/api/v1/me/blog/preview", { body }) : { html: "" };
      // The server escapes everything and lets no HTML through (src/markdown.ts).
      if (html) preview.innerHTML = html;
      else preview.replaceChildren(el("p", { class: "note" }, t.previewEmpty));
      preview.style.minHeight = `${f.body.offsetHeight}px`;
      write.setAttribute("aria-selected", "false");
      show.setAttribute("aria-selected", "true");
      f.body.hidden = true;
      preview.hidden = false;
    }), { signal });

  addEventListener("beforeunload", (e) => {
    if (dirty) e.preventDefault();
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
