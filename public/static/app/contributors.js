// The contributor lists in the X, GitHub and Discord dialogs (layout.js): loaded when a dialog opens,
// ranked by this season's Fame or, with the toggle, every season's (src/contributors.ts).
import { html } from "./html.js";
import { fmt } from "./text.js";
import { GIZLET_PAGE, icon } from "./ui.js";

/**
 * One entry: a link to its page on the site (`page`), then an icon that opens its profile on the
 * network (`url`) in a new tab, or a space where an entry has none there (a hosted gizlet's owner with
 * no GitHub linked). `labels`: `official`, `one`, `many`, `fame` and `open`, the strings the list's
 * data attributes carry, and `network`, its name.
 */
export function contributorRow(entry, labels, numbers) {
  const count = !entry.official && typeof entry.gizlets === "number" ? ` · ${(entry.gizlets === 1 ? labels.one : labels.many).replace("{count}", numbers.format(entry.gizlets))}` : "";
  const open = fmt(labels.open, { name: entry.name, network: labels.network });
  return html`<li${entry.official ? html` class="official-contributor"` : ""}><a class="contributor-page" href="${entry.page}">
      <span class="contributor-rank">${entry.official ? 0 : entry.rank}</span>
      <span class="contributor-identity"><b>${entry.name}</b><small>${entry.official ? labels.official : `@${entry.login}`}${count}</small></span>
      ${!entry.official && typeof entry.fame === "number" ? html`<span class="contributor-fame" title="${labels.fame}"><b>${numbers.format(entry.fame)}</b>${icon("fire")}</span>` : ""}
    </a>${entry.url
    ? html`<a class="contributor-social" href="${entry.url}" target="_blank" rel="noopener noreferrer" aria-label="${open}" title="${open}">${icon("arrow-square-out")}</a>`
    : html`<span class="contributor-no-social"></span>`}</li>`;
}

export function contributors(node) {
  const dialog = node.closest("dialog");
  const status = node.querySelector('[role="status"]');
  const list = node.querySelector("ol");
  const retry = node.querySelector(".contributor-retry");
  const scopes = [...node.querySelectorAll("[data-scope]")];
  const numbers = new Intl.NumberFormat(node.ownerDocument.documentElement.lang);
  const fallback = node.dataset.officialUrl ? { official: true, name: "Gizlet", url: node.dataset.officialUrl, page: GIZLET_PAGE } : null;
  let controller;
  let scope = "season";

  function render(official, contributors) {
    const rows = contributors.filter((entry) => !official || !entry.url || entry.url.toLowerCase().replace(/\/$/, "") !== official.url.toLowerCase().replace(/\/$/, ""));
    const entries = [...(official ? [official] : []), ...rows.map((entry, index) => ({ ...entry, rank: index + 1 }))];
    list.innerHTML = String(html`${entries.map((entry) => contributorRow(entry, node.dataset, numbers))}`);
    list.hidden = entries.length === 0;
    return entries.length;
  }

  async function load() {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    node.setAttribute("aria-busy", "true");
    status.textContent = node.dataset.loading;
    status.hidden = false;
    render(fallback, []);
    retry.hidden = true;
    try {
      const response = await fetch(`/api/v1/social/contributors/${node.dataset.platform}${scope === "season" ? "" : `?scope=${scope}`}`, { signal: request.signal, cache: "no-store" });
      if (!response.ok) throw new Error("contributors unavailable");
      const data = await response.json();
      if (!Array.isArray(data.contributors)) throw new Error("invalid contributors");
      if (!node.isConnected || request.signal.aborted) return;
      status.hidden = render(data.official ?? fallback, data.contributors) > 0;
      status.textContent = node.dataset.empty;
    } catch (error) {
      if (request.signal.aborted || !node.isConnected) return;
      status.textContent = node.dataset.error;
      retry.hidden = false;
    } finally {
      if (controller === request) node.setAttribute("aria-busy", "false");
    }
  }

  dialog.addEventListener("dialogopen", load);
  dialog.addEventListener("close", () => controller?.abort());
  retry.addEventListener("click", load);
  for (const button of scopes) {
    button.addEventListener("click", () => {
      if (scope === button.dataset.scope) return;
      scope = button.dataset.scope;
      for (const b of scopes) {
        const on = b === button;
        b.setAttribute("aria-pressed", String(on));
        b.classList.toggle("secondary", !on);
      }
      load();
    });
  }
}
