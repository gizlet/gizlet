// Install: the desktop builds and every handheld we know of in one searchable list, by release,
// development, voting and community nomination. Signed-in users vote for handhelds that are not
// supported yet. Data: src/site.ts (installData, from src/devices.ts).
import { html, raw } from "../html.js";
import { icon, navLink } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${t.devices.title} · Gizlet`;

const DESKTOP = {
  win: [{ label: "x64", href: "/assets/windows/latest/x64" }],
};

const href = (d, selected, pageNumber = 1) => {
  const p = new URLSearchParams();
  if (d.q) p.set("q", d.q);
  if (selected && selected !== "released") p.set("status", selected);
  if (pageNumber > 1) p.set("page", String(pageNumber));
  const str = p.toString();
  return `/install${str ? `?${str}` : ""}#handhelds`;
};

/** The list of handhelds, which the page refreshes on its own as votes come in (behaviors/devices.js). */
export function results(d, { t: all, lang }) {
  const t = all.devices;
  const js = all.js;
  const { view, rows, page, pages, isCatalog, canVote } = d;
  const votesFormat = new Intl.NumberFormat(lang);
  const wantsText = (votes) => (votes === 1 ? js.wants.one : js.wants.other).replace("{n}", votesFormat.format(votes));
  return html`<div id="handheld-results">
  <div class="hh-list-card">
    <ul class="hh-list" aria-label="${t.filters[view]}"${isCatalog ? "" : raw(" data-live-search")}>
        ${rows.map((h) => {
          const supported = view === "released";
          const details = [h.name, h.maker, h.estimate && `${t.estimatedRelease} ${h.estimate}`].filter(Boolean).join(" · ");
          return html`<li class="is-${view}" data-search="${h.search}"${h.matches ? "" : raw(" hidden")}>
            <div class="hh-info">
              <span class="hh-description" title="${details}">
                <strong>${supported ? html`<a href="/install/${h.id}">${h.name}</a>` : h.name}</strong>
                ${h.maker ? html`<span>${h.maker}</span>` : ""}
                ${h.estimate ? html`<span>${t.estimatedRelease} <time datetime="${h.estimate}">${h.estimate}</time></span>` : ""}
              </span>
              ${h.wiki ? html`<a href="https://handhelds.wiki/${h.wiki}">Wiki</a>` : ""}
              ${h.space ? html`<a href="https://handhelds.space/handhelds/${h.space}">${t.specsTitle}</a>` : ""}
            </div>
          <div class="hh-actions">
            ${h.image ? html`<a class="btn small cobalt" href="${h.image}">${t.download}</a>` : ""}
            ${supported ? html`<a class="flash-link" href="/install/${h.id}#flash">${t.flash}</a>` : ""}
            ${canVote && !supported
              ? html`<button type="button" class="want" data-device="${h.id}" data-name="${h.name}" data-action="vote"
                  aria-label="vote · ${h.name} · ${wantsText(h.votes)}" aria-pressed="false">
                  ${icon("heart")}<span class="want-label" lang="en">vote</span><span class="want-n">${votesFormat.format(h.votes)}</span>
                </button>`
              : ""}
          </div>
        </li>`;
        })}
    </ul>
    <p class="hh-empty" role="status"${d.shown ? raw(" hidden") : ""}>${view === "developing" && !rows.length ? t.noDevelopment : view === "released" && !rows.length ? t.imageUnavailable : t.none}</p>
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
  const { view, q, canVote } = d;
  const tab = (selected, text) => navLink(href(d, selected), text, selected === view);
  return html`<section class="band install-band">
  <div class="wrap">
    <h1 class="display">${t.title}</h1>
    <p class="lede">${t.lede}</p>
    <div class="btns"><a class="btn sun" href="/blog/flash-gizlet-os-r36s">${t.guideLink}</a></div>
  </div>
</section>

<div class="wrap devices">
<h2 id="desktop" class="section-title">${t.desktopTitle}</h2>
<div class="platforms">
  <div class="platform mac" id="macos">
    ${icon("laptop")}
    <div class="txt"><h3>${t.mac}</h3><p>${t.macNote}</p></div>
    <div class="btns">
      <a class="btn cobalt" href="/assets/macos/download/arm64">${t.download} · ${t.macAppleSilicon}</a>
      <a class="btn" href="/assets/macos/download/x86_64">${t.download} · Intel</a>
    </div>
  </div>
  <div class="platform win">
    ${icon("desktop")}
    <div class="txt"><h3>${t.win}</h3><p>${t.winNote}</p></div>
    <div class="btns">${DESKTOP.win.map((f, i) => html`<a class="btn${i === 0 ? " cobalt" : ""}" href="${f.href}">${t.download} ${f.label}</a>`)}</div>
  </div>
</div>

<section class="handhelds" id="handhelds">
  <div class="row-head"><h2 class="section-title">${t.handheldsTitle}</h2><p class="count">${t.count(d.supported, d.total)}</p></div>
  <div class="table-tools">
    <form class="search" action="/install#handhelds" method="get" role="search">
      <label for="device-q" class="visually-hidden">${t.searchLabel}</label>
      <div class="addr">
        ${icon("magnifying-glass")}
        <input id="device-q" name="q" type="search" value="${q}" placeholder="${t.placeholder}" autocomplete="off">
        ${view !== "released" ? html`<input type="hidden" name="status" value="${view}">` : ""}
        <button type="submit">${t.search}</button>
      </div>
    </form>
    <nav class="navlist chips" aria-label="${t.handheldsTitle}">${tab("released", t.filters.released)}${tab("developing", t.filters.developing)}${tab("voting", t.filters.voting)}${tab("unpicked", t.filters.unpicked)}</nav>
  </div>
  ${results(d, ctx)}
  ${canVote ? html`<p class="table-note">${t.wantText}</p>` : ""}
  ${canVote ? html`<p id="want-message" class="table-note" role="status"></p>` : ""}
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
  ${canVote ? html`<dialog id="want-signin" class="modal" aria-labelledby="want-signin-title">
    <div class="modal-body">
      <h2 id="want-signin-title">${t.signInTitle}</h2>
      <p>${t.signInText}</p>
      <form method="dialog" class="btns">
        <a class="btn sun" href="/login?next=${encodeURIComponent(href(d, view))}">${t.signIn}</a>
        <button class="btn" value="cancel">${t.notNow}</button>
      </form>
    </div>
  </dialog>` : ""}
</section>
</div>`;
}
