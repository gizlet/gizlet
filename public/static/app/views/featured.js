// Server and client share the same public cards. Only the box viewer needs the screenshot URLs.
import { html } from "../html.js";
import { fmt } from "../text.js";
import { art, icon, nameOf, pageOf, shell } from "../ui.js";
import { caseMessages } from "../cases/messages.js";

const boxIcon = html`<svg viewBox="0 0 24 24" class="gallery-icon" aria-hidden="true"><path d="m3 5 5-2 13 2v15L8 22l-5-2zm5-2v19M3 5l5 2 13-2M12 11h5m-5 3h3"/></svg>`;
const cartIcon = html`<svg viewBox="0 0 24 24" class="gallery-icon" aria-hidden="true"><path d="M4 5 7 2.5H18Q20 2.5 20 5v14q0 2-2 2H6q-2 0-2-2Z"/><rect x="7.5" y="7" width="9" height="7" rx="1"/><path d="M9 18h6"/></svg>`;
const openIcon = html`<svg viewBox="0 0 24 24" class="gallery-icon" aria-hidden="true"><path d="m2 4 10 2 10-2v15l-10 2-10-2zm10 2v15M5 9l4 .8m-4 3 4 .8m6-4.2 4-.8v5l-4 .8z"/></svg>`;
const heart = html`<svg class="gallery-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 5.6a5.3 5.3 0 0 0-8 .6 5.3 5.3 0 0 0-8-.6C-.8 10 4 15.3 12 21c8-5.7 12.8-11 8-15.4Z"/></svg>`;

export function groupName(f, t, platformNames) {
  const x = t.community.explore, g = t.explore.gallery;
  if (f.platform) {
    const platform = f.platform === "gb" ? "GB / GBC" : (platformNames?.[f.platform] ?? x.platformNames[f.platform] ?? f.platform);
    return fmt(f.category === "app" ? g.platformApps : g.platformGames, { platform });
  }
  return f.kind === "service" ? x.services : f.category === "game" ? x.games : f.category === "app" ? t.explore.apps : f.category === "launcher" ? x.launchers : g.gizlets;
}

/** Bookmarks are private (browser-local when signed out, account-synced when signed in). They never change the account's public likes. */
export function saveButton(g, t, lang) {
  const label = t.explore.gallery, name = nameOf(g, lang);
  return html`<button class="gallery-heart" type="button" hidden data-bookmark="${g.repo}" aria-pressed="false" data-save="${fmt(label.save, { name })}" data-remove="${fmt(label.remove, { name })}">${heart}</button>`;
}

export function savedMenu(t) {
  const g = t.explore.gallery;
  return html`<button type="button" class="saved-toggle" data-saved-open aria-haspopup="dialog" hidden>${heart}<span>${g.saved}</span><b hidden></b></button>
    <dialog class="saved-dialog" aria-labelledby="saved-title" closedby="any" data-labels="${JSON.stringify(g)}">
      <div class="saved-heading"><h2 id="saved-title">${g.saved}</h2><button class="btn small" type="button" data-saved-close aria-label="${g.close}"><span class="x-mark" aria-hidden="true"></span></button></div>
      <p class="note" data-saved-scope><span data-saved-scope-text>${g.local}</span> <a class="saved-signin" data-saved-signin href="/login">${g.signIn}</a></p>
      <p class="saved-alert" role="alert" data-saved-alert hidden></p>
      <p role="status" class="saved-status"></p><ul></ul>
      <button type="button" class="btn small" data-saved-more hidden>${t.explore.more}</button>
    </dialog>`;
}

function galleryItem(g, t, lang, single, platformNames) {
  const { repo, kind, category, platform, version, icon_url, cover_url, screenshots } = g;
  const name = nameOf(g, lang);
  const model = { repo, name, kind, category, platform, version, icon_url, cover_url, screenshots, color: g.color };
  const x = t.community.explore, copy = t.explore.gallery;
  const label = platform && platform !== "native"
    ? (g.platform_name ?? platformNames?.[platform] ?? x.platformNames[platform] ?? platform)
    : t.home.category[category ?? kind];
  const type = [label, ...g.genres].filter(Boolean).join(" · ");
  const link = html`href="${pageOf(repo)}" data-sheet="${repo}"`;
  // The fallback uses the same link and artwork when scripting or 3D is unavailable.
  return html`<article class="gallery-item ${shell(g)}" data-feature-item>
    <div class="gallery-face">
      <a class="gallery-print" ${link} aria-label="${name}">
        <span class="gallery-cover${cover_url ? "" : " icon-only"}">${art(g, true)}</span>
        <span class="gallery-loose" hidden><span>${art(g)}</span></span>
        ${platform && platform !== "native" ? html`<span class="gallery-platform">${label}</span>` : ""}
      </a>
      <div class="box-slot" data-game-box data-model="${JSON.stringify(model)}" hidden><a ${link} aria-label="${name}">${art(g, true)}</a></div>
    </div>
    <div class="gallery-copy">
      ${single ? html`<span class="gallery-eyebrow">${type}</span>` : ""}
      <h3><a ${link} data-feature-detail>${name}</a></h3>
      ${single ? html`<p>${g.description}</p>
        <div class="gallery-commands"><button class="btn small" type="button" data-unbox hidden>${openIcon}${caseMessages(lang).unbox}</button>
          <a ${link}>${copy.details}${icon("arrow-right")}</a></div>` : html`<span class="gallery-kind">${label}</span>`}
    </div>
    ${saveButton(g, t, lang)}
  </article>`;
}

export function featureShelf(d, t, lang, href) {
  const cards = d.featured ?? [];
  if (!cards.length && !d.onlyFeatured) return "";
  const g = t.explore.gallery;
  const heading = fmt(g.featured, { group: groupName(d.f, t, d.platformNames) });
  const single = cards.length === 1 && !d.featureCursor;
  const more = (cursor) => href({ ...d.f, awesome: true }, cursor) + "#featured";
  const modes = [["covers", icon("image")], ["boxes", boxIcon], ["loose", cartIcon]];
  return html`<section id="featured" class="featured-gallery${single ? " gallery-spotlight" : ""}${d.onlyFeatured ? " gallery-expanded" : ""}" data-gallery-view="covers" aria-labelledby="featured-heading">
    <div class="gallery-heading">
      <h2 id="featured-heading">${icon("star")}<span>${heading}</span></h2>
      ${cards.length ? html`<div class="gallery-modes" role="group" aria-label="${g.layout}" hidden>
        ${modes.map(([name, glyph]) => html`<button type="button" data-mode="${name}" aria-label="${g[name]}" title="${g[name]}" aria-pressed="${String(name === "covers")}">${glyph}<span>${g[name]}</span></button>`)}
      </div>` : ""}
      ${d.onlyFeatured ? html`<a class="gallery-more" href="${href(d.f)}">${icon("arrow-left")}${g.back}</a>` : d.moreFeatured ? html`<a class="gallery-more" href="${more()}">${g.more}${icon("arrow-right")}</a>` : ""}
    </div>
    ${cards.length ? html`<div class="gallery-tiles">${cards.map((card) => galleryItem(card, t, lang, single, d.platformNames))}</div>` : html`<p>${t.community.explore.none}</p>`}
    ${d.featureCursor ? html`<p class="more"><a class="btn" href="${more(d.featureCursor)}">${g.next}${icon("arrow-right")}</a></p>` : ""}
  </section>`;
}
