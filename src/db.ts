import type { Env } from "./env";
import { GENRES, INSTALLER, LAUNCHER, LEARNING, type Genre } from "./categories.ts";
import { appCategoryCondition, genreCondition, installerShelfCondition, notGenreCondition, notInstallerShelfCondition, platformCondition } from "./catalog-filters.ts";
import { DEVICE_DIR } from "./device-art.ts";
import {
  asJson,
  pgRead,
  pgWrite,
  queryAll,
  queryOne,
  sqlBinder,
  toMs,
  toMsOrNull,
  type PgExecutor,
} from "./pg.ts";
import { listPlatforms } from "./platforms.ts";
import {
  channelOf,
  compareVersions,
  stableVersionSql,
  storedClassification,
  storedSpec,
  tierRunsOn,
  type AssetKind,
  type Channel,
  type Control,
  type DetectRule,
  type GamePlatform,
  type GizletToml,
  type Kind,
  type PackageSpec,
  type SplitLevel,
  type Tier,
} from "./schema.ts";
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
export const notBlocked = (g: string) => `${g}.visibility <> 'blocked'`;

/** Hidden from every public web page, storefront listing, and web discovery/community surface. */
export const isWebHidden = (visibility: string) => visibility === "unpublished" || visibility === "blocked";
/** SQL: the gizlets table `g` holds a gizlet that may appear on public web pages and developer/Fame views. */
export const webVisible = (g: string) => `${g}.visibility NOT IN ('unpublished', 'blocked')`;

const asBool = (v: boolean | number | null | undefined): boolean => Boolean(v);

/**
 * The visibility the API reports. A gizlet whose gizlet.toml says `publish = false` is reported
 * `unpublished` whatever an admin listed, yet keeps its page and installs and updates by link.
 */
export function shownVisibility(g: Pick<GizletRow, "visibility" | "publish">): Visibility {
  return !asBool(g.publish) && !isWebHidden(g.visibility) ? "unpublished" : g.visibility;
}

/** Why a gizlet whose gizlet.toml opts out of the Store is not in the lists. */
export const NOT_PUBLISHED = "publish = false in gizlet.toml";

/** The `visibility_reason` the API reports: the opt-out, unless an admin hid or blocked the gizlet. */
export function shownReason(g: Pick<GizletRow, "visibility" | "visibility_reason" | "publish">): string | null {
  return !asBool(g.publish) && !isWebHidden(g.visibility) ? NOT_PUBLISHED : g.visibility_reason;
}

export interface GizletRow {
  repo: string;
  owner: string;
  name_repo: string;
  repository_id: number | null;
  app_id: string;
  name: string;
  names: Record<string, string> | string;
  description: string | null;
  descriptions: Record<string, string> | string;
  kind: Kind;
  /** Store category for foreground apps. */
  category: string;
  tags: string[] | string;
  color: string | null;
  license: string | null;
  links: Record<string, string> | string;
  icon: string | null;
  cover: string | null;
  pattern: string | null;
  screenshots: string[] | string;
  about: Record<string, string> | string;
  controls: Control[] | string;
  latest_tag: string | null;
  art_revision?: string | null;
  stable_tag: string | null;
  previous_stable_tag: string | null;
  version: string | null;
  targets: string[] | string;
  tiers: string[] | string;
  downloads: number;
  visibility: Visibility;
  visibility_reason: string | null;
  visibility_locked: boolean | number;
  publish: boolean | number;
  web_play: boolean | number;
  requires_local_assets: boolean | number;
  background: string[] | string;
  permissions: string[] | string;
  private: boolean | number;
  app_package_limit_bytes?: number | string | null;
  awesome?: boolean | number;
  hero?: boolean | number;
  marks: string[] | string;
  rating_count: number;
  rating_sum: number;
  score: number;
  like_count: number;
  comment_count: number;
  fame_base: number;
  flame: number;
  platform: string | null;
  takedown_kind: string | null;
  takedown_reference: string | null;
  takedown_claimant: string | null;
  takedown_at: number | null;
  created_at: number;
  updated_at: number;
  checked_at: number;
  rank_score?: number;
  /** The completed quality score for the package selected by the current catalog filters. */
  quality_score?: number | null;
  quality_grade?: string | null;
  quality_factor?: number;
  effective_rank_score?: number;
  quality_pending?: boolean;
}

/** Quality ranking is opt-in so report-card preview can run without changing catalog order. */
export function qualityRankEnabled(env: Pick<Env, "QUALITY_RANK">): boolean {
  return env.QUALITY_RANK === "1";
}

/** A missing score keeps the prior effective rank. Scores are clamped defensively to the public range. */
export function qualityFactor(score: number | null | undefined): number {
  if (score == null || !Number.isFinite(score)) return 1;
  return 0.5 + Math.max(0, Math.min(100, score)) / 200;
}

/**
 * Selects the package whose quality report can affect a catalog row. An explicit target is
 * matched first, with an optional compatible target considered after it. Unqualified cards use
 * the current release's ARM64 Lite package first, matching the package shown by the catalog's
 * default install choice.
 */
function qualityPackage(query: Pick<ListQuery, "target" | "tier" | "scope">): { target: string | null; tier: string | null } {
  return {
    target: query.target ?? null,
    tier: query.tier ?? null,
  };
}

interface QualityCatalogSql {
  join: string;
  fields: string;
  effectiveRank: string;
  orderTable: "gizlets" | "quality";
}

const QUALITY_CACHE_TARGET = "aarch64-unknown-linux-gnu";
const QUALITY_CACHE_COMPAT = "aarch64-unknown-linux-musl";

/** The fixed profiles kept in the indexed quality-rank cache. */
function qualityCacheMode(
  query: Pick<ListQuery, "target" | "compat" | "tier" | "scope" | "maxSplit">,
  channel: Channel | undefined,
): string | null {
  const activeScope = query.scope ?? "device";
  const activeChannel = channel ?? "dev";
  if ((activeScope === "web" || activeScope === "device") && !query.target && !query.compat && !query.tier && query.maxSplit === undefined) {
    return `web-${activeChannel}`;
  }
  if (
    activeScope === "device" &&
    query.target === QUALITY_CACHE_TARGET &&
    query.tier === "lite" &&
    (query.maxSplit === undefined || query.maxSplit === 2)
  ) {
    if (query.compat === QUALITY_CACHE_COMPAT) return `os-${activeChannel}-gnu-musl-lite2`;
    if (!query.compat) return `os-${activeChannel}-gnu-lite2`;
  }
  return null;
}

/** Correlates one current release package with its latest completed report and pending fallback. */
function qualityCatalogSql(
  query: Pick<ListQuery, "target" | "compat" | "tier" | "scope" | "maxSplit">,
  channel: Channel | undefined,
  bind: (value: unknown) => string,
): QualityCatalogSql {
  const mode = qualityCacheMode(query, channel);
  if (mode) {
    return {
      join: `JOIN gizlet_quality_rank quality ON quality.repo = gizlets.repo AND quality.mode = '${mode}'`,
      fields: `
        , quality.score AS quality_score
        , quality.grade AS quality_grade
        , quality.pending AS quality_pending
        , quality.factor::double precision AS quality_factor
        , quality.effective_rank_score::double precision AS effective_rank_score`,
      effectiveRank: "quality.effective_rank_score",
      orderTable: "quality",
    };
  }
  const requested = qualityPackage(query);
  const target = requested.target ? bind(requested.target) : null;
  const tierFilter = requested.tier === "lite" ? "p.tier = 'lite'" : requested.tier === "full" ? "p.tier IN ('full', 'lite')" : "true";
  const tierOrder = requested.tier === "full" ? "(p.tier = 'full') DESC, (p.tier = 'lite') DESC" : "(p.tier = 'lite') DESC";
  const targetFilter = target && query.compat ? `p.target IN (${target}, ${bind(query.compat)})` : target ? `p.target = ${target}` : "true";
  const preferredTarget = target ?? "'aarch64-unknown-linux-gnu'";
  const history = channel === "stable"
    ? `(pr.tag = gizlets.stable_tag OR pr.tag = gizlets.previous_stable_tag OR (pr.source = 'github' AND ${stableVersionSql("pr.version")}))`
    : "pr.published_at <= current_release.published_at";
  const join = `
    LEFT JOIN LATERAL (
      SELECT current_quality.score AS score,
             current_quality.grade AS grade,
             (EXISTS (
                SELECT 1 FROM gizlet_review_jobs pending_job
                 WHERE pending_job.repo = p.repo AND pending_job.tag = p.tag AND pending_job.revision = p.revision
                   AND pending_job.file = p.file AND pending_job.sha256 = p.sha256
                   AND NOT pending_job.dry_run AND pending_job.status IN ('queued', 'running', 'retry')
              ) OR (current_quality.score IS NULL AND previous_quality.score IS NOT NULL)) AS pending,
             (COALESCE((SELECT rank_factor_base FROM quality_formula_config WHERE id = 1), 0.5)
               + COALESCE((SELECT rank_factor_span FROM quality_formula_config WHERE id = 1), 0.5)
               * COALESCE(current_quality.score, previous_quality.score)::double precision / 100.0) AS factor
        FROM releases current_release
        JOIN packages p
          ON p.repo = current_release.repo AND p.tag = current_release.tag AND p.revision = current_release.revision
        LEFT JOIN quality_scores current_quality
          ON current_quality.repo = p.repo AND current_quality.tag = p.tag AND current_quality.revision = p.revision
         AND current_quality.file = p.file AND current_quality.target = p.target AND current_quality.tier = p.tier
         AND current_quality.sha256 = p.sha256
        LEFT JOIN LATERAL (
          SELECT previous.score
            FROM quality_scores previous
            JOIN releases pr ON pr.repo = previous.repo AND pr.tag = previous.tag
           WHERE previous.repo = p.repo AND previous.target = p.target AND previous.tier = p.tier
             AND (previous.tag, previous.revision, previous.file, previous.sha256)
                 IS DISTINCT FROM (p.tag, p.revision, p.file, p.sha256)
             AND pr.status = 'ready' AND ${history}
           ORDER BY previous.seq DESC
           LIMIT 1
        ) previous_quality ON TRUE
       WHERE current_release.repo = gizlets.repo
         AND current_release.status = 'ready' AND current_release.mirrored
         AND current_release.repository_id IS NOT DISTINCT FROM gizlets.repository_id
         AND p.object IS NOT NULL AND p.sha256 IS NOT NULL AND ${targetFilter} AND ${tierFilter}
         AND ${channel === "stable"
           ? `(gizlets.stable_tag IS NOT NULL AND (current_release.tag = gizlets.stable_tag OR current_release.tag = gizlets.previous_stable_tag OR (current_release.source = 'github' AND ${stableVersionSql("current_release.version")})))`
           : `current_release.tag = gizlets.latest_tag`}
       ORDER BY
         ${channel === "stable"
           ? `CASE WHEN current_release.tag = gizlets.stable_tag THEN 0 WHEN current_release.tag = gizlets.previous_stable_tag THEN 1 ELSE 2 END,
         string_to_array(substring(current_release.version from '^v?([0-9]+(?:[.][0-9]+)*)'), '.')::numeric[] DESC NULLS LAST,
         current_release.published_at DESC,`
           : ""}
         (p.target = ${preferredTarget}) DESC, ${tierOrder}, p.file ASC
       LIMIT 1
    ) quality ON TRUE`;
  const fields = `
    , quality.score AS quality_score
    , quality.grade AS quality_grade
    , quality.pending AS quality_pending
    , COALESCE(quality.factor, 1.0)::double precision AS quality_factor
    , (gizlets.rank_score * COALESCE(quality.factor, 1.0))::double precision AS effective_rank_score`;
  return { join, fields, effectiveRank: QUALITY_RANK_SQL, orderTable: "gizlets" };
}

/** Re-indexing increments revision. Recreating a pruned tag starts at 1 with a new publication time. */
export const ART_REVISION_SQL = `r.revision::text || '.' || (EXTRACT(EPOCH FROM r.published_at) * 1000)::bigint::text`;

/** Read the displayed tag's pin in the same query as its artwork, without a round trip per card. */
export const ART_REVISION_COL = `(SELECT ${ART_REVISION_SQL} FROM releases r
  WHERE r.repo = gizlets.repo AND r.tag = gizlets.latest_tag AND r.status = 'ready') AS art_revision`;

/** Explicit column projection for catalog cards (skips TOASTed `about`, `screenshots`, `controls`, `links`, `search_text`). */
export const SUMMARY_COLS = `
  gizlets.repo, gizlets.owner, gizlets.name_repo, gizlets.repository_id, gizlets.app_id,
  gizlets.name, gizlets.names, gizlets.description, gizlets.descriptions,
  gizlets.kind, gizlets.category, gizlets.tags, gizlets.color, gizlets.license,
  gizlets.icon, gizlets.cover, gizlets.pattern, ${ART_REVISION_COL},
  gizlets.latest_tag, gizlets.stable_tag, gizlets.previous_stable_tag, gizlets.version,
  gizlets.targets, gizlets.tiers, gizlets.downloads,
  gizlets.visibility, gizlets.visibility_reason, gizlets.visibility_locked,
  gizlets.publish, gizlets.web_play, gizlets.requires_local_assets, gizlets.background, gizlets.permissions,
  gizlets.private, gizlets.awesome, gizlets.hero, gizlets.marks, gizlets.rating_count, gizlets.rating_sum, gizlets.score,
  gizlets.like_count, gizlets.comment_count, gizlets.fame_base, gizlets.flame, gizlets.platform,
  gizlets.takedown_kind, gizlets.takedown_reference, gizlets.takedown_claimant, gizlets.takedown_at,
  gizlets.created_at, gizlets.updated_at, gizlets.checked_at, gizlets.rank_score
`.trim();

export function normalizeGizletRow(raw: Record<string, unknown>): GizletRow {
  return {
    ...(raw as unknown as GizletRow),
    repository_id: raw.repository_id == null ? null : Number(raw.repository_id),
    downloads: Number(raw.downloads ?? 0),
    rating_count: Number(raw.rating_count ?? 0),
    rating_sum: Number(raw.rating_sum ?? 0),
    score: Number(raw.score ?? 0),
    like_count: Number(raw.like_count ?? 0),
    comment_count: Number(raw.comment_count ?? 0),
    fame_base: Number(raw.fame_base ?? 0),
    flame: Number(raw.flame ?? 0),
    rank_score: raw.rank_score == null ? undefined : Number(raw.rank_score),
    ...(Object.prototype.hasOwnProperty.call(raw, "quality_score")
      ? {
          quality_score: raw.quality_score == null ? null : Number(raw.quality_score),
          quality_grade: raw.quality_grade == null ? null : String(raw.quality_grade),
          quality_factor: raw.quality_factor == null ? undefined : Number(raw.quality_factor),
          effective_rank_score: raw.effective_rank_score == null ? undefined : Number(raw.effective_rank_score),
          quality_pending: raw.quality_pending == null ? false : asBool(raw.quality_pending as boolean | number),
        }
      : {}),
    visibility_locked: asBool(raw.visibility_locked as boolean | number),
    publish: asBool(raw.publish as boolean | number),
    web_play: asBool(raw.web_play as boolean | number),
    requires_local_assets: asBool(raw.requires_local_assets as boolean | number),
    private: asBool(raw.private as boolean | number),
    awesome: asBool(raw.awesome as boolean | number),
    hero: asBool(raw.hero as boolean | number),
    created_at: toMs(raw.created_at as Date | string | number),
    updated_at: toMs(raw.updated_at as Date | string | number),
    checked_at: toMs(raw.checked_at as Date | string | number),
    takedown_at: toMsOrNull(raw.takedown_at as Date | string | number | null),
    // Default omitted TOAST columns when loaded via SUMMARY_COLS
    links: (raw.links as Record<string, string>) ?? {},
    screenshots: (raw.screenshots as string[]) ?? [],
    about: (raw.about as Record<string, string>) ?? {},
    controls: (raw.controls as Control[]) ?? [],
  };
}

export type ReleaseSource = "github" | "uploaded";

export interface ReleaseRow {
  repo: string;
  tag: string;
  version: string;
  status: "pending" | "mirroring" | "checking" | "scanning" | "quarantined" | "ready" | "failed";
  source?: ReleaseSource;
  revision: number;
  stable_checked_revision?: number | null;
  error: string | null;
  warnings: string[] | string;
  spec_json: GizletToml | string;
  mirrored: boolean | number;
  published_at: number;
  updated_at: number;
  scan: "clean" | "review" | "infected" | null;
  scan_report: Partial<ScanReport> | string | null;
  scan_attempts?: number;
  scan_queued_at?: number | null;
  repository_id: number | null;
  promoted_at?: number | null;
  promoted_by?: string | null;
}

export function normalizeReleaseRow(raw: Record<string, unknown>): ReleaseRow {
  return {
    ...(raw as unknown as ReleaseRow),
    revision: Number(raw.revision ?? 1),
    stable_checked_revision: raw.stable_checked_revision == null ? null : Number(raw.stable_checked_revision),
    repository_id: raw.repository_id == null ? null : Number(raw.repository_id),
    mirrored: asBool(raw.mirrored as boolean | number),
    published_at: toMs(raw.published_at as Date | string | number),
    updated_at: toMs(raw.updated_at as Date | string | number),
    promoted_at: toMsOrNull(raw.promoted_at as Date | string | number | null),
  };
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
  size: number | null;
  sha256: string | null;
  object: string | null;
  revision: number;
  assets_json?: string[] | string;
  split?: number;
}

export function normalizePackageRow(raw: Record<string, unknown>): PackageRow {
  return {
    ...(raw as unknown as PackageRow),
    size: raw.size == null ? null : Number(raw.size),
    revision: Number(raw.revision ?? 1),
    split: raw.split == null ? 0 : Number(raw.split),
  };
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
  download?: boolean | number;
  required?: boolean | number;
  generic?: boolean | number;
  title?: string | null;
  titles_json?: Record<string, string> | string | null;
  detect_json?: DetectRule[] | string | null;
}

export function normalizeReleaseAssetRow(raw: Record<string, unknown>): ReleaseAssetRow {
  return {
    ...(raw as unknown as ReleaseAssetRow),
    revision: Number(raw.revision ?? 1),
    size: raw.size == null ? null : Number(raw.size),
    download: raw.download == null ? true : asBool(raw.download as boolean | number),
    required: raw.required == null ? true : asBool(raw.required as boolean | number),
    generic: raw.generic == null ? false : asBool(raw.generic as boolean | number),
  };
}

export interface PackageAssetJson {
  name: string;
  title?: string;
  titles?: Record<string, string>;
  kind: AssetKind;
  mount: string;
  download: boolean;
  required: boolean;
  generic?: boolean;
  detect?: DetectRule[];
  file?: string;
  size?: number | null;
  sha256?: string | null;
  url?: string | null;
}

export const parse = <T>(s: unknown, fallback: T): T => asJson<T>(s, fallback);

function releaseFileUrl(base: string, repo: string, tag: string, file: string): string {
  return `${base}/${repo}/${encodeURIComponent(tag)}/${file.split("/").map(encodeURIComponent).join("/")}`;
}

/** Packages, asset packs, Markdown and publishing links stay on the site's download route. */
export function dlUrl(env: Env, repo: string, tag: string, file: string): string {
  return releaseFileUrl(env.DL_ORIGIN, repo, tag, file);
}

type ArtSource = Pick<GizletRow, "private" | "publish" | "visibility">;

export function publicStoreArt(g: ArtSource): boolean {
  return !g.private && !!g.publish && (g.visibility === "listed" || g.visibility === "published");
}

/** Originals and resized artwork share a path on the site and the mirror's CDN. */
export function storeArtUrl(env: Env, g: ArtSource & Pick<GizletRow, "repo" | "art_revision">, tag: string, file: string): string {
  if (!env.STORE_ART_ORIGIN || !publicStoreArt(g) || !g.art_revision) return dlUrl(env, g.repo, tag, file);
  return `${releaseFileUrl(env.STORE_ART_ORIGIN, g.repo, tag, file)}?rev=${g.art_revision}`;
}

/** A gizlet's flame: its Fame over every season, with the downloads counted before seasons (src/fame.ts). */
export const fame = (g: Pick<GizletRow, "flame">) => g.flame;

type ListingRow = Pick<GizletRow, "repo" | "app_id" | "version" | "kind" | "category" | "tags">;

export function rowClassification(row: ListingRow) {
  return storedClassification(
    { id: row.app_id, version: row.version, kind: row.kind, category: row.category, tags: parse<string[]>(row.tags, []) },
    row.repo,
  );
}

/** Canonical tags for a picked package release (used by `/install` and `/updates`). */
export function installTags(row: ListingRow, pkgKind: Kind, spec: Pick<GizletToml, "tags"> | null): string[] {
  if (pkgKind === "runtime") return [];
  return spec ? spec.tags : rowClassification(row).tags;
}

/** The fields consumed by Gizlet OS's Store cards, offline search and detail previews. */
export function launcherSummary(env: Env, g: GizletRow) {
  const { category, tags } = rowClassification(g);
  return {
    repo: g.repo,
    id: g.app_id,
    name: g.name,
    names: parse<Record<string, string>>(g.names, {}),
    description: g.description,
    descriptions: parse<Record<string, string>>(g.descriptions, {}),
    kind: g.kind,
    category: g.kind === "app" ? category : null,
    platform: g.kind === "app" ? ((g.platform as GamePlatform | null) ?? "native") : null,
    requires_local_assets: asBool(g.requires_local_assets),
    awesome: asBool(g.awesome),
    hero: asBool(g.hero),
    tags,
    color: g.color,
    license: g.license,
    device_icon_url: g.icon && g.latest_tag ? storeArtUrl(env, g, g.latest_tag, `${DEVICE_DIR}/icon.png`) : null,
    device_cover_url: g.cover && g.latest_tag ? storeArtUrl(env, g, g.latest_tag, `${DEVICE_DIR}/cover.png`) : null,
    version: g.version,
    created_at: new Date(g.created_at).toISOString(),
    updated_at: new Date(g.updated_at).toISOString(),
    permissions: parse<string[]>(g.permissions, []),
    downloads: g.downloads,
    marks: parse<string[]>(g.marks, []),
    rating: { average: ratingAverage(g.rating_count, g.rating_sum), count: g.rating_count },
    likes: g.like_count,
    comments: g.comment_count,
    fame: fame(g),
    visibility: shownVisibility(g),
    share_url: isWebHidden(g.visibility) ? null : `${env.SITE_ORIGIN}${pagePath(g.repo)}`,
    ...(Object.prototype.hasOwnProperty.call(g, "quality_score")
      ? {
          quality: {
            score: g.quality_score,
            status: g.quality_pending || g.quality_score == null ? "pending" : "complete",
            ...(g.quality_grade ? { grade: g.quality_grade } : {}),
          },
          quality_factor: g.quality_factor ?? 1,
          base_rank_score: g.rank_score ?? null,
          effective_rank_score: g.effective_rank_score ?? g.rank_score ?? null,
        }
      : {}),
  };
}

export function summary(env: Env, g: GizletRow) {
  const targets = parse<string[]>(g.targets, []);
  const isPrivate = asBool(g.private);
  const isWebPlay = asBool(g.web_play);
  return {
    ...launcherSummary(env, g),
    owner: g.owner,
    curated: g.visibility === "listed",
    icon_url: g.icon && g.latest_tag ? storeArtUrl(env, g, g.latest_tag, g.icon) : null,
    cover_url: g.cover && g.latest_tag ? storeArtUrl(env, g, g.latest_tag, g.cover) : null,
    pattern_url: g.pattern && g.latest_tag ? storeArtUrl(env, g, g.latest_tag, g.pattern) : null,
    play_url:
      !isWebHidden(g.visibility) && !isPrivate && g.latest_tag && isWebPlay
        ? targets.includes(WEB_TARGET)
          ? `/play/${g.repo}`
          : isHostedKey(g.repo)
            ? null
            : `https://${g.owner.toLowerCase()}.github.io/${encodeURIComponent(g.name_repo)}/`
        : null,
    tag: g.latest_tag,
    ...(env.STORE_ART_ORIGIN && publicStoreArt(g) && g.art_revision ? { art_revision: g.art_revision } : {}),
    targets,
    tiers: parse<string[]>(g.tiers, []),
    background: parse<string[]>(g.background, []),
    score: g.score,
    private: isPrivate,
    publish: asBool(g.publish),
    api_url: `${env.SITE_ORIGIN}/api/v1/gizlets/${g.repo}`,
    hosted: isHostedKey(g.repo),
  };
}

export function packageUrl(env: Env, p: Pick<PackageRow, "repo" | "tag" | "file"> & { sha256: string }): string {
  return `${dlUrl(env, p.repo, p.tag, p.file)}?sha256=${p.sha256}`;
}

export function assetDownloadUrl(env: Env, a: Pick<ReleaseAssetRow, "repo" | "tag" | "file"> & { sha256: string }): string {
  return `${dlUrl(env, a.repo, a.tag, a.file)}?sha256=${a.sha256}`;
}

export function packageSpecOf(
  specJson: GizletToml | string | null | undefined,
  repo: string,
  file: string,
  target: string,
  tier: Tier,
): PackageSpec | undefined {
  if (!specJson) return undefined;
  try {
    const spec = storedSpec(specJson, repo);
    return spec.packages.find((p) => p.file === file) ?? spec.packages.find((p) => p.target === target && p.tier === tier);
  } catch {
    return undefined;
  }
}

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
        const download = a.download === undefined ? true : asBool(a.download);
        const required = a.required === undefined ? true : asBool(a.required);
        const generic = a.generic === undefined ? false : asBool(a.generic);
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
          ...(generic ? { generic: true } : {}),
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

export async function getGizlet(env: Env, repo: string, exec?: PgExecutor): Promise<GizletRow | null> {
  const row = await queryOne(exec ?? pgWrite(env), `SELECT *${env.STORE_ART_ORIGIN ? `, ${ART_REVISION_COL}` : ""} FROM gizlets WHERE repo = $1`, [repo]);
  return row ? normalizeGizletRow(row) : null;
}

export async function getGizletRead(env: Env, repo: string): Promise<GizletRow | null> {
  return getGizlet(env, repo, pgRead(env));
}

export async function getPackages(env: Env, repo: string, tag: string, exec?: PgExecutor): Promise<PackageRow[]> {
  const rows = await queryAll(exec ?? pgRead(env), "SELECT * FROM packages WHERE repo = $1 AND tag = $2 ORDER BY tier, target", [repo, tag]);
  return rows.map(normalizePackageRow);
}

export async function getReleaseAssets(env: Env, repo: string, tag: string, revision?: number, exec?: PgExecutor): Promise<ReleaseAssetRow[]> {
  const db = exec ?? pgRead(env);
  if (revision !== undefined) {
    const rows = await queryAll(db, "SELECT * FROM release_assets WHERE repo = $1 AND tag = $2 AND revision = $3 ORDER BY name", [
      repo,
      tag,
      revision,
    ]);
    return rows.map(normalizeReleaseAssetRow);
  }
  const rows = await queryAll(
    db,
    `SELECT a.* FROM release_assets a
       JOIN releases r ON r.repo = a.repo AND r.tag = a.tag AND r.revision = a.revision
      WHERE a.repo = $1 AND a.tag = $2
      ORDER BY a.name`,
    [repo, tag],
  );
  return rows.map(normalizeReleaseAssetRow);
}

export async function gizletDetail(env: Env, g: GizletRow) {
  const hosted = isHostedKey(g.repo);
  const db = pgRead(env);
  const [packages, releaseAssets, latestRel, channels, bound, pendingDl] = await Promise.all([
    g.latest_tag ? getPackages(env, g.repo, g.latest_tag, db) : [],
    g.latest_tag ? getReleaseAssets(env, g.repo, g.latest_tag, undefined, db) : [],
    g.latest_tag ? queryOne<{ spec_json: GizletToml }>(db, "SELECT spec_json FROM releases WHERE repo = $1 AND tag = $2", [g.repo, g.latest_tag]) : null,
    releaseChannels(env, [g.repo]),
    hosted ? queryOne<{ github_repo: string | null }>(db, "SELECT github_repo FROM hosted_gizlets WHERE repo = $1", [g.repo]) : null,
    queryOne<{ delta: number }>(db, "SELECT COALESCE(SUM(delta), 0)::bigint AS delta FROM download_counters WHERE repo = $1", [g.repo]),
  ]);
  const withLiveDownloads = pendingDl?.delta ? { ...g, downloads: g.downloads + Number(pendingDl.delta) } : g;
  const shots = parse<string[]>(g.screenshots, []);
  const tag = g.latest_tag;
  const isPrivate = asBool(g.private);
  return {
    ...summary(env, withLiveDownloads),
    owner: g.owner,
    github_url: hosted
      ? bound?.github_repo
        ? `https://github.com/${bound.github_repo}`
        : null
      : `https://github.com/${g.owner}/${g.name_repo}`,
    screenshots: tag ? shots.map((s) => storeArtUrl(env, g, tag, s)) : [],
    device_screenshots: tag ? shots.map((_, i) => storeArtUrl(env, g, tag, `${DEVICE_DIR}/screenshot-${i + 1}.png`)) : [],
    about_urls: tag
      ? Object.fromEntries(Object.entries(parse<Record<string, string>>(g.about, {})).map(([k, f]) => [k, dlUrl(env, g.repo, tag, f)]))
      : {},
    controls: parse<Control[]>(g.controls, []),
    links: parse<Record<string, string>>(g.links, {}),
    readme_url: tag && !isPrivate && !hosted ? `${env.GITHUB_RAW}/${g.owner}/${g.name_repo}/${tag}/README.md` : null,
    packages: packages.map((p) => packageJson(env, p, packageSpecOf(latestRel?.spec_json, g.repo, p.file, p.target, p.tier), releaseAssets)),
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
    mirrored: asBool(r.mirrored),
    scan: r.scan ? { result: r.scan, ...parse<Partial<ScanReport>>(r.scan_report, {}) } : null,
    published_at: new Date(r.published_at).toISOString(),
    packages: pkgs.map((p) => packageJson(env, p, packageSpecOf(r.spec_json, r.repo, p.file, p.target, p.tier), releaseAssets)),
  };
}

export interface ChannelRelease {
  version: string;
  tag: string;
  published_at: string;
}
export interface Channels {
  stable: ChannelRelease | null;
  dev: ChannelRelease | null;
}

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

export async function releaseChannels(env: Env, repos: readonly string[]): Promise<Map<string, Channels>> {
  if (!repos.length) return new Map();
  const unique = [...new Set(repos)];
  const db = pgRead(env);
  const [gizlets, rels] = await Promise.all([
    queryAll<{ repo: string; stable_tag: string | null }>(db, "SELECT repo, stable_tag FROM gizlets WHERE repo = ANY($1::text[])", [unique]),
    queryAll<{ repo: string; tag: string; version: string; published_at: Date }>(
      db,
      "SELECT repo, tag, version, published_at FROM releases WHERE status = 'ready' AND repo = ANY($1::text[])",
      [unique],
    ),
  ]);
  const stableOf = new Map(gizlets.map((g) => [g.repo, g.stable_tag]));
  const normalized = rels.map((r) => ({ ...r, published_at: toMs(r.published_at) }));
  return new Map(repos.map((repo) => [repo, channelsOf(normalized.filter((r) => r.repo === repo), stableOf.get(repo) ?? null)]));
}

export async function channelState(env: Env, repo: string, channel: Channel): Promise<{ ready: boolean; pending: boolean }> {
  const db = pgRead(env);
  const [g, results] = await Promise.all([
    queryOne<{ stable_tag: string | null }>(db, "SELECT stable_tag FROM gizlets WHERE repo = $1", [repo]),
    queryAll<Pick<ReleaseRow, "tag" | "version" | "status" | "source">>(
      db,
      "SELECT tag, version, status, source FROM releases WHERE repo = $1 AND status <> 'failed'",
      [repo],
    ),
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
  const db = pgRead(env);
  const [results, pkgs, assets] = await Promise.all([
    queryAll(db, "SELECT * FROM releases WHERE repo = $1 ORDER BY published_at DESC LIMIT $2", [repo, limit]),
    queryAll(db, "SELECT * FROM packages WHERE repo = $1", [repo]),
    queryAll(db, "SELECT * FROM release_assets WHERE repo = $1", [repo]),
  ]);
  const normRels = results.map(normalizeReleaseRow);
  const normPkgs = pkgs.map(normalizePackageRow);
  const normAssets = assets.map(normalizeReleaseAssetRow);
  return normRels.map((r) =>
    releaseJson(
      env,
      r,
      normPkgs.filter((p) => p.tag === r.tag && p.revision === r.revision),
      normAssets.filter((a) => a.tag === r.tag && a.revision === r.revision),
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
  spec_json: GizletToml | string;
  stable_tag: string | null;
  previous_stable_tag: string | null;
};

function normalizeCandidate(raw: Record<string, unknown>): InstallCandidate {
  return {
    ...normalizePackageRow(raw),
    size: Number(raw.size),
    sha256: String(raw.sha256),
    version: String(raw.version),
    published_at: toMs(raw.published_at as Date | string | number),
    source: (raw.source as ReleaseSource) ?? "github",
    kind: (raw.kind as Kind) ?? "app",
    app_id: String(raw.app_id),
    repository_id: raw.repository_id == null ? null : Number(raw.repository_id),
    spec_json: raw.spec_json as GizletToml,
    stable_tag: (raw.stable_tag as string | null) ?? null,
    previous_stable_tag: (raw.previous_stable_tag as string | null) ?? null,
  };
}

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

export async function pickInstall(
  env: Env,
  repo: string,
  target: string,
  tier: Tier,
  { repositoryId, channel = "stable" }: { repositoryId?: number; channel?: Channel } = {},
) {
  const stableClause =
    channel === "stable"
      ? `AND g.stable_tag IS NOT NULL AND (r.tag = g.stable_tag OR r.tag = g.previous_stable_tag OR (r.source = 'github' AND ${stableVersionSql("r.version")}))`
      : "";
  const rows = await queryAll(
    pgRead(env),
    `SELECT p.*, r.version AS version, r.published_at AS published_at, r.source AS source,
            COALESCE(r.spec_json->>'kind', 'app') AS kind,
            r.spec_json->>'id' AS app_id, r.repository_id AS repository_id, r.spec_json AS spec_json,
            g.stable_tag AS stable_tag, g.previous_stable_tag AS previous_stable_tag
       FROM packages p
       JOIN releases r ON r.repo = p.repo AND r.tag = p.tag AND r.revision = p.revision
       JOIN gizlets g ON g.repo = p.repo
      WHERE p.repo = $1 AND p.target = $2 AND r.status = 'ready' AND p.sha256 IS NOT NULL
        ${stableClause}
        AND r.repository_id IS NOT DISTINCT FROM g.repository_id
        AND ($3::bigint IS NULL OR r.repository_id = $3::bigint)`,
    [repo, target, repositoryId ?? null],
  );
  return selectInstallCandidate(rows.map(normalizeCandidate), tier, { repositoryId, channel });
}

export interface ReleaseAssetTarget {
  repo: string;
  tag: string;
  revision: number;
}

export const releaseAssetKey = (repo: string, tag: string, revision: number) => `${repo}\0${tag}\0${revision}`;

export async function fetchGizletsBatch(env: Env, repos: readonly string[]): Promise<GizletRow[]> {
  const unique = [...new Set(repos)];
  if (!unique.length) return [];
  const rows = await queryAll(pgRead(env), `SELECT *, ${ART_REVISION_COL} FROM gizlets WHERE repo = ANY($1::text[])`, [unique]);
  return rows.map(normalizeGizletRow);
}

export async function fetchInstallCandidatesBatch(
  env: Env,
  repos: readonly string[],
  target: string,
  tier: Tier,
): Promise<InstallCandidate[]> {
  const unique = [...new Set(repos)];
  if (!unique.length) return [];
  const rows = await queryAll(
    pgRead(env),
    `SELECT p.*, r.version AS version, r.published_at AS published_at, r.source AS source,
            COALESCE(r.spec_json->>'kind', 'app') AS kind,
            r.spec_json->>'id' AS app_id, r.repository_id AS repository_id, r.spec_json AS spec_json,
            g.stable_tag AS stable_tag, g.previous_stable_tag AS previous_stable_tag
       FROM gizlets g
       JOIN releases r ON r.repo = g.repo AND r.status = 'ready' AND r.repository_id IS NOT DISTINCT FROM g.repository_id
       JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision
      WHERE g.repo = ANY($1::text[])
        AND ${notBlocked("g")}
        AND p.target = $2
        AND ($3 = 'full' OR p.tier = 'lite')
        AND p.sha256 IS NOT NULL`,
    [unique, target, tier],
  );
  return rows.map(normalizeCandidate);
}

export async function fetchStableReadyReposBatch(env: Env, repos: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(repos)];
  if (!unique.length) return new Set();
  const rows = await queryAll<{ repo: string }>(
    pgRead(env),
    `SELECT g.repo
       FROM gizlets g
       JOIN releases r ON r.repo = g.repo AND r.tag = g.stable_tag AND r.status = 'ready'
      WHERE g.repo = ANY($1::text[]) AND g.stable_tag IS NOT NULL`,
    [unique],
  );
  return new Set(rows.map((r) => r.repo));
}

export async function fetchReleaseAssetsBatch(env: Env, targets: readonly ReleaseAssetTarget[]): Promise<ReleaseAssetRow[]> {
  const seen = new Set<string>();
  const unique: ReleaseAssetTarget[] = [];
  for (const t of targets) {
    const key = releaseAssetKey(t.repo, t.tag, t.revision);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ repo: t.repo, tag: t.tag, revision: t.revision });
  }
  if (!unique.length) return [];
  const rows = await queryAll(
    pgRead(env),
    `SELECT a.*
       FROM jsonb_to_recordset($1::jsonb) AS q(repo text, tag text, revision integer)
       JOIN release_assets a ON a.repo = q.repo AND a.tag = q.tag AND a.revision = q.revision
      ORDER BY a.repo, a.tag, a.revision, a.name`,
    [JSON.stringify(unique)],
  );
  return rows.map(normalizeReleaseAssetRow);
}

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
  const [gRows, pRows] = await Promise.all([
    fetchGizletsBatch(env, unique),
    fetchInstallCandidatesBatch(env, unique, target, tier),
  ]);
  for (const row of gRows) gizlets.set(row.repo, row);
  for (const row of pRows) {
    const list = candidates.get(row.repo);
    if (list) list.push(row);
    else candidates.set(row.repo, [row]);
  }
  return { gizlets, candidates };
}

export interface ListQuery extends DeviceFilter {
  q?: string;
  category?: string;
  platform?: GamePlatform;
  owner?: string;
  mark?: string;
  awesome?: boolean;
  requiresLocalAssets?: boolean;
  /** The Explore gallery uses the displayed release's screenshot count for the back of a box. */
  galleryArt?: boolean;
  /** Batch lookup for saved cards. The same scope and eligibility filters still apply. */
  repos?: readonly string[];
  device?: BrowseDevice;
  hero?: boolean;
  genres?: readonly Genre[];
  /** Leaves out gizlets in any of these genres (Explore's Apps leave out launchers, which have their own category). */
  excludeGenres?: readonly Genre[];
  sort?: ListSort;
  scope?: "device" | "web" | "developer";
  channel?: Channel;
  host?: "github.com" | "gizlet.io";
  ownerUserId?: string;
  limit: number;
  offset?: number;
  /** Opaque base64url keyset cursor (preferred for O(log N) deep pagination). */
  cursor?: string | null;
}

export const listChannel = (channel: Channel | null): Channel => channel ?? "stable";

export type ListSort = "default" | "quality" | "fame" | "newest" | "updated" | "score" | "rating" | "downloads" | "likes" | "comments";
export const LIST_SORTS: readonly ListSort[] = ["default", "quality", "fame", "newest", "updated", "score", "rating", "downloads", "likes", "comments"];

export const DEFAULT_RANK_WEIGHTS = {
  fameMax: 100,
  fameK: 200,
  newMax: 30,
  newHalfLifeDays: 7,
  updateMax: 8,
  updateHalfLifeDays: 3,
} as const;

const MS_PER_DAY = 86_400_000;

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

/** Indexed Postgres `ORDER BY` clause for `sort=default` using precomputed `rank_score`. */
export function defaultOrderSql(table: string, _nowParam?: string): string {
  return `${table}.rank_score DESC, ${table}.flame DESC, ${table}.updated_at DESC, ${table}.repo ASC`;
}

/** Query-time fallback rank expression. Materialized profiles supply their indexed expression explicitly. */
const QUALITY_RANK_SQL = "gizlets.rank_score * COALESCE(quality.factor, 1.0)";

function qualityDefaultOrderSql(effectiveRank = QUALITY_RANK_SQL, orderTable = "gizlets"): string {
  return `${effectiveRank} DESC, ${orderTable}.flame DESC, ${orderTable}.updated_at DESC, ${orderTable}.repo ASC`;
}

function qualityOrderSql(effectiveRank = QUALITY_RANK_SQL, orderTable = "gizlets"): string {
  // -1 keeps every unscored package after completed scores, including a valid score of 0.
  return `COALESCE(quality.score, -1) DESC, ${effectiveRank} DESC, ${orderTable}.flame DESC, ${orderTable}.updated_at DESC, ${orderTable}.repo ASC`;
}

const ORDER: Record<Exclude<ListSort, "default" | "quality">, string> = {
  fame: "gizlets.flame DESC, gizlets.updated_at DESC, gizlets.repo ASC",
  newest: "gizlets.created_at DESC, gizlets.repo ASC",
  updated: "gizlets.updated_at DESC, gizlets.repo ASC",
  score: "gizlets.score DESC, gizlets.updated_at DESC, gizlets.repo ASC",
  rating:
    "(gizlets.rating_count > 0) DESC, (gizlets.rating_sum::double precision / GREATEST(gizlets.rating_count, 1)) DESC, gizlets.rating_count DESC, gizlets.updated_at DESC, gizlets.repo ASC",
  downloads: "gizlets.downloads DESC, gizlets.updated_at DESC, gizlets.repo ASC",
  likes: "gizlets.like_count DESC, gizlets.comment_count DESC, gizlets.updated_at DESC, gizlets.repo ASC",
  comments: "gizlets.comment_count DESC, gizlets.like_count DESC, gizlets.updated_at DESC, gizlets.repo ASC",
};

const readyRelease = (table: string, channel?: Channel) =>
  channel === "stable"
    ? `${table}.stable_tag IS NOT NULL AND EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${table}.repo AND lr.tag = ${table}.stable_tag AND lr.status = 'ready')`
    : `EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${table}.repo AND lr.tag = ${table}.latest_tag AND lr.status = 'ready')`;

export const publicListed = (table: string, channel?: Channel) =>
  channel === "stable" ? `${table}.discover_store` : `${table}.discover_store_dev`;

export const webListed = (g: string, channel?: Channel) =>
  channel === "stable" ? `${g}.discover_web_stable` : `${g}.discover_web`;

const developerListed = (g: string, channel?: Channel) =>
  `${webVisible(g)} AND ${g}.publish AND ${g}.kind <> 'runtime' AND NOT ${g}.private AND ${g}.latest_tag IS NOT NULL AND ${readyRelease(g, channel)}`;

const SCOPES = { device: publicListed, web: webListed, developer: developerListed };

function searchCondition(q: string, bind: (v: unknown) => string): string {
  const p = bind(`%${q.toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
  return `gizlets.search_text LIKE ${p} ESCAPE '\\'`;
}

export interface DeviceFilter {
  kind?: Kind;
  target?: string;
  /** A second supported target. Match either before ordering, pagination and counts. */
  compat?: string;
  tier?: string;
  hosted?: boolean;
  maxSplit?: SplitLevel;
}

function capabilityTokens(f: DeviceFilter, channel?: Channel): string[] | null {
  if (!f.target && f.tier !== "lite" && f.maxSplit === undefined) return null;
  const prefix = channel === "dev" ? "d" : channel === "stable" ? "s" : "l";
  const targets = f.target && f.compat ? [f.target, f.compat] : [f.target ?? "*"];
  const tiers = f.tier === "lite" ? ["lite"] : ["lite", "full"];
  const maxSplit = f.maxSplit ?? 2;
  const splits = ([0, 1, 2] as const).filter((s) => s <= maxSplit);
  const tokens: string[] = [];
  for (const target of targets) {
    for (const tier of tiers) {
      for (const split of splits) tokens.push(`${prefix}:${target}:${tier}:${split}`);
    }
  }
  return tokens;
}

function deviceConditions(g: string, f: DeviceFilter, bind: (v: unknown) => string, channel?: Channel): string[] {
  const where: string[] = [];
  if (f.hosted === false) where.push(`${g}.repo NOT LIKE 'gizlet.io/%'`);
  if (f.kind) where.push(`${g}.kind = ${bind(f.kind)}`);
  const tokens = capabilityTokens(f, channel);
  if (tokens) {
    if (channel === "stable" && f.target) {
      const tier = f.tier === "lite" ? "p.tier = 'lite'" : "p.tier IN ('lite', 'full')";
      const split = f.maxSplit === undefined ? "" : `AND p.split <= ${bind(f.maxSplit)}`;
      const target = f.compat ? `p.target IN (${bind(f.target)}, ${bind(f.compat)})` : `p.target = ${bind(f.target)}`;
      where.push(`EXISTS (
        SELECT 1
          FROM packages p
          JOIN releases r ON r.repo = p.repo AND r.tag = p.tag AND r.revision = p.revision
         WHERE p.repo = ${g}.repo AND ${target} AND ${tier}
           AND p.sha256 IS NOT NULL AND r.status = 'ready'
           AND r.repository_id IS NOT DISTINCT FROM ${g}.repository_id
           AND ${g}.stable_tag IS NOT NULL
           AND (r.tag = ${g}.stable_tag OR r.tag = ${g}.previous_stable_tag
             OR (r.source = 'github' AND ${stableVersionSql("r.version")}))
           ${split}
      )`);
    } else {
      where.push(`${g}.install_matrix && ${bind(tokens)}::text[]`);
    }
  }
  return where;
}

// --- Opaque Keyset Cursors (O(log N) deep pagination, backward compatible with small integer offsets) ---

interface KeysetPayload {
  v: 1;
  s: ListSort;
  k: (number | string)[];
}

function toBase64Url(str: string): string {
  return Buffer.from(str, "utf8").toString("base64url");
}

function fromBase64Url(b64: string): string | null {
  try {
    return Buffer.from(b64, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

export function encodeListCursor(sort: ListSort, last: GizletRow, _nextOffset: number): string {
  let k: (number | string)[];
  switch (sort) {
    case "default":
      k = [last.effective_rank_score ?? last.rank_score ?? defaultScore(last.flame, last.created_at, last.updated_at, Date.now()), last.flame, last.updated_at, last.repo];
      break;
    case "quality":
      k = [last.quality_score ?? -1, last.effective_rank_score ?? last.rank_score ?? defaultScore(last.flame, last.created_at, last.updated_at, Date.now()), last.flame, last.updated_at, last.repo];
      break;
    case "fame":
      k = [last.flame, last.updated_at, last.repo];
      break;
    case "newest":
      k = [last.created_at, last.repo];
      break;
    case "updated":
      k = [last.updated_at, last.repo];
      break;
    case "score":
      k = [last.score, last.updated_at, last.repo];
      break;
    case "rating":
      k = [last.rating_sum, last.rating_count, last.updated_at, last.repo];
      break;
    case "downloads":
      k = [last.downloads, last.updated_at, last.repo];
      break;
    case "likes":
      k = [last.like_count, last.comment_count, last.updated_at, last.repo];
      break;
    case "comments":
      k = [last.comment_count, last.like_count, last.updated_at, last.repo];
      break;
  }
  return toBase64Url(JSON.stringify({ v: 1, s: sort, k } satisfies KeysetPayload));
}

function decodeKeyset(cursor: string | null | undefined, sort: ListSort): KeysetPayload | null {
  if (!cursor || /^\d+$/.test(cursor)) return null;
  const text = fromBase64Url(cursor);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Partial<KeysetPayload>;
    if (parsed.v !== 1 || parsed.s !== sort || !Array.isArray(parsed.k)) return null;
    return parsed as KeysetPayload;
  } catch {
    return null;
  }
}

function keysetWhere(
  sort: ListSort,
  payload: KeysetPayload,
  bind: (v: unknown) => string,
  qualityEnabled = false,
  qualityRankExpression = QUALITY_RANK_SQL,
  qualityOrderTable = "gizlets",
): string | null {
  const k = payload.k;
  const ts = (v: unknown) => new Date(Number(v));
  const effectiveRank = qualityEnabled ? qualityRankExpression : "gizlets.rank_score";
  const tieTable = qualityEnabled ? qualityOrderTable : "gizlets";
  switch (sort) {
    case "default": {
      if (k.length !== 4) return null;
      const [r, f, u, repo] = [bind(Number(k[0])), bind(Number(k[1])), bind(ts(k[2])), bind(String(k[3]))];
      return `(((${effectiveRank}, ${tieTable}.flame, ${tieTable}.updated_at) <= (${r}, ${f}, ${u})) AND ((${effectiveRank}, ${tieTable}.flame, ${tieTable}.updated_at) < (${r}, ${f}, ${u}) OR ${tieTable}.repo > ${repo}))`;
    }
    case "quality": {
      if (k.length !== 5) return null;
      if (!qualityEnabled) {
        const [r, f, u, repo] = [bind(Number(k[1])), bind(Number(k[2])), bind(ts(k[3])), bind(String(k[4]))];
        return `((gizlets.rank_score, gizlets.flame, gizlets.updated_at) <= (${r}, ${f}, ${u}) AND ((gizlets.rank_score, gizlets.flame, gizlets.updated_at) < (${r}, ${f}, ${u}) OR gizlets.repo > ${repo}))`;
      }
      const [q, r, f, u, repo] = [bind(Number(k[0])), bind(Number(k[1])), bind(Number(k[2])), bind(ts(k[3])), bind(String(k[4]))];
      const qualityScore = "COALESCE(quality.score, -1)";
      return `(((${qualityScore}, ${effectiveRank}, ${tieTable}.flame, ${tieTable}.updated_at) <= (${q}, ${r}, ${f}, ${u})) AND ((${qualityScore}, ${effectiveRank}, ${tieTable}.flame, ${tieTable}.updated_at) < (${q}, ${r}, ${f}, ${u}) OR ${tieTable}.repo > ${repo}))`;
    }
    case "fame": {
      if (k.length !== 3) return null;
      const [f, u, repo] = [bind(Number(k[0])), bind(ts(k[1])), bind(String(k[2]))];
      return `((gizlets.flame, gizlets.updated_at) <= (${f}, ${u}) AND ((gizlets.flame, gizlets.updated_at) < (${f}, ${u}) OR gizlets.repo > ${repo}))`;
    }
    case "newest": {
      if (k.length !== 2 || typeof k[1] !== "string") return null;
      const created = ts(k[0]);
      if (Number.isNaN(created.getTime())) return null;
      const [c, repo] = [bind(created), bind(k[1])];
      return `(gizlets.created_at <= ${c} AND (gizlets.created_at < ${c} OR gizlets.repo > ${repo}))`;
    }
    case "updated": {
      if (k.length !== 2) return null;
      const [u, repo] = [bind(ts(k[0])), bind(String(k[1]))];
      return `(gizlets.updated_at <= ${u} AND (gizlets.updated_at < ${u} OR gizlets.repo > ${repo}))`;
    }
    case "score": {
      if (k.length !== 3) return null;
      const [s, u, repo] = [bind(Number(k[0])), bind(ts(k[1])), bind(String(k[2]))];
      return `((gizlets.score, gizlets.updated_at) <= (${s}, ${u}) AND ((gizlets.score, gizlets.updated_at) < (${s}, ${u}) OR gizlets.repo > ${repo}))`;
    }
    case "rating": {
      if (k.length !== 4 || typeof k[3] !== "string") return null;
      const sum = Number(k[0]);
      const count = Number(k[1]);
      const updated = ts(k[2]);
      if (
        !Number.isInteger(sum) ||
        sum < 0 ||
        sum > 0x7fffffff ||
        !Number.isInteger(count) ||
        count < 0 ||
        count > 0x7fffffff ||
        Number.isNaN(updated.getTime())
      ) {
        return null;
      }
      const [s, c, u, repo] = [bind(sum), bind(count), bind(updated), bind(k[3])];
      const avgExpr = `gizlets.rating_sum::double precision / GREATEST(gizlets.rating_count, 1)`;
      const avgCur = `${s}::double precision / GREATEST(${c}::integer, 1)`;
      return `((gizlets.rating_count > 0, (${avgExpr}), gizlets.rating_count, gizlets.updated_at) <= (${c}::integer > 0, (${avgCur}), ${c}::integer, ${u}) AND ((gizlets.rating_count > 0, (${avgExpr}), gizlets.rating_count, gizlets.updated_at) < (${c}::integer > 0, (${avgCur}), ${c}::integer, ${u}) OR gizlets.repo > ${repo}))`;
    }
    case "downloads": {
      if (k.length !== 3) return null;
      const [d, u, repo] = [bind(Number(k[0])), bind(ts(k[1])), bind(String(k[2]))];
      return `((gizlets.downloads, gizlets.updated_at) <= (${d}, ${u}) AND ((gizlets.downloads, gizlets.updated_at) < (${d}, ${u}) OR gizlets.repo > ${repo}))`;
    }
    case "likes": {
      if (k.length !== 4) return null;
      const [l, c, u, repo] = [bind(Number(k[0])), bind(Number(k[1])), bind(ts(k[2])), bind(String(k[3]))];
      return `((gizlets.like_count, gizlets.comment_count, gizlets.updated_at) <= (${l}, ${c}, ${u}) AND ((gizlets.like_count, gizlets.comment_count, gizlets.updated_at) < (${l}, ${c}, ${u}) OR gizlets.repo > ${repo}))`;
    }
    case "comments": {
      if (k.length !== 4) return null;
      const [c, l, u, repo] = [bind(Number(k[0])), bind(Number(k[1])), bind(ts(k[2])), bind(String(k[3]))];
      return `((gizlets.comment_count, gizlets.like_count, gizlets.updated_at) <= (${c}, ${l}, ${u}) AND ((gizlets.comment_count, gizlets.like_count, gizlets.updated_at) < (${c}, ${l}, ${u}) OR gizlets.repo > ${repo}))`;
    }
    default:
      return null;
  }
}

export function parseCursorOffset(cursor: string | null | undefined): number {
  if (!cursor || !/^\d+$/.test(cursor)) return 0;
  return Math.min(Math.max(Number.parseInt(cursor, 10) || 0, 0), 2000);
}

export const BROWSE_DEVICES = ["handheld", "web", "macos", "windows"] as const;
export type BrowseDevice = (typeof BROWSE_DEVICES)[number];

/** Build targets and emulator families are independent. Match the displayed release's targets. */
function deviceTarget(device: BrowseDevice) {
  switch (device) {
    case "web": return `gizlets.web_play AND NOT gizlets.private AND (gizlets.repo NOT LIKE 'gizlet.io/%' OR '${WEB_TARGET}' = ANY(gizlets.targets))`;
    case "handheld": return "'aarch64-unknown-linux-gnu' = ANY(gizlets.targets)";
    case "macos": return "EXISTS (SELECT 1 FROM unnest(gizlets.targets) AS t(target) WHERE t.target LIKE '%-apple-darwin')";
    case "windows": return "EXISTS (SELECT 1 FROM unnest(gizlets.targets) AS t(target) WHERE t.target LIKE '%-windows-%')";
  }
}

/** Search: listed gizlets, or with `scope` `web` what Explore shows. */
export async function listGizlets(env: Env, query: ListQuery): Promise<GizletRow[]> {
  const where = [SCOPES[query.scope ?? "device"]("gizlets", query.channel)];
  const { params, bind } = sqlBinder();
  const sort = query.sort ?? "default";
  const quality = qualityRankEnabled(env) && (sort === "default" || sort === "quality")
    ? qualityCatalogSql(query, query.channel, bind)
    : null;
  if (query.q) where.push(searchCondition(query.q, bind));
  if (query.repos) where.push(`gizlets.repo = ANY(${bind(query.repos)}::text[])`);
  if (query.device) where.push(deviceTarget(query.device));
  where.push(...deviceConditions("gizlets", query, bind, query.channel));
  if (query.category === LAUNCHER.id) {
    where.push(genreCondition(LAUNCHER, bind));
  } else if (query.category === INSTALLER.id) {
    where.push(installerShelfCondition(bind));
  } else if (query.category === "learning") {
    where.push(genreCondition(LEARNING, bind));
    if (!query.genres?.includes(LAUNCHER)) where.push(notGenreCondition(LAUNCHER, bind));
    if (!query.genres?.includes(INSTALLER)) where.push(notGenreCondition(INSTALLER, bind));
  } else if (query.category === "app") {
    where.push(appCategoryCondition("app", bind));
    if (!query.genres?.includes(LAUNCHER)) {
      where.push(notGenreCondition(LAUNCHER, bind));
      if (!query.genres?.includes(INSTALLER)) where.push(notGenreCondition(INSTALLER, bind));
    }
  } else if (query.category === "game") {
    where.push(appCategoryCondition("game", bind));
    if (!query.genres?.includes(LAUNCHER)) where.push(notGenreCondition(LAUNCHER, bind));
    if (!query.genres?.includes(INSTALLER)) where.push(notGenreCondition(INSTALLER, bind));
  } else if (query.category) {
    where.push(appCategoryCondition(query.category, bind));
  }
  if (query.platform) where.push(platformCondition(query.platform, bind));
  if (query.excludeGenres?.length) {
    where.push(
      ...query.excludeGenres.map((genre) =>
        genre === INSTALLER && !query.excludeGenres?.includes(LAUNCHER)
          ? notInstallerShelfCondition(bind)
          : notGenreCondition(genre, bind),
      ),
    );
  }
  if (query.owner) where.push(`lower(gizlets.owner) = lower(${bind(query.owner)})`);
  if (query.host) where.push(`gizlets.repo LIKE ${bind(`${query.host}/%`)}`);
  if (query.ownerUserId) {
    where.push(`gizlets.repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = ${bind(query.ownerUserId)} AND deleted_at IS NULL)`);
  }
  if (query.mark && query.mark !== "awesome") {
    where.push(`gizlets.marks @> ARRAY[${bind(query.mark)}]::text[]`);
  }
  if (query.awesome) {
    where.push(`gizlets.awesome = true`);
  }
  if (query.requiresLocalAssets !== undefined) {
    where.push(query.requiresLocalAssets ? "gizlets.requires_local_assets = true" : "gizlets.requires_local_assets = false");
  }
  if (query.hero !== undefined) {
    where.push(query.hero ? "gizlets.hero = true" : "gizlets.hero = false");
  }
  if (query.genres) {
    const cond = (genre: Genre) => (genre === INSTALLER ? installerShelfCondition(bind) : genreCondition(genre, bind));
    where.push(query.genres.length ? `(${query.genres.map(cond).join(" OR ")})` : "false");
  }
  const keyset = decodeKeyset(query.cursor, sort);
  let offsetClause = "";
  if (keyset) {
    const cond = keysetWhere(sort, keyset, bind, quality !== null, quality?.effectiveRank, quality?.orderTable);
    if (cond) where.push(cond);
  } else {
    const offset = query.offset ?? parseCursorOffset(query.cursor);
    if (offset > 0) offsetClause = ` OFFSET ${bind(Math.min(offset, 2000))}`;
  }
  const orderBy = quality
    ? sort === "quality"
      ? qualityOrderSql(quality.effectiveRank, quality.orderTable)
      : sort === "default"
        ? qualityDefaultOrderSql(quality.effectiveRank, quality.orderTable)
        : ORDER[sort as Exclude<ListSort, "default" | "quality">]
    : sort === "default" || sort === "quality"
      ? defaultOrderSql("gizlets")
      : ORDER[sort as Exclude<ListSort, "default" | "quality">];
  // Only the small gallery needs this column. Do not fetch per-title detail, packages or download links.
  const fields = `${query.galleryArt ? `${SUMMARY_COLS}, gizlets.screenshots` : SUMMARY_COLS}${quality?.fields ?? ""}`;
  const sql = `SELECT ${fields} FROM gizlets ${quality?.join ?? ""} WHERE ${where.join(" AND ")} ORDER BY ${orderBy} LIMIT ${bind(query.limit)}${offsetClause}`;
  const rows = await queryAll(pgRead(env), sql, params);
  return rows.map(normalizeGizletRow);
}

export interface ExploreFacetBucket {
  kind: Kind;
  /** An app's canonical category, or `launcher` for launchers (counted there only, with no platform). */
  category: string;
  platform: string;
  /** Empty string `""` holds exact non-duplicated totals; non-empty holds a canonical genre ID. */
  tag: string;
  total_count: number;
  listed_count: number;
}

const GENRE_TAG_MAP_SQL = (() => {
  const pairs: string[] = [];
  for (const genre of GENRES) {
    const underKind = genre.under === "service" ? "service" : "app";
    const underCat = genre.under === "service" ? "" : genre.under;
    for (const raw of genre.tags) {
      pairs.push(`('${underKind}','${underCat}','${raw}','${genre.id}')`);
    }
  }
  return `VALUES ${pairs.join(",")}`;
})();

/** The full catalogue behind the home page's See all link (O(1) via mv_explore_facets in prod). */
export async function exploreTotal(env: Env): Promise<number> {
  const db = pgRead(env);
  if (env.DEV_HOST_OVERRIDE !== "1") {
    const refreshed = await queryOne<{ ok: number }>(
      db,
      "SELECT 1 AS ok FROM system_state WHERE key = 'explore_facets_refreshed' AND updated_at > to_timestamp(0)",
    );
    if (refreshed) {
      const row = await queryOne<{ n: number }>(db, `SELECT COALESCE(SUM(total_count), 0)::bigint AS n FROM mv_explore_facets WHERE tag = ''`);
      return Number(row?.n ?? 0);
    }
  }
  const { params, bind } = sqlBinder();
  const row = await queryOne<{ n: number }>(db, `SELECT COUNT(*)::bigint AS n FROM gizlets WHERE discover_web AND ${notInstallerShelfCondition(bind)}`, params);
  return Number(row?.n ?? 0);
}

/**
 * Aggregated Explore sidebar & mobile filter counts (O(1) via `mv_explore_facets` when unfiltered;
 * SQL-side `GROUP BY` + `pg_trgm` when searching with `q` — never transfers full gizlets rows).
 */
export async function exploreFacets(env: Env, query: { q?: string; picks?: boolean; device?: BrowseDevice }): Promise<ExploreFacetBucket[]> {
  const db = pgRead(env);
  if (!query.q && !query.device && env.DEV_HOST_OVERRIDE !== "1") {
    const refreshed = await queryOne<{ ok: number }>(
      db,
      "SELECT 1 AS ok FROM system_state WHERE key = 'explore_facets_refreshed' AND updated_at > to_timestamp(0)",
    );
    if (refreshed) {
      const raw = await queryAll<{ kind: Kind; category: string; platform: string; tag: string; total_count: number; listed_count: number }>(
        db,
        `SELECT kind, category, platform, tag, total_count, listed_count FROM mv_explore_facets`,
      );
      return raw.map((r) => ({
        kind: r.kind,
        category: r.category,
        platform: r.platform,
        tag: r.tag,
        total_count: Number(r.total_count),
        listed_count: Number(r.listed_count),
      }));
    }
  }
  const { params, bind } = sqlBinder();
  const where = [query.picks ? "gizlets.discover_store_dev" : "gizlets.discover_web"];
  if (query.q) where.push(searchCondition(query.q, bind));
  if (query.device) where.push(deviceTarget(query.device));
  const rows = await queryAll<{ kind: Kind; category: string; platform: string; tag: string; total_count: number; listed_count: number }>(
    db,
    // Launchers are a category of their own, on no platform and with no genre rows; installers are
    // handheld Store-only and excluded from Web Explore facets, as in mv_explore_facets
    // (migrations/pg/0025_explore_installer_shelf.sql).
    `WITH canon AS (
       SELECT
         repo,
         kind,
         platform,
         visibility,
         requires_local_assets,
         CASE WHEN kind = 'app' THEN gizlet_canonical_category(kind, category, tags) ELSE '' END AS ccat,
         gizlet_canonical_tags(repo, app_id, version, kind, category, tags) AS ctags
       FROM gizlets
       WHERE ${where.join(" AND ")}
     ),
     flagged AS (
       SELECT *,
         (kind = 'app' AND ccat = 'app' AND ctags && ${bind([...LAUNCHER.tags])}::text[]) AS launcher,
         (kind = 'app' AND ccat = 'app' AND ctags && ${bind([...INSTALLER.tags])}::text[]) AS installer
       FROM canon
     ),
     base AS (
       SELECT
         repo,
         kind,
         CASE WHEN launcher THEN '${LAUNCHER.id}' ELSE ccat END AS category,
         CASE WHEN kind = 'app' AND NOT launcher THEN COALESCE(platform, 'native') ELSE '' END AS platform,
         (visibility = 'listed' AND NOT requires_local_assets) AS listed,
         ctags
       FROM flagged
       WHERE NOT (installer AND NOT launcher)
     ),
     gmap(gkind, gcat, raw_tag, genre_id) AS (${GENRE_TAG_MAP_SQL})
     SELECT kind, category, platform, ''::text AS tag,
            COUNT(*)::bigint AS total_count,
            COUNT(*) FILTER (WHERE listed)::bigint AS listed_count
       FROM base
      GROUP BY kind, category, platform
     UNION ALL
     SELECT b.kind, b.category, b.platform, g.genre_id AS tag,
            COUNT(*)::bigint AS total_count,
            COUNT(*) FILTER (WHERE b.listed)::bigint AS listed_count
       FROM base b
       CROSS JOIN LATERAL (
         SELECT DISTINCT m.genre_id
           FROM unnest(b.ctags) AS t(raw_tag)
           JOIN gmap m ON m.gkind = b.kind AND m.gcat = b.category AND m.raw_tag = lower(t.raw_tag)
       ) g
      GROUP BY b.kind, b.category, b.platform, g.genre_id`,
    params,
  );
  return rows.map((r) => ({
    kind: r.kind,
    category: r.category,
    platform: r.platform,
    tag: r.tag,
    total_count: Number(r.total_count),
    listed_count: Number(r.listed_count),
  }));
}

/** One bucket per repository across supported targets, independent of the active kind filter. */
export async function platformAwesomeCounts(env: Env, filter: DeviceFilter, channel?: Channel): Promise<Record<string, number>> {
  const { bind, params } = sqlBinder();
  const where = [
    publicListed("gizlets", channel),
    "gizlets.awesome = true",
    ...deviceConditions("gizlets", { ...filter, kind: undefined }, bind, channel),
  ];
  const [rows, platforms] = await Promise.all([
    queryAll<{ key: string; n: string | number }>(
      pgRead(env),
      `SELECT CASE WHEN gizlets.kind = 'service' THEN 'service'
                   WHEN COALESCE(${genreCondition(LAUNCHER, bind)}, false) THEN 'launcher'
                   WHEN COALESCE(${genreCondition(INSTALLER, bind)}, false) THEN 'installer'
                   ELSE COALESCE(gizlets.platform, 'native') END AS key,
              COUNT(*)::bigint AS n
         FROM gizlets
        WHERE ${where.join(" AND ")}
        GROUP BY 1`,
      params,
    ),
    listPlatforms(env, { includeDisabled: true }),
  ]);
  const counts = Object.fromEntries([...platforms.map((p) => p.id), "service", "launcher", "installer"].map((key) => [key, 0]));
  for (const row of rows) {
    if (Object.hasOwn(counts, row.key)) counts[row.key] = Number(row.n);
  }
  return counts;
}

/** Home and featured lists. Only the ordinary shelves are truncated. */
export async function featured(
  env: Env,
  filter: DeviceFilter = {},
  channel?: Channel,
  options: { excludeGenres?: readonly Genre[] } = {},
) {
  const db = pgRead(env);
  const run = async (
    extra: (bind: (v: unknown) => string) => string,
    orderBy: string,
    limit?: number,
    ranked = false,
  ): Promise<GizletRow[]> => {
    const { params, bind } = sqlBinder();
    const quality = ranked && qualityRankEnabled(env)
      ? qualityCatalogSql({ ...filter, scope: filter.target ? "device" : "web" }, channel, bind)
      : null;
    const conds = [publicListed("gizlets", channel), ...deviceConditions("gizlets", filter, bind, channel)];
    if (options.excludeGenres?.length) {
      conds.push(
        ...options.excludeGenres.map((genre) =>
          genre === INSTALLER && !options.excludeGenres?.includes(LAUNCHER)
            ? notInstallerShelfCondition(bind)
            : notGenreCondition(genre, bind),
        ),
      );
    }
    const add = extra(bind);
    if (add) conds.push(add);
    const rows = await queryAll(
      db,
      `SELECT ${SUMMARY_COLS}${quality?.fields ?? ""} FROM gizlets ${quality?.join ?? ""} WHERE ${conds.join(" AND ")} ORDER BY ${quality ? qualityDefaultOrderSql(quality.effectiveRank, quality.orderTable) : orderBy}${limit === undefined ? "" : ` LIMIT ${bind(limit)}`}`,
      params,
    );
    return rows.map(normalizeGizletRow);
  };
  const rankOrder = defaultOrderSql("gizlets");
  const [heroRows, topRows, games, apps, rankedServices, recent, popular, platform_awesome_counts] = await Promise.all([
    run(() => "gizlets.hero = true", rankOrder, undefined, true),
    run(() => "", rankOrder, 24, true),
    run((bind) => `${appCategoryCondition("game", bind)} AND ${notGenreCondition(LAUNCHER, bind)} AND ${notGenreCondition(INSTALLER, bind)}`, rankOrder, 24, true),
    run((bind) => `${appCategoryCondition("app", bind)} AND ${notGenreCondition(LAUNCHER, bind)} AND ${notGenreCondition(INSTALLER, bind)}`, rankOrder, 24, true),
    run(() => `gizlets.kind = 'service'`, rankOrder, 24, true),
    run(() => "", `gizlets.updated_at DESC, gizlets.repo ASC`, 12),
    run(() => `gizlets.downloads > 0`, `gizlets.downloads DESC, gizlets.updated_at DESC, gizlets.repo ASC`, 12),
    platformAwesomeCounts(env, filter, channel),
  ]);
  const section = (id: string, title: string, titles: Record<string, string>, layout: string, rows: GizletRow[]) => ({
    id,
    title,
    titles,
    layout,
    gizlets: rows.map((g) => summary(env, g)),
  });
  const hero = (heroRows.length > 0 ? heroRows : topRows).map((g) => summary(env, g));
  const sections = [
    section("featured", "Featured", { "zh-CN": "精选", "zh-TW": "精選", ja: "注目" }, "row", topRows),
    section("games", "Games", { "zh-CN": "游戏", "zh-TW": "遊戲", ja: "ゲーム" }, "grid", games),
    section("apps", "Apps & tools", { "zh-CN": "应用", "zh-TW": "應用程式與工具", ja: "アプリとツール" }, "grid", apps),
    section("services", "Services", { "zh-CN": "服务", "zh-TW": "服務", ja: "サービス" }, "grid", rankedServices),
    section("new", "New & updated", { "zh-CN": "最新上架与更新", "zh-TW": "最新上架與更新", ja: "新着・アップデート" }, "row", recent),
    section("popular", "Most downloaded", { "zh-CN": "下载最多", "zh-TW": "下載最多", ja: "ダウンロード数上位" }, "row", popular),
  ].filter((s) => s.gizlets.length > 0);
  return { hero, sections, platform_awesome_counts };
}

/** Catalog of listed shared runtimes compatible with `(target, tier, channel)` (max 100, unpaginated). */
export async function listRuntimes(
  env: Env,
  { target, tier = "lite", channel = "stable" }: { target: string; tier?: Tier; channel?: Channel },
) {
  const rows = (
    await queryAll(
      pgRead(env),
      `SELECT ${SUMMARY_COLS}
         FROM gizlets
        WHERE gizlets.visibility = 'listed'
          AND gizlets.publish
          AND gizlets.kind = 'runtime'
          AND ($3 = 'dev' OR gizlets.stable_tag IS NOT NULL)
          AND EXISTS (
            SELECT 1
              FROM releases r
              JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision
             WHERE r.repo = gizlets.repo
               AND r.status = 'ready'
               AND r.repository_id IS NOT DISTINCT FROM gizlets.repository_id
               AND p.target = $1
               AND ($2 = 'full' OR p.tier = 'lite')
               AND p.sha256 IS NOT NULL
          )
        ORDER BY lower(gizlets.name) ASC, gizlets.repo ASC
        LIMIT 100`,
      [target, tier, channel],
    )
  ).map(normalizeGizletRow);
  if (!rows.length) return [];
  const candidates = await fetchInstallCandidatesBatch(
    env,
    rows.map((g) => g.repo),
    target,
    tier,
  );
  const byRepo = new Map<string, InstallCandidate[]>();
  for (const c of candidates) {
    const list = byRepo.get(c.repo);
    if (list) list.push(c);
    else byRepo.set(c.repo, [c]);
  }
  const out = [];
  for (const g of rows) {
    const picked = selectInstallCandidate(byRepo.get(g.repo) ?? [], tier, { channel });
    if (!picked || picked.kind !== "runtime") continue;
    const pkgSpec = packageSpecOf(picked.spec_json, g.repo, picked.file, picked.target, picked.tier);
    out.push({
      repo: g.repo,
      repository_id: g.repository_id,
      id: g.app_id,
      name: g.name,
      names: parse<Record<string, string>>(g.names, {}),
      description: g.description,
      descriptions: parse<Record<string, string>>(g.descriptions, {}),
      color: g.color,
      license: g.license,
      version: picked.version,
      tag: picked.tag,
      updated_at: new Date(g.updated_at).toISOString(),
      package: packageJson(env, picked, pkgSpec),
    });
  }
  return out;
}

export const ASSET_RULES_EPOCH = 1;

export interface AssetRulePlatformSummary {
  platform: string;
  rule_count: number;
  generic_count: number;
  latest_rev: number;
}

export interface AssetRuleSummary {
  schema: 1;
  epoch: number;
  latest_rev: number;
  platforms: AssetRulePlatformSummary[];
}

export interface AssetRuleDiffEntry {
  repo: string;
  id: string;
  platform: string;
  name: string;
  names: Record<string, string>;
  color: string | null;
  device_icon_url: string | null;
  runner: string | null;
  runtimes?: string[];
  args: string[];
  entry: string | null;
  can_direct_launch: boolean;
  asset: string;
  kind: AssetKind;
  mount: string;
  required: boolean;
  download: boolean;
  generic?: boolean;
  downloads?: number;
  fame?: number;
  detect: DetectRule[];
}

export interface AssetRuleDelete {
  repo: string;
  asset: string;
}

export interface AssetRuleDiffPage {
  epoch: number;
  rev: number;
  latest_rev: number;
  has_more: boolean;
  upserts: AssetRuleDiffEntry[];
  deletes: AssetRuleDelete[];
}

interface StoredAssetRulePayload {
  repo: string;
  id: string;
  platform: string;
  name: string;
  names: Record<string, string>;
  color: string | null;
  tag: string;
  has_icon: boolean;
  art_revision: string | null;
  runner: string | null;
  runtimes?: string[];
  args: string[];
  entry: string | null;
  can_direct_launch: boolean;
  asset: string;
  kind: AssetKind;
  mount: string;
  required: boolean;
  download: boolean;
  generic?: boolean;
  detect: DetectRule[];
}

/**
 * Per-platform rule counts and latest revisions for on-demand sharded rule sync.
 * Executed in a single CTE over `pgRead(env)` so Hyperdrive caches overall and per-platform
 * watermarks from the same Postgres MVCC snapshot.
 */
export async function listAssetRuleSummary(env: Env, exec?: PgExecutor): Promise<AssetRuleSummary> {
  const db = exec ?? pgRead(env);
  const rows = await queryAll<{
    overall_latest_rev: number | string | null;
    platform: string | null;
    rule_count: number | string | null;
    generic_count: number | string | null;
    latest_rev: number | string | null;
  }>(
    db,
    `WITH per_platform AS (
       SELECT platform,
              COUNT(*) FILTER (WHERE NOT deleted AND NOT is_generic)::integer AS rule_count,
              COUNT(*) FILTER (WHERE NOT deleted AND is_generic)::integer AS generic_count,
              MAX(rev)::bigint AS latest_rev
         FROM asset_rule_revisions
        GROUP BY platform
     ),
     overall AS (
       SELECT COALESCE(MAX(latest_rev), 0)::bigint AS latest_rev
         FROM per_platform
     )
     SELECT o.latest_rev AS overall_latest_rev,
            p.platform,
            p.rule_count,
            p.generic_count,
            p.latest_rev
       FROM overall o
       LEFT JOIN per_platform p ON TRUE
      ORDER BY p.platform ASC NULLS LAST`,
    [],
  );

  const latestRev = Number(rows[0]?.overall_latest_rev ?? 0) || 0;
  const platforms: AssetRulePlatformSummary[] = [];
  for (const row of rows) {
    if (!row.platform) continue;
    platforms.push({
      platform: row.platform,
      rule_count: Number(row.rule_count ?? 0) || 0,
      generic_count: Number(row.generic_count ?? 0) || 0,
      latest_rev: Number(row.latest_rev ?? 0) || 0,
    });
  }
  return {
    schema: 1,
    epoch: ASSET_RULES_EPOCH,
    latest_rev: latestRev,
    platforms,
  };
}

/**
 * Incremental watermark diff of declarative local-asset detection rules from `asset_rule_revisions`.
 * Clients remember `rev` (starting at 0) and apply `upserts` + `deletes` idempotently.
 *
 * Generic platform descriptor rules (`is_generic = true`) are omitted unless `includeGeneric` is
 * true, so older Gizlet OS clients never interpret a generic platform rule as a single game.
 *
 * Uses `pgRead(env)` (`HYPERDRIVE_READ`) with ONE single SQL statement (a CTE joining the
 * watermark and page rows) so Hyperdrive caches the watermark and page rows together from the
 * exact same Postgres MVCC snapshot — a cached response can be slightly behind head, never torn
 * across two independently cached queries. As defense-in-depth, returned `rev` never advances
 * beyond revisions consistent with the delivered page (`since > 0` caps at the highest returned
 * row revision; `since = 0` advances past trailing historical tombstones only when `has_more` is
 * false and every active row through `latest_active_rev` was delivered in the same snapshot).
 */
export async function listAssetRuleDiff(
  env: Env,
  {
    since = 0,
    limit = 500,
    platform,
    includeGeneric = false,
  }: { since?: number; limit?: number; platform?: string | null; includeGeneric?: boolean },
  exec?: PgExecutor,
): Promise<AssetRuleDiffPage> {
  const safeSince = Number.isSafeInteger(since) && since > 0 ? since : 0;
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit || 500)));
  const safePlatform = platform?.trim().toLowerCase() || null;
  const db = exec ?? pgRead(env);

  const isInitial = safeSince === 0;
  const exactOnly = includeGeneric ? "" : " AND NOT is_generic";
  const exactOnlyR = includeGeneric ? "" : " AND NOT r.is_generic";
  const sql = isInitial
    ? safePlatform
      ? `WITH watermark AS (
           SELECT ${
             includeGeneric
               ? `COALESCE((SELECT rev FROM asset_rule_revisions WHERE platform = $1 ORDER BY rev DESC LIMIT 1), 0)::bigint`
               : `GREATEST(
                    COALESCE((SELECT rev FROM asset_rule_revisions WHERE platform = $1 AND NOT is_generic ORDER BY rev DESC LIMIT 1), 0),
                    COALESCE((SELECT legacy_tombstone_rev FROM asset_rule_revisions WHERE platform = $1 AND legacy_tombstone_rev IS NOT NULL ORDER BY legacy_tombstone_rev DESC LIMIT 1), 0)
                  )::bigint`
           } AS latest_rev,
                  COALESCE((SELECT rev FROM asset_rule_revisions WHERE platform = $1 AND NOT deleted${exactOnly} ORDER BY rev DESC LIMIT 1), 0)::bigint AS latest_active_rev
         ),
         page AS (
           SELECT r.repo, r.asset, r.rev, r.deleted, r.platform, r.is_generic, r.entry_json,
                  g.downloads, g.flame
             FROM asset_rule_revisions r
             LEFT JOIN gizlets g ON r.is_generic AND NOT r.deleted AND g.repo = r.repo
            WHERE r.platform = $1 AND NOT r.deleted${exactOnlyR} AND r.rev > 0
            ORDER BY r.rev ASC
            LIMIT $2
         )
         SELECT w.latest_rev, w.latest_active_rev, p.repo, p.asset, p.rev, p.deleted, p.platform, p.is_generic, p.entry_json, p.downloads, p.flame
           FROM watermark w
           LEFT JOIN page p ON TRUE
          ORDER BY p.rev ASC NULLS LAST`
      : `WITH watermark AS (
           SELECT ${
             includeGeneric
               ? `COALESCE((SELECT rev FROM asset_rule_revisions WHERE NOT platform_only ORDER BY rev DESC LIMIT 1), 0)::bigint`
               : `GREATEST(
                    COALESCE((SELECT rev FROM asset_rule_revisions WHERE NOT platform_only AND NOT is_generic ORDER BY rev DESC LIMIT 1), 0),
                    COALESCE((SELECT legacy_tombstone_rev FROM asset_rule_revisions WHERE NOT platform_only AND legacy_tombstone_rev IS NOT NULL ORDER BY legacy_tombstone_rev DESC LIMIT 1), 0)
                  )::bigint`
           } AS latest_rev,
                  COALESCE((SELECT rev FROM asset_rule_revisions WHERE NOT platform_only AND NOT deleted${exactOnly} ORDER BY rev DESC LIMIT 1), 0)::bigint AS latest_active_rev
         ),
         page AS (
           SELECT r.repo, r.asset, r.rev, r.deleted, r.platform, r.is_generic, r.entry_json,
                  g.downloads, g.flame
             FROM asset_rule_revisions r
             LEFT JOIN gizlets g ON r.is_generic AND NOT r.deleted AND g.repo = r.repo
            WHERE NOT r.platform_only AND NOT r.deleted${exactOnlyR} AND r.rev > 0
            ORDER BY r.rev ASC
            LIMIT $1
         )
         SELECT w.latest_rev, w.latest_active_rev, p.repo, p.asset, p.rev, p.deleted, p.platform, p.is_generic, p.entry_json, p.downloads, p.flame
           FROM watermark w
           LEFT JOIN page p ON TRUE
          ORDER BY p.rev ASC NULLS LAST`
    : safePlatform
      ? includeGeneric
        ? `WITH watermark AS (
             SELECT COALESCE((SELECT rev FROM asset_rule_revisions WHERE platform = $1 ORDER BY rev DESC LIMIT 1), 0)::bigint AS latest_rev
           ),
           page AS (
             SELECT r.repo, r.asset, r.rev, r.deleted, r.platform, r.is_generic, r.entry_json,
                    g.downloads, g.flame
               FROM asset_rule_revisions r
               LEFT JOIN gizlets g ON r.is_generic AND NOT r.deleted AND g.repo = r.repo
              WHERE r.platform = $1 AND r.rev > $2
              ORDER BY r.rev ASC
              LIMIT $3
           )
           SELECT w.latest_rev, p.repo, p.asset, p.rev, p.deleted, p.platform, p.is_generic, p.entry_json, p.downloads, p.flame
             FROM watermark w
             LEFT JOIN page p ON TRUE
            ORDER BY p.rev ASC NULLS LAST`
        : `WITH watermark AS (
             SELECT GREATEST(
                      COALESCE((SELECT rev FROM asset_rule_revisions WHERE platform = $1 AND NOT is_generic ORDER BY rev DESC LIMIT 1), 0),
                      COALESCE((SELECT legacy_tombstone_rev FROM asset_rule_revisions WHERE platform = $1 AND legacy_tombstone_rev IS NOT NULL ORDER BY legacy_tombstone_rev DESC LIMIT 1), 0)
                    )::bigint AS latest_rev
           ),
           page AS (
             SELECT r.repo,
                    r.asset,
                    CASE WHEN r.is_generic THEN r.legacy_tombstone_rev ELSE r.rev END AS rev,
                    (r.deleted OR r.is_generic) AS deleted,
                    r.platform,
                    false AS is_generic,
                    CASE WHEN r.is_generic THEN NULL ELSE r.entry_json END AS entry_json,
                    NULL::bigint AS downloads,
                    NULL::bigint AS flame
               FROM asset_rule_revisions r
              WHERE r.platform = $1
                AND (
                  (NOT r.is_generic AND r.rev > $2)
                  OR (r.is_generic AND r.legacy_tombstone_rev > $2)
                )
              ORDER BY CASE WHEN r.is_generic THEN r.legacy_tombstone_rev ELSE r.rev END ASC
              LIMIT $3
           )
           SELECT w.latest_rev, p.repo, p.asset, p.rev, p.deleted, p.platform, p.is_generic, p.entry_json, p.downloads, p.flame
             FROM watermark w
             LEFT JOIN page p ON TRUE
            ORDER BY p.rev ASC NULLS LAST`
      : includeGeneric
        ? `WITH watermark AS (
             SELECT COALESCE((SELECT rev FROM asset_rule_revisions WHERE NOT platform_only ORDER BY rev DESC LIMIT 1), 0)::bigint AS latest_rev
           ),
           page AS (
             SELECT r.repo, r.asset, r.rev, r.deleted, r.platform, r.is_generic, r.entry_json,
                    g.downloads, g.flame
               FROM asset_rule_revisions r
               LEFT JOIN gizlets g ON r.is_generic AND NOT r.deleted AND g.repo = r.repo
              WHERE NOT r.platform_only AND r.rev > $1
              ORDER BY r.rev ASC
              LIMIT $2
           )
           SELECT w.latest_rev, p.repo, p.asset, p.rev, p.deleted, p.platform, p.is_generic, p.entry_json, p.downloads, p.flame
             FROM watermark w
             LEFT JOIN page p ON TRUE
            ORDER BY p.rev ASC NULLS LAST`
        : `WITH watermark AS (
             SELECT GREATEST(
                      COALESCE((SELECT rev FROM asset_rule_revisions WHERE NOT platform_only AND NOT is_generic ORDER BY rev DESC LIMIT 1), 0),
                      COALESCE((SELECT legacy_tombstone_rev FROM asset_rule_revisions WHERE NOT platform_only AND legacy_tombstone_rev IS NOT NULL ORDER BY legacy_tombstone_rev DESC LIMIT 1), 0)
                    )::bigint AS latest_rev
           ),
           page AS (
             SELECT r.repo,
                    r.asset,
                    CASE WHEN r.is_generic THEN r.legacy_tombstone_rev ELSE r.rev END AS rev,
                    (r.deleted OR r.is_generic) AS deleted,
                    r.platform,
                    false AS is_generic,
                    CASE WHEN r.is_generic THEN NULL ELSE r.entry_json END AS entry_json,
                    NULL::bigint AS downloads,
                    NULL::bigint AS flame
               FROM asset_rule_revisions r
              WHERE NOT r.platform_only
                AND (
                  (NOT r.is_generic AND r.rev > $1)
                  OR (r.is_generic AND r.legacy_tombstone_rev > $1)
                )
              ORDER BY CASE WHEN r.is_generic THEN r.legacy_tombstone_rev ELSE r.rev END ASC
              LIMIT $2
           )
           SELECT w.latest_rev, p.repo, p.asset, p.rev, p.deleted, p.platform, p.is_generic, p.entry_json, p.downloads, p.flame
             FROM watermark w
             LEFT JOIN page p ON TRUE
            ORDER BY p.rev ASC NULLS LAST`;

  const params = isInitial
    ? safePlatform
      ? [safePlatform, safeLimit + 1]
      : [safeLimit + 1]
    : safePlatform
      ? [safePlatform, safeSince, safeLimit + 1]
      : [safeSince, safeLimit + 1];

  const rows = await queryAll<{
    latest_rev: number | string;
    latest_active_rev?: number | string | null;
    repo: string | null;
    asset: string | null;
    rev: number | string | null;
    deleted: boolean | number | null;
    platform: string | null;
    is_generic?: boolean | number | null;
    entry_json: StoredAssetRulePayload | string | null;
    downloads?: number | string | null;
    flame?: number | string | null;
  }>(db, sql, params);

  const latestRev = Number(rows[0]?.latest_rev ?? 0) || 0;
  const latestActiveRev = isInitial ? Number(rows[0]?.latest_active_rev ?? 0) || 0 : 0;
  const matched = rows.filter((r) => r.repo !== null && r.asset !== null && r.rev !== null);
  const hasMore = matched.length > safeLimit;
  const page = hasMore ? matched.slice(0, safeLimit) : matched;
  const upserts: AssetRuleDiffEntry[] = [];
  const deletes: AssetRuleDelete[] = [];
  let rev = safeSince;

  for (const row of page) {
    const rowRev = Number(row.rev) || 0;
    if (rowRev > rev) rev = rowRev;
    if (asBool(row.deleted) || !row.entry_json) {
      // Initial sync (`since === 0`) filters out tombstones in SQL and never emits deletes.
      if (!isInitial) deletes.push({ repo: row.repo!, asset: row.asset! });
      continue;
    }
    const payload = typeof row.entry_json === "string"
      ? (JSON.parse(row.entry_json) as StoredAssetRulePayload)
      : row.entry_json;
    const isGeneric = Boolean(payload.generic) || asBool(row.is_generic ?? false);
    const deviceIconUrl = payload.has_icon && payload.tag
      ? storeArtUrl(
          env,
          { repo: payload.repo, private: false, publish: true, visibility: "listed", art_revision: payload.art_revision },
          payload.tag,
          `${DEVICE_DIR}/icon.png`,
        )
      : null;
    upserts.push({
      repo: payload.repo,
      id: payload.id,
      platform: payload.platform || row.platform || "native",
      name: payload.name,
      names: payload.names ?? {},
      color: payload.color ?? null,
      device_icon_url: deviceIconUrl,
      runner: payload.runner ?? null,
      ...(Array.isArray(payload.runtimes) && payload.runtimes.length ? { runtimes: payload.runtimes } : {}),
      args: Array.isArray(payload.args) ? payload.args : [],
      entry: payload.entry ?? null,
      can_direct_launch: Boolean(payload.can_direct_launch),
      asset: payload.asset,
      kind: payload.kind,
      mount: payload.mount ?? "",
      required: Boolean(payload.required),
      download: Boolean(payload.download),
      ...(isGeneric
        ? {
            generic: true,
            downloads: Number(row.downloads ?? 0) || 0,
            fame: Number(row.flame ?? 0) || 0,
          }
        : {}),
      detect: Array.isArray(payload.detect) ? payload.detect : [],
    });
  }

  const nextRev = isInitial && !hasMore && rev >= latestActiveRev ? Math.max(rev, latestRev) : rev;

  return {
    epoch: ASSET_RULES_EPOCH,
    rev: nextRev,
    latest_rev: latestRev,
    has_more: hasMore,
    upserts,
    deletes,
  };
}
