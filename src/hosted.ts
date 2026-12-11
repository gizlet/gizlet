/**
 * Hosted gizlets (docs/hosted-publish.md): `gizlet.io/<owner>/<slug>`, published by uploading
 * packages instead of from a GitHub Release. Gizlet keeps their next version and build number.
 * A build is opened with its gizlet.toml and the sha256 of every file, the missing blobs are
 * uploaded in parts, and submitting it indexes the release `v<next>-dev.<build>` like any other
 * (src/registry.ts), read from the uploads by HostedReader (src/hosted-reader.ts), whose packages
 * carry the tag's version. Publishing a stable release indexes `v<next>` from the same build.
 * Their releases are checked, mirrored, listed and installed like GitHub gizlets' releases.
 */
import type { Pool } from "pg";
import { githubAccount, type AccountUser } from "./account";
import { dlUrl, getGizlet, isRemoved, parse, shownReason, type GizletRow, type PackageRow, type ReleaseSource } from "./db";
import { assertIndexingAllowed, ownerKeyForUser, RemovedReleaseError, RepeatInfringerError, strikeStatus } from "./dmca";
import { claimLink, currentLink, currentLinks, getLink, gizletKey, LINK_MAX, linkProblem, minLengthOf, normalizeLinkId, shortUrl, type LinkProblem } from "./links";
import type { Env } from "./env";
import { canManage, githubUser, appCanManage, repoDetails, userRepoList, UpstreamError, UserTokenRejected } from "./github";
import { KEEP_HOSTED, nextPatch } from "./hosted-keep";
import { HostedReader } from "./hosted-reader";
import { PromotedReader, type PromotedArtSource, type PromotedPackageSource } from "./promoted-reader";
import { deleteGizlet, indexRelease } from "./registry";
import { artKey, deletePrefix, PROMOTION_RESERVE_TTL_MS } from "./r2";
import { hostedRef, isHostedKey, pagePath, repoRef, slugOk, type RepoRef } from "./repo";
import { channelOf, compareVersions, IndexError, MAX_PACKAGE_BYTES, MAX_TOML_BYTES, packageFile, parseGizletToml, platformOf, storedSpec, type GizletToml, type Platform, type Tier } from "./schema";
import { MAX_WEB_PACKAGE, WEB_TARGET } from "./check";

/** Every part of a blob but its last is this long: under Workers' request limit, over R2's 5 MiB minimum. */
export const DEFAULT_PART_SIZE = 64 * 1024 * 1024;
const BUILD_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_HOSTED = 20;
const MAX_BUILDS_PER_DAY = 50;
const MAX_ART_BYTES = 10 * 1024 * 1024;
/** Bounded cache for revalidating a bound GitHub repository's default branch during a multi-part upload. */
const BRANCH_CACHE_MS = 60 * 1000;
/** Hosted gizlets' repository ids start here, far above GitHub's. */
const REPOSITORY_ID_BASE = 1_000_000_000_000;
const ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/;
const SHA256 = /^[0-9a-f]{64}$/;
const NEXT_VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
/** Plain release version without prerelease/build suffix or double dots, matching version.sh for GitHub gizlets. */
const PLAIN_VERSION = /^(?=.{1,48}$)[0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*$/;

const LINK_PROBLEM_MESSAGES: Record<LinkProblem, string> = {
  format: "an id is lowercase letters, digits and single hyphens, starting with a letter and ending with a letter or digit",
  reserved: "that id is reserved",
  too_short: "that id is too short",
  too_long: `an id has at most ${LINK_MAX} characters`,
};

export const SOURCES = ["web", "macos", "windows", "script", "api-key", "github-actions"] as const;
export type Source = (typeof SOURCES)[number];

export interface HostedRow {
  repo: string;
  owner_user_id: string;
  owner: string;
  slug: string;
  app_id: string;
  name: string;
  repository_id: number;
  version: string;
  next_build: number;
  promoting_tag: string | null;
  promoting_at: number | null;
  github_repository_id: number | null;
  github_repo: string | null;
  github_private: number | null;
  github_default_branch: string | null;
  github_branch_checked_at: number | null;
  github_bound_by: string | null;
  github_bound_at: number | null;
  created_at: number;
  deleted_at: number | null;
}

interface BuildRow {
  repo: string;
  build: number;
  version: string;
  status: "uploading" | "submitted" | "expired";
  toml: string;
  source: Source;
  commit_sha: string | null;
  created_by: string | null;
  created_at: number;
  expires_at: number;
  submitted_at: number | null;
}

/** A refusal the API answers as `{"error": {"code", "message", ...extra}}`. */
export class HostedProblem extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 410 | 422 | 429 | 502,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const partSize = (env: Env) => {
  const n = Number.parseInt(env.HOSTED_PART_SIZE ?? "", 10);
  return Number.isSafeInteger(n) && n >= 5 * 1024 * 1024 ? n : DEFAULT_PART_SIZE;
};

const iso = (ms: number) => new Date(ms).toISOString();
const baseOf = (version: string) => version.split("-")[0]!;

export async function getHosted(env: Env, repo: string): Promise<HostedRow | null> {
  return env.DB.prepare("SELECT * FROM hosted_gizlets WHERE repo = ? AND deleted_at IS NULL").bind(repo).first<HostedRow>();
}

/** The hosted gizlet a route names, for its owner; HostedProblem otherwise. */
export async function ownHosted(env: Env, ref: RepoRef | null, userId: string): Promise<HostedRow> {
  const row = ref && isHostedKey(ref.key) ? await getHosted(env, ref.key) : null;
  if (!row) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
  if (row.owner_user_id !== userId) throw new HostedProblem(403, "not_owner", "only its owner can publish this gizlet");
  return row;
}

// --- Reading gizlet.toml ------------------------------------------------------------------------

function parseToml(text: unknown, repo?: string): GizletToml {
  if (typeof text !== "string" || !text.trim()) throw new HostedProblem(422, "bad_toml", "gizlet_toml must be the text of gizlet.toml");
  if (new TextEncoder().encode(text).length > MAX_TOML_BYTES) throw new HostedProblem(422, "bad_toml", `gizlet.toml is larger than ${MAX_TOML_BYTES} bytes`);
  try {
    return parseGizletToml(text, repo);
  } catch (e) {
    if (e instanceof IndexError) throw new HostedProblem(422, "bad_toml", e.message);
    throw e;
  }
}

/** The repository paths gizlet.toml names, which a build uploads with its packages. */
export function artPaths(spec: GizletToml): string[] {
  return [...new Set([spec.icon, spec.cover, spec.pattern, ...spec.screenshots, ...Object.values(spec.about)].filter((f): f is string => !!f))];
}

/** POST /api/v1/hosted/inspect: what a gizlet.toml says, so clients need no TOML parser. */
export function inspect(text: unknown) {
  const spec = parseToml(text);
  return {
    id: spec.id,
    name: spec.name,
    version: spec.version,
    kind: spec.kind,
    platform: spec.platform ?? null,
    hosted: spec.hosted ?? null,
    files: artPaths(spec),
    packages: spec.packages.map((p) => ({
      target: p.target,
      tier: p.tier,
      entry: p.entry ?? null,
      platform: platformOf(p.target),
      ...(p.runner ? { runner: p.runner } : {}),
      ...(p.runtimes?.length ? { runtimes: p.runtimes } : {}),
      ...(p.args?.length ? { args: p.args } : {}),
      ...(p.payload ? { payload: p.payload } : {}),
      ...(p.mount_names?.length ? { mount_names: p.mount_names } : {}),
    })),
  };
}

// --- Creating and listing -----------------------------------------------------------------------

/** Whether an account may create hosted gizlets: a confirmed email, or a linked social sign-in. */
export const mayHost = (u: AccountUser) => Boolean(u.emailVerified || u.githubLogin || u.xLogin || u.discordUsername);

export async function createHosted(
  env: Env,
  user: AccountUser,
  handle: string,
  body: Record<string, unknown> | null,
  opts: { pool?: Pool; allowBindGithub?: boolean } = {},
): Promise<HostedRow> {
  if (!mayHost(user)) throw new HostedProblem(403, "unverified", "confirm your email address, or link GitHub, X or Discord, before creating a hosted gizlet");
  const strikes = await strikeStatus(env, ownerKeyForUser(user.id));
  if (strikes.blocked) {
    throw new HostedProblem(403, "repeat_infringer", "this account is suspended under Gizlet's repeat-infringer policy");
  }
  const rawGizletId = typeof body?.gizlet_id === "string" ? body.gizlet_id.trim() : "";
  const gizletId = rawGizletId ? normalizeLinkId(rawGizletId) : "";
  if (gizletId) {
    const min = minLengthOf(user.linkMinLength);
    const problem = linkProblem(gizletId, min);
    if (problem) {
      const code = problem === "reserved" ? "reserved" : problem === "too_short" ? "too_short" : "bad_link";
      const msg = problem === "too_short" ? `ids need at least ${min} characters` : LINK_PROBLEM_MESSAGES[problem];
      throw new HostedProblem(400, code, msg, { problem, min_length: min });
    }
    const takenLink = await getLink(env, gizletId);
    if (takenLink && (takenLink.expires_at === null || takenLink.expires_at > Date.now())) {
      throw new HostedProblem(409, "link_taken", `${gizletId} is already taken`);
    }
  }
  const slug = typeof body?.slug === "string" && body.slug.trim() ? body.slug.trim() : gizletId;
  if (!slugOk(slug)) throw new HostedProblem(400, "bad_slug", "slug may only use letters, digits and . _ -, 1 to 100 characters");
  const ref = hostedRef(handle, slug);
  if (!ref) throw new HostedProblem(400, "bad_slug", "this account's handle cannot own a hosted gizlet");
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (id.length > 128 || !ID.test(id)) throw new HostedProblem(400, "bad_id", "id must be reverse-DNS in lower case, such as io.gizlet.rocket-snail");
  const version = body?.version === undefined ? "0.1.0" : body.version;
  if (typeof version !== "string" || !NEXT_VERSION.test(version)) throw new HostedProblem(400, "bad_version", "version must be X.Y.Z");
  const name = typeof body?.name === "string" && body.name.trim() ? [...body.name.trim()].slice(0, 80).join("") : slug;

  const rawGithub = typeof body?.github_repo === "string" ? body.github_repo.trim() : "";
  let bound: { details: { id: number; owner: string; name: string; private: boolean; default_branch: string } } | null = null;
  if (rawGithub) {
    if (!opts.allowBindGithub || !opts.pool) {
      throw new HostedProblem(403, "browser_required", "use gizlet.io or the Launcher to bind a GitHub repository");
    }
    const { ref: ghRef, details } = await managedRepo(env, opts.pool, user.id, rawGithub);
    const store = await env.DB.prepare("SELECT 1 FROM gizlets WHERE repo = ? OR (repository_id = ? AND repo LIKE 'github.com/%') LIMIT 1").bind(ghRef.key, details.id).first();
    if (store) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already published to the Store from GitHub`);
    const existingBound = await env.DB.prepare("SELECT 1 FROM hosted_gizlets WHERE deleted_at IS NULL AND github_repository_id = ? LIMIT 1").bind(details.id).first();
    if (existingBound) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already bound to another hosted gizlet`);
    bound = { details };
  }

  const taken = await env.DB.prepare("SELECT repo FROM hosted_gizlets WHERE repo = ?").bind(ref.key).first();
  if (taken || (await env.DB.prepare("SELECT 1 FROM deleted_gizlets WHERE repo = ?").bind(ref.key).first())) {
    throw new HostedProblem(409, "exists", `${ref.key} is already taken; choose another slug`);
  }
  const idTaken = await env.DB.prepare(
    "SELECT 1 FROM gizlets WHERE app_id = ?1 UNION ALL SELECT 1 FROM hosted_gizlets WHERE app_id = ?1 AND deleted_at IS NULL LIMIT 1",
  )
    .bind(id)
    .first();
  if (idTaken) throw new HostedProblem(409, "id_taken", `${id} is already another gizlet's id; change the id in gizlet.toml`);
  const now = Date.now();
  const boundBy = bound ? (user.handle ?? user.githubLogin ?? user.name) : null;
  // The count and the insert in one statement, so concurrent creates cannot pass the limit.
  const res = await env.DB.prepare(
    `INSERT INTO hosted_gizlets (
       repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at,
       github_repository_id, github_repo, github_private, github_default_branch, github_branch_checked_at, github_bound_by, github_bound_at
     )
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, (SELECT coalesce(max(repository_id), ?7) + 1 FROM hosted_gizlets), ?8, ?9,
       ?11, ?12, ?13, ?14, ?15, ?16, ?17
     WHERE (SELECT count(*) FROM hosted_gizlets WHERE owner_user_id = ?2 AND deleted_at IS NULL) < ?10`,
  )
    .bind(
      ref.key,
      user.id,
      handle,
      ref.name,
      id,
      name,
      REPOSITORY_ID_BASE - 1,
      version,
      now,
      MAX_HOSTED,
      bound?.details.id ?? null,
      bound ? `${bound.details.owner}/${bound.details.name}` : null,
      bound ? (bound.details.private ? 1 : 0) : null,
      bound?.details.default_branch ?? null,
      bound ? now : null,
      boundBy,
      bound ? now : null,
    )
    .run()
    .catch((e: unknown) => {
      if (String(e).includes("github_repository_id")) {
        throw new HostedProblem(409, "repo_taken", `${bound?.details.owner}/${bound?.details.name} is already bound to another hosted gizlet`);
      }
      if (String(e).includes("UNIQUE")) throw new HostedProblem(409, "exists", `${ref.key} is already taken; choose another slug`);
      throw e;
    });
  if (!res.meta.changes) throw new HostedProblem(409, "too_many_gizlets", `an account can have ${MAX_HOSTED} hosted gizlets; delete one first`);
  const created = (await getHosted(env, ref.key))!;
  if (gizletId) {
    let claimed: Awaited<ReturnType<typeof claimLink>>;
    try {
      claimed = await claimLink(env, { repo: created.repo, repository_id: created.repository_id }, gizletId, user.id);
    } catch (e) {
      await env.DB.prepare("DELETE FROM hosted_gizlets WHERE repo = ?").bind(created.repo).run().catch(() => {});
      throw e;
    }
    if (!claimed.ok) {
      await env.DB.prepare("DELETE FROM hosted_gizlets WHERE repo = ?").bind(created.repo).run().catch(() => {});
      throw new HostedProblem(409, "link_taken", `${gizletId} is already taken`);
    }
  }
  return created;
}

interface ReleaseLite {
  tag: string;
  version: string;
  status: "pending" | "mirroring" | "checking" | "ready" | "failed";
  error: string | null;
  published_at: number;
}

async function releasesOf(env: Env, repos: string[]): Promise<Map<string, ReleaseLite[]>> {
  const out = new Map<string, ReleaseLite[]>(repos.map((r) => [r, []]));
  if (!repos.length) return out;
  const { results } = await env.DB.prepare("SELECT repo, tag, version, status, error, published_at FROM releases WHERE repo IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(repos))
    .all<ReleaseLite & { repo: string }>();
  for (const r of results) out.get(r.repo)?.push(r);
  return out;
}

const newestReady = (rels: ReleaseLite[], channel: "stable" | "dev") =>
  rels.filter((r) => r.status === "ready" && channelOf(r.version) === channel).sort((a, b) => compareVersions(b.version, a.version))[0]?.tag ?? null;

const shareUrl = (env: Env, repo: string) => `${env.SITE_ORIGIN}${pagePath(repo)}`;

/** GET /api/v1/hosted: the account's hosted gizlets. */
export async function listHosted(env: Env, userId: string) {
  const { results } = await env.DB.prepare("SELECT * FROM hosted_gizlets WHERE owner_user_id = ? AND deleted_at IS NULL ORDER BY created_at").bind(userId).all<HostedRow>();
  const repos = results.map((r) => r.repo);
  const [rels, links] = await Promise.all([
    releasesOf(env, repos),
    currentLinks(env, results.map((r) => ({ repo: r.repo, repository_id: r.repository_id }))),
  ]);
  const shown = new Map<string, { name: string; icon: string | null; latest_tag: string | null }>();
  if (repos.length) {
    const { results: g } = await env.DB.prepare("SELECT repo, name, icon, latest_tag FROM gizlets WHERE repo IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(repos))
      .all<{ repo: string; name: string; icon: string | null; latest_tag: string | null }>();
    for (const row of g) shown.set(row.repo, row);
  }
  return {
    gizlets: results.map((r) => {
      const g = shown.get(r.repo);
      const id = links.get(r.repo) ?? null;
      return {
        repo: r.repo,
        owner: r.owner,
        slug: r.slug,
        id: r.app_id,
        name: g?.name ?? r.name,
        icon_url: g?.icon && g.latest_tag ? `${env.DL_ORIGIN}/${r.repo}/${encodeURIComponent(g.latest_tag)}/${g.icon}` : null,
        version: r.version,
        next_build: r.next_build,
        stable: newestReady(rels.get(r.repo)!, "stable"),
        dev: newestReady(rels.get(r.repo)!, "dev"),
        github: r.github_repo ? `github.com/${r.github_repo}` : null,
        gizlet_id: id,
        short_link: id,
        short_url: id ? shortUrl(env, id) : null,
        share_url: shareUrl(env, r.repo),
      };
    }),
  };
}

// --- The state the publish consoles show -----------------------------------------------------------

const RELEASE_STATUS = { pending: "checking", mirroring: "checking", checking: "checking", ready: "ready", failed: "failed" } as const;

export async function hostedState(env: Env, row: HostedRow) {
  const now = Date.now();
  const [rels, builds, tags, files, g] = await Promise.all([
    releasesOf(env, [row.repo]).then((m) => m.get(row.repo)!),
    env.DB.prepare("SELECT * FROM hosted_builds WHERE repo = ? ORDER BY build DESC LIMIT 100").bind(row.repo).all<BuildRow>().then((r) => r.results),
    env.DB.prepare("SELECT tag, build FROM hosted_tags WHERE repo = ?").bind(row.repo).all<{ tag: string; build: number }>().then((r) => r.results),
    env.DB.prepare("SELECT build, target FROM hosted_build_files WHERE repo = ? AND kind = 'package'").bind(row.repo).all<{ build: number; target: string }>().then((r) => r.results),
    env.DB.prepare("SELECT repository_id, visibility, visibility_reason, latest_tag FROM gizlets WHERE repo = ?")
      .bind(row.repo)
      .first<{ repository_id: number | null; visibility: string; visibility_reason: string | null; latest_tag: string | null }>(),
  ]);
  const byNumber = new Map(builds.map((b) => [b.build, b]));
  const buildOf = new Map(tags.map((t) => [t.tag, t.build]));
  const platforms = (n: number): Platform[] => {
    const order: Platform[] = ["gizlet-os", "windows", "macos", "web"];
    const have = new Set(files.filter((f) => f.build === n).map((f) => platformOf(f.target)));
    return order.filter((p) => have.has(p));
  };
  const source = (b: BuildRow | undefined) => (b ? { kind: b.source, ...(b.commit_sha ? { commit: b.commit_sha } : {}) } : { kind: "web" as Source });
  const activePromotion = Boolean(row.promoting_tag && now - (row.promoting_at ?? 0) < PROMOTION_RESERVE_TTL_MS);
  const stableBusy = activePromotion || rels.some((r) => channelOf(r.version) === "stable" && RELEASE_STATUS[r.status] === "checking");

  const entries: Record<string, unknown>[] = [];
  for (const b of builds) {
    if (b.status !== "uploading" || b.expires_at <= now) continue;
    entries.push({
      build: b.build, tag: `v${b.version}-dev.${b.build}`, version: `${b.version}-dev.${b.build}`, channel: "dev", status: "uploading", role: "pending",
      promotable: false, source: source(b), platforms: platforms(b.build), error: null, created_at: iso(b.created_at), expires_at: iso(b.expires_at),
    });
  }
  for (const channel of ["dev", "stable"] as const) {
    const mine = rels.filter((r) => channelOf(r.version) === channel && buildOf.has(r.tag)).sort((a, b) => compareVersions(b.version, a.version));
    let ready = 0;
    for (const r of mine) {
      const status = RELEASE_STATUS[r.status];
      const n = buildOf.get(r.tag)!;
      const b = byNumber.get(n);
      let role: string;
      if (status === "checking") role = "pending";
      else if (status === "failed") role = "failed";
      else role = channel === "dev" ? (ready++ === 0 ? "latest" : "spare") : ready++ === 0 ? "stable" : "previous_stable";
      entries.push({
        build: n, tag: r.tag, version: r.version, channel, status, role,
        promotable: channel === "dev" && status === "ready" && baseOf(r.version) === row.version && !stableBusy,
        source: source(b), platforms: platforms(n), error: status === "failed" ? r.error : null,
        created_at: iso(channel === "dev" && b ? b.created_at : r.published_at),
      });
    }
  }
  const link = await env.DB.prepare("SELECT id FROM links WHERE expires_at IS NULL AND gizlet IN (?, ?) ORDER BY created_at DESC LIMIT 1")
    .bind(gizletKey({ repo: row.repo, repository_id: row.repository_id }), `repo:${row.repo}`)
    .first<{ id: string }>();
  const shown = g?.latest_tag
    ? await env.DB.prepare("SELECT name, icon FROM gizlets WHERE repo = ?").bind(row.repo).first<{ name: string; icon: string | null }>()
    : null;
  return {
    kind: "hosted" as const,
    repo: row.repo,
    owner: row.owner,
    slug: row.slug,
    id: row.app_id,
    name: shown?.name ?? row.name,
    icon_url: shown?.icon && g?.latest_tag ? dlUrl(env, row.repo, g.latest_tag, shown.icon) : null,
    repository_id: row.repository_id,
    version: row.version,
    next_build: row.next_build,
    stable: newestReady(rels, "stable"),
    dev: newestReady(rels, "dev"),
    github: row.github_repository_id
      ? { repo: `github.com/${row.github_repo}`, repository_id: row.github_repository_id, private: row.github_private === 1, bound_by: row.github_bound_by, bound_at: iso(row.github_bound_at ?? row.created_at) }
      : null,
    short_link: link?.id ?? null,
    gizlet_id: link?.id ?? null,
    short_url: link?.id ? shortUrl(env, link.id) : null,
    share_url: shareUrl(env, row.repo),
    visibility: g?.visibility ?? null,
    visibility_reason: g?.visibility_reason ?? null,
    taken_down: g ? isRemoved(g.visibility) : false,
    can_manage: g ? !isRemoved(g.visibility) : true,
    builds: entries,
  };
}

/** Unified management state for a GitHub-based gizlet (github.com/<owner>/<repo>). */
export async function repoManageState(env: Env, g: GizletRow, canManageRepo: boolean) {
  const now = Date.now();
  const [rels, builds, tags, files, promoted, uploadState, linkId] = await Promise.all([
    env.DB.prepare("SELECT tag, version, status, error, warnings, spec_json, source, mirrored, published_at FROM releases WHERE repo = ? ORDER BY published_at DESC LIMIT 100")
      .bind(g.repo)
      .all<{ tag: string; version: string; status: ReleaseLite["status"]; error: string | null; warnings: string; spec_json: string; source: ReleaseSource; mirrored: number; published_at: number }>()
      .then((r) => r.results),
    env.DB.prepare("SELECT * FROM hosted_builds WHERE repo = ? ORDER BY build DESC LIMIT 100").bind(g.repo).all<BuildRow>().then((r) => r.results),
    env.DB.prepare("SELECT tag, build FROM hosted_tags WHERE repo = ?").bind(g.repo).all<{ tag: string; build: number }>().then((r) => r.results),
    env.DB.prepare("SELECT build, target FROM hosted_build_files WHERE repo = ? AND kind = 'package'").bind(g.repo).all<{ build: number; target: string }>().then((r) => r.results),
    env.DB.prepare("SELECT tag, source_tag FROM promoted_releases WHERE repo = ?").bind(g.repo).all<{ tag: string; source_tag: string }>().then((r) => r.results),
    env.DB.prepare("SELECT next_build, promoting_tag, promoting_at FROM repo_upload_state WHERE repo = ?")
      .bind(g.repo)
      .first<{ next_build: number; promoting_tag: string | null; promoting_at: number | null }>(),
    currentLink(env, g),
  ]);

  const byNumber = new Map(builds.map((b) => [b.build, b]));
  const buildOf = new Map(tags.map((t) => [t.tag, t.build]));
  const promotedFrom = new Map(promoted.map((p) => [p.tag, p.source_tag]));
  const platformsFromSpec = (specJson: string): Platform[] => {
    const order: Platform[] = ["gizlet-os", "windows", "macos", "web"];
    try {
      const spec = storedSpec(specJson, g.repo);
      const have = new Set(spec.packages.map((p) => platformOf(p.target)));
      return order.filter((p) => have.has(p));
    } catch {
      return [];
    }
  };
  const platformsFromBuild = (n: number): Platform[] => {
    const order: Platform[] = ["gizlet-os", "windows", "macos", "web"];
    const have = new Set(files.filter((f) => f.build === n).map((f) => platformOf(f.target)));
    return order.filter((p) => have.has(p));
  };

  const activePromotion = Boolean(uploadState?.promoting_tag && now - (uploadState.promoting_at ?? 0) < PROMOTION_RESERVE_TTL_MS);
  const stableBusy = activePromotion || rels.some((r) => channelOf(r.version) === "stable" && RELEASE_STATUS[r.status] === "checking");
  const readyStables = rels.filter((r) => channelOf(r.version) === "stable" && r.status === "ready").sort((a, b) => compareVersions(b.version, a.version));
  const readyStableTags = new Set(readyStables.map((r) => r.tag));
  const highestStable = readyStables[0]?.version ?? null;
  const takenDown = isRemoved(g.visibility);

  const suggestStable = (devVersion: string): string => {
    const base = baseOf(devVersion);
    if (!readyStableTags.has(`v${base}`)) return base;
    if (highestStable && NEXT_VERSION.test(highestStable)) return nextPatch(highestStable);
    return base;
  };

  const entries: Record<string, unknown>[] = [];
  for (const b of builds) {
    if (b.status !== "uploading" || b.expires_at <= now) continue;
    entries.push({
      build: b.build,
      tag: `v${b.version}-dev.${b.build}`,
      version: `${b.version}-dev.${b.build}`,
      channel: "dev",
      status: "uploading",
      role: "pending",
      promotable: false,
      default_stable_version: null,
      source: { kind: b.source, ...(b.commit_sha ? { commit: b.commit_sha } : {}) },
      platforms: platformsFromBuild(b.build),
      error: null,
      created_at: iso(b.created_at),
      expires_at: iso(b.expires_at),
    });
  }
  for (const channel of ["dev", "stable"] as const) {
    const mine = rels.filter((r) => channelOf(r.version) === channel).sort((a, b) => compareVersions(b.version, a.version));
    let ready = 0;
    for (const r of mine) {
      const status = RELEASE_STATUS[r.status];
      const n = buildOf.get(r.tag) ?? null;
      const b = n != null ? byNumber.get(n) : undefined;
      const fromTag = promotedFrom.get(r.tag) ?? null;
      let role: string;
      if (status === "checking") role = "pending";
      else if (status === "failed") role = "failed";
      else role = channel === "dev" ? (ready++ === 0 ? "latest" : "spare") : ready++ === 0 ? "stable" : "previous_stable";
      const source =
        r.source === "promoted"
          ? { kind: "promoted", from_tag: fromTag }
          : r.source === "uploaded" && b
            ? { kind: b.source, ...(b.commit_sha ? { commit: b.commit_sha } : {}) }
            : { kind: "github-release" };
      const promotable = channel === "dev" && status === "ready" && r.mirrored === 1 && canManageRepo && !stableBusy && !takenDown;
      entries.push({
        build: n,
        tag: r.tag,
        version: r.version,
        channel,
        status,
        role,
        promotable,
        default_stable_version: promotable ? suggestStable(r.version) : null,
        source,
        platforms: platformsFromSpec(r.spec_json),
        error: status === "failed" ? r.error : null,
        warnings: parse<string[]>(r.warnings, []),
        created_at: iso(channel === "dev" && b ? b.created_at : r.published_at),
      });
    }
  }

  return {
    kind: "github" as const,
    repo: g.repo,
    owner: g.owner,
    slug: g.name_repo,
    id: g.app_id,
    name: g.name,
    icon_url: g.icon && g.latest_tag ? dlUrl(env, g.repo, g.latest_tag, g.icon) : null,
    repository_id: g.repository_id,
    version: highestStable ?? (g.version ? baseOf(g.version) : null),
    next_build: uploadState?.next_build ?? 1,
    stable: newestReady(rels, "stable"),
    dev: newestReady(rels, "dev"),
    github: { repo: `github.com/${g.owner}/${g.name_repo}`, repository_id: g.repository_id, private: g.private === 1, bound_by: null, bound_at: null },
    short_link: linkId,
    gizlet_id: linkId,
    short_url: linkId ? shortUrl(env, linkId) : null,
    share_url: shareUrl(env, g.repo),
    visibility: g.visibility,
    visibility_reason: shownReason(g),
    publish: g.publish !== 0,
    taken_down: takenDown,
    can_manage: canManageRepo && !takenDown,
    builds: entries,
  };
}

// --- Builds ----------------------------------------------------------------------------------

interface Wanted {
  sha256: string;
  size: number;
}

function wantedList<T>(value: unknown, what: string, check: (o: Record<string, unknown>, i: number) => T): T[] {
  if (!Array.isArray(value) || value.length > 64) throw new HostedProblem(422, "bad_file", `${what} must be a list of at most 64`);
  return value.map((o, i) => {
    if (!o || typeof o !== "object") throw new HostedProblem(422, "bad_file", `${what}[${i}] must be an object`);
    return check(o as Record<string, unknown>, i);
  });
}

function sizeAndSum(o: Record<string, unknown>, what: string, max: number): Wanted {
  if (typeof o.sha256 !== "string" || !SHA256.test(o.sha256)) throw new HostedProblem(422, "bad_file", `${what}: sha256 must be 64 lower-case hex digits`);
  if (typeof o.size !== "number" || !Number.isSafeInteger(o.size) || o.size < 1 || o.size > max) throw new HostedProblem(422, "bad_file", `${what}: size must be from 1 to ${max} bytes`);
  return { sha256: o.sha256, size: o.size };
}

export interface Opener {
  source: Source;
  commit?: string | null;
  /** The account, or `github:<repository id>` for GitHub Actions. */
  by: string;
}

/** Validate files and packages against gizlet.toml and existing blobs for a build upload. */
async function validateBuildBlobs(env: Env, repo: string, spec: GizletToml, body: Record<string, unknown> | null) {
  const art = wantedList(body?.files, "files", (o, i) => {
    if (typeof o.path !== "string") throw new HostedProblem(422, "bad_file", `files[${i}].path must be a repository path`);
    return { path: o.path, ...sizeAndSum(o, o.path, MAX_ART_BYTES) };
  });
  const expectedArt = artPaths(spec);
  const missingFile = expectedArt.filter((p) => !art.some((a) => a.path === p));
  if (missingFile.length) throw new HostedProblem(422, "missing_file", `gizlet.toml names ${missingFile.join(", ")}; upload ${missingFile.length > 1 ? "them" : "it"} with the build`, { files: missingFile });
  const extraFile = art.filter((a) => !expectedArt.includes(a.path)).map((a) => a.path);
  if (extraFile.length || new Set(art.map((a) => a.path)).size !== art.length) {
    throw new HostedProblem(422, "extra_file", `gizlet.toml does not name ${extraFile.join(", ") || "a file listed twice"}`, { files: extraFile });
  }

  const packages = wantedList(body?.packages, "packages", (o, i) => {
    if (typeof o.target !== "string" || (o.tier !== "lite" && o.tier !== "full")) throw new HostedProblem(422, "bad_file", `packages[${i}] needs its target and tier, from its manifest.json`);
    const max = o.target === WEB_TARGET ? MAX_WEB_PACKAGE : MAX_PACKAGE_BYTES;
    return { target: o.target, tier: o.tier as Tier, ...sizeAndSum(o, `packages[${i}]`, max) };
  });
  const key = (p: { target: string; tier: string }) => `${p.target} ${p.tier}`;
  const missingPackage = spec.packages.filter((p) => !packages.some((q) => key(q) === key(p))).map(key);
  if (missingPackage.length) throw new HostedProblem(422, "missing_package", `gizlet.toml lists ${missingPackage.join(", ")}; build and upload ${missingPackage.length > 1 ? "them" : "it"}`, { packages: missingPackage });
  const extraPackage = packages.filter((q) => !spec.packages.some((p) => key(p) === key(q))).map(key);
  if (extraPackage.length || new Set(packages.map(key)).size !== packages.length) {
    throw new HostedProblem(422, "extra_package", `gizlet.toml does not list ${extraPackage.join(", ") || "a package uploaded twice"}; add it to [[packages]] or leave it out`, { packages: extraPackage });
  }

  // The same bytes must have the same length everywhere, here and in what the gizlet stored before.
  const blobs = new Map<string, number>();
  for (const w of [...art, ...packages]) {
    if (blobs.has(w.sha256) && blobs.get(w.sha256) !== w.size) throw new HostedProblem(422, "bad_file", `two files share sha256 ${w.sha256} but not their size`);
    blobs.set(w.sha256, w.size);
  }
  const shas = [...blobs.keys()];
  const { results: stored } = await env.DB.prepare("SELECT sha256, size, complete FROM hosted_blobs WHERE repo = ? AND sha256 IN (SELECT value FROM json_each(?))")
    .bind(repo, JSON.stringify(shas))
    .all<{ sha256: string; size: number; complete: number }>();
  for (const s of stored) if (s.size !== blobs.get(s.sha256)) throw new HostedProblem(422, "bad_file", `${s.sha256} was uploaded before with another size`);
  return { art, packages, blobs, shas, stored, key };
}

/** POST H/builds: open a build for a hosted gizlet, answering which blobs still need uploading. */
export async function openBuild(env: Env, row: HostedRow, opener: Opener, body: Record<string, unknown> | null) {
  const spec = parseToml(body?.gizlet_toml, row.repo);
  if (spec.id !== row.app_id) throw new HostedProblem(422, "id_mismatch", `gizlet.toml's id is ${spec.id}, but ${row.repo} is ${row.app_id}`);
  if (spec.hosted && spec.hosted !== row.repo) throw new HostedProblem(422, "hosted_mismatch", `gizlet.toml says hosted = "${spec.hosted}", not ${row.repo}`);

  const { art, packages, blobs, shas, stored, key } = await validateBuildBlobs(env, row.repo, spec, body);

  const now = Date.now();
  const recent = await env.DB.prepare("SELECT count(*) AS n FROM hosted_builds WHERE repo = ? AND created_at > ?").bind(row.repo, now - 86_400_000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_BUILDS_PER_DAY) throw new HostedProblem(429, "too_many_builds", `a hosted gizlet takes ${MAX_BUILDS_PER_DAY} builds a day; try again tomorrow`);

  const claimed = await env.DB.prepare("UPDATE hosted_gizlets SET next_build = next_build + 1 WHERE repo = ? AND deleted_at IS NULL RETURNING next_build - 1 AS build, version")
    .bind(row.repo)
    .first<{ build: number; version: string }>();
  if (!claimed) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
  const { build, version } = claimed;
  const size = partSize(env);
  const parts = (n: number) => Math.max(1, Math.ceil(n / size));
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO hosted_builds (repo, build, version, status, toml, source, commit_sha, created_by, created_at, expires_at) VALUES (?, ?, ?, 'uploading', ?, ?, ?, ?, ?, ?)",
    ).bind(row.repo, build, version, body!.gizlet_toml as string, opener.source, opener.commit ?? null, opener.by, now, now + BUILD_TTL_MS),
    ...art.map((a) =>
      env.DB.prepare("INSERT INTO hosted_build_files (repo, build, kind, path, sha256, size) VALUES (?, ?, 'art', ?, ?, ?)").bind(row.repo, build, a.path, a.sha256, a.size),
    ),
    ...packages.map((p) =>
      env.DB.prepare("INSERT INTO hosted_build_files (repo, build, kind, path, target, tier, sha256, size) VALUES (?, ?, 'package', ?, ?, ?, ?, ?)").bind(
        row.repo, build, key(p), p.target, p.tier, p.sha256, p.size,
      ),
    ),
    ...shas.map((sha) =>
      env.DB.prepare("INSERT INTO hosted_blobs (repo, sha256, size, parts, object, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (repo, sha256) DO NOTHING").bind(
        row.repo, sha, blobs.get(sha)!, parts(blobs.get(sha)!), `hosted/${row.repo}/blobs/${sha}`, now,
      ),
    ),
  ]);
  const complete = new Set(stored.filter((s) => s.complete).map((s) => s.sha256));
  return {
    build,
    version: `${version}-dev.${build}`,
    tag: `v${version}-dev.${build}`,
    status: "uploading",
    part_size: size,
    missing: shas.filter((s) => !complete.has(s)).map((sha) => ({ sha256: sha, size: blobs.get(sha)!, parts: parts(blobs.get(sha)!) })),
    expires_at: iso(now + BUILD_TTL_MS),
  };
}

/** POST /api/v1/gizlets/github.com/{o}/{r}/builds: open a manual dev build upload for a GitHub-linked gizlet. */
export async function openRepoBuild(env: Env, g: GizletRow, opener: Opener, body: Record<string, unknown> | null) {
  const spec = parseToml(body?.gizlet_toml, g.repo);
  if (spec.id !== g.app_id) throw new HostedProblem(422, "id_mismatch", `gizlet.toml's id is ${spec.id}, but ${g.repo} is ${g.app_id}`);
  if (spec.hosted) throw new HostedProblem(422, "hosted_mismatch", `gizlet.toml sets hosted = "${spec.hosted}", which belongs on a hosted gizlet instead of ${g.repo}`);
  if (!PLAIN_VERSION.test(spec.version)) {
    throw new HostedProblem(422, "bad_toml", `version "${spec.version}" must be a plain release version without - or +, such as 0.2.0`);
  }
  const { art, packages, blobs, shas, stored, key } = await validateBuildBlobs(env, g.repo, spec, body);

  const now = Date.now();
  const recent = await env.DB.prepare("SELECT count(*) AS n FROM hosted_builds WHERE repo = ? AND created_at > ?").bind(g.repo, now - 86_400_000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_BUILDS_PER_DAY) throw new HostedProblem(429, "too_many_builds", `a gizlet takes ${MAX_BUILDS_PER_DAY} manual builds a day; try again tomorrow`);

  // Choose a build number strictly above any existing v<version>-dev.<N> tag so uploads never collide with Actions runs.
  const prefix = `v${spec.version}-dev.`;
  const [existingTags, maxUploaded] = await Promise.all([
    env.DB.prepare("SELECT tag FROM releases WHERE repo = ? AND tag LIKE ?").bind(g.repo, `${prefix}%`).all<{ tag: string }>(),
    env.DB.prepare("SELECT coalesce(max(build), 0) AS m FROM hosted_builds WHERE repo = ?").bind(g.repo).first<{ m: number }>(),
  ]);
  let minNext = (maxUploaded?.m ?? 0) + 1;
  for (const r of existingTags.results) {
    const tail = r.tag.slice(prefix.length);
    if (/^\d{1,14}$/.test(tail)) minNext = Math.max(minNext, Number(tail) + 1);
  }
  const claimed = await env.DB.prepare(
    `INSERT INTO repo_upload_state (repo, next_build) VALUES (?1, ?2 + 1)
     ON CONFLICT (repo) DO UPDATE SET next_build = max(repo_upload_state.next_build, ?2) + 1
     RETURNING next_build - 1 AS build`,
  )
    .bind(g.repo, minNext)
    .first<{ build: number }>();
  const build = claimed!.build;
  const version = spec.version;
  const size = partSize(env);
  const parts = (n: number) => Math.max(1, Math.ceil(n / size));
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO hosted_builds (repo, build, version, status, toml, source, commit_sha, created_by, created_at, expires_at) VALUES (?, ?, ?, 'uploading', ?, ?, ?, ?, ?, ?)",
    ).bind(g.repo, build, version, body!.gizlet_toml as string, opener.source, opener.commit ?? null, opener.by, now, now + BUILD_TTL_MS),
    ...art.map((a) =>
      env.DB.prepare("INSERT INTO hosted_build_files (repo, build, kind, path, sha256, size) VALUES (?, ?, 'art', ?, ?, ?)").bind(g.repo, build, a.path, a.sha256, a.size),
    ),
    ...packages.map((p) =>
      env.DB.prepare("INSERT INTO hosted_build_files (repo, build, kind, path, target, tier, sha256, size) VALUES (?, ?, 'package', ?, ?, ?, ?, ?)").bind(
        g.repo, build, key(p), p.target, p.tier, p.sha256, p.size,
      ),
    ),
    ...shas.map((sha) =>
      env.DB.prepare("INSERT INTO hosted_blobs (repo, sha256, size, parts, object, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (repo, sha256) DO NOTHING").bind(
        g.repo, sha, blobs.get(sha)!, parts(blobs.get(sha)!), `hosted/${g.repo}/blobs/${sha}`, now,
      ),
    ),
  ]);
  const complete = new Set(stored.filter((s) => s.complete).map((s) => s.sha256));
  return {
    build,
    version: `${version}-dev.${build}`,
    tag: `v${version}-dev.${build}`,
    status: "uploading",
    part_size: size,
    missing: shas.filter((s) => !complete.has(s)).map((sha) => ({ sha256: sha, size: blobs.get(sha)!, parts: parts(blobs.get(sha)!) })),
    expires_at: iso(now + BUILD_TTL_MS),
  };
}

interface BlobRow {
  sha256: string;
  size: number;
  parts: number;
  object: string;
  upload_id: string | null;
  complete: number;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/**
 * PUT H/blobs/{sha256}/{part}: store one part. A blob of one part is written whole, its sha256
 * checked on the way; a longer one is an R2 multipart upload, completed by whichever request
 * brings its last missing part, and checked when a release first reads it. True once it is whole.
 */
export async function putPart(env: Env, row: Pick<HostedRow, "repo">, sha256: string, partText: string, req: Request): Promise<{ complete: boolean; size: number }> {
  if (!SHA256.test(sha256)) throw new HostedProblem(404, "unknown_blob", "no open build of this gizlet needs this blob");
  const blob = await env.DB.prepare(
    `SELECT b.sha256, b.size, b.parts, b.object, b.upload_id, b.complete FROM hosted_blobs b WHERE b.repo = ?1 AND b.sha256 = ?2
       AND EXISTS (SELECT 1 FROM hosted_build_files f JOIN hosted_builds h ON h.repo = f.repo AND h.build = f.build
                   WHERE f.repo = ?1 AND f.sha256 = ?2 AND h.status = 'uploading' AND h.expires_at > ?3)`,
  )
    .bind(row.repo, sha256, Date.now())
    .first<BlobRow>();
  if (!blob) throw new HostedProblem(404, "unknown_blob", "no open build of this gizlet needs this blob");
  if (blob.complete) {
    await req.body?.cancel();
    return { complete: true, size: blob.size };
  }
  const part = /^[1-9]\d{0,5}$/.test(partText) ? Number(partText) : 0;
  if (part < 1 || part > blob.parts) throw new HostedProblem(400, "bad_part", `part must be from 1 to ${blob.parts}`);
  const size = partSize(env);
  const expected = part < blob.parts ? size : blob.size - (blob.parts - 1) * size;
  const length = Number(req.headers.get("content-length") ?? NaN);
  if (length !== expected || !req.body) throw new HostedProblem(400, "bad_part", `part ${part} must be exactly ${expected} bytes, with Content-Length`);

  if (blob.parts === 1) {
    const digest = new crypto.DigestStream("SHA-256");
    const hasher = digest.getWriter();
    const fixed = new FixedLengthStream(expected);
    const piping = req.body
      .pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ async transform(chunk, out) { await hasher.write(chunk); out.enqueue(chunk); }, async flush() { await hasher.close(); } }))
      .pipeTo(fixed.writable);
    await Promise.all([env.BUCKET.put(blob.object, fixed.readable), piping]);
    if (hex(await digest.digest) !== sha256) {
      await env.BUCKET.delete(blob.object);
      throw new HostedProblem(400, "bad_part", "the bytes do not match their sha256; read the file again and upload it");
    }
    await env.DB.prepare("UPDATE hosted_blobs SET complete = 1, verified = 1 WHERE repo = ? AND sha256 = ?").bind(row.repo, sha256).run();
    return { complete: true, size: blob.size };
  }

  let uploadId = blob.upload_id;
  if (!uploadId) {
    const started = await env.BUCKET.createMultipartUpload(blob.object);
    const won = await env.DB.prepare("UPDATE hosted_blobs SET upload_id = ? WHERE repo = ? AND sha256 = ? AND upload_id IS NULL").bind(started.uploadId, row.repo, sha256).run();
    if (won.meta.changes) uploadId = started.uploadId;
    else {
      await started.abort().catch(() => {});
      uploadId = (await env.DB.prepare("SELECT upload_id FROM hosted_blobs WHERE repo = ? AND sha256 = ?").bind(row.repo, sha256).first<{ upload_id: string | null }>())?.upload_id ?? null;
      if (!uploadId) return { complete: true, size: blob.size };
    }
  }
  const upload = env.BUCKET.resumeMultipartUpload(blob.object, uploadId);
  const fixed = new FixedLengthStream(expected);
  const [uploaded] = await Promise.all([upload.uploadPart(part, fixed.readable), req.body.pipeTo(fixed.writable)]);
  await env.DB.prepare("INSERT OR REPLACE INTO hosted_blob_parts (repo, sha256, part, etag) VALUES (?, ?, ?, ?)").bind(row.repo, sha256, part, uploaded.etag).run();
  const { results: have } = await env.DB.prepare("SELECT part, etag FROM hosted_blob_parts WHERE repo = ? AND sha256 = ? ORDER BY part").bind(row.repo, sha256).all<{ part: number; etag: string }>();
  if (have.length < blob.parts) return { complete: false, size: blob.size };
  try {
    await upload.complete(have.map((p) => ({ partNumber: p.part, etag: p.etag })));
  } catch (e) {
    // Another request brought the last part at the same time and completed it first.
    const now = await env.DB.prepare("SELECT complete FROM hosted_blobs WHERE repo = ? AND sha256 = ?").bind(row.repo, sha256).first<{ complete: number }>();
    if (now?.complete) return { complete: true, size: blob.size };
    if ((await env.BUCKET.head(blob.object))?.size === blob.size) {
      await env.DB.prepare("UPDATE hosted_blobs SET complete = 1, upload_id = NULL WHERE repo = ? AND sha256 = ?").bind(row.repo, sha256).run();
      return { complete: true, size: blob.size };
    }
    throw e;
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE hosted_blobs SET complete = 1, upload_id = NULL WHERE repo = ? AND sha256 = ?").bind(row.repo, sha256),
    env.DB.prepare("DELETE FROM hosted_blob_parts WHERE repo = ? AND sha256 = ?").bind(row.repo, sha256),
  ]);
  return { complete: true, size: blob.size };
}

const statusUrl = (env: Env, repo: string, tag: string) => `${env.SITE_ORIGIN}/api/v1/gizlets/${repo}/releases/${encodeURIComponent(tag)}`;

function refOf(row: HostedRow): RepoRef {
  return hostedRef(row.owner, row.slug)!;
}

async function buildPackageHashes(env: Env, repo: string, build: number): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT sha256 FROM hosted_build_files WHERE repo = ? AND build = ? AND kind = 'package'")
    .bind(repo, build)
    .all<{ sha256: string }>();
  return results.map((r) => r.sha256);
}

function rethrowIndexError(e: unknown): never {
  if (e instanceof RepeatInfringerError) throw new HostedProblem(403, "repeat_infringer", e.message);
  if (e instanceof RemovedReleaseError) throw new HostedProblem(403, e.visibility, e.message);
  if (e instanceof IndexError) throw new HostedProblem(422, "bad_toml", e.message);
  throw e;
}

/** Index one of a hosted gizlet's tags from `build`'s gizlet.toml and uploads. */
async function indexTag(env: Env, row: HostedRow, build: BuildRow, tag: string): Promise<{ status: string }> {
  try {
    await assertIndexingAllowed(
      env,
      { repo: row.repo, owner: row.owner },
      { ownerUserId: row.owner_user_id, accountSuspendedMessage: "this account is suspended under Gizlet's repeat-infringer policy" },
    );
  } catch (e) {
    rethrowIndexError(e);
  }
  const spec = parseToml(build.toml, row.repo);
  const ref = refOf(row);
  const base = baseOf(tag.replace(/^v/, ""));
  const lineage = await buildPackageHashes(env, row.repo, build.build);
  try {
    const rel = await indexRelease(env, ref, tag, {
      reader: new HostedReader(env, ref),
      // The next version, whatever the uploaded gizlet.toml said; its packages' names follow it.
      toml: { ...spec, version: base, packages: spec.packages.map((p) => ({ ...p, file: packageFile(spec.id, base, p.target, p.tier) })) },
      repositoryId: row.repository_id,
      display: { owner: row.owner, name: row.slug },
      info: { id: row.repository_id, owner: row.owner, name: row.slug, private: false },
      source: "uploaded",
      lineage,
      force: true,
      validateDependencies: true,
    });
    return { status: RELEASE_STATUS[rel.status] };
  } catch (e) {
    rethrowIndexError(e);
  }
}

/** Index a manually uploaded dev build for a GitHub-linked gizlet. */
async function indexRepoBuildTag(env: Env, g: GizletRow, build: BuildRow, tag: string): Promise<{ status: string }> {
  try {
    await assertIndexingAllowed(
      env,
      { repo: g.repo, owner: g.owner },
      { existing: g, accountSuspendedMessage: "this repository owner is suspended under Gizlet's repeat-infringer policy" },
    );
  } catch (e) {
    rethrowIndexError(e);
  }
  const spec = parseToml(build.toml, g.repo);
  const ref: RepoRef = { owner: g.owner, name: g.name_repo, key: g.repo };
  const base = baseOf(tag.replace(/^v/, ""));
  const lineage = await buildPackageHashes(env, g.repo, build.build);
  try {
    const rel = await indexRelease(env, ref, tag, {
      reader: new HostedReader(env, ref),
      toml: { ...spec, version: base, packages: spec.packages.map((p) => ({ ...p, file: packageFile(spec.id, base, p.target, p.tier) })) },
      repositoryId: g.repository_id ?? undefined,
      display: { owner: g.owner, name: g.name_repo },
      info: g.repository_id != null ? { id: g.repository_id, owner: g.owner, name: g.name_repo, private: g.private === 1 } : null,
      source: "uploaded",
      lineage,
      force: true,
      validateDependencies: true,
    });
    return { status: RELEASE_STATUS[rel.status] };
  } catch (e) {
    rethrowIndexError(e);
  }
}

/** POST /api/v1/gizlets/github.com/{o}/{r}/builds/{n}/submit: index a manual dev build on a GitHub gizlet. */
export async function submitRepoBuild(env: Env, g: GizletRow, n: number) {
  const build = await env.DB.prepare("SELECT * FROM hosted_builds WHERE repo = ? AND build = ?").bind(g.repo, n).first<BuildRow>();
  if (!build) throw new HostedProblem(404, "not_found", `${g.repo} has no build ${n}`);
  const tag = `v${build.version}-dev.${n}`;
  const version = `${build.version}-dev.${n}`;
  const answer = (status: string) => ({ build: n, tag, status, status_url: statusUrl(env, g.repo, tag), share_url: shareUrl(env, g.repo) });
  if (build.status === "submitted") {
    const rel = await env.DB.prepare("SELECT status FROM releases WHERE repo = ? AND tag = ?").bind(g.repo, tag).first<{ status: ReleaseLite["status"] }>();
    if (rel) return answer(RELEASE_STATUS[rel.status]);
    const mapped = await env.DB.prepare("SELECT build FROM hosted_tags WHERE repo = ? AND tag = ?").bind(g.repo, tag).first<{ build: number }>();
    if (mapped?.build === n) {
      const rels = (await releasesOf(env, [g.repo])).get(g.repo)!;
      const newerReadyDev = rels.filter((r) => r.status === "ready" && channelOf(r.version) === "dev" && compareVersions(r.version, version) > 0).length;
      if (newerReadyDev < 1) return answer((await indexRepoBuildTag(env, g, build, tag)).status);
    }
    return answer("checking");
  }
  if (build.status === "expired" || build.expires_at <= Date.now()) throw new HostedProblem(410, "build_expired", `build ${n} was not submitted within 24 hours; upload it again`);
  const { results: missing } = await env.DB.prepare(
    `SELECT DISTINCT f.sha256 FROM hosted_build_files f LEFT JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
      WHERE f.repo = ? AND f.build = ? AND coalesce(b.complete, 0) = 0`,
  )
    .bind(g.repo, n)
    .all<{ sha256: string }>();
  if (missing.length) throw new HostedProblem(409, "incomplete", `${missing.length} file${missing.length > 1 ? "s are" : " is"} not uploaded whole yet`, { missing: missing.map((m) => m.sha256) });
  const now = Date.now();
  const [claimed] = (await env.DB.batch([
    env.DB.prepare("UPDATE hosted_builds SET status = 'submitted', submitted_at = ? WHERE repo = ? AND build = ? AND status = 'uploading'").bind(now, g.repo, n),
    env.DB.prepare("INSERT OR IGNORE INTO hosted_tags (repo, tag, build, created_at) VALUES (?, ?, ?, ?)").bind(g.repo, tag, n, now),
  ])) as D1Result[];
  if (!claimed!.meta.changes) {
    const rel = await env.DB.prepare("SELECT status FROM releases WHERE repo = ? AND tag = ?").bind(g.repo, tag).first<{ status: ReleaseLite["status"] }>();
    return answer(rel ? RELEASE_STATUS[rel.status] : "checking");
  }
  try {
    return answer((await indexRepoBuildTag(env, g, build, tag)).status);
  } catch (e) {
    await env.DB.prepare(
      `UPDATE hosted_builds SET status = 'uploading', submitted_at = NULL
        WHERE repo = ?1 AND build = ?2 AND status = 'submitted'
          AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?3)`,
    ).bind(g.repo, n, tag).run().catch(() => {});
    throw e;
  }
}

/** Clear an abandoned promotion reservation on repo_upload_state. */
async function releaseStaleRepoPromotion(env: Env, repo: string, now: number): Promise<void> {
  await env.DB.prepare(
    `UPDATE repo_upload_state SET promoting_tag = NULL, promoting_at = NULL
      WHERE repo = ?1 AND promoting_tag IS NOT NULL AND coalesce(promoting_at, 0) < ?2
        AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = repo_upload_state.promoting_tag AND status IN ('pending', 'mirroring', 'checking'))`,
  ).bind(repo, now - PROMOTION_RESERVE_TTL_MS).run();
}

/**
 * POST /api/v1/gizlets/github.com/{o}/{r}/stable: promote an existing ready dev release in R2 to
 * a stable release v<version>, rewriting only manifest.json's version and CHECKSUMS (no GitHub tag needed).
 */
export async function promoteRepoStable(env: Env, g: GizletRow, userId: string, body: Record<string, unknown> | null) {
  try {
    await assertIndexingAllowed(
      env,
      { repo: g.repo, owner: g.owner },
      { existing: g, accountSuspendedMessage: "this repository owner is suspended under Gizlet's repeat-infringer policy" },
    );
  } catch (e) {
    rethrowIndexError(e);
  }
  const fromTag = typeof body?.from_tag === "string" ? body.from_tag.trim() : "";
  if (!fromTag) throw new HostedProblem(400, "bad_request", 'body must be {"from_tag": "v<version>-dev.<n>", "version"?: "<X.Y.Z>"}');
  const now = Date.now();
  await releaseStaleRepoPromotion(env, g.repo, now);

  const rel = await env.DB.prepare("SELECT tag, version, status, revision, spec_json FROM releases WHERE repo = ? AND tag = ?")
    .bind(g.repo, fromTag)
    .first<{ tag: string; version: string; status: ReleaseLite["status"]; revision: number; spec_json: string }>();
  if (!rel || rel.status !== "ready" || channelOf(rel.version) !== "dev") {
    throw new HostedProblem(409, "not_promotable", `${fromTag} is not a ready development release of ${g.repo}`);
  }

  const askedVersion = typeof body?.version === "string" && body.version.trim() ? body.version.trim() : baseOf(rel.version);
  if (!PLAIN_VERSION.test(askedVersion)) {
    throw new HostedProblem(400, "bad_version", "version must be a plain release version without - or +, such as 0.4.2");
  }
  const tag = `v${askedVersion}`;
  const existing = await env.DB.prepare("SELECT status FROM releases WHERE repo = ? AND tag = ?").bind(g.repo, tag).first<{ status: ReleaseLite["status"] }>();
  if (existing?.status === "ready") {
    throw new HostedProblem(409, "tag_exists", `${tag} is already published as a stable release; choose a higher version`);
  }

  const { results: pkgs } = await env.DB.prepare("SELECT target, tier, object, size, sha256 FROM packages WHERE repo = ? AND tag = ? AND revision = ?")
    .bind(g.repo, fromTag, rel.revision)
    .all<Pick<PackageRow, "target" | "tier" | "object" | "size" | "sha256">>();
  if (!pkgs.length || pkgs.some((p) => !p.object || !p.size || !p.sha256)) {
    throw new HostedProblem(409, "source_not_mirrored", `${fromTag} does not have all packages mirrored in storage; publish a fresh development build first`);
  }
  const sourcePackages: PromotedPackageSource[] = [];
  for (const p of pkgs) {
    const head = await env.BUCKET.head(p.object!);
    if (!head || head.size !== p.size) {
      throw new HostedProblem(409, "source_not_mirrored", `${fromTag} packages are no longer in storage; publish a fresh development build first`);
    }
    sourcePackages.push({ target: p.target, tier: p.tier, object: p.object!, size: p.size!, sha256: p.sha256! });
  }

  const spec = storedSpec(rel.spec_json, g.repo);
  const sourceArt: PromotedArtSource[] = [];
  for (const path of artPaths(spec)) {
    const object = artKey(g.repo, fromTag, path);
    if (await env.BUCKET.head(object)) sourceArt.push({ path, object });
  }

  // Carry full transitive source-package lineage so malware quarantine propagates in both directions
  // even though rewriting manifest.json changes the stable zip's sha256.
  const { results: priorLineage } = await env.DB.prepare("SELECT source_sha256 FROM package_lineage WHERE repo = ? AND tag = ?")
    .bind(g.repo, fromTag)
    .all<{ source_sha256: string }>();
  const lineage = [...new Set([...sourcePackages.map((p) => p.sha256), ...priorLineage.map((l) => l.source_sha256)])];

  // Atomically verify the source dev revision is still ready/mirrored & clean, reserve the promotion
  // lock, and record the promoted_releases snapshot so concurrent pruning protects source_revision
  // even before indexRelease creates the destination release row.
  const [reserved] = (await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO repo_upload_state (repo, next_build, promoting_tag, promoting_at)
       SELECT ?1, 1, ?2, ?3
       WHERE EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?4 AND revision = ?5 AND status = 'ready' AND mirrored = 1)
         AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2 AND status = 'ready')
         AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND status IN ('pending', 'mirroring', 'checking') AND version NOT LIKE '%-%')
         AND NOT EXISTS (SELECT 1 FROM infected WHERE sha256 IN (SELECT value FROM json_each(?6)))
       ON CONFLICT (repo) DO UPDATE SET promoting_tag = excluded.promoting_tag, promoting_at = excluded.promoting_at
       WHERE repo_upload_state.promoting_tag IS NULL
         AND EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?4 AND revision = ?5 AND status = 'ready' AND mirrored = 1)
         AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2 AND status = 'ready')
         AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND status IN ('pending', 'mirroring', 'checking') AND version NOT LIKE '%-%')
         AND NOT EXISTS (SELECT 1 FROM infected WHERE sha256 IN (SELECT value FROM json_each(?6)))`,
    ).bind(g.repo, tag, now, fromTag, rel.revision, JSON.stringify(lineage)),
    env.DB.prepare(
      `INSERT OR REPLACE INTO promoted_releases (repo, tag, source_tag, source_revision, source_packages, source_art, promoted_by, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
       WHERE EXISTS (SELECT 1 FROM repo_upload_state WHERE repo = ?1 AND promoting_tag = ?2 AND promoting_at = ?8)`,
    ).bind(g.repo, tag, fromTag, rel.revision, JSON.stringify(sourcePackages), JSON.stringify(sourceArt), userId, now),
  ])) as D1Result[];
  if (!reserved!.meta.changes) {
    const [fresh, src, bad] = await Promise.all([
      env.DB.prepare("SELECT status FROM releases WHERE repo = ? AND tag = ?").bind(g.repo, tag).first<{ status: ReleaseLite["status"] }>(),
      env.DB.prepare("SELECT status, mirrored, revision FROM releases WHERE repo = ? AND tag = ?").bind(g.repo, fromTag).first<{ status: ReleaseLite["status"]; mirrored: number; revision: number }>(),
      env.DB.prepare("SELECT error FROM infected WHERE sha256 IN (SELECT value FROM json_each(?)) LIMIT 1").bind(JSON.stringify(lineage)).first<{ error: string }>(),
    ]);
    if (bad) throw new HostedProblem(409, "not_promotable", `${fromTag} cannot be promoted: ${bad.error}`);
    if (fresh?.status === "ready") throw new HostedProblem(409, "tag_exists", `${tag} is already published as a stable release`);
    if (!src || src.status !== "ready" || src.mirrored !== 1 || src.revision !== rel.revision) {
      throw new HostedProblem(409, "source_not_mirrored", `${fromTag} changed or is no longer mirrored; retry with the latest development build`);
    }
    throw new HostedProblem(409, "stable_in_progress", "a stable release is still being checked; wait for it");
  }

  const ref: RepoRef = { owner: g.owner, name: g.name_repo, key: g.repo };
  try {
    const indexed = await indexRelease(env, ref, tag, {
      reader: new PromotedReader(env, ref),
      toml: { ...spec, version: askedVersion, packages: spec.packages.map((p) => ({ ...p, file: packageFile(spec.id, askedVersion, p.target, p.tier) })) },
      repositoryId: g.repository_id ?? undefined,
      display: { owner: g.owner, name: g.name_repo },
      info: g.repository_id != null ? { id: g.repository_id, owner: g.owner, name: g.name_repo, private: g.private === 1 } : null,
      source: "promoted",
      lineage,
      force: true,
      validateDependencies: true,
    });
    return { tag, from: fromTag, status: RELEASE_STATUS[indexed.status], status_url: statusUrl(env, g.repo, tag) };
  } catch (e) {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE repo_upload_state SET promoting_tag = NULL, promoting_at = NULL
          WHERE repo = ?1 AND promoting_tag = ?2
            AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2 AND status IN ('pending', 'mirroring', 'checking'))`,
      ).bind(g.repo, tag),
      env.DB.prepare(
        `DELETE FROM promoted_releases WHERE repo = ?1 AND tag = ?2
          AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)`,
      ).bind(g.repo, tag),
    ]).catch(() => {});
    rethrowIndexError(e);
  }
}

/** POST H/builds/{n}/submit: index the build's release once every blob is whole. */
export async function submitBuild(env: Env, row: HostedRow, n: number) {
  const build = await env.DB.prepare("SELECT * FROM hosted_builds WHERE repo = ? AND build = ?").bind(row.repo, n).first<BuildRow>();
  if (!build) throw new HostedProblem(404, "not_found", `${row.repo} has no build ${n}`);
  const tag = `v${build.version}-dev.${n}`;
  const version = `${build.version}-dev.${n}`;
  const answer = (status: string) => ({ build: n, tag, status, status_url: statusUrl(env, row.repo, tag), share_url: shareUrl(env, row.repo) });
  if (build.status === "submitted") {
    const rel = await env.DB.prepare("SELECT status FROM releases WHERE repo = ? AND tag = ?").bind(row.repo, tag).first<{ status: ReleaseLite["status"] }>();
    if (rel) return answer(RELEASE_STATUS[rel.status]);
    // If a previous submit marked the build submitted but died before creating its release, recover
    // it here as long as it is still mapped and has not been superseded and pruned by newer dev builds.
    const mapped = await env.DB.prepare("SELECT build FROM hosted_tags WHERE repo = ? AND tag = ?").bind(row.repo, tag).first<{ build: number }>();
    if (mapped?.build === n) {
      const rels = (await releasesOf(env, [row.repo])).get(row.repo)!;
      const newerReadyDev = rels.filter((r) => r.status === "ready" && channelOf(r.version) === "dev" && compareVersions(r.version, version) > 0).length;
      if (newerReadyDev < KEEP_HOSTED.dev) return answer((await indexTag(env, row, build, tag)).status);
    }
    return answer("checking");
  }
  if (build.status === "expired" || build.expires_at <= Date.now()) throw new HostedProblem(410, "build_expired", `build ${n} was not submitted within 24 hours; upload it again`);
  const { results: missing } = await env.DB.prepare(
    `SELECT DISTINCT f.sha256 FROM hosted_build_files f LEFT JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
      WHERE f.repo = ? AND f.build = ? AND coalesce(b.complete, 0) = 0`,
  )
    .bind(row.repo, n)
    .all<{ sha256: string }>();
  if (missing.length) throw new HostedProblem(409, "incomplete", `${missing.length} file${missing.length > 1 ? "s are" : " is"} not uploaded whole yet`, { missing: missing.map((m) => m.sha256) });
  const now = Date.now();
  const [claimed] = (await env.DB.batch([
    env.DB.prepare("UPDATE hosted_builds SET status = 'submitted', submitted_at = ? WHERE repo = ? AND build = ? AND status = 'uploading'").bind(now, row.repo, n),
    env.DB.prepare("INSERT OR IGNORE INTO hosted_tags (repo, tag, build, created_at) VALUES (?, ?, ?, ?)").bind(row.repo, tag, n, now),
  ])) as D1Result[];
  if (!claimed!.meta.changes) {
    const rel = await env.DB.prepare("SELECT status FROM releases WHERE repo = ? AND tag = ?").bind(row.repo, tag).first<{ status: ReleaseLite["status"] }>();
    return answer(rel ? RELEASE_STATUS[rel.status] : "checking");
  }
  try {
    return answer((await indexTag(env, row, build, tag)).status);
  } catch (e) {
    // Indexing failed before a release row existed: reopen the build so a retry indexes it cleanly.
    await env.DB.prepare(
      `UPDATE hosted_builds SET status = 'uploading', submitted_at = NULL
        WHERE repo = ?1 AND build = ?2 AND status = 'submitted'
          AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?3)`,
    ).bind(row.repo, n, tag).run().catch(() => {});
    throw e;
  }
}

/** Clear an abandoned promotion reservation whose worker died before creating its release row. */
async function releaseStalePromotion(env: Env, repo: string, now: number): Promise<void> {
  await env.DB.prepare(
    `UPDATE hosted_gizlets SET promoting_tag = NULL, promoting_at = NULL
      WHERE repo = ?1 AND promoting_tag IS NOT NULL AND coalesce(promoting_at, 0) < ?2
        AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = hosted_gizlets.promoting_tag AND status IN ('pending', 'mirroring', 'checking'))`,
  ).bind(repo, now - PROMOTION_RESERVE_TTL_MS).run();
}

/** POST H/stable: publish a kept dev build, unchanged but for its version, as v<next>. */
export async function publishStable(env: Env, row: HostedRow, n: unknown) {
  if (typeof n !== "number" || !Number.isSafeInteger(n)) throw new HostedProblem(400, "bad_request", 'body must be {"build": <number>}');
  try {
    await assertIndexingAllowed(
      env,
      { repo: row.repo, owner: row.owner },
      { ownerUserId: row.owner_user_id, accountSuspendedMessage: "this account is suspended under Gizlet's repeat-infringer policy" },
    );
  } catch (e) {
    rethrowIndexError(e);
  }
  const now = Date.now();
  await releaseStalePromotion(env, row.repo, now);
  const rels = (await releasesOf(env, [row.repo])).get(row.repo)!;
  if (rels.some((r) => channelOf(r.version) === "stable" && RELEASE_STATUS[r.status] === "checking")) {
    throw new HostedProblem(409, "stable_in_progress", "a stable release is still being checked; wait for it");
  }
  const devTag = `v${row.version}-dev.${n}`;
  const dev = rels.find((r) => r.tag === devTag && r.status === "ready");
  const mapped = await env.DB.prepare("SELECT build FROM hosted_tags WHERE repo = ? AND tag = ?").bind(row.repo, devTag).first<{ build: number }>();
  const build = await env.DB.prepare("SELECT * FROM hosted_builds WHERE repo = ? AND build = ?").bind(row.repo, n).first<BuildRow>();
  if (!dev || mapped?.build !== n || !build) {
    throw new HostedProblem(409, "not_promotable", `build ${n} is not a ready development build of ${row.version}; publish one of the kept builds of the next version`);
  }
  const tag = `v${row.version}`;
  // Atomically reserve this stable tag before touching hosted_tags so concurrent promotions cannot
  // race on the build mapping or overwrite a stable release that already succeeded.
  const reserved = await env.DB.prepare(
    `UPDATE hosted_gizlets SET promoting_tag = ?1, promoting_at = ?2
      WHERE repo = ?3 AND deleted_at IS NULL AND version = ?4 AND promoting_tag IS NULL
        AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?3 AND tag = ?1 AND status = 'ready')
        AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?3 AND status IN ('pending', 'mirroring', 'checking') AND version NOT LIKE '%-%')`,
  ).bind(tag, now, row.repo, row.version).run();
  if (!reserved.meta.changes) {
    const fresh = await getHosted(env, row.repo);
    if (!fresh) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
    if (fresh.version !== row.version) {
      throw new HostedProblem(409, "not_promotable", `the next version is now ${fresh.version}; publish one of the kept builds of ${fresh.version}`);
    }
    throw new HostedProblem(409, "stable_in_progress", "a stable release is still being checked; wait for it");
  }
  try {
    await env.DB.prepare("INSERT OR REPLACE INTO hosted_tags (repo, tag, build, created_at) VALUES (?, ?, ?, ?)").bind(row.repo, tag, n, now).run();
    const { status } = await indexTag(env, row, build, tag);
    return { tag, status, from: devTag, next_version: nextPatch(row.version) };
  } catch (e) {
    await env.DB.prepare(
      `UPDATE hosted_gizlets SET promoting_tag = NULL, promoting_at = NULL
        WHERE repo = ?1 AND promoting_tag = ?2
          AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2 AND status IN ('pending', 'mirroring', 'checking'))`,
    ).bind(row.repo, tag).run().catch(() => {});
    throw e;
  }
}

/** PUT H/version: raise the next version. */
export async function setVersion(env: Env, row: HostedRow, version: unknown) {
  if (typeof version !== "string" || !NEXT_VERSION.test(version)) throw new HostedProblem(400, "bad_version", "version must be X.Y.Z, such as 0.3.0");
  if (compareVersions(version, row.version) <= 0) throw new HostedProblem(409, "version_not_higher", `the next version is ${row.version}; choose a higher one`);
  await releaseStalePromotion(env, row.repo, Date.now());
  const stable = await env.DB.prepare("SELECT version, status FROM releases WHERE repo = ? AND status IN ('pending', 'mirroring', 'checking')").bind(row.repo).all<{ version: string }>();
  if (stable.results.some((r) => channelOf(r.version) === "stable")) throw new HostedProblem(409, "stable_in_progress", "a stable release is still being checked; wait for it");
  const res = await env.DB.prepare(
    `UPDATE hosted_gizlets SET version = ?1
      WHERE repo = ?2 AND version = ?3 AND promoting_tag IS NULL
        AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?2 AND status IN ('pending', 'mirroring', 'checking') AND version NOT LIKE '%-%')`,
  ).bind(version, row.repo, row.version).run();
  if (!res.meta.changes) {
    const fresh = await getHosted(env, row.repo);
    if (fresh?.promoting_tag) throw new HostedProblem(409, "stable_in_progress", "a stable release is still being checked; wait for it");
    throw new HostedProblem(409, "version_not_higher", "the next version changed meanwhile; look again");
  }
  return { version, next_build: row.next_build };
}

// --- GitHub binding ------------------------------------------------------------------------------

/**
 * GitHub Actions of the bound repository may upload: a push to its default branch. The branch is
 * revalidated against GitHub whenever a build is opened (or the cached check is older than
 * BRANCH_CACHE_MS), so renaming or switching the default branch stops uploads from the old branch.
 */
export async function actionsMayUpload(
  env: Env,
  row: HostedRow,
  claims: { repository_id: string; event_name?: string; ref: string },
  { fresh = false } = {},
): Promise<void> {
  if (!row.github_repository_id || String(row.github_repository_id) !== claims.repository_id) {
    throw new HostedProblem(403, "not_bound", `this repository is not bound to ${row.repo}; bind it in the publish console`);
  }
  if (claims.event_name !== "push") throw new HostedProblem(403, "not_bound", "only a push to the default branch uploads builds");
  const nowMs = Date.now();
  const cacheFresh = !fresh && row.github_branch_checked_at != null && nowMs - row.github_branch_checked_at < BRANCH_CACHE_MS;
  if (cacheFresh && claims.ref === `refs/heads/${row.github_default_branch}`) return;
  const ref = row.github_repo ? repoRef(...(row.github_repo.split("/") as [string, string])) : null;
  let details: Awaited<ReturnType<typeof repoDetails>>;
  try {
    details = ref ? await repoDetails(env, ref) : null;
  } catch (e) {
    if (e instanceof UpstreamError) throw new HostedProblem(502, "upstream_error", e.message);
    throw e;
  }
  if (details === undefined) throw new HostedProblem(502, "upstream_error", "GitHub did not confirm the repository's default branch; try again");
  if (!details || details.id !== row.github_repository_id) {
    throw new HostedProblem(403, "not_bound", `this repository is not bound to ${row.repo}; bind it in the publish console`);
  }
  await env.DB.prepare("UPDATE hosted_gizlets SET github_default_branch = ?, github_repo = ?, github_branch_checked_at = ? WHERE repo = ?")
    .bind(details.default_branch, `${details.owner}/${details.name}`, nowMs, row.repo)
    .run();
  if (claims.ref === `refs/heads/${details.default_branch}`) return;
  throw new HostedProblem(403, "not_bound", "only a push to the default branch uploads builds");
}

/** Whether the user may manage the GitHub repository (admin or maintain), and its details; problems otherwise. */
async function managedRepo(env: Env, pool: Pool, userId: string, input: unknown) {
  const [owner, name, ...rest] = typeof input === "string" ? input.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "").replace(/\/$/, "").split("/") : [];
  const ref = owner && name && !rest.length ? repoRef(owner, name) : null;
  if (!ref) throw new HostedProblem(400, "bad_request", 'body must be {"repo": "<owner>/<name>"}');
  const account = await githubAccount(pool, userId);
  if (!account) throw new HostedProblem(403, "github_not_linked", "link GitHub to your Gizlet account first");
  let id: number | null;
  try {
    id = await canManage(env, account.token, ref, null);
    if (id === null) {
      const me = await githubUser(env, account.token);
      if (String(me.id) === account.githubId) id = await appCanManage(env, ref, me.login, null);
    }
  } catch (e) {
    if (e instanceof UserTokenRejected) throw new HostedProblem(403, "github_relink", "GitHub no longer accepts the linked account; link GitHub again");
    if (e instanceof UpstreamError) throw new HostedProblem(502, "upstream_error", e.message);
    throw e;
  }
  const details = await repoDetails(env, ref).catch(() => undefined);
  if (id === null) {
    if (details === null) {
      throw new HostedProblem(403, "app_not_installed", `Gizlet cannot see ${owner}/${name}: if it is private, install the Gizlet GitHub App on it`, {
        install_url: `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new`,
      });
    }
    throw new HostedProblem(403, "forbidden", `you need admin or maintain permission on ${owner}/${name}`);
  }
  if (!details || details.id !== id) throw new HostedProblem(502, "upstream_error", "GitHub did not describe the repository; try again");
  return { ref: repoRef(details.owner, details.name) ?? ref, details };
}

/** PUT H/github: bind a GitHub repository the user manages. */
export async function bindGithub(env: Env, pool: Pool, user: AccountUser, row: HostedRow, input: unknown) {
  const { ref, details } = await managedRepo(env, pool, user.id, input);
  const store = await env.DB.prepare("SELECT 1 FROM gizlets WHERE repo = ? OR (repository_id = ? AND repo LIKE 'github.com/%') LIMIT 1").bind(ref.key, details.id).first();
  if (store) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already published to the Store from GitHub`);
  const now = Date.now();
  const res = await env.DB.prepare(
    `UPDATE hosted_gizlets SET github_repository_id = ?, github_repo = ?, github_private = ?, github_default_branch = ?, github_branch_checked_at = ?, github_bound_by = ?, github_bound_at = ?
      WHERE repo = ? AND deleted_at IS NULL`,
  )
    .bind(details.id, `${details.owner}/${details.name}`, details.private ? 1 : 0, details.default_branch, now, user.handle ?? user.githubLogin ?? user.name, now, row.repo)
    .run()
    .catch((e: unknown) => {
      if (String(e).includes("UNIQUE")) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already bound to another hosted gizlet`);
      throw e;
    });
  if (!res.meta.changes) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
  return { repo: `github.com/${details.owner}/${details.name}`, repository_id: details.id, private: details.private, bound_by: user.handle ?? user.githubLogin ?? user.name, bound_at: iso(now) };
}

export async function unbindGithub(env: Env, row: HostedRow): Promise<void> {
  await env.DB.prepare(
    `UPDATE hosted_gizlets SET github_repository_id = NULL, github_repo = NULL, github_private = NULL, github_default_branch = NULL, github_branch_checked_at = NULL, github_bound_by = NULL, github_bound_at = NULL
      WHERE repo = ?`,
  )
    .bind(row.repo)
    .run();
}

/** GET /api/v1/me/github/repos: the repositories the user's linked GitHub login can see, and which can be bound. */
export async function githubRepos(env: Env, pool: Pool, userId: string, q: string) {
  const account = await githubAccount(pool, userId);
  if (!account) return { linked: false, login: null, repos: [] };
  let list;
  let login: string;
  try {
    [list, { login }] = await Promise.all([userRepoList(env, account.token), githubUser(env, account.token)]);
  } catch (e) {
    if (e instanceof UserTokenRejected) throw new HostedProblem(403, "github_relink", "GitHub no longer accepts the linked account; link GitHub again");
    if (e instanceof UpstreamError) throw new HostedProblem(502, "upstream_error", e.message);
    throw e;
  }
  const needle = q.trim().toLowerCase();
  const shown = list.filter((r) => !needle || r.full_name.toLowerCase().includes(needle)).slice(0, 100);
  const ids = shown.map((r) => r.id);
  const bound = new Map<number, string>();
  const store = new Map<number, { repo: string; repository_id: number }>();
  if (ids.length) {
    const { results: b } = await env.DB.prepare("SELECT github_repository_id AS id, repo FROM hosted_gizlets WHERE deleted_at IS NULL AND github_repository_id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(ids))
      .all<{ id: number; repo: string }>();
    for (const r of b) bound.set(r.id, r.repo);
    const { results: s } = await env.DB.prepare("SELECT repository_id AS id, repo FROM gizlets WHERE repo LIKE 'github.com/%' AND repository_id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(ids))
      .all<{ id: number; repo: string }>();
    for (const r of s) store.set(r.id, { repo: r.repo, repository_id: r.id });
  }
  const storeLinks = store.size ? await currentLinks(env, [...store.values()]) : new Map<string, string>();
  return {
    linked: true,
    login,
    repos: shown.map((r) => {
      const existing = store.get(r.id);
      const reason = bound.has(r.id) ? "taken" : existing ? "store_gizlet" : r.permission === "admin" || r.permission === "maintain" ? null : "permission";
      return {
        repo: r.full_name,
        permission: r.permission,
        private: r.private,
        bindable: reason === null,
        reason,
        bound_to: bound.get(r.id) ?? null,
        gizlet_repo: existing?.repo ?? null,
        gizlet_id: existing ? (storeLinks.get(existing.repo) ?? null) : null,
        can_manage: r.permission === "admin" || r.permission === "maintain",
      };
    }),
  };
}

// --- Deleting and sweeping ---------------------------------------------------------------------

/** DELETE H: the gizlet stops; its key and repository id are never used again. */
export async function deleteHosted(env: Env, row: HostedRow): Promise<void> {
  await env.DB.prepare("UPDATE hosted_gizlets SET deleted_at = ?, github_repository_id = NULL WHERE repo = ? AND deleted_at IS NULL").bind(Date.now(), row.repo).run();
  // Recorded as deleted even before its first release, so nothing is ever indexed under the key again
  // and the delete trigger frees any reserved Gizlet ID.
  const indexed = await deleteGizlet(env, row.repo);
  if (!indexed) await env.DB.prepare("INSERT OR IGNORE INTO deleted_gizlets (repo, purged_at) VALUES (?, ?)").bind(row.repo, Date.now()).run();
  await deletePrefix(env, `hosted/${row.repo}/`);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM hosted_blob_parts WHERE repo = ?").bind(row.repo),
    env.DB.prepare("DELETE FROM hosted_blobs WHERE repo = ?").bind(row.repo),
    env.DB.prepare("DELETE FROM hosted_build_files WHERE repo = ?").bind(row.repo),
    env.DB.prepare("DELETE FROM hosted_builds WHERE repo = ?").bind(row.repo),
    env.DB.prepare("DELETE FROM hosted_tags WHERE repo = ?").bind(row.repo),
  ]);
}

/**
 * Cron: builds not submitted within a day expire; tags whose release is gone are forgotten, and with
 * them builds no release or open build needs; then blobs no remaining build has leave R2.
 */
export async function sweepHosted(env: Env): Promise<void> {
  const now = Date.now();
  // Recover submitted builds whose worker died before indexing created their release row.
  const { results: unindexed } = await env.DB.prepare(
    `SELECT b.* FROM hosted_builds b
      JOIN hosted_tags t ON t.repo = b.repo AND t.build = b.build AND t.tag = ('v' || b.version || '-dev.' || b.build)
      WHERE b.status = 'submitted' AND coalesce(b.submitted_at, b.created_at) < ?1
        AND (
          EXISTS (SELECT 1 FROM hosted_gizlets g WHERE g.repo = b.repo AND g.deleted_at IS NULL)
          OR EXISTS (SELECT 1 FROM gizlets g WHERE g.repo = b.repo AND g.visibility NOT IN ('unpublished', 'blocked'))
        )
        AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = b.repo AND r.tag = t.tag)
      LIMIT 20`,
  ).bind(now - 60_000).all<BuildRow>();
  for (const b of unindexed) {
    const version = `${b.version}-dev.${b.build}`;
    const rels = (await releasesOf(env, [b.repo])).get(b.repo)!;
    const newerReadyDev = rels.filter((r) => r.status === "ready" && channelOf(r.version) === "dev" && compareVersions(r.version, version) > 0).length;
    if (isHostedKey(b.repo)) {
      const row = await getHosted(env, b.repo);
      if (!row || newerReadyDev >= KEEP_HOSTED.dev) continue;
      await indexTag(env, row, b, `v${version}`).catch((e) => console.error("hosted submit recovery failed", b.repo, b.build, e));
    } else if (newerReadyDev < 1) {
      const g = await env.DB.prepare("SELECT * FROM gizlets WHERE repo = ?").bind(b.repo).first<GizletRow>();
      if (!g || isRemoved(g.visibility)) continue;
      await indexRepoBuildTag(env, g, b, `v${version}`).catch((e) => console.error("repo submit recovery failed", b.repo, b.build, e));
    }
  }
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE hosted_gizlets SET promoting_tag = NULL, promoting_at = NULL
        WHERE promoting_tag IS NOT NULL AND coalesce(promoting_at, 0) < ?1
          AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = hosted_gizlets.repo AND r.tag = hosted_gizlets.promoting_tag AND r.status IN ('pending', 'mirroring', 'checking'))`,
    ).bind(now - PROMOTION_RESERVE_TTL_MS),
    env.DB.prepare(
      `UPDATE repo_upload_state SET promoting_tag = NULL, promoting_at = NULL
        WHERE promoting_tag IS NOT NULL AND coalesce(promoting_at, 0) < ?1
          AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = repo_upload_state.repo AND r.tag = repo_upload_state.promoting_tag AND r.status IN ('pending', 'mirroring', 'checking'))`,
    ).bind(now - PROMOTION_RESERVE_TTL_MS),
    env.DB.prepare("UPDATE hosted_builds SET status = 'expired' WHERE status = 'uploading' AND expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM hosted_tags WHERE created_at < ?1 AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = hosted_tags.repo AND r.tag = hosted_tags.tag)").bind(now - 3_600_000),
    env.DB.prepare("DELETE FROM promoted_releases WHERE created_at < ?1 AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = promoted_releases.repo AND r.tag = promoted_releases.tag)").bind(now - 3_600_000),
    env.DB.prepare("DELETE FROM package_lineage WHERE NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = package_lineage.repo AND r.tag = package_lineage.tag)"),
    env.DB.prepare(
      `DELETE FROM hosted_build_files WHERE EXISTS (SELECT 1 FROM hosted_builds b WHERE b.repo = hosted_build_files.repo AND b.build = hosted_build_files.build
         AND b.status != 'uploading' AND b.created_at < ?1
         AND NOT EXISTS (SELECT 1 FROM hosted_tags t WHERE t.repo = b.repo AND t.build = b.build))`,
    ).bind(now - 86_400_000),
  ]);
  const { results } = await env.DB.prepare(
    `SELECT repo, sha256, object, upload_id FROM hosted_blobs b WHERE created_at < ?
       AND NOT EXISTS (SELECT 1 FROM hosted_build_files f WHERE f.repo = b.repo AND f.sha256 = b.sha256) LIMIT 100`,
  )
    .bind(now - 3_600_000)
    .all<{ repo: string; sha256: string; object: string; upload_id: string | null }>();
  for (const b of results) {
    try {
      if (b.upload_id) await env.BUCKET.resumeMultipartUpload(b.object, b.upload_id).abort().catch(() => {});
      await env.BUCKET.delete(b.object);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM hosted_blob_parts WHERE repo = ? AND sha256 = ?").bind(b.repo, b.sha256),
        env.DB.prepare("DELETE FROM hosted_blobs WHERE repo = ?1 AND sha256 = ?2 AND NOT EXISTS (SELECT 1 FROM hosted_build_files f WHERE f.repo = ?1 AND f.sha256 = ?2)").bind(b.repo, b.sha256),
      ]);
    } catch (e) {
      console.error("hosted blob sweep failed", b.repo, b.sha256, e);
    }
  }
}

export { KEEP_HOSTED };
