// Explore, the home page and developers' pages: a cartridge opens its gizlet in a sheet over the
// page, with its developer and where to follow them, a like button and the way to install it. The
// address becomes the gizlet's page while the sheet is open, so it can be shared, and Back closes it.
// Opening in a new tab, or without dialogs, goes to the page itself.
import { setUp, t } from "./community.js";

if (typeof HTMLDialogElement === "function") {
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

  const home = location.pathname + location.search;
  let opener = null;
  let request = 0;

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
    try {
      const res = await fetch(`${path}?view=sheet`, { credentials: "same-origin" });
      const body = res.ok ? await res.text() : "";
      // Another gizlet was opened, or the sheet closed, while this one loaded.
      if (n !== request) return;
      if (!res.ok) return void content.replaceChildren(note(res.status === 403 ? t.gone : (t.failed ?? "").replace("{status}", res.status)));
      // The site's own markup (src/gizlet-page.ts), from the same origin.
      content.innerHTML = body;
      const title = content.querySelector("#sheet-title");
      if (title) sheet.setAttribute("aria-labelledby", "sheet-title");
      setUp(content);
    } catch {
      if (n === request) location.assign(path);
    } finally {
      if (n === request) sheet.removeAttribute("aria-busy");
    }
  }

  document.addEventListener("click", (e) => {
    const a = e.target.closest('a.cart[href^="/github.com/"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const path = a.getAttribute("href");
    if (path.split("/").length !== 4) return;
    e.preventDefault();
    opener = a;
    history.pushState({ sheet: path }, "", path);
    show(path);
  });

  close.addEventListener("click", () => sheet.close());
  // A click on the backdrop, outside the sheet's box.
  sheet.addEventListener("click", (e) => {
    if (e.target !== sheet) return;
    const box = sheet.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) sheet.close();
  });
  sheet.addEventListener("close", () => {
    request++;
    if (history.state?.sheet) history.back();
    opener?.focus({ preventScroll: true });
  });
  window.addEventListener("popstate", () => {
    if (history.state?.sheet) show(history.state.sheet);
    else if (sheet.open) sheet.close();
    else if (location.pathname + location.search !== home) location.reload();
  });
}
