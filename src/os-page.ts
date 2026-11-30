/**
 * gizlet.io/os: what Gizlet OS is (rootfs, runtime, launcher) and how to use the launcher. The copy is in
 * src/i18n.ts (`os`); the screenshots in public/static/os/ are Launcher captures from gizlet/os.
 */
import { html, raw } from "hono/html";
import { handheld } from "./devices";
import { icon } from "./icons";
import { MESSAGES, rich, type Locale } from "./i18n";

type Row = { title: string; text: string };

const shot = (name: string, alt: string, lazy = true) =>
  html`<img class="os-shot" src="/static/os/${name}.webp" width="1280" height="960" alt="${alt}"${lazy ? raw(' loading="lazy" decoding="async"') : ""}>`;

/** Rows with the title beside the text. */
const rows = (items: readonly Row[]) =>
  html`<dl class="os-rows">${items.map((r) => html`<div><dt>${r.title}</dt><dd>${rich(r.text)}</dd></div>`)}</dl>`;

const figure = (name: string, alt: string, caption?: string) =>
  html`<figure class="os-figure">${shot(name, alt)}${caption ? html`<figcaption>${caption}</figcaption>` : ""}</figure>`;

export function osPage(lang: Locale) {
  const t = MESSAGES[lang].os;
  const s = t.sections;
  const guide = ["start", "controls", "pages", "store", "settings", "time", "storage", "profiles", "power"] as const;
  const h3 = (id: (typeof guide)[number]) => html`<h3 class="os-h3" id="${id}">${s[id]}</h3>`;
  return html`<section class="band os-band">
  <div class="wrap device-hero">
    <div class="copy">
      <p class="kicker">${t.kicker}</p>
      <h1 class="display">${t.heading}</h1>
      <p class="lede">${t.lede}</p>
      <div class="btns"><a class="btn sun" href="/install">${t.install}</a><a class="btn ghost" href="#guide">${t.guide}</a></div>
    </div>
    <div class="device-art os-art">${handheld(html`<span class="now">${shot("home", "", false)}</span>`, "", "big")}</div>
  </div>
</section>

<div class="wrap os-page">
<nav class="os-toc" aria-labelledby="os-toc-title">
  <h2 id="os-toc-title">${t.toc}</h2>
  <ol>
    <li><a href="#system">${s.system}</a></li>
    <li><a href="#guide">${s.guide}</a><ol>${guide.map((id) => html`<li><a href="#${id}">${s[id]}</a></li>`)}</ol></li>
    <li><a href="#updates">${s.updates}</a></li>
    <li><a href="#developers">${s.developers}</a></li>
  </ol>
</nav>

<div class="os-main">
<section aria-labelledby="system">
  <h2 class="section-title" id="system">${s.system}</h2>
  <p class="lede os-lede">${t.systemLede}</p>
  <ol class="os-stack">${t.layers.map(
    (l) => html`<li class="os-layer os-${l.id}">
    <div class="os-layer-name"><b>${l.name}</b><span>${l.role}</span></div>
    <div><p>${rich(l.text)}</p><ul>${l.facts.map((f) => html`<li>${icon("check")} ${rich(f)}</li>`)}</ul></div>
  </li>`,
  )}</ol>
  <h3 class="os-h3" id="cards">${t.cardTitle}</h3>
  ${rows(t.card)}
</section>

<section aria-labelledby="guide">
  <h2 class="section-title" id="guide">${s.guide}</h2>
  <p class="lede os-lede">${t.guideLede}</p>

  ${h3("start")}
  ${rows(t.start)}

  ${h3("controls")}
  <p class="os-p">${t.controlsLede}</p>
  <dl class="os-rows os-keys">${t.controls.map((c) => html`<div><dt>${c.keys.map((k, i) => html`${i ? html`<span class="os-plus">${t.or}</span>` : ""}<kbd>${k}</kbd>`)}</dt><dd>${rich(c.text)}</dd></div>`)}</dl>

  ${h3("pages")}
  <p class="os-p">${t.pagesLede}</p>
  <div class="os-gallery">${t.pages.map((p) => html`<figure class="os-figure">${shot(p.shot, p.alt)}<figcaption><b>${p.title}</b> ${rich(p.text)}</figcaption></figure>`)}</div>

  ${h3("store")}
  ${rows(t.store)}

  ${h3("settings")}
  <p class="os-p">${t.settingsLede}</p>
  <dl class="os-rows">${t.settings.map((r) => html`<div><dt>${r.title}</dt><dd>${rich(r.text)}${r.anchor ? html` <a href="#${r.anchor}">${t.more}</a>` : ""}</dd></div>`)}</dl>
  <div class="os-gallery os-gallery-4">${t.settingsShots.map((p) => figure(p.shot, p.alt, p.caption))}</div>

  ${h3("time")}
  <p class="os-p">${t.timeLede}</p>
  <div class="os-split">${figure("time", t.timeAlt)}${rows(t.time)}</div>
  <div class="flash-aside os-fix">${t.timeFix.map((f) => html`<div><h4>${f.title}</h4><p>${rich(f.text)}</p></div>`)}</div>

  ${h3("storage")}
  <div class="os-split">${figure("storage", t.storageAlt)}${rows(t.storage)}</div>

  ${h3("profiles")}
  <p class="os-p">${t.profilesLede}</p>
  <div class="flash-aside os-lists">
    <div><h4>${t.profileOwnTitle}</h4><ul>${t.profileOwn.map((x) => html`<li>${rich(x)}</li>`)}</ul></div>
    <div><h4>${t.profileSharedTitle}</h4><ul>${t.profileShared.map((x) => html`<li>${rich(x)}</li>`)}</ul></div>
  </div>
  <p class="note">${rich(t.profileSwitch)}</p>

  ${h3("power")}
  <div class="os-split">${figure("power", t.powerAlt)}${rows(t.power)}</div>
</section>

<section aria-labelledby="updates">
  <h2 class="section-title" id="updates">${s.updates}</h2>
  ${rows(t.updates)}
</section>

<section aria-labelledby="developers">
  <h2 class="section-title" id="developers">${s.developers}</h2>
  <p class="lede os-lede">${rich(t.devLede)}</p>
  <dl class="os-rows os-cmds">${t.commands.map((c) => html`<div><dt><code>${c.cmd}</code></dt><dd>${c.text}</dd></div>`)}</dl>
  <div class="os-dev-notes">${rows(t.dev)}</div>
  <ul class="os-links">${t.links.map((l) => html`<li><a href="${l.href}">${l.text} ${icon("arrow-right")}</a></li>`)}</ul>
</section>
</div>
</div>`;
}
