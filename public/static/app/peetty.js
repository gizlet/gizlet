import { createPeetty, listFigures, PRESETS } from "../peetty/cdn/index.js";
import { localized } from "./text.js";

const PREFERENCE = "gizlet-peetty-character";
const LAST = "gizlet-peetty-last";
let currentFigure;

function read(store, key) {
  try { return window[store].getItem(key); } catch { return null; }
}

function save(store, key, value) {
  try { window[store].setItem(key, value); } catch {}
}

function randomFigure(figures, previous) {
  const others = figures.filter(({ id }) => id !== previous);
  const choices = others.length ? others : figures;
  return choices[Math.floor(Math.random() * choices.length)].id;
}

export async function start(signal) {
  if (signal.aborted) return;
  const bundled = Object.values(PRESETS);
  const catalog = await listFigures().catch(() => []);
  if (signal.aborted) return;
  const figures = catalog.length ? catalog : bundled;
  const saved = read("localStorage", PREFERENCE);
  let preference = figures.some(({ id }) => id === saved) ? saved : "random";
  const last = read("sessionStorage", LAST);
  let initial = preference === "random" ? currentFigure ?? randomFigure(figures, last) : preference;
  const root = document.documentElement;
  const language = () => root.lang.startsWith("zh") ? "zh" : "en";
  const pet = createPeetty({ figure: initial, activity: "calm", language: language(), greet: false, chat: { storageKey: "gizlet-peetty" }, zIndex: 5 });
  signal.addEventListener("abort", () => {
    root.classList.remove("peetty-ready");
    document.querySelector("#peetty-settings[open]")?.close();
    pet.destroy();
  }, { once: true });
  try {
    await pet.mount();
  } catch (error) {
    if (signal.aborted || Object.hasOwn(PRESETS, initial)) throw error;
    initial = randomFigure(bundled, last);
    await pet.setFigure(initial);
    if (signal.aborted) return;
    await pet.mount();
  }
  if (signal.aborted) return;
  currentFigure = initial;
  save("sessionStorage", LAST, initial);

  const host = document.querySelector("peetty-companion");
  host.addEventListener("peetty-profile-figure", ({ detail }) => {
    if (!figures.some(({ id }) => id === detail)) return;
    currentFigure = preference = detail;
    save("localStorage", PREFERENCE, detail);
    save("sessionStorage", LAST, detail);
  }, { signal });
  const menu = host.shadowRoot?.querySelector('[role="toolbar"]');
  const shortcut = document.createElement("button");
  shortcut.type = "button";
  shortcut.setAttribute("aria-haspopup", "dialog");
  menu?.append(shortcut);
  const syncLanguage = () => {
    pet.setLanguage(language());
    shortcut.textContent = document.querySelector("#peetty-open")?.textContent;
  };
  syncLanguage();
  const observer = new MutationObserver(syncLanguage);
  observer.observe(root, { attributes: true, attributeFilter: ["lang"] });
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });

  function openSettings() {
    const dialog = document.querySelector("#peetty-settings");
    if (!dialog || dialog.open) return;
    const choices = dialog.querySelector(".peetty-choices");
    const nameOf = (figure) => localized(figure?.name, figure?.name.en ?? currentFigure, root.lang);
    dialog.querySelector("output").textContent = nameOf(figures.find(({ id }) => id === currentFigure));
    dialog.querySelector('[role="alert"]').hidden = true;
    const options = [["random", dialog.dataset.random], ...figures.map((figure) => [figure.id, nameOf(figure)])];
    choices.replaceChildren(...options.map(([value, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn small";
      button.dataset.figure = value;
      button.textContent = label;
      button.setAttribute("aria-pressed", String(preference === value));
      return button;
    }));
    dialog.showModal();
  }
  shortcut.addEventListener("click", openSettings);
  let request = 0;
  document.addEventListener("click", async (event) => {
    if (event.target.closest?.("#peetty-open")) return openSettings();
    const dialog = document.querySelector("#peetty-settings[open]");
    if (!dialog) return;
    if (event.target === dialog) return dialog.close();
    if (event.target.closest?.("#peetty-configure")) {
      dialog.close();
      await pet.configure();
      return;
    }
    const button = event.target.closest?.("button[data-figure]");
    if (!button || !dialog.contains(button)) return;
    const choice = button.dataset.figure;
    const next = choice === "random" ? randomFigure(figures, currentFigure) : choice;
    const revision = ++request;
    try {
      await pet.setFigure(next);
    } catch {
      if (!signal.aborted && revision === request) dialog.querySelector('[role="alert"]').hidden = false;
      return;
    }
    if (signal.aborted || revision !== request) return;
    currentFigure = next;
    preference = choice;
    save("localStorage", PREFERENCE, choice);
    save("sessionStorage", LAST, next);
    pet.show();
    dialog.close();
  }, { signal });
  root.classList.add("peetty-ready");
}
