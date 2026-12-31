// Explore, the home page and developers' pages: a cartridge opens its gizlet in a sheet over the
// page, with its developer and where to follow them, a like button and the way to install it. The
// address becomes the gizlet's page while the sheet is open, so it can be shared, and Back closes it.
// The sheet is the gizlet's data (/_data/<lang>/github.com/<owner>/<repo>?view=sheet) rendered by the
// same template the Worker uses for it (views/gizlet.js `sheet`). Opening in a new tab, or without
// dialogs, goes to the page itself. The sheet's data is asked for as soon as a cartridge is pointed at
// (router.js asks for the page's at the same time, for the link to it in the sheet), so it is there by
// the time it is pressed.
import { setUp, t } from "./community.js";

const APP = new URL("../", import.meta.url).href;
/** Data asked for this long ago is used without asking again (router.js keeps pages as long). */
const FRESH_MS = 15_000;

/** The cartridge an event is on, if it opens its gizlet in the sheet. */
function cartOf(e) {
  // A GitHub gizlet's page is /github.com/<owner>/<repo>; a hosted one's, /<owner>/<slug> (its cart says so with data-sheet).
  const a = e.target.closest?.('a.cart[href^="/github.com/"], a.cart[data-sheet^="gizlet.io/"], [data-feature-item] a[data-sheet]');
  if (!a) return null;
  const parts = a.getAttribute("href").split("/").length;
  return parts === 4 || (parts === 3 && a.dataset.sheet?.startsWith("gizlet.io/")) ? a : null;
}

export function mount(root, signal) {
  if (typeof HTMLDialogElement !== "function") return;
  const sheet = document.createElement("dialog");
  sheet.className = "sheet";
  sheet.setAttribute("aria-labelledby", "sheet-title sheet-status");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "sheet-close";
  close.setAttribute("aria-label", t.close ?? "Close");
  close.innerHTML = '<span class="x-mark" aria-hidden="true"></span>';
  const content = document.createElement("div");
  content.className = "sheet-content";
  sheet.append(close, content);
  document.body.append(sheet);

  // The page under the sheet, which the sheet's history entries belong to.
  const under = location.pathname + location.search;
  let opener = null;
  let request = 0;
  let leaving = false;
  const stopMedia = () => {
    for (const v of content.querySelectorAll("video")) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
  };
  signal.addEventListener("abort", () => {
    // Another page is replacing this one (router.js): the sheet goes with it, history stays as it is.
    leaving = true;
    request++;
    stopMedia();
    sheet.remove();
  });

  const note = (text) => {
    const p = document.createElement("p");
    p.className = "sheet-loading";
    p.id = "sheet-status";
    p.setAttribute("role", "status");
    p.textContent = text;
    return p;
  };

  // A gizlet's sheet data, asked for when its cartridge is pointed at, for the next opening of its sheet
  // while it is fresh. Each opening takes its own answer, so what was done in one sheet (a like, say)
  // shows in the next; a failed answer is asked for again.
  const asked = new Map();
  const keyOf = (path) => `/_data/${document.documentElement.lang}${path}?view=sheet`;
  function ask(path) {
    const key = keyOf(path);
    const kept = asked.get(key);
    if (kept && Date.now() - kept.at < FRESH_MS) return kept.answer;
    const answer = fetch(key, { credentials: "same-origin", headers: { accept: "application/json" } }).then(async (res) => ({
      ok: res.ok,
      status: res.status,
      page: (res.headers.get("content-type") ?? "").startsWith("application/json") ? await res.json() : null,
    }));
    const entry = { at: Date.now(), answer };
    asked.set(key, entry);
    const forget = () => asked.get(key) === entry && asked.delete(key);
    answer.then((a) => a.ok || forget(), forget);
    return answer;
  }
  function take(path) {
    const answer = ask(path);
    asked.delete(keyOf(path));
    return answer;
  }
  const prefetch = (a) => {
    if (!navigator.connection?.saveData) ask(a.getAttribute("href")).catch(() => {});
  };
  let hover;
  root.addEventListener("pointerover", (e) => {
    clearTimeout(hover);
    const a = cartOf(e);
    if (a) hover = setTimeout(() => prefetch(a), 80);
  }, { signal });
  root.addEventListener("touchstart", (e) => {
    const a = cartOf(e);
    if (a) prefetch(a);
  }, { signal, passive: true });
  root.addEventListener("focusin", (e) => {
    const a = cartOf(e);
    if (a) prefetch(a);
  }, { signal });
  signal.addEventListener("abort", () => clearTimeout(hover));

  async function show(path) {
    clearTimeout(hover);
    const n = ++request;
    stopMedia();
    content.replaceChildren(note(t.loading ?? "…"));
    sheet.setAttribute("aria-busy", "true");
    if (!sheet.open) sheet.showModal();
    else close.focus({ preventScroll: true }); // Retry replaces its button; keep focus in the dialog.
    sheet.scrollTop = 0;
    const lang = document.documentElement.lang;
    try {
      const [res, view, strings] = await Promise.all([
        take(path),
        import(`${APP}views/gizlet.js`),
        import(`${APP}i18n/${lang}.js`).then((m) => m.default),
      ]);
      const { page } = res;
      // Another gizlet was opened, or the sheet closed, while this one loaded.
      if (n !== request) return;
      if (!res.ok || page?.view !== "sheet") return void content.replaceChildren(note(res.status === 403 ? t.gone : (t.failed ?? "").replace("{status}", res.status)));
      content.innerHTML = view.sheet(page.data, { t: strings, lang }).toString();
      setUp(content);
    } catch {
      if (n !== request) return;
      // Offline, or the connection dropped: say so in the sheet, with a way to try again.
      const failed = note((t.failed ?? "").replace("{status}", "?"));
      const again = Object.assign(document.createElement("button"), { type: "button", className: "btn small", textContent: JSON.parse(document.querySelector("#i18n")?.textContent ?? "{}").nav?.retry ?? "Retry" });
      again.addEventListener("click", () => show(path));
      // Inside the note, so the button sits centred under its text, clear of the sheet's rounded edges.
      failed.append(again);
      content.replaceChildren(failed);
    } finally {
      if (n === request) sheet.removeAttribute("aria-busy");
    }
  }

  // On <main>, so it comes before router.js, which would open the gizlet's page instead.
  root.addEventListener("click", (e) => {
    const a = cartOf(e);
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const path = a.getAttribute("href");
    e.preventDefault();
    opener = a;
    history.pushState({ sheet: path, under, scroll: scrollY }, "", path);
    show(path);
  }, { signal });

  close.addEventListener("click", () => sheet.close());
  // A click on the backdrop, outside the sheet's box.
  sheet.addEventListener("click", (e) => {
    if (e.target !== sheet) return;
    const box = sheet.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) sheet.close();
  });
  sheet.addEventListener("close", () => {
    // A rapid Forward can reopen this dialog before the queued close event is delivered.
    if (sheet.open) return;
    request++;
    stopMedia();
    content.replaceChildren();
    if (leaving) return;
    if (history.state?.sheet) history.back();
    opener?.focus({ preventScroll: true });
  });
  addEventListener("popstate", () => {
    if (history.state?.sheet && history.state.under === under) show(history.state.sheet);
    else if (sheet.open) sheet.close();
  }, { signal });
}
