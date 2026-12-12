/** Runtime dependency validation and topological closure resolution (Schema 3). */
import { channelState, getGizlet, isRemoved, packageUrl, pickInstall } from "./db.ts";
import type { Env } from "./env";
import {
  channelOf,
  IndexError,
  packageDependencies,
  storedSpec,
  type Channel,
  type GizletToml,
  type PackageSpec,
  type Tier,
} from "./schema.ts";

export interface ResolvedRuntime {
  repo: string;
  repository_id: number | null;
  id: string;
  version: string;
  tag: string;
  file: string;
  target: string;
  tier: Tier;
  entry: string | null;
  mount_names?: string[];
  url: string;
  sha256: string;
  size: number;
}

export interface RuntimeProblem {
  status: 409 | 422;
  code: "not_ready" | "dependency_unavailable" | "dependency_cycle";
  message: string;
}

function findPackageSpec(spec: GizletToml, file: string, target: string, tier: Tier): PackageSpec | undefined {
  return spec.packages.find((p) => p.file === file) ?? spec.packages.find((p) => p.target === target && p.tier === tier);
}

/**
 * Resolve the topologically ordered, deduplicated transitive runtime closure for a package's
 * `runner` and `runtimes`, enforcing kind = "runtime", non-removed visibility, channel compatibility,
 * `runner` entry requirement, and acyclicity.
 */
export async function resolvePackageRuntimes(
  env: Env,
  rootRepo: string,
  rootPkg: Pick<PackageSpec, "runner" | "runtimes"> | undefined,
  target: string,
  tier: Tier,
  channel: Channel,
): Promise<{ runtimes: ResolvedRuntime[] } | { problem: RuntimeProblem }> {
  const direct = rootPkg ? packageDependencies(rootPkg) : [];
  if (!direct.length) return { runtimes: [] };

  const visiting = new Set<string>([rootRepo]);
  const visited = new Map<string, ResolvedRuntime>();
  const ordered: ResolvedRuntime[] = [];

  async function visit(repo: string, asRunner: boolean): Promise<RuntimeProblem | null> {
    if (visiting.has(repo)) {
      return { status: 422, code: "dependency_cycle", message: `runtime dependency cycle detected involving ${repo}` };
    }
    const cached = visited.get(repo);
    if (cached) {
      if (asRunner && !cached.entry) {
        return { status: 422, code: "dependency_unavailable", message: `runner ${repo} (${target} ${tier}) must declare an entry` };
      }
      return null;
    }

    const g = await getGizlet(env, repo);
    if (!g) {
      return { status: 422, code: "dependency_unavailable", message: `runtime dependency ${repo} is not published on Gizlet` };
    }
    if (isRemoved(g.visibility)) {
      return { status: 422, code: "dependency_unavailable", message: `runtime dependency ${repo} is ${g.visibility}` };
    }

    const picked = await pickInstall(env, repo, target, tier, { channel });
    if (!picked) {
      const state = await channelState(env, repo, channel);
      if (state.pending) {
        return { status: 409, code: "not_ready", message: `runtime ${repo} is still being checked` };
      }
      return {
        status: 422,
        code: "dependency_unavailable",
        message: `${repo} has no ready ${channel === "stable" ? "stable " : ""}runtime package for ${target} (${tier})`,
      };
    }

    const spec = storedSpec(picked.spec_json, repo);
    const pickedKind = picked.kind ?? spec.kind;
    if (pickedKind !== "runtime") {
      return { status: 422, code: "dependency_unavailable", message: `${repo} has kind "${pickedKind}", expected "runtime"` };
    }
    const pkgSpec = findPackageSpec(spec, picked.file, picked.target, picked.tier);
    const entry = (picked.entry || pkgSpec?.entry || "").trim() || null;
    if (asRunner && !entry) {
      return { status: 422, code: "dependency_unavailable", message: `runner ${repo} (${target} ${tier}) must declare an entry` };
    }

    visiting.add(repo);
    for (const child of pkgSpec ? packageDependencies(pkgSpec) : []) {
      const childProblem = await visit(child, false);
      if (childProblem) return childProblem;
    }
    visiting.delete(repo);

    const item: ResolvedRuntime = {
      repo,
      repository_id: picked.repository_id,
      id: picked.app_id,
      version: picked.version,
      tag: picked.tag,
      file: picked.file,
      target: picked.target,
      tier: picked.tier,
      entry,
      ...(pkgSpec?.mount_names?.length ? { mount_names: pkgSpec.mount_names } : {}),
      url: packageUrl(env, picked),
      sha256: picked.sha256,
      size: picked.size,
    };
    visited.set(repo, item);
    ordered.push(item);
    return null;
  }

  for (const dep of direct) {
    const problem = await visit(dep, Boolean(rootPkg?.runner && dep === rootPkg.runner));
    if (problem) return { problem };
  }
  return { runtimes: ordered };
}

/**
 * Validate every package in `spec` at publish / hosted-submit / promote time: all declared `runner`
 * and `runtimes` must resolve to ready, non-removed runtimes on the matching channel (`stable`
 * releases require `stable` runtimes; `dev` allows `stable` or `dev`), `runner` must declare `entry`,
 * and dependency cycles are rejected. Throws `IndexError` on failure.
 */
export async function validateSpecDependencies(env: Env, selfRepo: string, spec: GizletToml, explicitChannel?: Channel): Promise<void> {
  const channel = explicitChannel ?? channelOf(spec.version);
  for (const pkg of spec.packages) {
    const res = await resolvePackageRuntimes(env, selfRepo, pkg, pkg.target, pkg.tier, channel);
    if ("problem" in res) throw new IndexError(res.problem.message);
  }
}
