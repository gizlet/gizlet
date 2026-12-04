// The web player (/play/github.com/<owner>/<repo>, src/player-page.ts): a handheld case around a
// game frame. The game runs from gameplay.<this host> in a frame sandboxed without
// allow-same-origin, so it cannot reach this page's cookies or storage. This page keeps the focus and
// reads the keyboard, controllers and on-screen buttons through gizlet-input with the player's
// mapping, and keeps the game's saves for it.
import { connectFrame } from "/sdk/input/1.js";
import { keyCap, loadMapping } from "./input-mapping.js";

const root = document.querySelector(".case");
const { repo, tag, entry } = root.dataset;
// The gizlet's own colour on its A button (CSSOM: the page's CSP allows no inline styles).
if (root.dataset.color) root.style.setProperty("--accent", root.dataset.color);
const iframe = document.getElementById("game");
const status = document.getElementById("status");

// The game's files come from the host next to the one serving this page, which follows a mirror.
const site = location.host.replace(/^www\./, "");
const path = [repo, tag, ...entry.split("/")].map(encodeURIComponent).join("/").replaceAll("%2F", "/");
const src = `${location.protocol}//gameplay.${site}/${path}`;

const SAVES = `gizlet.saves.v1.${repo}`;
const storage = {
  load() {
    try {
      return JSON.parse(localStorage.getItem(SAVES) ?? "{}") ?? {};
    } catch {
      return {};
    }
  },
  save(key, value) {
    const all = storage.load();
    if (value === null) delete all[key];
    else all[key] = value;
    try {
      localStorage.setItem(SAVES, JSON.stringify(all));
    } catch {
      // Full or no storage: the save lasts until the page closes.
    }
  },
};

const { mapping } = await loadMapping();
const host = connectFrame(iframe, { config: mapping, storage });
iframe.addEventListener("load", () => { status.hidden = true; }, { once: true });
iframe.src = src;

// The keys stay with this page: if the frame takes the focus, it is given back.
function keepFocus() {
  setTimeout(() => {
    if (document.activeElement === iframe) {
      iframe.blur();
      window.focus();
    }
  }, 0);
}
window.addEventListener("blur", keepFocus);

// On-screen buttons: each pointer presses the button it went down on until it lifts.
for (const button of document.querySelectorAll("[data-button]")) {
  const name = button.dataset.button;
  const keys = host.keysFor(name).map(keyCap);
  const label = document.createElement("kbd");
  label.textContent = keys.join(" ");
  label.setAttribute("aria-hidden", "true");
  if (keys.length) button.setAttribute("aria-keyshortcuts", host.keysFor(name).join(" "));
  button.append(label);
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer tracks: the press still counts until it lifts.
    }
    button.classList.add("down");
    host.press(`pointer-${event.pointerId}`, name);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, (event) => {
      button.classList.remove("down");
      host.release(`pointer-${event.pointerId}`);
    });
  }
}

const keysButton = document.getElementById("keys");
keysButton.addEventListener("click", () => {
  const shown = root.classList.toggle("show-keys");
  keysButton.setAttribute("aria-pressed", String(shown));
});

const fullscreen = document.getElementById("fullscreen");
if (!document.fullscreenEnabled) fullscreen.hidden = true;
fullscreen.addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else root.requestFullscreen().catch(() => {});
});

// The case fills the window at any size, scaled as one piece.
function fit() {
  const scale = Math.min(window.innerWidth / root.offsetWidth, window.innerHeight / root.offsetHeight);
  root.style.setProperty("--scale", String(Math.max(0.2, scale)));
}
new ResizeObserver(fit).observe(document.body);
fit();
