import { html } from "../html.js";
import { matchLocale } from "../locales.js";
import { plural } from "../text.js";
import messages from "../galerie/messages.js";

// Private browsing may deny access to storage. Keep the preference for this SPA too.
const preferences = new Map();
function preference(key, value) {
  if (value !== undefined) preferences.set(key, value);
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key) ?? preferences.get(key);
  } catch {
    return preferences.get(key);
  }
}

export function mount(root, signal) {
  const selector = root.querySelector("[data-platform-selector]");
  const nav = selector?.querySelector("nav.explore-platforms");
  if (!nav || signal.aborted || !window.HTMLDialogElement?.prototype.showModal) return;
  const lang = matchLocale(document.documentElement.lang) ?? "en";
  const t = messages[lang];
  const numbers = new Intl.NumberFormat(lang);
  const items = [];
  for (const link of nav.querySelectorAll("a[href][data-platform][data-total]")) {
    const total = Number(link.dataset.total);
    const active = link.getAttribute("aria-current") === "page";
    if (!Number.isSafeInteger(total) || total < 0 || (!active && !total)) continue;
    const name = link.querySelector("span")?.textContent.trim() || link.dataset.platform;
    items.push({ link, active, name, platform: link.dataset.platform, total: numbers.format(total), count: plural(lang, t.count, total) });
  }
  const selected = items.findIndex((item) => item.active);
  if (selected < 0) return;
  const current = items[selected].link;
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "gallery-launch";
  launch.insertAdjacentHTML("afterbegin", html`<svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10"/>
  </svg>${t.gallery}`.toString());
  selector.prepend(launch);
  let session;

  function showList(focus = false) {
    session?.abort();
    session = null;
    launch.hidden = false;
    launch.disabled = false;
    nav.hidden = false;
    if (focus) {
      preference("gizlet-platform-view", "list");
      current.focus({ preventScroll: true });
    }
    if (nav.scrollWidth > nav.clientWidth) {
      nav.scrollLeft += current.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - current.offsetWidth) / 2;
    }
  }

  async function showGallery(focus) {
    if (session || signal.aborted) return;
    session = new AbortController();
    const { signal: active } = session;
    launch.disabled = true;
    const fallback = () => {
      if (!active.aborted) showList();
    };
    try {
      const { openGallery } = await import("../galerie/hall.js");
      if (active.aborted) return;
      await openGallery(selector, items, selected, t, active, {
        showList: () => showList(true), fallback, focus,
        night: preference("gizlet-platform-light") === "night",
        setNight: (night) => preference("gizlet-platform-light", night ? "night" : "ivory"),
      });
      if (active.aborted) return;
      nav.hidden = true;
      launch.hidden = true;
      if (focus) preference("gizlet-platform-view", "gallery");
    } catch {
      // Keep every SSR link usable if scripts, geometry or rendering are unavailable.
      fallback();
    }
  }

  launch.addEventListener("click", () => showGallery(true), { signal });
  signal.addEventListener("abort", () => {
    session?.abort();
    launch.remove();
    nav.hidden = false;
  }, { once: true });
  showList();
  // Do not block mounting the rest of Explore on model downloads.
  if (preference("gizlet-platform-view") !== "list") showGallery(false);
}
