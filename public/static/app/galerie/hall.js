import { modelFor } from "./models.js";
import { project, renderer, rotation } from "./draw.js";
import { inspector } from "./inspect.js";
import { clamp, createGallery, position, smooth, wrap } from "./ui.js";

// The router replaces <main> on a filter change. Pass only numbers and strings
// across that boundary, never DOM nodes, in-flight requests or rendering contexts.
let handoff;
const distance = (delta, length) => wrap(delta + length / 2, length) - length / 2;
const pairs = (width) => width >= 1030 ? 4 : width >= 798 ? 3 : width >= 536 ? 2 : 1;

function measure(cabinet, count) {
  const width = cabinet.clientWidth, height = cabinet.clientHeight;
  if (!width || !height) return null;
  const small = matchMedia("(max-width: 740px)").matches;
  const depth = Math.min(pairs(width), Math.max(1, Math.ceil((count - 1) / 2)));
  const usable = width - (small ? 10 : 87);
  const middle = Math.min(usable * .425, small ? 178 : 222);
  const step = Math.min(middle * .88, (usable - middle) / (depth * 2));
  const base = height - parseFloat(getComputedStyle(cabinet).getPropertyValue("--gallery-ground"));
  cabinet.style.setProperty("--gallery-plinth", `${Math.round(middle * .98)}px`);
  return { width, height, small, depth, middle, step, base };
}

// Lay out hit targets, consoles and shadows from the same continuous position.
// Only the centre model and the one under the pointer change pose at rest.
function arrange(item, layout, offset, time, lift, axis, bob, night) {
  const { width, small, depth, middle, step, base } = layout;
  const { button, shadow, model } = item;
  const radius = Math.abs(offset), side = Math.sign(offset);
  const dim = clamp(1 - (radius - depth) * 2, 0, 1);
  if (dim < .04) {
    button.hidden = shadow.hidden = true;
    return;
  }
  button.hidden = false;
  shadow.hidden = !model.mesh;
  const focus = smooth(Math.max(0, 1 - radius));
  const gap = Math.sin(Math.min(1, radius) * Math.PI / 2);
  const center = width * .5 + step * offset + side * gap * (middle - step) * .5;
  const slot = Math.round(Math.max(48, step + (middle - step) * focus - 2));
  button.style.setProperty("width", `${slot}px`);
  button.style.setProperty("transform", `translate3d(${(center - slot / 2).toFixed(1)}px,0,0)`);
  button.style.setProperty("opacity", dim);
  if (!model.mesh) return;

  const yaw = model.yaw * focus - (1 - focus) * side * (.36 + .06 * Math.min(3, radius))
    + lift * axis * .2 + focus * Math.sin(time * .72) * .079;
  const pitch = model.pitch + .028 * (1 - focus) + lift * bob * .11 + focus * Math.sin(time * .92) * .022;
  const roll = .033 * focus - (1 - focus) * side * .038;
  if (item.yaw !== yaw || item.pitch !== pitch || item.roll !== roll) {
    item.yaw = yaw;
    item.pitch = pitch;
    item.roll = roll;
    item.pose = rotation(pitch, yaw, roll);
    item.bounds = project(model.mesh, item.pose);
  }
  const { bounds, pose } = item;
  const sideScale = 1 - Math.min(3, Math.max(0, radius - 1)) * .059;
  const maxWidth = (step * .862 * sideScale * (1 - focus) + middle * .88 * focus) * (1 + .06 * lift * (1 - focus));
  const heroHeight = small ? Math.min(base - 58, middle * .81) : 134;
  const maxHeight = Math.min(79, step * .74) * sideScale * (1 - focus) + heroHeight * focus;
  const scale = Math.min(maxWidth / bounds.w, maxHeight / bounds.h) * (.7 + .3 * dim);
  const recession = Math.min(1, (radius / 4) ** 2);
  const bottom = base - 4 - 6 * focus - 4 * lift - 3 * focus * Math.sin(time * 1.7) - 8 * recession;
  const x = center - bounds.x * scale, y = bottom + bounds.bottom * scale;
  const size = Math.max(28, bounds.w * scale * (.97 - .17 * focus));
  const translate = `translate3d(${(center - size / 2).toFixed(1)}px,${(base - 12 - 7 * recession).toFixed(1)}px,0)`;
  shadow.style.setProperty("transform", `${translate} scale(${(size / 114).toFixed(2)},${(.44 + .45 * focus).toFixed(2)})`);
  shadow.style.setProperty("opacity", dim * (.62 + .11 * focus - .19 * lift));
  const power = (night ? .77 : .93) + (night ? .27 : .08) * focus - .022 * radius + .08 * lift;
  return { radius, mesh: model.mesh, x, y, scale, pose, power: power * (.5 + .5 * dim), bounds };
}

export async function openGallery(selector, entries, selected, t, signal, options) {
  const items = entries.map((entry) => ({ ...entry, model: modelFor(entry.platform, signal) }));
  const count = items.length;
  const quiet = matchMedia("(prefers-reduced-motion: reduce)");
  const order = items.map((item) => item.platform).join(",");
  const previous = handoff?.order === order && handoff.href === location.href && performance.now() - handoff.at < 3000 ? handoff : null;
  handoff = null;
  let cursor = !quiet.matches && previous ? previous.cursor : selected;
  let target = cursor + distance(selected - cursor, count);
  let destination = selected;
  let wheel = previous?.wheel ?? 0, wheelAt = previous?.wheelAt ?? 0;
  let night = options.night;
  let hover = -1, axis = 0, bob = 0, drag, dragEnd = 0;
  let visible = true, frame = 0, idle = 0, last = 0, restore = 0;
  let pending, layout, focusAfterDraw;

  // Wait for the initial row only. A phone normally needs three models. Nearby
  // consoles are loaded as they come into view, including on the turntable.
  const depth = pairs(selector.clientWidth);
  // During a handoff draw the already cached row immediately, even when a
  // previously unseen platform is about to appear at the edge.
  const initial = items.filter((item, i) => item.active || (!previous && Math.abs(distance(i - cursor, count)) < depth + .5));
  await Promise.all(initial.map((item) => item.model.load()));
  if (signal.aborted) return;
  const root = createGallery(items, t);
  const hall = root.querySelector(".gallery-hall");
  const cabinet = hall.querySelector(".gallery-cabinet");
  const dialog = root.querySelector("dialog");
  const stage = renderer(cabinet.querySelector("canvas"), signal, request, options.fallback);
  const inspect = inspector(dialog, items, t, signal, quiet, {
    choose, ensure, night: () => night, fallback: options.fallback,
    resume() {
      hover = -1;
      request();
    },
  });

  function ensure(item) {
    if (item.model.mesh || item.loading) return;
    item.loading = true;
    item.model.load().then(() => {
      if (signal.aborted) return;
      request();
      inspect.request();
    }, options.fallback);
  }

  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(idle);
    frame = idle = 0;
  }

  function awake() {
    return visible && !signal.aborted && !dialog.open && !document.hidden && root.isConnected;
  }

  function request() {
    clearTimeout(idle);
    if (!frame && awake()) frame = requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = 0;
    if (!awake()) return;
    const elapsed = clamp((now - last) / 1000, 1 / 150, .08);
    last = now;
    if (!drag) {
      cursor = quiet.matches || Math.abs(target - cursor) < .002 ? target : cursor + (target - cursor) * (1 - Math.exp(-elapsed * 14));
    }
    const lively = !quiet.matches && stage.gpu && !drag;
    try {
      draw(lively ? now / 1000 : 0);
    } catch {
      options.fallback();
      return;
    }
    if (!drag && cursor !== target) request();
    else if (lively) idle = setTimeout(request, 50);
  }

  function draw(time) {
    layout ??= measure(cabinet, count);
    if (!layout) return;
    stage.begin(layout.width, layout.height);
    const queue = [];
    items.forEach((item, index) => {
      const offset = distance(index - cursor, count);
      const lift = hover === index && !drag && !quiet.matches ? 1 : 0;
      const pose = arrange(item, layout, offset, time, lift, axis, bob, night);
      if (pose) queue.push(pose);
      else if (!item.button.hidden) ensure(item);
    });
    if (focusAfterDraw && !focusAfterDraw.hidden) {
      focusAfterDraw.focus({ preventScroll: true });
      focusAfterDraw = null;
    }
    queue.sort((a, b) => b.radius - a.radius);
    for (const { mesh, x, y, scale, pose, power, bounds } of queue) {
      stage.draw(mesh, x, y, scale, pose, power, night, bounds);
    }
  }

  function light() {
    root.dataset.light = night ? "night" : "ivory";
    for (const lamp of root.querySelectorAll(".gallery-lamp")) {
      lamp.title = night ? t.day : t.night;
      lamp.setAttribute("aria-label", lamp.title);
      lamp.setAttribute("aria-pressed", String(night));
    }
    request();
    inspect.request();
  }

  function choose(index, focus = false) {
    const next = wrap(index, count);
    hover = -1;
    target = cursor + distance(next - cursor, count);
    request();
    if (focus) focusAfterDraw = items[next].button;
    if (next === destination) return;
    destination = next;
    const { link } = items[next];
    const active = document.activeElement;
    const control = !focus && ["prev", "next"].find((name) => active?.classList.contains(`gallery-${name}`));
    pending = { href: link.href, focus: focus || hall.contains(active), control };
    // If navigation fails, roll back to the page that is still on screen.
    clearTimeout(restore);
    restore = setTimeout(() => {
      pending = null;
      destination = selected;
      target = cursor + distance(selected - cursor, count);
      request();
    }, 3000);
    link.click();
  }

  root.style.setProperty("--gallery-beam", items[selected].model.color);
  hall.querySelector(".gallery-index").textContent = position(selected, count);
  for (const lamp of root.querySelectorAll(".gallery-lamp")) {
    lamp.addEventListener("click", () => {
      night = !night;
      options.setNight(night);
      light();
    }, { signal });
  }
  hall.querySelector(".gallery-list").addEventListener("click", options.showList, { signal });
  hall.querySelector(".gallery-prev")?.addEventListener("click", () => choose(destination - 1), { signal });
  hall.querySelector(".gallery-next")?.addEventListener("click", () => choose(destination + 1), { signal });
  hall.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const to = { ArrowLeft: destination - 1, ArrowRight: destination + 1, Home: 0, End: count - 1 };
    if (Object.hasOwn(to, event.key)) {
      event.preventDefault();
      choose(to[event.key], true);
    }
  }, { signal });
  cabinet.addEventListener("click", (event) => {
    if (event.detail && performance.now() < dragEnd) return;
    const button = event.target.closest(".gallery-exhibit");
    if (!button) return;
    const index = Number(button.dataset.index);
    if (index === selected && destination === selected) {
      stop();
      inspect.open(index);
    } else choose(index, true);
  }, { signal });
  cabinet.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || !layout || count < 2) return;
    drag = { origin: cursor, x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
  }, { signal });
  cabinet.addEventListener("pointermove", (event) => {
    if (drag?.id === event.pointerId) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy)) return;
        drag.moved = true;
        cabinet.setPointerCapture(event.pointerId);
        cabinet.classList.add("is-dragging");
        hover = -1;
      }
      if (layout) cursor = target = drag.origin - dx / layout.step;
    } else if (!drag && event.pointerType !== "touch" && !quiet.matches) {
      const button = event.target.closest(".gallery-exhibit");
      hover = button ? Number(button.dataset.index) : -1;
      if (button) {
        const rect = button.getBoundingClientRect();
        axis = clamp(2 * (event.clientX - rect.left) / rect.width - 1, -1, 1);
        bob = clamp(2 * (event.clientY - rect.top) / rect.height - 1, -1, 1);
      }
    } else return;
    request();
  }, { signal });
  cabinet.addEventListener("pointerleave", () => {
    hover = -1;
    request();
  }, { signal });
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    const { origin, moved } = drag;
    drag = null;
    cabinet.classList.remove("is-dragging");
    if (!moved) return request();
    dragEnd = performance.now() + 300;
    const delta = cursor - origin;
    const shift = Math.abs(delta) > .25 ? Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta))) : 0;
    choose(event.type === "pointerup" ? Math.round(origin) + shift : destination);
  }
  for (const type of ["pointercancel", "pointerup"]) window.addEventListener(type, endDrag, { signal });
  // Touch starts with implicit capture on the button. Its loss while we move
  // capture to the cabinet is the beginning of a swipe, not its end.
  cabinet.addEventListener("lostpointercapture", (event) => {
    if (event.target === cabinet) endDrag(event);
  }, { signal });
  cabinet.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.metaKey || count < 2) return;
    const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
    if (!dx || (!event.shiftKey && Math.abs(dx) < Math.abs(event.deltaY))) return;
    event.preventDefault();
    const now = performance.now();
    if (now - wheelAt > 240) wheel = 0;
    wheelAt = now;
    if (Math.abs(wheel) > 55) return;
    wheel += dx * (event.deltaMode ? 16 : 1);
    if (Math.abs(wheel) > 55) choose(destination + Math.sign(wheel));
  }, { passive: false, signal });

  const resize = new ResizeObserver(() => {
    layout = null;
    request();
  });
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) request();
    else stop();
  });
  document.addEventListener("visibilitychange", () => document.hidden ? stop() : request(), { signal });
  quiet.addEventListener("change", request, { signal });
  signal.addEventListener("abort", () => {
    if (pending) handoff = { ...pending, order, cursor, wheel, wheelAt, at: performance.now() };
    if (drag && cabinet.hasPointerCapture(drag.id)) cabinet.releasePointerCapture(drag.id);
    clearTimeout(restore);
    stop();
    resize.disconnect();
    visibility.disconnect();
    root.remove();
  }, { once: true });
  selector.append(root);
  resize.observe(cabinet);
  visibility.observe(hall);
  if (options.focus || previous?.focus) {
    focusAfterDraw = previous?.control ? hall.querySelector(`.gallery-${previous.control}`) : items[selected].button;
  }
  light();
  draw(quiet.matches || !stage.gpu ? 0 : performance.now() / 1000);
  if (!layout || !Number.isFinite(layout.base)) throw Error("Gallery layout unavailable");
}
