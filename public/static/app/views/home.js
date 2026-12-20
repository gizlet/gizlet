// The home page: a cartridge going into a handheld, the address box, the listed gizlets as
// cartridges, the invite to Discord, how a gizlet gets made, and the template for developers.
// Data: src/site.ts (homeData).
import { signInDialog } from "../community.js";
import { html, raw } from "../html.js";
import { localized, rich } from "../text.js";
import { gizletStyles, patternClasses } from "../theme.js";
import { art, bootScreen, cart, DISCORD_URL, empty, ghostCart, handheld, icon, nameOf, pageOf, shell, STORE_HOST, tablist } from "../ui.js";

export const wide = true;

export const title = (d, t) => t.meta.title;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => [d.star, ...(d.moreStars ?? []), ...d.sections.flatMap((s) => s.gizlets)];

export const styles = (d) => gizletStyles(shows(d));

/** Hero title lines, with the *emphasis* markup. */
const heroTitle = (t) => html`${t.home.title.map((line, i) => html`${i ? raw("<br>") : ""}${rich(line)}`)}`;

const ticker = (t) => {
  const cycle = html`<div class="cycle">${t.home.facts.map((fact) => html`<span>${fact}</span><i></i>`)}</div>`;
  return html`<div class="ticker" aria-hidden="true"><div class="run">${cycle}${cycle}</div></div>`;
};

/** Keep hand-picked collections on display. The automatic lists often overlap, so share one grid area. */
function shelf({ sections, total }, t, lang) {
  const count = total == null ? "" : html`<span class="shelf-total">${t.home.catalogTotal(new Intl.NumberFormat(lang).format(total))}</span>`;
  if (!sections.length) return html`<div class="row-head"><h2>${t.home.emptyTitle}</h2>${count}</div>
    ${empty(ghostCart, t.home.emptyText, { action: html`<a class="btn" href="#make">${t.home.emptyButton}</a>` })}`;

  const automatic = (s) => Object.hasOwn(t.home.sections, s.id);
  const picks = sections.filter((s) => !automatic(s));
  const lists = sections.filter(automatic);
  const all = html`<a href="/explore">${lists.length < 2 ? count : ""}${t.home.seeAll}${icon("arrow-right")}</a>`;
  const grid = (s) => html`<div class="carts cover-grid">${s.gizlets.map((g) => cart(g, t, lang, { cover: true }))}</div>`;
  const collections = picks.map((s, i) => html`<div class="shelf-picks">
    <div class="row-head"><h2>${icon("star")}${localized(s.titles, s.title, lang)}</h2>${i === 0 ? all : ""}</div>
    ${grid(s)}
  </div>`);
  if (!lists.length) return collections;
  if (lists.length === 1) return html`${collections}
    <div class="row-head"><h2>${t.home.sections[lists[0].id]}</h2>${picks.length ? "" : all}</div>
    ${grid(lists[0])}`;

  const tabs = lists.map(({ id }) => ({ id: `shelf-tab-${id}`, panel: `shelf-${id}`, text: t.home.sections[id] }));
  return html`${collections}
    ${picks.length ? "" : html`<div class="row-head"><h2>${t.nav.explore}</h2>${all}</div>`}
    <div class="shelf-bar">${tablist(t.nav.explore, tabs, { variant: "underline" })}${count}</div>
    ${lists.map((s, i) => html`<div class="shelf-panel" role="tabpanel" id="${tabs[i].panel}" aria-labelledby="${tabs[i].id}"${i ? raw(" hidden") : ""}>
      <h2>${tabs[i].text}</h2>
      ${grid(s)}
    </div>`)}`;
}

const community = (t) => {
  const c = t.home.community;
  return html`<section id="community" class="community">
  <div class="wrap community-grid">
    <div class="copy">
      <p class="kicker">${icon("discord-logo")}${c.stamp}</p>
      <h2 class="display">${c.title}</h2>
      <p>${c.text}</p>
      <div class="btns"><a class="btn discord dialog-opener" href="${DISCORD_URL}" data-dialog="discord-dialog" aria-haspopup="dialog">${icon("discord-logo")}${c.button}${icon("arrow-right")}</a><span class="invite">${DISCORD_URL.replace("https://", "")}</span></div>
    </div>
    <div class="channel" aria-hidden="true">
      <div class="channel-head"><b>#</b>${c.channel}<span class="online"><i></i>${c.online}</span></div>
      <ul>${c.chat.map((m, i) => html`<li><span class="avatar a${i + 1}">${m.who[0].toUpperCase()}</span><div><b>${m.who}</b><p>${m.text}</p></div></li>`)}</ul>
      <div class="channel-input">${c.message}</div>
    </div>
  </div>
</section>`;
};

export function render(d, { t, lang }) {
  const { star, moreStars = [] } = d;
  const screen = (g) => html`<span class="now">${art(g, true)}<b>${nameOf(g, lang)}</b></span>`;
  const cartridge = (g) => html`<a class="rig-cart cart ${shell(g)}${patternClasses(g)}" href="${pageOf(g.repo)}" tabindex="-1" aria-hidden="true"><span class="grip"></span><span class="label">${art(g)}</span></a>`;
  const caption = (g) => html`<a class="caption" href="${pageOf(g.repo)}">${t.home.featured(nameOf(g, lang))}</a>`;
  return html`<section class="stage">
  <div class="wrap stage-grid">
    <div class="copy">
      <p class="kicker">${t.home.stamp}</p>
      <h1 class="display">${heroTitle(t)}</h1>
      <p class="lede">${t.home.lede}</p>
      <form class="open" action="/open" method="get" data-peetty="avoid">
        <label for="open-url">${t.home.openLabel}</label>
        <div class="addr">
          <span class="prefix" aria-hidden="true">${STORE_HOST}/</span>
          <input id="open-url" name="url" placeholder="github.com/owner/repo" autocomplete="off" autocapitalize="off" spellcheck="false" required>
          <button type="submit">${t.home.openButton}</button>
        </div>
        ${d.badUrl != null ? html`<p class="error" role="alert">${t.home.openError(d.badUrl.slice(0, 200))}</p>` : ""}
      </form>
      <div class="btns"><a class="btn sun" href="/explore">${t.home.browse}${icon("play")}</a><a class="btn ghost" href="#make">${t.home.make}</a></div>
    </div>
    <div class="rig">
      <span class="foothold" data-peetty="perch"><span class="stop" data-peetty="avoid"></span><span class="stop" data-peetty="avoid"></span>${star
        ? cartridge(star)
        : html`<span class="rig-cart cart s1" aria-hidden="true"><span class="grip"></span><span class="label"><span class="pic p1"></span></span></span>`}</span>
      ${handheld(star ? screen(star) : bootScreen, "body-sun", "big")}
      ${star ? caption(star) : ""}
      ${star && moreStars.length ? html`<div class="hero-pager" hidden>
        <button type="button" data-prev aria-label="${t.home.previousSlide}">${icon("arrow-left")}</button>
        <span data-position>1 / ${moreStars.length + 1}</span>
        <button type="button" data-next aria-label="${t.home.nextSlide}">${icon("arrow-right")}</button>
        <button type="button" data-toggle data-pause="${t.home.pauseSlides}" data-play="${t.home.playSlides}"></button>
      </div>
      ${moreStars.map((g) => html`<template data-hero-slide>${cartridge(g)}${screen(g)}${caption(g)}</template>`)}` : ""}
    </div>
  </div>
</section>

${ticker(t)}

<section id="gizlets" class="wrap shelf">
  ${shelf(d, t, lang)}
</section>

${community(t)}

<section id="how" class="wrap how">
  <div class="row-head"><h2>${t.home.howTitle}</h2></div>
  <ol class="scenes">
    <li>
      <div class="scene scene-chat"><div class="chat"><p class="you">${t.home.prompt}</p><p class="agent">${icon("check")} gizlet skill<br>${icon("check")} snake/ ${icon("arrow-left")} gizlet/template<br>${icon("check")} linux-arm64 · linux-x64<br>${icon("check")} macos · windows</p></div></div>
      <div class="step"><span class="num">1</span><div><h3>${t.home.steps[0].title}</h3><p>${rich(t.home.steps[0].text(STORE_HOST))}</p></div></div>
    </li>
    <li>
      <div class="scene scene-term"><pre class="term"><span class="p">$</span> git tag v1.0.0
<span class="p">$</span> git push --tags
<span class="ok">${icon("check")}</span> release v1.0.0
<span class="ok">${icon("check")}</span> ${STORE_HOST}</pre></div>
      <div class="step"><span class="num">2</span><div><h3>${t.home.steps[1].title}</h3><p>${rich(t.home.steps[1].text(STORE_HOST))}</p></div></div>
    </li>
    <li>
      <div class="scene scene-device">${handheld(html`<span class="installing"><span class="url">${STORE_HOST}/github.com/you/snake</span><b>${t.home.installing}</b><span class="bar"><i></i></span></span>`, "body-coral", "small")}</div>
      <div class="step"><span class="num">3</span><div><h3>${t.home.steps[2].title}</h3><p>${rich(t.home.steps[2].text(STORE_HOST))}</p></div></div>
    </li>
  </ol>
</section>

<section id="make" class="make">
  <div class="wrap make-grid">
    <div class="copy">
      <p class="kicker">${t.home.devStamp}</p>
      <h2 class="display">${t.home.devTitle}</h2>
      <p>${rich(t.home.devText)}</p>
      <div class="btns"><a class="btn sun" href="https://github.com/gizlet/template/generate">${t.home.template}</a><a class="btn ghost" href="https://github.com/gizlet/skill">${t.home.skill}</a><a class="btn ghost" href="/create">${t.home.fromScratch}</a></div>
    </div>
    <figure class="tree">
      <figcaption>${t.home.treeCaption}</figcaption>
      <pre class="code"><code><b>${icon("folder")} snake/</b>
  ${icon("file")} .github/workflows/release.yml  <span class="c"># ${t.home.tree.workflow}</span>
  ${icon("file")} gizlet.toml                    <span class="c"># ${t.home.tree.index}</span>
  ${icon("file")} store/icon.png                 <span class="c"># ${t.home.tree.icon}</span>
  ${icon("folder")} src/                           <span class="c"># ${t.home.tree.source}</span></code></pre>
    </figure>
  </div>
</section>

<section class="wrap pillars">
  ${t.home.pillars.map((p) => html`<div><h3>${p.title}</h3><p>${rich(p.text)}</p></div>`)}
</section>
${signInDialog(t)}`;
}
