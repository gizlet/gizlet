// Delegated floating QR code popover for creator social links (`[data-qr]`): hovering any social
// pill, leaderboard action, developer link, or modal dialog row opens a crisp, pure-local SVG QR
// card in the browser's Top Layer (`popover="manual"`), so it renders cleanly even above modal
// `<dialog>` elements and works 100% offline with zero external requests.
import { html, raw } from "./html.js";
import { qrSvg } from "./qr.js";
import { isSocialPlatform, socialIcon } from "./social-platforms.js";

const SHOW_DELAY_MS = 140;
const HIDE_DELAY_MS = 140;
const VIEWPORT_PAD = 12;
const GAP = 10;
const MAX_CACHE = 64;

const svgCache = new Map();
let initialized = false;
let popover = null;
let activeAnchor = null;
let showTimer = null;
let hideTimer = null;

function getQrSvg(url) {
  let svg = svgCache.get(url);
  if (svg !== undefined) return svg;
  svg = qrSvg(url);
  if (svgCache.size >= MAX_CACHE) svgCache.delete(svgCache.keys().next().value);
  svgCache.set(url, svg);
  return svg;
}

function ensurePopover() {
  if (popover && popover.isConnected) return popover;
  popover = document.createElement("div");
  popover.id = "social-qr-popover";
  popover.className = "qr-popover";
  popover.setAttribute("role", "tooltip");
  popover.setAttribute("popover", "manual");
  popover.hidden = true;
  document.body.append(popover);
  return popover;
}

function isOpen() {
  if (!popover || !popover.isConnected) return false;
  try {
    return popover.matches(":popover-open");
  } catch {
    return !popover.hidden;
  }
}

function restoreTitle(anchor) {
  if (!anchor) return;
  if (Object.hasOwn(anchor.dataset, "qrSavedTitle")) {
    anchor.setAttribute("title", anchor.dataset.qrSavedTitle);
    delete anchor.dataset.qrSavedTitle;
  }
}

function hideNow() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  showTimer = null;
  hideTimer = null;
  restoreTitle(activeAnchor);
  activeAnchor = null;
  if (!popover || !popover.isConnected) return;
  try {
    if (popover.matches(":popover-open")) popover.hidePopover();
  } catch {}
  popover.hidden = true;
  delete popover.dataset.open;
}

function scheduleHide() {
  clearTimeout(showTimer);
  showTimer = null;
  if (hideTimer) return;
  hideTimer = setTimeout(hideNow, HIDE_DELAY_MS);
}

function positionPopover(el, anchor) {
  const rect = anchor.getBoundingClientRect();
  const popRect = el.getBoundingClientRect();
  const popW = popRect.width || 208;
  const popH = popRect.height || 260;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const anchorCenterX = rect.left + rect.width / 2;
  const x = Math.max(VIEWPORT_PAD, Math.min(vw - popW - VIEWPORT_PAD, anchorCenterX - popW / 2));

  let placement = "top";
  let y = rect.top - popH - GAP;
  if (y < VIEWPORT_PAD && rect.bottom + GAP + popH <= vh - VIEWPORT_PAD) {
    placement = "bottom";
    y = rect.bottom + GAP;
  } else if (y < VIEWPORT_PAD) {
    placement = rect.bottom + GAP + popH - vh < VIEWPORT_PAD - y ? "bottom" : "top";
    y = placement === "bottom"
      ? Math.min(vh - popH - VIEWPORT_PAD, rect.bottom + GAP)
      : VIEWPORT_PAD;
  }

  const arrowX = Math.max(20, Math.min(popW - 20, anchorCenterX - x));
  el.dataset.placement = placement;
  el.style.setProperty("--qr-x", `${Math.round(x)}px`);
  el.style.setProperty("--qr-y", `${Math.round(y)}px`);
  el.style.setProperty("--qr-arrow-x", `${Math.round(arrowX)}px`);
}

function showFor(anchor) {
  if (!anchor || !anchor.isConnected) {
    hideNow();
    return;
  }
  const url = anchor.dataset.qr || "";
  if (!url.startsWith("https://")) {
    hideNow();
    return;
  }
  const svg = getQrSvg(url);
  if (!svg) {
    hideNow();
    return;
  }

  const platform = isSocialPlatform(anchor.dataset.qrPlatform) ? anchor.dataset.qrPlatform : "";
  const title = anchor.dataset.qrTitle || platform || "Link";
  const sub = anchor.dataset.qrSub || "";
  const note = anchor.dataset.qrNote || "";

  if (activeAnchor && activeAnchor !== anchor) restoreTitle(activeAnchor);
  if (anchor.hasAttribute("title")) {
    anchor.dataset.qrSavedTitle = anchor.getAttribute("title") || "";
    anchor.removeAttribute("title");
  }

  const el = ensurePopover();
  el.className = `qr-popover${platform ? ` qr-tone-${platform}` : ""}`;
  el.innerHTML = String(html`<div class="qr-pop-head">${platform ? socialIcon(platform) : ""}<span>${title}</span></div><div class="qr-pop-code">${raw(svg)}</div><div class="qr-pop-foot">${sub ? html`<b class="qr-pop-sub">${sub}</b>` : ""}${note ? html`<small class="qr-pop-note">${note}</small>` : ""}</div>`);
  el.hidden = false;
  try {
    // Re-push to Top Layer so the QR card always sits above an active modal <dialog>.
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
  } catch {}

  activeAnchor = anchor;
  positionPopover(el, anchor);
  el.dataset.open = "true";
}

function scheduleShow(anchor, immediate = false) {
  clearTimeout(hideTimer);
  hideTimer = null;
  clearTimeout(showTimer);
  if (activeAnchor === anchor && isOpen()) {
    positionPopover(popover, anchor);
    return;
  }
  const delay = immediate || isOpen() ? 0 : SHOW_DELAY_MS;
  if (!delay) {
    showFor(anchor);
    return;
  }
  showTimer = setTimeout(() => {
    showTimer = null;
    showFor(anchor);
  }, delay);
}

/** Attach delegated QR hover/focus popover listeners once per document. */
export function watchQrPopovers() {
  if (initialized) return;
  initialized = true;

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const anchor = event.target?.closest?.("[data-qr]");
    if (!anchor) return;
    if (anchor === activeAnchor && isOpen()) {
      clearTimeout(hideTimer);
      hideTimer = null;
      return;
    }
    scheduleShow(anchor, false);
  });

  document.addEventListener("pointerout", (event) => {
    if (event.pointerType === "touch") return;
    const anchor = event.target?.closest?.("[data-qr]");
    if (!anchor) return;
    const next = event.relatedTarget;
    if (next && anchor.contains(next)) return;
    const nextAnchor = next?.closest?.("[data-qr]");
    if (nextAnchor && nextAnchor !== anchor) return;
    scheduleHide();
  });

  document.addEventListener("focusin", (event) => {
    const anchor = event.target?.closest?.("[data-qr]");
    if (!anchor) return;
    try {
      if (!anchor.matches(":focus-visible")) return;
    } catch {
      return;
    }
    scheduleShow(anchor, true);
  });

  document.addEventListener("focusout", (event) => {
    if (!activeAnchor) return;
    if (event.relatedTarget && (activeAnchor.contains(event.relatedTarget) || popover?.contains(event.relatedTarget))) return;
    hideNow();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) hideNow();
  });

  document.addEventListener("click", (event) => {
    if (!isOpen()) return;
    if (popover?.contains(event.target)) return;
    hideNow();
  });

  window.addEventListener("scroll", hideNow, { capture: true, passive: true });
  window.addEventListener("resize", hideNow, { passive: true });
  document.addEventListener("close", hideNow, true);
  document.addEventListener("visibilitychange", hideNow);
}
