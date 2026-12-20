import { caseMessages } from "../cases/messages.js";
import { makeCase, readModel } from "../cases/model.js";
import { showViewer } from "../cases/viewer.js";

const SLOT = "[data-game-box][data-model]";

function nightLighting(root) {
  const gallery = root.querySelector("[data-light]");
  if (gallery) return gallery.dataset.light === "night";
  try {
    return localStorage.getItem("gizlet-platform-light") === "night";
  } catch {
    return false;
  }
}

function preview(model, messages, reduced) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "gbx-take";
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-label", messages.inspect(model.name));
  const volume = makeCase(model, messages);
  button.append(volume);
  button.insertAdjacentHTML("beforeend", `<svg class="gbx-zoom" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>
  </svg>`);

  // A touch scroll over the shelf must remain a scroll. Only the modal captures a drag.
  button.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || reduced.matches) return;
    const rect = button.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    volume.style.setProperty("--gbx-yaw", `${15 + x * 23}deg`);
    volume.style.setProperty("--gbx-tilt", `${-3 - y * 12}deg`);
    volume.style.setProperty("--gbx-light", `${8 + x * 89}%`);
  });
  button.addEventListener("pointerleave", () => {
    for (const key of ["--gbx-yaw", "--gbx-tilt", "--gbx-light"]) volume.style.removeProperty(key);
  });
  return button;
}

export function mount(root, signal) {
  if (signal.aborted || !window.HTMLDialogElement?.prototype.showModal || !window.ResizeObserver ||
      !window.CSS?.supports("transform-style", "preserve-3d")) return;

  const messages = caseMessages(document.documentElement.lang);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const boxes = new Map();
  let viewer;

  // Observing each slot also catches a hidden layout being revealed or resized.
  const resize = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      const box = boxes.get(target);
      const { width, height } = contentRect;
      if (!box || !width || !height) continue;
      const scale = Math.min(width / 747, height / (box.model.height * 1.215));
      const style = box.button.firstElementChild.style;
      style.setProperty("--gbx-scale", scale);
      style.setProperty("perspective", `${scale * 3100}px`);
    }
  });

  function remove(slot) {
    const box = boxes.get(slot);
    if (!box) return;
    if (viewer?.slot === slot) viewer.dispose();
    resize.unobserve(slot);
    boxes.delete(slot);
    if (slot.firstElementChild === box.button) slot.replaceChildren(...box.fallback);
  }

  function enhance(slot) {
    const source = slot.dataset.model;
    const box = boxes.get(slot);
    if (box && box.source === source && slot.firstElementChild === box.button) return;
    remove(slot);
    const model = readModel(source, messages);
    if (!model) return;
    const button = preview(model, messages, reduced);
    boxes.set(slot, { button, model, source, fallback: [...slot.childNodes] });
    slot.replaceChildren(button);
    resize.observe(slot);
  }

  // A library update can replace just one article, or the entire featured list,
  // without running the router again. Ignore mutations inside the model itself.
  const changes = new MutationObserver((records) => {
    for (const slot of boxes.keys()) {
      if (!root.contains(slot) || !slot.matches(SLOT)) remove(slot);
    }
    for (const { target, addedNodes } of records) {
      if (target.matches(SLOT) && root.contains(target)) enhance(target);
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || !root.contains(node) || node.matches(".gbx-take")) continue;
        if (node.matches(SLOT)) enhance(node);
        node.querySelectorAll(SLOT).forEach(enhance);
      }
    }
  });
  root.querySelectorAll(SLOT).forEach(enhance);
  changes.observe(root, { childList: true, subtree: true, attributeFilter: ["data-model", "data-game-box"] });

  root.addEventListener("click", (event) => {
    const origin = event.target.closest?.(".gbx-take, [data-unbox]");
    if (!origin || event.defaultPrevented || viewer) return;
    const unbox = origin.hasAttribute("data-unbox");
    const slot = unbox ? origin.closest("article[data-feature-item]")?.querySelector(SLOT) : origin.closest(SLOT);
    const box = boxes.get(slot);
    if (!box) return;
    event.preventDefault();
    const dispose = showViewer(box.model, messages, {
      unbox, night: nightLighting(root), reduced,
      onClose() {
        viewer = null;
        if (!signal.aborted && origin.isConnected && !document.querySelector("dialog[open]")) {
          origin.focus({ preventScroll: true });
        }
      },
    });
    viewer = { slot, dispose };
  }, { signal });

  signal.addEventListener("abort", () => {
    changes.disconnect();
    resize.disconnect();
    viewer?.dispose();
    for (const slot of boxes.keys()) remove(slot);
  }, { once: true });
}
