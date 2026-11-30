// The browser side of the site starts here: the router (router.js) once the page has painted, so its
// scripts never take bandwidth from what the first paint waits for (the stylesheet and fonts). Until
// then, links and forms work the ordinary way.
requestAnimationFrame(() => setTimeout(() => import("./router.js"), 0));
