/**
 * Unified build uploads and explicit stable-pointer management (docs/hosted-publish.md) for both
 * hosted gizlets (`gizlet.io/<owner>/<slug>`) and GitHub-linked gizlets (`github.com/<owner>/<repo>`).
 *
 * Clients patch `manifest.json` + `CHECKSUMS` with the assigned `<base>-dev.<N>` version before
 * uploading. The server never rewrites `.gzl` bytes or copies blobs to a second R2 key: uploaded
 * blobs live at `hosted/<repo>/blobs/<sha256>` and `packages.object` points directly at them.
 * Marking any ready release as stable (or rolling back) updates `gizlets.stable_tag` and
 * `previous_stable_tag` synchronously in D1 with zero R2 copy.
 */
import type { Pool } from "pg";
import { githubAccount, type AccountUser } from "./account";
import { dlUrl, getGizlet, isBlocked, isWebHidden, parse, rowClassification, shownReason, type GizletRow, type PackageRow, type ReleaseAssetRow, type ReleaseSource } from "./db";
import { assertIndexingAllowed, ownerKeyForUser, RemovedReleaseError, RepeatInfringerError, strikeStatus } from "./dmca";
import { claimLink, currentLink, currentLinks, getLink, gizletKey, LINK_MAX, linkProblem, minLengthOf, normalizeLinkId, shortUrl, type LinkProblem } from "./links";
import type { Env } from "./env";
import { canManage, githubUser, appCanManage, repoDetails, userRepoList, UpstreamError, UserTokenRejected } from "./github";
import { KEEP_HOSTED } from "./hosted-keep";
import { enforceSingleVersionAssets } from "./mirror";
import { appPackageLimitForBuild } from "./package-limit";
import { deleteGizlet, indexRelease, refreshLatest } from "./registry";
import { artKey, deletePrefix } from "./r2";
import { hostedRef, isHostedKey, pagePath, repoRef, slugOk, type RepoRef } from "./repo";
import { validateSpecDependencies } from "./runtimes";
import { getPlatformIds } from "./platforms";
import { compareVersions, IndexError, MAX_PACKAGE_BYTES, MAX_TOML_BYTES, packageAssetsSchema, parseGizletToml, platformOf, storedSpec, totalPackageBytes, type AssetKind, type Category, type DetectRule, type GamePlatform, type GizletToml, type Kind, type Platform, type Tier } from "./schema";
import { MAX_WEB_PACKAGE, WEB_TARGET } from "./check";
import {
  fromMs,
  fromMsOrNull,
  isPgCode,
  pgWrite,
  queryAll,
  queryExec,
  queryOne,
  toMs,
  toMsOrNull,
  withTransaction,
} from "./pg";

/** Every part of a blob except its last is 16 MiB (over R2's 5 MiB minimum, <20s on slow links). */
export const DEFAULT_PART_SIZE = 16 * 1024 * 1024;
const BUILD_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_HOSTED = 20;
export const MAX_HOSTED_ADMIN = 10_000;
const MAX_BUILDS_PER_DAY = 50;
const MAX_ART_BYTES = 10 * 1024 * 1024;
const BRANCH_CACHE_MS = 60 * 1000;
const REPOSITORY_ID_BASE = 1_000_000_000_000;
const ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/;
const SHA256 = /^[0-9a-f]{64}$/;
const NEXT_VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
/** Plain release version without prerelease/build suffix or double dots, matching version.sh. */
const PLAIN_VERSION = /^(?=.{1,48}$)[0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*$/;
export const UPLOAD_TOKEN_PREFIX = "gzu_";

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
  github_private: boolean | number | null;
  github_default_branch: string | null;
  github_branch_checked_at: number | null;
  github_bound_by: string | null;
  github_bound_at: number | null;
  created_at: number;
  deleted_at: number | null;
}

function normalizeHostedRow(raw: Record<string, unknown>): HostedRow {
  return {
    ...(raw as unknown as HostedRow),
    repository_id: Number(raw.repository_id),
    next_build: Number(raw.next_build ?? 1),
    github_repository_id: raw.github_repository_id == null ? null : Number(raw.github_repository_id),
    github_private: raw.github_private == null ? null : Boolean(raw.github_private),
    promoting_at: toMsOrNull(raw.promoting_at as Date | string | number | null),
    github_branch_checked_at: toMsOrNull(raw.github_branch_checked_at as Date | string | number | null),
    github_bound_at: toMsOrNull(raw.github_bound_at as Date | string | number | null),
    created_at: toMs(raw.created_at as Date | string | number),
    deleted_at: toMsOrNull(raw.deleted_at as Date | string | number | null),
  };
}

export interface BuildRow {
  repo: string;
  build: number;
  version: string;
  tag: string | null;
  status: "reserved" | "uploading" | "submitted" | "expired";
  toml: string;
  source: Source;
  commit_sha: string | null;
  created_by: string | null;
  upload_token_hash: string | null;
  created_at: number;
  expires_at: number;
  submitted_at: number | null;
}

function normalizeBuildRow(raw: Record<string, unknown>): BuildRow {
  return {
    ...(raw as unknown as BuildRow),
    build: Number(raw.build),
    created_at: toMs(raw.created_at as Date | string | number),
    expires_at: toMs(raw.expires_at as Date | string | number),
    submitted_at: toMsOrNull(raw.submitted_at as Date | string | number | null),
  };
}

/** A refusal the API answers as `{"error": {"code", "message", ...extra}}`. */
export class HostedProblem extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 422 | 429 | 502,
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
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const buildTagOf = (b: Pick<BuildRow, "tag" | "version" | "build">) => b.tag ?? `v${b.version}-dev.${b.build}`;
const buildVersionOf = (b: Pick<BuildRow, "tag" | "version" | "build">) => buildTagOf(b).replace(/^v/, "");

async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return hex(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
}

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function mintUploadToken(): Promise<{ token: string; hash: string }> {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const token = `${UPLOAD_TOKEN_PREFIX}${base64url(raw)}`;
  return { token, hash: await sha256Hex(token) };
}

export function extractUploadToken(req: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  return m?.[1]?.startsWith(UPLOAD_TOKEN_PREFIX) ? m[1] : null;
}

/**
 * Verify a build-scoped `gzu_...` upload token against Postgres (zero GitHub API calls).
 */
export async function verifyBuildUploadToken(
  env: Env,
  repo: string,
  buildNumber: number,
  req: Request,
  { allowSubmitted = false } = {},
): Promise<BuildRow> {
  const token = extractUploadToken(req);
  if (!token) throw new HostedProblem(401, "unauthorized", "send the build upload_token: Authorization: Bearer gzu_...");
  if (!Number.isSafeInteger(buildNumber) || buildNumber < 1) throw new HostedProblem(404, "not_found", `${repo} has no build ${buildNumber}`);
  const db = pgWrite(env);
  const hash = await sha256Hex(token);
  const rawRow = await queryOne<Record<string, unknown>>(
    db,
    "SELECT * FROM hosted_builds WHERE repo = $1 AND build = $2 AND upload_token_hash = $3",
    [repo, buildNumber, hash],
  );
  if (!rawRow) throw new HostedProblem(401, "unauthorized", "invalid or expired upload token");
  const row = normalizeBuildRow(rawRow);

  // Confirm the gizlet has not been deleted or blocked since the build was opened.
  if (isHostedKey(repo)) {
    const [h, g] = await Promise.all([
      queryOne(db, "SELECT 1 FROM hosted_gizlets WHERE repo = $1 AND deleted_at IS NULL", [repo]),
      queryOne<{ visibility: string }>(db, "SELECT visibility FROM gizlets WHERE repo = $1", [repo]),
    ]);
    if (!h) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
    if (g && isBlocked(g.visibility)) throw new HostedProblem(403, g.visibility, `${repo} is ${g.visibility}`);
  } else {
    const g = await queryOne<{ visibility: string }>(db, "SELECT visibility FROM gizlets WHERE repo = $1", [repo]);
    if (!g) throw new HostedProblem(404, "not_found", `${repo} is not a gizlet`);
    if (isBlocked(g.visibility)) throw new HostedProblem(403, g.visibility, `${repo} is ${g.visibility}`);
  }

  if (row.status === "submitted") {
    if (allowSubmitted) return row;
    throw new HostedProblem(409, "build_submitted", `build ${buildNumber} has already been submitted`);
  }
  if (row.status === "expired" || row.expires_at <= Date.now()) {
    throw new HostedProblem(410, "build_expired", `build ${buildNumber} expired; open a new build`);
  }
  return row;
}

export async function getHosted(env: Env, repo: string): Promise<HostedRow | null> {
  const row = await queryOne<Record<string, unknown>>(
    pgWrite(env),
    "SELECT * FROM hosted_gizlets WHERE repo = $1 AND deleted_at IS NULL",
    [repo],
  );
  return row ? normalizeHostedRow(row) : null;
}

/** The hosted gizlet a route names, for its owner; HostedProblem otherwise. */
export async function ownHosted(env: Env, ref: RepoRef | null, userId: string): Promise<HostedRow> {
  const row = ref && isHostedKey(ref.key) ? await getHosted(env, ref.key) : null;
  if (!row) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
  if (row.owner_user_id !== userId) throw new HostedProblem(403, "not_owner", "only its owner can publish this gizlet");
  return row;
}

/** Fallback art read for src/dl.ts resizedArt when an uploaded release's art is fetched from its blob. */
export async function readUploadedArt(env: Env, repo: string, tag: string, path: string): Promise<Uint8Array | null> {
  const row = await queryOne<{ size: number; object: string; complete: boolean }>(
    pgWrite(env),
    `SELECT f.size, b.object, b.complete
       FROM hosted_tags t
       JOIN hosted_build_files f ON f.repo = t.repo AND f.build = t.build AND f.kind = 'art' AND f.path = $3
       JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
      WHERE t.repo = $1 AND t.tag = $2`,
    [repo, tag, path],
  );
  if (!row || !row.complete || row.size > MAX_ART_BYTES) return null;
  const obj = await env.BUCKET.get(row.object);
  if (!obj) return null;
  const bytes = new Uint8Array(await obj.arrayBuffer());
  return bytes.length === row.size ? bytes : null;
}

// --- Reading gizlet.toml ------------------------------------------------------------------------

async function parseToml(env: Env, text: unknown, repo?: string): Promise<GizletToml> {
  if (typeof text !== "string" || !text.trim()) throw new HostedProblem(422, "bad_toml", "gizlet_toml must be the text of gizlet.toml");
  if (new TextEncoder().encode(text).length > MAX_TOML_BYTES) throw new HostedProblem(422, "bad_toml", `gizlet.toml is larger than ${MAX_TOML_BYTES} bytes`);
  const allowedPlatforms = await getPlatformIds(env, { includeDisabled: true });
  try {
    return parseGizletToml(text, repo, { allowedPlatforms });
  } catch (e) {
    if (e instanceof IndexError) throw new HostedProblem(422, "bad_toml", e.message);
    throw e;
  }
}

/** The repository paths gizlet.toml names, which a build uploads or reuses with its packages. */
export function artPaths(spec: GizletToml): string[] {
  return [...new Set([spec.icon, spec.cover, spec.pattern, ...spec.screenshots, ...Object.values(spec.about)].filter((f): f is string => !!f))];
}

/** POST /api/v1/hosted/inspect: what a gizlet.toml says, so clients need no TOML parser. */
export async function inspect(env: Env, text: unknown) {
  const spec = await parseToml(env, text);
  return {
    id: spec.id,
    name: spec.name,
    version: spec.version,
    kind: spec.kind,
    category: spec.kind === "app" ? spec.category : null,
    platform: spec.kind === "app" ? (spec.platform ?? "native") : null,
    hosted: spec.hosted ?? null,
    files: artPaths(spec),
    assets: (spec.assets ?? []).map((a) => ({
      name: a.name,
      mount: a.mount,
      kind: a.kind ?? "dir",
      download: a.download ?? true,
      required: a.required ?? true,
      ...(a.generic ? { generic: true } : {}),
      ...(a.title ? { title: a.title } : {}),
      ...(a.titles && Object.keys(a.titles).length ? { titles: a.titles } : {}),
      ...(a.detect?.length ? { detect: a.detect } : {}),
      ...(a.download === false ? {} : { file: a.file }),
    })),
    packages: spec.packages.map((p) => {
      const schema = packageAssetsSchema(spec, p);
      return {
        target: p.target,
        tier: p.tier,
        entry: p.entry ?? null,
        platform: platformOf(p.target),
        ...(p.rootfs ? { rootfs: p.rootfs } : {}),
        ...(p.runner ? { runner: p.runner } : {}),
        ...(p.runtimes?.length ? { runtimes: p.runtimes } : {}),
        ...(p.args?.length ? { args: p.args } : {}),
        ...(p.payload ? { payload: p.payload } : {}),
        ...(p.mount_names?.length ? { mount_names: p.mount_names } : {}),
        ...(p.assets?.length ? { assets: p.assets, ...(schema ? { schema } : {}) } : {}),
      };
    }),
  };
}

// --- Creating and listing -----------------------------------------------------------------------

export const mayHost = (u: AccountUser) => Boolean(u.emailVerified || u.githubLogin || u.xLogin || u.discordUsername);

export async function createHosted(
  env: Env,
  user: AccountUser,
  handle: string,
  body: Record<string, unknown> | null,
  opts: { pool?: Pool; allowBindGithub?: boolean; maxHosted?: number } = {},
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

  const db = pgWrite(env);
  const rawGithub = typeof body?.github_repo === "string" ? body.github_repo.trim() : "";
  let bound: { details: { id: number; owner: string; name: string; private: boolean; default_branch: string } } | null = null;
  if (rawGithub) {
    if (!opts.allowBindGithub || !opts.pool) {
      throw new HostedProblem(403, "browser_required", "use gizlet.io or the Launcher to bind a GitHub repository");
    }
    const { ref: ghRef, details } = await managedRepo(env, opts.pool, user.id, rawGithub);
    const store = await queryOne(db, "SELECT 1 FROM gizlets WHERE repo = $1 OR (repository_id = $2 AND repo LIKE 'github.com/%') LIMIT 1", [
      ghRef.key,
      details.id,
    ]);
    if (store) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already published to the Store from GitHub`);
    const existingBound = await queryOne(db, "SELECT 1 FROM hosted_gizlets WHERE deleted_at IS NULL AND github_repository_id = $1 LIMIT 1", [details.id]);
    if (existingBound) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already bound to another hosted gizlet`);
    bound = { details };
  }

  const taken = await queryOne(db, "SELECT repo FROM hosted_gizlets WHERE repo = $1", [ref.key]);
  if (taken || (await queryOne(db, "SELECT 1 FROM deleted_gizlets WHERE repo = $1", [ref.key]))) {
    throw new HostedProblem(409, "exists", `${ref.key} is already taken; choose another slug`);
  }
  const idTaken = await queryOne(
    db,
    "SELECT 1 FROM gizlets WHERE app_id = $1 UNION ALL SELECT 1 FROM hosted_gizlets WHERE app_id = $1 AND deleted_at IS NULL LIMIT 1",
    [id],
  );
  if (idTaken) throw new HostedProblem(409, "id_taken", `${id} is already another gizlet's id; change the id in gizlet.toml`);
  const nowDate = new Date();
  const maxHosted = opts.maxHosted ?? MAX_HOSTED;
  const boundBy = bound ? (user.handle ?? user.githubLogin ?? user.name) : null;
  const inserted = await withTransaction(env, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('hosted_gizlets_repo_id'))");
    return queryExec(
      client,
      `INSERT INTO hosted_gizlets (
         repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at,
         github_repository_id, github_repo, github_private, github_default_branch, github_branch_checked_at, github_bound_by, github_bound_at
       )
       SELECT $1, $2, $3, $4, $5, $6, (SELECT COALESCE(max(repository_id), $7::bigint) + 1 FROM hosted_gizlets), $8, $9,
         $11, $12, $13, $14, $15, $16, $17
       WHERE (SELECT count(*) FROM hosted_gizlets WHERE owner_user_id = $2 AND deleted_at IS NULL) < $10`,
      [
        ref.key,
        user.id,
        handle,
        ref.name,
        id,
        name,
        REPOSITORY_ID_BASE - 1,
        version,
        nowDate,
        maxHosted,
        bound?.details.id ?? null,
        bound ? `${bound.details.owner}/${bound.details.name}` : null,
        bound ? Boolean(bound.details.private) : null,
        bound?.details.default_branch ?? null,
        bound ? nowDate : null,
        boundBy,
        bound ? nowDate : null,
      ],
    );
  }).catch((e: unknown) => {
    const constraint = String((e as { constraint?: unknown })?.constraint ?? e);
    if (isPgCode(e, "23505")) {
      if (constraint.includes("github_repository_id")) {
        throw new HostedProblem(409, "repo_taken", `${bound?.details.owner}/${bound?.details.name} is already bound to another hosted gizlet`);
      }
      throw new HostedProblem(409, "exists", `${ref.key} is already taken; choose another slug`);
    }
    throw e;
  });
  if (!inserted) throw new HostedProblem(409, "too_many_gizlets", `an account can have ${maxHosted} hosted gizlets; delete one first`);
  const created = (await getHosted(env, ref.key))!;
  if (gizletId) {
    let claimed: Awaited<ReturnType<typeof claimLink>>;
    try {
      claimed = await claimLink(env, { repo: created.repo, repository_id: created.repository_id }, gizletId, user.id);
    } catch (e) {
      await db.query("DELETE FROM hosted_gizlets WHERE repo = $1", [created.repo]).catch(() => {});
      throw e;
    }
    if (!claimed.ok) {
      await db.query("DELETE FROM hosted_gizlets WHERE repo = $1", [created.repo]).catch(() => {});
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
  warnings?: string[] | string;
  spec_json?: GizletToml | string;
  source?: ReleaseSource;
  mirrored?: boolean | number;
  published_at: number;
  promoted_at?: number | null;
  promoted_by?: string | null;
}

async function releasesOf(env: Env, repos: string[]): Promise<Map<string, ReleaseLite[]>> {
  const out = new Map<string, ReleaseLite[]>(repos.map((r) => [r, []]));
  if (!repos.length) return out;
  const results = await queryAll<{ repo: string; tag: string; version: string; status: ReleaseLite["status"]; error: string | null; published_at: Date }>(
    pgWrite(env),
    "SELECT repo, tag, version, status, error, published_at FROM releases WHERE repo = ANY($1::text[])",
    [repos],
  );
  for (const r of results) out.get(r.repo)?.push({ ...r, published_at: toMs(r.published_at) });
  return out;
}

const byNewest = (a: Pick<ReleaseLite, "version" | "published_at">, b: Pick<ReleaseLite, "version" | "published_at">) =>
  compareVersions(b.version, a.version) || b.published_at - a.published_at;

const shareUrl = (env: Env, repo: string) => `${env.SITE_ORIGIN}${pagePath(repo)}`;

/** GET /api/v1/hosted: the account's hosted gizlets. */
export async function listHosted(env: Env, userId: string) {
  const db = pgWrite(env);
  const rawResults = await queryAll<Record<string, unknown>>(
    db,
    "SELECT * FROM hosted_gizlets WHERE owner_user_id = $1 AND deleted_at IS NULL ORDER BY created_at",
    [userId],
  );
  const results = rawResults.map(normalizeHostedRow);
  const repos = results.map((r) => r.repo);
  const [rels, links] = await Promise.all([
    releasesOf(env, repos),
    currentLinks(env, results.map((r) => ({ repo: r.repo, repository_id: r.repository_id }))),
  ]);
  const shown = new Map<string, { name: string; icon: string | null; visibility: string; latest_tag: string | null; stable_tag: string | null; previous_stable_tag: string | null; version: string | null }>();
  if (repos.length) {
    const g = await queryAll<{ repo: string; name: string; icon: string | null; visibility: string; latest_tag: string | null; stable_tag: string | null; previous_stable_tag: string | null; version: string | null }>(
      db,
      "SELECT repo, name, icon, visibility, latest_tag, stable_tag, previous_stable_tag, version FROM gizlets WHERE repo = ANY($1::text[])",
      [repos],
    );
    for (const row of g) shown.set(row.repo, row);
  }
  return {
    gizlets: results.map((r) => {
      const g = shown.get(r.repo);
      const id = links.get(r.repo) ?? null;
      const ready = rels.get(r.repo)!.filter((x) => x.status === "ready").sort(byNewest);
      const stableTag = g?.stable_tag && ready.some((x) => x.tag === g.stable_tag) ? g.stable_tag : null;
      const prevStableTag = g?.previous_stable_tag && ready.some((x) => x.tag === g.previous_stable_tag) ? g.previous_stable_tag : null;
      const newest = ready[0]?.tag ?? null;
      return {
        repo: r.repo,
        owner: r.owner,
        slug: r.slug,
        id: r.app_id,
        name: g?.name ?? r.name,
        icon_url: (!g || !isBlocked(g.visibility)) && g?.icon && g.latest_tag ? `${env.DL_ORIGIN}/${r.repo}/${encodeURIComponent(g.latest_tag)}/${g.icon}` : null,
        version: g?.version ?? null,
        next_build: r.next_build,
        stable: stableTag,
        stable_tag: stableTag,
        previous_stable: prevStableTag,
        previous_stable_tag: prevStableTag,
        dev: newest,
        github: r.github_repo ? `github.com/${r.github_repo}` : null,
        gizlet_id: id,
        short_link: id,
        short_url: id ? shortUrl(env, id) : null,
        share_url: g && isWebHidden(g.visibility) ? null : shareUrl(env, r.repo),
      };
    }),
  };
}

// --- The state the publish consoles show -----------------------------------------------------------

const RELEASE_STATUS = {
  pending: "checking",
  mirroring: "checking",
  checking: "checking",
  scanning: "checking",
  quarantined: "failed",
  ready: "ready",
  failed: "failed",
} as const;

/** Store art paths available to reuse from the latest ready release, with preview URLs. */
async function latestReusableArt(
  env: Env,
  repo: string,
  latestReady: { tag: string; spec_json: GizletToml | string } | undefined,
): Promise<{ path: string; url: string }[]> {
  if (!latestReady) return [];
  let paths: string[];
  try {
    paths = artPaths(storedSpec(latestReady.spec_json, repo));
  } catch {
    return [];
  }
  if (!paths.length) return [];
  const checks = await Promise.all(
    paths.map(async (path) => {
      const head = await env.BUCKET.head(artKey(repo, latestReady.tag, path));
      return head ? { path, url: dlUrl(env, repo, latestReady.tag, path) } : null;
    }),
  );
  return checks.filter((x): x is { path: string; url: string } => x !== null);
}

/** Shared asset packs available to reuse from the latest ready release (verified in R2 and not infected). */
async function latestReusableAssets(
  env: Env,
  repo: string,
  latestReady: { tag: string; revision: number; spec_json: GizletToml | string } | undefined,
): Promise<{ name: string; mount: string; kind: AssetKind; file: string; size: number; sha256: string }[]> {
  if (!latestReady) return [];
  let declaredOrder: string[];
  try {
    declaredOrder = (storedSpec(latestReady.spec_json, repo).assets ?? []).filter((a) => a.download !== false).map((a) => a.name);
  } catch {
    return [];
  }
  if (!declaredOrder.length) return [];
  const results = await queryAll<{ name: string; mount: string; kind: AssetKind; file: string; size: number; sha256: string; object: string }>(
    pgWrite(env),
    `SELECT a.name, a.mount, a.kind, a.file, a.size, a.sha256, a.object
       FROM release_assets a
      WHERE a.repo = $1 AND a.tag = $2 AND a.revision = $3
        AND a.download = true
        AND a.size IS NOT NULL AND a.sha256 IS NOT NULL AND a.object IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM infected i WHERE i.sha256 = a.sha256)`,
    [repo, latestReady.tag, latestReady.revision],
  );
  if (!results.length) return [];
  const byName = new Map(results.map((r) => [r.name, r]));
  const ordered = declaredOrder.map((n) => byName.get(n)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const checks = await Promise.all(
    ordered.map(async (a) => {
      const head = await env.BUCKET.head(a.object);
      return head && head.size === a.size ? { name: a.name, mount: a.mount, kind: a.kind ?? "dir", file: a.file, size: a.size, sha256: a.sha256 } : null;
    }),
  );
  return checks.filter((x): x is NonNullable<typeof x> => x !== null);
}

interface ManageTarget {
  kind: "hosted" | "github";
  gizletKind: Kind;
  category: Category | null;
  platform: GamePlatform | null;
  repo: string;
  owner: string;
  slug: string;
  appId: string;
  name: string;
  iconUrl: string | null;
  repositoryId: number | null;
  nextBuild: number;
  stableTag: string | null;
  previousStableTag: string | null;
  github: { repo: string; repository_id: number | null; private: boolean; bound_by: string | null; bound_at: string | null } | null;
  shortLink: string | null;
  visibility: string | null;
  visibilityReason: string | null;
  publish?: boolean;
  takenDown: boolean;
  canManage: boolean;
}

async function buildManageState(env: Env, target: ManageTarget) {
  const db = pgWrite(env);
  const now = Date.now();
  const [rawRels, rawBuilds, tags, files] = await Promise.all([
    queryAll<{
      tag: string;
      version: string;
      revision: number;
      status: ReleaseLite["status"];
      error: string | null;
      warnings: string[] | string;
      spec_json: GizletToml | string;
      source: ReleaseSource;
      mirrored: boolean;
      published_at: Date;
      promoted_at: Date | null;
      promoted_by: string | null;
    }>(
      db,
      "SELECT tag, version, revision, status, error, warnings, spec_json, source, mirrored, published_at, promoted_at, promoted_by FROM releases WHERE repo = $1 ORDER BY published_at DESC LIMIT 100",
      [target.repo],
    ),
    queryAll<Record<string, unknown>>(db, "SELECT * FROM hosted_builds WHERE repo = $1 ORDER BY build DESC LIMIT 100", [target.repo]),
    queryAll<{ tag: string; build: number }>(db, "SELECT tag, build FROM hosted_tags WHERE repo = $1", [target.repo]),
    queryAll<{ build: number; target: string }>(db, "SELECT build, target FROM hosted_build_files WHERE repo = $1 AND kind = 'package'", [target.repo]),
  ]);
  const rels = rawRels.map((r) => ({ ...r, published_at: toMs(r.published_at), promoted_at: toMsOrNull(r.promoted_at) }));
  const builds = rawBuilds.map(normalizeBuildRow);

  const byNumber = new Map(builds.map((b) => [b.build, b]));
  const buildOf = new Map(tags.map((t) => [t.tag, t.build]));
  const order: Platform[] = ["gizlet-os", "windows", "macos", "web"];
  const platformsFromSpec = (specJson: GizletToml | string): Platform[] => {
    try {
      const spec = storedSpec(specJson, target.repo);
      const have = new Set(spec.packages.map((p) => platformOf(p.target)));
      return order.filter((p) => have.has(p));
    } catch {
      return [];
    }
  };
  const platformsFromBuild = (n: number): Platform[] => {
    const have = new Set(files.filter((f) => f.build === n).map((f) => platformOf(f.target)));
    return order.filter((p) => have.has(p));
  };

  const sortedRels = [...rels].sort(byNewest);
  const readyRels = sortedRels.filter((r) => r.status === "ready");
  const stableTag = target.stableTag && readyRels.some((r) => r.tag === target.stableTag) ? target.stableTag : null;
  const prevStableTag =
    target.previousStableTag && target.previousStableTag !== stableTag && readyRels.some((r) => r.tag === target.previousStableTag)
      ? target.previousStableTag
      : null;
  const latestReady = readyRels[0];
  const latestNonStableDev = readyRels.find((r) => r.tag !== stableTag)?.tag ?? null;
  const [latestArt, latestAssets] = await Promise.all([
    latestReusableArt(env, target.repo, latestReady),
    latestReusableAssets(env, target.repo, latestReady),
  ]);

  const entries: Record<string, unknown>[] = [];
  for (const b of builds) {
    if ((b.status !== "reserved" && b.status !== "uploading") || b.expires_at <= now) continue;
    const tag = buildTagOf(b);
    entries.push({
      build: b.build,
      tag,
      version: tag.replace(/^v/, ""),
      channel: "dev",
      status: b.status,
      role: "pending",
      is_stable: false,
      is_previous_stable: false,
      promotable: false,
      source: { kind: b.source, ...(b.commit_sha ? { commit: b.commit_sha } : {}) },
      platforms: platformsFromBuild(b.build),
      error: null,
      warnings: [],
      created_at: iso(b.created_at),
      expires_at: iso(b.expires_at),
      promoted_at: null,
      promoted_by: null,
    });
  }

  for (const r of sortedRels) {
    const status = RELEASE_STATUS[r.status];
    const n = buildOf.get(r.tag) ?? null;
    const b = n != null ? byNumber.get(n) : undefined;
    const isStable = status === "ready" && r.tag === stableTag;
    const isPrev = status === "ready" && r.tag === prevStableTag;
    let role: string;
    if (status === "checking") role = "pending";
    else if (status === "failed") role = "failed";
    else if (isStable) role = "stable";
    else if (isPrev) role = "previous_stable";
    else if (r.tag === latestNonStableDev) role = "latest";
    else role = "spare";

    const source =
      r.source === "uploaded" && b
        ? { kind: b.source, ...(b.commit_sha ? { commit: b.commit_sha } : {}) }
        : r.source === "uploaded"
          ? { kind: "web" as Source }
          : { kind: "github-release" };
    const inR2 = r.source === "uploaded" || Boolean(r.mirrored);
    const promotable = status === "ready" && !isStable && inR2 && target.canManage && !target.takenDown;
    let hasAssets = false;
    try {
      hasAssets = Boolean(storedSpec(r.spec_json, target.repo).assets?.some((a) => a.download !== false));
    } catch {
      hasAssets = false;
    }
    entries.push({
      build: n,
      tag: r.tag,
      version: r.version,
      channel: isStable ? "stable" : "dev",
      status,
      role,
      is_stable: isStable,
      is_previous_stable: isPrev,
      promotable,
      has_assets: hasAssets,
      source,
      platforms: platformsFromSpec(r.spec_json),
      error: status === "failed" ? r.error : null,
      warnings: parse<string[]>(r.warnings, []),
      created_at: iso(b ? b.created_at : r.published_at),
      promoted_at: r.promoted_at ? iso(r.promoted_at) : null,
      promoted_by: r.promoted_by ?? null,
    });
  }

  const stableRel = stableTag ? readyRels.find((r) => r.tag === stableTag) : undefined;
  const activeRel = stableRel ?? latestReady ?? sortedRels[0];
  let activeSpec: GizletToml | null = null;
  if (activeRel?.spec_json) {
    try {
      activeSpec = storedSpec(activeRel.spec_json, target.repo);
    } catch {
      activeSpec = null;
    }
  }
  const gizletKind: Kind = activeSpec?.kind ?? target.gizletKind;
  const category: Category | null = gizletKind === "app" ? (activeSpec?.category ?? target.category ?? "app") : null;
  const platform: GamePlatform | null =
    gizletKind === "app" ? (activeSpec?.platform ?? target.platform ?? "native") : null;
  const specPkgs = activeSpec
    ? [...activeSpec.packages].sort((a, b) => Number(platformOf(b.target) === "gizlet-os") - Number(platformOf(a.target) === "gizlet-os"))
    : [];
  const runner = specPkgs.find((p) => p.runner)?.runner ?? null;
  const runtimes = [...new Set(specPkgs.flatMap((p) => p.runtimes ?? []))];
  const args = specPkgs.find((p) => p.args?.length)?.args ?? [];
  const payload = specPkgs.find((p) => p.payload)?.payload ?? null;
  const rootfs = specPkgs.find((p) => p.rootfs)?.rootfs ?? null;
  const mountNames = gizletKind === "runtime" ? [...new Set(specPkgs.flatMap((p) => p.mount_names ?? []))] : [];

  return {
    kind: target.kind,
    gizlet_kind: gizletKind,
    category,
    platform,
    runner,
    runtimes,
    args,
    payload,
    rootfs,
    mount_names: mountNames,
    repo: target.repo,
    owner: target.owner,
    slug: target.slug,
    id: target.appId,
    name: target.name,
    icon_url: target.iconUrl,
    repository_id: target.repositoryId,
    version: stableRel?.version ?? latestReady?.version ?? null,
    next_build: target.nextBuild,
    stable: stableTag,
    stable_tag: stableTag,
    previous_stable: prevStableTag,
    previous_stable_tag: prevStableTag,
    dev: latestReady?.tag ?? null,
    latest_art: latestArt,
    latest_reusable_assets: latestAssets,
    github: target.github,
    short_link: target.shortLink,
    gizlet_id: target.shortLink,
    short_url: target.shortLink ? shortUrl(env, target.shortLink) : null,
    share_url: target.visibility && isWebHidden(target.visibility) ? null : shareUrl(env, target.repo),
    visibility: target.visibility,
    visibility_reason: target.visibilityReason,
    ...(target.publish !== undefined ? { publish: target.publish } : {}),
    taken_down: target.takenDown,
    can_manage: target.canManage && !target.takenDown,
    builds: entries,
  };
}

export async function hostedState(env: Env, row: HostedRow) {
  const db = pgWrite(env);
  const [g, link] = await Promise.all([
    queryOne<{
      repo: string;
      app_id: string;
      version: string | null;
      name: string;
      kind: Kind;
      category: string;
      tags: string[] | string;
      platform: string | null;
      icon: string | null;
      visibility: string;
      visibility_reason: string | null;
      latest_tag: string | null;
      stable_tag: string | null;
      previous_stable_tag: string | null;
    }>(
      db,
      "SELECT repo, app_id, version, name, kind, category, tags, platform, icon, visibility, visibility_reason, latest_tag, stable_tag, previous_stable_tag FROM gizlets WHERE repo = $1",
      [row.repo],
    ),
    queryOne<{ id: string }>(
      db,
      "SELECT id FROM links WHERE expires_at IS NULL AND gizlet IN ($1, $2) ORDER BY created_at DESC LIMIT 1",
      [gizletKey({ repo: row.repo, repository_id: row.repository_id }), `repo:${row.repo}`],
    ),
  ]);
  const takenDown = g ? isBlocked(g.visibility) : false;
  const cls = g ? rowClassification(g) : null;
  const gizletKind: Kind = cls?.kind ?? "app";
  const category: Category | null = gizletKind === "app" ? ((cls?.category as Category | undefined) ?? "app") : null;
  const platform: GamePlatform | null =
    gizletKind === "app" ? ((g?.platform as GamePlatform | null) ?? "native") : null;
  return buildManageState(env, {
    kind: "hosted",
    gizletKind,
    category,
    platform,
    repo: row.repo,
    owner: row.owner,
    slug: row.slug,
    appId: row.app_id,
    name: g?.name ?? row.name,
    iconUrl: (!g || !isBlocked(g.visibility)) && g?.icon && g.latest_tag ? dlUrl(env, row.repo, g.latest_tag, g.icon) : null,
    repositoryId: row.repository_id,
    nextBuild: row.next_build,
    stableTag: g?.stable_tag ?? null,
    previousStableTag: g?.previous_stable_tag ?? null,
    github: row.github_repository_id
      ? { repo: `github.com/${row.github_repo}`, repository_id: row.github_repository_id, private: Boolean(row.github_private), bound_by: row.github_bound_by, bound_at: iso(row.github_bound_at ?? row.created_at) }
      : null,
    shortLink: link?.id ?? null,
    visibility: g?.visibility ?? null,
    visibilityReason: g?.visibility_reason ?? null,
    takenDown,
    canManage: true,
  });
}

/** Unified management state for a GitHub-based gizlet (`github.com/<owner>/<repo>`). */
export async function repoManageState(env: Env, g: GizletRow, canManageRepo: boolean) {
  const [uploadState, linkId] = await Promise.all([
    queryOne<{ next_build: number }>(pgWrite(env), "SELECT next_build FROM repo_upload_state WHERE repo = $1", [g.repo]),
    currentLink(env, g),
  ]);
  const takenDown = isBlocked(g.visibility);
  const cls = rowClassification(g);
  const category: Category | null = g.kind === "app" ? (cls.category as Category) : null;
  const platform: GamePlatform | null =
    g.kind === "app" ? ((g.platform as GamePlatform | null) ?? "native") : null;
  return buildManageState(env, {
    kind: "github",
    gizletKind: g.kind,
    category,
    platform,
    repo: g.repo,
    owner: g.owner,
    slug: g.name_repo,
    appId: g.app_id,
    name: g.name,
    iconUrl: !isBlocked(g.visibility) && g.icon && g.latest_tag ? dlUrl(env, g.repo, g.latest_tag, g.icon) : null,
    repositoryId: g.repository_id,
    nextBuild: uploadState?.next_build ?? 1,
    stableTag: g.stable_tag ?? null,
    previousStableTag: g.previous_stable_tag ?? null,
    github: { repo: `github.com/${g.owner}/${g.name_repo}`, repository_id: g.repository_id, private: Boolean(g.private), bound_by: null, bound_at: null },
    shortLink: linkId,
    visibility: g.visibility,
    visibilityReason: shownReason(g),
    publish: Boolean(g.publish),
    takenDown,
    canManage: canManageRepo,
  });
}

// --- Stage 1: Reserve build + validate/reuse store art + mint upload_token ----------------------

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

interface ResolvedArt {
  path: string;
  sha256: string;
  size: number;
  verifiedReady: boolean;
}

async function resolveArtInputs(env: Env, repo: string, spec: GizletToml, body: Record<string, unknown> | null): Promise<ResolvedArt[]> {
  const expectedArt = artPaths(spec);
  const rawArt = body?.art === undefined && expectedArt.length === 0 ? [] : body?.art;
  const parsed = wantedList(rawArt, "art", (o, i) => {
    if (typeof o.path !== "string" || !o.path) throw new HostedProblem(422, "bad_file", `art[${i}].path must be a repository path`);
    if (o.reuse === true) return { path: o.path, reuse: true as const };
    return { path: o.path, reuse: false as const, ...sizeAndSum(o, o.path, MAX_ART_BYTES) };
  });

  const missingFile = expectedArt.filter((p) => !parsed.some((a) => a.path === p));
  if (missingFile.length) {
    throw new HostedProblem(422, "missing_file", `gizlet.toml names ${missingFile.join(", ")}; upload or reuse ${missingFile.length > 1 ? "them" : "it"} with the build`, { files: missingFile });
  }
  const extraFile = parsed.filter((a) => !expectedArt.includes(a.path)).map((a) => a.path);
  if (extraFile.length || new Set(parsed.map((a) => a.path)).size !== parsed.length) {
    throw new HostedProblem(422, "extra_file", `gizlet.toml does not name ${extraFile.join(", ") || "a file listed twice"}`, { files: extraFile });
  }

  const db = pgWrite(env);
  const reusedItems = parsed.filter((a) => a.reuse);
  let latestReadyTag: string | null = null;
  let latestBuildNum: number | null = null;
  if (reusedItems.length) {
    const rawReady = await queryAll<{ tag: string; version: string; published_at: Date }>(
      db,
      "SELECT tag, version, published_at FROM releases WHERE repo = $1 AND status = 'ready'",
      [repo],
    );
    const ready = rawReady.map((r) => ({ ...r, published_at: toMs(r.published_at) })).sort(byNewest);
    latestReadyTag = ready[0]?.tag ?? null;
    if (!latestReadyTag) {
      throw new HostedProblem(422, "missing_file", `no previous ready release exists to reuse ${reusedItems.map((x) => x.path).join(", ")}`, {
        files: reusedItems.map((x) => x.path),
      });
    }
    const mapped = await queryOne<{ build: number }>(db, "SELECT build FROM hosted_tags WHERE repo = $1 AND tag = $2", [repo, latestReadyTag]);
    latestBuildNum = mapped?.build ?? null;
  }

  const out: ResolvedArt[] = [];
  for (const item of parsed) {
    if (!item.reuse) {
      out.push({ path: item.path, sha256: item.sha256, size: item.size, verifiedReady: false });
      continue;
    }
    // Fast path: reuse existing complete blob from the latest ready uploaded build if present in R2.
    if (latestBuildNum != null) {
      const prev = await queryOne<{ sha256: string; size: number; object: string; complete: boolean }>(
        db,
        `SELECT f.sha256, f.size, b.object, b.complete
           FROM hosted_build_files f
           JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
          WHERE f.repo = $1 AND f.build = $2 AND f.kind = 'art' AND f.path = $3 AND b.complete = true`,
        [repo, latestBuildNum, item.path],
      );
      if (prev && (await env.BUCKET.head(prev.object))?.size === prev.size) {
        out.push({ path: item.path, sha256: prev.sha256, size: prev.size, verifiedReady: true });
        continue;
      }
    }
    // General path: copy store art from the latest ready release's R2 art object (e.g. GitHub release) into hosted_blobs once.
    const obj = await env.BUCKET.get(artKey(repo, latestReadyTag!, item.path));
    if (!obj) {
      throw new HostedProblem(422, "missing_file", `${item.path} is not available in the latest ready release (${latestReadyTag}); upload it with this build`, {
        files: [item.path],
      });
    }
    if (obj.size < 1 || obj.size > MAX_ART_BYTES) {
      await obj.body.cancel();
      throw new HostedProblem(422, "missing_file", `${item.path} in ${latestReadyTag} cannot be reused; upload it with this build`, { files: [item.path] });
    }
    const bytes = new Uint8Array(await obj.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    const blobObj = `hosted/${repo}/blobs/${sha256}`;
    if ((await env.BUCKET.head(blobObj))?.size !== bytes.length) {
      await env.BUCKET.put(blobObj, bytes, { sha256 });
    }
    out.push({ path: item.path, sha256, size: bytes.length, verifiedReady: true });
  }
  return out;
}

interface ResolvedHostedAsset {
  name: string;
  mount: string;
  kind: AssetKind;
  download: true;
  required: boolean;
  title?: string;
  titles?: Record<string, string>;
  detect?: DetectRule[];
  file: string;
  sha256: string;
  size: number;
  reused: boolean;
  verifiedReady: boolean;
}

interface ResolvedLocalAsset {
  name: string;
  mount: string;
  kind: AssetKind;
  download: false;
  required: boolean;
  generic?: boolean;
  title?: string;
  titles?: Record<string, string>;
  detect?: DetectRule[];
}

type ResolvedAsset = ResolvedHostedAsset | ResolvedLocalAsset;

async function resolveAssetInputs(env: Env, repo: string, spec: GizletToml, body: Record<string, unknown> | null): Promise<ResolvedAsset[]> {
  const expectedAssets = spec.assets ?? [];
  const hostedAssets = expectedAssets.filter((a) => a.download !== false);
  const localAssetNames = new Set(expectedAssets.filter((a) => a.download === false).map((a) => a.name));
  const rawAssets = body?.assets === undefined && hostedAssets.length === 0 ? [] : body?.assets;
  if (rawAssets === undefined && hostedAssets.length > 0) {
    throw new HostedProblem(
      422,
      "missing_asset",
      `gizlet.toml declares [[assets]] (${hostedAssets.map((a) => a.name).join(", ")}); upload or reuse them in Stage 1`,
      { assets: hostedAssets.map((a) => a.name) },
    );
  }
  const webAssetNames = new Set(spec.packages.filter((p) => p.target === WEB_TARGET).flatMap((p) => p.assets ?? []));
  const parsed = wantedList(rawAssets, "assets", (o, i) => {
    if (typeof o.name !== "string" || !o.name) throw new HostedProblem(422, "bad_file", `assets[${i}].name must be an asset pack name`);
    if (localAssetNames.has(o.name)) {
      throw new HostedProblem(422, "extra_asset", `asset slot ${o.name} has download = false and must not be uploaded`, { assets: [o.name] });
    }
    if (o.reuse === true) return { name: o.name, reuse: true as const };
    const max = webAssetNames.has(o.name) ? MAX_WEB_PACKAGE : MAX_PACKAGE_BYTES;
    return { name: o.name, reuse: false as const, ...sizeAndSum(o, `assets[${i}] (${o.name})`, max) };
  });

  const hostedByName = new Map(hostedAssets.map((a) => [a.name, a]));
  const missingNames = hostedAssets.filter((a) => !parsed.some((p) => p.name === a.name)).map((a) => a.name);
  if (missingNames.length) {
    throw new HostedProblem(
      422,
      "missing_asset",
      `gizlet.toml declares asset pack${missingNames.length > 1 ? "s" : ""} ${missingNames.join(", ")}; upload or reuse ${missingNames.length > 1 ? "them" : "it"} with the build`,
      { assets: missingNames },
    );
  }
  const extraNames = parsed.filter((p) => !hostedByName.has(p.name)).map((p) => p.name);
  if (extraNames.length || new Set(parsed.map((p) => p.name)).size !== parsed.length) {
    throw new HostedProblem(
      422,
      "extra_asset",
      `gizlet.toml does not declare ${extraNames.join(", ") || "an asset pack listed twice"}`,
      { assets: extraNames },
    );
  }

  const db = pgWrite(env);
  const reusedItems = parsed.filter((a) => a.reuse);
  let latestReady: { tag: string; revision: number } | null = null;
  if (reusedItems.length) {
    const rawReady = await queryAll<{ tag: string; version: string; revision: number; published_at: Date }>(
      db,
      "SELECT tag, version, revision, published_at FROM releases WHERE repo = $1 AND status = 'ready'",
      [repo],
    );
    const ready = rawReady.map((r) => ({ ...r, published_at: toMs(r.published_at) })).sort(byNewest);
    latestReady = ready[0] ? { tag: ready[0].tag, revision: ready[0].revision } : null;
    if (!latestReady) {
      throw new HostedProblem(422, "missing_asset", `no previous ready release exists to reuse ${reusedItems.map((x) => x.name).join(", ")}`, {
        assets: reusedItems.map((x) => x.name),
      });
    }
  }

  const parsedByName = new Map(parsed.map((p) => [p.name, p]));
  const out: ResolvedAsset[] = [];
  for (const declared of expectedAssets) {
    const base = {
      name: declared.name,
      mount: declared.mount,
      kind: declared.kind ?? ("dir" as AssetKind),
      required: declared.required !== false,
      ...(declared.title ? { title: declared.title } : {}),
      ...(declared.titles && Object.keys(declared.titles).length ? { titles: declared.titles } : {}),
      ...(declared.detect?.length ? { detect: declared.detect } : {}),
    };
    if (declared.download === false) {
      out.push({ ...base, download: false, ...(declared.generic ? { generic: true } : {}) });
      continue;
    }
    const item = parsedByName.get(declared.name)!;
    if (!item.reuse) {
      out.push({
        ...base,
        download: true,
        file: declared.file,
        sha256: item.sha256,
        size: item.size,
        reused: false,
        verifiedReady: false,
      });
      continue;
    }
    const prev = await queryOne<{ mount: string; kind: AssetKind; size: number; sha256: string; object: string }>(
      db,
      `SELECT a.mount, a.kind, a.size, a.sha256, a.object
         FROM release_assets a
        WHERE a.repo = $1 AND a.tag = $2 AND a.revision = $3 AND a.name = $4
          AND a.download = true
          AND a.size IS NOT NULL AND a.sha256 IS NOT NULL AND a.object IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM infected i WHERE i.sha256 = a.sha256)`,
      [repo, latestReady!.tag, latestReady!.revision, declared.name],
    );
    const prevKind = prev?.kind ?? "dir";
    if (!prev || prev.mount !== declared.mount || prevKind !== base.kind) {
      throw new HostedProblem(
        422,
        "missing_asset",
        prev
          ? prev.mount !== declared.mount
            ? `asset pack ${declared.name} changed mount from ${JSON.stringify(prev.mount)} to ${JSON.stringify(declared.mount)}; upload a new .gzla`
            : `asset pack ${declared.name} changed kind from ${JSON.stringify(prevKind)} to ${JSON.stringify(base.kind)}; upload a new .gzla`
          : `asset pack ${declared.name} is not available in the latest ready release (${latestReady!.tag}); upload it with this build`,
        { assets: [declared.name] },
      );
    }
    const max = webAssetNames.has(declared.name) ? MAX_WEB_PACKAGE : MAX_PACKAGE_BYTES;
    if (prev.size > max) {
      throw new HostedProblem(422, "bad_file", `reused asset pack ${declared.name} exceeds ${max} bytes`);
    }
    const head = await env.BUCKET.head(prev.object);
    if (!head || head.size !== prev.size) {
      throw new HostedProblem(422, "missing_asset", `asset pack ${declared.name} is no longer in storage; upload it with this build`, {
        assets: [declared.name],
      });
    }
    const blobObj = `hosted/${repo}/blobs/${prev.sha256}`;
    if (prev.object !== blobObj && (await env.BUCKET.head(blobObj))?.size !== prev.size) {
      const srcObj = await env.BUCKET.get(prev.object);
      if (!srcObj) {
        throw new HostedProblem(422, "missing_asset", `asset pack ${declared.name} is no longer in storage; upload it with this build`, {
          assets: [declared.name],
        });
      }
      await env.BUCKET.put(blobObj, srcObj.body, {
        httpMetadata: { contentType: "application/vnd.gizlet.assets+zip", contentDisposition: `attachment; filename="${declared.file}"` },
        sha256: prev.sha256,
      });
    }
    out.push({
      ...base,
      download: true,
      file: declared.file,
      sha256: prev.sha256,
      size: prev.size,
      reused: true,
      verifiedReady: true,
    });
  }
  return out;
}

async function allocateBuildNumber(env: Env, repo: string, baseVersion: string, isHosted: boolean): Promise<number> {
  const db = pgWrite(env);
  const prefix = `v${baseVersion}-dev.`;
  const [existingTags, maxUploaded] = await Promise.all([
    queryAll<{ tag: string }>(db, "SELECT tag FROM releases WHERE repo = $1 AND tag LIKE $2", [repo, `${prefix}%`]),
    queryOne<{ m: number }>(db, "SELECT COALESCE(max(build), 0) AS m FROM hosted_builds WHERE repo = $1", [repo]),
  ]);
  let minNext = (maxUploaded?.m ?? 0) + 1;
  for (const r of existingTags) {
    const tail = r.tag.slice(prefix.length);
    if (/^\d{1,14}$/.test(tail)) minNext = Math.max(minNext, Number(tail) + 1);
  }
  if (isHosted) {
    const claimed = await queryOne<{ build: number }>(
      db,
      `UPDATE hosted_gizlets SET next_build = GREATEST(next_build, $1) + 1
        WHERE repo = $2 AND deleted_at IS NULL
        RETURNING next_build - 1 AS build`,
      [minNext, repo],
    );
    if (!claimed) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
    return claimed.build;
  }
  const claimed = await queryOne<{ build: number }>(
    db,
    `INSERT INTO repo_upload_state (repo, next_build) VALUES ($1, $2 + 1)
     ON CONFLICT (repo) DO UPDATE SET next_build = GREATEST(repo_upload_state.next_build, $2) + 1
     RETURNING next_build - 1 AS build`,
    [repo, minNext],
  );
  return claimed!.build;
}

async function reserveBuild(
  env: Env,
  target: { repo: string; appId: string; isHosted: boolean; owner: string; ownerUserId?: string; existingGizlet?: GizletRow | null },
  opener: Opener,
  body: Record<string, unknown> | null,
) {
  try {
    await assertIndexingAllowed(
      env,
      { repo: target.repo, owner: target.owner },
      target.isHosted
        ? { ownerUserId: target.ownerUserId, accountSuspendedMessage: "this account is suspended under Gizlet's repeat-infringer policy" }
        : { existing: target.existingGizlet, accountSuspendedMessage: "this repository owner is suspended under Gizlet's repeat-infringer policy" },
    );
  } catch (e) {
    rethrowIndexError(e);
  }

  const spec = await parseToml(env, body?.gizlet_toml, target.repo);
  if (spec.id !== target.appId) throw new HostedProblem(422, "id_mismatch", `gizlet.toml's id is ${spec.id}, but ${target.repo} is ${target.appId}`);
  if (target.isHosted) {
    if (spec.hosted && spec.hosted !== target.repo) throw new HostedProblem(422, "hosted_mismatch", `gizlet.toml says hosted = "${spec.hosted}", not ${target.repo}`);
  } else if (spec.hosted) {
    throw new HostedProblem(422, "hosted_mismatch", `gizlet.toml sets hosted = "${spec.hosted}", which belongs on a hosted gizlet instead of ${target.repo}`);
  }
  if (!PLAIN_VERSION.test(spec.version)) {
    throw new HostedProblem(422, "bad_toml", `version "${spec.version}" must be a plain release version without - or +, such as 0.2.4`);
  }

  const [art, assets] = await Promise.all([
    resolveArtInputs(env, target.repo, spec, body),
    resolveAssetInputs(env, target.repo, spec, body),
  ]);
  const hostedAssets = assets.filter((a): a is ResolvedHostedAsset => a.download);
  const stage1Blobs = new Map<string, { size: number; verifiedReady: boolean }>();
  for (const item of [...art, ...hostedAssets]) {
    const prev = stage1Blobs.get(item.sha256);
    if (prev && prev.size !== item.size) throw new HostedProblem(422, "bad_file", `two files share sha256 ${item.sha256} but not their size`);
    stage1Blobs.set(item.sha256, { size: item.size, verifiedReady: Boolean(prev?.verifiedReady || item.verifiedReady) });
  }
  const db = pgWrite(env);
  const shas = [...stage1Blobs.keys()];
  const artShas = [...new Set(art.map((a) => a.sha256))];
  const assetShas = [...new Set(hostedAssets.map((a) => a.sha256))];
  const stored = shas.length
    ? await queryAll<{ sha256: string; size: number; complete: boolean }>(
        db,
        "SELECT sha256, size, complete FROM hosted_blobs WHERE repo = $1 AND sha256 = ANY($2::text[])",
        [target.repo, shas],
      )
    : [];
  for (const s of stored) {
    if (s.size !== stage1Blobs.get(s.sha256)!.size) throw new HostedProblem(422, "bad_file", `${s.sha256} was uploaded before with another size`);
  }

  const now = Date.now();
  const recent = await queryOne<{ n: number }>(
    db,
    "SELECT count(*) AS n FROM hosted_builds WHERE repo = $1 AND created_at > $2",
    [target.repo, fromMs(now - 86_400_000)],
  );
  if ((recent?.n ?? 0) >= MAX_BUILDS_PER_DAY) {
    throw new HostedProblem(429, "too_many_builds", `a gizlet takes ${MAX_BUILDS_PER_DAY} builds a day; try again tomorrow`);
  }

  const build = await allocateBuildNumber(env, target.repo, spec.version, target.isHosted);
  const fullVersion = `${spec.version}-dev.${build}`;
  const tag = `v${fullVersion}`;
  const size = partSize(env);
  const parts = (n: number) => Math.max(1, Math.ceil(n / size));
  const { token: uploadToken, hash: uploadTokenHash } = await mintUploadToken();

  const nowDate = fromMs(now);
  const expiresDate = fromMs(now + BUILD_TTL_MS);
  await withTransaction(env, async (client) => {
    await client.query(
      `INSERT INTO hosted_builds (repo, build, version, tag, status, toml, source, commit_sha, created_by, upload_token_hash, created_at, expires_at)
       VALUES ($1, $2, $3, $4, 'reserved', $5, $6, $7, $8, $9, $10, $11)`,
      [target.repo, build, spec.version, tag, body!.gizlet_toml as string, opener.source, opener.commit ?? null, opener.by, uploadTokenHash, nowDate, expiresDate],
    );
    for (const a of art) {
      await client.query(
        "INSERT INTO hosted_build_files (repo, build, kind, path, sha256, size) VALUES ($1, $2, 'art', $3, $4, $5)",
        [target.repo, build, a.path, a.sha256, a.size],
      );
    }
    for (const a of hostedAssets) {
      await client.query(
        "INSERT INTO hosted_build_files (repo, build, kind, path, sha256, size) VALUES ($1, $2, 'asset', $3, $4, $5)",
        [target.repo, build, a.name, a.sha256, a.size],
      );
    }
    for (const sha of shas) {
      const info = stage1Blobs.get(sha)!;
      if (info.verifiedReady) {
        await client.query(
          `INSERT INTO hosted_blobs (repo, sha256, size, parts, object, complete, verified, created_at)
           VALUES ($1, $2, $3, $4, $5, true, true, $6)
           ON CONFLICT (repo, sha256) DO UPDATE SET complete = true, verified = true, upload_id = NULL`,
          [target.repo, sha, info.size, parts(info.size), `hosted/${target.repo}/blobs/${sha}`, nowDate],
        );
      } else {
        await client.query(
          "INSERT INTO hosted_blobs (repo, sha256, size, parts, object, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (repo, sha256) DO NOTHING",
          [target.repo, sha, info.size, parts(info.size), `hosted/${target.repo}/blobs/${sha}`, nowDate],
        );
      }
    }
  });

  const complete = new Set(stored.filter((s) => s.complete).map((s) => s.sha256));
  for (const [sha, info] of stage1Blobs) if (info.verifiedReady) complete.add(sha);

  return {
    build,
    version: fullVersion,
    tag,
    status: "reserved" as const,
    part_size: size,
    upload_token: uploadToken,
    resolved_assets: assets.map((a) =>
      a.download
        ? {
            name: a.name,
            mount: a.mount,
            kind: a.kind,
            download: true as const,
            required: a.required,
            ...(a.title ? { title: a.title } : {}),
            ...(a.titles ? { titles: a.titles } : {}),
            ...(a.detect ? { detect: a.detect } : {}),
            file: a.file,
            size: a.size,
            sha256: a.sha256,
            reused: a.reused,
          }
        : {
            name: a.name,
            mount: a.mount,
            kind: a.kind,
            download: false as const,
            required: a.required,
            ...(a.generic ? { generic: true } : {}),
            ...(a.title ? { title: a.title } : {}),
            ...(a.titles ? { titles: a.titles } : {}),
            ...(a.detect ? { detect: a.detect } : {}),
          },
    ),
    missing_art: artShas.filter((s) => !complete.has(s)).map((sha) => ({ sha256: sha, size: stage1Blobs.get(sha)!.size, parts: parts(stage1Blobs.get(sha)!.size) })),
    missing_assets: assetShas.filter((s) => !complete.has(s)).map((sha) => ({ sha256: sha, size: stage1Blobs.get(sha)!.size, parts: parts(stage1Blobs.get(sha)!.size) })),
    expires_at: iso(now + BUILD_TTL_MS),
  };
}

/** POST /api/v1/gizlets/gizlet.io/{o}/{s}/builds */
export async function openBuild(env: Env, row: HostedRow, opener: Opener, body: Record<string, unknown> | null) {
  return reserveBuild(
    env,
    { repo: row.repo, appId: row.app_id, isHosted: true, owner: row.owner, ownerUserId: row.owner_user_id },
    opener,
    body,
  );
}

/** POST /api/v1/gizlets/github.com/{o}/{r}/builds */
export async function openRepoBuild(env: Env, g: GizletRow, opener: Opener, body: Record<string, unknown> | null) {
  return reserveBuild(
    env,
    { repo: g.repo, appId: g.app_id, isHosted: false, owner: g.owner, existingGizlet: g },
    opener,
    body,
  );
}

// --- Stage 2: Register client-patched packages --------------------------------------------------

/** PUT H/builds/{n}/packages: register final patched .gzl sha256/sizes and return all missing blobs. */
export async function registerBuildPackages(env: Env, build: BuildRow, body: Record<string, unknown> | null) {
  const spec = await parseToml(env, build.toml, build.repo);
  const packages = wantedList(body?.packages, "packages", (o, i) => {
    if (typeof o.target !== "string" || (o.tier !== "lite" && o.tier !== "full")) {
      throw new HostedProblem(422, "bad_file", `packages[${i}] needs its target and tier, from its manifest.json`);
    }
    const max = o.target === WEB_TARGET ? MAX_WEB_PACKAGE : MAX_PACKAGE_BYTES;
    return { target: o.target, tier: o.tier as Tier, ...sizeAndSum(o, `packages[${i}]`, max) };
  });
  const key = (p: { target: string; tier: string }) => `${p.target} ${p.tier}`;
  const missingPackage = spec.packages.filter((p) => !packages.some((q) => key(q) === key(p))).map(key);
  if (missingPackage.length) {
    throw new HostedProblem(422, "missing_package", `gizlet.toml lists ${missingPackage.join(", ")}; build and upload ${missingPackage.length > 1 ? "them" : "it"}`, {
      packages: missingPackage,
    });
  }
  const extraPackage = packages.filter((q) => !spec.packages.some((p) => key(p) === key(q))).map(key);
  if (extraPackage.length || new Set(packages.map(key)).size !== packages.length) {
    throw new HostedProblem(422, "extra_package", `gizlet.toml does not list ${extraPackage.join(", ") || "a package uploaded twice"}; add it to [[packages]] or leave it out`, {
      packages: extraPackage,
    });
  }
  const packageBytes = totalPackageBytes(packages.map((p) => p.size));
  if (spec.kind === "app") {
    const limit = await appPackageLimitForBuild(env, build.repo, build.created_by);
    if (packageBytes > limit) {
      throw new HostedProblem(422, "bad_file", `all app packages total ${packageBytes} bytes, over the ${limit}-byte app package limit`);
    }
  }

  const db = pgWrite(env);
  const existingFiles = await queryAll<{ kind: string; path: string; target: string | null; tier: string | null; sha256: string; size: number }>(
    db,
    "SELECT kind, path, target, tier, sha256, size FROM hosted_build_files WHERE repo = $1 AND build = $2",
    [build.repo, build.build],
  );

  const existingPkgs = existingFiles.filter((f) => f.kind === "package");
  if (build.status === "uploading" || existingPkgs.length > 0) {
    const same =
      existingPkgs.length === packages.length &&
      packages.every((p) => existingPkgs.some((e) => e.path === key(p) && e.sha256 === p.sha256 && e.size === p.size));
    if (!same) {
      throw new HostedProblem(409, "packages_already_registered", `build ${build.build} already registered different packages; open a new build`);
    }
  } else {
    const blobs = new Map<string, number>();
    for (const a of existingFiles) blobs.set(a.sha256, a.size);
    for (const p of packages) {
      if (blobs.has(p.sha256) && blobs.get(p.sha256) !== p.size) {
        throw new HostedProblem(422, "bad_file", `two files share sha256 ${p.sha256} but not their size`);
      }
      blobs.set(p.sha256, p.size);
    }
    const pkgShas = [...new Set(packages.map((p) => p.sha256))];
    const stored = await queryAll<{ sha256: string; size: number }>(
      db,
      "SELECT sha256, size FROM hosted_blobs WHERE repo = $1 AND sha256 = ANY($2::text[])",
      [build.repo, pkgShas],
    );
    for (const s of stored) {
      if (s.size !== blobs.get(s.sha256)) throw new HostedProblem(422, "bad_file", `${s.sha256} was uploaded before with another size`);
    }

    const nowDate = new Date();
    const size = partSize(env);
    const parts = (n: number) => Math.max(1, Math.ceil(n / size));
    const updated = await withTransaction(env, async (client) => {
      const n = await queryExec(
        client,
        "UPDATE hosted_builds SET status = 'uploading' WHERE repo = $1 AND build = $2 AND status = 'reserved'",
        [build.repo, build.build],
      );
      if (n > 0) {
        for (const p of packages) {
          await client.query(
            `INSERT INTO hosted_build_files (repo, build, kind, path, target, tier, sha256, size)
             VALUES ($1, $2, 'package', $3, $4, $5, $6, $7)
             ON CONFLICT (repo, build, kind, path) DO NOTHING`,
            [build.repo, build.build, key(p), p.target, p.tier, p.sha256, p.size],
          );
        }
        for (const sha of pkgShas) {
          await client.query(
            "INSERT INTO hosted_blobs (repo, sha256, size, parts, object, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (repo, sha256) DO NOTHING",
            [build.repo, sha, blobs.get(sha)!, parts(blobs.get(sha)!), `hosted/${build.repo}/blobs/${sha}`, nowDate],
          );
        }
      }
      return n;
    });
    if (!updated) {
      // Another concurrent PUT /packages won; re-check idempotency.
      const raced = await queryAll<{ path: string; sha256: string; size: number }>(
        db,
        "SELECT path, sha256, size FROM hosted_build_files WHERE repo = $1 AND build = $2 AND kind = 'package'",
        [build.repo, build.build],
      );
      const same = raced.length === packages.length && packages.every((p) => raced.some((e) => e.path === key(p) && e.sha256 === p.sha256 && e.size === p.size));
      if (!same) throw new HostedProblem(409, "packages_already_registered", `build ${build.build} already registered different packages; open a new build`);
    }
  }

  const size = partSize(env);
  const missingRows = await queryAll<{ sha256: string; size: number; parts: number }>(
    db,
    `SELECT DISTINCT b.sha256, b.size, b.parts
       FROM hosted_build_files f
       JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
      WHERE f.repo = $1 AND f.build = $2 AND b.complete = false`,
    [build.repo, build.build],
  );

  return {
    build: build.build,
    status: "uploading" as const,
    part_size: size,
    missing: missingRows,
  };
}

// --- Stage 3: Streaming part upload (16 MiB, R2 native sha256 for single-part) ------------------

interface BlobRow {
  sha256: string;
  size: number;
  parts: number;
  object: string;
  upload_id: string | null;
  complete: boolean;
}

/**
 * PUT H/builds/{n}/blobs/{sha256}/{part}: store one part, authenticated by build upload_token only.
 * Single-part blobs use R2 native `{ sha256 }` validation; multi-part blobs use R2 multipart upload.
 */
export async function putBuildPart(env: Env, build: BuildRow, sha256: string, partText: string, req: Request): Promise<{ complete: boolean; size: number }> {
  if (!SHA256.test(sha256)) throw new HostedProblem(404, "unknown_blob", "this build does not need this blob");
  const db = pgWrite(env);
  const blob = await queryOne<BlobRow>(
    db,
    `SELECT b.sha256, b.size, b.parts, b.object, b.upload_id, b.complete
       FROM hosted_blobs b
       JOIN hosted_build_files f ON f.repo = b.repo AND f.sha256 = b.sha256
      WHERE b.repo = $1 AND f.build = $2 AND b.sha256 = $3 LIMIT 1`,
    [build.repo, build.build, sha256],
  );
  if (!blob) throw new HostedProblem(404, "unknown_blob", "this build does not need this blob");
  if (blob.complete) {
    if ((await env.BUCKET.head(blob.object))?.size === blob.size) {
      await req.body?.cancel();
      return { complete: true, size: blob.size };
    }
    // Storage object vanished (e.g. after a takedown purge): reset state so this upload restores it.
    await withTransaction(env, async (client) => {
      await client.query("UPDATE hosted_blobs SET complete = false, verified = false, upload_id = NULL WHERE repo = $1 AND sha256 = $2", [build.repo, sha256]);
      await client.query("DELETE FROM hosted_blob_parts WHERE repo = $1 AND sha256 = $2", [build.repo, sha256]);
    });
    blob.complete = false;
    blob.upload_id = null;
  }
  const part = /^[1-9]\d{0,5}$/.test(partText) ? Number(partText) : 0;
  if (part < 1 || part > blob.parts) throw new HostedProblem(400, "bad_part", `part must be from 1 to ${blob.parts}`);
  const size = partSize(env);
  const expected = part < blob.parts ? size : blob.size - (blob.parts - 1) * size;
  const length = Number(req.headers.get("content-length") ?? NaN);
  if (length !== expected || !req.body) throw new HostedProblem(400, "bad_part", `part ${part} must be exactly ${expected} bytes, with Content-Length`);

  if (blob.parts === 1) {
    try {
      const fixed = new FixedLengthStream(expected);
      const [putObj] = await Promise.all([
        env.BUCKET.put(blob.object, fixed.readable, { sha256 }),
        req.body.pipeTo(fixed.writable),
      ]);
      if (!putObj || putObj.size !== blob.size) {
        await env.BUCKET.delete(blob.object).catch(() => {});
        throw new HostedProblem(400, "bad_part", "the bytes do not match their size or sha256; read the file again and upload it");
      }
    } catch (e) {
      if (e instanceof HostedProblem) throw e;
      const msg = String(e).toLowerCase();
      if (msg.includes("checksum") || msg.includes("sha256") || msg.includes("sha-256") || msg.includes("mismatch") || msg.includes("length") || msg.includes("10037")) {
        throw new HostedProblem(400, "bad_part", "the bytes do not match their sha256; read the file again and upload it");
      }
      throw e;
    }
    await db.query("UPDATE hosted_blobs SET complete = true, verified = true WHERE repo = $1 AND sha256 = $2", [build.repo, sha256]);
    return { complete: true, size: blob.size };
  }

  let uploadId = blob.upload_id;
  if (!uploadId) {
    const started = await env.BUCKET.createMultipartUpload(blob.object);
    const won = await queryExec(
      db,
      "UPDATE hosted_blobs SET upload_id = $1 WHERE repo = $2 AND sha256 = $3 AND upload_id IS NULL AND complete = false",
      [started.uploadId, build.repo, sha256],
    );
    if (won) uploadId = started.uploadId;
    else {
      await started.abort().catch(() => {});
      const fresh = await queryOne<{ upload_id: string | null; complete: boolean }>(
        db,
        "SELECT upload_id, complete FROM hosted_blobs WHERE repo = $1 AND sha256 = $2",
        [build.repo, sha256],
      );
      if (fresh?.complete) {
        await req.body?.cancel();
        return { complete: true, size: blob.size };
      }
      uploadId = fresh?.upload_id ?? null;
      if (!uploadId) throw new HostedProblem(409, "retry", "upload state changed; retry this part");
    }
  }
  const upload = env.BUCKET.resumeMultipartUpload(blob.object, uploadId);
  const fixed = new FixedLengthStream(expected);
  const [uploaded] = await Promise.all([upload.uploadPart(part, fixed.readable), req.body.pipeTo(fixed.writable)]);
  await db.query(
    `INSERT INTO hosted_blob_parts (repo, sha256, part, etag) VALUES ($1, $2, $3, $4)
     ON CONFLICT (repo, sha256, part) DO UPDATE SET etag = EXCLUDED.etag`,
    [build.repo, sha256, part, uploaded.etag],
  );
  const have = await queryAll<{ part: number; etag: string }>(
    db,
    "SELECT part, etag FROM hosted_blob_parts WHERE repo = $1 AND sha256 = $2 ORDER BY part",
    [build.repo, sha256],
  );
  if (have.length < blob.parts) return { complete: false, size: blob.size };
  try {
    await upload.complete(have.map((p) => ({ partNumber: p.part, etag: p.etag })));
  } catch (e) {
    const now = await queryOne<{ complete: boolean }>(db, "SELECT complete FROM hosted_blobs WHERE repo = $1 AND sha256 = $2", [build.repo, sha256]);
    if (now?.complete) return { complete: true, size: blob.size };
    if ((await env.BUCKET.head(blob.object))?.size === blob.size) {
      await db.query("UPDATE hosted_blobs SET complete = true, upload_id = NULL WHERE repo = $1 AND sha256 = $2", [build.repo, sha256]);
      return { complete: true, size: blob.size };
    }
    throw e;
  }
  await withTransaction(env, async (client) => {
    await client.query("UPDATE hosted_blobs SET complete = true, upload_id = NULL WHERE repo = $1 AND sha256 = $2", [build.repo, sha256]);
    await client.query("DELETE FROM hosted_blob_parts WHERE repo = $1 AND sha256 = $2", [build.repo, sha256]);
  });
  return { complete: true, size: blob.size };
}

// --- Stage 4: Submit build (direct blob reference -> read-only range check) ---------------------

const statusUrl = (env: Env, repo: string, tag: string) => `${env.SITE_ORIGIN}/api/v1/gizlets/${repo}/releases/${encodeURIComponent(tag)}`;

function rethrowIndexError(e: unknown): never {
  if (e instanceof RepeatInfringerError) throw new HostedProblem(403, "repeat_infringer", e.message);
  if (e instanceof RemovedReleaseError) throw new HostedProblem(403, e.visibility, e.message);
  if (e instanceof IndexError) throw new HostedProblem(422, "bad_toml", e.message);
  throw e;
}

async function indexUploadedBuild(env: Env, build: BuildRow): Promise<{ status: string }> {
  const db = pgWrite(env);
  const repo = build.repo;
  const tag = buildTagOf(build);
  const spec = await parseToml(env, build.toml, repo);

  const [pkgFiles, assetFiles] = await Promise.all([
    queryAll<{ target: string; tier: Tier; sha256: string; size: number; object: string }>(
      db,
      `SELECT f.target, f.tier, f.sha256, f.size, b.object
         FROM hosted_build_files f
         JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
        WHERE f.repo = $1 AND f.build = $2 AND f.kind = 'package'`,
      [repo, build.build],
    ),
    queryAll<{ path: string; sha256: string; size: number; object: string }>(
      db,
      `SELECT f.path, f.sha256, f.size, b.object
         FROM hosted_build_files f
         JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
        WHERE f.repo = $1 AND f.build = $2 AND f.kind = 'asset'`,
      [repo, build.build],
    ),
  ]);
  const uploadedPackages = new Map(pkgFiles.map((p) => [`${p.target} ${p.tier}`, { object: p.object, size: p.size, sha256: p.sha256 }]));
  const uploadedAssets = new Map(assetFiles.map((a) => [a.path, { object: a.object, size: a.size, sha256: a.sha256 }]));

  if (isHostedKey(repo)) {
    const row = await getHosted(env, repo);
    if (!row) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
    try {
      await assertIndexingAllowed(
        env,
        { repo: row.repo, owner: row.owner },
        { ownerUserId: row.owner_user_id, accountSuspendedMessage: "this account is suspended under Gizlet's repeat-infringer policy" },
      );
      const ref = hostedRef(row.owner, row.slug)!;
      const rel = await indexRelease(env, ref, tag, {
        toml: spec,
        uploadedPackages,
        uploadedAssets,
        repositoryId: row.repository_id,
        display: { owner: row.owner, name: row.slug },
        info: { id: row.repository_id, owner: row.owner, name: row.slug, private: false },
        source: "uploaded",
        force: true,
        validateDependencies: true,
      });
      return { status: RELEASE_STATUS[rel.status] };
    } catch (e) {
      rethrowIndexError(e);
    }
  }

  const g = await getGizlet(env, repo);
  if (!g) throw new HostedProblem(404, "not_found", `${repo} is not a gizlet`);
  try {
    await assertIndexingAllowed(
      env,
      { repo: g.repo, owner: g.owner },
      { existing: g, accountSuspendedMessage: "this repository owner is suspended under Gizlet's repeat-infringer policy" },
    );
    const ref: RepoRef = { owner: g.owner, name: g.name_repo, key: g.repo };
    const rel = await indexRelease(env, ref, tag, {
      toml: spec,
      uploadedPackages,
      uploadedAssets,
      repositoryId: g.repository_id ?? undefined,
      display: { owner: g.owner, name: g.name_repo },
      info: g.repository_id != null ? { id: g.repository_id, owner: g.owner, name: g.name_repo, private: Boolean(g.private) } : null,
      source: "uploaded",
      force: true,
      validateDependencies: true,
    });
    return { status: RELEASE_STATUS[rel.status] };
  } catch (e) {
    rethrowIndexError(e);
  }
}

/** POST H/builds/{n}/submit: index the build directly against its uploaded blobs and queue read-only checks. */
export async function submitBuildByNumber(env: Env, repo: string, n: number) {
  const db = pgWrite(env);
  const rawBuild = await queryOne<Record<string, unknown>>(db, "SELECT * FROM hosted_builds WHERE repo = $1 AND build = $2", [repo, n]);
  if (!rawBuild) throw new HostedProblem(404, "not_found", `${repo} has no build ${n}`);
  const build = normalizeBuildRow(rawBuild);
  const tag = buildTagOf(build);
  const version = buildVersionOf(build);
  const answer = (status: string) => ({
    build: n,
    tag,
    version,
    status,
    status_url: statusUrl(env, repo, tag),
    share_url: shareUrl(env, repo),
  });

  if (build.status === "submitted") {
    const rel = await queryOne<{ status: ReleaseLite["status"] }>(db, "SELECT status FROM releases WHERE repo = $1 AND tag = $2", [repo, tag]);
    if (rel) return answer(RELEASE_STATUS[rel.status]);
    const mapped = await queryOne<{ build: number }>(db, "SELECT build FROM hosted_tags WHERE repo = $1 AND tag = $2", [repo, tag]);
    if (mapped?.build === n) {
      const rels = (await releasesOf(env, [repo])).get(repo)!;
      const limit = isHostedKey(repo) ? KEEP_HOSTED.dev : 1;
      const newerReady = rels.filter((r) => r.status === "ready" && compareVersions(r.version, version) > 0).length;
      if (newerReady < limit) return answer((await indexUploadedBuild(env, build)).status);
    }
    return answer("checking");
  }
  if (build.status === "expired" || build.expires_at <= Date.now()) {
    throw new HostedProblem(410, "build_expired", `build ${n} was not submitted within 24 hours; upload it again`);
  }
  if (build.status === "reserved") {
    throw new HostedProblem(409, "packages_not_registered", `register build ${n}'s packages via PUT .../builds/${n}/packages before submitting`);
  }

  const missing = await queryAll<{ sha256: string; size: number; parts: number }>(
    db,
    `SELECT DISTINCT b.sha256, b.size, b.parts
       FROM hosted_build_files f
       JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
      WHERE f.repo = $1 AND f.build = $2 AND b.complete = false`,
    [repo, n],
  );
  if (missing.length) {
    throw new HostedProblem(409, "incomplete", `${missing.length} file${missing.length > 1 ? "s are" : " is"} not uploaded whole yet`, { missing });
  }

  const nowDate = new Date();
  const claimed = await withTransaction(env, async (client) => {
    const changes = await queryExec(
      client,
      "UPDATE hosted_builds SET status = 'submitted', submitted_at = $1 WHERE repo = $2 AND build = $3 AND status = 'uploading'",
      [nowDate, repo, n],
    );
    await client.query(
      "INSERT INTO hosted_tags (repo, tag, build, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (repo, tag) DO NOTHING",
      [repo, tag, n, nowDate],
    );
    return changes;
  });
  if (!claimed) {
    const rel = await queryOne<{ status: ReleaseLite["status"] }>(db, "SELECT status FROM releases WHERE repo = $1 AND tag = $2", [repo, tag]);
    return answer(rel ? RELEASE_STATUS[rel.status] : "checking");
  }
  try {
    return answer((await indexUploadedBuild(env, build)).status);
  } catch (e) {
    await db
      .query(
        `UPDATE hosted_builds SET status = 'uploading', submitted_at = NULL
          WHERE repo = $1 AND build = $2 AND status = 'submitted'
            AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $3)`,
        [repo, n, tag],
      )
      .catch(() => {});
    throw e;
  }
}

// --- Stage 5: Synchronous stable pointer switch & rollback --------------------------------------

/**
 * POST H/stable: point `gizlets.stable_tag` at any ready release of `repo` (or roll back to a previous
 * one) synchronously in Postgres — zero R2 copy, zero zip rewrite, zero queue delay.
 */
export async function setStableTag(
  env: Env,
  target: { repo: string; owner: string; isHosted: boolean; ownerUserId?: string; existingGizlet?: GizletRow | null },
  actor: string,
  body: Record<string, unknown> | null,
) {
  const db = pgWrite(env);
  try {
    await assertIndexingAllowed(
      env,
      { repo: target.repo, owner: target.owner },
      target.isHosted
        ? { ownerUserId: target.ownerUserId, accountSuspendedMessage: "this account is suspended under Gizlet's repeat-infringer policy" }
        : { existing: target.existingGizlet, accountSuspendedMessage: "this repository owner is suspended under Gizlet's repeat-infringer policy" },
    );
  } catch (e) {
    rethrowIndexError(e);
  }

  let tag = typeof body?.tag === "string" ? body.tag.trim() : "";
  if (!tag && typeof body?.build === "number" && Number.isSafeInteger(body.build)) {
    const b = await queryOne<Pick<BuildRow, "build" | "version" | "tag">>(
      db,
      "SELECT build, version, tag FROM hosted_builds WHERE repo = $1 AND build = $2",
      [target.repo, body.build],
    );
    if (!b) throw new HostedProblem(409, "not_promotable", `build ${body.build} was not found for ${target.repo}`);
    tag = buildTagOf(b);
  }
  if (!tag) throw new HostedProblem(400, "bad_request", 'body must be {"tag": "v<version>"}');

  const [g, rel] = await Promise.all([
    queryOne<{ stable_tag: string | null; previous_stable_tag: string | null; visibility: string }>(
      db,
      "SELECT stable_tag, previous_stable_tag, visibility FROM gizlets WHERE repo = $1",
      [target.repo],
    ),
    queryOne<{ tag: string; version: string; status: ReleaseLite["status"]; revision: number; spec_json: GizletToml | string }>(
      db,
      "SELECT tag, version, status, revision, spec_json FROM releases WHERE repo = $1 AND tag = $2",
      [target.repo, tag],
    ),
  ]);
  if (!g || isBlocked(g.visibility)) throw new HostedProblem(404, "not_found", `${target.repo} has no ready releases`);
  if (!rel || rel.status !== "ready") {
    throw new HostedProblem(409, "not_promotable", `${tag} is not a ready release of ${target.repo}`);
  }

  const [pkgs, assets] = await Promise.all([
    queryAll<Pick<PackageRow, "target" | "tier" | "object" | "size" | "sha256">>(
      db,
      "SELECT target, tier, object, size, sha256 FROM packages WHERE repo = $1 AND tag = $2 AND revision = $3",
      [target.repo, tag, rel.revision],
    ),
    queryAll<Pick<ReleaseAssetRow, "name" | "download" | "object" | "size" | "sha256">>(
      db,
      "SELECT name, download, object, size, sha256 FROM release_assets WHERE repo = $1 AND tag = $2 AND revision = $3",
      [target.repo, tag, rel.revision],
    ),
  ]);
  const hostedAssets = assets.filter((a) => Boolean(a.download));
  if (!pkgs.length || pkgs.some((p) => !p.object || !p.size || !p.sha256)) {
    throw new HostedProblem(409, "source_not_mirrored", `${tag} does not have all packages in storage`);
  }
  if (hostedAssets.some((a) => !a.object || !a.size || !a.sha256)) {
    throw new HostedProblem(409, "source_not_mirrored", `${tag} does not have all asset packs in storage`);
  }
  const shas = [...new Set([...pkgs.map((p) => p.sha256!), ...hostedAssets.map((a) => a.sha256!)])];
  const infected = await queryOne<{ error: string }>(
    db,
    `SELECT error FROM (
       SELECT error FROM infected WHERE sha256 = ANY($1::text[])
       UNION ALL
       SELECT i.error FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256
        WHERE l.repo = $2 AND l.tag = $3
     ) AS sub LIMIT 1`,
    [shas, target.repo, tag],
  );
  if (infected) throw new HostedProblem(409, "not_promotable", `${tag} cannot be marked stable: ${infected.error}`);

  for (const p of pkgs) {
    const head = await env.BUCKET.head(p.object!);
    if (!head || head.size !== p.size) {
      throw new HostedProblem(409, "source_not_mirrored", `${tag} packages are no longer in storage; upload a fresh build first`);
    }
  }
  for (const a of hostedAssets) {
    const head = await env.BUCKET.head(a.object!);
    if (!head || head.size !== a.size) {
      throw new HostedProblem(409, "source_not_mirrored", `${tag} asset packs are no longer in storage; upload a fresh build first`);
    }
  }

  // Enforce Schema 3 runtime dependency channel rules on the stable channel.
  try {
    const spec = storedSpec(rel.spec_json, target.repo);
    await validateSpecDependencies(env, target.repo, spec, "stable");
  } catch (e) {
    rethrowIndexError(e);
  }

  if (g.stable_tag === tag) {
    return { stable: g.stable_tag, previous_stable: g.previous_stable_tag, version: rel.version, status: "ready" as const };
  }

  const nowDate = new Date();
  const updated = await withTransaction(env, async (client) => {
    // Global lock order: infected:global (shared) -> release:ptr:<repo> -> row locks.
    await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('infected:global', 0))");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`release:ptr:${target.repo}`]);
    const n = await queryExec(
      client,
      `UPDATE gizlets
          SET previous_stable_tag = CASE WHEN stable_tag IS NOT NULL AND stable_tag <> $1 THEN stable_tag ELSE previous_stable_tag END,
              stable_tag = $1
        WHERE repo = $2
          AND visibility <> 'blocked'
          AND EXISTS (SELECT 1 FROM releases r WHERE r.repo = $2 AND r.tag = $1 AND r.revision = $3 AND r.status = 'ready' AND r.mirrored = true)
          AND NOT EXISTS (
            SELECT 1 FROM packages p JOIN infected i ON i.sha256 = p.sha256
             WHERE p.repo = $2 AND p.tag = $1 AND p.revision = $3
          )
          AND NOT EXISTS (
            SELECT 1 FROM release_assets a JOIN infected i ON i.sha256 = a.sha256
             WHERE a.repo = $2 AND a.tag = $1 AND a.revision = $3 AND a.sha256 IS NOT NULL
          )
          AND NOT EXISTS (
            SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256
             WHERE l.repo = $2 AND l.tag = $1
          )`,
      [tag, target.repo, rel.revision],
    );
    await client.query(
      `UPDATE releases SET promoted_at = $1, promoted_by = $2
        WHERE repo = $3 AND tag = $4 AND revision = $5
          AND EXISTS (SELECT 1 FROM gizlets WHERE repo = $3 AND stable_tag = $4)`,
      [nowDate, actor, target.repo, tag, rel.revision],
    );
    return n;
  });
  if (!updated) {
    throw new HostedProblem(409, "not_promotable", `${tag} changed or is no longer ready; reload and try again`);
  }

  // Immediately reclaim old .gzla asset packs when stable advances to different assets (single-version steady state).
  await enforceSingleVersionAssets(env, target.repo);
  await refreshLatest(env, target.repo);
  const fresh = await queryOne<{ stable_tag: string | null; previous_stable_tag: string | null }>(
    db,
    "SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = $1",
    [target.repo],
  );
  return {
    stable: fresh?.stable_tag ?? tag,
    previous_stable: fresh?.previous_stable_tag ?? null,
    version: rel.version,
    status: "ready" as const,
  };
}

// --- GitHub binding ------------------------------------------------------------------------------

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
  await pgWrite(env).query(
    "UPDATE hosted_gizlets SET github_default_branch = $1, github_repo = $2, github_branch_checked_at = $3 WHERE repo = $4",
    [details.default_branch, `${details.owner}/${details.name}`, fromMs(nowMs), row.repo],
  );
  if (claims.ref === `refs/heads/${details.default_branch}`) return;
  throw new HostedProblem(403, "not_bound", "only a push to the default branch uploads builds");
}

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

export async function bindGithub(env: Env, pool: Pool, user: AccountUser, row: HostedRow, input: unknown) {
  const db = pgWrite(env);
  const { ref, details } = await managedRepo(env, pool, user.id, input);
  const store = await queryOne(db, "SELECT 1 FROM gizlets WHERE repo = $1 OR (repository_id = $2 AND repo LIKE 'github.com/%') LIMIT 1", [
    ref.key,
    details.id,
  ]);
  if (store) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already published to the Store from GitHub`);
  const now = Date.now();
  const nowDate = fromMs(now);
  const changes = await queryExec(
    db,
    `UPDATE hosted_gizlets SET github_repository_id = $1, github_repo = $2, github_private = $3, github_default_branch = $4, github_branch_checked_at = $5, github_bound_by = $6, github_bound_at = $7
      WHERE repo = $8 AND deleted_at IS NULL`,
    [details.id, `${details.owner}/${details.name}`, Boolean(details.private), details.default_branch, nowDate, user.handle ?? user.githubLogin ?? user.name, nowDate, row.repo],
  ).catch((e: unknown) => {
    if (isPgCode(e, "23505")) throw new HostedProblem(409, "repo_taken", `${details.owner}/${details.name} is already bound to another hosted gizlet`);
    throw e;
  });
  if (!changes) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
  return { repo: `github.com/${details.owner}/${details.name}`, repository_id: details.id, private: details.private, bound_by: user.handle ?? user.githubLogin ?? user.name, bound_at: iso(now) };
}

export async function unbindGithub(env: Env, row: HostedRow): Promise<void> {
  await pgWrite(env).query(
    `UPDATE hosted_gizlets SET github_repository_id = NULL, github_repo = NULL, github_private = NULL, github_default_branch = NULL, github_branch_checked_at = NULL, github_bound_by = NULL, github_bound_at = NULL
      WHERE repo = $1`,
    [row.repo],
  );
}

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
    const db = pgWrite(env);
    const [b, s] = await Promise.all([
      queryAll<{ id: number; repo: string }>(
        db,
        "SELECT github_repository_id AS id, repo FROM hosted_gizlets WHERE deleted_at IS NULL AND github_repository_id = ANY($1::bigint[])",
        [ids],
      ),
      queryAll<{ id: number; repo: string }>(
        db,
        "SELECT repository_id AS id, repo FROM gizlets WHERE repo LIKE 'github.com/%' AND repository_id = ANY($1::bigint[])",
        [ids],
      ),
    ]);
    for (const r of b) bound.set(r.id, r.repo);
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

export async function deleteHosted(env: Env, row: HostedRow): Promise<void> {
  const db = pgWrite(env);
  const nowDate = new Date();
  await db.query("UPDATE hosted_gizlets SET deleted_at = $1, github_repository_id = NULL WHERE repo = $2 AND deleted_at IS NULL", [nowDate, row.repo]);
  const indexed = await deleteGizlet(env, row.repo);
  if (!indexed) {
    await db.query("INSERT INTO deleted_gizlets (repo, purged_at) VALUES ($1, $2) ON CONFLICT (repo) DO NOTHING", [row.repo, nowDate]);
  }
  await deletePrefix(env, `hosted/${row.repo}/`);
  await withTransaction(env, async (client) => {
    await client.query("DELETE FROM hosted_blob_parts WHERE repo = $1", [row.repo]);
    await client.query("DELETE FROM hosted_blobs WHERE repo = $1", [row.repo]);
    await client.query("DELETE FROM hosted_build_files WHERE repo = $1", [row.repo]);
    await client.query("DELETE FROM hosted_builds WHERE repo = $1", [row.repo]);
    await client.query("DELETE FROM hosted_tags WHERE repo = $1", [row.repo]);
  });
}

/**
 * Cron: expire open builds past 24h, recover unindexed submitted builds, prune forgotten build files,
 * and garbage-collect R2 blobs referenced by neither active builds nor any `packages.object`.
 */
export async function sweepHosted(env: Env): Promise<void> {
  const db = pgWrite(env);
  const now = Date.now();
  const rawUnindexed = await queryAll<Record<string, unknown>>(
    db,
    `SELECT b.* FROM hosted_builds b
      JOIN hosted_tags t ON t.repo = b.repo AND t.build = b.build AND t.tag = COALESCE(b.tag, 'v' || b.version || '-dev.' || b.build)
      WHERE b.status = 'submitted' AND COALESCE(b.submitted_at, b.created_at) < $1
        AND (
          EXISTS (SELECT 1 FROM hosted_gizlets g WHERE g.repo = b.repo AND g.deleted_at IS NULL)
          OR EXISTS (SELECT 1 FROM gizlets g WHERE g.repo = b.repo AND g.visibility <> 'blocked')
        )
        AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = b.repo AND r.tag = t.tag)
      LIMIT 20`,
    [fromMs(now - 60_000)],
  );
  const unindexed = rawUnindexed.map(normalizeBuildRow);
  for (const b of unindexed) {
    const version = buildVersionOf(b);
    const rels = (await releasesOf(env, [b.repo])).get(b.repo)!;
    const limit = isHostedKey(b.repo) ? KEEP_HOSTED.dev : 1;
    const newerReady = rels.filter((r) => r.status === "ready" && compareVersions(r.version, version) > 0).length;
    if (newerReady >= limit) continue;
    await indexUploadedBuild(env, b).catch((e) => console.error("uploaded submit recovery failed", b.repo, b.build, e));
  }

  await withTransaction(env, async (client) => {
    await client.query("UPDATE hosted_builds SET status = 'expired' WHERE status IN ('reserved', 'uploading') AND expires_at <= $1", [fromMs(now)]);
    await client.query(
      "DELETE FROM hosted_tags WHERE created_at < $1 AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = hosted_tags.repo AND r.tag = hosted_tags.tag)",
      [fromMs(now - 3_600_000)],
    );
    await client.query("DELETE FROM package_lineage WHERE NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = package_lineage.repo AND r.tag = package_lineage.tag)");
    await client.query(
      `DELETE FROM hosted_build_files WHERE EXISTS (SELECT 1 FROM hosted_builds b WHERE b.repo = hosted_build_files.repo AND b.build = hosted_build_files.build
         AND b.status NOT IN ('reserved', 'uploading') AND b.created_at < $1
         AND NOT EXISTS (SELECT 1 FROM hosted_tags t WHERE t.repo = b.repo AND t.build = b.build))`,
      [fromMs(now - 86_400_000)],
    );
  });

  const results = await queryAll<{ repo: string; sha256: string; object: string; upload_id: string | null }>(
    db,
    `SELECT b.repo, b.sha256, b.object, b.upload_id FROM hosted_blobs b
      WHERE b.created_at < $1
        AND NOT EXISTS (
          SELECT 1 FROM hosted_build_files f
            JOIN hosted_builds h ON h.repo = f.repo AND h.build = f.build
           WHERE f.repo = b.repo AND f.sha256 = b.sha256
             AND (
               (h.status IN ('reserved', 'uploading') AND h.expires_at > $2)
               OR EXISTS (SELECT 1 FROM hosted_tags t WHERE t.repo = h.repo AND t.build = h.build)
             )
        )
        AND NOT EXISTS (
          SELECT 1 FROM packages p
           WHERE p.repo = b.repo AND p.object = b.object
        )
        AND NOT EXISTS (
          SELECT 1 FROM release_assets a
           WHERE a.repo = b.repo AND a.object IS NOT NULL AND a.object = b.object
        )
      LIMIT 100`,
    [fromMs(now - 3_600_000), fromMs(now)],
  );
  for (const b of results) {
    try {
      if (b.upload_id) await env.BUCKET.resumeMultipartUpload(b.object, b.upload_id).abort().catch(() => {});
      await env.BUCKET.delete(b.object);
      await withTransaction(env, async (client) => {
        await client.query("DELETE FROM hosted_blob_parts WHERE repo = $1 AND sha256 = $2", [b.repo, b.sha256]);
        await client.query("DELETE FROM hosted_blobs WHERE repo = $1 AND sha256 = $2", [b.repo, b.sha256]);
      });
    } catch (e) {
      console.error("hosted blob sweep failed", b.repo, b.sha256, e);
    }
  }
}

export { KEEP_HOSTED };
