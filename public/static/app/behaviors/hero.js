// Keep the handheld and the companion's perch in place. The cartridge, screen and link move together.
export function mount(root, signal) {
  const rig = root.querySelector(".stage .rig");
  const pager = rig?.querySelector(".hero-pager");
  if (!pager) return;

  const parts = (slide) => [".rig-cart", ".now", ".caption"].map((selector) => slide.querySelector(selector));
  const slides = [parts(rig), ...Array.from(rig.querySelectorAll("template[data-hero-slide]"), (t) => parts(t.content))];
  const position = pager.querySelector("[data-position]");
  const toggle = pager.querySelector("[data-toggle]");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let paused = motion.matches;
  let index = 0;
  let timer;

  function show(step) {
    const next = (index + step + slides.length) % slides.length;
    slides[index].forEach((el, i) => el.replaceWith(slides[next][i]));
    index = next;
    position.textContent = `${index + 1} / ${slides.length}`;
  }

  function playback() {
    clearInterval(timer);
    toggle.textContent = paused ? "▶" : "Ⅱ";
    toggle.setAttribute("aria-label", paused ? toggle.dataset.play : toggle.dataset.pause);
    if (paused || document.hidden) return;
    timer = setInterval(() => {
      // Pressing Play leaves focus on its button. Only pause over the artwork or a focused link.
      if (!rig.querySelector(".foothold:hover, .handheld:hover, .caption:hover, a:focus")) show(1);
    }, 7000);
  }

  function step(direction) {
    show(direction);
    playback(); // Give the chosen slide a full interval, even just before an automatic advance.
  }
  pager.querySelector("[data-prev]").addEventListener("click", () => step(-1), { signal });
  pager.querySelector("[data-next]").addEventListener("click", () => step(1), { signal });
  toggle.addEventListener("click", () => { paused = !paused; playback(); }, { signal });
  motion.addEventListener("change", () => { paused = motion.matches; playback(); }, { signal });
  document.addEventListener("visibilitychange", playback, { signal });
  signal.addEventListener("abort", () => clearInterval(timer));
  playback();
  pager.hidden = false;
}
