// Install: the first of the four steps of flashing. Supported handhelds are grouped into OS image
// decks (RK3326, Allwinner H700, Allwinner A133P); each deck offers direct image downloads and fans
// out into every supported model/board (behaviors/install-fan.js) linking to its four-step guide
// (views/handheld.js). Every other handheld we know of is in the searchable list below, by
// development, voting and catalog, where signed-in users vote for it. Data: src/site.ts (installData).
import { html, raw } from "../html.js";
import { desktopDownloads, flashSteps, handheldMini, icon, navLink } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${t.devices.title} · Gizlet`;

const href = (d, selected, pageNumber = 1) => {
  const p = new URLSearchParams();
  if (d.q) p.set("q", d.q);
  if (selected && selected !== "voting") p.set("status", selected);
  if (pageNumber > 1) p.set("page", String(pageNumber));
  const str = p.toString();
  return `/install${str ? `?${str}` : ""}#handhelds`;
};

const formatSize = (bytes) => {
  if (!bytes || bytes <= 0) return "";
  const mb = Math.round(bytes / (1024 * 1024));
  return `${mb} MB`;
};

/** The list of handhelds, which the page refreshes on its own as votes come in (behaviors/devices.js). */
export function results(d, { t: all, lang }) {
  const t = all.devices;
  const js = all.js;
  const { view, rows, page, pages, isCatalog } = d;
  const votesFormat = new Intl.NumberFormat(lang);
  const wantsText = (votes) => (votes === 1 ? js.wants.one : js.wants.other).replace("{n}", votesFormat.format(votes));
  return html`<div id="handheld-results">
  <div class="hh-list-card">
    <ul class="hh-list" aria-label="${t.filters[view]}"${isCatalog ? "" : raw(" data-live-search")}>
        ${rows.map((h) => {
          const details = [h.name, h.maker, h.estimate && `${t.estimatedRelease} ${h.estimate}`].filter(Boolean).join(" · ");
          return html`<li class="is-${view}" data-search="${h.search}"${h.matches ? "" : raw(" hidden")}>
            <div class="hh-info">
              <span class="hh-description" title="${details}">
                <strong>${h.name}</strong>
                ${h.maker ? html`<span>${h.maker}</span>` : ""}
                ${h.estimate ? html`<span>${t.estimatedRelease} <time datetime="${h.estimate}">${h.estimate}</time></span>` : ""}
              </span>
              ${h.wiki ? html`<a href="https://handhelds.wiki/${h.wiki}">Wiki</a>` : ""}
              ${h.space ? html`<a href="https://handhelds.space/handhelds/${h.space}">${t.specsTitle}</a>` : ""}
            </div>
          <div class="hh-actions">
            <button type="button" class="want" data-device="${h.id}" data-name="${h.name}" data-action="vote"
              aria-label="vote · ${h.name} · ${wantsText(h.votes)}" aria-pressed="false">
              ${icon("heart")}<span class="want-label" lang="en">vote</span><span class="want-n">${votesFormat.format(h.votes)}</span>
            </button>
          </div>
        </li>`;
        })}
    </ul>
    <p class="hh-empty" role="status"${d.shown ? raw(" hidden") : ""}>${view === "developing" && !rows.length ? t.noDevelopment : t.none}</p>
  </div>
  ${pages > 1 ? html`<nav class="catalog-pages" aria-label="${t.pagination}">
    ${page > 1 ? html`<a class="btn small" rel="prev" href="${href(d, view, page - 1)}">${icon("arrow-left")}${t.previous}</a>` : ""}
    <span>${t.pageNumber(page, pages)}</span>
    ${page < pages ? html`<a class="btn small" rel="next" href="${href(d, view, page + 1)}">${t.next}${icon("arrow-right")}</a>` : ""}
  </nav>` : ""}
</div>`;
}

function renderDeck(deck, deckIdx, t) {
  const dt = t.deckUI;
  const copy = dt.decks[deck.id] ?? { title: deck.soc, preview: "", badge: "", summary: "" };
  const thumbs = deck.thumbs.length === 1
    ? html`<div class="thumb-item t-solo">${handheldMini(deck.thumbs[0].form, deck.thumbs[0].body, { rgb: deck.thumbs[0].rgb, label: deck.thumbs[0].label })}</div>`
    : deck.thumbs.map((th, i) => {
        const pos = i === 0 ? "t-left" : i === 1 ? "t-mid" : "t-right";
        return html`<div class="thumb-item ${pos}">${handheldMini(th.form, th.body, { rgb: th.rgb, label: th.label })}</div>`;
      });

  const firstCard = deck.cards[0];
  const firstCopy = dt.cards[firstCard.key] ?? { sub: firstCard.screen, note: "" };
  const firstTag = dt.cardTags[firstCard.tagKind] ?? "";
  const firstRel = deck.variants[0]?.release ?? null;

  return html`<div class="deck-slot" data-slot="${deck.id}">
    <article class="deck-card" data-deck="${deck.id}">
      <button type="button" class="deck-trigger" data-toggle-deck="${deck.id}" aria-expanded="false" aria-controls="fan-panel-${deck.id}">
        <div class="deck-stage-thumb">
          <span class="deck-soc-tag">${deck.soc}</span>
          <span class="deck-count-tag">${copy.badge}</span>
          <div class="thumb-stack">${thumbs}</div>
        </div>
        <h3 class="deck-title">${copy.title}</h3>
        <p class="deck-models-preview">${copy.preview}</p>
        <span class="deck-expand-cue" data-cue-open="${dt.expand(deck.cards.length)}" data-cue-close="${dt.collapse}">
          <span class="cue-label">${dt.expand(deck.cards.length)}</span>
          ${icon("caret-down")}
        </span>
      </button>

      <div class="deck-dl">
        ${deck.variants.length > 1 ? html`<div class="variant-switch" role="group" aria-label="${dt.variantLabel}">
          ${deck.variants.map((v, idx) => html`<button type="button" class="variant-btn${idx === 0 ? " active" : ""}" data-deck="${deck.id}" data-variant="${v.id}" aria-pressed="${idx === 0 ? "true" : "false"}">${dt.variants[v.id] ?? v.id}</button>`)}
        </div>` : ""}
        ${deck.variants.map((v, idx) => {
          const rel = v.release;
          const sizeStr = rel?.bytes ? formatSize(rel.bytes) : "";
          return html`<div class="dl-variant-pane" data-variant-pane="${v.id}"${idx > 0 ? raw(" hidden") : ""}>
            ${rel ? html`<div class="dl-actions">
              <a class="btn-dl-main" href="${rel.image}" data-variant-href="${rel.image}" data-variant-file="${rel.filename}">${dt.downloadImage}</a>
              <a class="btn-sha" href="${rel.checksum}" title="${t.checksums}">SHA256</a>
            </div>
            <div class="dl-file-meta">
              <span title="${rel.filename}">${rel.filename}</span>
              <span>${rel.tag}${sizeStr ? ` · ${sizeStr}` : ""}</span>
            </div>` : html`<p class="dl-unavailable" role="status">${t.releaseUnavailable}</p>`}
          </div>`;
        })}
      </div>
    </article>

    <div class="mobile-drawer-host" data-mobile-host="${deck.id}">
      <div class="fan-drawer" id="fan-panel-${deck.id}" data-fan-panel="${deck.id}" data-deck-index="${deckIdx}">
        <div class="fan-drawer-head">
          <div class="fan-drawer-title">
            <strong>${copy.title}</strong>
            <span class="fan-summary-pill">${copy.summary}</span>
          </div>
          <button type="button" class="btn-close-fan" data-close-fan>${dt.collapse}</button>
        </div>

        <div class="fan-arena${deck.cards.length > 6 ? " two-tier" : ""}" data-fan-arena>
          <div class="rail-controls">
            <span class="rail-counter" data-rail-counter data-rail-prefix="${dt.railPrefix}" data-total="${deck.cards.length}">${dt.railCounter(1, deck.cards.length)}</span>
            <div class="rail-arrows">
              <button type="button" class="rail-arrow" data-rail-dir="-1" aria-label="${t.previous}">‹</button>
              <button type="button" class="rail-arrow" data-rail-dir="1" aria-label="${t.next}">›</button>
            </div>
          </div>
          <div class="fan-cards-layer" data-fan-layer>
            ${deck.cards.map((c, ci) => {
              const cCopy = dt.cards[c.key] ?? { sub: c.screen, note: "" };
              const cTag = dt.cardTags[c.tagKind] ?? "";
              return html`<a class="m-card${ci === 0 ? " is-selected" : ""}" href="/install/${c.id}"
                data-card-key="${c.key}" data-card-deck="${deck.id}" data-card-id="${c.id}"
                data-card-name="${c.name}" data-card-note="${cCopy.note}" data-card-tag="${cTag}"
                data-card-tag-kind="${c.tagKind}" data-card-dtb="${c.dtb}" data-card-slot="${c.slot}"
                data-card-screen="${c.screen}" data-card-search="${c.search}"
                aria-current="${ci === 0 ? "true" : "false"}">
                <div class="m-card-art">${handheldMini(c.form, c.body, { rgb: c.rgb })}</div>
                <div class="m-card-body">
                  <strong class="m-card-name">${c.name}</strong>
                  <span class="m-card-sub">${cCopy.sub}</span>
                </div>
                <span class="m-card-tag tag-${c.tagKind}">${cTag}</span>
              </a>`;
            })}
          </div>
        </div>

        <div class="model-dock" data-model-dock>
          <div class="dock-info">
            <div class="dock-head">
              <h4 data-dock-name>${firstCard.name}</h4>
              <span class="m-card-tag tag-${firstCard.tagKind}" data-dock-tag>${firstTag}</span>
              <code data-dock-dtb>${firstCard.dtb}</code>
            </div>
            <div class="dock-specs">
              <span>${t.specs.screen}: <b data-dock-screen>${firstCard.screen}</b></span>
              <span>${t.specs.storage}: <b data-dock-slot>${firstCard.slot}</b></span>
            </div>
            <p class="dock-note" data-dock-note>${firstCopy.note}</p>
          </div>
          <div class="dock-ctas">
            <a class="btn small cobalt" data-dock-guide href="/install/${firstCard.id}">${dt.openGuide} ${icon("arrow-right")}</a>
            ${firstRel ? html`<a class="btn small" data-dock-dl href="${firstRel.image}">${firstRel.filename}</a>` : ""}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

export function render(d, ctx) {
  const t = ctx.t.devices;
  const dt = t.deckUI;
  const { view, q } = d;
  const tab = (selected, text) => navLink(href(d, selected), text, selected === view);
  return html`<section class="band install-band">
  <div class="wrap">
    <h1 class="display">${t.title}</h1>
    <p class="lede">${t.lede}</p>
    ${flashSteps(t)}
  </div>
</section>

<div class="wrap devices">
<section class="choose" id="choose" aria-labelledby="choose-title">
  <div class="choose-head">
    <div>
      <h2 id="choose-title" class="section-title">${t.pickTitle}</h2>
      <p class="choose-sub">${dt.pickHint}</p>
    </div>
  </div>
  <div class="deck-grid" data-deck-grid>
    ${d.decks.map((deck, i) => renderDeck(deck, i, t))}
  </div>
  <div id="shared-drawer-host" class="shared-drawer-host"></div>
</section>

<section class="handhelds" id="handhelds">
  <div class="row-head"><h2 class="section-title">${t.handheldsTitle}</h2><p class="count">${t.count(d.supported, d.total)}</p></div>
  <div class="table-tools">
    <form class="search" action="/install#handhelds" method="get" role="search">
      <label for="device-q" class="visually-hidden">${t.searchLabel}</label>
      <div class="addr">
        ${icon("magnifying-glass")}
        <input id="device-q" name="q" type="search" value="${q}" placeholder="${t.placeholder}" autocomplete="off">
        ${view !== "voting" ? html`<input type="hidden" name="status" value="${view}">` : ""}
        <button type="submit">${t.search}</button>
      </div>
    </form>
    <nav class="navlist chips" aria-label="${t.handheldsTitle}">${tab("developing", t.filters.developing)}${tab("voting", t.filters.voting)}${tab("unpicked", t.filters.unpicked)}</nav>
  </div>
  <div id="supported-hit" class="supported-hit" data-label="${dt.supportedHit}" hidden></div>
  ${results(d, ctx)}
  <p class="table-note">${t.wantText}</p>
  <p id="want-message" class="table-note" role="status"></p>
  <section class="catalog-credits" aria-labelledby="catalog-credits-title">
    <h3 id="catalog-credits-title">${t.creditsTitle}</h3>
    <p>${t.creditsText}</p>
    <ul>
      <li><a href="https://handhelds.wiki/Category:Handheld">Handhelds Wiki</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>)</li>
      <li><a href="https://handhelds.space/">Handhelds Space</a></li>
      <li><a href="https://rocknix.org/devices/">ROCKNIX</a></li>
      <li><a href="https://knulli.org/devices/">KNULLI</a></li>
    </ul>
  </section>
  <dialog id="want-signin" class="modal" aria-labelledby="want-signin-title">
    <div class="modal-body">
      <h2 id="want-signin-title">${t.signInTitle}</h2>
      <p>${t.signInText}</p>
      <form method="dialog" class="btns">
        <a class="btn sun" href="/login?next=${encodeURIComponent(href(d, view))}">${t.signIn}</a>
        <button class="btn" value="cancel">${t.notNow}</button>
      </form>
    </div>
  </dialog>
</section>

<h2 id="desktop" class="section-title">${t.desktopTitle}</h2>
<p class="section-note">${t.desktopNote}</p>
${desktopDownloads(t)}
</div>`;
}
