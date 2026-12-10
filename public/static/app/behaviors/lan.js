// gizlet.io/device/lan (views/lan.js): open the handheld with a ticket, or sign in as another account.
import { api, call, message, t } from "../auth.js";

export function mount(root, signal) {
  const form = root.querySelector("#lan");
  if (form) {
    const button = form.querySelector('button[type="submit"]');
    const label = button.textContent;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = t.lanOpening;
      message("");
      try {
        // The ticket rides in the fragment of the handheld's address, so no server or log sees it.
        const { url } = await api("POST", "/api/v1/me/lan/open", { k: form.k.value, n: form.n.value, r: form.r.value });
        // Left for another page meanwhile: stay there.
        if (signal.aborted) return;
        location.assign(url);
      } catch (err) {
        if (signal.aborted) return;
        message(err.message);
        button.disabled = false;
        button.textContent = label;
      }
    }, { signal });
  }

  const other = root.querySelector("#lan-switch");
  other?.addEventListener("click", async () => {
    other.disabled = true;
    const next = location.pathname + location.search;
    await call("/sign-out", {}).catch(() => {});
    if (signal.aborted) return;
    location.assign(`/login?${new URLSearchParams({ next })}`);
  }, { signal });
}
