// Likes, ratings and comments on gizlet pages and their sheets (sheet.js): like buttons, the stars, the
// comment form, replies, more comments, and deleting one's own. Signed out, liking, rating or
// commenting asks to sign in, which comes back to this page. Comments are built with textContent,
// never parsed as HTML; they match ../community.js, which renders the page's own.
import { router } from "../nav.js";
import { play } from "../sfx.js";
import { day } from "../text.js";

/** The strings, from the JSON block the page carries (../layout.js); read again when the language changes. */
export const t = {};
export function readMessages() {
  for (const key of Object.keys(t)) delete t[key];
  Object.assign(t, JSON.parse(document.querySelector("#community-i18n")?.textContent ?? "{}"));
}
readMessages();
const lang = () => document.documentElement.lang || "en";
const numbers = { format: (n) => new Intl.NumberFormat(lang()).format(n) };
const dates = { format: (d) => day(lang(), d) };
const fmt = (s, values) => s.replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));
const plural = (forms, n) => fmt(n === 1 ? forms.one : forms.other, { n: numbers.format(n) });
const api = (path, init = {}) => fetch(path, { credentials: "same-origin", cache: "no-store", ...init });

let me;
/** Whether someone is signed in, and what they like; asked once a page. */
function session() {
  me ??= api("/api/v1/me/likes")
    .then(async (res) => (res.ok ? { signedIn: true, likes: new Set((await res.json()).likes) } : { signedIn: false, likes: new Set() }))
    .catch(() => ({ signedIn: false, likes: new Set() }));
  return me;
}

/**
 * The signed-in user's rating of the widget's gizlet, and its average, as they are now: the stars
 * and the average shown. Signed out, nothing changes.
 */
async function loadRating(widget) {
  const res = await api(`/api/v1/me/ratings/${widget.dataset.rate}`).catch(() => null);
  if (!res?.ok) return;
  const data = await res.json();
  paintStars(widget, data.stars ?? 0);
  paintAverage(widget, data.rating);
}

let toastTimer;
function toast(text) {
  let el = document.querySelector(".toast.community");
  if (!el) {
    el = Object.assign(document.createElement("p"), { className: "toast community", role: "status" });
  }
  // An open sheet is a modal dialog, drawn over everything on the page: the toast goes inside it then.
  const host = document.querySelector("dialog[open]") ?? document.body;
  if (el.parentElement !== host) host.append(el);
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 5000);
}

/** Ask to sign in, coming back to this page (a sheet's URL is its gizlet's page). */
function askToSignIn(title) {
  const dialog = document.querySelector("#community-signin");
  if (!dialog) return void router.navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
  dialog.querySelector("h2").textContent = title;
  dialog.querySelector("a").href = `/login?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;
  dialog.showModal();
}

function paintLike(button, liked, likes) {
  button.setAttribute("aria-pressed", String(liked));
  button.querySelector(".like-label").textContent = liked ? t.liked : t.like;
  button.querySelector(".like-n").textContent = numbers.format(likes);
  button.title = plural(t.likes, likes);
  button.dataset.likes = String(likes);
}

async function like(button) {
  const s = await session();
  if (!s.signedIn) return askToSignIn(fmt(t.signInLike, { name: button.dataset.name }));
  const repo = button.dataset.like;
  const liked = !s.likes.has(repo);
  button.disabled = true;
  try {
    const res = await api(`/api/v1/me/likes/${repo}`, { method: liked ? "PUT" : "DELETE" });
    if (res.status === 401) {
      me = undefined;
      return askToSignIn(fmt(t.signInLike, { name: button.dataset.name }));
    }
    if (!res.ok) return toast(res.status === 403 ? t.gone : fmt(t.failed, { status: res.status }));
    const saved = await res.json();
    if (saved.liked) s.likes.add(repo);
    else s.likes.delete(repo);
    for (const b of document.querySelectorAll(`button.like[data-like="${CSS.escape(repo)}"]`)) paintLike(b, saved.liked, saved.likes);
    play(saved.liked ? "like" : "unlike");
    if (saved.liked) {
      button.classList.remove("pop");
      void button.offsetWidth;
      button.classList.add("pop");
    }
  } catch {
    toast(fmt(t.failed, { status: 0 }));
  } finally {
    button.disabled = false;
  }
}

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const glyph = (name) => el("span", `ph-icon ph-${name}`);

/** Mark a rating's stars up to `stars` (0 for none). */
function paintStars(widget, stars) {
  widget.dataset.mine = String(stars);
  for (const b of widget.querySelectorAll("button.star")) {
    const n = Number(b.dataset.stars);
    b.setAttribute("aria-pressed", String(n === stars));
    b.classList.toggle("on", n <= stars);
  }
}

/** The gizlet's average and how many rated it, as ../community.js renders them. */
function paintAverage(widget, rating) {
  const shown = widget.querySelector(".rating-avg");
  if (!shown || !rating) return;
  const parts = [];
  if (rating.average) {
    const star = glyph("star");
    star.setAttribute("aria-hidden", "true");
    parts.push(el("b", "", rating.average.toFixed(1)), star);
  }
  parts.push(el("small", "", rating.count ? plural(t.ratings, rating.count) : t.noRatings));
  shown.replaceChildren(...parts);
}

/** Press a star: rate the gizlet that many, or take the rating back when it is the one given. */
async function rate(widget, button) {
  if (!(await session()).signedIn) return askToSignIn(fmt(t.signInRate, { name: widget.dataset.name }));
  const repo = widget.dataset.rate;
  const stars = Number(button.dataset.stars);
  const clear = Number(widget.dataset.mine ?? 0) === stars;
  button.disabled = true;
  try {
    const res = await api(`/api/v1/me/ratings/${repo}`, clear ? { method: "DELETE" } : { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ stars }) });
    if (res.status === 401) {
      me = undefined;
      return askToSignIn(fmt(t.signInRate, { name: widget.dataset.name }));
    }
    if (res.status === 403) {
      const data = await res.json().catch(() => null);
      return toast(data?.error?.code === "own_gizlet" ? t.ownGizlet : t.gone);
    }
    if (!res.ok) return toast(fmt(t.failed, { status: res.status }));
    paintStars(widget, clear ? 0 : stars);
    // Rated: the answer has the new average; taken back (204), it is asked for.
    if (clear) void loadRating(widget);
    else paintAverage(widget, (await res.json().catch(() => null))?.rating);
    toast(clear ? t.unrated : fmt(t.rated, { n: stars }));
    play(clear ? "unlike" : "like");
  } catch {
    toast(fmt(t.failed, { status: 0 }));
  } finally {
    button.disabled = false;
  }
}

function avatar(author) {
  if (author.image) {
    const img = el("img", "dev-avatar s");
    Object.assign(img, { src: author.image, alt: "", width: 28, height: 28, loading: "lazy" });
    return img;
  }
  const disc = el("span", "dev-avatar s ini", [...(author.name || "?")][0].toUpperCase());
  disc.setAttribute("aria-hidden", "true");
  return disc;
}

/** A comment as the page renders it (src/community-ui.ts). */
function commentNode(c, fresh = false) {
  const li = el("li", c.deleted ? "comment deleted" : "comment");
  li.id = `c-${c.id}`;
  li.dataset.id = String(c.id);
  if (c.deleted) {
    li.append(el("p", "comment-body", t.deleted));
  } else {
    li.dataset.name = c.author.name;
    const head = el("div", "comment-head");
    head.append(avatar(c.author), el("b", "", c.author.name));
    if (c.author.developer) {
      const badge = el("span", "dev-badge", t.developer);
      badge.prepend(glyph("seal-check"));
      head.append(badge);
    }
    const time = el("time", "", fresh ? t.justNow : dates.format(new Date(c.created_at)));
    time.dateTime = c.created_at;
    head.append(time);
    const actions = el("div", "comment-actions");
    const reply = el("button", "link reply", t.reply);
    reply.type = "button";
    reply.prepend(glyph("arrow-bend-up-left"));
    actions.append(reply);
    li.append(head, el("p", "comment-body", c.body), actions);
  }
  if (c.parent_id === null) {
    const replies = el("ol", "replies");
    for (const r of c.replies ?? []) replies.append(commentNode(r));
    li.append(replies);
  }
  if (fresh) li.classList.add("fresh");
  return li;
}

/** Offer to delete the user's own comments: `root` and those in it. */
function markMine(root, mine) {
  const own = ".comment[data-id]:not(.deleted)";
  for (const li of [...(root.matches?.(own) ? [root] : []), ...root.querySelectorAll(own)]) {
    if (!mine.has(Number(li.dataset.id)) || li.querySelector(":scope > .comment-actions .delete")) continue;
    const b = el("button", "link delete", t.delete);
    b.type = "button";
    b.prepend(glyph("trash"));
    li.querySelector(":scope > .comment-actions")?.append(b);
  }
}

function setUpComments(section) {
  const repo = section.dataset.repo;
  const form = section.querySelector(".comment-form");
  const list = section.querySelector(".comment-list");
  const count = () => section.querySelector(".comment-count");
  let mine = new Set();

  session().then(async (s) => {
    if (!s.signedIn) return;
    form.hidden = false;
    section.querySelector(".comment-signin").hidden = true;
    const res = await api(`/api/v1/me/comments/${repo}`).catch(() => null);
    if (res?.ok) {
      mine = new Set((await res.json()).comments);
      markMine(section, mine);
    }
  });
  for (const b of section.querySelectorAll("button.reply")) b.hidden = false;

  const problem = (status, code) =>
    status === 429 ? t.rateLimited : code === "thread_full" ? t.threadFull : code === "too_long" ? t.tooLong : code === "empty" ? t.empty : status === 403 ? t.gone : fmt(t.failed, { status });

  async function post(body, parentId, say) {
    if (!body.trim()) return say(t.empty), null;
    const res = await api(`/api/v1/me/comments/${repo}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body, parent_id: parentId }) }).catch(() => null);
    if (!res) return say(fmt(t.failed, { status: 0 })), null;
    if (res.status === 401) {
      me = undefined;
      askToSignIn(t.signInComment);
      return null;
    }
    if (!res.ok) {
      const code = (await res.json().catch(() => null))?.error?.code;
      return say(problem(res.status, code)), null;
    }
    const c = await res.json();
    mine.add(c.id);
    const n = count();
    const total = (Number(n?.dataset.n ?? n?.textContent.replace(/\D/g, "")) || 0) + 1;
    if (n) {
      n.dataset.n = String(total);
      n.textContent = numbers.format(total);
    } else {
      const span = el("span", "comment-count", numbers.format(total));
      span.dataset.n = String(total);
      section.querySelector(".section-title").append(" ", span);
    }
    const empty = section.querySelector(".comment-empty");
    if (empty) empty.hidden = true;
    return c;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const area = form.querySelector("textarea");
    const say = (text) => (form.querySelector(".comment-message").textContent = text);
    say("");
    form.querySelector("button").disabled = true;
    const c = await post(area.value, null, say);
    form.querySelector("button").disabled = false;
    if (!c) return;
    area.value = "";
    const li = commentNode(c, true);
    list.prepend(li);
    markMine(li, mine);
  });

  section.addEventListener("click", async (e) => {
    const reply = e.target.closest("button.reply");
    if (reply) {
      const s = await session();
      if (!s.signedIn) return askToSignIn(t.signInComment);
      const top = reply.closest(".comment-list > .comment");
      const comment = reply.closest(".comment");
      top.querySelector(".reply-form")?.remove();
      const f = el("form", "reply-form comment-form");
      const area = el("textarea", "soft");
      Object.assign(area, { rows: 2, maxLength: 2000, required: true, placeholder: fmt(t.replyTo, { name: comment.dataset.name }) });
      const send = el("div", "comment-send");
      const msg = el("p", "comment-message");
      msg.setAttribute("role", "status");
      const buttons = el("div", "btns");
      const cancel = el("button", "btn small", t.cancel);
      cancel.type = "button";
      cancel.addEventListener("click", () => f.remove());
      const ok = el("button", "btn sun small", t.reply);
      ok.type = "submit";
      buttons.append(cancel, ok);
      send.append(msg, buttons);
      f.append(area, send);
      top.querySelector(":scope > .replies").after(f);
      area.focus();
      f.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        ok.disabled = true;
        // The comment replied to: the server files a reply to a reply under its thread, which works
        // when the thread's first comment was deleted too.
        const c = await post(area.value, Number(comment.dataset.id), (text) => (msg.textContent = text));
        ok.disabled = false;
        if (!c) return;
        const li = commentNode(c, true);
        top.querySelector(":scope > .replies").append(li);
        markMine(li, mine);
        f.remove();
      });
      return;
    }
    const del = e.target.closest("button.delete");
    if (del) {
      if (!confirm(t.deleteConfirm)) return;
      const li = del.closest(".comment");
      const res = await api(`/api/v1/me/comments/${li.dataset.id}`, { method: "DELETE" }).catch(() => null);
      if (!res?.ok) return toast(fmt(t.failed, { status: res?.status ?? 0 }));
      const n = count();
      const total = Math.max(0, (Number(n?.dataset.n ?? n?.textContent.replace(/\D/g, "")) || 1) - 1);
      // As the page renders it (../community.js): no count at none.
      if (n && total) {
        n.dataset.n = String(total);
        n.textContent = numbers.format(total);
      } else if (n) {
        const space = n.previousSibling;
        if (space?.nodeType === Node.TEXT_NODE && space.textContent === " ") space.remove();
        n.remove();
      }
      if (li.querySelector(".replies .comment")) {
        li.classList.add("deleted");
        for (const child of [...li.children]) if (!child.classList.contains("replies")) child.remove();
        li.prepend(el("p", "comment-body", t.deleted));
      } else li.remove();
      const empty = section.querySelector(".comment-empty");
      if (empty && !list.querySelector(".comment")) empty.hidden = false;
      return;
    }
    const more = e.target.closest(".comment-more button");
    if (more) {
      more.disabled = true;
      const res = await api(`/api/v1/gizlets/${repo}/comments?cursor=${encodeURIComponent(more.dataset.cursor)}`).catch(() => null);
      more.disabled = false;
      if (!res?.ok) return toast(fmt(t.failed, { status: res?.status ?? 0 }));
      const page = await res.json();
      for (const c of page.comments) list.append(commentNode(c));
      markMine(list, mine);
      if (page.next_cursor) more.dataset.cursor = page.next_cursor;
      else more.parentElement.remove();
    }
  });
}

/** Make the likes, ratings and comments under `root` work. */
export function setUp(root) {
  const likes = root.querySelectorAll("button.like[data-like]");
  for (const b of likes) b.addEventListener("click", () => like(b));
  if (likes.length) {
    session().then((s) => {
      for (const b of likes) if (s.likes.has(b.dataset.like)) paintLike(b, true, Number(b.dataset.likes));
    });
  }
  for (const section of root.querySelectorAll("section.comments[data-repo]")) setUpComments(section);
  const stars = root.querySelectorAll(".rating[data-rate]");
  for (const widget of stars) for (const b of widget.querySelectorAll("button.star")) b.addEventListener("click", () => rate(widget, b));
  if (stars.length) {
    // Each gizlet's own rating, however many the account gave: signed out, the stars stay empty.
    session().then((s) => {
      if (s.signedIn) for (const widget of stars) void loadRating(widget);
    });
  }
}

/** A page with likes or comments is on screen: who is signed in is asked again, once. */
export function mount(root, signal) {
  me = undefined;
  const dialog = root.querySelector("#community-signin");
  dialog?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) e.currentTarget.close();
  }, { signal });
  // Its sign-in link opens the sign-in page in place; the dialog goes with the page it was on.
  dialog?.querySelector("a")?.addEventListener("click", () => dialog.close(), { signal });
  setUp(root);
}
