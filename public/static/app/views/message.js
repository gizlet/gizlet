// Pages that only say something: not found, not a repository, not indexed, taken down.
import { html } from "../html.js";
import { rich } from "../text.js";

export const wide = false;

export const title = (d, t) => `${d.kind === "removed" ? t.community.removed.title : t.share.notFound} · Gizlet`;

export function render(d, { t }) {
  const s = t.share;
  switch (d.kind) {
    case "notRepo":
      return html`<h1>${s.notRepo}</h1>`;
    case "noIndex":
      return html`<h1>${d.key}</h1><p>${rich(s.noIndex)}</p>`;
    case "removed": {
      // A taken-down gizlet has no page: only that it was taken down, and why for a blocked one.
      const r = t.community.removed;
      return html`<h1>${r.title}</h1><p>${d.blocked ? r.blocked : r.unpublished}</p>`;
    }
    case "noWeb":
      return html`<h1>${t.player.noWeb}</h1>`;
    default:
      return html`<h1>${s.notFound}</h1>`;
  }
}
