/**
 * Batched update checking for `POST /api/v1/updates`.
 *
 * Replaces per-item sequential D1 round-trips with constant-round-trip `env.DB.batch` queries:
 * - Wave 1: all referenced `gizlets` + ready, tier-compatible `packages` in one transaction.
 * - Wave 2 (only if needed): missing direct runtime dependencies, `stable_tag` readiness checks,
 *   and `release_assets` for split packages that actually offer an update, combined in one batch.
 * - Wave 3+ (only if newly fetched runtimes declare deeper unloaded transitive runtimes): one
 *   batched lookup per extra dependency depth.
 */
import {
  gizletsBatchStmt,
  installCandidatesBatchStmt,
  installTags,
  isBlocked,
  loadGizletsAndCandidatesBatch,
  packageJson,
  releaseAssetKey,
  releaseAssetsBatchStmt,
  selectInstallCandidate,
  stableReadyReposBatchStmt,
  summary,
  type GizletRow,
  type InstallCandidate,
  type ReleaseAssetRow,
  type ReleaseAssetTarget,
  type Visibility,
} from "./db.ts";
import type { Env } from "./env";
import { minUnprivileged } from "./no-root.ts";
import { parseRepoAddress, type RepoRef } from "./repo.ts";
import { collectMissingRuntimeRepos, resolvePackageRuntimesFromCache, type ResolvedRuntime } from "./runtimes.ts";
import {
  compareVersions,
  packageDependencies,
  storedSpec,
  type Channel,
  type PackageSpec,
  type SplitLevel,
  type Tier,
} from "./schema.ts";

export interface InstalledCheckItem {
  repo: string;
  repository_id: number | null;
  id: string;
  version: string;
  channel: Channel | null;
}

export interface CheckUpdatesOptions {
  target: string;
  tier: Tier;
  maxSplit: SplitLevel;
  installed: readonly InstalledCheckItem[];
  hosts: readonly string[];
  /** Invoked at most once per unique known gizlet so callers can schedule a background refresh. */
  onKnownGizlet?: (g: GizletRow, ref: RepoRef) => void;
}

export async function checkInstalledUpdates(
  env: Env,
  opts: CheckUpdatesOptions,
): Promise<Array<Record<string, unknown>>> {
  const { target, tier, maxSplit, installed, hosts, onKnownGizlet } = opts;
  if (!installed.length) return [];

  const parsed = installed.map((one) => {
    const r = parseRepoAddress(one.repo, hosts);
    const minimum = r ? minUnprivileged(r.key, one.version) : null;
    const base = {
      repo: r?.key ?? one.repo,
      repository_id: one.repository_id,
      id: one.id,
      installed: one.version,
      ...(one.channel ? { channel: one.channel } : {}),
      ...(minimum ? { min_unprivileged: minimum } : {}),
    };
    return { one, r, base };
  });

  // Round-trip 1: load all referenced gizlets and their ready, tier-compatible packages in one D1 batch.
  const uniqueRepos = [...new Set(parsed.map((p) => p.r?.key).filter((k): k is string => Boolean(k)))];
  const { gizlets: gizletsMap, candidates: candidatesMap } = await loadGizletsAndCandidatesBatch(
    env,
    uniqueRepos,
    target,
    tier,
  );
  const loadedRepos = new Set<string>(uniqueRepos);
  const refreshed = new Set<string>();

  type PreparedEntry =
    | { done: Record<string, unknown> }
    | {
        done?: undefined;
        one: InstalledCheckItem;
        base: (typeof parsed)[number]["base"];
        g: GizletRow;
        about: {
          name: string;
          names: Record<string, string>;
          category: string | null;
          tags: string[];
          platform?: string;
          color: string | null;
          visibility: Visibility;
          device_icon_url: string | null;
        };
        channel: Channel;
        pkg: InstallCandidate | null;
        pkgSpec: PackageSpec | undefined;
        cmp: number;
      };

  const stableCheckRepos: string[] = [];
  const assetTargets: ReleaseAssetTarget[] = [];
  const runtimePending: { repo: string; channel: Channel }[] = [];

  const prepared: PreparedEntry[] = parsed.map(({ one, r, base }) => {
    // Only gizlets the registry knows: a device installed each from one, so nothing is indexed here.
    const known = r ? (gizletsMap.get(r.key) ?? null) : null;
    if (known && isBlocked(known.visibility)) {
      return { done: { ...base, status: known.visibility } };
    }
    const g = r && known?.latest_tag ? known : null;
    if (!r || !g) {
      return { done: { ...base, status: "not_found" } };
    }
    if (onKnownGizlet && !refreshed.has(r.key)) {
      refreshed.add(r.key);
      onKnownGizlet(g, r);
    }
    // Installed without GitHub's id for its repository: nothing says the path still holds it, so
    // it is updated only by installing it again, which the user chooses.
    if (one.repository_id === null) {
      return { done: { ...base, status: "unverified" } };
    }
    // The path now holds another GitHub repository (the one installed from was renamed or deleted
    // and someone else took its name): it never updates what the device installed.
    if (g.repository_id !== one.repository_id) {
      return { done: { ...base, status: "repository_changed" } };
    }
    // `installCandidatesBatchStmt` checked `releases.repository_id IS gizlets.repository_id` in the
    // same transaction, and `selectInstallCandidate` verifies `repositoryId` against the device's id.
    const channel = one.channel ?? "stable";
    const pkg = selectInstallCandidate(candidatesMap.get(g.repo) ?? [], tier, { repositoryId: one.repository_id, channel });
    const s = summary(env, g);
    const pkgFullSpec = pkg?.spec_json ? storedSpec(pkg.spec_json, g.repo) : null;
    const tags = pkg ? installTags(g, pkg.kind, pkgFullSpec) : s.tags;
    const about = {
      name: s.name,
      names: s.names,
      category: s.category,
      tags,
      ...(s.platform ? { platform: s.platform } : {}),
      color: s.color,
      visibility: s.visibility,
      device_icon_url: s.device_icon_url,
    };
    const pkgSpec = pkg
      ? (pkgFullSpec?.packages.find((p) => p.file === pkg.file) ?? pkgFullSpec?.packages.find((p) => p.target === pkg.target && p.tier === pkg.tier))
      : undefined;
    const cmp = pkg ? compareVersions(pkg.version, one.version) : 0;

    if (!pkg) {
      if (one.channel === "stable" && g.stable_tag !== null) {
        stableCheckRepos.push(g.repo);
      }
      return { one, base, g, about, channel, pkg: null, pkgSpec: undefined, cmp: 0 };
    }
    if (pkg.app_id !== one.id) {
      return { done: { ...base, ...about, status: "id_changed", version: pkg.version } };
    }
    for (const dep of pkgSpec ? packageDependencies(pkgSpec) : []) {
      runtimePending.push({ repo: dep, channel });
    }
    const pkgSplit = pkg.split ?? 0;
    const offersUpdate = pkg.version !== one.version && (cmp > 0 || one.channel === "stable");
    if (offersUpdate && pkgSplit >= 1 && pkgSplit <= maxSplit) {
      assetTargets.push({ repo: g.repo, tag: pkg.tag, revision: pkg.revision });
    }
    return { one, base, g, about, channel, pkg, pkgSpec, cmp };
  });

  // Round-trip 2 (if needed): fetch Wave-1 missing runtimes, stable-ready checks, and needed
  // split `release_assets` together in one D1 batch.
  const expandedRuntimes = new Set<string>();
  const wave1Runtimes = collectMissingRuntimeRepos(runtimePending, tier, loadedRepos, expandedRuntimes, gizletsMap, candidatesMap);
  const stableReadyRepos = new Set<string>();
  const releaseAssetsMap = new Map<string, ReleaseAssetRow[]>();

  const stmts: D1PreparedStatement[] = [];
  let rtGizletsIdx = -1;
  let rtCandidatesIdx = -1;
  let stableIdx = -1;
  let assetsIdx = -1;
  if (wave1Runtimes.length) {
    rtGizletsIdx = stmts.length;
    stmts.push(gizletsBatchStmt(env, wave1Runtimes));
    rtCandidatesIdx = stmts.length;
    stmts.push(installCandidatesBatchStmt(env, wave1Runtimes, target, tier));
  }
  if (stableCheckRepos.length) {
    stableIdx = stmts.length;
    stmts.push(stableReadyReposBatchStmt(env, stableCheckRepos));
  }
  if (assetTargets.length) {
    assetsIdx = stmts.length;
    stmts.push(releaseAssetsBatchStmt(env, assetTargets));
  }
  if (stmts.length) {
    const batchResults = await env.DB.batch(stmts);
    if (wave1Runtimes.length) {
      for (const repo of wave1Runtimes) loadedRepos.add(repo);
      for (const row of (batchResults[rtGizletsIdx]?.results ?? []) as GizletRow[]) {
        gizletsMap.set(row.repo, row);
      }
      for (const row of (batchResults[rtCandidatesIdx]?.results ?? []) as InstallCandidate[]) {
        const list = candidatesMap.get(row.repo);
        if (list) list.push(row);
        else candidatesMap.set(row.repo, [row]);
      }
    }
    if (stableIdx >= 0) {
      for (const row of (batchResults[stableIdx]?.results ?? []) as { repo: string }[]) {
        stableReadyRepos.add(row.repo);
      }
    }
    if (assetsIdx >= 0) {
      for (const row of (batchResults[assetsIdx]?.results ?? []) as ReleaseAssetRow[]) {
        const key = releaseAssetKey(row.repo, row.tag, row.revision);
        const list = releaseAssetsMap.get(key);
        if (list) list.push(row);
        else releaseAssetsMap.set(key, [row]);
      }
    }
  }

  // Extra waves (only when newly loaded runtimes declare deeper unloaded transitive runtimes).
  while (runtimePending.length) {
    const nextRuntimes = collectMissingRuntimeRepos(runtimePending, tier, loadedRepos, expandedRuntimes, gizletsMap, candidatesMap);
    if (!nextRuntimes.length) break;
    const more = await loadGizletsAndCandidatesBatch(env, nextRuntimes, target, tier);
    for (const repo of nextRuntimes) loadedRepos.add(repo);
    for (const [k, v] of more.gizlets) gizletsMap.set(k, v);
    for (const [k, v] of more.candidates) candidatesMap.set(k, v);
  }

  // Build responses in the exact input order with zero further D1 round-trips.
  const gizlets: Array<Record<string, unknown>> = [];
  for (const entry of prepared) {
    if (entry.done) {
      gizlets.push(entry.done);
      continue;
    }
    const { one, base, g, about, channel, pkg, pkgSpec, cmp } = entry;
    if (!pkg) {
      if (one.channel === "stable" && !stableReadyRepos.has(g.repo)) {
        gizlets.push({ ...base, ...about, status: "current", version: one.version });
      } else {
        gizlets.push({ ...base, ...about, status: "no_package" });
      }
      continue;
    }
    const closure = resolvePackageRuntimesFromCache(env, g.repo, pkgSpec, target, tier, channel, gizletsMap, candidatesMap);
    const releaseAssets = releaseAssetsMap.get(releaseAssetKey(g.repo, pkg.tag, pkg.revision)) ?? [];
    const update = (p: InstallCandidate, runtimes: ResolvedRuntime[], extra: { downgrade?: true } = {}) => {
      if ((p.split ?? 0) > maxSplit) {
        gizlets.push({ ...base, ...about, repository_id: p.repository_id, status: "launcher_upgrade_required", version: p.version });
        return;
      }
      gizlets.push({
        ...base,
        ...about,
        repository_id: p.repository_id,
        status: "update",
        version: p.version,
        tag: p.tag,
        kind: p.kind,
        package: packageJson(env, p, pkgSpec, releaseAssets),
        runtimes,
        ...extra,
      });
    };
    // Explicit stable_tag comparison: exact version match is current; newer is update; when the
    // client explicitly requests channel = "stable", any older target (switch from dev or stable
    // pointer rollback) is offered as an update with downgrade: true.
    if (pkg.version === one.version) {
      gizlets.push({ ...base, ...about, status: "current", version: pkg.version, runtimes: "runtimes" in closure ? closure.runtimes : [] });
    } else if (cmp > 0) {
      if ("problem" in closure) gizlets.push({ ...base, ...about, status: "no_package" });
      else update(pkg, closure.runtimes);
    } else if (one.channel === "stable") {
      if ("problem" in closure) gizlets.push({ ...base, ...about, status: "no_package" });
      else update(pkg, closure.runtimes, cmp < 0 ? { downgrade: true } : {});
    } else {
      gizlets.push({ ...base, ...about, status: "current", version: pkg.version, runtimes: "runtimes" in closure ? closure.runtimes : [] });
    }
  }
  return gizlets;
}
