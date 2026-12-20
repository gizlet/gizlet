import { html } from "../html.js";

const icons = {
  cube: html`<path d="M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10"/>`,
  sun: html`<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>`,
  moon: html`<path d="M20.9 13A9 9 0 0 1 11 3a9 9 0 1 0 9.9 10Z"/>`,
  list: html`<path d="M8.5 5H21M8.5 12H21M8.5 19H21M3 5h.6M3 12h.6M3 19h.6"/>`,
  arrow: html`<path d="m9 5 7 7-7 7"/>`,
  expand: html`<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>`,
  close: html`<path d="m6 6 12 12M6 18 18 6"/>`,
  reset: html`<path d="M4 11a8 8 0 1 1 2 6M4 5v6h6"/>`,
  flip: html`<path d="M7 8c-3 1-5 2.4-5 4.5S6.5 17 12 17s10-2 10-4.5S19.5 9 17 8M8 14l4 3-4 3M12 4v7"/>`,
};

const icon = (key) => html`<svg class="gallery-icon" viewBox="0 0 24 24" aria-hidden="true">${icons[key]}</svg>`;
const key = (action, label, symbol, text = "") => html`<button type="button" class="gallery-key gallery-${action}" title="${label}" aria-label="${label}">
  ${icon(symbol)}${text ? html`<span>${text}</span>` : null}
</button>`;

export const clamp = (x, low, high) => Math.max(low, Math.min(x, high));
export const wrap = (x, length) => ((x % length) + length) % length;
export const smooth = (x) => x * x * (3 - 2 * x);
export const position = (index, length) => `${String(index + 1).padStart(2, "0")} / ${String(length).padStart(2, "0")}`;

function exhibit(item, index) {
  return html`<button type="button" class="gallery-exhibit" data-index="${index}" data-machine="${item.platform || "all"}" hidden>
    <span class="gallery-caption"><span>${item.name}</span><small>${item.total}</small>${icon("expand")}</span>
  </button>`;
}

export function createGallery(items, t) {
  const lamp = html`<button type="button" class="gallery-key gallery-lamp">${icon("moon")}${icon("sun")}</button>`;
  const arrows = items.length < 2 ? null : html`${key("prev", t.previous, "arrow")}${key("next", t.next, "arrow")}`;
  const root = document.createElement("div");
  root.className = "platform-gallery";
  root.insertAdjacentHTML("afterbegin", html`
    <section class="gallery-hall gallery-room" aria-label="${t.platforms}">
      <div class="gallery-wrap">
        <div class="gallery-crown">
          <h2>${icon("cube")}<span>${t.platforms}</span><span class="gallery-index"></span></h2>
          <div class="gallery-actions">${lamp}${key("list", t.showList, "list", t.list)}</div>
        </div>
        ${arrows}
        <div class="gallery-cabinet" role="group" aria-label="${t.keys}">
          <div class="gallery-pad" aria-hidden="true"></div>
          <div class="gallery-slots" aria-hidden="true">${items.map(() => html`<div class="gallery-shadow" hidden></div>`)}</div>
          <canvas aria-hidden="true"></canvas>
          <div class="gallery-choices">${items.map(exhibit)}</div>
        </div>
      </div>
    </section>
    <dialog class="gallery-inspect">
      <div class="gallery-view gallery-room">
        <div class="gallery-toolbar">
          <span class="gallery-degrees"></span>${lamp}${key("close", t.close, "close")}
        </div>
        <div class="gallery-pad" aria-hidden="true"></div>
        <div class="gallery-shadow" aria-hidden="true"></div>
        <canvas aria-hidden="true"></canvas>
        ${arrows}
        <div class="gallery-help">${matchMedia("(pointer: coarse)").matches ? t.touch : t.rotate}</div>
      </div>
      <div class="gallery-details">
        <div aria-live="polite"><h2></h2><p></p></div>
        <div class="gallery-actions">
          ${key("flip", t.flip, "flip")}${key("reset", t.reset, "reset")}
          <button type="button" class="gallery-key gallery-accept">${t.choose}</button>
        </div>
      </div>
    </dialog>`.toString());
  const buttons = root.querySelectorAll(".gallery-exhibit");
  const shadows = root.querySelectorAll(".gallery-slots .gallery-shadow");
  items.forEach((item, index) => {
    item.button = buttons[index];
    item.shadow = shadows[index];
    const label = `${item.name} · ${item.count}${item.active ? ` · ${t.inspect}` : ""}`;
    item.button.title = label;
    item.button.setAttribute("aria-label", label);
    item.button.setAttribute("aria-pressed", String(item.active));
    if (item.active) item.button.setAttribute("aria-haspopup", "dialog");
    item.button.tabIndex = item.active ? 0 : -1;
  });
  return root;
}
