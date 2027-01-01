// The parts of the site that need a script to work as the site's own: drop-downs (picker.js), tabs
// (tabs.js), menus that open from a button (menu.js), copy buttons (copy.js) and dialog openers (dialog.js). Pages never wire them up: the router calls
// `watch` once, and every part on the page gets its script, whether a view rendered it, a sheet holds
// it or a page script added it later. Each part works, plainly, without its script.
//
// design/README.md ("Components") says which part to use for what.
import { copy } from "./copy.js";
import { opener } from "./dialog.js";
import { menu } from "./menu.js";
import { picker, wantsPicker } from "./picker.js";
import { tabs } from "./tabs.js";
import { contributors } from "./contributors.js";
import { watchQrPopovers } from "./qr-popover.js";

// Live lists the browser keeps current: a page has a handful of each, so checking them all when the
// page changes costs less than searching what was added.
const PARTS = [
  [document.getElementsByTagName("select"), picker, wantsPicker],
  [document.getElementsByClassName("tablist"), tabs],
  [document.getElementsByClassName("menu-host"), menu],
  [document.getElementsByClassName("copy-btn"), copy],
  [document.getElementsByClassName("dialog-opener"), opener],
  [document.getElementsByClassName("contributor-list"), contributors],
];
const done = new WeakSet();

function enhance() {
  for (const [all, make, wants = () => true] of PARTS) {
    for (const node of [...all]) {
      if (done.has(node) || !wants(node)) continue;
      done.add(node);
      make(node);
    }
  }
}

/** Give the parts in `root` their scripts now, and those of any added to it later. */
export function watch(root) {
  // The same links sit in the desktop header and in a native popover on phones.
  matchMedia("(max-width: 720px)").addEventListener("change", () => {
    document.getElementById("site-menu")?.hidePopover?.();
    document.querySelector("header .langs[open]")?.removeAttribute("open");
  });
  enhance();
  watchQrPopovers();
  new MutationObserver(enhance).observe(root, { childList: true, subtree: true });
}
