import type { Env } from "./env";
import { LEARNING, type Genre } from "./categories.ts";
import { appCategoryCondition, genreCondition, tagSql } from "./catalog-filters.ts";
import { deviceArtUrl } from "./device-art.ts";
import { channelOf, compareVersions, stableVersionSql, storedClassification, storedSpec, tierRunsOn, type AssetKind, type Channel, type Control, type DetectRule, type GamePlatform, type GizletToml, type Kind, type PackageSpec, type SplitLevel, type Tier } from "./schema.ts";
import { ratingAverage } from "./score.ts";
import { WEB_TARGET } from "./check.ts";
import { isHostedKey, pagePath } from "./repo.ts";

/**
 * Where a gizlet is shown and distributed:
 * - `listed`: approved for the handheld Store lists, web Explore, web detail page, and installable by ID/link.
 * - `published`: not in the handheld Store lists, visible on web Explore and its detail page, and installable by ID/link.
 * - `unpublished`: hidden from every web page, storefront listing, and community surface, yet still resolvable,
 *   downloadable, installable, updatable, and manageable as the owner's private file (e.g. grey-area or DMCA-unlisted content).
 * - `blocked`: completely prohibited from distribution, resolution, installation, updates, and publishing,
 *   and every mirrored file in R2 is deleted.
 */
export type Visibility = "published" | "listed" | "unpublished" | "blocked";
export const VISIBILITIES: readonly Visibility[] = ["published", "listed", "unpublished", "blocked"];

/** Completely prohibited from distribution, short-ID resolution, installation, updates, and management. */
export const isBlocked = (visibility: string) => visibility === "blocked";
/** SQL: the gizlets table `g` holds a gizlet that is not blocked. */
export const notBlocked = (g: string) => `${g}.visibility != 'blocked'`;

/** Hidden from every public web page, storefront listing, and web discovery/community surface. */
export const isWebHidden = (visibility: string) => visibility === "unpublished" || visibility === "blocked";
/** SQL: the gizlets table `g` holds a gizlet that may appear on public web pages and developer/Fame views. */
export const webVisible = (g: string) => `${g}.visibility NOT IN ('unpublished', 'blocked')`;

/**
 * The visibility the API reports. A gizlet whose gizlet.toml says `publish = false` is reported
 * `unpublished` whatever an admin listed, yet keeps its page and installs and updates by link.
 * An admin's `unpublished` hides every web page while keeping ID-based installs, updates and
 * management; only `blocked` stops distribution altogether.
 */
export function shownVisibility(g: Pick<GizletRow, "visibility" | "publish">): Visibility {
  return g.publish === 0 && !isWebHidden(g.visibility) ? "unpublished" : g.visibility;
}

/** Why a gizlet whose gizlet.toml opts out of the Store is not in the lists. */
export const NOT_PUBLISHED = "publish = false in gizlet.toml";

/** The `visibility_reason` the API reports: the opt-out, unless an admin hid or blocked the gizlet. */
export function shownReason(g: Pick<GizletRow, "visibility" | "visibility_reason" | "publish">): string | null {
  return g.publish === 0 && !isWebHidden(g.visibility) ? NOT_PUBLISHED : g.visibility_reason;
}

export interface GizletRow {
  repo: string;
  owner: string;
  name_repo: string;
  repository_id: number | null;
  app_id: string;
  name: string;
  names: string;
  description: string | null;
  descriptions: string;
  kind: Kind;
  /** Store category for foreground apps. */
  category: string;
  tags: string;
  color: string | null;
  license: string | null;
  links: string;
  icon: string | null;
  cover: string | null;
  pattern: string | null;
  screenshots: string;
  about: string;
  controls: string;
  latest_tag: string | null;
  stable_tag: string | null;
  previous_stable_tag: string | null;
  version: string | null;
  targets: string;
  tiers: string;
  downloads: number;
  visibility: Visibility;
  visibility_reason: string | null;
  visibility_locked: number;
  /** 0 when the shown or the newest release's gizlet.toml says `publish = false`: out of every list. */
  publish: number;
  /** The shown release is ready and playable online: a web package, or gizlet.toml's `web_play` (src/registry.ts). */
  web_play: number;
  /** JSON array: the shown release's gizlet.toml `background` (src/registry.ts), `[]` when none. */
  background: string;
  /** JSON array: the shown release's gizlet.toml `permissions` (src/registry.ts), `[]` when none. */
  permissions: string;
  /** 1 for a private repository, read through the GitHub App. */
  private: number;
  /** JSON array of marks: scanned (src/score.ts). */
  marks: string;
  rating_count: number;
  rating_sum: number;
  /** 0-100, see src/score.ts. */
  score: number;
  like_count: number;
  /** Comments that are not deleted, replies included. */
  comment_count: number;
  /** Downloads counted before seasons of Fame, which credit nobody (src/fame.ts). */
  fame_base: number;
  /** Its flame: fame_base plus its Fame of every season, kept by src/fame.ts. */
  flame: number;
  /** Top-level runtime platform (`native`, `portmaster`, `nes`, ...) for `kind = "app"`, or null. */
  platform: string | null;
  takedown_kind: string | null;
  takedown_reference: string | null;
  takedown_claimant: string | null;
  takedown_at: number | null;
  created_at: number;
  updated_at: number;
  checked_at: number;
}

export type ReleaseSource = "github" | "uploaded";

export interface ReleaseRow {
  repo: string;
  tag: string;
  version: string;
  status: "pending" | "mirroring" | "checking" | "ready" | "failed";
  /** Where this release's bytes came from: GitHub Release or direct uploaded build. */
  source?: ReleaseSource;
  /** Bumped each time the release is indexed again; mirror jobs carry the one they were queued for. */
  revision: number;
  /** Revision already evaluated for automatic GitHub stable advancement (prevents duplicate deliveries undoing rollbacks). */
  stable_checked_revision?: number | null;
  error: string | null;
  warnings: string;
  /** The release's gizlet.toml, parsed (GizletToml). */
  spec_json: string;
  mirrored: number;
  published_at: number;
  updated_at: number;
  /** Malware scan of this revision's packages: null until scanned, clean or infected. */
  scan: "clean" | "infected" | null;
  scan_report: string | null;
  /** GitHub's id for the repository it was indexed from; null while unknown. */
  repository_id: number | null;
  /** When and by whom this release was explicitly marked as stable, if any. */
  promoted_at?: number | null;
  promoted_by?: string | null;
}

export interface ScanReport {
  engine: string | null;
  report_url: string | null;
  note: string | null;
  scanned_at: string;
}

export interface PackageRow {
  repo: string;
  tag: string;
  file: string;
  target: string;
  tier: Tier;
  entry: string;
  /** Known once the package is mirrored. */
  size: number | null;
  sha256: string | null;
  /** R2 key of the mirrored bytes `sha256` describes. */
  object: string | null;
  /** The release revision this row belongs to. */
  revision: number;
  /** JSON array of referenced `[[assets]].name` strings in gizlet.toml order (`"[]"` for single-package). */
  assets_json?: string;
  /** Split capability level: 0 = single package (Schema 1-3), 1 = Schema 4 split .gzla, 2 = Schema 5 asset slots. */
  split?: number;
}

export interface ReleaseAssetRow {
  repo: string;
  tag: string;
  revision: number;
  name: string;
  file: string;
  mount: string;
  size: number | null;
  sha256: string | null;
  object: string | null;
  kind?: AssetKind;
  download?: number;
  required?: number;
  title?: string | null;
  titles_json?: string | null;
  detect_json?: string | null;
}

export interface PackageAssetJson {
  name: string;
  title?: string;
  titles?: Record<string, string>;
  kind: AssetKind;
  mount: string;
  download: boolean;
  required: boolean;
  detect?: DetectRule[];
  file?: string;
  size?: number | null;
  sha256?: string | null;
  url?: string | null;
}

export const parse = <T>(s: string | null, fallback: T): T => {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

/** A download URL: a package (a release asset name) or art (a repository path). */
export function dlUrl(env: Env, repo: string, tag: string, file: string): string {
  return `${env.DL_ORIGIN}/${repo}/${encodeURIComponent(tag)}/${file.split("/").map(encodeURIComponent).join("/")}`;
}

/** A gizlet's flame: its Fame over every season, with the downloads counted before seasons (src/fame.ts). */
export const fame = (g: Pick<GizletRow, "flame">) => g.flame;

type ListingRow = Pick<GizletRow, "repo" | "app_id" | "version" | "kind" | "category" | "tags">;

export function rowClassification(row: ListingRow) {
  return storedClassification({ id: row.app_id, version: row.version, kind: row.kind, category: row.category, tags: parse<string[]>(row.tags, []) }, row.repo);
}

/** Canonical tags for a picked package release (used by `/install` and `/updates`). */
export function installTags(row: ListingRow, pkgKind: Kind, spec: Pick<GizletToml, "tags"> | null): string[] {
  if (pkgKind === "runtime") return [];
  return spec ? spec.tags : rowClassification(row).tags;
}

export function summary(env: Env, g: GizletRow) {
  const { category, tags } = rowClassification(g);
  return {
    repo: g.repo,
    owner: g.owner,
    id: g.app_id,
    name: g.name,
    names: parse<Record<string, string>>(g.names, {}),
    description: g.description,
    descriptions: parse<Record<string, string>>(g.descriptions, {}),
    kind: g.kind,
    /** How an app is presented in the store; null for services and runtimes. */
    category: g.kind === "app" ? category : null,
    /** Top-level runtime platform (`native`, `portmaster`, `nes`, ...) when `kind === "app"`, defaulting to `"native"`; null for services and runtimes. */
    platform: g.kind === "app" ? ((g.platform as GamePlatform | null) ?? "native") : null,
    /** Whether editors explicitly approved this gizlet for Store picks (`visibility === "listed"`), strictly separated from user self-published (`published`). */
    curated: g.visibility === "listed",
    tags,
    color: g.color,
    license: g.license,
    icon_url: g.icon && g.latest_tag ? dlUrl(env, g.repo, g.latest_tag, g.icon) : null,
    cover_url: g.cover && g.latest_tag ? dlUrl(env, g.repo, g.latest_tag, g.cover) : null,
    pattern_url: g.pattern && g.latest_tag ? dlUrl(env, g.repo, g.latest_tag, g.pattern) : null,
    /**
     * Once the shown release is ready (`web_play`, src/registry.ts): the web player (/play/...) when it
     * has a web package, else the GitHub Pages game its gizlet.toml's `web_play` names.
     */
    play_url: !isWebHidden(g.visibility) && !g.private && g.latest_tag && g.web_play
      ? parse<string[]>(g.targets, []).includes(WEB_TARGET)
        ? `/play/${g.repo}`
        : isHostedKey(g.repo)
          ? null
          : `https://${g.owner.toLowerCase()}.github.io/${encodeURIComponent(g.name_repo)}/`
      : null,
    /** The icon and cover as handhelds draw them: PNG, 128×128 and 640×360. */
    device_icon_url: g.icon && g.latest_tag ? deviceArtUrl(env, g.repo, g.latest_tag, "icon.png") : null,
    device_cover_url: g.cover && g.latest_tag ? deviceArtUrl(env, g.repo, g.latest_tag, "cover.png") : null,
    version: g.version,
    tag: g.latest_tag,
    created_at: new Date(g.created_at).toISOString(),
    updated_at: new Date(g.updated_at).toISOString(),
    targets: parse<string[]>(g.targets, []),
    tiers: parse<string[]>(g.tiers, []),
    /** What the app keeps doing in the background on Gizlet OS: `["audio"]` or `[]` (docs/gizlet-toml.md). */
    background: parse<string[]>(g.background, []),
    /** What the app may ask of Gizlet OS once a profile grants it, such as `["apps.read"]`, or `[]` (docs/gizlet-toml.md). */
    permissions: parse<string[]>(g.permissions, []),
    downloads: g.downloads,
    marks: parse<string[]>(g.marks, []),
    rating: { average: ratingAverage(g.rating_count, g.rating_sum), count: g.rating_count },
    score: g.score,
    likes: g.like_count,
    comments: g.comment_count,
    /** Its flame: its Fame over every season (src/fame-rules.ts), with the downloads counted before seasons. */
    fame: fame(g),
    private: g.private === 1,
    visibility: shownVisibility(g),
    /** False when its gizlet.toml says `publish = false`: served, but out of every list. */
    publish: g.publish !== 0,
    share_url: isWebHidden(g.visibility) ? null : `${env.SITE_ORIGIN}${pagePath(g.repo)}`,
    api_url: `${env.SITE_ORIGIN}/api/v1/gizlets/${g.repo}`,
    /** A hosted gizlet (docs/hosted-publish.md): published by uploading, not from GitHub. */
    hosted: isHostedKey(g.repo),
  };
}

/**
 * A package's download URL names its sha256: a republished tag can change a file's bytes, and
 * only a URL that pins them can be cached forever.
 */
export function packageUrl(env: Env, p: Pick<PackageRow, "repo" | "tag" | "file"> & { sha256: string }): string {
  return `${dlUrl(env, p.repo, p.tag, p.file)}?sha256=${p.sha256}`;
}

export function assetDownloadUrl(env: Env, a: Pick<ReleaseAssetRow, "repo" | "tag" | "file"> & { sha256: string }): string {
  return `${dlUrl(env, a.repo, a.tag, a.file)}?sha256=${a.sha256}`;
}

/** Match a package row against its parsed `PackageSpec` inside `spec_json`. */
export function packageSpecOf(specJson: string | null | undefined, repo: string, file: string, target: string, tier: Tier): PackageSpec | undefined {
  if (!specJson) return undefined;
  try {
    const spec = storedSpec(specJson, repo);
    return spec.packages.find((p) => p.file === file) ?? spec.packages.find((p) => p.target === target && p.tier === tier);
  } catch {
    return undefined;
  }
}

/** A package; `size`, `sha256` and `url` are null until it is mirrored. */
export function packageJson(env: Env, p: PackageRow, pkgSpec?: PackageSpec, releaseAssets?: readonly ReleaseAssetRow[]) {
  const sha256 = p.sha256;
  const assetNames = pkgSpec?.assets?.length ? pkgSpec.assets : parse<string[]>(p.assets_json ?? null, []);
  let assets: PackageAssetJson[] | undefined;
  if (assetNames.length > 0 && releaseAssets?.length) {
    const byName = new Map(releaseAssets.map((a) => [a.name, a]));
    const resolved = assetNames
      .map((name) => byName.get(name))
      .filter((a): a is ReleaseAssetRow => Boolean(a))
      .map((a): PackageAssetJson => {
        const download = a.download !== 0;
        const required = a.required !== 0;
        const kind: AssetKind = a.kind === "file" ? "file" : "dir";
        const titles = parse<Record<string, string>>(a.titles_json ?? null, {});
        const detect = parse<DetectRule[]>(a.detect_json ?? null, []);
        return {
          name: a.name,
          ...(a.title ? { title: a.title } : {}),
          ...(Object.keys(titles).length ? { titles } : {}),
          kind,
          mount: a.mount,
          download,
          required,
          ...(detect.length ? { detect } : {}),
          ...(download
            ? {
                file: a.file,
                size: a.size,
                sha256: a.sha256,
                url: a.sha256 ? assetDownloadUrl(env, { ...a, sha256: a.sha256 }) : null,
              }
            : {}),
        };
      });
    if (resolved.length > 0) assets = resolved;
  }
  return {
    file: p.file,
    target: p.target,
    tier: p.tier,
    entry: p.entry || null,
    ...(pkgSpec?.rootfs ? { rootfs: pkgSpec.rootfs } : {}),
    ...(pkgSpec?.capabilities?.length ? { capabilities: pkgSpec.capabilities } : {}),
    ...(pkgSpec?.runner ? { runner: pkgSpec.runner } : {}),
    ...(pkgSpec?.runtimes?.length ? { runtimes: pkgSpec.runtimes } : {}),
    ...(pkgSpec?.args?.length ? { args: pkgSpec.args } : {}),
    ...(pkgSpec?.payload ? { payload: pkgSpec.payload } : {}),
    ...(pkgSpec?.mount_names?.length ? { mount_names: pkgSpec.mount_names } : {}),
    size: p.size,
    sha256,
    url: sha256 ? packageUrl(env, { ...p, sha256 }) : null,
    ...(assets ? { assets } : {}),
  };
}

export async function getGizlet(env: Env, repo: string): Promise<GizletRow | null> {
  return env.DB.prepare("SELECT * FROM gizlets WHERE repo = ?").bind(repo).first<GizletRow>();
}

export async function getPackages(env: Env, repo: string, tag: string): Promise<PackageRow[]> {
  const { results } = await env.DB.prepare("SELECT * FROM packages WHERE repo = ? AND tag = ? ORDER BY tier, target").bind(repo, tag).all<PackageRow>();
  return results;
}

export async function getReleaseAssets(env: Env, repo: string, tag: string, revision?: number): Promise<ReleaseAssetRow[]> {
  if (revision !== undefined) {
    const { results } = await env.DB.prepare("SELECT * FROM release_assets WHERE repo = ? AND tag = ? AND revision = ? ORDER BY name")
      .bind(repo, tag, revision)
      .all<ReleaseAssetRow>();
    return results;
  }
  const { results } = await env.DB.prepare(
    `SELECT a.* FROM release_assets a
       JOIN releases r ON r.repo = a.repo AND r.tag = a.tag AND r.revision = a.revision
      WHERE a.repo = ? AND a.tag = ?
      ORDER BY a.name`,
  )
    .bind(repo, tag)
    .all<ReleaseAssetRow>();
  return results;
}

export async function gizletDetail(env: Env, g: GizletRow) {
  const hosted = isHostedKey(g.repo);
  const [packages, releaseAssets, latestRel, channels, bound] = await Promise.all([
    g.latest_tag ? getPackages(env, g.repo, g.latest_tag) : [],
    g.latest_tag ? getReleaseAssets(env, g.repo, g.latest_tag) : [],
    g.latest_tag ? env.DB.prepare("SELECT spec_json FROM releases WHERE repo = ? AND tag = ?").bind(g.repo, g.latest_tag).first<{ spec_json: string }>() : null,
    releaseChannels(env, [g.repo]),
    hosted ? env.DB.prepare("SELECT github_repo FROM hosted_gizlets WHERE repo = ?").bind(g.repo).first<{ github_repo: string | null }>() : null,
  ]);
  const shots = parse<string[]>(g.screenshots, []);
  const tag = g.latest_tag;
  return {
    ...summary(env, g),
    owner: g.owner,
    // A hosted gizlet's source is the GitHub repository bound to it, if any.
    github_url: hosted ? (bound?.github_repo ? `https://github.com/${bound.github_repo}` : null) : `https://github.com/${g.owner}/${g.name_repo}`,
    screenshots: tag ? shots.map((s) => dlUrl(env, g.repo, tag, s)) : [],
    /** The screenshots as handhelds draw them: PNG, 640×480. */
    device_screenshots: tag ? shots.map((_, i) => deviceArtUrl(env, g.repo, tag, `screenshot-${i + 1}.png`)) : [],
    about_urls: tag ? Object.fromEntries(Object.entries(parse<Record<string, string>>(g.about, {})).map(([k, f]) => [k, dlUrl(env, g.repo, tag, f)])) : {},
    controls: parse<Control[]>(g.controls, []),
    links: parse<Record<string, string>>(g.links, {}),
    // A private repository's files are not public on GitHub.
    readme_url: tag && !g.private && !hosted ? `${env.GITHUB_RAW}/${g.owner}/${g.name_repo}/${tag}/README.md` : null,
    packages: packages.map((p) => packageJson(env, p, packageSpecOf(latestRel?.spec_json, g.repo, p.file, p.target, p.tier), releaseAssets)),
    /** The other fields describe the shown release: the newest stable one, else the newest development release. */
    channels: channels.get(g.repo)!,
  };
}

export function releaseJson(env: Env, r: ReleaseRow, pkgs: PackageRow[], releaseAssets?: readonly ReleaseAssetRow[]) {
  return {
    repo: r.repo,
    tag: r.tag,
    version: r.version,
    status: r.status,
    revision: r.revision,
    error: r.error,
    warnings: parse<string[]>(r.warnings, []),
    mirrored: r.mirrored === 1,
    scan: r.scan ? { result: r.scan, ...parse<Partial<ScanReport>>(r.scan_report, {}) } : null,
    published_at: new Date(r.published_at).toISOString(),
    packages: pkgs.map((p) => packageJson(env, p, packageSpecOf(r.spec_json, r.repo, p.file, p.target, p.tier), releaseAssets)),
  };
}

/** A release a channel offers: its version, its tag, and when it was published. */
export interface ChannelRelease {
  version: string;
  tag: string;
  published_at: string;
}
/** What each channel offers a device: `dev` only while a development release is newer than every stable one. */
export interface Channels {
  stable: ChannelRelease | null;
  dev: ChannelRelease | null;
}

/** What each channel offers of a gizlet's ready releases given its explicit `stable_tag` pointer. */
export function channelsOf(ready: readonly Pick<ReleaseRow, "tag" | "version" | "published_at">[], stableTag: string | null = null): Channels {
  const sorted = [...ready].sort((a, b) => compareVersions(b.version, a.version) || b.published_at - a.published_at);
  const json = (r: (typeof sorted)[number] | undefined) => (r ? { version: r.version, tag: r.tag, published_at: new Date(r.published_at).toISOString() } : null);
  const stable = stableTag ? sorted.find((r) => r.tag === stableTag) : undefined;
  const newest = sorted[0];
  return {
    stable: json(stable),
    dev: json(newest && (!stable || newest.tag !== stable.tag) ? newest : undefined),
  };
}

/** Each of these gizlets' channels, by their explicit `stable_tag` pointer and ready releases. */
export async function releaseChannels(env: Env, repos: readonly string[]): Promise<Map<string, Channels>> {
  if (!repos.length) return new Map();
  const unique = JSON.stringify([...new Set(repos)]);
  const [{ results: gizlets }, { results }] = await Promise.all([
    env.DB.prepare("SELECT repo, stable_tag FROM gizlets WHERE repo IN (SELECT value FROM json_each(?))")
      .bind(unique)
      .all<{ repo: string; stable_tag: string | null }>(),
    env.DB.prepare("SELECT repo, tag, version, published_at FROM releases WHERE status = 'ready' AND repo IN (SELECT value FROM json_each(?))")
      .bind(unique)
      .all<Pick<ReleaseRow, "repo" | "tag" | "version" | "published_at">>(),
  ]);
  const stableOf = new Map(gizlets.map((g) => [g.repo, g.stable_tag]));
  return new Map(repos.map((repo) => [repo, channelsOf(results.filter((r) => r.repo === repo), stableOf.get(repo) ?? null)]));
}

/** Whether a gizlet has a ready release on `channel`, and one on it still being mirrored or checked. */
export async function channelState(env: Env, repo: string, channel: Channel): Promise<{ ready: boolean; pending: boolean }> {
  const [g, { results }] = await Promise.all([
    env.DB.prepare("SELECT stable_tag FROM gizlets WHERE repo = ?").bind(repo).first<{ stable_tag: string | null }>(),
    env.DB.prepare("SELECT tag, version, status, source FROM releases WHERE repo = ? AND status != 'failed'")
      .bind(repo)
      .all<Pick<ReleaseRow, "tag" | "version" | "status" | "source">>(),
  ]);
  if (channel === "dev") {
    return { ready: results.some((r) => r.status === "ready"), pending: results.some((r) => r.status !== "ready") };
  }
  const stableTag = g?.stable_tag ?? null;
  const ready = Boolean(stableTag && results.some((r) => r.tag === stableTag && r.status === "ready"));
  const pending = results.some(
    (r) =>
      r.status !== "ready" &&
      (r.tag === stableTag || ((r.source ?? "github") === "github" && !r.version.split("+", 1)[0]!.includes("-"))),
  );
  return { ready, pending };
}

export async function listReleases(env: Env, repo: string, limit = 50) {
  const [{ results }, { results: pkgs }, { results: assets }] = await Promise.all([
    env.DB.prepare("SELECT * FROM releases WHERE repo = ? ORDER BY published_at DESC LIMIT ?").bind(repo, limit).all<ReleaseRow>(),
    env.DB.prepare("SELECT * FROM packages WHERE repo = ?").bind(repo).all<PackageRow>(),
    env.DB.prepare("SELECT * FROM release_assets WHERE repo = ?").bind(repo).all<ReleaseAssetRow>(),
  ]);
  return results.map((r) =>
    releaseJson(
      env,
      r,
      pkgs.filter((p) => p.tag === r.tag && p.revision === r.revision),
      assets.filter((a) => a.tag === r.tag && a.revision === r.revision),
    ),
  );
}

export type InstallCandidate = PackageRow & {
  size: number;
  sha256: string;
  version: string;
  published_at: number;
  source: ReleaseSource;
  kind: Kind;
  app_id: string;
  repository_id: number | null;
  spec_json: string;
  stable_tag: string | null;
  previous_stable_tag: string | null;
};

/**
 * Picks the best installable package from pre-fetched ready candidates for one gizlet on `target`,
 * matching `pickInstall`'s channel, repository-id, SemVer, and tier-preference rules.
 */
export function selectInstallCandidate(
  rows: readonly InstallCandidate[],
  tier: Tier,
  { repositoryId, channel = "stable" }: { repositoryId?: number; channel?: Channel } = {},
): InstallCandidate | null {
  const rank = (p: { tag: string; stable_tag: string | null; previous_stable_tag: string | null }) =>
    channel !== "stable" ? 0 : p.tag === p.stable_tag ? 0 : p.tag === p.previous_stable_tag ? 1 : 2;
  const compatible = rows
    .filter((p) => {
      if (repositoryId !== undefined && p.repository_id !== repositoryId) return false;
      if (!tierRunsOn(p.tier, tier)) return false;
      if (channel === "stable") {
        if (p.stable_tag === null) return false;
        const eligible =
          p.tag === p.stable_tag ||
          p.tag === p.previous_stable_tag ||
          (p.source === "github" && channelOf(p.version) === "stable");
        if (!eligible) return false;
      }
      return true;
    })
    .sort((a, b) => rank(a) - rank(b) || compareVersions(b.version, a.version) || b.published_at - a.published_at);
  if (!compatible.length) return null;
  const newest = compatible[0]!.tag;
  const sameRelease = compatible.filter((p) => p.tag === newest);
  return sameRelease.find((p) => p.tier === tier) ?? sameRelease[0]!;
}

/**
 * The package to install on a device: newest ready release with a package for `target`
 * whose tier runs on `tier`, preferring the device's own tier. Its `kind` is that release's
 * (an older release can differ from the newest), `app` for releases stored before kinds, and its
 * `app_id` that release's gizlet.toml id. Its `repository_id` is GitHub's id for the repository
 * the release was indexed from, null while that is unknown. Only releases of the repository at the
 * path now are picked (by its id, or both unknown); with `repositoryId`, only
 * a release of that GitHub repository is, in the same statement, so a repository that takes the
 * path meanwhile is never offered in its place. `stable` (the default) picks only stable releases;
 * `dev` picks the highest of all by SemVer, which is a stable release when no development release
 * is newer.
 */
export async function pickInstall(env: Env, repo: string, target: string, tier: Tier, { repositoryId, channel = "stable" }: { repositoryId?: number; channel?: Channel } = {}) {
  const stableClause =
    channel === "stable"
      ? `AND g.stable_tag IS NOT NULL AND (r.tag = g.stable_tag OR r.tag = g.previous_stable_tag OR (r.source = 'github' AND ${stableVersionSql("r.version")}))`
      : "";
  const { results } = await env.DB.prepare(
    `SELECT p.*, r.version AS version, r.published_at AS published_at, r.source AS source,
            coalesce(json_extract(r.spec_json, '$.kind'), 'app') AS kind,
            json_extract(r.spec_json, '$.id') AS app_id, r.repository_id AS repository_id, r.spec_json AS spec_json,
            g.stable_tag AS stable_tag, g.previous_stable_tag AS previous_stable_tag FROM packages p
       JOIN releases r ON r.repo = p.repo AND r.tag = p.tag AND r.revision = p.revision
       JOIN gizlets g ON g.repo = p.repo
      WHERE p.repo = ?1 AND p.target = ?2 AND r.status = 'ready' AND p.sha256 IS NOT NULL
        ${stableClause}
        AND r.repository_id IS g.repository_id
        AND (?3 IS NULL OR r.repository_id = ?3)`,
  )
    .bind(repo, target, repositoryId ?? null)
    .all<InstallCandidate>();
  return selectInstallCandidate(results, tier, { repositoryId, channel });
}

/** Prepared statement: batch-fetch `gizlets` rows for unique `repos` via PK index lookup. */
export function gizletsBatchStmt(env: Env, repos: readonly string[]): D1PreparedStatement {
  const unique = [...new Set(repos)];
  return env.DB.prepare("SELECT g.* FROM json_each(?1) q CROSS JOIN gizlets g ON g.repo = q.value").bind(JSON.stringify(unique));
}

/**
 * Prepared statement: batch-fetch all ready, tier-compatible install candidates for unique `repos`
 * on `target` (both stable and dev channels). Uses `CROSS JOIN` so SQLite drives from `json_each`
 * and stays O(K) indexed on `gizlets`, `releases`, and `packages`.
 */
export function installCandidatesBatchStmt(env: Env, repos: readonly string[], target: string, tier: Tier): D1PreparedStatement {
  const unique = [...new Set(repos)];
  return env.DB.prepare(
    `SELECT p.*, r.version AS version, r.published_at AS published_at, r.source AS source,
            coalesce(json_extract(r.spec_json, '$.kind'), 'app') AS kind,
            json_extract(r.spec_json, '$.id') AS app_id, r.repository_id AS repository_id, r.spec_json AS spec_json,
            g.stable_tag AS stable_tag, g.previous_stable_tag AS previous_stable_tag
       FROM json_each(?1) q
       CROSS JOIN gizlets g ON g.repo = q.value AND ${notBlocked("g")}
       CROSS JOIN releases r ON r.repo = g.repo AND r.status = 'ready' AND r.repository_id IS g.repository_id
       CROSS JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision
      WHERE p.target = ?2
        AND (?3 = 'full' OR p.tier = 'lite')
        AND p.sha256 IS NOT NULL`,
  ).bind(JSON.stringify(unique), target, tier);
}

/** Prepared statement: repos from `repos` whose explicit `stable_tag` currently has a `ready` release. */
export function stableReadyReposBatchStmt(env: Env, repos: readonly string[]): D1PreparedStatement {
  const unique = [...new Set(repos)];
  return env.DB.prepare(
    `SELECT g.repo AS repo
       FROM json_each(?1) q
       CROSS JOIN gizlets g ON g.repo = q.value AND g.stable_tag IS NOT NULL
       CROSS JOIN releases r ON r.repo = g.repo AND r.tag = g.stable_tag AND r.status = 'ready'`,
  ).bind(JSON.stringify(unique));
}

export interface ReleaseAssetTarget {
  repo: string;
  tag: string;
  revision: number;
}

/** Stable map key for grouping `release_assets` rows by `(repo, tag, revision)`. */
export const releaseAssetKey = (repo: string, tag: string, revision: number) => `${repo}\0${tag}\0${revision}`;

/** Prepared statement: batch-fetch `release_assets` rows for exact `(repo, tag, revision)` tuples via PK index. */
export function releaseAssetsBatchStmt(env: Env, targets: readonly ReleaseAssetTarget[]): D1PreparedStatement {
  const seen = new Set<string>();
  const unique: ReleaseAssetTarget[] = [];
  for (const t of targets) {
    const key = releaseAssetKey(t.repo, t.tag, t.revision);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ repo: t.repo, tag: t.tag, revision: t.revision });
  }
  return env.DB.prepare(
    `SELECT a.*
       FROM json_each(?1) q
       CROSS JOIN release_assets a
         ON a.repo = json_extract(q.value, '$.repo')
        AND a.tag = json_extract(q.value, '$.tag')
        AND a.revision = json_extract(q.value, '$.revision')
      ORDER BY a.repo, a.tag, a.revision, a.name`,
  ).bind(JSON.stringify(unique));
}

/**
 * Fetches `gizlets` and ready `InstallCandidate` rows for `repos` in a single D1 `batch` round-trip
 * and transaction.
 */
export async function loadGizletsAndCandidatesBatch(
  env: Env,
  repos: readonly string[],
  target: string,
  tier: Tier,
): Promise<{ gizlets: Map<string, GizletRow>; candidates: Map<string, InstallCandidate[]> }> {
  const unique = [...new Set(repos)];
  const gizlets = new Map<string, GizletRow>();
  const candidates = new Map<string, InstallCandidate[]>();
  if (!unique.length) return { gizlets, candidates };
  const [gRes, pRes] = await env.DB.batch([
    gizletsBatchStmt(env, unique),
    installCandidatesBatchStmt(env, unique, target, tier),
  ]);
  for (const row of (gRes?.results ?? []) as GizletRow[]) {
    gizlets.set(row.repo, row);
  }
  for (const row of (pRes?.results ?? []) as InstallCandidate[]) {
    const list = candidates.get(row.repo);
    if (list) list.push(row);
    else candidates.set(row.repo, [row]);
  }
  return { gizlets, candidates };
}

export interface ListQuery {
  q?: string;
  kind?: Kind;
  /** Store category for foreground apps. */
  category?: string;
  /** Runtime platform filter (`native`, `portmaster`, `nes`, ...) for `kind = "app"`. */
  platform?: GamePlatform;
  target?: string;
  tier?: string;
  owner?: string;
  mark?: string;
  /** Any of these subcategories. */
  genres?: readonly Genre[];
  sort?: ListSort;
  /**
   * `device` (the default): listed gizlets, as handhelds browse them; `web`: what Explore shows
   * (webListed); `developer`: every gizlet of a public repository with a page and a ready release,
   * for its developer's page.
   */
  scope?: "device" | "web" | "developer";
  /** The API's channel (listChannel); unset on the site, which lists every gizlet by its shown release. */
  channel?: Channel;
  /** False leaves out hosted gizlets (DeviceFilter). */
  hosted?: boolean;
  /** Maximum `packages.split` capability level supported by the client (`0 | 1 | 2`); undefined leaves unfiltered. */
  maxSplit?: SplitLevel;
  /** Only gizlets with this host in their key: an owner's GitHub repositories, or a handle's hosted gizlets. */
  host?: "github.com" | "gizlet.io";
  /** Only the hosted gizlets of this account. */
  ownerUserId?: string;
  limit: number;
  offset: number;
}

/**
 * How the API lists for a channel. `stable` (for clients that name none): only gizlets with a ready
 * stable release. `dev`: those with only development releases too, and a device's target and tier
 * also match the packages of the gizlet's ready development release, which `dev` installs when it
 * is newer. The site sets none: it lists every gizlet by its shown release, and the page of one with
 * only development releases says so.
 */
export const listChannel = (channel: Channel | null): Channel => channel ?? "stable";

export type ListSort = "default" | "fame" | "updated" | "score" | "rating" | "downloads" | "likes" | "comments";
export const LIST_SORTS: readonly ListSort[] = ["default", "fame", "updated", "score", "rating", "downloads", "likes", "comments"];

/** Weights for the unified `default` ranking (web Explore, home, and handheld/desktop Store). */
export const DEFAULT_RANK_WEIGHTS = {
  fameMax: 100,
  fameK: 200,
  newMax: 30,
  newHalfLifeDays: 7,
  updateMax: 8,
  updateHalfLifeDays: 3,
} as const;

const MS_PER_DAY = 86_400_000;

/**
 * Default ranking score (0–138): saturating cumulative Fame + 7-day half-life new-launch
 * boost (`created_at`) + 3-day half-life recent-update pulse (`updated_at`).
 */
export function defaultScore(flame: number, createdAtMs: number, updatedAtMs: number, nowMs: number): number {
  const f = Math.max(0, flame);
  const ageDays = Math.max(0, (nowMs - createdAtMs) / MS_PER_DAY);
  const updateDays = Math.max(0, (nowMs - updatedAtMs) / MS_PER_DAY);
  const { fameMax, fameK, newMax, newHalfLifeDays, updateMax, updateHalfLifeDays } = DEFAULT_RANK_WEIGHTS;
  return (
    (fameMax * f) / (f + fameK) +
    newMax / (1 + ageDays / newHalfLifeDays) +
    updateMax / (1 + updateDays / updateHalfLifeDays)
  );
}

/** D1/SQLite `ORDER BY` clause for `sort=default` using pure arithmetic (no `log`/`exp`/`pow`). */
export function defaultOrderSql(table: string, nowParam: string): string {
  const { fameMax, fameK, newMax, newHalfLifeDays, updateMax, updateHalfLifeDays } = DEFAULT_RANK_WEIGHTS;
  const f = `max(0.0, CAST(${table}.flame AS REAL))`;
  return `(
    ${fameMax}.0 * ${f} / (${f} + ${fameK}.0)
    + ${newMax}.0 / (1.0 + max(0.0, CAST(${nowParam} - ${table}.created_at AS REAL) / ${MS_PER_DAY}.0) / ${newHalfLifeDays}.0)
    + ${updateMax}.0 / (1.0 + max(0.0, CAST(${nowParam} - ${table}.updated_at AS REAL) / ${MS_PER_DAY}.0) / ${updateHalfLifeDays}.0)
  ) DESC, ${table}.flame DESC, ${table}.updated_at DESC, ${table}.repo ASC`;
}

const ORDER: Record<Exclude<ListSort, "default">, string> = {
  fame: "flame DESC, updated_at DESC, repo ASC",
  updated: "updated_at DESC, repo",
  score: "score DESC, updated_at DESC, repo",
  // Rated before unrated, then by mean, then by how many rated.
  rating: "rating_count > 0 DESC, CAST(rating_sum AS REAL) / max(rating_count, 1) DESC, rating_count DESC, updated_at DESC, repo",
  downloads: "downloads DESC, updated_at DESC, repo",
  likes: "like_count DESC, comment_count DESC, updated_at DESC, repo",
  comments: "comment_count DESC, like_count DESC, updated_at DESC, repo",
};

/**
 * The shown release is ready; on `stable`, requires `stable_tag` to point at a ready release.
 */
const readyRelease = (table: string, channel?: Channel) =>
  channel === "stable"
    ? `${table}.stable_tag IS NOT NULL AND EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${table}.repo AND lr.tag = ${table}.stable_tag AND lr.status = 'ready')`
    : `EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${table}.repo AND lr.tag = ${table}.latest_tag AND lr.status = 'ready')`;

/**
 * What handhelds browse (search, the Store's featured lists) of the gizlets table `g`: approved
 * gizlets whose shown release passed its checks. An approval outlives releases, so a gizlet whose
 * only ready release is being indexed again drops out of the lists until it is ready again.
 * `runtime` packages are always excluded from discovery.
 */
export const publicListed = (table: string, channel?: Channel) =>
  `${table}.visibility = 'listed' AND ${table}.publish = 1 AND ${table}.kind != 'runtime' AND ${readyRelease(table, channel)}`;

/**
 * What Explore on the web shows of the gizlets table `g`: listed gizlets, and published ones of
 * public repositories whose shown release passed its checks with no warnings (it has an icon and a
 * description). Their likes and comments are how editors find the ones to list.
 * `runtime` packages are always excluded from discovery.
 */
export const webListed = (g: string, channel?: Channel) =>
  channel === "stable"
    ? `(${g}.visibility = 'listed' OR (${g}.visibility = 'published' AND ${g}.private = 0)) AND ${g}.publish = 1 AND ${g}.kind != 'runtime' AND ${g}.stable_tag IS NOT NULL
   AND EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${g}.repo AND lr.tag = ${g}.stable_tag AND lr.status = 'ready' AND (${g}.visibility = 'listed' OR lr.warnings = '[]'))`
    : `(${g}.visibility = 'listed' OR (${g}.visibility = 'published' AND ${g}.private = 0)) AND ${g}.publish = 1 AND ${g}.kind != 'runtime' AND ${g}.latest_tag IS NOT NULL
   AND EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${g}.repo AND lr.tag = ${g}.latest_tag AND lr.status = 'ready' AND (${g}.visibility = 'listed' OR lr.warnings = '[]'))`;

/** A developer's gizlets on their page: web-visible, of a public repository, with a ready release (excluding runtimes). */
const developerListed = (g: string, channel?: Channel) =>
  `${webVisible(g)} AND ${g}.publish = 1 AND ${g}.kind != 'runtime' AND ${g}.private = 0 AND ${g}.latest_tag IS NOT NULL AND ${readyRelease(g, channel)}`;

const SCOPES = { device: publicListed, web: webListed, developer: developerListed };

/** Search words: a gizlet whose name, description, tags or repository holds `q`. */
function searchCondition(q: string, bind: (v: unknown) => string): string {
  const p = bind(`%${q.toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
  const cols = ["lower(name)", "lower(names)", "lower(coalesce(description,''))", "lower(descriptions)", tagSql, "repo"];
  return `(${cols.map((c) => `${c} LIKE ${p} ESCAPE '\\'`).join(" OR ")})`;
}

/** What a device can install: a kind, and packages for its target and tier. */
export interface DeviceFilter {
  kind?: Kind;
  target?: string;
  tier?: string;
  /**
   * False leaves out hosted gizlets (gizlet.io/<owner>/<slug>): the API lists them only to clients
   * that ask with `hosted=1`, so older handhelds and Launchers never list what they cannot install.
   */
  hosted?: boolean;
  /**
   * Maximum `packages.split` capability level the client supports:
   *   0 = single package (Schema 1-3)
   *   1 = Schema 4 required hosted split `.gzla`
   *   2 = Schema 5 asset slots / DLC / local unhosted / detect
   * Undefined leaves packages unfiltered (used by web/Explore/developer views).
   */
  maxSplit?: SplitLevel;
}

/**
 * SQL conditions on the gizlets table `g` for a DeviceFilter; `bind` returns a parameter's
 * placeholder. On `dev` (listChannel), the packages of the gizlet's ready development release fit too.
 */
function deviceConditions(g: string, f: DeviceFilter, bind: (v: unknown) => string, channel?: Channel): string[] {
  const where: string[] = [];
  if (f.hosted === false) where.push(`${g}.repo NOT LIKE 'gizlet.io/%'`);
  if (f.kind) where.push(`${g}.kind = ${bind(f.kind)}`);
  // One package of the shown release must fit both: its target, and a tier that runs here (a lite device runs only lite).
  const fits = [
    ...(f.target ? [`dp.target = ${bind(f.target)}`] : []),
    ...(f.tier === "lite" ? ["dp.tier = 'lite'"] : []),
    ...(f.maxSplit !== undefined ? [`dp.split <= ${bind(f.maxSplit)}`] : []),
  ];
  if (fits.length) {
    const releases =
      channel === "dev"
        ? `(dp.tag = ${g}.latest_tag OR dr.status = 'ready')`
        : channel === "stable"
          ? `dp.tag = ${g}.stable_tag`
          : `dp.tag = ${g}.latest_tag`;
    where.push(
      `EXISTS (SELECT 1 FROM packages dp JOIN releases dr ON dr.repo = dp.repo AND dr.tag = dp.tag AND dr.revision = dp.revision
        WHERE dp.repo = ${g}.repo AND ${releases} AND ${fits.join(" AND ")})`,
    );
  }
  return where;
}

function binder(binds: unknown[]) {
  return (v: unknown) => {
    binds.push(v);
    return `?${binds.length}`;
  };
}

/** Search: listed gizlets, or with `scope` `web` what Explore shows. */
export async function listGizlets(env: Env, query: ListQuery): Promise<GizletRow[]> {
  const where = [SCOPES[query.scope ?? "device"]("gizlets", query.channel)];
  const binds: unknown[] = [];
  const bind = binder(binds);
  if (query.q) where.push(searchCondition(query.q, bind));
  where.push(...deviceConditions("gizlets", query, bind, query.channel));
  if (query.category === "learning") where.push(genreCondition(LEARNING, bind));
  else if (query.category) where.push(appCategoryCondition(query.category, bind));
  if (query.platform) {
    if (query.kind !== "app") where.push(`gizlets.kind = 'app'`);
    if (query.platform === "native") where.push(`(gizlets.platform = 'native' OR gizlets.platform IS NULL)`);
    else where.push(`gizlets.platform = ${bind(query.platform)}`);
  }
  if (query.owner) where.push(`owner = ${bind(query.owner)} COLLATE NOCASE`);
  if (query.host) where.push(`repo LIKE ${bind(`${query.host}/%`)}`);
  if (query.ownerUserId) where.push(`repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = ${bind(query.ownerUserId)} AND deleted_at IS NULL)`);
  // Keep `mark=awesome` accepted as a backwards-compatible no-op so existing clients continue
  // receiving listed gizlets in unified `default` order without errors.
  if (query.mark && query.mark !== "awesome") {
    where.push(`EXISTS (SELECT 1 FROM json_each(gizlets.marks) WHERE value = ${bind(query.mark)})`);
  }
  if (query.genres) {
    where.push(query.genres.length ? `(${query.genres.map((genre) => genreCondition(genre, bind)).join(" OR ")})` : "0");
  }
  const sort = query.sort ?? "default";
  const orderBy = sort === "default" ? defaultOrderSql("gizlets", bind(Date.now())) : ORDER[sort];
  const sql = `SELECT * FROM gizlets WHERE ${where.join(" AND ")} ORDER BY ${orderBy} LIMIT ${bind(query.limit)} OFFSET ${bind(query.offset)}`;
  const { results } = await env.DB.prepare(sql).bind(...binds).all<GizletRow>();
  return results;
}

/** The full catalogue behind the home page's See all link, including public, uncurated gizlets. */
export async function exploreTotal(env: Env) {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM gizlets g WHERE ${webListed("g")}`).first<number>("n")) ?? 0;
}

/**
 * What Explore's sidebar counts: the kind, category and tags of every gizlet Explore shows for
 * these search words (only listed ones with `picks`), whatever kind or genre is chosen.
 */
export async function exploreFacets(env: Env, query: { q?: string; picks?: boolean }) {
  const binds: unknown[] = [];
  const where = [query.picks ? publicListed("gizlets") : webListed("gizlets")];
  if (query.q) where.push(searchCondition(query.q, binder(binds)));
  const { results } = await env.DB.prepare(`SELECT repo, app_id, version, kind, category, platform, tags, visibility FROM gizlets WHERE ${where.join(" AND ")}`).bind(...binds).all<ListingRow & Pick<GizletRow, "platform" | "visibility">>();
  return results.map((row) => {
    const c = rowClassification(row);
    return {
      ...c,
      listed: row.visibility === "listed",
      platform: c.kind === "app" ? ((row.platform as GamePlatform | null) ?? "native") : null,
    };
  });
}

/**
 * Home & featured lists: listed gizlets ranked directly by `default` (with `new` by newest update
 * and `popular` by downloads). A device passes what it can install, and the API its channel (listChannel).
 */
export async function featured(env: Env, filter: DeviceFilter = {}, channel?: Channel) {
  const now = Date.now();
  const statement = (sql: (listed: string, bind: (v: unknown) => string) => string) => {
    const binds: unknown[] = [];
    const bind = binder(binds);
    const listed = [publicListed("gizlets", channel), ...deviceConditions("gizlets", filter, bind, channel)].join(" AND ");
    return env.DB.prepare(sql(listed, bind)).bind(...binds);
  };
  const [
    { results: topRows = [] } = {},
    { results: games = [] } = {},
    { results: apps = [] } = {},
    { results: rankedServices = [] } = {},
    { results: recent = [] } = {},
    { results: popular = [] } = {},
  ] = await env.DB.batch<GizletRow>([
    statement(
      (listed, bind) =>
        `SELECT * FROM gizlets WHERE ${listed} ORDER BY ${defaultOrderSql("gizlets", bind(now))} LIMIT 24`,
    ),
    statement(
      (listed, bind) =>
        `SELECT * FROM gizlets WHERE ${listed} AND ${appCategoryCondition("game", bind)} ORDER BY ${defaultOrderSql("gizlets", bind(now))} LIMIT 24`,
    ),
    statement(
      (listed, bind) =>
        `SELECT * FROM gizlets WHERE ${listed} AND ${appCategoryCondition("app", bind)} ORDER BY ${defaultOrderSql("gizlets", bind(now))} LIMIT 24`,
    ),
    statement(
      (listed, bind) =>
        `SELECT * FROM gizlets WHERE ${listed} AND gizlets.kind = 'service' ORDER BY ${defaultOrderSql("gizlets", bind(now))} LIMIT 24`,
    ),
    statement((listed) => `SELECT * FROM gizlets WHERE ${listed} ORDER BY gizlets.updated_at DESC, gizlets.repo ASC LIMIT 12`),
    statement((listed) => `SELECT * FROM gizlets WHERE ${listed} AND gizlets.downloads > 0 ORDER BY gizlets.downloads DESC, gizlets.updated_at DESC LIMIT 12`),
  ]);
  const section = (id: string, title: string, titles: Record<string, string>, layout: string, rows: GizletRow[]) => ({
    id,
    title,
    titles,
    layout,
    gizlets: rows.map((g) => summary(env, g)),
  });
  const hero = topRows.map((g) => summary(env, g));
  const sections = [
    section("featured", "Featured", { "zh-CN": "精选", "zh-TW": "精選", ja: "注目" }, "row", topRows),
    section("games", "Games", { "zh-CN": "游戏", "zh-TW": "遊戲", ja: "ゲーム" }, "grid", games),
    section("apps", "Apps & tools", { "zh-CN": "应用", "zh-TW": "應用程式與工具", ja: "アプリとツール" }, "grid", apps),
    section("services", "Services", { "zh-CN": "服务", "zh-TW": "服務", ja: "サービス" }, "grid", rankedServices),
    section("new", "New & updated", { "zh-CN": "最新上架与更新", "zh-TW": "最新上架與更新", ja: "新着・アップデート" }, "row", recent),
    section("popular", "Most downloaded", { "zh-CN": "下载最多", "zh-TW": "下載最多", ja: "ダウンロード数上位" }, "row", popular),
  ].filter((s) => s.gizlets.length > 0);
  return { hero, sections };
}

export interface AssetRuleEntry {
  repo: string;
  id: string;
  name: string;
  names: Record<string, string>;
  asset: string;
  kind: AssetKind;
  mount: string;
  required: boolean;
  download: boolean;
  detect: DetectRule[];
}

/**
 * Aggregated declarative local-asset detection rules across all curated (`listed`, `publish = 1`,
 * non-runtime) gizlets with a ready release (preferring `stable_tag`, falling back to `latest_tag`).
 * Powers `GET /api/v1/asset-rules.json`.
 */
export async function listAssetRules(env: Env): Promise<{ entries: AssetRuleEntry[]; maxUpdatedAt: number }> {
  const { results } = await env.DB.prepare(
    `SELECT g.repo, g.app_id, g.name, g.names,
            r.updated_at AS release_updated_at,
            a.name AS asset, a.kind, a.mount, a.required, a.download, a.detect_json
       FROM gizlets g
       JOIN releases r ON r.repo = g.repo AND r.status = 'ready'
        AND r.tag = coalesce(
          (SELECT sr.tag FROM releases sr WHERE sr.repo = g.repo AND sr.tag = g.stable_tag AND sr.status = 'ready'),
          (SELECT lr.tag FROM releases lr WHERE lr.repo = g.repo AND lr.tag = g.latest_tag AND lr.status = 'ready')
        )
       JOIN release_assets a ON a.repo = r.repo AND a.tag = r.tag AND a.revision = r.revision
      WHERE g.visibility = 'listed'
        AND g.publish = 1
        AND g.kind != 'runtime'
        AND a.detect_json IS NOT NULL
      ORDER BY g.repo ASC, a.name ASC`,
  ).all<{
    repo: string;
    app_id: string;
    name: string;
    names: string;
    release_updated_at: number;
    asset: string;
    kind: AssetKind;
    mount: string;
    required: number;
    download: number;
    detect_json: string;
  }>();
  let maxUpdatedAt = 0;
  const entries: AssetRuleEntry[] = [];
  for (const row of results) {
    const detect = parse<DetectRule[]>(row.detect_json, []);
    if (!detect.length) continue;
    if (row.release_updated_at > maxUpdatedAt) maxUpdatedAt = row.release_updated_at;
    entries.push({
      repo: row.repo,
      id: row.app_id,
      name: row.name,
      names: parse<Record<string, string>>(row.names, {}),
      asset: row.asset,
      kind: row.kind === "file" ? "file" : "dir",
      mount: row.mount,
      required: row.required !== 0,
      download: row.download !== 0,
      detect,
    });
  }
  return { entries, maxUpdatedAt };
}
