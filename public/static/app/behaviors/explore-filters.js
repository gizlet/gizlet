// Without JS the disclosure follows one link at a time. Here it opens a draft over the list.
import { router } from "../nav.js";
import { href } from "../views/explore.js";

export function mount(root, signal) {
  const menu = root.querySelector(".filter-menu");
  const panel = root.querySelector(".filter-panel");
  if (!panel?.showModal) return;
  const phone = matchMedia("(max-width: 720px)");
  const choices = menu.querySelector(".filter-choices");
  const current = JSON.parse(choices.dataset.current);
  const totals = JSON.parse(choices.dataset.totals);
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "filter-toggle mobile-only";
  toggle.setAttribute("aria-haspopup", "dialog");
  toggle.append(...menu.querySelector("summary").childNodes);
  panel.querySelector(".filter-actions").before(choices);
  menu.replaceWith(toggle);
  const buttons = [...choices.querySelectorAll("a")].map((link) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = link.textContent;
    const { filter, value } = link.dataset;
    button.addEventListener("click", () => {
      if (filter === "picks") {
        draft.picks = Boolean(value);
        if (draft.picks && draft.library === "roms") draft.library = undefined;
      } else if (filter === "library") {
        draft.library = value || undefined;
        if (draft.library === "roms") draft.picks = false;
      } else {
        draft[filter] = value || undefined;
      }
      paint(true);
    });
    link.replaceWith(button);
    return { button, filter, value };
  });
  const apply = panel.querySelector("[data-apply]");
  const count = apply.querySelector("[role=status]");
  let draft;
  function paint(changed = false) {
    const idx = draft.picks ? 1 : draft.library === "store" ? 2 : draft.library === "roms" ? 3 : 0;
    const n = (tag) => totals[draft.platform ?? ""]?.[tag ?? ""]?.[idx] ?? 0;
    if (changed && draft.genre && !n(draft.genre)) draft.genre = undefined;
    for (const { button, filter, value } of buttons) {
      const selected = String(draft[filter] || "") === value;
      button.hidden = filter === "genre" && value !== "" && !selected && !n(value);
      button.setAttribute("aria-pressed", String(selected));
    }
    count.textContent = `(${n(draft.genre)})`;
  }

  function open() {
    draft = { ...current };
    paint();
    panel.showModal();
    choices.scrollTop = 0;
  }
  // A same-URL entry lets Back dismiss the draft. Applying replaces that entry with the result.
  toggle.addEventListener("click", () => {
    if (!history.state?.filters) {
      history.replaceState({ ...history.state, scroll: scrollY }, "");
      history.pushState({ ...history.state, filters: true }, "");
    }
    open();
  });
  panel.querySelector("[data-reset]").onclick = () => {
    draft = { ...current, picks: false, library: undefined, genre: undefined, platform: undefined };
    paint();
    choices.scrollTop = 0;
  };
  panel.querySelector("[data-close]").onclick = () => panel.close();
  panel.addEventListener("close", () => {
    if (panel.open) return;
    // WebKit does not focus the opener when it is tapped.
    if (phone.matches) toggle.focus({ preventScroll: true });
    if (history.state?.filters) history.back();
  }, { signal });
  apply.onclick = () => {
    if (href(draft) === location.pathname + location.search) return panel.close();
    router.navigate(href(draft), { replace: true });
  };
  function sync() {
    if (!phone.matches) {
      if (panel.open) panel.close();
      return;
    }
    if (history.state?.filters && !panel.open) open();
    else if (!history.state?.filters && panel.open) panel.close();
    const currentLink = root.querySelector(".explore-categories [aria-current]");
    if (currentLink) {
      const strip = currentLink.closest("nav");
      strip.scrollLeft += currentLink.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - currentLink.offsetWidth) / 2;
    }
  }
  sync();
  phone.addEventListener("change", sync, { signal });
  addEventListener("popstate", sync, { signal });
  signal.addEventListener("abort", () => panel.close(), { once: true });
}
