/**
 * gizlet.io: the home page, Explore, Gizlet OS, Install, gizlet pages and the account pages the
 * sign-in flows need (sign in, approve a device, account), in every language of src/i18n.ts.
 *
 * The site is one page that changes in place. Each route here loads its page's data and renders it
 * with the same view the browser uses (public/static/app/views), so a page opened directly arrives
 * whole; the browser then takes over (public/static/app/router.js) and asks for the next page's data
 * at /_data/<lang>/<path>?<query>, answered by the same route as JSON:
 * `{ view, status, lang, version, data }`, or `{ redirect }` where the page would redirect.
 */
import { Hono, type Context } from "hono";
import type { ContentfulStatusCode, RedirectStatusCode } from "hono/utils/http-status";
import { accountData, accountPageData, gizletManagePageData, lanHandheld, type AccountUser } from "./account";
import { LAN_KEY, lanOrigin, NONCE } from "./lan";
import { siteHosts, withAuth } from "./api";
import { deviceAccountLabel, deviceNextPath, isDeviceNext, PUBLISH_CLIENT } from "./auth";
import { CATEGORIES, isCategory, postUrl } from "./blog";
import { blogFeed, blogMapData, blogMarkdown, blogOverviewData, blogPostData, blogSectionData, llmsTxt } from "./blog-page";
import { CARD_FRAMES, cardData, cardImage, cardJson, cardUrl, parseCardQuery, RenderUnavailable } from "./card";
import { CardBusy } from "./card-image";
import { getProfile, KEEP_REVISIONS, listRevisions, readRevision } from "./cloud";
import { ART_REVISION_COL, getGizletRead, isWebHidden, parse, storeArtUrl, type GizletRow } from "./db";
import type { Env } from "./env";
import { pgRead, queryAll, queryOne } from "./pg";
import { findHandheld, handheldData, installData, portProgress, wantCounts } from "./devices";
import { findHandle } from "./handles";
import { availableOsReleases } from "./os-release";
import { MAX_THEMES, patternRule, THEME_FILE, THEME_VERSION, themeCss } from "./theme";
import { DEFAULT_LOCALE, LOCALES, matchLocale, MESSAGES, requestLocale, type Locale } from "./i18n";
import { ensureGizlet } from "./registry";
import { currentLink, LINK_MAX, LINK_MIN, resolveLink, shortLinkIn } from "./links";
import { cardPageData, developerData, dmcaData, exploreData, gizletData, homeData, leaderboardData, qualityReportData, sheetData } from "./pages";
import { HOSTED_HOST, hostedRef, pagePath, parseRepoAddress, refOfKey, repoRef, type RepoRef } from "./repo";
import { shopRegions } from "./shop";
import { isSocialPlatform, type SocialPlatform } from "./social-profiles";
import type { RankingScope } from "./contributors";
import { siteVersion } from "./version";
import { WEB_TARGET } from "./check";
import { playerPage } from "./player-page";
import type { Control } from "./schema";
import { localized } from "../public/static/app/text.js";
import { documentHtml, staticRoot } from "../public/static/app/layout.js";
import { VIEWS } from "../public/static/app/views/index.js";
import { capture as cardCapture } from "../public/static/app/views/card.js";
import { sheet as gizletSheet } from "../public/static/app/views/gizlet.js";
import { results as handheldResults } from "../public/static/app/views/install.js";

type App = { Bindings: Env; Variables: { lang: Locale } };
type C = Context<App>;
type ViewName = keyof typeof VIEWS;
export const site = new Hono<App>();

const csp = "default-src 'self'; img-src 'self' https:; script-src 'self' https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/; style-src 'self' 'sha256-UB+6BwcvJA1QlPJM1T0bOr3BDMWCtOYZkG6vNR1IFtA=' 'sha256-jczsp727QLOVi6d1JklgY017UKa+852gQkhePYVmG2c=' 'sha256-PUUDMs74MdddfyVHQrcJX/ynaD1QTColrfgyCMElF7o='; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://github.com";

function siteCsp(env: Env): string {
  const media = new Set<string>(["'self'"]);
  for (const host of Object.values(env.STORE_ART_CDNS ?? {})) {
    if (host && /^[A-Za-z0-9.-]+(?::\d+)?$/.test(host)) media.add(`https://${host}`);
  }
  if (env.STORE_ART_ORIGIN) {
    try {
      media.add(new URL(env.STORE_ART_ORIGIN).origin);
    } catch {}
  }
  return csp.replace("img-src 'self' https:;", `img-src 'self' https:; media-src ${[...media].join(" ")};`);
}

const LANG_COOKIE = "lang";
const DATA_PREFIX = "/_data/";

/** The language from `?lang=`, the one a data request names, the `lang` cookie, then Accept-Language. */
function pickLocale(c: C): { lang: Locale; chosen: boolean } {
  const fromQuery = matchLocale(c.req.query("lang"));
  if (fromQuery) return { lang: fromQuery, chosen: true };
  const asked = c.env.DATA_LANG as Locale | undefined;
  return { lang: asked ?? requestLocale(c.req.raw.headers), chosen: false };
}

const langOf = (c: C): Locale => c.get("lang") ?? DEFAULT_LOCALE;

/** What views render with besides their data: the language and its strings, and where the page is. */
function viewContext(c: C) {
  const lang = langOf(c);
  return { lang, t: MESSAGES[lang], path: c.req.path, search: new URL(c.req.url).search.slice(1), origin: c.env.SITE_ORIGIN, version: siteVersion(c.env) };
}

/** A page: its view rendered whole, or for the browser that renders it itself, its data. */
function respond(c: C, view: ViewName, data: unknown, status: ContentfulStatusCode = 200) {
  if (c.env.DATA_LANG) return c.json({ view, status, lang: langOf(c), version: siteVersion(c.env), data }, status);
  return c.html(documentHtml(viewContext(c), view, VIEWS[view], data, Date.now()).toString(), status);
}

/** A redirect, which the browser follows itself when it asked for a page's data. */
function go(c: C, location: string, status: RedirectStatusCode = 302) {
  if (c.env.DATA_LANG) return c.json({ redirect: location });
  return c.redirect(location, status);
}

site.use("*", async (c, next) => {
  // A page's data: answered by the page's own route (below), through the request it makes.
  if (c.req.path.startsWith(DATA_PREFIX) && !c.env.DATA_LANG) return next();
  const { lang, chosen } = pickLocale(c);
  c.set("lang", lang);
  await next();
  const type = c.res.headers.get("content-type") ?? "";
  if (type.startsWith("text/html")) {
    // A page may set its own, such as the player's, which frames a game.
    if (!c.res.headers.has("content-security-policy")) c.res.headers.set("content-security-policy", siteCsp(c.env));
    c.res.headers.set("x-content-type-options", "nosniff");
    if (!c.res.headers.has("referrer-policy")) c.res.headers.set("referrer-policy", "strict-origin-when-cross-origin");
    c.res.headers.set("content-language", lang);
    c.res.headers.append("vary", "Accept-Language, Cookie");
  } else if (c.env.DATA_LANG && type.startsWith("application/json")) {
    c.res.headers.set("x-content-type-options", "nosniff");
    c.res.headers.set("content-language", lang);
    if (!c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "no-cache");
  }
  if (chosen) {
    const secure = new URL(c.req.url).protocol === "https:" ? "; Secure" : "";
    c.res.headers.append("set-cookie", `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`);
  }
});

/** /_data/<lang>/<path>?<query>: the page at <path>, as data in that language. */
site.get(`${DATA_PREFIX}*`, async (c) => {
  const url = new URL(c.req.url);
  const m = /^\/_data\/([^/]+)(\/.*)?$/.exec(url.pathname);
  const lang = m && LOCALES.find((l) => l === m[1]);
  const path = m?.[2] ?? "/";
  if (!lang || path.startsWith(DATA_PREFIX)) return c.json({ error: { code: "not_found", message: "no such page" } }, 404);
  if (/\/review$/.test(path)) c.header("cache-control", "no-store");
  url.pathname = path;
  return site.fetch(new Request(url, c.req.raw), { ...c.env, DATA_LANG: lang }, c.executionCtx);
});

site.get("/", async (c) => respond(c, "home", await homeData(c.env)));

/** The empty page the service worker keeps, for opening saved pages offline (public/static/app/sw.js). */
site.get("/_shell", (c) => {
  c.header("cache-control", "no-cache");
  return respond(c, "shell", {});
});

site.get("/shop", (c) => respond(c, "shop", { regions: shopRegions }));

site.get("/dmca", (c) => respond(c, "dmca", dmcaData()));

site.get("/status", (c) => {
  const destination = new URL("https://status.gizlet.io/");
  const language = matchLocale(c.req.query("lang"));
  if (language) destination.searchParams.set("lang", language.startsWith("zh") ? "zh-CN" : "en");
  return c.redirect(destination.href, 302);
});

/** The home page's "Got a link?" box: any way of writing a GitHub repository opens its share page. */
site.get("/open", async (c) => {
  const url = c.req.query("url") ?? "";
  const r = parseRepoAddress(url, siteHosts(c.env));
  if (r) return go(c, pagePath(r.key));
  // A short link to a gizlet: gizlet.io/<id>.
  const short = shortLinkIn(url, siteHosts(c.env));
  const found = short ? await resolveLink(c.env, short) : null;
  if (found && !isWebHidden(found.gizlet.visibility)) return go(c, pagePath(found.gizlet.repo));
  return respond(c, "home", await homeData(c.env, url), 400);
});

/** Explore's Voting tab is Explore itself now, sorted by likes. */
site.get("/explore/voting", (c) => go(c, `/explore${new URL(c.req.url).search}`, 301));

site.get("/explore", async (c) => respond(c, "explore", await exploreData(c.env, langOf(c), c.req.query())));

/** The page was called Devices first; keep old links working. */
site.get("/devices", (c) => go(c, `/install${new URL(c.req.url).search}`, 301));
site.get("/devices/:id", (c) => go(c, `/install/${encodeURIComponent(c.req.param("id"))}`, 301));

site.get("/os", (c) => go(c, `/blog/gizlet-os${new URL(c.req.url).search}`, 301));
/** The create guide was a blog post before it was a page of its own; its address opens the page. */
site.get("/blog/create-your-first-gizlet", (c) => go(c, `/create${new URL(c.req.url).search}`, 301));

/** `?page=`, counting from 1; 0 when it is not a page number. */
function pageOf(c: C) {
  const n = c.req.query("page");
  return n === undefined ? 1 : /^[1-9]\d{0,5}$/.test(n) ? Number(n) : 0;
}

/** /blog with what remains of its query, where only `tag` and `page` mean anything. */
function blogQuery(c: C, path: string) {
  const query = new URLSearchParams();
  for (const name of ["tag", "page", "lang"]) {
    const value = c.req.query(name);
    if (value) query.set(name, value);
  }
  return query.size ? `${path}?${query}` : path;
}

/**
 * The blog (src/blog-page.ts), read from D1 on every request, so publishing shows at once: the
 * overview of its sections, or with `?tag=` every section's posts with the tag. `?category=` was its
 * filter before the sections; it goes to the section's own page.
 */
site.get("/blog", async (c) => {
  const category = c.req.query("category");
  if (category !== undefined) return go(c, blogQuery(c, isCategory(category) ? `/blog/${category}` : "/blog"), 301);
  const page = pageOf(c);
  const tag = c.req.query("tag") ?? "";
  if (!tag) return page === 1 ? respond(c, "blog", await blogOverviewData(c.env, langOf(c))) : notFound(c);
  const data = page ? await blogSectionData(c.env, "", page, langOf(c), tag) : null;
  if (!data) return notFound(c);
  return respond(c, "blog-section", data);
});

/** All posts, or a section's with `?category=`. */
site.get("/blog/feed.xml", async (c) => {
  const asked = c.req.query("category") ?? "";
  const category = isCategory(asked) ? asked : "";
  if (asked && !category) return notFound(c);
  return c.body(await blogFeed(c.env, category), 200, { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300" });
});

/** The map of the blog's sections and the posts to start with in each (views/blog-map.js). */
site.get("/blog/map", async (c) => respond(c, "blog-map", await blogMapData(c.env, langOf(c))));

/**
 * A section: its posts, newest first, a page at a time, optionally with a tag. One route for each,
 * at its exact address: an alternation in a route's pattern is not grouped, so /blog/newsletter
 * would be the news.
 */
for (const category of CATEGORIES) {
  site.get(`/blog/${category}`, async (c) => {
    const page = pageOf(c);
    const data = page ? await blogSectionData(c.env, category, page, langOf(c), c.req.query("tag") ?? "") : null;
    if (!data) return notFound(c);
    return respond(c, "blog-section", data);
  });
}

/** A post as Markdown, for agents: in the language its page would be. */
site.get("/blog/:file{[a-z0-9-]{1,80}\\.md}", async (c) => {
  const slug = c.req.param("file").slice(0, -3);
  const markdown = await blogMarkdown(c.env, slug, langOf(c));
  const headers = { "content-type": "text/markdown; charset=utf-8", vary: "Accept-Language, Cookie", "x-content-type-options": "nosniff" };
  if (!markdown) return c.body("Not found\n", 404, headers);
  return c.body(markdown, 200, { ...headers, link: `<${postUrl(c.env, slug)}>; rel="canonical"` });
});

/** The blog for agents: every post as a link to its Markdown, by section. */
site.get("/llms.txt", async (c) => c.body(await llmsTxt(c.env), 200, { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" }));

site.get("/blog/:slug{[a-z0-9-]{1,80}}", async (c) => {
  const data = await blogPostData(c.env, c.req.param("slug"), langOf(c));
  if (!data) return notFound(c);
  return respond(c, "post", data);
});

/** The Install page: pick an OS image deck / supported handheld for its guide, or vote for one that is not supported yet. */
site.get("/install", async (c) => {
  const query = { q: c.req.query("q"), status: c.req.query("status"), soc: c.req.query("soc"), page: c.req.query("page") };
  const isFragment = c.req.query("fragment") === "handhelds";
  const [wants, ports, releases] = await Promise.all([
    wantCounts(c.env),
    portProgress(c.env),
    isFragment ? Promise.resolve(null) : availableOsReleases(c.env.BUCKET, c.env.DL_ORIGIN),
  ]);
  const data = installData(query, wants, ports, releases);
  // Just the list, for pages that refresh it without a script (see behaviors/devices.js for the script).
  if (isFragment) return c.html(handheldResults(data, viewContext(c)).toString(), 200, { "cache-control": "no-store" });
  // Vote counts change as people vote: never kept by the browser's HTTP cache.
  c.header("cache-control", "no-cache");
  return respond(c, "install", data);
});

/** A supported handheld's four-step guide; its third step names the latest release for its SoC. */
site.get("/install/:id", async (c) => {
  const handheld = findHandheld(c.req.param("id"));
  if (handheld?.status !== "supported") return notFound(c);
  const data = handheldData(handheld.id, await availableOsReleases(c.env.BUCKET, c.env.DL_ORIGIN));
  if (!data) return notFound(c);
  return respond(c, "handheld", data);
});

/** Standalone Gizlet Fame overall leaderboard (/fame) and per-social-platform themed leaderboards (/fame/:platform). */
site.get("/fame", async (c) => {
  const scope: RankingScope = c.req.query("scope") === "total" ? "total" : "season";
  c.header("cache-control", "no-cache");
  return withAuth(c, async ({ pool }) => respond(c, "leaderboard", await leaderboardData(c.env, pool, "all", scope)));
});

site.get("/fame/:platform", async (c) => {
  const platform = c.req.param("platform").toLowerCase();
  if (!isSocialPlatform(platform)) return notFound(c);
  const scope: RankingScope = c.req.query("scope") === "total" ? "total" : "season";
  c.header("cache-control", "no-cache");
  return withAuth(c, async ({ pool }) => respond(c, "leaderboard", await leaderboardData(c.env, pool, platform as SocialPlatform, scope)));
});

/** Create: five steps from an AI buddy to a game or app on a handheld (views/create.js). */
site.get("/create", (c) => respond(c, "create", {}));

const scopeDenied = (c: C) => {
  c.header("cache-control", "private, no-store");
  return c.json({ error: { code: "scope", message: "This authorization can only publish hosted gizlets." } }, 403);
};

site.get("/login", (c) => {
  const forDevice = isDeviceNext(c.req.query("next"));
  if (forDevice) c.header("cache-control", "no-store");
  return respond(c, "login", {
    github: Boolean(c.env.GITHUB_CLIENT_ID && c.env.GITHUB_CLIENT_SECRET),
    x: Boolean(c.env.X_CLIENT_ID && c.env.X_CLIENT_SECRET),
    discord: Boolean(c.env.DISCORD_CLIENT_ID && c.env.DISCORD_CLIENT_SECRET),
    forDevice,
    dashboardOrigin: c.env.DASHBOARD_ORIGIN ?? "",
  });
});

site.get("/reset-password", (c) => {
  c.header("cache-control", "private, no-store");
  c.header("referrer-policy", "no-referrer");
  const token = (c.req.query("token") ?? "").trim();
  const invalidToken = !token && Boolean((c.req.query("error") ?? "").trim());
  return respond(c, "reset-password", {
    hasToken: Boolean(token),
    invalidToken,
    dashboardOrigin: c.env.DASHBOARD_ORIGIN ?? "",
  });
});

/** Approve a device code: signed out, go straight to sign-in and come back with the code. */
site.get("/device", async (c) => {
  const userCode = c.req.query("user_code") ?? "";
  const result = await withAuth(c, async ({ auth }) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return "signed out" as const;
    if ((session.session as { clientId?: string | null }).clientId === PUBLISH_CLIENT) return "forbidden" as const;
    return { account: deviceAccountLabel(session.user as AccountUser) };
  });
  if (result === "forbidden") return scopeDenied(c);
  c.header("cache-control", "private, no-store");
  if (result === "signed out") return go(c, `/login?${new URLSearchParams({ next: deviceNextPath(userCode) })}`);
  return respond(c, "device", { userCode, account: result.account });
});

/**
 * Open a handheld in this browser (src/lan.ts): the handheld sends the browser here with its LAN key
 * `k`, a nonce `n` and its own address `r`. Signed out, sign in and come back; then, if the handheld
 * is the user's with Wi-Fi Access on and `r` is one of its addresses, ask once (views/lan.js).
 */
site.get("/device/lan", async (c) => {
  const k = c.req.query("k") ?? "";
  const n = c.req.query("n") ?? "";
  const r = c.req.query("r") ?? "";
  const here = `/device/lan?${new URLSearchParams({ k, n, r })}`;
  const result = await withAuth(c, async ({ auth, pool }) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return "signed out" as const;
    if ((session.session as { clientId?: string | null }).clientId === PUBLISH_CLIENT) return "forbidden" as const;
    const user = session.user as AccountUser;
    const account = deviceAccountLabel(user);
    if (!LAN_KEY.test(k) || !NONCE.test(n)) return { state: "invalid" as const, account };
    const handheld = await lanHandheld(pool, user.id, { key: k });
    if (!handheld) return { state: "notYours" as const, account };
    const origin = lanOrigin(r, handheld.lan);
    if (!origin) return { state: "invalid" as const, account };
    const { name, model, os_version, lan } = handheld;
    return { state: "ask" as const, account, k, n, origin, handheld: { name, model, os_version, host: lan.host } };
  });
  if (result === "forbidden") return scopeDenied(c);
  c.header("cache-control", "private, no-store");
  c.header("referrer-policy", "no-referrer");
  if (result === "signed out") return go(c, `/login?${new URLSearchParams({ next: here })}`);
  return respond(c, "lan", result, result.state === "ask" ? 200 : result.state === "notYours" ? 404 : 400);
});

/** The signed-in user's account (src/account.ts); signed out, the sign-in page comes back here. */
site.get("/account", async (c) => {
  const data = await withAuth(c, async ({ auth, pool }) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return "signed out" as const;
    if ((session.session as { clientId?: string | null }).clientId === PUBLISH_CLIENT) return "forbidden" as const;
    return accountData(c.env, pool, session.user as AccountUser);
  });
  if (data === "forbidden") return scopeDenied(c);
  if (data === "signed out") return go(c, "/login?next=%2Faccount");
  c.header("cache-control", "private, no-store");
  return respond(c, "account", accountPageData(c.env, data, Boolean(c.env.GITHUB_CLIENT_ID)));
});

/**
 * One of the signed-in user's gizlets (hosted or GitHub): builds, manual uploads, dev-to-stable
 * promotion, GitHub binding/details, and Gizlet ID settings (views/gizlet-manage.js).
 */
site.get("/account/gizlets/:host{github\\.com|gizlet\\.io}/:owner/:repo", async (c) => {
  const r = c.req.param("host") === HOSTED_HOST ? hostedRef(c.req.param("owner"), c.req.param("repo")) : repoRef(c.req.param("owner"), c.req.param("repo"));
  if (!r) return notFound(c);
  const data = await withAuth(c, async ({ auth, pool }) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return "signed out" as const;
    if ((session.session as { clientId?: string | null }).clientId === PUBLISH_CLIENT) return "forbidden" as const;
    return gizletManagePageData(c.env, pool, session.user as AccountUser, r);
  });
  if (data === "forbidden") return scopeDenied(c);
  if (data === "signed out") return go(c, `/login?next=${encodeURIComponent(`/account/gizlets/${r.key}`)}`);
  if (!data) return notFound(c);
  c.header("cache-control", "private, no-store");
  return respond(c, "gizlet-manage", data);
});

/**
 * One of the signed-in user's cloud profiles (src/cloud.ts): its files at the newest revision or
 * `?revision=`, and its history. Another account's profile is not found.
 */
site.get("/account/cloud/:id", async (c) => {
  const id = c.req.param("id");
  const data = await withAuth(c, async ({ auth, pool }) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return "signed out" as const;
    if ((session.session as { clientId?: string | null }).clientId === PUBLISH_CLIENT) return "forbidden" as const;
    const profile = await getProfile(pool, (session.user as AccountUser).id, id);
    if (!profile) return null;
    const asked = c.req.query("revision");
    const n = asked === undefined ? profile.revision : Number(asked);
    const valid = Number.isSafeInteger(n) && n >= 0 && n <= profile.revision;
    const [revisions, revision] = await Promise.all([listRevisions(pool, profile.id), valid ? readRevision(c.env, pool, profile.id, n) : null]);
    const shown = revision ? (({ list, ...meta }) => ({ ...meta, files: list }))(revision) : null;
    return { profile, revisions, revision: valid ? n : profile.revision, shown, keep_revisions: KEEP_REVISIONS };
  });
  if (data === "forbidden") return scopeDenied(c);
  if (data === "signed out") return go(c, `/login?next=${encodeURIComponent(`/account/cloud/${id}`)}`);
  if (!data) return notFound(c);
  c.header("cache-control", "private, no-store");
  return respond(c, "cloud", data);
});

/**
 * The web player: the gizlet's web package (`wasm32-unknown-emscripten`) of its shown release, in a
 * case of its own (src/player-page.ts); the game's files come from this host under
 * /play/github.com/<owner>/<repo>/<tag>/ (src/play.ts), in a sandboxed frame.
 */
site.get("/play/:host{github\\.com|gizlet\\.io}/:owner/:repo", async (c) => {
  const r = c.req.param("host") === HOSTED_HOST ? hostedRef(c.req.param("owner"), c.req.param("repo")) : repoRef(c.req.param("owner"), c.req.param("repo"));
  if (!r) return respond(c, "message", { kind: "notRepo" }, 404);
  const g = await ensureGizlet(c.env, r, c.executionCtx);
  if (!g) return respond(c, "message", { kind: "noIndex", key: r.key }, 404);
  if (isWebHidden(g.visibility)) return respond(c, "message", { kind: "removed", blocked: g.visibility === "blocked" }, 403);
  const pkg = g.latest_tag && !g.private
    ? await queryOne<{ entry: string }>(
        pgRead(c.env),
        `SELECT p.entry FROM releases r JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision AND p.target = $1
          WHERE r.repo = $2 AND r.tag = $3 AND r.status = 'ready' AND p.object IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM release_assets a
               WHERE a.repo = r.repo AND a.tag = r.tag AND a.revision = r.revision
                 AND a.download = false AND a.required = true
            )
          ORDER BY (p.tier = 'full') DESC LIMIT 1`,
        [WEB_TARGET, g.repo, g.latest_tag],
      )
    : null;
  if (!pkg) return respond(c, "message", { kind: "noWeb" }, 404);
  const lang = langOf(c);
  const controls = parse<Control[]>(g.controls, []).map((ctl) => ({ button: ctl.button, action: String(localized(ctl.actions, ctl.action, lang)) }));
  c.header("cache-control", "private, max-age=60");
  c.header("content-security-policy", siteCsp(c.env).replace("default-src 'self';", `default-src 'self'; frame-src 'self';`));
  return c.html(playerPage({
    repo: g.repo, name: g.name, tag: g.latest_tag!, entry: pkg.entry,
    icon_url: g.icon ? storeArtUrl(c.env, g, g.latest_tag!, g.icon) : null, controls,
  }, lang, MESSAGES[lang].player, siteVersion(c.env)));
});

/** Which keys are each Gizlet button in games on the web: the account's, or this browser's. */
site.get("/controllers", (c) => respond(c, "controllers", {}));

/** Old publish console address: now unified inside /account#gizlets and per-gizlet management pages. */
site.get("/publish", (c) => {
  const raw = c.req.query("gizlet");
  const r = raw ? refOfKey(raw) : null;
  return go(c, r ? `/account/gizlets/${r.key}` : "/account#gizlets", 302);
});

/**
 * A public quality report for one visible gizlet. Package selection is a query on the report page,
 * so the same response remains safe to cache and the browser can render it link-first.
 */
async function qualityReportPage(c: Context<App>, r: RepoRef | null) {
  if (!r) return respond(c, "message", { kind: "notRepo" }, 404);
  // Reports never index a repository. Read the existing row and let the report module enforce its
  // public eligibility rules before returning the package-level result.
  const g = await getGizletRead(c.env, r.key);
  if (!g) return notFound(c);
  if (isWebHidden(g.visibility) || g.private || !g.publish) return notFound(c);
  const data = await qualityReportData(c.env, g);
  if (!data) return notFound(c);
  c.header("cache-control", "no-store");
  return respond(c, "quality-report", data);
}

site.get("/github.com/:owner/:repo/review", (c) => qualityReportPage(c, repoRef(c.req.param("owner"), c.req.param("repo"))));
site.get("/:owner/:repo/review", (c) => qualityReportPage(c, hostedRef(c.req.param("owner"), c.req.param("repo"))));

/**
 * Share page: github.com/<owner>/<repo>. Opening it on a device installs the gizlet. With
 * `?view=sheet`, the gizlet in short, which Explore, the home page and developer pages show over
 * themselves; its comments link adds `?view=page`, which is the page.
 */
site.get("/github.com/:owner/:repo", (c) => gizletPage(c, repoRef(c.req.param("owner"), c.req.param("repo"))));

/** A hosted gizlet's page is its key's path (gizlet.io/<owner>/<slug>): the key in full leads there. */
site.get("/gizlet.io/:owner/:repo", (c) => {
  const r = hostedRef(c.req.param("owner"), c.req.param("repo"));
  if (!r) return notFound(c);
  const url = new URL(c.req.url);
  return c.redirect(`${pagePath(r.key)}${url.search}`, 301);
});

async function gizletPage(c: Context<App>, r: RepoRef | null) {
  const isSheet = c.req.query("view") === "sheet";
  if (!r) return respond(c, "message", { kind: "notRepo" }, 404);
  const g = await ensureGizlet(c.env, r, c.executionCtx);
  if (!g) return respond(c, "message", { kind: "noIndex", key: r.key }, 404);
  // An unpublished or blocked gizlet has no web page.
  if (isWebHidden(g.visibility)) return isSheet && !c.env.DATA_LANG ? c.body(null, 403) : respond(c, "message", { kind: "removed", blocked: g.visibility === "blocked" }, 403);
  if (isSheet) {
    const data = await sheetData(c.env, g, c.executionCtx);
    c.header("cache-control", "private, max-age=30");
    if (c.env.DATA_LANG) return c.json({ view: "sheet", status: 200, lang: langOf(c), version: siteVersion(c.env), data });
    return c.html(gizletSheet(data, viewContext(c)).toString());
  }
  return respond(c, "gizlet", await gizletData(c.env, g, langOf(c), await currentLink(c.env, g), c.executionCtx));
}

/** A developer's page: their GitHub profile and links, and their gizlets. Only developers with a gizlet on the site have one. */
site.get("/github.com/:owner", async (c) => {
  const data = await developerData(c.env, c.req.param("owner"), c.executionCtx);
  if (!data) return notFound(c);
  return respond(c, "developer", data);
});

/**
 * A person's page and Fame card, gizlet.io/@<handle> (src/card.ts): the page (`format=html`), or a
 * face of the card as a PNG (`format=png`, `side=front|back`, `frame=card|og`), for the current
 * season or `season=<n>`. `v` names the version a PNG URL was made for, which makes it cacheable for
 * good. A handle that changed leads to the new one; a GitHub login with gizlets but no account here,
 * to its developer page. `capture=1` is the bare face Browser Run photographs.
 */
site.get("/:at{@[A-Za-z0-9][A-Za-z0-9-]{0,38}}", async (c) => {
  const query = parseCardQuery(c.req.query());
  if ("problem" in query) return c.text(`${query.problem}\n`, 400);
  const handle = c.req.param("at").slice(1);
  const url = new URL(c.req.url);
  const asImage = query.format === "png";
  return withAuth(c, async ({ pool }) => {
    const found = await findHandle(c.env, pool, handle);
    if (!found) {
      const developer = await queryOne<{ owner: string }>(
        pgRead(c.env),
        "SELECT owner FROM gizlets WHERE lower(owner) = lower($1) AND visibility NOT IN ('unpublished', 'blocked') LIMIT 1",
        [handle],
      );
      if (developer && !asImage && !query.capture) return go(c, `/github.com/${developer.owner}`);
      return asImage ? c.text("no one has this handle\n", 404) : notFound(c);
    }
    const moved = "moved" in found ? found.moved : found.user.handle !== handle ? found.user.handle : null;
    // Temporary: a handle can change again, or back, and a kept redirect would loop.
    if (moved) return go(c, `/@${moved}${url.search}`);
    const user = "user" in found ? found.user : null;
    if (!user) return notFound(c);
    const card = await cardData(c.env, user, query.season);
    if (!card) return asImage ? c.text("no such season yet\n", 404) : notFound(c);
    // Browser Run opens the page on the site; local runs' renderer, on the address the test reached.
    const origin = c.env.DEV_HOST_OVERRIDE === "1" ? url.origin : c.env.SITE_ORIGIN;
    if (query.capture) {
      c.header("cache-control", "no-store");
      c.header("x-robots-tag", "noindex");
      // The PNG is kept under the version it was asked for: a card that changed since is not that one.
      if (query.version !== null && query.version !== card.version) return c.text("the card changed; ask again\n", 409);
      return c.html(cardCapture({ card, side: query.side, frame: query.frame, size: CARD_FRAMES[query.frame] }, { root: staticRoot(siteVersion(c.env)) }).toString());
    }
    if (asImage) {
      const captureUrl = cardUrl(origin, user.handle!, { capture: 1, side: query.side, season: card.season, frame: query.frame, v: card.version });
      try {
        const image = await cardImage(c.env, user.id, card, query.side, query.frame, captureUrl);
        const headers = new Headers({ "content-type": "image/png", etag: image.etag, "x-content-type-options": "nosniff", "access-control-allow-origin": "*" });
        // A URL naming the version it shows never changes; any other is checked each time, so a
        // new drawing shows at once.
        headers.set("cache-control", query.version !== null && query.version === image.version ? "public, max-age=31536000, immutable" : "public, no-cache");
        if (c.req.header("if-none-match") === image.etag) {
          await image.body.cancel();
          return new Response(null, { status: 304, headers });
        }
        return new Response(image.body, { headers });
      } catch (e) {
        if (e instanceof RenderUnavailable) {
          console.error("card render failed", e.message);
          return c.text("the card could not be drawn; try again soon\n", 503, { "retry-after": "60" });
        }
        if (e instanceof CardBusy) return c.text("the card is being drawn; try again in a moment\n", 503, { "retry-after": "5" });
        throw e;
      }
    }
    c.header("cache-control", "no-cache");
    return respond(c, "card", await cardPageData(c.env, cardJson(c.env.SITE_ORIGIN, card), user.id, query.side));
  });
});

/** Pattern tiles (gizlet.toml `pattern`) of the gizlets a page shows: ?r=github.com/<owner>/<repo> or gizlet.io/<owner>/<slug>, repeated (src/theme.ts). */
site.get("/_patterns.css", async (c) => {
  const repos = [...new Set(c.req.queries("r") ?? [])].filter((r) => /^(?:github\.com|gizlet\.io)\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(r)).slice(0, MAX_THEMES);
  if (!repos.length) return c.notFound();
  const results = await queryAll<Pick<GizletRow, "repo" | "visibility" | "publish" | "private" | "art_revision"> & { latest_tag: string; pattern: string }>(
    pgRead(c.env),
    `SELECT repo, latest_tag, pattern, visibility, publish, private, ${ART_REVISION_COL} FROM gizlets
      WHERE repo = ANY($1::text[]) AND visibility NOT IN ('unpublished', 'blocked') AND pattern IS NOT NULL AND latest_tag IS NOT NULL`,
    [repos],
  );
  const css = results.map((g) => patternRule(g.repo, storeArtUrl(c.env, g, g.latest_tag, g.pattern))).join("");
  return c.body(css, 200, { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=300" });
});

/** Gizlets' own colours (gizlet.toml `color`), as a stylesheet: the CSP allows no inline styles (src/theme.ts). */
site.get("/_theme/:version/:file", (c) => {
  const m = THEME_FILE.exec(c.req.param("file"));
  if (!m || c.req.param("version") !== THEME_VERSION) return c.notFound();
  return c.body(themeCss(m[1]!.split("-")), 200, { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=31536000, immutable" });
});

/** Short links (src/links.ts): gizlet.io/<id> opens the gizlet's page (only for web-visible gizlets). Registered last, so the site's own paths win. */
site.get(`/:id{[A-Za-z][A-Za-z0-9-]{${LINK_MIN - 1},${LINK_MAX - 1}}}`, async (c) => {
  const r = await resolveLink(c.env, c.req.param("id").toLowerCase());
  if (!r || isWebHidden(r.gizlet.visibility)) return notFound(c);
  const { search } = new URL(c.req.url);
  return go(c, `${pagePath(r.gizlet.repo)}${search}`);
});

/**
 * A hosted gizlet's page: gizlet.io/<owner>/<slug>, its key's path (src/hosted.ts). Registered last,
 * so every two-part path of the site's own wins; handles never take the site's reserved words.
 */
site.get("/:owner/:repo", async (c) => {
  const r = hostedRef(c.req.param("owner"), c.req.param("repo"));
  if (!r) return notFound(c);
  const known = await queryOne(
    pgRead(c.env),
    "SELECT 1 FROM hosted_gizlets WHERE repo = $1 UNION ALL SELECT 1 FROM gizlets WHERE repo = $1 LIMIT 1",
    [r.key],
  );
  return known ? gizletPage(c, r) : notFound(c);
});

const notFound = (c: C) => respond(c, "message", { kind: "notFound" }, 404);
site.notFound(notFound);
