// A cloud profile's page (views/cloud.js): renaming it, restoring an older revision, and deleting
// it, through /api/v1/me/cloud (src/api.ts). The page is rendered signed in.
import { api, fmt, message, t } from "../auth.js";
import { router } from "../nav.js";

export function mount(root, signal) {
  const document = root.ownerDocument;
  const page = root.querySelector(".cloud");
  const id = page.dataset.id;
  const path = `/api/v1/me/cloud/profiles/${id}`;

  let hideToast;
  /** A message, on whichever page is showing: restoring opens the page again. */
  function say(text) {
    message(text);
    const toast = document.querySelector("#message");
    toast.classList.add("on");
    clearTimeout(hideToast);
    hideToast = setTimeout(() => toast.classList.remove("on"), 6000);
  }

  async function busy(button, action) {
    button.disabled = true;
    try {
      await action();
    } catch (err) {
      say(err.message);
    } finally {
      button.disabled = false;
    }
  }

  const rename = root.querySelector("#cloud-rename");
  rename.addEventListener("submit", (e) => {
    e.preventDefault();
    busy(rename.querySelector('button[type="submit"]'), async () => {
      const name = rename.elements.name.value.trim();
      if (!name) return;
      const profile = await api("PATCH", path, { name });
      // Another page may be showing by now, in the same <main>: leave it alone.
      if (signal.aborted) return;
      root.querySelector("#cloud-name").textContent = profile.name;
      say(t.saved);
    });
  }, { signal });

  for (const button of root.querySelectorAll(".restore")) {
    button.addEventListener("click", () => {
      const revision = Number(button.dataset.revision);
      if (!confirm(fmt(t.cloudRestoreConfirm, { revision }))) return;
      busy(button, async () => {
        // From the revision this page showed as the newest: a handheld's sync since then is not undone.
        await api("POST", `${path}/revisions/${revision}/restore`, { base_revision: Number(page.dataset.revision) });
        await router.navigate(`/account/cloud/${id}`, { replace: true });
        say(fmt(t.cloudRestored, { revision }));
      });
    }, { signal });
  }

  const remove = root.querySelector("#cloud-delete");
  remove.addEventListener("click", () => {
    const name = root.querySelector("#cloud-name").textContent;
    if (!confirm(fmt(t.cloudDeleteConfirm, { name }))) return;
    busy(remove, async () => {
      await api("DELETE", path);
      router.navigate("/account#cloud");
    });
  }, { signal });
}
