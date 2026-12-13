import { notch } from "../sfx.js";

const DEPTH = 2.5;
const REST = 0.75;
const SMALLEST = 128;
const LIMB = Math.acos(1 / (DEPTH + 1));
/** A press on a tag hands the wheel's turn to the next page's wheel if it shows that soon after. */
const HANDOFF_MS = 3000;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const light = (angle) => Math.sqrt(Math.max(0, (Math.cos(angle) - Math.cos(LIMB)) / (1 - Math.cos(LIMB))));

/** Where the wheel had turned when a tag was pressed, so the next page's wheel turns on from there. */
let handoff = null;
/** The page's first wheel fades in as it is made; later ones, on pages changed in place, show at once. */
let first = true;

function place(link, angle) {
  link.style.setProperty("--wheel-turn", `${(-angle).toFixed(4)}rad`);
  link.style.setProperty("--wheel-light", light(angle).toFixed(3));
  link.toggleAttribute("data-behind", Math.abs(angle) > LIMB - 0.05);
}

export function mount(root, signal) {
  const list = root.querySelector(".tag-scroll");
  if (!list) return;
  const phone = matchMedia("(max-width: 720px)");
  let wheel;
  function switchLayout() {
    wheel?.abort();
    if (!phone.matches) {
      wheel = new AbortController();
      mountWheel(list, wheel.signal);
    }
  }
  switchLayout();
  phone.addEventListener("change", switchLayout, { signal });
  signal.addEventListener("abort", () => wheel?.abort(), { once: true });
}

function mountWheel(list, signal) {
  if (!first) list.setAttribute("data-instant", "");
  first = false;
  list.setAttribute("data-ready", "");
  const wheel = list.querySelector(".tag-wheel");
  const links = [...wheel.querySelectorAll(":scope > a")];
  const key = links.map((link) => link.textContent.trim()).join("\n");
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  let rows = [];
  let radius = 0;
  let range = 0;
  let rest = 0;
  let centred = 0;
  let size = "";
  let spinning = 0;
  let heading = null;

  const sized = () => `${list.clientWidth}x${list.clientHeight}:${links.map((link) => link.offsetHeight).join(",")}`;

  function paint() {
    if (list.hasAttribute("data-wheel")) {
      const turn = clamp(list.scrollTop, 0, range);
      links.forEach((link, index) => place(link, clamp((rows[index] - rows[0] - turn) / radius, -LIMB, LIMB)));
      return;
    }
    if (!list.hasAttribute("data-overflow")) return;
    const height = list.clientHeight;
    const extent = list.scrollHeight - height;
    const fade = Math.min(48, height / 3);
    const offset = clamp(list.scrollTop, 0, extent);
    list.style.setProperty("--fade-top", `${Math.min(fade, offset)}px`);
    list.style.setProperty("--fade-bottom", `${Math.min(fade, extent - offset)}px`);
  }

  function centredAt() {
    const turn = clamp(list.scrollTop, 0, range);
    let index = 0;
    while (index + 1 < rows.length && (rows[index] + rows[index + 1]) / 2 - rows[0] <= turn) index++;
    return index;
  }

  function turnTo(top) {
    stop();
    list.scrollTop = top;
    centred = centredAt();
    paint();
  }

  function stop() {
    cancelAnimationFrame(spinning);
    heading = null;
  }

  /** Turn the wheel to `top` over a moment, easing out, painting each step as it is set. */
  function spinTo(top) {
    if (heading === top) return;
    stop();
    const start = list.scrollTop;
    const distance = top - start;
    if (Math.abs(distance) < 1) return;
    heading = top;
    const duration = Math.min(650, 300 + Math.abs(distance) * 1.2);
    const began = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - began) / duration);
      list.scrollTop = start + distance * (1 - (1 - progress) ** 3);
      paint();
      if (progress < 1) spinning = requestAnimationFrame(step);
      else heading = null;
    };
    spinning = requestAnimationFrame(step);
  }

  function measure() {
    const turned = list.hasAttribute("data-wheel") ? list.scrollTop : null;
    list.removeAttribute("data-wheel");
    list.toggleAttribute("data-roomy", motion.matches);
    rows = links.map((link) => link.offsetTop + link.offsetHeight / 2);
    if (motion.matches) {
      list.setAttribute("data-wheel", "");
      if (list.clientHeight < SMALLEST) {
        list.removeAttribute("data-wheel");
        list.removeAttribute("data-roomy");
      }
    }
    if (list.hasAttribute("data-wheel")) {
      const height = list.clientHeight;
      radius = (height / 2) * (DEPTH + 2) / ((DEPTH + 1) * Math.sin(LIMB));
      range = Math.round(rows[rows.length - 1] - rows[0]);
      rest = Math.round(Math.min(REST * radius, range / 2));
      list.style.setProperty("--wheel-height", `${height}px`);
      list.style.setProperty("--wheel-radius", `${radius.toFixed(1)}px`);
      list.style.setProperty("--wheel-depth", `${(DEPTH * radius).toFixed(1)}px`);
      list.style.setProperty("--wheel-range", `${range}px`);
    }
    list.toggleAttribute("data-overflow", list.scrollHeight - list.clientHeight > 1);
    turnTo(turned ?? list.scrollTop);
    size = sized();
  }

  const centre = (index) => list.hasAttribute("data-wheel")
    ? rows[index] - rows[0]
    : links[index].offsetTop + links[index].offsetHeight / 2 - list.clientHeight / 2;

  measure();
  const active = links.findIndex((link) => link.hasAttribute("aria-current"));
  const wheeled = list.hasAttribute("data-wheel");
  const target = active >= 0 ? centre(active) : wheeled ? rest : null;
  const from = wheeled && handoff?.key === key && performance.now() - handoff.at < HANDOFF_MS ? handoff.top : null;
  handoff = null;
  if (from !== null && Math.abs(from - target) >= 1) {
    turnTo(from);
    spinTo(target);
  } else if (target !== null) turnTo(target);
  // Only a real change of size measures again: measuring sets the turn, which would stop a turn under way.
  const resize = new ResizeObserver(() => {
    if (sized() !== size) measure();
  });
  resize.observe(list);
  for (const link of links) resize.observe(link);
  list.addEventListener("scroll", () => {
    if (handoff?.key === key) handoff.top = list.scrollTop;
    paint();
    if (!list.hasAttribute("data-wheel") || centredAt() === centred) return;
    centred = centredAt();
    notch();
  }, { passive: true, signal });
  // Turning it by hand takes over from a turn under way.
  for (const type of ["wheel", "touchstart", "pointerdown"]) list.addEventListener(type, stop, { passive: true, signal });
  // A pressed tag (or "All tags") starts the wheel turning to it at once; the page it opens turns on.
  list.parentElement.addEventListener("click", (event) => {
    const link = event.target.closest?.("a[href]");
    if (!link || !list.hasAttribute("data-wheel") || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const index = links.indexOf(link);
    handoff = { key, top: list.scrollTop, at: performance.now() };
    spinTo(index >= 0 ? centre(index) : rest);
  }, { signal });
  list.addEventListener("focusin", (event) => {
    const index = links.indexOf(event.target);
    if (index >= 0 && event.target.matches(":focus-visible") && list.hasAttribute("data-wheel")) spinTo(centre(index));
  }, { signal });
  motion.addEventListener("change", measure, { signal });
  signal.addEventListener("abort", () => {
    resize.disconnect();
    stop();
  }, { once: true });
}
