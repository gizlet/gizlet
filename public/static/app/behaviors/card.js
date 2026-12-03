// The card on gizlet.io/@<handle> (views/card.js): each face printed at the PNG's size, its foil lit on
// the CPU at rest, so the still card is its PNG (card-capture.js); pointing at it or dragging it leans
// it and lights the foil with WebGL as it moves. Pressing it, or Flip, turns it over. A finish whose
// colours the stylesheet cannot know (the prism's edge) is set on the element, which the CSP allows.
import { describe, FINISHES, foilCpu, foilGl, HEIGHT, loadAvatar, loadFonts, maskFace, printFace, REST, WIDTH } from "../fame-card.js";

/** Each face as printed: the PNG's size. */
const PRINT = { width: 2000, height: Math.round((2000 * HEIGHT) / WIDTH) };

export async function mount(root, signal) {
  const button = root.querySelector(".fame-card");
  const data = root.querySelector("#card-data");
  if (!button || !data) return;
  const card = JSON.parse(data.textContent);
  const bench = root.querySelector(".card-bench");
  const scene = root.querySelector(".card-scene");
  const turn = button.querySelector(".card-turn");
  const shadow = root.querySelector(".card-shadow");
  await loadFonts();
  const assets = { avatar: await loadAvatar(card.avatar_url) };
  if (signal.aborted) return;

  const finish = FINISHES[card.tier.index];
  button.style.setProperty("--edge", finish.edge);
  button.style.setProperty("--rim", finish.rim);
  button.style.setProperty("--base", finish.body[1]);
  for (const depth of [-1.5, -0.75, 0, 0.75, 1.5]) {
    const edge = document.createElement("span");
    edge.className = "card-edge";
    edge.style.setProperty("--depth", `${depth}px`);
    turn.prepend(edge);
  }

  // Each face: its print, its foil lit at rest (a 2D canvas, screened over the print) and, made when
  // the card first moves, its foil lit by WebGL.
  const faces = {};
  for (const side of ["front", "back"]) {
    const element = button.querySelector(`.card-face.card-${side}`);
    const print = element.querySelector(".print");
    const live = element.querySelector(".foil");
    const still = document.createElement("canvas");
    still.className = "foil still";
    live.after(still);
    faces[side] = { side, element, print, live, still, light: null, ready: false };
  }
  const paint = (face) => {
    const printed = printFace(face.side, card, assets, PRINT.width, PRINT.height);
    face.print.width = PRINT.width;
    face.print.height = PRINT.height;
    face.print.getContext("2d").drawImage(printed, 0, 0);
    const lit = foilCpu(maskFace(face.side, card, assets, PRINT.width, PRINT.height), card, face.side, REST);
    face.still.width = PRINT.width;
    face.still.height = PRINT.height;
    face.still.getContext("2d").drawImage(lit, 0, 0);
    face.ready = true;
  };
  const startLight = (face) => {
    if (face.light !== null) return face.light;
    face.light = foilGl(face.live) ?? false;
    if (face.light) face.light.load(maskFace(face.side, card, assets));
    return face.light;
  };

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let showBack = bench.dataset.side === "back";
  let angle = showBack ? 180 : 0;
  let startAngle = angle;
  let endAngle = angle;
  let flipTime = 0;
  let over = false;
  let targetX = REST.x;
  let targetY = REST.y;
  let leanX = REST.x;
  let leanY = REST.y;
  let frame = 0;
  let previous = 0;
  let press = null;
  let suppressClick = false;

  // The side shown first is drawn first; the other once the page has painted.
  paint(faces[showBack ? "back" : "front"]);
  bench.classList.add("drawn");
  setTimeout(() => !signal.aborted && paint(faces[showBack ? "front" : "back"]), 50);

  const label = () => `${describe(card)} · ${Math.cos((endAngle * Math.PI) / 180) < 0 ? "back" : "front"}`;
  button.setAttribute("aria-description", label());

  function wake() {
    if (!frame && !document.hidden && !signal.aborted) frame = requestAnimationFrame(draw);
  }

  function draw(now) {
    const elapsed = Math.min(50, now - (previous || now));
    previous = now;
    const aimX = over ? targetX : REST.x;
    const aimY = over ? targetY : REST.y;
    const smooth = reduced.matches ? 1 : 1 - Math.exp(-elapsed / 72);
    leanX += (aimX - leanX) * smooth;
    leanY += (aimY - leanY) * smooth;
    const long = Math.abs(endAngle - startAngle) > 200;
    const progress = reduced.matches ? 1 : Math.min(1, (now - flipTime) / (long ? 980 : 720));
    const ease = progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
    angle = startAngle + (endAngle - startAngle) * ease;
    const radians = (angle * Math.PI) / 180;
    const lift = Math.abs(Math.sin(radians / (long ? 2 : 1)));
    showBack = Math.cos(radians) < 0;
    const tilt = reduced.matches ? 0 : 1;
    button.style.transform = `rotateX(${-leanY * 14 * tilt}deg) rotateY(${leanX * 19 * tilt}deg)`;
    turn.style.transform = `translateY(${-lift * 16}px) translateZ(${lift * 30}px) rotateY(${angle}deg)`;
    faces.front.element.style.visibility = showBack ? "hidden" : "visible";
    faces.back.element.style.visibility = showBack ? "visible" : "hidden";
    shadow.style.transform = `translate(${-leanX * 8}px,${7 + leanY * 6 + lift * 12}px) scale(${1 - 0.66 * Math.abs(Math.sin(radians))},${1 - 0.08 * lift})`;
    button.style.setProperty("--shine", `${50 + (showBack ? -1 : 1) * leanX * 48 + Math.sin(radians) * 25}%`);
    const face = faces[showBack ? "back" : "front"];
    if (!face.ready) paint(face);
    const settling = Math.abs(aimX - leanX) + Math.abs(aimY - leanY) > 0.0005;
    const moving = over || settling || progress < 1;
    // Still, the card shows its foil as its PNG does; moving, as the light catches it.
    const light = moving ? startLight(face) : null;
    button.classList.toggle("moving", Boolean(light));
    if (light) light.draw(card, face.side, { x: (showBack ? -1 : 1) * leanX + Math.sin(radians) * 1.1, y: leanY });
    frame = moving ? requestAnimationFrame(draw) : 0;
    if (!frame) previous = 0;
  }

  function flip() {
    startAngle = angle;
    endAngle = Math.round(endAngle / 180) * 180 + 180;
    flipTime = performance.now();
    button.setAttribute("aria-description", label());
    wake();
  }

  function track(event) {
    const rect = scene.getBoundingClientRect();
    const unit = (value) => Math.max(-1, Math.min(1, value * 2 - 1));
    over = true;
    targetX = unit((event.clientX - rect.left) / rect.width);
    targetY = unit((event.clientY - rect.top) / rect.height);
    if (press && Math.hypot(event.clientX - press.left, event.clientY - press.top) > 7) suppressClick = true;
    wake();
  }

  const on = (target, type, handler) => target.addEventListener(type, handler, { signal });
  on(button, "pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    press = { left: event.clientX, top: event.clientY };
    suppressClick = false;
    button.setPointerCapture(event.pointerId);
    track(event);
  });
  on(button, "pointermove", (event) => {
    if (event.isPrimary && (press || event.pointerType === "mouse")) track(event);
  });
  on(button, "pointerleave", () => {
    if (!press) {
      over = false;
      wake();
    }
  });
  on(button, "pointerup", (event) => {
    press = null;
    if (event.pointerType !== "mouse") over = false;
    wake();
  });
  on(button, "pointercancel", () => {
    press = null;
    suppressClick = false;
    over = false;
    wake();
  });
  on(button, "click", (event) => {
    if (!suppressClick || !event.detail) flip();
    suppressClick = false;
  });
  for (const flipper of root.querySelectorAll(".card-flip")) on(flipper, "click", flip);
  on(document, "visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
    } else wake();
  });
  signal.addEventListener("abort", () => cancelAnimationFrame(frame));
  draw(performance.now());
}
