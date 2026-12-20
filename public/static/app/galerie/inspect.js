import { project, renderer, rotation } from "./draw.js";
import { clamp, position, smooth, wrap } from "./ui.js";

// The turntable gets its own context only on first inspection. Draw on demand,
// coalescing pointer events and flips in the same animation frame.
export function inspector(dialog, items, t, signal, quiet, { choose, ensure, night, fallback, resume }) {
  const view = dialog.querySelector(".gallery-view");
  const ground = view.querySelector(".gallery-shadow");
  const degrees = view.querySelector(".gallery-degrees");
  let stage, index, yaw, pitch, zoom, base, drag, flip, tap;
  let frame = 0;

  function request() {
    if (!frame && !signal.aborted && dialog.open && !document.hidden) {
      frame = requestAnimationFrame((now) => {
        try {
          draw(now);
        } catch {
          fallback();
        }
      });
    }
  }

  function draw(now) {
    frame = 0;
    if (signal.aborted || !dialog.open || document.hidden) return;
    const { model } = items[index];
    const width = view.clientWidth, height = view.clientHeight;
    if (!width || !height) return;
    if (flip) {
      const progress = quiet.matches ? 1 : clamp((now - flip.start) / 480, 0, 1);
      yaw = flip.yaw + Math.PI * smooth(progress);
      if (progress < 1) request();
      else flip = null;
    }
    const angle = wrap(Math.round(yaw * 180 / Math.PI), 360);
    degrees.textContent = `${position(index, items.length)}　·　${angle}°`;
    stage.begin(width, height);
    ground.hidden = !model.mesh;
    if (!model.mesh) return;
    const pose = rotation(pitch, yaw, .014);
    base ??= project(model.mesh, rotation(model.pitch, model.yaw, .014));
    const scale = Math.min((width - 82) / base.w, (height * .76 - 47) / base.h, height * .78 / model.extent) * zoom;
    const bounds = project(model.mesh, pose);
    const x = width * .5 - bounds.x * scale, y = height * .47 + bounds.y * scale;
    const size = Math.min(width * .65, bounds.w * scale * .85);
    ground.style.setProperty("transform", `translate(${(width - size) / 2}px,${height * .875 - 10}px) scale(${size / 114},1)`);
    ground.style.setProperty("opacity", clamp(.6 * bounds.h * scale / (height * .55), .2, .65));
    stage.draw(model.mesh, x, y, scale, pose, 1.045, night(), bounds);
  }

  function release() {
    if (drag && view.hasPointerCapture(drag.id)) view.releasePointerCapture(drag.id);
    drag = null;
    view.classList.remove("is-dragging");
  }

  function reset() {
    release();
    flip = tap = null;
    const { model } = items[index];
    yaw = model.yaw;
    pitch = model.pitch;
    zoom = 1;
    request();
  }

  function open(next) {
    index = wrap(next, items.length);
    const item = items[index];
    base = null;
    dialog.style.setProperty("--gallery-beam", item.model.color);
    dialog.setAttribute("aria-label", `${item.name} · ${t.inspect}`);
    dialog.querySelector("h2").textContent = item.name;
    dialog.querySelector("p").textContent = item.count;
    if (!dialog.open) dialog.showModal();
    try {
      stage ??= renderer(view.querySelector("canvas"), signal, request, fallback);
    } catch {
      fallback();
      return;
    }
    ensure(item);
    reset();
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    flip = tap = null;
    release();
  }

  const onClick = (name, action) => dialog.querySelector(`.gallery-${name}`)?.addEventListener("click", action, { signal });
  onClick("close", () => dialog.close());
  onClick("prev", () => open(index - 1));
  onClick("next", () => open(index + 1));
  onClick("accept", () => {
    dialog.close();
    choose(index, true);
  });
  onClick("reset", reset);
  onClick("flip", () => {
    flip = { start: performance.now(), yaw };
    request();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    stop();
    resume();
  }, { signal });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  }, { signal });
  dialog.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "+", "-", "="].includes(key)) return;
    event.preventDefault();
    if (key === "PageUp" || key === "PageDown") return open(index + (key === "PageUp" ? -1 : 1));
    if (key === "Home") return reset();
    flip = null;
    yaw += ({ ArrowRight: .22, ArrowLeft: -.22 }[key] ?? 0);
    pitch = clamp(pitch + ({ ArrowDown: .16, ArrowUp: -.16 }[key] ?? 0), -1.45, 1.45);
    zoom = clamp(zoom + ({ "+": .1, "=": .1, "-": -.1 }[key] ?? 0), .64, 1.52);
    request();
  }, { signal });
  view.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button") || event.button !== 0 || !event.isPrimary) return;
    flip = null;
    view.setPointerCapture(event.pointerId);
    view.classList.add("is-dragging");
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId, yaw, pitch };
  }, { signal });
  view.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    yaw = drag.yaw + dx * Math.PI * 2 / view.clientWidth;
    pitch = clamp(drag.pitch + dy * Math.PI / view.clientHeight, -1.45, 1.45);
    request();
  }, { signal });
  view.addEventListener("pointerup", (event) => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.moved && event.pointerType === "touch") {
      const now = performance.now();
      if (tap && now - tap.time < 350 && Math.hypot(tap.x - drag.x, tap.y - drag.y) < 30) reset();
      else tap = { time: now, x: drag.x, y: drag.y };
    } else tap = null;
    release();
  }, { signal });
  view.addEventListener("lostpointercapture", (event) => {
    if (drag?.id === event.pointerId) release();
  }, { signal });
  view.addEventListener("dblclick", (event) => {
    if (!event.target.closest("button")) reset();
  }, { signal });
  view.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode ? 16 : 1);
    zoom = clamp(zoom * Math.exp(-.0013 * delta), .64, 1.52);
    request();
  }, { passive: false, signal });
  const resize = new ResizeObserver(request);
  resize.observe(view);
  document.addEventListener("visibilitychange", () => document.hidden ? stop() : request(), { signal });
  signal.addEventListener("abort", () => {
    stop();
    resize.disconnect();
    if (dialog.open) dialog.close();
  }, { once: true });
  return { open, request };
}
