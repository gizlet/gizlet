// Quality report interactions stay link-first so a report remains usable without JavaScript.
// The Worker renders the selected package and the router re-renders it for `?file=` links.
export function mount(root, signal) {
  const page = root.querySelector("[data-quality-report]");
  if (!page) return;
  for (const link of page.querySelectorAll(".quality-package a")) {
    link.addEventListener("click", () => {
      page.dataset.loading = "1";
    }, { signal });
  }
  page.dataset.ready = "1";
}
