// The leaderboards in the header's Fame and social dialogs (layout.js): loaded when a dialog
// opens, ranked by this season's Fame or, with the toggle, every season's (src/contributors.ts).
// Inside #fame-dialog, platform filter chips switch seamlessly between All accounts and all 9
// social creator leaderboards, keeping the "Full leaderboard" link synced to /fame or /fame/<id>.
import { html, raw } from "./html.js";
import { socialActionTarget } from "./social-platforms.js";
import { fmt } from "./text.js";
import { DISCORD_URL, GITHUB_URL, GIZLET_PAGE, icon } from "./ui.js";

const OFFICIAL_FALLBACK = { github: GITHUB_URL, discord: DISCORD_URL };
const COPY_SVG = raw('<svg class="copy-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>');

/**
 * One entry on a social network's board: a link to its page on the site (`page`), then an icon
 * that opens its profile on the network (`url`) in a new tab.
 */
export function contributorRow(entry, labels, numbers) {
  const count = !entry.official && typeof entry.gizlets === "number" ? ` · ${(entry.gizlets === 1 ? labels.one : labels.many).replace("{count}", numbers.format(entry.gizlets))}` : "";
  const sub = entry.official ? labels.official : (entry.mention || `@${entry.login}`);
  const copyLabel = `${labels.copy || "Copy"} ${entry.login}`;
  const target = socialActionTarget(labels.platform, entry.login, entry.url);
  const actionLabel = target.isSearch
    ? fmt(labels.search || labels.open, { name: entry.login || entry.name, network: labels.network })
    : fmt(labels.open, { name: entry.name, network: labels.network });
  const qrNote = labels.platform === "qq"
    ? (labels.qrQq || "")
    : target.isSearch
      ? (labels.qrSearch || "")
      : (labels.qrProfile || "");
  const qrSub = entry.official ? entry.name : sub;
  const action = target.href
    ? html`<a class="contributor-social" href="${target.href}" target="_blank" rel="noopener noreferrer" aria-label="${actionLabel}" title="${actionLabel}" data-qr="${target.href}" data-qr-platform="${labels.platform || ""}" data-qr-title="${labels.network || ""}" data-qr-sub="${qrSub}" data-qr-note="${qrNote}">${icon(target.isSearch ? "magnifying-glass" : "arrow-square-out")}</a>`
    : html`<button type="button" class="contributor-social contributor-copy" data-copy="${entry.login}" data-done="${labels.copied || "Copied"}" aria-label="${copyLabel}" title="${copyLabel}">${COPY_SVG}</button>`;
  return html`<li${entry.official ? html` class="official-contributor"` : ""}><a class="contributor-page" href="${entry.page}">
      <span class="contributor-rank">${entry.official ? 0 : entry.rank}</span>
      <span class="contributor-identity"><b>${entry.name}</b><small>${sub}${count}</small></span>
      ${!entry.official && typeof entry.fame === "number" ? html`<span class="contributor-fame" title="${labels.fame}"><b>${numbers.format(entry.fame)}</b>${icon("fire")}</span>` : ""}
    </a>${action}</li>`;
}

/**
 * One entry on the Gizlet user Fame leaderboard: opens the account's /@<handle> card page in place,
 * with its season tier swatch (when ranking a season) and optional public gizlet count.
 */
export function fameUserRow(entry, labels, numbers, tiers = {}) {
  const sameName = entry.name.toLowerCase() === entry.handle.toLowerCase();
  const count = typeof entry.gizlets === "number" && entry.gizlets > 0
    ? (entry.gizlets === 1 ? labels.one : labels.many).replace("{count}", numbers.format(entry.gizlets))
    : "";
  const sub = sameName ? count : `@${entry.handle}${count ? ` · ${count}` : ""}`;
  const tierName = entry.tier && Object.hasOwn(tiers, entry.tier) ? tiers[entry.tier] : "";
  return html`<li><a class="contributor-page" href="${entry.page}">
      <span class="contributor-rank">${entry.rank}</span>
      <span class="contributor-identity"><b>${sameName ? `@${entry.handle}` : entry.name}</b>${sub ? html`<small>${sub}</small>` : ""}</span>
      ${tierName ? html`<span class="fame-tier-dot tier-${entry.tier}" title="${tierName}" aria-label="${tierName}"></span>` : ""}
      <span class="contributor-fame" title="${labels.fame}"><b>${numbers.format(entry.fame)}</b>${icon("fire")}</span>
    </a></li>`;
}

export function contributors(node) {
  const dialog = node.closest("dialog");
  const status = node.querySelector('[role="status"]');
  const list = node.querySelector("ol");
  const retry = node.querySelector(".contributor-retry");
  const scopes = [...node.querySelectorAll("[data-scope]")];
  const platformChips = [...node.querySelectorAll("[data-pick-platform]")];
  const boardLink = dialog?.querySelector(".fame-board-link");
  const numbers = new Intl.NumberFormat(node.ownerDocument.documentElement.lang);
  let tiers = {};
  if (node.dataset.tiers) {
    try {
      tiers = JSON.parse(node.dataset.tiers);
    } catch {}
  }

  let platform = node.dataset.platform || "gizlet";
  let network = node.dataset.network || "Gizlet";
  let controller;
  let scope = "season";

  const fallbackOfficial = () => {
    const url = (platform === node.dataset.platform ? node.dataset.officialUrl : "") || OFFICIAL_FALLBACK[platform] || "";
    return url ? { official: true, name: "Gizlet", url, page: GIZLET_PAGE } : null;
  };

  function syncBoardLink() {
    if (!boardLink) return;
    const base = platform === "gizlet" ? "/fame" : `/fame/${platform}`;
    boardLink.setAttribute("href", scope === "total" ? `${base}?scope=total` : base);
  }

  function render(official, rowsData) {
    const rows = rowsData.filter((entry) => !official || !entry.url || entry.url.toLowerCase().replace(/\/$/, "") !== official.url.toLowerCase().replace(/\/$/, ""));
    const entries = [...(official ? [official] : []), ...rows.map((entry, index) => ({ ...entry, rank: index + 1 }))];
    const labels = { ...node.dataset, platform, network };
    list.innerHTML = String(html`${entries.map((entry) => contributorRow(entry, labels, numbers))}`);
    list.hidden = entries.length === 0;
    return entries.length;
  }

  function renderUsers(users) {
    list.innerHTML = String(html`${users.map((entry, index) => fameUserRow({ ...entry, rank: entry.rank ?? index + 1 }, node.dataset, numbers, tiers))}`);
    list.hidden = users.length === 0;
    return users.length;
  }

  async function load() {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    syncBoardLink();
    const isGizlet = platform === "gizlet";
    const fallback = isGizlet ? null : fallbackOfficial();
    node.setAttribute("aria-busy", "true");
    status.textContent = node.dataset.loading;
    status.hidden = false;
    if (isGizlet) renderUsers([]);
    else render(fallback, []);
    retry.hidden = true;
    try {
      const query = scope === "season" ? "" : `?scope=${scope}`;
      const endpoint = isGizlet ? `/api/v1/fame/leaderboard${query}` : `/api/v1/social/contributors/${platform}${query}`;
      const response = await fetch(endpoint, { signal: request.signal, cache: "no-store" });
      if (!response.ok) throw new Error("leaderboard unavailable");
      const data = await response.json();
      if (!node.isConnected || request.signal.aborted) return;
      if (isGizlet) {
        if (!Array.isArray(data.users)) throw new Error("invalid leaderboard");
        status.hidden = renderUsers(data.users) > 0;
        status.textContent = node.dataset.empty;
      } else {
        if (!Array.isArray(data.contributors)) throw new Error("invalid contributors");
        status.hidden = render(data.official ?? fallback, data.contributors) > 0;
        status.textContent = node.dataset.platformEmpty || node.dataset.empty;
      }
    } catch {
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
  list.addEventListener("click", async (event) => {
    const btn = event.target?.closest?.(".contributor-copy");
    if (!btn) return;
    try {
      await navigator.clipboard.writeText(btn.dataset.copy || "");
      const prevTitle = btn.title;
      btn.title = btn.dataset.done || "Copied";
      btn.dataset.copied = "true";
      setTimeout(() => {
        btn.title = prevTitle;
        delete btn.dataset.copied;
      }, 1600);
    } catch {}
  });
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
  for (const chip of platformChips) {
    chip.addEventListener("click", () => {
      const nextPlatform = chip.dataset.pickPlatform || "gizlet";
      if (nextPlatform === platform) return;
      platform = nextPlatform;
      network = chip.dataset.pickName || nextPlatform;
      for (const c of platformChips) c.setAttribute("aria-pressed", String(c === chip));
      load();
    });
  }
}
