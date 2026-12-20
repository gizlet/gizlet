import { html } from "../html.js";
import { edition, makeCase } from "./model.js";

const icons = {
  dismiss: "m6 6 12 12M6 18 18 6",
  hinge: "m2 4 10 2 10-2v15l-10 2-10-2zm10 2v15M5 9l4 .8m-4 3 4 .8m6-4.2 4-.8v5l-4 .8z",
  draw: "M4 5 7 2.5H18Q20 2.5 20 5v14q0 2-2 2H6q-2 0-2-2ZM7.5 7h9v7h-9ZM9 18h6",
  flip: "M7 7c-3 1-5 3-5 5s5 5 10 5 10-2 10-5-2-4-5-5M8 14l4 3-4 3M12 3v8",
  reset: "M4 10a8.25 8.25 0 1 1 2 7M4 4v6h6",
  details: "M4 12h16m-7-7 7 7-7 7",
};

const icon = (name) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const clamp = (x, min, max) => Math.max(min, Math.min(x, max));
const wrap = (angle) => ((angle % 360) + 360) % 360;
const radians = (angle) => angle * Math.PI / 180;
const blend = (a, b, t) => a + (b - a) * t;
function ease(value, start = 0, end = 1) {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

const poses = {
  closed: { yaw: 28, tilt: -9, open: 0, draw: 0, zoom: 1 },
  open: { yaw: 8, tilt: -5, open: 1, draw: 0, zoom: 1 },
  out: { yaw: 0, tilt: -2, open: 1, draw: 1, zoom: 1 },
};

function viewerMarkup(model, t) {
  return html`
    <div class="gbx-stage">
      <div class="gbx-bar">
        <span class="gbx-wordmark" aria-hidden="true"></span>
        <span class="gbx-angle" aria-hidden="true"></span>
        <button type="button" data-case-action="dismiss" aria-label="${t.dismiss}" autofocus>${icon("dismiss")}</button>
      </div>
      <div class="gbx-scene" tabindex="0" role="group" aria-label="${t.rotate}"></div>
      <div class="gbx-hint" role="status"></div>
    </div>
    <div class="gbx-menu">
      <div class="gbx-heading">
        <div><span>${edition(model)}</span><h2 id="gbx-title">${model.name}</h2></div>
        <a href="${model.path}">${t.details} ${icon("details")}</a>
      </div>
      <div class="gbx-controls">
        <button type="button" data-case-action="hinge">${icon("hinge")}<span></span></button>
        <button type="button" data-case-action="draw">${icon("draw")}<span>${t.draw}</span></button>
        <button type="button" data-case-action="flip">${icon("flip")}<span>${t.flip}</span></button>
        <button type="button" data-case-action="reset" aria-label="${t.reset}" title="${t.reset}">${icon("reset")}<span>${t.reset}</span></button>
      </div>
    </div>`;
}

// All transforms are relative to the scale of the closed case. The door pivots
// about the seam, 36 units forward of the centre and 300 to the left.
function renderer(scene, angle, model, volume) {
  const seat = volume.querySelector(".gbx-seat");
  const chip = volume.querySelector(".gbx-chip");
  const shadow = volume.querySelector(".gbx-shadow");
  const style = volume.style;
  return ({ yaw, tilt, open, draw, zoom }) => {
    const width = scene.clientWidth;
    const height = scene.clientHeight;
    if (!width || !height) return;
    const closed = Math.min(width / 790, height / (model.height * 1.23));
    const spread = Math.min(width / 1360, height / (model.height * 1.3));
    const scale = blend(closed, spread, ease(open, 0, 0.68)) * zoom;
    const arm = 162 * open;
    const shift = 300 * Math.max(0, -Math.cos(radians(arm)));
    style.setProperty("perspective", `${closed * 3760}px`);
    style.setProperty("--gbx-scale", scale);
    style.setProperty("--gbx-turn", `${-arm}deg`);
    style.setProperty("--gbx-shift", `${shift}px`);
    style.setProperty("--gbx-yaw", `${yaw * (1 - draw)}deg`);
    style.setProperty("--gbx-tilt", `${tilt * (1 - draw)}deg`);
    style.setProperty("--gbx-roll", `${-1.5 * (1 - open)}deg`);
    style.setProperty("--gbx-light", `${50 - 40 * Math.sin(radians(yaw - tilt))}%`);
    style.setProperty("--gbx-paper", 0.55 + 0.45 * ease(open, 0.47, 0.97));
    style.setProperty("--gbx-shade", draw * 0.68);

    // Pull the cartridge clear of the tray before centring and turning it.
    const lifted = Math.min(width / 810, height / (model.cartridge.height * 1.36)) / spread;
    const size = blend(0.7, lifted, draw);
    const x = -shift * ease(draw, 0.18, 0.92);
    const y = -41 * Math.sin(Math.PI * draw);
    const z = 25 + 420 * ease(draw, 0, 0.76);
    seat.style.transform = `translate3d(${x}px, ${y}px, ${z}px) scale3d(${size}, ${size}, ${size})`;
    chip.style.transform = `translateZ(5px) rotateX(${tilt * draw}deg) rotateY(${yaw * draw}deg) rotateZ(${-2 * draw}deg)`;
    shadow.style.transform = `translate(-50%, -50%) scaleX(${1 + 0.51 * open})`;
    angle.textContent = `${wrap(Math.round(yaw))}°`;
  };
}

export function showViewer(model, t, { unbox, night, reduced, onClose }) {
  const dialog = document.createElement("dialog");
  dialog.className = "gbx-viewer";
  dialog.setAttribute("aria-labelledby", "gbx-title");
  dialog.dataset.light = night ? "night" : "ivory";
  dialog.insertAdjacentHTML("afterbegin", viewerMarkup(model, t).toString());
  const find = (selector) => dialog.querySelector(selector);
  const scene = find(".gbx-scene");
  const volume = makeCase(model, t, true);
  scene.append(volume);
  const paint = renderer(scene, find(".gbx-angle"), model, volume);
  const hinge = find('[data-case-action="hinge"]');
  const draw = find('[data-case-action="draw"]');
  const flip = find('[data-case-action="flip"]');
  let state = unbox ? "open" : "closed";
  let pose = { ...poses.closed };
  let destination = poses.closed;
  let drag = null;
  let frame = 0;

  function labels() {
    dialog.dataset.case = state;
    hinge.querySelector("span").textContent = state === "closed" ? t.unbox : state === "open" ? t.shut : t.insert;
    hinge.querySelector("path").setAttribute("d", state === "out" ? icons.draw : icons.hinge);
    hinge.setAttribute("aria-expanded", String(state !== "closed"));
    if (document.activeElement === draw || document.activeElement === flip) hinge.focus({ preventScroll: true });
    draw.hidden = state !== "open";
    flip.hidden = state === "open";
    find(".gbx-hint").textContent = t[state];
  }

  function endDrag() {
    if (drag && scene.hasPointerCapture(drag.id)) scene.releasePointerCapture(drag.id);
    drag = null;
    scene.classList.remove("gbx-turning");
  }

  // Finishing an interrupted motion keeps a rapidly reselected action from
  // extracting through a half-closed lid or leaving the model between states.
  function settle() {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    pose = { ...destination };
    paint(pose);
  }

  function animate(goal, duration) {
    endDrag();
    cancelAnimationFrame(frame);
    destination = goal;
    const from = { ...pose, yaw: goal.yaw + wrap(pose.yaw - goal.yaw + 180) - 180 };
    const start = performance.now();
    const opening = goal.open > from.open;
    const closing = goal.open < from.open;
    const inserting = goal.draw < from.draw;
    function tick(now) {
      const progress = reduced.matches ? 1 : clamp((now - start) / duration, 0, 1);
      const t = ease(progress);
      // Face the cartridge forward before lowering it into the cutout.
      const rotate = opening || inserting ? ease(progress, 0, 0.42) : closing ? ease(progress, 0.58, 1) : t;
      const turn = opening ? ease(progress, 0.25, 1) : closing ? ease(progress, 0, 0.74) : t;
      pose = {
        yaw: blend(from.yaw, goal.yaw, rotate),
        tilt: blend(from.tilt, goal.tilt, rotate),
        open: blend(from.open, goal.open, turn),
        draw: blend(from.draw, goal.draw, inserting ? ease(progress, 0.28, 1) : t),
        zoom: blend(from.zoom, goal.zoom, t),
      };
      paint(pose);
      frame = progress < 1 ? requestAnimationFrame(tick) : 0;
    }
    tick(start);
  }

  function act(action) {
    if (action === "dismiss") {
      dialog.close();
    } else if (action === "reset") {
      animate(poses[state], 380);
    } else if (action === "flip" && state !== "open") {
      settle();
      const base = poses[state];
      const front = Math.cos(radians(pose.yaw - base.yaw)) >= 0;
      animate({ ...base, zoom: pose.zoom, yaw: base.yaw + (front ? 180 : 0) }, 550);
    } else if (action === "hinge" || (action === "draw" && state === "open")) {
      settle();
      const previous = state;
      state = action === "draw" ? "out" : state === "open" ? "closed" : "open";
      labels();
      animate(poses[state], state === "out" || previous === "out" ? 540 : 870);
    }
  }

  function rotate(yaw, tilt) {
    const spread = state === "open";
    pose.yaw = spread ? clamp(yaw, -21, 32) : yaw;
    pose.tilt = spread ? clamp(tilt, -21, 21) : clamp(tilt, -62, 62);
    paint(pose);
  }

  scene.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    settle();
    scene.setPointerCapture(event.pointerId);
    scene.classList.add("gbx-turning");
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: pose.yaw, tilt: pose.tilt };
  });
  scene.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    rotate(
      drag.yaw + (event.clientX - drag.x) * 360 / scene.clientWidth,
      drag.tilt - (event.clientY - drag.y) * 155 / scene.clientHeight,
    );
  });
  scene.addEventListener("lostpointercapture", endDrag);
  scene.addEventListener("dblclick", () => act("reset"));
  scene.addEventListener("wheel", (event) => {
    if (event.ctrlKey || frame) return;
    event.preventDefault();
    pose.zoom = clamp(pose.zoom * Math.exp(-0.001 * event.deltaY), 0.72, 1.28);
    paint(pose);
  }, { passive: false });

  dialog.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey) return;
    const delta = { ArrowRight: [15, 0], ArrowLeft: [-15, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[event.key];
    const command = { home: "reset", x: "hinge", f: "flip" }[event.key.toLowerCase()];
    if (!delta && !command) return;
    event.preventDefault();
    if (delta) {
      settle();
      rotate(pose.yaw + delta[0], pose.tilt + delta[1]);
    } else if (!event.repeat) act(command);
  });
  dialog.addEventListener("click", (event) => {
    const button = event.target.closest("[data-case-action]");
    if (button) return act(button.dataset.caseAction);
    if (event.target.closest("a") && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      dialog.close(); // Leave the real pageOf() link to router.js.
    }
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });

  const resize = new ResizeObserver(() => paint(pose));
  function dispose() {
    dialog.removeEventListener("close", dispose);
    cancelAnimationFrame(frame);
    resize.disconnect();
    endDrag();
    if (dialog.open) dialog.close();
    dialog.remove();
    onClose();
  }
  dialog.addEventListener("close", dispose);
  document.body.append(dialog);
  dialog.showModal();
  labels();
  resize.observe(scene);
  if (unbox) animate(poses.open, 870);
  else paint(pose);
  return dispose;
}
