/**
 * What the site's views (public/static/app/views) render, as plain data: the Worker renders it into
 * a page (src/site.ts), or sends it as JSON to the browser, which renders the same views. Art comes
 * sized for the web (src/device-art.ts, `~web`).
 */
import type { Pool } from "pg";
import { canonicalCategory, findGenre, genrePlace, GENRES, LAUNCHER, LEARNING, type Genre } from "./categories";
import type { CardData } from "./card";
import { listComments } from "./community";
import { fameLeaderboard, socialContributors, type RankingScope } from "./contributors";
import {
  BROWSE_DEVICES,
  encodeListCursor,
  exploreFacets,
  exploreTotal,
  featured,
  getGizlet,
  getPackages,
  gizletDetail,
  isBlocked,
  listGizlets,
  packageJson,
  parse,
  parseCursorOffset,
  pickInstall,
  storeArtUrl,
  summary,
  type ExploreFacetBucket,
  type GizletRow,
  type ListQuery,
  type ListSort,
} from "./db";
import { WEB_DIR } from "./device-art";
import { resolveGithubDeveloper, resolveGizletCreator } from "./developers";
import { DMCA_EMAIL } from "./dmca";
import { getQualityReport } from "./quality-report";
import type { Env, Waiter } from "./env";
import { currentSeason, gizletHistory, publicActivity } from "./fame";
import type { SocialPlatform } from "./social-profiles";
import type { Locale } from "./i18n";
import { artKey } from "./mirror";
import { renderMarkdown } from "./markdown";
import { listPlatforms, resolvePlatformFromList, type PlatformRecord } from "./platforms";
import { AWAITING_APPROVAL } from "./registry";
import { isHostedKey } from "./repo";
import { BUTTONS, CATEGORIES, DISCOVERY_KINDS, packageDependencies, platformOf, storedSpec, type Category, type Channel, type Control, type GamePlatform, type Kind, type Tier } from "./schema";
import { localized } from "../public/static/app/text.js";
import { SORTS } from "../public/static/app/views/explore.js";

type Summary = ReturnType<typeof summary>;
type Detail = Awaited<ReturnType<typeof gizletDetail>>;

function platformNamesMap(platforms: readonly PlatformRecord[], lang: Locale): Record<string, string> {
  return Object.fromEntries(platforms.map((p) => [p.id, localized(p.names, p.name, lang)]));
}

/** A gizlet as a cartridge shows it. */
export function card(env: Env, g: Summary, platformNames?: Record<string, string>) {
  const art = (url: string | null, name: string) => (url && g.tag ? storeArtUrl(env, g, g.tag, `${WEB_DIR}/${name}`) : null);
  return {
    repo: g.repo,
    name: g.name,
    names: g.names,
    kind: g.kind,
    category: g.category,
    platform: g.platform,
    ...(g.platform && platformNames?.[g.platform] ? { platform_name: platformNames[g.platform] } : {}),
    requires_local_assets: g.requires_local_assets,
    color: g.color,
    version: g.version,
    tag: g.tag,
    icon_url: art(g.icon_url, "icon.webp"),
    cover_url: art(g.cover_url, "cover.webp"),
    pattern_url: g.pattern_url,
    play_url: g.play_url,
    fame: g.fame,
  };
}

export async function homeData(env: Env, badUrl?: string) {
  const [{ hero, sections: all }, total] = await Promise.all([
    featured(env, {}, undefined),
    exploreTotal(env),
  ]);
  // Skip sections whose top 8 gizlets are identical to an earlier section (small catalogs).
  const seenLists = new Set<string>();
  const sections = all.filter((s) => {
    const key = s.gizlets.slice(0, 8).map((g) => g.repo).join("\0");
    if (!key || seenLists.has(key)) return false;
    seenLists.add(key);
    return true;
  });
  return {
    star: hero[0] ? card(env, hero[0]) : null,
    // With no curation the homepage keeps its original single, top-ranked cartridge.
    moreStars: hero[0]?.hero ? hero.slice(1).map((g) => card(env, g)) : [],
    total,
    sections: sections.map((s) => ({ id: s.id, title: s.title, titles: s.titles, gizlets: s.gizlets.slice(0, 8).map((g) => card(env, g)) })),
    badUrl,
  };
}

/** Explore's orders (views/explore.js), the first the default. */
type Sort = Extract<ListSort, "default" | "quality" | "likes" | "updated" | "downloads" | "comments">;

/** Explore's catalog partition: all web entries, instant-play Store entries, or My ROMs local-asset entries. */
type ExploreLibrary = "store" | "roms";

/** Explore's filters from its query; anything it does not know is left out. */
function exploreFilters(query: Record<string, string | undefined>, platforms: readonly PlatformRecord[]) {
  const q = query.q?.trim().slice(0, 100) || undefined;
  const asKind = DISCOVERY_KINDS.includes(query.kind as Kind) ? (query.kind as Kind) : undefined;
  const requestedCategory = query.category && canonicalCategory(query.category);
  // A category is an app's; asking for one (as links from before kinds did) asks for apps.
  // `launcher` is Explore's own: launchers, which Apps and the platforms leave out.
  const category: ExploreCategory | undefined =
    asKind !== "service" && (CATEGORIES.includes(requestedCategory as Category) || requestedCategory === LAUNCHER.id)
      ? (requestedCategory as ExploreCategory)
      : undefined;
  const requestedPlatform = resolvePlatformFromList(platforms, query.platform);
  const platform =
    asKind !== "service" && category !== LAUNCHER.id && requestedPlatform
      ? (requestedPlatform as GamePlatform)
      : undefined;
  const kind = asKind ?? (category || platform ? "app" : undefined);
  const picks = query.picks === "1";
  const requestedLibrary: ExploreLibrary | undefined =
    query.library === "store" || query.library === "roms" ? query.library : undefined;
  // Listed Store picks never require local assets; keep `?picks=1` unambiguous if combined with `library=roms`.
  const library: ExploreLibrary | undefined = picks && requestedLibrary === "roms" ? undefined : requestedLibrary;
  // Launchers have no subcategories of their own; a link to the old launcher tag opens their category.
  const askedGenre = findGenre(query.genre) ?? (query.category === "learning" && kind === "app" ? LEARNING : undefined);
  if (askedGenre === LAUNCHER && kind !== "service") return { q, kind: "app" as Kind, category: LAUNCHER.id as ExploreCategory, platform: undefined, genre: undefined, sort: sortOf(query), picks, library };
  const genre = category === LAUNCHER.id ? undefined : askedGenre;
  return { q, kind, category, platform, genre, sort: sortOf(query), picks, library };
}

function sortOf(query: Record<string, string | undefined>): Sort {
  const sorts = SORTS as readonly Sort[];
  return sorts.includes(query.sort as Sort) ? (query.sort as Sort) : sorts[0]!;
}

/** Explore's categories: the apps' own, and launchers (categories.ts LAUNCHER), shown beside them. */
type ExploreCategory = Category | "launcher";

const FEATURE_PREVIEW = 10;

/** The same public web art as detail pages, with no install or package data. */
function galleryCard(env: Env, g: GizletRow, lang: Locale, platformNames?: Record<string, string>) {
  const s = summary(env, g);
  const label = localized(s.names, s.name, lang);
  const genreNames = GENRES.filter((item) => item.under === (s.category ?? s.kind) && item.tags.some((tag) => s.tags.includes(tag)))
    .slice(0, 2).map((item) => item.names[lang]);
  const screenshots = s.tag ? parse<string[]>(g.screenshots, []).slice(0, 3)
    .map((_, i) => storeArtUrl(env, g, s.tag!, `${WEB_DIR}/screenshot-${i + 1}.webp`)) : [];
  return {
    ...card(env, s, platformNames),
    play_url: undefined,
    name: label,
    description: localized(s.descriptions, s.description ?? "", lang),
    genres: genreNames,
    screenshots,
    awesome: s.awesome,
  };
}

/** Explore (public/static/app/views/explore.js): a page of gizlets and the counts for its filters. */
export async function exploreData(env: Env, lang: Locale, query: Record<string, string | undefined>) {
  const pageSize = Math.min(Math.max(Number.parseInt(env.EXPLORE_PAGE_SIZE ?? "", 10) || 24, 1), 100);
  const allPlatforms = await listPlatforms(env, { includeDisabled: true });
  const enabledPlatforms = allPlatforms.filter((p) => p.enabled);
  const platformNames = platformNamesMap(allPlatforms, lang);
  const f = exploreFilters(query, allPlatforms);
  const offset = parseCursorOffset(query.cursor);
  const launchers = f.category === LAUNCHER.id;
  const device = BROWSE_DEVICES.find((key) => key === query.device);
  const scope: Omit<ListQuery, "limit"> = {
    device,
    kind: f.kind,
    category: launchers ? LAUNCHER.id : f.category,
    platform: f.platform,
    genres: launchers ? undefined : f.genre ? [f.genre] : undefined,
    // Launchers are counted only under their own category.
    excludeGenres: launchers ? undefined : f.category === "app" || f.genre ? [LAUNCHER] : undefined,
  };
  // A featured page has its own cursor. Search and subsequent pages of the ordinary list
  // never repeat the preview or accidentally filter out uncurated community submissions.
  const onlyFeatured = !f.q && query.awesome === "1" && f.library !== "roms";
  const featureSize = onlyFeatured ? pageSize : FEATURE_PREVIEW;
  const preview = !f.q && !query.cursor && f.library !== "roms";
  const requiresLocalAssets = f.library === "roms" ? true : f.library === "store" ? false : undefined;
  const [rows, buckets, gallery] = await Promise.all([
    onlyFeatured ? [] : listGizlets(env, {
      ...scope, q: f.q, sort: f.sort, scope: f.picks ? "device" : "web", requiresLocalAssets, limit: pageSize + 1, cursor: query.cursor,
    }),
    exploreFacets(env, { q: f.q, device }),
    onlyFeatured || preview ? listGizlets(env, {
      ...scope, scope: "device", awesome: true, galleryArt: true, sort: "default",
      limit: featureSize + 1, cursor: onlyFeatured ? query.cursor : undefined,
    }) : [],
  ]);
  // The phone panel previews combinations across all pages without fetching each one. Keys are
  // platform then genre (empty = all), values are [all, listed, instant-play store, my roms]. Send no individual rows.
  const totals: Record<string, Record<string, [number, number, number, number]>> = {};
  for (const b of buckets) {
    if ((f.kind && f.kind !== b.kind) || (f.category && f.category !== b.category)) continue;
    for (const key of f.kind === "app" && b.platform ? ["", b.platform] : [""]) {
      const group = (totals[key] ??= {});
      const tuple = (group[b.tag] ??= [0, 0, 0, 0]);
      tuple[0] += b.total_count;
      tuple[1] += b.listed_count;
      tuple[2] += Math.max(0, b.total_count - b.local_assets_count);
      tuple[3] += b.local_assets_count;
    }
  }
  const val = (b: ExploreFacetBucket) =>
    f.picks
      ? b.listed_count
      : f.library === "roms"
        ? b.local_assets_count
        : f.library === "store"
          ? Math.max(0, b.total_count - b.local_assets_count)
          : b.total_count;
  const sum = (
    where: { kind?: Kind; category?: ExploreCategory; platform?: GamePlatform; genre?: Genre },
    pick: (b: ExploreFacetBucket) => number,
  ) => {
    const wantedTag = where.genre ? where.genre.id : "";
    let n = 0;
    for (const b of buckets) {
      if (b.tag !== wantedTag) continue;
      if (where.kind && b.kind !== where.kind) continue;
      if (where.category && !(b.kind === "app" && b.category === where.category)) continue;
      if (where.platform && !(b.kind === "app" && b.platform === where.platform)) continue;
      n += pick(b);
    }
    return n;
  };
  const count = (where: { kind?: Kind; category?: ExploreCategory; platform?: GamePlatform; genre?: Genre }) => sum(where, val);
  const sliceAll = sum(f, (b) => b.total_count);
  const sliceRoms = sum(f, (b) => b.local_assets_count);
  const libraryCounts = {
    all: sliceAll,
    store: Math.max(0, sliceAll - sliceRoms),
    listed: sum(f, (b) => b.listed_count),
    roms: sliceRoms,
  };
  const genres = (under: Genre["under"]) =>
    GENRES.filter((g) => g.under === under && g !== LAUNCHER)
      .map((g) => ({
        g,
        n: count({
          genre: g,
          ...genrePlace(g),
          platform: under !== "service" && (!f.category || f.category === under) ? f.platform : undefined,
        }),
      }))
      .filter(({ g, n }) => n > 0 || g === f.genre)
      .map(({ g, n }) => ({ id: g.id, name: g.names[lang], n, ...genrePlace(g) }));
  const page = rows.slice(0, pageSize);
  const more = rows.length > pageSize;
  const nextCursor = more && page.length > 0 ? encodeListCursor(f.sort, page[page.length - 1]!, offset + pageSize) : null;
  return {
    f: { q: f.q, kind: f.kind, category: f.category, platform: f.platform, device, genre: f.genre?.id, sort: f.sort, picks: f.picks, library: f.library },
    offset,
    pageSize,
    more,
    nextCursor,
    counts: {
      shown: count(f),
      all: count({}),
      games: count({ kind: "app", category: "game" }),
      apps: count({ kind: "app", category: "app" }),
      launchers: count({ kind: "app", category: "launcher" }),
      services: count({ kind: "service" }),
    },
    libraryCounts,
    filters: {
      totals,
      tags: GENRES.filter((g) => g !== LAUNCHER && (totals[""]?.[g.id] || g === f.genre)).map((g) => ({ id: g.id, name: g.names[lang] })),
    },
    platformNames,
    platforms: launchers ? [] : enabledPlatforms.map((p) => ({
      id: p.id,
      n: count({ kind: "app", ...(f.category ? { category: f.category } : {}), platform: p.id }),
    })),
    // The root platform strip enters a game shelf. Exclude services, launchers and apps from those counts.
    gamePlatforms: !f.kind ? enabledPlatforms.map((p) => ({ id: p.id, n: count({ kind: "app", category: "game", platform: p.id }) })) : undefined,
    genres: { game: genres("game"), app: genres("app"), service: genres("service") },
    gizlets: page.map((g) => card(env, summary(env, g), platformNames)),
    hasPlatforms: buckets.some((b) => b.category === "game" && b.platform && b.platform !== "native" && b.platform !== "portmaster" && !b.tag && val(b) > 0),
    onlyFeatured,
    featured: gallery.slice(0, featureSize).map((g) => galleryCard(env, g, lang, platformNames)),
    moreFeatured: gallery.length > featureSize,
    featureCursor: onlyFeatured && gallery.length > featureSize
      ? encodeListCursor("default", gallery[featureSize - 1]!, offset + featureSize) : null,
  };
}

const MAX_ABOUT_BYTES = 64 * 1024;

/** The about page in this language, rendered from the mirrored Markdown; null without one. */
async function aboutHtml(env: Env, g: GizletRow, lang: Locale): Promise<string | null> {
  const about = parse<Record<string, string>>(g.about, {});
  const path = localized(about, about.en ?? Object.values(about)[0] ?? null, lang);
  if (!path || !g.latest_tag) return null;
  const obj = await env.BUCKET.get(artKey(g.repo, g.latest_tag, path));
  if (!obj || obj.size > MAX_ABOUT_BYTES) return null;
  return renderMarkdown(await obj.text());
}

/** Who made a gizlet (GitHub or hosted), and the gizlet's links merged with theirs. */
async function around(env: Env, g: GizletRow, d: Detail, ctx: Waiter) {
  return resolveGizletCreator(env, g, d.links, ctx);
}

/** Unique asset slots across a gizlet's shown release packages, in declaration order. */
function uniqueReleaseAssets(packages: Detail["packages"]) {
  const seen = new Set<string>();
  const out = [];
  for (const p of packages) {
    for (const a of p.assets ?? []) {
      if (seen.has(a.name)) continue;
      seen.add(a.name);
      out.push(a);
    }
  }
  return out;
}

/** What a gizlet's page and its sheet both show. */
function gizletBasics(env: Env, g: GizletRow, d: Detail, platformNames?: Record<string, string>) {
  const tag = d.tag;
  const allAssets = uniqueReleaseAssets(d.packages);
  const requiresLocalAssets = allAssets.some((a) => !a.download && a.required);
  return {
    ...card(env, d, platformNames),
    play_url: requiresLocalAssets ? null : d.play_url,
    requires_local_assets: requiresLocalAssets,
    description: d.description,
    descriptions: d.descriptions,
    github_url: d.github_url,
    private: d.private,
    visibility: d.visibility,
    publish: d.publish,
    quality_score: g.quality_score ?? null,
    quality_grade: g.quality_grade ?? null,
    likes: d.likes,
    comments: d.comments,
    /** Marks shown on its page: scanned. */
    marks: d.marks,
    rating: d.rating,
    /** It has no stable release, so what the page shows is a development release. */
    dev_only: !d.channels.stable && !!d.channels.dev,
    // Thumbnails sized for the page; the full picture opens when one is pressed.
    screenshots: d.screenshots.map((full, i) => ({ full, src: tag ? storeArtUrl(env, g, tag, `${WEB_DIR}/screenshot-${i + 1}.webp`) : full })),
    video_url: d.video_url,
    videos: d.videos,
  };
}

/** A gizlet in short, for its sheet over Explore, the home page and developer pages. */
export async function sheetData(env: Env, g: GizletRow, ctx: Waiter) {
  const d = await gizletDetail(env, g);
  return { ...gizletBasics(env, g, d), ...(await around(env, g, d, ctx)) };
}

export interface RuntimeDepSummary {
  repo: string;
  name: string;
  names: Record<string, string>;
  version: string | null;
  tag: string | null;
  size: number | null;
  mount_names: string[];
  role: "runner" | "runtime";
  transitive: boolean;
  unavailable?: boolean;
}

/**
 * Resolve direct and transitive runtime dependency metadata (version, size, mount_names) for a
 * gizlet's detail page using the same visibility, channel, target, and tier rules as `/install`.
 */
async function runtimeDepSummaries(env: Env, selfRepo: string, pkgs: Detail["packages"], channel: Channel): Promise<RuntimeDepSummary[]> {
  const runnerRepos = new Set<string>();
  const directQueue: Array<{ repo: string; target: string; tier: Tier }> = [];
  const seenDirect = new Set<string>();
  const pushDirect = (repo: string, target: string, tier: Tier) => {
    if (repo === selfRepo || seenDirect.has(repo)) return;
    seenDirect.add(repo);
    directQueue.push({ repo, target, tier });
  };
  for (const p of pkgs) {
    const tier: Tier = p.tier === "full" ? "full" : "lite";
    if (p.runner) {
      runnerRepos.add(p.runner);
      pushDirect(p.runner, p.target, tier);
    }
    for (const rt of p.runtimes ?? []) pushDirect(rt, p.target, tier);
  }
  if (!directQueue.length) return [];

  const directSet = new Set(directQueue.map((d) => d.repo));
  const visited = new Set<string>([selfRepo]);
  const out: RuntimeDepSummary[] = [];
  const queue = [...directQueue];

  while (queue.length && out.length < 32) {
    const item = queue.shift()!;
    if (visited.has(item.repo)) continue;
    visited.add(item.repo);

    const fallbackName = item.repo.split("/").at(-1) ?? item.repo;
    const role: "runner" | "runtime" = runnerRepos.has(item.repo) ? "runner" : "runtime";
    const transitive = !directSet.has(item.repo);

    const g = await getGizlet(env, item.repo);
    if (!g || isBlocked(g.visibility)) {
      out.push({
        repo: item.repo,
        name: fallbackName,
        names: {},
        version: null,
        tag: null,
        size: null,
        mount_names: [],
        role,
        transitive,
        unavailable: true,
      });
      continue;
    }

    const picked = await pickInstall(env, item.repo, item.target, item.tier, { channel });
    if (!picked) {
      out.push({
        repo: item.repo,
        name: g.name,
        names: parse<Record<string, string>>(g.names, {}),
        version: null,
        tag: null,
        size: null,
        mount_names: [],
        role,
        transitive,
        unavailable: true,
      });
      continue;
    }

    let mountNames: string[] = [];
    let resolvedKind: string | null = picked.kind;
    let children: string[] = [];
    try {
      const spec = storedSpec(picked.spec_json, item.repo);
      resolvedKind = picked.kind ?? spec.kind;
      const pkgSpec =
        spec.packages.find((sp) => sp.file === picked.file) ??
        spec.packages.find((sp) => sp.target === picked.target && sp.tier === picked.tier);
      mountNames = [...new Set(pkgSpec?.mount_names ?? [])];
      children = pkgSpec ? packageDependencies(pkgSpec) : [];
    } catch {
      resolvedKind = null;
    }

    if (resolvedKind !== "runtime") {
      out.push({
        repo: item.repo,
        name: fallbackName,
        names: {},
        version: null,
        tag: null,
        size: null,
        mount_names: [],
        role,
        transitive,
        unavailable: true,
      });
      continue;
    }

    for (const child of children) {
      if (!visited.has(child) && !queue.some((q) => q.repo === child)) {
        queue.push({ repo: child, target: picked.target, tier: picked.tier });
      }
    }

    out.push({
      repo: item.repo,
      name: g.name,
      names: parse<Record<string, string>>(g.names, {}),
      version: picked.version,
      tag: picked.tag,
      size: picked.size,
      mount_names: mountNames,
      role,
      transitive,
    });
  }
  return out;
}

/** A gizlet's page. `short` is its short link id (src/links.ts), if it has one. */
export async function gizletData(env: Env, g: GizletRow, lang: Locale, short: string | null, ctx: Waiter) {
  const d = await gizletDetail(env, g);
  // The page shows the stable release; a development release newer than it gets a row of its own.
  const dev = d.channels.stable && d.channels.dev ? d.channels.dev : null;
  const primaryPkgs = [...d.packages].sort((a, b) => Number(platformOf(b.target) === "gizlet-os") - Number(platformOf(a.target) === "gizlet-os"));
  const channel: Channel = d.channels.stable ? "stable" : "dev";
  const [who, thread, mine, about, history, devPackages, runtimeDeps, allPlatforms] = await Promise.all([
    around(env, g, d, ctx),
    listComments(env, g.repo, null),
    listGizlets(env, { owner: g.owner, host: isHostedKey(g.repo) ? "gizlet.io" : "github.com", scope: "web", sort: "likes", limit: 5, offset: 0 }),
    aboutHtml(env, g, lang),
    gizletHistory(env, g.repo),
    dev ? getPackages(env, g.repo, dev.tag) : Promise.resolve([]),
    runtimeDepSummaries(env, g.repo, primaryPkgs, channel),
    listPlatforms(env, { includeDisabled: true }),
  ]);
  const platformNames = platformNamesMap(allPlatforms, lang);
  const allAssets = uniqueReleaseAssets(d.packages);
  const optionalAssets = allAssets
    .filter((a) => !a.required)
    .map((a) => ({
      name: a.name,
      title: a.title ?? null,
      titles: a.titles ?? {},
      kind: a.kind,
      download: a.download,
      size: a.download ? (a.size ?? null) : null,
    }));
  const mountNames = d.kind === "runtime" ? [...new Set(primaryPkgs.flatMap((p) => p.mount_names ?? []))] : [];
  const hasEntry = d.kind === "runtime" ? primaryPkgs.some((p) => Boolean(p.entry)) : false;
  const runner = primaryPkgs.find((p) => p.runner)?.runner ?? null;
  const args = primaryPkgs.find((p) => p.args?.length)?.args ?? [];
  const payload = primaryPkgs.find((p) => p.payload)?.payload ?? null;
  const rootfs = primaryPkgs.find((p) => p.rootfs)?.rootfs ?? null;
  return {
    ...gizletBasics(env, g, d, platformNames),
    ...who,
    owner: d.owner,
    license: d.license,
    updated_at: d.updated_at,
    downloads: d.downloads,
    tags: d.tags,
    /** gizlet.toml's `background`: `["audio"]` shows the Background audio badge. */
    background: d.background,
    /** gizlet.toml's `permissions`: the Permissions card lists each, before it is installed. */
    permissions: d.permissions,
    optional_assets: optionalAssets,
    why: g.visibility_reason && g.visibility_reason !== AWAITING_APPROVAL ? g.visibility_reason : null,
    controls: d.controls.slice().sort((a: Control, b: Control) => BUTTONS.indexOf(a.button) - BUTTONS.indexOf(b.button)),
    packages: d.packages.map((p) => ({
      target: p.target,
      tier: p.tier,
      url: p.url,
      size: p.size,
      ...(p.runner ? { runner: p.runner } : {}),
      ...(p.runtimes?.length ? { runtimes: p.runtimes } : {}),
      ...(p.args?.length ? { args: p.args } : {}),
      ...(p.payload ? { payload: p.payload } : {}),
      ...(p.mount_names?.length ? { mount_names: p.mount_names } : {}),
    })),
    runtime_deps: runtimeDeps,
    mount_names: mountNames,
    has_entry: hasEntry,
    runner,
    args,
    payload,
    rootfs,
    dev: dev
      ? { version: dev.version, tag: dev.tag, packages: devPackages.map((p) => ({ target: p.target, tier: p.tier, url: packageJson(env, p).url, size: p.size })) }
      : null,
    about,
    thread,
    // Other gizlets by the same developer that Explore shows.
    more: mine.filter((m) => m.repo !== g.repo).slice(0, 4).map((m) => card(env, summary(env, m), platformNames)),
    short,
    host: new URL(env.SITE_ORIGIN).host,
    /** Its public history of the last 30 days (src/fame.ts), newest day first. */
    history: history.days,
    flame: d.fame,
    // The report entry only appears when the public quality endpoint says this gizlet is eligible.
    quality_available: Boolean(g.publish) && !g.private && (g.visibility === "listed" || g.visibility === "published") && d.packages.some((p) => Boolean(p.url)),
  };
}

/** Public report data, after the same visibility check as the gizlet page. */
export async function qualityReportData(env: Env, g: GizletRow) {
  const report = await getQualityReport(env, g.repo);
  return report ? { ...report, page: isHostedKey(g.repo) ? `/${g.repo.slice("gizlet.io/".length)}` : `/${g.repo}` } : null;
}

/**
 * A person's page, gizlet.io/@<handle>: their card (src/card.ts, with its page and PNGs), the side it
 * opens on, the seasons it can show, the gizlets of their GitHub account and what they did lately.
 */
export async function cardPageData(env: Env, shown: CardData & { png: Record<string, string | null>; page_url: string | null }, userId: string, side: "front" | "back") {
  const login = shown.github_login;
  const [rows, hosted, activity] = await Promise.all([
    login ? listGizlets(env, { owner: login, host: "github.com", scope: "developer", sort: "likes", limit: 12, offset: 0 }) : Promise.resolve([] as GizletRow[]),
    // The gizlets they publish from their computer (src/hosted.ts).
    listGizlets(env, { ownerUserId: userId, scope: "developer", sort: "likes", limit: 12, offset: 0 }),
    publicActivity(env, userId, login),
  ]);
  return { card: shown, side, seasons: shown.seasons, works: [...hosted, ...rows].slice(0, 12).map((g) => card(env, summary(env, g))), activity };
}

/** A developer's page: their GitHub profile, linked Gizlet socials, and their gizlets; null for one without a gizlet on the site. */
export async function developerData(env: Env, owner: string, ctx: Waiter) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner)) return null;
  const rows = await listGizlets(env, { owner, host: "github.com", scope: "developer", sort: "likes", limit: 96, offset: 0 });
  if (!rows.length) return null;
  const developer = await resolveGithubDeveloper(env, rows[0]!.owner, ctx);
  return { developer, gizlets: rows.map((g) => card(env, summary(env, g))) };
}

/** Standalone full leaderboard page (/fame and /fame/:platform), up to Top 100 entries. */
export async function leaderboardData(
  env: Env,
  pool: Pool,
  platform: "all" | SocialPlatform,
  scope: RankingScope,
) {
  if (platform === "all") {
    const board = await fameLeaderboard(env, pool, scope, { limit: 100 });
    return {
      platform: "all" as const,
      scope,
      season: board.season,
      official: null,
      users: board.users,
      contributors: [],
    };
  }
  const [board, cur] = await Promise.all([
    socialContributors(env, platform, pool, scope, 100),
    scope === "season" ? currentSeason(env) : Promise.resolve(null),
  ]);
  return {
    platform,
    scope,
    season: cur?.number ?? null,
    official: board.official,
    users: [],
    contributors: board.contributors,
  };
}

/** Public DMCA policy and designated agent contact information (views/dmca.js). */
export function dmcaData() {
  return { contactEmail: DMCA_EMAIL };
}
