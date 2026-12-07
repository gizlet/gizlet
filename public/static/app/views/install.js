// Install: the first of the four steps of flashing, choosing a handheld. Each supported one opens its
// guide (views/handheld.js); every other handheld we know of is in one searchable list, by
// development, voting and community nomination, where signed-in users vote for it. The desktop
// builds come last, for those who want only them. Data: src/site.ts (installData, from src/devices.ts).
import { html, raw } from "../html.js";
import { bootScreen, desktopDownloads, flashSteps, handheld, icon, navLink } from "../ui.js";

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

export function render(d, ctx) {
  const t = ctx.t.devices;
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
  <h2 id="choose-title" class="section-title">${t.pickTitle}</h2>
  <ul class="choose-cards">
    ${d.handhelds.map((h) => html`<li><a class="choose-card" href="/install/${h.id}">
      <span class="choose-art">${handheld(bootScreen, h.body, "small")}</span>
      <span class="choose-txt">
        <strong>${h.name}</strong>
        <span>${h.maker} · ${h.screen}</span>
        <span class="btn small cobalt">${t.startGuide} ${icon("arrow-right")}</span>
      </span>
    </a></li>`)}
  </ul>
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
