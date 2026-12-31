// A gizlet's page, gizlet.io/github.com/<owner>/<repo>: a band in the gizlet's own colour with its
// cartridge going into a handheld, the link to install it, a like button and its star rating,
// screenshots, the about page from its repository, comments and its activity of the
// last 30 days, its controls, its developer with their links and its details.
// `sheet` is the same gizlet in short, which Explore, the home page and developer pages open over
// themselves (behaviors/sheet.js). Everything comes from the Worker and its download paths, so the
// page works the same through a mirror that cannot reach GitHub. Data: src/pages.ts (gizletData).
import { commentsSection, developerCard, developerChip, historySection, likeButton, ratingStars, signInDialog } from "../community.js";
import { html, raw } from "../html.js";
import { day, localized, plural, rich } from "../text.js";
import { gizletStyles, patternClasses, themeClass } from "../theme.js";
import { art, cart, copyButton, disambiguationContext, handheld, icon, pageOf, pill, shell } from "../ui.js";
import { launcherNotice } from "./launcher-notice.js";

export const wide = true;

const playButton = (d, t) => d.play_url ? html`<a class="btn sun gz-play" href="${d.play_url}" data-player-window target="_blank" rel="noopener noreferrer">${icon("play")}${t.community.gizlet.playWeb}</a>` : "";

export const title = (d, t, lang) => `${localized(d.names, d.name, lang)} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => [d, ...(d.more ?? [])];

export const styles = (d) => gizletStyles(shows(d));

const size = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** A button as the handheld labels it: face buttons by letter, the D-pad as a cross. */
function glyph(b, t) {
  if (b === "dpad") return html`<span class="key dpad" role="img" aria-label="${t.share.buttons.dpad}">${icon("plus")}</span>`;
  if (b === "start" || b === "select") return html`<span class="key wide">${t.share.buttons[b]}</span>`;
  if (b === "l" || b === "r") return html`<span class="key shoulder">${b.toUpperCase()}</span>`;
  return html`<span class="key face${b === "a" ? " a" : ""}">${b.toUpperCase()}</span>`;
}

/** Prominent note for shared runtime packages (not directly installed by players). */
function runtimeNotice(t) {
  return html`<p class="gz-status gz-runtime-note">${pill("wait", t.home.category.runtime, "code")}<span>${t.share.runtimePageNote}</span></p>`;
}

/** Primary action block in the hero and sheet: install box for apps/services, runtime notice for runtimes. */
const heroAction = (d, t) => (d.kind === "runtime" ? runtimeNotice(t) : installBox(d, t));

/** Developer-facing gizlet.toml snippet for referencing a shared runtime package. */
function runtimeUsageCard(d, t) {
  if (d.kind !== "runtime") return "";
  const snippet = d.has_entry ? `runner = "${d.repo}"` : `runtimes = ["${d.repo}"]`;
  return html`<section class="gz-card gz-rt-use">
      <h3>${t.share.runtimeUse}</h3>
      <div class="cmd">
        <div class="cmd-head"><span>gizlet.toml</span>${copyButton(snippet, t.devices.copy, t.devices.copied)}</div>
        <pre><code>${snippet}</code></pre>
      </div>
      <p class="note">${t.share.runtimeUseText}</p>
    </section>`;
}

/** What to type on a device: the repository address; the launcher's GitHub source fills in github.com/. */
function installBox(d, t) {
  const [source, path] = [d.repo.slice(0, d.repo.indexOf("/")), d.repo.slice(d.repo.indexOf("/") + 1)];
  const label = source === "gizlet.io" ? t.share.installHostedText : t.share.installText;
  return html`<div class="cmd gz-get">
        <div class="cmd-head"><span>${label}</span>${copyButton(d.repo, t.devices.copy, t.devices.copied)}</div>
        <pre><code><span class="p">${source}/</span>${path}</code></pre>
      </div>`;
}

/**
 * The page shows the stable release. A development release newer than it gets a row of its own; a
 * gizlet with only development releases says so.
 */
function devRow(d, t) {
  const s = t.share.dev;
  if (d.dev_only) return html`<p class="gz-dev">${pill("warn", s.only)}<span>${s.onlyText}</span></p>`;
  if (!d.dev) return "";
  return html`<p class="gz-dev">${pill("warn", s.newer(d.dev.version))}<span>${s.newerText}</span></p>`;
}

/** A package to download: the stable release's, with the newer development release's for the same target beside it. */
function packageRows(d, t) {
  const s = t.share;
  const dev = d.dev?.packages.filter((p) => p.url) ?? [];
  const devFor = (p) => dev.find((q) => q.target === p.target && q.tier === p.tier);
  const devLink = (p) => html` · <a href="${p.url}">${s.dev.label}</a>`;
  const stable = d.packages.map((p) => {
    const other = devFor(p);
    return html`<li>${p.url ? html`<a href="${p.url}">${p.target}</a>` : html`<span>${p.target}</span>`}<small>${s.tier[p.tier] ?? p.tier}${p.size ? ` · ${size(p.size)}` : ""}${other ? devLink(other) : ""}</small></li>`;
  });
  // Targets only the development release builds for.
  const only = dev.filter((p) => !d.packages.some((q) => q.target === p.target && q.tier === p.tier)).map(
    (p) => html`<li><a href="${p.url}">${p.target}</a><small>${s.tier[p.tier] ?? p.tier}${p.size ? ` · ${size(p.size)}` : ""} · ${s.dev.label}</small></li>`,
  );
  return [...stable, ...only];
}

const platformLabel = (d, t) =>
  d.kind === "app" && d.platform ? (d.platform_name ?? t.community.explore.platformNames[d.platform] ?? d.platform) : null;

const gameNotice = (d, t, lang) =>
  d.kind === "app" && d.category === "game" ? launcherNotice(d.platform, t, lang) : "";

/** Listed in the handheld Store, in My ROMs compatibility library, published on the web only, or kept out of lists. */
function status(d, t) {
  const c = t.community.gizlet;
  if (d.kind === "runtime") return "";
  if (!d.publish) return html`<p class="gz-status">${pill("wait", c.optedOut, "circle")}${c.optedOutText}</p>`;
  if (d.requires_local_assets) return html`<p class="gz-status gz-roms-status">${pill("roms", c.myRoms, "folder")}${c.myRomsText}</p>`;
  if (d.visibility === "listed") return html`<p class="gz-status">${pill("ok", c.pick, "storefront")}${c.pickText}</p>`;
  const why = d.why ? html` <code>${d.why}</code>` : "";
  return html`<p class="gz-status">${pill("wait", c.published, "circle")}${c.publishedText}${why}</p>`;
}

/** Clickable runtime dependency badges showing name, slug, version and package size. */
function runtimeDepsCard(d, t, lang) {
  if (!d.runtime_deps?.length) return "";
  const s = t.share;
  return html`<section class="gz-card gz-rt-card">
      <h3>${s.runtimes}</h3>
      <ul class="gz-rt-list">${d.runtime_deps.map((rt) => {
        const title = localized(rt.names, rt.name, lang);
        const slug = rt.repo.split("/").at(-1) ?? rt.repo;
        const meta = rt.unavailable
          ? s.runtimeUnavailable
          : [rt.version ? s.version(rt.version) : null, rt.size ? size(rt.size) : null].filter(Boolean).join(" · ");
        const cls = `gz-rt-badge${rt.role === "runner" ? " is-runner" : ""}${rt.unavailable ? " is-unavailable" : ""}`;
        const inner = html`
          <span class="gz-rt-top"><b>${title}</b><span class="gz-rt-role">${rt.role === "runner" ? s.runner : s.runtimeDep}</span></span>
          <span class="gz-rt-sub"><code>${slug}</code>${meta ? html`<small>${meta}</small>` : ""}</span>`;
        return rt.unavailable
          ? html`<li><span class="${cls}" data-runtime="${rt.repo}">${inner}</span></li>`
          : html`<li><a class="${cls}" href="${pageOf(rt.repo)}" data-runtime="${rt.repo}">${inner}</a></li>`;
      })}</ul>
      <p class="note">${s.runtimeHint}</p>
    </section>`;
}

const commentsLink = (t, lang, d, href) => html`<a class="gz-comments" href="${href}">${icon("chat-circle")}${plural(lang, t.community.gizlet.comments, d.comments)}</a>`;

const mp4Videos = (d) => (Array.isArray(d.videos) ? d.videos.filter((v) => v?.url && (!v.content_type || v.content_type === "video/mp4")) : []);

export function render(d, { t, lang }) {
  const s = t.share;
  const c = t.community;
  const shortShown = d.short ? `${d.host}/${d.short}` : null;
  const name = localized(d.names, d.name, lang);
  const description = localized(d.descriptions, d.description, lang);
  const installable = d.packages.some((p) => p.url);
  const updated = day(lang, d.updated_at);
  const category = t.home.category[d.category ?? d.kind] ?? t.home.category.app;
  const platform = platformLabel(d, t);
  const theme = themeClass(d.color) ? ` ${themeClass(d.color)}` : "";
  const videos = mp4Videos(d);
  const poster = d.screenshots[0]?.src ?? d.cover_url ?? "";
  const screen = videos[0]
    ? html`<video class="shot gz-hero-video" src="${videos[0].url}"${poster ? html` poster="${poster}"` : ""} autoplay muted loop playsinline preload="metadata"></video>`
    : d.screenshots[0]
      ? html`<img class="shot" src="${d.screenshots[0].src}" alt="">`
      : html`<span class="now">${art(d, true)}</span>`;
  const dev = d.developer;
  const reportEntry = d.quality_available
    ? html`<a class="gz-quality-link" href="${pageOf(d.repo)}/review"><span class="quality-mini-grade">${d.quality_grade && d.quality_score != null ? `${d.quality_grade} · ${d.quality_score}` : "Q"}</span>${lang === "ja" ? "品質レポート" : lang === "en" ? "Quality report" : lang === "zh-TW" ? "品質報告" : "质量报告"}</a>`
    : "";

  const isRuntime = d.kind === "runtime";
  return html`<section class="band gz-band${theme}${patternClasses(d)}">
  <div class="wrap gz-hero${isRuntime ? " is-runtime" : ""}">
    <div class="copy">
      <a class="back" href="/explore">${icon("arrow-left")} ${t.explore.title}</a>
      <p class="kicker">${category}</p>
      <h1 class="display">${name}</h1>
      <p class="gz-by">${developerChip(dev)}</p>
      ${description ? html`<p class="lede">${description}</p>` : ""}
      ${playButton(d, t)}
      ${heroAction(d, t)}
      ${reportEntry}
      ${installable ? "" : html`<p class="gz-wait">${s.checking}</p>`}
      ${devRow(d, t)}
      <div class="gz-social">${likeButton(t, lang, d.repo, name, d.likes, true)}${commentsLink(t, lang, d, "#comments")}</div>
      ${ratingStars(t, lang, d.repo, name, d.rating)}
      <p class="gz-facts">${platform ? html`<a class="gz-platform" href="/explore?kind=app&category=${d.category ?? "app"}&platform=${d.platform}">${platform}</a>` : ""}${isRuntime ? html`<span class="gz-platform">${t.home.category.runtime}</span>` : ""}${d.requires_local_assets ? html`<a class="gz-local-assets" href="/dmca#game-compatibility">${s.localAssetsRequired}</a>` : ""}${d.background?.includes("audio") ? html`<span class="gz-background">${s.backgroundAudio}</span>` : ""}${shortShown ? html`<a class="gz-short" href="/${d.short}">${shortShown}</a>` : ""}${d.version ? html`<span>${s.version(d.version)}</span>` : ""}${d.license ? html`<span>${d.license}</span>` : ""}<span>${updated}</span></p>
    </div>
    ${isRuntime ? "" : html`<div class="rig gz-rig">
      <span class="cart rig-cart ${shell(d)}${patternClasses(d)}" aria-hidden="true"><span class="grip"></span><span class="label">${art(d)}</span></span>
      ${handheld(screen, "body-smoke", "big")}
    </div>`}
  </div>
</section>

<div class="wrap gz-page">
${status(d, t)}
${gameNotice(d, t, lang)}

${videos.length || d.screenshots.length
  ? html`<h2 class="section-title">${videos.length && d.screenshots.length ? (s.media ?? s.screenshots) : videos.length ? (s.videos ?? s.screenshots) : s.screenshots}</h2>
<div class="gz-shots">${videos.map((v) => html`<figure class="gz-video-card"><video src="${v.url}"${poster ? html` poster="${poster}"` : ""} controls muted playsinline preload="metadata"></video>${v.title ? html`<figcaption>${v.title}</figcaption>` : ""}</figure>`)}${d.screenshots.map((u) => html`<a href="${u.full}"><img src="${u.src}" alt="" width="640" height="480" loading="lazy" decoding="async"></a>`)}</div>`
  : ""}

<div class="gz-body">
  <div class="gz-main">
    <section class="gz-about">
      <h2 class="section-title">${s.about}</h2>
      <div class="prose">${d.about ? raw(d.about) : html`<p>${description ?? ""}</p>`}</div>
    </section>
    ${commentsSection(t, lang, d.repo, name, d.comments, d.thread)}
    ${historySection(t, lang, d.history ?? [])}
  </div>
  <aside class="gz-side">
    ${developerCard(t, lang, dev, d.links, d.private ? null : d.github_url)}
    ${d.controls.length
      ? html`<section class="gz-card">
      <h3>${s.controls}</h3>
      <ul class="gz-controls">${d.controls.map((ctl) => html`<li>${glyph(ctl.button, t)}<span>${localized(ctl.actions, ctl.action, lang)}</span></li>`)}</ul>
    </section>`
      : ""}
    ${d.permissions?.length
      ? html`<section class="gz-card">
      <h3>${s.permissions}</h3>
      <ul class="gz-permissions">${d.permissions.map((p) => html`<li><span class="gz-permission">${s.permission[p] ?? p}</span><code>${p}</code></li>`)}</ul>
      <p class="note">${s.permissionsText}</p>
    </section>`
      : ""}
    ${d.optional_assets?.length
      ? html`<section class="gz-card gz-dlc-card">
      <h3>${s.optionalAssets}</h3>
      <ul class="gz-dlcs">${d.optional_assets.map((a) => {
        const label = localized(a.titles ?? {}, a.title ?? a.name, lang);
        const meta = a.download ? (a.size ? size(a.size) : "") : s.localAssetOnly;
        return html`<li><span class="gz-dlc-title">${label}</span>${meta ? html`<small>${meta}</small>` : ""}</li>`;
      })}</ul>
      <p class="note">${s.optionalAssetsText}</p>
    </section>`
      : ""}
    ${runtimeUsageCard(d, t)}
    ${runtimeDepsCard(d, t, lang)}
    <section class="gz-card">
      <h3>${s.details}</h3>
      <dl class="gz-details">
        ${d.kind === "runtime" ? html`<div><dt>${s.type}</dt><dd>${t.home.category.runtime}</dd></div>` : ""}
        ${platform ? html`<div><dt>${s.platform}</dt><dd><a href="/explore?kind=app&category=${d.category ?? "app"}&platform=${d.platform}">${platform}</a></dd></div>` : ""}
        ${d.version ? html`<div><dt>${s.versionTitle}</dt><dd>${d.version}</dd></div>` : ""}
        <div><dt>${s.updated}</dt><dd>${updated}</dd></div>
        ${d.license ? html`<div><dt>${s.license}</dt><dd>${d.license}</dd></div>` : ""}
        ${d.kind === "runtime" && d.rootfs ? html`<div><dt>${s.rootfs}</dt><dd><code>${d.rootfs}</code></dd></div>` : ""}
        ${d.mount_names?.length ? html`<div><dt>${s.mountNames}</dt><dd class="gz-tags gz-mounts">${d.mount_names.map((m) => html`<code>${m}</code>`)}</dd></div>` : ""}
        ${d.payload ? html`<div><dt>${s.payload}</dt><dd><code>${d.payload}</code></dd></div>` : ""}
        ${d.args?.length ? html`<div><dt>${s.args}</dt><dd><code>${d.args.join(" ")}</code></dd></div>` : ""}
        <div><dt>${s.downloads}</dt><dd>${d.downloads}</dd></div>
        <div><dt>${c.gizlet.fame}</dt><dd class="gz-flame">${icon("fire")}${new Intl.NumberFormat(lang).format(d.flame ?? 0)}</dd></div>
        ${d.tags.length ? html`<div><dt>${s.tags}</dt><dd class="gz-tags">${d.tags.map((tag) => html`<span>${tag}</span>`)}</dd></div>` : ""}
        ${d.github_url ? html`<div><dt>${s.source}</dt><dd><a href="${d.github_url}">${d.github_url.replace(/^https:\/\/github\.com\//, "")}</a></dd></div>` : ""}
        ${shortShown ? html`<div><dt>${s.shortLink}</dt><dd><a href="/${d.short}">${shortShown}</a></dd></div>` : ""}
      </dl>
    </section>
    <section class="gz-card">
      <h3>${s.packages}</h3>
      <ul class="gz-pkgs">${packageRows(d, t)}</ul>
      <p class="note">${rich(s.packagesText)}</p>
    </section>
  </aside>
</div>

${d.more.length
  ? (() => {
      const disambiguate = disambiguationContext(d.more, lang);
      return html`<section class="gz-more">
  <div class="row-head"><h2>${c.developer.more.replace("{name}", dev.name ?? dev.login)}</h2><a href="${dev.href ?? `/github.com/${dev.login}`}">${c.developer.seeAll}</a></div>
  <div class="carts">${d.more.map((m) => cart(m, t, lang, { disambiguate }))}</div>
</section>`;
    })()
  : ""}
</div>
${signInDialog(t)}`;
}

/**
 * The gizlet in short, in a sheet over Explore, the home page or a developer's page: what it is, who
 * made it and where to follow them, a like button, how to install it and a few screenshots, with the
 * way to its full page and comments. Data: src/pages.ts (sheetData).
 */
export function sheet(d, { t, lang }) {
  const c = t.community;
  const name = localized(d.names, d.name, lang);
  const description = localized(d.descriptions, d.description, lang);
  const category = t.home.category[d.category ?? d.kind] ?? t.home.category.app;
  const platform = platformLabel(d, t);
  const theme = themeClass(d.color) ? ` ${themeClass(d.color)}` : "";
  const dev = d.developer;
  const page = pageOf(d.repo);
  const isRuntime = d.kind === "runtime";
  const videos = mp4Videos(d);
  const poster = d.screenshots[0]?.src ?? d.cover_url ?? "";
  const shotLimit = videos.length ? 2 : 3;
  return html`<article class="sheet-body" data-repo="${d.repo}" aria-labelledby="sheet-title">
  <header class="sheet-head gz-band${theme}${patternClasses(d)}">
    ${d.cover_url ? html`<img class="sheet-cover" src="${d.cover_url}" alt="" loading="lazy" decoding="async">` : ""}
    <div class="sheet-id">
      ${isRuntime ? "" : html`<span class="cart sheet-cart ${shell(d)}${patternClasses(d)}" aria-hidden="true"><span class="label">${art(d)}</span></span>`}
      <div>
        <p class="kicker">${category}${platform ? html` · ${platform}` : ""}${d.requires_local_assets ? html` · ${c.gizlet.myRoms}` : d.visibility === "listed" ? html` · ${c.gizlet.pick}` : ""}</p>
        <h2 id="sheet-title" class="display">${name}</h2>
        <p class="gz-by">${developerChip(dev)}${d.version ? html`<span class="sheet-version">${t.share.version(d.version)}</span>` : ""}</p>
      </div>
    </div>
  </header>
  <div class="sheet-main">
    <div class="sheet-scroll">
      ${description ? html`<p class="sheet-text">${description}</p>` : ""}
      ${videos.length || d.screenshots.length ? html`<div class="sheet-shots">${videos[0] ? html`<video class="sheet-video" src="${videos[0].url}"${poster ? html` poster="${poster}"` : ""} autoplay muted loop playsinline controls preload="metadata"></video>` : ""}${d.screenshots.slice(0, shotLimit).map((u) => html`<img src="${u.src}" alt="" width="640" height="480" loading="lazy" decoding="async">`)}</div>` : ""}
      <div class="sheet-social">${likeButton(t, lang, d.repo, name, d.likes, true)}${commentsLink(t, lang, d, `${page}?view=page#comments`)}</div>
      ${heroAction(d, t)}
      ${devRow(d, t)}
      ${gameNotice(d, t, lang)}
      ${developerCard(t, lang, dev, d.links, d.private ? null : d.github_url)}
    </div>
    <div class="sheet-actions"><a class="btn small sheet-open" href="${page}">${c.gizlet.openPage}${icon("arrow-right")}</a>${playButton(d, t)}</div>
  </div>
</article>`;
}
