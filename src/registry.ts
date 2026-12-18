/** Indexing releases into the registry, and deciding what is listed. */
import { WEB_TARGET } from "./check";
import { channelState, isBlocked, notBlocked, parse, pickInstall, type GizletRow, type ReleaseRow, type ReleaseSource, type Visibility } from "./db";
import {
  assertIndexingAllowed,
  clearTakedown,
  ownerKeyForGithub,
  RemovedReleaseError,
  RepeatInfringerError,
  strikeStatus,
} from "./dmca";
import type { Env, Waiter } from "./env";
import { listingState, noteListing, type Actor } from "./fame";
import { authorCheck } from "./fame-authors";
import { fetchGizletToml, NotFound, reader, repositoryById, repositoryIdAt, type Reader, type RepoInfo } from "./github";
import type { Pool } from "pg";
import { bindLinks } from "./links";
import { queueMirror } from "./mirror";
import { deletePrefix } from "./r2";
import { isHostedKey, repoRef, type RepoRef } from "./repo";
import { validateSpecDependencies } from "./runtimes";
import { channelOf, compareVersions, IndexError, packageSplitLevel, sameSpec, storedSpec, tagVersion, tierRunsOn, withVersion, type Channel, type GizletToml, type Tier } from "./schema";
import { releasesSnapshot, releasesSnapshotSql } from "./release-snapshot";
import { rescore } from "./score";

export { channelState };

const MISS_TTL_MS = 10 * 60 * 1000;
/** The cron looks at gizlets nobody viewed for this long. */
const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

/** A viewed gizlet is checked for a new release at most this often (REFRESH_AFTER_SECONDS, 2 minutes). */
export function refreshAfterMs(env: Env): number {
  const s = Number.parseInt(env.REFRESH_AFTER_SECONDS, 10);
  return (Number.isFinite(s) && s >= 0 ? s : 120) * 1000;
}

export interface IndexOptions {
  repositoryId?: number;
  /** Display casing of owner/name, e.g. from the OIDC `repository` claim. */
  display?: { owner: string; name: string };
  /**
   * Index the release again even when its gizlet.toml has not changed: a publish from CI, whose
   * packages may have been rebuilt, or a release that failed before.
   */
  force?: boolean;
  /** How to read the repository; made on demand when not given. */
  reader?: Reader;
  /** What the GitHub API says about the repository (through the app only). */
  info?: RepoInfo | null;
  /** The gizlet.toml to index, instead of reading it at the tag: a hosted build's (src/hosted.ts). */
  toml?: GizletToml;
  /** Where the release's bytes come from: GitHub Release or direct uploaded build. */
  source?: ReleaseSource;
  /** Direct R2 blob references for uploaded packages (keyed by `${target} ${tier}`), avoiding copy. */
  uploadedPackages?: ReadonlyMap<string, { object: string; size: number; sha256: string }>;
  /** Direct R2 blob references for uploaded `.gzla` asset packs (keyed by `asset.name`), avoiding copy. */
  uploadedAssets?: ReadonlyMap<string, { object: string; size: number; sha256: string }>;
  /** Enforce that all `runner`/`runtimes` dependencies are ready, valid runtimes and acyclic. */
  validateDependencies?: boolean;
}

/** Record a release from its gizlet.toml, point the gizlet at its newest release and queue mirroring. */
export async function indexRelease(env: Env, ref: RepoRef, tag: string, opts: IndexOptions = {}): Promise<ReleaseRow> {
  const { existing: existingGizlet } = await assertIndexingAllowed(env, {
    repo: ref.key,
    owner: opts.display?.owner ?? ref.owner,
  });
  const toml = opts.toml ?? (await fetchGizletToml(opts.reader ?? (await reader(env, ref)), ref, tag));
  // `hosted` says the project is published by uploading it to that hosted gizlet, never from GitHub.
  if (toml.hosted && !isHostedKey(ref.key)) throw new IndexError(`gizlet.toml says hosted = "${toml.hosted}": this project is published by uploading it there, not from GitHub`);
  if (!/^v?\d/.test(tag)) throw new IndexError(`tag ${tag} must be v<version>`);
  // A stable release's tag is v<version>; a development release's adds a prerelease part, which
  // only its tag carries (CI writes it into the packages, not into the committed gizlet.toml).
  const version = tagVersion(tag, toml.version);
  if (!version) {
    const allowed = /[-+]/.test(toml.version) ? `v${toml.version}` : `v${toml.version} or v${toml.version}-<prerelease>`;
    throw new IndexError(`tag ${tag} does not match gizlet.toml version ${toml.version}: it must be ${allowed}`);
  }
  const spec = withVersion(toml, version);
  const source: ReleaseSource = opts.source ?? (isHostedKey(ref.key) ? "uploaded" : "github");
  if (opts.validateDependencies) await validateSpecDependencies(env, ref.key, spec, source === "uploaded" ? "dev" : channelOf(spec.version));
  const now = Date.now();
  const specJson = JSON.stringify(spec);
  const existing = await env.DB.prepare("SELECT * FROM releases WHERE repo = ? AND tag = ?").bind(ref.key, tag).first<ReleaseRow>();
  // Passive refreshes from GitHub must not overwrite a release created via in-page upload or promotion;
  // an explicit CI publish passes force: true and takes precedence.
  if (!opts.force && existing && existing.source && existing.source !== "github" && source === "github") return existing;
  // Browsing re-indexes a release only when its gizlet.toml changed, and never re-checks a failed
  // one. A publish always does, since the packages may have been rebuilt; bytes a malware scan
  // found infected fail again when they are mirrored (src/mirror.ts), whatever the release.
  // A release indexed from another repository than the one at the path now (it was deleted or
  // renamed, and another created there) is indexed again from this one, whatever its gizlet.toml.
  const learnedId = opts.repositoryId ?? opts.info?.id ?? null;
  const boundId = learnedId ?? existingGizlet?.repository_id ?? null;
  const sameRepository = (existing?.repository_id ?? null) === boundId;
  if (existing?.status === "failed" && sameRepository && sameSpec(existing.spec_json, spec, ref.key) && !opts.force) return existing;
  const unchanged = existing && sameRepository && sameSpec(existing.spec_json, spec, ref.key) && !opts.force;
  const display = opts.display ?? (opts.info ? { owner: opts.info.owner, name: opts.info.name } : undefined);
  const owner = display?.owner ?? ref.owner;
  const name = display?.name ?? ref.name;
  const isPrivate = opts.info ? (opts.info.private ? 1 : 0) : null;

  const learned = learnedId;
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO gizlets (repo, owner, name_repo, repository_id, app_id, name, created_at, updated_at, checked_at, private)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, coalesce(?11, 0))
       ON CONFLICT (repo) DO UPDATE SET checked_at = excluded.checked_at,
         repository_id = coalesce(excluded.repository_id, gizlets.repository_id),
         owner = CASE WHEN ?10 THEN excluded.owner ELSE gizlets.owner END,
         name_repo = CASE WHEN ?10 THEN excluded.name_repo ELSE gizlets.name_repo END,
         private = coalesce(?11, gizlets.private)`,
    ).bind(ref.key, owner, name, learned, spec.id, spec.name, now, now, now, display ? 1 : 0, isPrivate),
    env.DB.prepare("DELETE FROM misses WHERE repo = ?").bind(ref.key),
    // Short links set while the id was unknown follow the repository from now on (src/links.ts).
    ...(learned != null ? bindLinks(env, ref.key, learned) : []),
  ];
  if (!unchanged) {
    stmts.push(
      env.DB.prepare(
        // The repository it is indexed from: the id learnt now, else the gizlet's, as the statement above left it.
        `INSERT INTO releases (repo, tag, version, status, error, warnings, spec_json, mirrored, published_at, updated_at, repository_id, source)
         VALUES (?1, ?2, ?3, 'pending', NULL, '[]', ?4, 0, ?5, ?6, coalesce(?7, (SELECT repository_id FROM gizlets WHERE repo = ?1)), ?8)
         ON CONFLICT (repo, tag) DO UPDATE SET version = excluded.version, status = 'pending', error = NULL, warnings = '[]',
           spec_json = excluded.spec_json, mirrored = 0, updated_at = excluded.updated_at, revision = releases.revision + 1,
           scan = NULL, scan_report = NULL, repository_id = excluded.repository_id, source = excluded.source`,
      ).bind(ref.key, tag, spec.version, specJson, now, now, learned, source),
      env.DB.prepare("DELETE FROM packages WHERE repo = ? AND tag = ?").bind(ref.key, tag),
      // Keep older revisions' release_assets rows until settle() cleans revision < current, so
      // force-republishing a tag can reclaim superseded <repo>/assets/<sha256>.gzla objects.
      // For uploaded builds, size, sha256 and direct blob object are known immediately; GitHub releases learn them during mirroring.
      ...spec.packages.map((p) => {
        const up = opts.uploadedPackages?.get(`${p.target} ${p.tier}`);
        const assetsJson = JSON.stringify(p.assets ?? []);
        const split = packageSplitLevel(spec, p);
        return env.DB.prepare(
          "INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, object, revision, assets_json, split) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, (SELECT revision FROM releases WHERE repo = ?1 AND tag = ?2), ?10, ?11)",
        ).bind(ref.key, tag, p.file, p.target, p.tier, p.entry ?? "", up?.size ?? null, up?.sha256 ?? null, up?.object ?? null, assetsJson, split);
      }),
      ...(spec.assets ?? []).map((a) => {
        const hosted = a.download !== false;
        const up = hosted ? opts.uploadedAssets?.get(a.name) : undefined;
        return env.DB.prepare(
          `INSERT INTO release_assets (
             repo, tag, revision, name, file, mount, size, sha256, object,
             kind, download, required, title, titles_json, detect_json
           ) VALUES (
             ?1, ?2, (SELECT revision FROM releases WHERE repo = ?1 AND tag = ?2),
             ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14
           )`,
        ).bind(
          ref.key,
          tag,
          a.name,
          hosted ? a.file : "",
          a.mount,
          up?.size ?? null,
          up?.sha256 ?? null,
          up?.object ?? null,
          a.kind ?? "dir",
          hosted ? 1 : 0,
          a.required === false ? 0 : 1,
          a.title ?? null,
          a.titles && Object.keys(a.titles).length ? JSON.stringify(a.titles) : null,
          a.detect?.length ? JSON.stringify(a.detect) : null,
        );
      }),
    );
  }
  try {
    await env.DB.batch(stmts);
  } catch (error) {
    if (await isDeletedGizlet(env, ref.key)) throw new NotFound(`${ref.key} was deleted`);
    throw error;
  }
  await refreshLatest(env, ref.key);
  const rel = await env.DB.prepare("SELECT * FROM releases WHERE repo = ? AND tag = ?").bind(ref.key, tag).first<ReleaseRow>();
  if (!rel) throw new NotFound(`${ref.key} ${tag} is no longer indexed`);
  // A new revision needs a job; a lost one is queued again by the cron (requeueStuck).
  if (!unchanged) await queueMirror(env, ref.key, tag, rel.revision);
  return rel;
}

/**
 * Copy the shown release's metadata onto the gizlet: the newest ready stable release, else the
 * newest ready development release, or while none is ready yet, the newest one still being
 * mirrored or checked (stable first). Then update the visibility, by the shown release.
 * `publish = false` in the shown release or in the newest one of its channel, whether it is still
 * being checked or failed, keeps the gizlet out of discovery: opting out takes effect as soon as its
 * tag is indexed, and a release that then fails does not bring back an older release's listing.
 */
export async function refreshLatest(env: Env, repo: string): Promise<void> {
  const before = await listingState(env, repo);
  let newestReady: ReleaseRow | null = null;
  for (let attempt = 1; ; attempt++) {
    const copied = await copyLatest(env, repo);
    newestReady = copied.newestReady;
    if (copied.written || attempt >= COPY_ATTEMPTS) break;
  }
  await updateVisibility(env, repo, newestReady);
  await rescore(env, repo);
  // A release that opts out of the lists, or back in, unlists or lists it.
  await noteListing(env, repo, before, null, authorCheck(env, null)).catch((e: unknown) => console.error("listing event failed", repo, e));
}

/** How often refreshLatest reads the releases again when they changed before it could write. */
const COPY_ATTEMPTS = 4;

/**
 * One attempt of refreshLatest's copy. It writes only while the releases are still the ones it
 * read (src/release-snapshot.ts): a refresh that read them before another release was indexed,
 * or before one changed state, must not overwrite what a newer refresh derived, such as an opt-out.
 */
async function copyLatest(env: Env, repo: string): Promise<{ written: boolean; newestReady: ReleaseRow | null }> {
  const [g, { results: all }] = await Promise.all([
    env.DB.prepare("SELECT stable_tag FROM gizlets WHERE repo = ?").bind(repo).first<{ stable_tag: string | null }>(),
    env.DB.prepare("SELECT * FROM releases WHERE repo = ?").bind(repo).all<ReleaseRow>(),
  ]);
  const stableTag = g?.stable_tag ?? null;
  const unchanged = `${releasesSnapshotSql("?")} = ? AND stable_tag IS ?`;
  const snapshot = releasesSnapshot(all);
  const results = all.filter((r) => r.status !== "failed");
  const ready = results.filter((r) => r.status === "ready").sort(byVersion);
  // The shown release is `stable_tag` when it is ready, else the newest ready release, else the newest non-failed release.
  const stableReady = stableTag ? ready.find((r) => r.tag === stableTag) : undefined;
  const shownReady = stableReady ?? ready[0];
  const latest = shownReady ?? [...results].sort(byVersion)[0];
  // An opt-out in the newest release of the shown channel takes effect at once.
  const newest = latest
    ? stableReady
      ? [...all].filter((r) => r.tag === latest.tag || ((r.source ?? "github") === "github" && channelOf(r.version) === "stable")).sort(byVersion)[0]
      : [...all].sort(byVersion)[0]
    : undefined;
  let written: D1Result;
  if (!latest) {
    written = await env.DB.prepare(`UPDATE gizlets SET latest_tag = NULL, version = NULL WHERE repo = ? AND ${unchanged}`)
      .bind(repo, repo, snapshot, stableTag)
      .run();
  } else {
    const idx = storedSpec(latest.spec_json, repo);
    const publish = idx.publish !== false && optedIn(newest!);
    const targets = [...new Set(idx.packages.map((p) => p.target))].sort();
    const tiers = [...new Set(idx.packages.map((p) => p.tier))].sort();
    const requiresLocalAssets = (idx.assets ?? []).some((a) => a.download === false && a.required !== false);
    written = await env.DB.prepare(
      `UPDATE gizlets SET app_id = ?, name = ?, names = ?, description = ?, descriptions = ?, kind = ?, category = ?, platform = ?, tags = ?, color = ?, license = ?, links = ?,
         icon = ?, cover = ?, pattern = ?, screenshots = ?, about = ?, controls = ?, targets = ?, tiers = ?, version = ?, publish = ?, web_play = ?, background = ?, permissions = ?,
         updated_at = CASE WHEN latest_tag IS ? THEN updated_at ELSE ? END, latest_tag = ?
       WHERE repo = ? AND ${unchanged}`,
    )
      .bind(
        idx.id,
        idx.name,
        JSON.stringify(idx.names),
        idx.description,
        JSON.stringify(idx.descriptions),
        idx.kind,
        idx.category,
        idx.kind === "app" ? (idx.platform ?? null) : null,
        JSON.stringify(idx.tags),
        idx.color,
        idx.license,
        JSON.stringify(idx.links ?? {}),
        idx.icon,
        idx.cover,
        idx.pattern ?? null,
        JSON.stringify(idx.screenshots),
        JSON.stringify(idx.about),
        JSON.stringify(idx.controls),
        JSON.stringify(targets),
        JSON.stringify(tiers),
        latest.version,
        publish ? 1 : 0,
        // Playable online: the shown release is ready, has no required local-only asset slot,
        // and ships a web package or a GitHub Pages game.
        latest.status === "ready" && !requiresLocalAssets && (idx.web_play || targets.includes(WEB_TARGET)) ? 1 : 0,
        JSON.stringify(idx.background ?? []),
        JSON.stringify(idx.kind === "app" ? (idx.permissions ?? []) : []),
        latest.tag,
        latest.published_at,
        latest.tag,
        repo,
        repo,
        snapshot,
        stableTag,
      )
      .run();
  }
  return { written: written.meta.changes > 0, newestReady: shownReady ?? null };
}

const byVersion = (a: Pick<ReleaseRow, "version" | "published_at">, b: Pick<ReleaseRow, "version" | "published_at">) =>
  compareVersions(b.version, a.version) || b.published_at - a.published_at;

/** What the newest ready release on `channel` offers. */

/** Whether a release's gizlet.toml leaves `publish` at its default. */
function optedIn(release: ReleaseRow): boolean {
  try {
    return storedSpec(release.spec_json).publish !== false;
  } catch {
    return true;
  }
}

/**
 * Listing is an editorial decision: the checks never list a gizlet, they only say why it is not
 * listed yet. An admin lists it (`setVisibility`), which locks the visibility, so later releases
 * leave it alone until an admin hands it back with `auto`. Published gizlets still have their
 * page and install by link.
 */
export const AWAITING_APPROVAL = "awaiting editorial approval";

async function updateVisibility(env: Env, repo: string, newestReady: ReleaseRow | null): Promise<void> {
  let reason = "no release has passed its checks yet";
  if (newestReady) {
    const warnings = parse<string[]>(newestReady.warnings, []);
    reason = warnings.length ? `${newestReady.tag}: ${warnings.join("; ")}` : AWAITING_APPROVAL;
  }
  await env.DB.prepare("UPDATE gizlets SET visibility = 'published', visibility_reason = ? WHERE repo = ? AND visibility_locked = 0").bind(reason, repo).run();
}

/**
 * Set by an admin: `listed` is the editorial approval, `unpublished` hides a gizlet from every
 * web page and storefront listing while still allowing direct ID-based installs and private
 * management, and `blocked` bans all distribution and deletes every file of it mirrored in R2.
 * `auto` hands the visibility back to the checks, which leave it published.
 *
 * With `keepBlocked` (curators, src/roles.ts), a blocked gizlet is left as it is, checked in the
 * statement that would change it, so an admin's block made meanwhile is never undone. The checks
 * never touch a gizlet set by hand. False when nothing changed: no such gizlet, or a kept block.
 */
/**
 * Set a gizlet's visibility by hand, or hand it back to the checks (`auto`). Listing or unlisting it
 * is logged for Fame as `actor`'s; listing it judges again what was done on it while it waited
 * (src/fame.ts), asking GitHub through `pool` who develops it.
 */
export async function setVisibility(
  env: Env,
  repo: string,
  visibility: Visibility | "auto",
  reason: string | null,
  { keepBlocked = false, actor = null, pool = null }: { keepBlocked?: boolean; actor?: Actor | null; pool?: Pool | null } = {},
): Promise<boolean> {
  const unblocked = keepBlocked ? " AND visibility != 'blocked'" : "";
  const target = await env.DB.prepare("SELECT repo, owner FROM gizlets WHERE repo = ?").bind(repo).first<Pick<GizletRow, "repo" | "owner">>();
  if (visibility === "auto") {
    const res = await env.DB.prepare(`UPDATE gizlets SET visibility_locked = 0 WHERE repo = ?${unblocked}`).bind(repo).run();
    if (!res.meta.changes) return false;
    if (target) await clearTakedown(env, target, reason);
    await refreshLatest(env, repo);
    return true;
  }
  const before = await listingState(env, repo);
  const res = await env.DB.prepare(`UPDATE gizlets SET visibility = ?, visibility_reason = ?, visibility_locked = 1 WHERE repo = ?${unblocked}`).bind(visibility, reason, repo).run();
  if (!res.meta.changes) return false;
  if (visibility === "blocked") {
    await deletePrefix(env, `${repo}/`);
    await deletePrefix(env, `hosted/${repo}/`);
    await env.DB.batch([
      env.DB.prepare("UPDATE hosted_blobs SET complete = 0, verified = 0, upload_id = NULL WHERE repo = ?").bind(repo),
      env.DB.prepare("DELETE FROM hosted_blob_parts WHERE repo = ?").bind(repo),
    ]);
  }
  if ((visibility === "published" || visibility === "listed") && target) await clearTakedown(env, target, reason);
  await noteListing(env, repo, before, actor, authorCheck(env, pool)).catch((e: unknown) => console.error("listing event failed", repo, e));
  return true;
}

export const isDeletedGizlet = (env: Env, repo: string) =>
  env.DB.prepare("SELECT 1 FROM deleted_gizlets WHERE repo = ?").bind(repo).first<number>("1");

async function purgeDeletedFiles(env: Env, repo: string) {
  await deletePrefix(env, `${repo}/`);
  await deletePrefix(env, `hosted/${repo}/`);
  await env.DB.prepare("UPDATE deleted_gizlets SET purged_at = ? WHERE repo = ?").bind(Date.now(), repo).run();
}

export async function deleteGizlet(env: Env, repo: string): Promise<boolean> {
  await env.DB.prepare("INSERT OR IGNORE INTO deleted_gizlets (repo) SELECT repo FROM gizlets WHERE repo = ?").bind(repo).run();
  const deleted = await env.DB.prepare("SELECT purged_at FROM deleted_gizlets WHERE repo = ?").bind(repo).first<{ purged_at: number }>();
  if (!deleted) return false;
  if (!deleted.purged_at) await purgeDeletedFiles(env, repo);
  return true;
}

export async function retryDeletedFiles(env: Env) {
  const { results } = await env.DB.prepare("SELECT repo FROM deleted_gizlets WHERE purged_at < ? ORDER BY purged_at LIMIT 20")
    .bind(Date.now() - 86_400_000).all<{ repo: string }>();
  for (const { repo } of results) {
    await purgeDeletedFiles(env, repo).catch((error: unknown) => console.error("deleted gizlet cleanup failed", repo, error));
  }
}

/**
 * Queues a background GitHub refresh when an already-loaded gizlet is stale, matching `ensureGizlet`.
 * No-op for hosted gizlets, blocked gizlets, gizlets without a release, or without a Waiter.
 */
export function scheduleRefreshIfStale(env: Env, g: GizletRow, ref: RepoRef, ctx?: Waiter): void {
  if (!ctx || isHostedKey(ref.key) || !g.latest_tag || isBlocked(g.visibility)) return;
  if (Date.now() - g.checked_at >= refreshAfterMs(env)) {
    ctx.waitUntil(refreshGizlet(env, ref, refreshAfterMs(env)).catch((e: unknown) => console.error("refresh failed", ref.key, e)));
  }
}

/**
 * The gizlet for a repository, indexing its latest release on first sight (installing by link
 * works for any repository with a release that Gizlet can read: public ones, and private ones
 * the GitHub App is installed on). Null when its latest release has no gizlet.toml.
 * Blocked gizlets are returned too; callers refuse them.
 *
 * A known gizlet is answered from the registry at once; with `ctx`, a view also refreshes it in
 * the background, at most once per REFRESH_AFTER_SECONDS however many views come in.
 */
export async function ensureGizlet(env: Env, ref: RepoRef, ctx?: Waiter): Promise<GizletRow | null> {
  const g = await env.DB.prepare("SELECT * FROM gizlets WHERE repo = ?").bind(ref.key).first<GizletRow>();
  // A hosted gizlet changes only when its developer submits a build: there is nothing to look up.
  if (isHostedKey(ref.key)) return g && (g.latest_tag || isBlocked(g.visibility)) ? g : null;
  if (g?.latest_tag) {
    scheduleRefreshIfStale(env, g, ref, ctx);
    return g;
  }
  if (g && isBlocked(g.visibility)) return g;
  if (!g && await isDeletedGizlet(env, ref.key)) return null;
  // Known repository whose releases all failed: don't refetch on every visit.
  if (g && Date.now() - g.checked_at < MISS_TTL_MS) return null;
  const miss = await env.DB.prepare("SELECT checked_at FROM misses WHERE repo = ?").bind(ref.key).first<{ checked_at: number }>();
  if (miss && Date.now() - miss.checked_at < MISS_TTL_MS) return null;
  if ((await strikeStatus(env, ownerKeyForGithub(ref.owner))).blocked) return null;
  try {
    const src = await reader(env, ref);
    const tag = await src.latestTag();
    if (!tag) throw new NotFound(`${ref.key} has no releases`);
    await indexRelease(env, ref, tag, { reader: src, info: await src.info() });
  } catch (e) {
    if (e instanceof RepeatInfringerError || e instanceof RemovedReleaseError) return null;
    if (e instanceof NotFound || e instanceof IndexError) {
      await env.DB.prepare("INSERT OR REPLACE INTO misses (repo, checked_at) VALUES (?, ?)").bind(ref.key, Date.now()).run();
      return null;
    }
    throw e;
  }
  const fresh = await env.DB.prepare("SELECT * FROM gizlets WHERE repo = ?").bind(ref.key).first<GizletRow>();
  return fresh?.latest_tag ? fresh : null;
}

/**
 * Bring a gizlet up to date with GitHub: the repository's casing and privacy, its latest release
 * (a new tag, or a changed gizlet.toml at the tag), and its score. GitHub's latest release is never
 * a pre-release, so development releases come only from publishing, and a repository with none
 * other is left as it is, its releases kept. Does nothing unless it was last
 * checked at least `olderThanMs` ago; the check time is claimed first, in one statement, so
 * concurrent views refresh it once. False when another refresh had it.
 *
 * A gizlet bound to a GitHub repository id is only refreshed from the repository with that id: when
 * the path now holds another repository (the old one deleted or moved, another created there), the
 * gizlet takes the new repository's id, so short links bound to the old one lead nowhere
 * (src/links.ts). When the path holds no repository GitHub shows (deleted, or made private for a
 * while) or GitHub cannot say, the gizlet keeps its id, so its links work again if it comes back,
 * and nothing is indexed this time.
 */
export async function refreshGizlet(env: Env, ref: RepoRef, olderThanMs: number): Promise<boolean> {
  const now = Date.now();
  const claim = await env.DB.prepare(`UPDATE gizlets SET checked_at = ? WHERE repo = ? AND checked_at <= ? AND ${notBlocked("gizlets")}`)
    .bind(now, ref.key, now - olderThanMs)
    .run();
  if (!claim.meta.changes) return false;
  if (isHostedKey(ref.key)) {
    // Nothing to read again; downloads still move its score.
    await rescore(env, ref.key);
    return true;
  }
  try {
    const src = await reader(env, ref);
    const [tag, info] = await Promise.all([src.latestTag(), src.info()]);
    const bound = await env.DB.prepare("SELECT repository_id FROM gizlets WHERE repo = ?").bind(ref.key).first<{ repository_id: number | null }>();
    if (bound?.repository_id != null) {
      // The app reads the repository with its id; the public web has none, so ask GitHub.
      const id = info ? info.id : await repositoryIdAt(env, ref);
      if (id === undefined || id === null) return true;
      if (id !== bound.repository_id) {
        // Another repository has the path. If the gizlet's own moved (renamed or transferred) before
        // that, it is indexed where it is now and keeps its id, so its links follow it.
        const moved = await repositoryById(env, bound.repository_id);
        if (moved === undefined) return true;
        if (moved) await keepMoved(env, ref, bound.repository_id, moved);
        await env.DB.prepare("UPDATE gizlets SET repository_id = ? WHERE repo = ?").bind(id, ref.key).run();
      }
    }
    if (info) {
      await env.DB.batch([
        env.DB.prepare("UPDATE gizlets SET private = ?, repository_id = coalesce(repository_id, ?), owner = ?, name_repo = ? WHERE repo = ?").bind(
          info.private ? 1 : 0,
          info.id,
          info.owner,
          info.name,
          ref.key,
        ),
      ]);
    }
    if (tag) {
      await indexRelease(env, ref, tag, { reader: src, info }).catch((e: unknown) => {
        if (!(e instanceof NotFound || e instanceof IndexError)) throw e;
      });
    }
  } finally {
    // Downloads move the score between releases.
    await rescore(env, ref.key);
  }
  return true;
}

/** Index the repository with GitHub id `id` at the path it has now, as that id's gizlet. */
async function keepMoved(env: Env, from: RepoRef, id: number, now: RepoInfo): Promise<void> {
  const ref = repoRef(now.owner, now.name);
  if (!ref || ref.key === from.key) return;
  const src = await reader(env, ref);
  const tag = await src.latestTag();
  if (tag) {
    await indexRelease(env, ref, tag, { reader: src, info: (await src.info()) ?? { ...now, id } }).catch((e: unknown) => {
      if (!(e instanceof NotFound || e instanceof IndexError)) throw e;
    });
  }
  await env.DB.prepare("UPDATE gizlets SET repository_id = ? WHERE repo = ? AND repository_id IS NULL").bind(id, ref.key).run();
}

/** Cron: refresh gizlets nobody viewed recently. */
export async function refreshStale(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(`SELECT owner, name_repo, repo FROM gizlets WHERE ${notBlocked("gizlets")} AND checked_at < ? ORDER BY checked_at LIMIT 40`)
    .bind(Date.now() - STALE_AFTER_MS)
    .all<{ owner: string; name_repo: string; repo: string }>();
  for (const g of results) {
    await refreshGizlet(env, { owner: g.owner, name: g.name_repo, key: g.repo }, STALE_AFTER_MS).catch((e: unknown) => console.error("refresh failed", g.repo, e));
  }
}

/**
 * The package to install, as `pickInstall` picks it, for the install API and the download
 * shortcut. When only releases indexed under another repository, or under none (from before
 * repository ids, or while GitHub could not say), would fit, the newest of them is indexed again
 * under the gizlet's id, which mirroring checks against the repository at the path now; until
 * then there is none, and the release is pending.
 */
export async function pickInstallRecovering(env: Env, g: GizletRow, target: string, tier: Tier, channel: Channel = "stable") {
  const pkg = await pickInstall(env, g.repo, target, tier, { channel });
  if (pkg || g.repository_id == null) return pkg;
  const { results } = await env.DB.prepare(
    `SELECT r.tag, r.version, r.source, p.tier FROM releases r JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision
      WHERE r.repo = ? AND p.target = ? AND r.status = 'ready' AND r.repository_id IS NOT ?`,
  )
    .bind(g.repo, target, g.repository_id)
    .all<{ tag: string; version: string; source: ReleaseSource; tier: Tier }>();
  const eligible = (p: { tag: string; version: string; source: ReleaseSource }) =>
    channel === "dev" ||
    (g.stable_tag != null &&
      (p.tag === g.stable_tag || p.tag === g.previous_stable_tag || (p.source === "github" && channelOf(p.version) === "stable")));
  const rank = (p: { tag: string }) =>
    channel !== "stable" ? 0 : p.tag === g.stable_tag ? 0 : p.tag === g.previous_stable_tag ? 1 : 2;
  const newest = results
    .filter((p) => tierRunsOn(p.tier, tier) && eligible(p))
    .sort((a, b) => rank(a) - rank(b) || compareVersions(b.version, a.version))[0];
  if (!newest) return null;
  const ref = { owner: g.owner, name: g.name_repo, key: g.repo };
  await indexRelease(env, ref, newest.tag, { repositoryId: g.repository_id }).catch((e: unknown) => console.error("re-index under the repository id failed", ref.key, e));
  return pickInstall(env, g.repo, target, tier, { channel });
}
