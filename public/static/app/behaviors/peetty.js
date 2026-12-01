export async function mount(main, signal) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { createPeetty } = await import("../../vendor/peetty-0.4.0/cdn/index.js");
  if (signal.aborted) return;
  const pet = createPeetty({
    figure: "miru",
    activity: "calm",
    language: main.ownerDocument.documentElement.lang.startsWith("zh") ? "zh" : "en",
    greet: false,
    chat: false,
    zIndex: 5,
  });
  signal.addEventListener("abort", () => pet.destroy(), { once: true });
  await pet.mount();
}
