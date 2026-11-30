// The home page's ticker: enough copies of its facts to fill the width, scrolling while it is on screen.
export function mount(root, signal) {
  const track = root.querySelector(".ticker .run");
  if (!track) return;
  const ticker = track.parentElement;
  const cycle = track.firstElementChild;
  const resize = new ResizeObserver(() => {
    const step = cycle.getBoundingClientRect().width;
    if (!step) return;
    const copies = Math.ceil(ticker.getBoundingClientRect().width / step) + 1;
    while (track.childElementCount < copies) track.append(cycle.cloneNode(true));
    while (track.childElementCount > copies) track.lastElementChild.remove();
    track.style.setProperty("--ticker-step", `${-step}px`);
  });
  resize.observe(ticker);
  resize.observe(cycle);

  let onScreen = false;
  const updatePlayback = () => track.classList.toggle("scrolling", onScreen && !document.hidden);
  const seen = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    updatePlayback();
  });
  seen.observe(ticker);
  document.addEventListener("visibilitychange", updatePlayback, { signal });
  signal.addEventListener("abort", () => {
    resize.disconnect();
    seen.disconnect();
  });
}
