// The home page: a cartridge going into a handheld, the address box, the listed gizlets as
// cartridges, the invite to Discord, how a gizlet gets made, and the template for developers.
// Data: src/site.ts (homeData).
import { signInDialog } from "../community.js";
import { html, raw } from "../html.js";
import { localized, rich } from "../text.js";
import { gizletStyles, patternClasses } from "../theme.js";
import { art, AUTHOR, bootScreen, cart, DISCORD_URL, empty, ghostCart, handheld, icon, nameOf, QQ_GROUP, shell, STORE_HOST } from "../ui.js";

export const wide = true;

export const title = (d, t) => t.meta.title;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => [d.star, ...d.sections.flatMap((s) => s.gizlets)];

export const styles = (d) => gizletStyles(shows(d));

/** Hero title lines, with the *emphasis* markup. */
const heroTitle = (t) => html`${t.home.title.map((line, i) => html`${i ? raw("<br>") : ""}${rich(line)}`)}`;

const ticker = (t) => {
  const cycle = html`<div class="cycle">${t.home.facts.map((fact) => html`<span>${fact}</span><i></i>`)}</div>`;
  return html`<div class="ticker" aria-hidden="true"><div class="run">${cycle}${cycle}</div></div>`;
};

/**
 * The invite to the community's Discord server, beside a drawing of its #general channel, with the QQ
 * group and the author's X and GitHub. The Discord and QQ buttons open their dialogs (layout.js).
 */
const community = (t) => {
  const c = t.home.community;
  return html`<section id="community" class="community">
  <div class="wrap community-grid">
    <div class="copy">
      <p class="kicker">${icon("discord-logo")}${c.stamp}</p>
      <h2 class="display">${c.title}</h2>
      <p>${c.text}</p>
      <div class="btns"><a class="btn discord dialog-opener" href="${DISCORD_URL}" data-dialog="discord-dialog" aria-haspopup="dialog">${icon("discord-logo")}${c.button}${icon("arrow-right")}</a><span class="invite">${DISCORD_URL.replace("https://", "")}</span></div>
      <div class="community-more"><span>${c.elsewhere}</span><button type="button" class="community-chip dialog-opener" data-dialog="qq-dialog" aria-haspopup="dialog"><span class="qq-badge" aria-hidden="true">QQ</span>${t.social.qq.label} ${QQ_GROUP}</button><a class="community-chip dialog-opener" href="${AUTHOR.x}" data-dialog="x-dialog" aria-haspopup="dialog">${icon("x-logo")}${AUTHOR.xHandle}</a><a class="community-chip dialog-opener" href="${AUTHOR.github}" data-dialog="github-dialog" aria-haspopup="dialog">${icon("github-logo")}github.com/${AUTHOR.login}</a></div>
      <p class="community-note">${c.authorNote}</p>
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
  const star = d.star;
  // Automatic sections by id; hand-picked collections by their own titles.
  const title = (s) => (Object.hasOwn(t.home.sections, s.id) ? t.home.sections[s.id] : localized(s.titles, s.title, lang));
  const screen = star ? html`<span class="now">${art(star, true)}<b>${nameOf(star, lang)}</b></span>` : bootScreen;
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
      ${star
        ? html`<a class="rig-cart cart ${shell(star)}${patternClasses(star)}" href="/${star.repo}" tabindex="-1" aria-hidden="true"><span class="grip" data-peetty="perch"></span><span class="label">${art(star)}</span></a>`
        : html`<span class="rig-cart cart s1" aria-hidden="true"><span class="grip" data-peetty="perch"></span><span class="label"><span class="pic p1"></span></span></span>`}
      ${handheld(screen, "body-sun", "big")}
      ${star ? html`<a class="caption" href="/${star.repo}">${t.home.featured(nameOf(star, lang))}</a>` : ""}
    </div>
  </div>
</section>

${ticker(t)}

<section id="gizlets" class="wrap shelf">
  ${d.sections.length
    ? d.sections.map(
        (s) => html`<div class="row-head"><h2>${title(s)}</h2><a href="/explore">${t.home.seeAll}</a></div>
  <div class="carts">${s.gizlets.map((g) => cart(g, t, lang))}</div>`,
      )
    : html`<div class="row-head"><h2>${t.home.emptyTitle}</h2></div>
  ${empty(ghostCart, t.home.emptyText, { action: html`<a class="btn" href="#make">${t.home.emptyButton}</a>` })}`}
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
      <div class="btns"><a class="btn sun" href="https://github.com/gizlet/template/generate">${t.home.template}</a><a class="btn ghost" href="https://github.com/gizlet/skills">${t.home.skill}</a></div>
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
