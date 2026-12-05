// The web player (/play/github.com/<owner>/<repo>, src/player-page.ts): a handheld case around a
// game frame. The game's files are on this host, under /play/github.com/<owner>/<repo>/<tag>/, in a
// frame sandboxed without allow-same-origin, so it cannot reach this page's cookies or storage. This page keeps the focus and
// reads the keyboard, controllers and on-screen buttons through gizlet-input with the player's
// mapping, and keeps the game's saves for it.
import { connectFrame } from "/sdk/input/1.js";
import { keyCap, loadMapping } from "./input-mapping.js";

const root = document.querySelector(".case");
const { repo, tag, entry } = root.dataset;
const iframe = document.getElementById("game");
const status = document.getElementById("status");

// The game's files come from this host, so on a mirror they come through the mirror.
const path = [repo, tag, ...entry.split("/")].map(encodeURIComponent).join("/").replaceAll("%2F", "/");
const src = `/play/${path}`;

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

// A button's keys, one cap each, on the side of the button that has room (player.css). A long list
// shows its first three and how many more.
const MAX_CAPS = 3;
function keyLabel(codes) {
  const label = document.createElement("span");
  label.className = "keys";
  label.setAttribute("aria-hidden", "true");
  const caps = codes.map(keyCap);
  const shown = caps.length > MAX_CAPS ? [...caps.slice(0, MAX_CAPS - 1), `+${caps.length - MAX_CAPS + 1}`] : caps;
  for (const cap of shown) {
    const kbd = document.createElement("kbd");
    kbd.textContent = cap;
    label.append(kbd);
  }
  return label;
}

// On-screen buttons: each pointer presses the button it went down on until it lifts.
for (const button of document.querySelectorAll("[data-button]")) {
  const name = button.dataset.button;
  const codes = host.keysFor(name);
  if (codes.length) {
    button.setAttribute("aria-keyshortcuts", codes.join(" "));
    button.append(keyLabel(codes));
  }
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer tracks: the press still counts until it lifts.
    }
    button.classList.add("pressed");
    host.press(`pointer-${event.pointerId}`, name);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, (event) => {
      button.classList.remove("pressed");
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
  else document.documentElement.requestFullscreen().catch(() => {});
});

// The case fills the window at any size, scaled as one piece. Full screen on a landscape display, it
// takes its wide arrangement (player.css), which leaves the game more of the screen.
function arrange() {
  root.classList.toggle("wide", !!document.fullscreenElement && window.innerWidth > window.innerHeight * 1.2);
}
document.addEventListener("fullscreenchange", arrange);
window.addEventListener("resize", arrange);
function fit() {
  const scale = Math.min(window.innerWidth / root.offsetWidth, window.innerHeight / root.offsetHeight);
  root.style.setProperty("--scale", String(Math.max(0.2, scale)));
}
// The body follows the window; the case changes size with its arrangement.
const fitter = new ResizeObserver(fit);
fitter.observe(document.body);
fitter.observe(root);
fit();
