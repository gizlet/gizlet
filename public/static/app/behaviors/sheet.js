// Explore, the home page and developers' pages: a cartridge opens its gizlet in a sheet over the
// page, with its developer and where to follow them, a like button and the way to install it. The
// address becomes the gizlet's page while the sheet is open, so it can be shared, and Back closes it.
// The sheet is the gizlet's data (/_data/<lang>/github.com/<owner>/<repo>?view=sheet) rendered by the
// same template the Worker uses for it (views/gizlet.js `sheet`). Opening in a new tab, or without
// dialogs, goes to the page itself.
import { setUp, t } from "./community.js";

const APP = new URL("../", import.meta.url).href;

export function mount(root, signal) {
  if (typeof HTMLDialogElement !== "function") return;
  const sheet = document.createElement("dialog");
  sheet.className = "sheet";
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
  signal.addEventListener("abort", () => {
    // Another page is replacing this one (router.js): the sheet goes with it, history stays as it is.
    leaving = true;
    request++;
    sheet.remove();
  });

  const note = (text) => {
    const p = document.createElement("p");
    p.className = "sheet-loading";
    p.textContent = text;
    return p;
  };

  async function show(path) {
    const n = ++request;
    content.replaceChildren(note(t.loading ?? "…"));
    sheet.setAttribute("aria-busy", "true");
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    const lang = document.documentElement.lang;
    try {
      const [res, view, strings] = await Promise.all([
        fetch(`/_data/${lang}${path}?view=sheet`, { credentials: "same-origin", headers: { accept: "application/json" } }),
        import(`${APP}views/gizlet.js`),
        import(`${APP}i18n/${lang}.js`).then((m) => m.default),
      ]);
      const page = (res.headers.get("content-type") ?? "").startsWith("application/json") ? await res.json() : null;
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
      content.replaceChildren(failed, again);
    } finally {
      if (n === request) sheet.removeAttribute("aria-busy");
    }
  }

  // On <main>, so it comes before router.js, which would open the gizlet's page instead.
  root.addEventListener("click", (e) => {
    const a = e.target.closest('a.cart[href^="/github.com/"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const path = a.getAttribute("href");
    if (path.split("/").length !== 4) return;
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
    request++;
    if (leaving) return;
    if (history.state?.sheet) history.back();
    opener?.focus({ preventScroll: true });
  });
  addEventListener("popstate", () => {
    if (history.state?.sheet && history.state.under === under) show(history.state.sheet);
    else if (sheet.open) sheet.close();
  }, { signal });
}
