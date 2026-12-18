// The browser side of the site starts here: the router (router.js) once the page has painted, so its
// scripts never take bandwidth from what the first paint waits for (the stylesheet and fonts). A link
// pressed or a search sent before then starts it at once and is done by it, in place. Other forms
// (signing in, the account) are sent by their page scripts, so one submitted before those are attached
// waits for them. If the router cannot load, links and searches are left to the browser, and the other
// forms still wait, since only their scripts can send them.
let started;
let failed = false;
let pending;
let release;
const clearPending = () => {
  release?.();
  release = undefined;
  pending = undefined;
};
const start = () =>
  (started ??= import("./router.js").then(
    () => {
      document.removeEventListener("click", hold);
      document.removeEventListener("submit", hold);
    },
    () => {
      failed = true;
      document.querySelector("#choose")?.classList.add("fan-failed");
      clearPending();
    },
  ));
const later = (action, undo) => {
  clearPending();
  pending = action;
  release = undo;
  start().then(() => {
    const run = pending;
    clearPending();
    if (!failed) run?.();
  });
};
function hold(e) {
  if (e.defaultPrevented) return;
  if (e.type === "click") {
    if (failed || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || (url.hash && url.pathname + url.search === location.pathname + location.search)) return;
    e.preventDefault();
    // Once the router has started, the same press is handled by it (or, if it is not a page, by the browser).
    later(() => a.click());
    return;
  }
  const form = e.target;
  const submitter = e.submitter;
  const method = (submitter?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "").toLowerCase();
  if (method === "dialog" || (failed && method === "get")) return;
  e.preventDefault();
  if (failed) return;
  const buttons = method === "get" ? [] : [...form.querySelectorAll('button[type="submit"]:not(:disabled), button:not([type]):not(:disabled), input[type="submit"]:not(:disabled)')];
  for (const b of buttons) b.disabled = true;
  later(
    () => {
      if (!form.isConnected || (submitter && !submitter.isConnected)) return;
      submitter ? form.requestSubmit(submitter) : form.requestSubmit();
    },
    () => {
      for (const b of buttons) b.disabled = false;
    },
  );
}
document.addEventListener("click", hold);
document.addEventListener("click", event => {
  const link = event.target.closest?.("a[data-player-window]");
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!matchMedia("(pointer: fine)").matches) return;
  const caseWidth = 560;
  const caseHeight = 700;
  const scale = Math.min(1, screen.availWidth / caseWidth, screen.availHeight / caseHeight);
  const width = Math.round(caseWidth * scale);
  const height = Math.round(caseHeight * scale);
  const player = window.open("about:blank", "_blank", `popup,width=${width},height=${height},resizable=yes,scrollbars=no`);
  if (!player) return;
  player.opener = null;
  player.location.replace(link.href);
  event.preventDefault();
});
document.addEventListener("submit", hold);
requestAnimationFrame(() => setTimeout(start, 0));
