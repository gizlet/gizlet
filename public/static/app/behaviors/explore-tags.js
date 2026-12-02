export function mount(root, signal) {
  const list = root.querySelector(".tag-scroll");
  if (!list) return;
  const links = [...list.children];
  let centers;

  function paint() {
    const height = list.clientHeight;
    const range = list.scrollHeight - height;
    list.toggleAttribute("data-overflow", range > 1);
    if (!height || range <= 1) return;

    const depth = Math.min(48, height / 3);
    const offset = Math.max(0, Math.min(list.scrollTop, range));
    const above = Math.min(depth, offset);
    const below = Math.min(depth, range - offset);
    list.style.setProperty("--fade-top", `${above}px`);
    list.style.setProperty("--fade-bottom", `${below}px`);
    links.forEach((link, index) => {
      const position = centers[index] - offset;
      const edge = Math.max(0, above - position, below - (height - position));
      link.style.setProperty("--tag-scale", (1 - 0.18 * Math.min(1, edge / depth)).toFixed(3));
    });
  }

  function measure() {
    centers = links.map((link) => link.offsetTop + link.offsetHeight / 2);
    paint();
  }

  const active = list.querySelector("[aria-current]");
  if (active) list.scrollTop = active.offsetTop + (active.offsetHeight - list.clientHeight) / 2;
  measure();
  const resize = new ResizeObserver(measure);
  resize.observe(list);
  for (const link of links) resize.observe(link);
  list.addEventListener("scroll", paint, { passive: true, signal });
  signal.addEventListener("abort", () => resize.disconnect(), { once: true });
}
