// The browser side of the site starts here: the router (router.js) once the page has painted, so its
// scripts never take bandwidth from what the first paint waits for (the stylesheet and fonts). Until
// then, links and search forms work the ordinary way; other forms (signing in, the account) are sent by
// their page scripts, so one submitted before those are attached waits for them.
const wait = (e) => {
  const method = (e.submitter?.getAttribute("formmethod") ?? e.target.getAttribute("method") ?? "").toLowerCase();
  if (method !== "get" && method !== "dialog") e.preventDefault();
};
document.addEventListener("submit", wait);
requestAnimationFrame(() =>
  setTimeout(() => import("./router.js").then(() => document.removeEventListener("submit", wait), () => {}), 0),
);
