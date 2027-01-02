import { createHash } from "node:crypto";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { githubAccount, gizletManageAccess, lanHandheld, myDevices, myGizlets, myWants, setDeviceInfo, signInMethods, signOutDevice, type AccountUser } from "./account";
import { browserName, COMPUTER_CLIENTS, HANDHELD_CLIENT, LAN_KEY, lanKeys, lanOrigin, NONCE, parseLan, signTicket, TICKET_SECONDS, type GatewayClientKind } from "./lan";
import {
  applyToGateway,
  approveGatewayMember,
  clearGatewayEndpoint,
  clearGatewayPeerEndpoint,
  connectToGateway,
  createGateway,
  deleteGateway,
  GATEWAY_ID,
  inviteToGateway,
  listGatewayMembers,
  listGatewayPeers,
  listMyGateways,
  MAX_GATEWAYS_PER_USER,
  parseDirectAddrs,
  parseEndpointId,
  parseGatewayMemberStatus,
  parseGatewayName,
  parseJoinCode,
  parseMaxDevices,
  parsePeerDirectAddrs,
  removeGatewayMember,
  updateGateway,
  upsertGatewayEndpoint,
  upsertGatewayPeerEndpoint,
} from "./gateways";
import { activeSignInProviders, createAuth, DEVICE_CLIENTS, DEVICE_ID, devGithubUrl, devOutbox, linkOrigin, PUBLISH_CLIENT, PUBLISH_IDLE_MS, siteDomains } from "./auth";
import { resolveClient, withResolvedIp } from "./client-ip.ts";
import { apiKeyAccount, apiKeyName, apiKeyScopes, apiKeyUser, createApiKey, listApiKeys, personalBearer, revokeApiKey } from "./api-keys";
import { authorizeQualityRunnerRequest, authorizeVideoPersonalApiKey, timingSafeTokensEqual } from "./quality-auth.ts";
import {
  actionsMayUpload,
  bindGithub,
  createHosted,
  deleteHosted,
  extractUploadToken,
  getHosted,
  githubRepos,
  hostedState,
  HostedProblem,
  inspect,
  listHosted,
  MAX_HOSTED,
  MAX_HOSTED_ADMIN,
  openBuild,
  openRepoBuild,
  ownHosted,
  putBuildPart,
  registerBuildPackages,
  repoManageState,
  setStableTag,
  SOURCES,
  submitBuildByNumber,
  unbindGithub,
  verifyBuildUploadToken,
  type HostedRow,
  type Source,
} from "./hosted";
import { normalizeMapping } from "./input-mapping";
import { cleanDeletedAccount, deleteVerifiedAccount, deletionStatePrefix, finishDeletionOAuth, startDeletionCheck } from "./account-deletion";
import { accountKey, connectionDate, finishConnection, inference, startConnection } from "./openrouter";
import { aiDocs, aiSpec } from "./ai-docs";
import { asksForTestModel, testInference } from "./ai-test";
import {
  createPost,
  deletePost,
  isPostProblem,
  CATEGORIES as BLOG_CATEGORIES,
  RESERVED_SLUGS,
  FEATURED_MAX,
  myHelpfulPosts,
  postHelpfulState,
  setFeatured,
  setPostHelpful,
  parsePostInput,
  postJson,
  publishPost,
  type PostInput,
  type PostRow,
  type PostWrite,
} from "./blog";
import { BLOG_IMAGE_MAX_BYTES, storeBlogImage } from "./blog-images";
import { BLOG_ASSET_MAX_BYTES, BLOG_POST_ID, blogAssetContentType, blogAssetKey, blogAssetPath } from "./blog-assets";
import {
  cloudSummary,
  commitRevision,
  createProfile,
  deleteProfile,
  emptyTrash,
  getBlob,
  getProfile,
  listRevisions,
  MAX_COMMIT_BODY_BYTES,
  MAX_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  missingBlobs,
  nameProblem,
  parseFiles,
  pathProblem,
  purgeProfile,
  putBlob,
  readRevision,
  renameProfile,
  SHA256,
  withCloudPool,
  type CloudProfile,
  type CommitResult,
} from "./cloud";
import { addBookmark, listBookmarks, MAX_BOOKMARKS, mergeBookmarks, removeBookmark } from "./bookmarks";
import { addComment, deleteComment, listComments, myComments, myLikes, setLike, type CommentProblem } from "./community";
import { cardData, cardJson as cardWithUrls, cardUrl } from "./card";
import {
  accountHistory,
  claimDevice,
  currentSeason,
  gizletHistory,
  listSeasons,
  logEvent,
  maintainFame,
  scheduleSeason,
  seasonJson,
  type Actor,
} from "./fame";
import { authorCheck, authorOf } from "./fame-authors";
import { parseThresholds, TIERS } from "./fame-rules";
import { ensureHandle, findHandle, githubVerified, setHandle, userById, type HandleProblem } from "./handles";
import {
  encodeListCursor,
  featured,
  getGizlet,
  getReleaseAssets,
  gizletDetail,
  installTags,
  isBlocked,
  isWebHidden,
  launcherSummary,
  listAssetRuleDiff,
  listAssetRuleSummary,
  LIST_SORTS,
  listChannel,
  listGizlets,
  listReleases,
  listRuntimes,
  normalizePackageRow,
  normalizeReleaseRow,
  packageJson,
  packageSpecOf,
  parse,
  parseCursorOffset,
  platformAwesomeCounts,
  qualityRankEnabled,
  releaseChannels,
  releaseJson,
  rowClassification,
  shownReason,
  shownVisibility,
  summary,
  VISIBILITIES,
  publicStoreArt,
  type Channels,
  type GizletRow,
  type ListQuery,
  type ListSort,
  type Visibility,
} from "./db";
import { assertIndexingAllowed, DMCA_EMAIL, listTakedowns, ownerKeyForGithub, recordTakedown, RemovedReleaseError, RepeatInfringerError, TAKEDOWN_KINDS, type TakedownKind } from "./dmca";
import { resolvePackageRuntimes } from "./runtimes";
import { checkInstalledUpdates, type InstalledCheckItem } from "./updates";
import { resolveGithubDeveloper, resolveGizletCreator } from "./developers";
import { fameLeaderboard, myContributions, socialContributors, type RankingScope } from "./contributors";
import {
  buildPublicSocials,
  deleteUserSocialLink,
  EDITABLE_SOCIAL_PLATFORMS,
  isEditableSocialPlatform,
  isSocialPlatform,
  listUserSocialLinks,
  SOCIAL_PLATFORMS,
  upsertUserSocialLink,
  type SocialPlatform,
} from "./social-profiles";
import { deviceView, findCatalogHandheld, findHandheld, handheldCatalog, handheldImage, handheldJson, listHandhelds, needsOsReleases, parseSocGroup, portProgress, SOC_GROUPS, wantCounts } from "./devices";
import type { Env } from "./env";
import { appCanManage, canManage, githubUser, NotFound, repositoryIdAt, reader, UpstreamError, UserTokenRejected } from "./github";
import { adoptRepositoryId, claimLink, getLink, LINK_MAX, LINK_MIN, linkProblem, minLengthOf, normalizeLinkId, releaseLink, resolveLink, shortLinkIn, shortUrl, type LinkProblem } from "./links";
import { reportInfected } from "./mirror";
import { availableOsReleases } from "./os-release";
import { AuthError, verifyActionsToken, type ActionsClaims } from "./oidc";
import { latestOsRelease } from "./os-release";
import { channelState, ensureGizlet, indexRelease, isDeletedGizlet, pickInstallRecovering, scheduleRefreshIfStale, setVisibility } from "./registry";
import { isRole, rolesOf, setRole } from "./roles";
import { MARKS, ratingAverage, rescore, type Mark } from "./score";
import { HOSTED_HOST, hostedRef, isHostedKey, pagePath, parseRepoAddress, refOfKey, repoRef, type RepoRef } from "./repo";
import { canonicalCategory, GENRES, LAUNCHER } from "./categories";
import { getPlatformIds, listPlatforms } from "./platforms";
import { CATEGORIES, CHANNELS, DISCOVERY_KINDS, IndexError, KINDS, parseSplitBody, parseSplitQuery, storedSpec, type Category, type Channel, type GamePlatform, type Kind, type Tier } from "./schema";
import { asJson, fromMs, isGizletDeletedError, isPgCode, pgRead, pgWrite, queryAll, queryExec, queryOne, toMs, withTransaction } from "./pg";
import { getQualityReport, qualityBadge, submitAppeal } from "./quality-report.ts";
import {
  claimPullQualityJobs,
  getFireflyRules,
  getQualityFormula,
  heartbeatPullQualityJob,
  isPullTrack,
  QUALITY_RULE_ID_RE,
  submitDirectQualityReport,
  submitPullQualityResult,
} from "./quality-jobs.ts";
import {
  deleteGizletVideo,
  listGizletVideos,
  MAX_VIDEO_BYTES,
  updateGizletVideo,
  uploadGizletVideo,
} from "./videos.ts";

export const VERSION = "2.5.0";

type App = { Bindings: Env };
type C = Context<App>;

export function apiError(c: C, status: 400 | 401 | 403 | 404 | 409 | 410 | 411 | 413 | 415 | 422 | 429 | 502 | 503 | 507, code: string, message: string, extra: Record<string, unknown> = {}) {
  return c.json({ error: { code, message, ...extra } }, status);
}

const TARGET = /^[a-z0-9_]+(-[a-z0-9_.]+){2,3}$/;
const TAG = /^[A-Za-z0-9._+-]{1,100}$/;

/** The gizlet a route names: `:host` is github.com (the default) or gizlet.io, for hosted gizlets. */
function ref(c: C): RepoRef | null {
  const owner = c.req.param("owner") ?? "";
  const repo = c.req.param("repo") ?? "";
  return c.req.param("host") === HOSTED_HOST ? hostedRef(owner, repo) : repoRef(owner, repo);
}

/** A gizlet's key in a route: `github.com/<owner>/<repo>` or `gizlet.io/<owner>/<slug>`. */
const KEY = ":host{github\\.com|gizlet\\.io}/:owner/:repo";

/** Run `fn` with a per-request Better Auth instance, closing its connection afterwards. */
export async function withAuth<T>(c: Pick<C, "env" | "req" | "executionCtx">, fn: (a: ReturnType<typeof createAuth>) => Promise<T>): Promise<T> {
  const a = createAuth(c.env, c.req.raw);
  try {
    return await fn(a);
  } finally {
    c.executionCtx.waitUntil(a.close());
  }
}

/** Local runs: the browser goes to the fixture's GitHub authorize page instead of github.com's (devGithubUrl). */
async function devGithubResponse(env: Env, res: Response): Promise<Response> {
  const location = res.headers.get("location");
  const json = (res.headers.get("content-type") ?? "").includes("application/json");
  const data = json ? ((await res.clone().json().catch(() => null)) as { url?: unknown } | null) : null;
  const url = typeof data?.url === "string" ? data.url : null;
  if ((!location || devGithubUrl(env, location) === location) && (!url || devGithubUrl(env, url) === url)) return res;
  const out = new Response(url ? JSON.stringify({ ...data, url: devGithubUrl(env, url) }) : res.body, res);
  if (url) out.headers.delete("content-length");
  if (location) out.headers.set("location", devGithubUrl(env, location));
  return out;
}

/**
 * A handheld that signed in with the device flow and named itself (X-Gizlet-Device): its downloads
 * from before go to the account now (src/fame.ts).
 */
async function claimSignedInDevice(c: C, auth: ReturnType<typeof createAuth>["auth"], pool: ReturnType<typeof createAuth>["pool"], res: Response): Promise<void> {
  const device = c.req.header("x-gizlet-device")?.trim();
  if (!device || !DEVICE_ID.test(device) || !res.ok) return;
  const token = ((await res.clone().json().catch(() => null)) as { access_token?: unknown } | null)?.access_token;
  if (typeof token !== "string") return;
  const session = await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) }).catch(() => null);
  if ((session?.session as MeSession | undefined)?.clientId === PUBLISH_CLIENT) return;
  const user = session?.user as AccountUser | undefined;
  if (user) await claimDevice(c.env, device, user, authorCheck(c.env, pool));
}

/** The Better Auth handler, mounted under /api/v1/auth on gizlet.io. */
export const authHandler = (c: C) =>
  withAuth(c, async ({ auth, pool }) => {
    const resolved = resolveClient(c.req.raw, c.env);
    const res = await auth.handler(withResolvedIp(c.req.raw, resolved.clientIp));
    if (c.req.method === "POST" && new URL(c.req.url).pathname === "/api/v1/auth/device/token") {
      await claimSignedInDevice(c, auth, pool, res).catch((e: unknown) => console.error("device claim failed", e));
    }
    const out = c.env.DEV_HOST_OVERRIDE === "1" ? await devGithubResponse(c.env, res) : res;
    // Auth endpoints (such as GET /device?user_code=...) are per-session and must never pick up the
    // public API's default 30 s cache header.
    if (out.headers.has("cache-control")) return out;
    const uncached = new Response(out.body, out);
    uncached.headers.set("cache-control", "no-store");
    return uncached;
  });

/** Who an account is for Fame's log, as it shows itself now. */
const actorOf = (u: AccountUser): Actor => ({ id: u.id, name: u.name || u.githubLogin || null, image: u.image ?? null, github: u.githubLogin ?? null, handle: u.handle ?? null });

export const api = new Hono<App>();

// Account routes accept the site's cookies; everything else is public and cookie-free.
const accountCors = cors({
  origin: (origin, c: C) => (origin === c.env.SITE_ORIGIN ? origin : null),
  credentials: true,
  allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowHeaders: ["content-type", "authorization", "range"],
  exposeHeaders: ["set-auth-token"],
  maxAge: 86400,
});
// A sandboxed frame's scripts (a blog post's, src/blog-frame.ts; a web game's, src/play.ts) have an
// opaque origin, which browsers send as `Origin: null`: such a request never changes an account,
// whatever it carries.
const isAccountPath = (path: string) =>
  path === "/api/v1/me" || path.startsWith("/api/v1/me/") || path === "/api/v1/gateways" || path.startsWith("/api/v1/gateways/");
api.use("*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (isAccountPath(path) && c.req.method !== "GET" && c.req.method !== "HEAD" && c.req.header("origin") === "null") {
    return apiError(c, 403, "invalid_origin", "Requests from a sandboxed frame cannot change an account.");
  }
  await next();
});
api.use("/api/v1/auth/*", accountCors);
api.use("/api/v1/me", accountCors);
api.use("/api/v1/me/*", accountCors);
api.use("/api/v1/gateways", accountCors);
api.use("/api/v1/gateways/*", accountCors);
api.use("*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith("/api/v1/auth/") || isAccountPath(path)) return next();
  return cors({ origin: "*", allowMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], maxAge: 86400 })(c, next);
});
api.use("*", async (c, next) => {
  await next();
  if (c.req.method === "GET" && c.res.status < 400 && !c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "public, max-age=30");
});

api.onError((e, c) => {
  if (e instanceof UpstreamError) return apiError(c, 502, "upstream_error", e.message);
  if (isGizletDeletedError(e)) return apiError(c, 404, "not_found", "gizlet was deleted");
  console.error(e);
  return c.json({ error: { code: "internal", message: "internal error" } }, 500);
});
api.notFound((c) => apiError(c, 404, "not_found", `no route for ${c.req.method} ${new URL(c.req.url).pathname}`));

api.get("/api/v1", (c) =>
  c.json({
    name: "Gizlet API",
    version: VERSION,
    source: "https://github.com/gizlet/gizlet",
    endpoints: [
      "GET /api/v1/platforms",
      "GET /api/v1/store/home?target=&compat=&tier=&channel=&hosted=&split=",
      "GET /api/v1/featured?kind=&target=&tier=&channel=",
      "GET /api/v1/featured?view=counts&target=&compat=&tier=&channel=&hosted=&split=",
      "GET /api/v1/gizlets?view=launcher&target=&compat=&tier=&channel=&hosted=&split=",
      "GET /api/v1/runtimes?target=&tier=&channel=",
      "GET /api/v1/gizlets?q=&repo=&kind=&category=&platform=&tag=&target=&tier=&mark=&awesome=&hero=&sort=&scope=&channel=&limit=&cursor=",
      "GET /api/v1/gizlets/github.com/{owner}/{repo}",
      "GET /api/v1/gizlets/github.com/{owner}/{repo}/releases",
      "GET /api/v1/gizlets/github.com/{owner}/{repo}/releases/{tag}",
      "GET /api/v1/gizlets/github.com/{owner}/{repo}/install?target=&tier=&channel=&split=",
      "POST /api/v1/updates",
      "GET /api/v1/asset-rules/summary",
      "GET /api/v1/asset-rules?since=&limit=&platform=&generic=",
      "GET /api/v1/resolve?url=",
      "GET /api/v1/links/{id}",
      "GET /api/v1/handhelds?status=&soc=&q=&page=",
      "GET /api/v1/handhelds/catalog",
      "GET /api/v1/os/releases/latest?channel=",
      "POST /api/v1/publish",
      "POST /api/v1/hosted/inspect",
      "GET, POST /api/v1/hosted",
      "GET /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/review",
      "GET /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/review.svg?file=",
      "GET /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/releases/{tag}/review?target=&tier=&file=",
      "GET /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/manage/review",
      "POST /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/manage/review/appeals",
      "GET, POST /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/videos",
      "PATCH, DELETE /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/videos/{id}",
      "POST /api/v1/runner/quality/report",
      "GET /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/manage",
      "GET /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/builds",
      "POST /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/builds",
      "PUT /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/builds/{build}/packages",
      "PUT /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/builds/{build}/blobs/{sha256}/{part}",
      "POST /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/builds/{build}/submit",
      "POST /api/v1/gizlets/{github.com|gizlet.io}/{owner}/{repo}/stable",
      "PUT|DELETE /api/v1/gizlets/gizlet.io/{owner}/{slug}/github",
      "DELETE /api/v1/gizlets/gizlet.io/{owner}/{slug}",
      "GET /api/v1/me/github/repos?q=",
      "/api/v1/auth/* (Better Auth: sign-up/email, sign-in/email, sign-in/social, device/code, device/token, ...)",
      "GET /api/v1/me",
      "GET, POST /api/v1/me/api-keys; DELETE /api/v1/me/api-keys/{id} (browser session)",
      "POST /api/v1/me/deletion/verify",
      "POST /api/v1/me/deletion/confirm",
      "GET /api/v1/ai/docs",
      "GET /api/v1/ai/openapi.json",
      "GET /api/v1/me/gizlets",
      "PUT|DELETE /api/v1/me/gizlets/{github.com|gizlet.io}/{owner}/{repo}/link",
      "GET /api/v1/me/devices",
      "DELETE /api/v1/me/devices/{id}",
      "PUT /api/v1/me/device",
      "POST /api/v1/me/devices/{id}/lan-ticket",
      "POST /api/v1/me/lan/open (browser session)",
      "GET /api/v1/lan/keys",
      "GET /api/v1/me/gateways",
      "POST /api/v1/gateways",
      "PATCH|DELETE /api/v1/gateways/{id}",
      "GET /api/v1/gateways/{id}/members",
      "POST /api/v1/gateways/apply",
      "POST /api/v1/gateways/{id}/invite",
      "POST /api/v1/gateways/{id}/members/{userId}/approve",
      "DELETE /api/v1/gateways/{id}/members/{userId}?status=",
      "PUT|DELETE /api/v1/gateways/{id}/endpoint",
      "GET /api/v1/gateways/{id}/peers",
      "PUT|DELETE /api/v1/gateways/{id}/peers/me",
      "POST /api/v1/gateways/{id}/connect",
      "GET /api/v1/me/cloud",
      "POST /api/v1/me/cloud/profiles",
      "GET|PATCH|DELETE /api/v1/me/cloud/profiles/{id}",
      "GET|POST /api/v1/me/cloud/profiles/{id}/revisions",
      "GET /api/v1/me/cloud/profiles/{id}/revisions/{revision|latest}",
      "POST /api/v1/me/cloud/profiles/{id}/revisions/{revision}/restore",
      "POST /api/v1/me/cloud/profiles/{id}/blobs/missing",
      "GET|PUT /api/v1/me/cloud/profiles/{id}/blobs/{sha256}",
      "GET /api/v1/me/cloud/profiles/{id}/files?path=&revision=",
      "GET /api/v1/me/ratings",
      "PUT|DELETE /api/v1/me/ratings/github.com/{owner}/{repo}",
      "GET /api/v1/me/wants",
      "PUT|DELETE /api/v1/me/wants/{handheld}",
      "GET /api/v1/me/blog/helpful",
      "GET|PUT|DELETE /api/v1/me/blog/helpful/{slug}",
      "GET|PUT|DELETE /api/v1/me/input",
      "GET /api/v1/me/likes",
      "PUT|DELETE /api/v1/me/likes/github.com/{owner}/{repo}",
      "GET /api/v1/me/bookmarks",
      "POST /api/v1/me/bookmarks/merge",
      "PUT|DELETE /api/v1/me/bookmarks/{github.com|gizlet.io}/{owner}/{repo}",
      "GET /api/v1/gizlets/github.com/{owner}/{repo}/comments?cursor=",
      "GET|POST /api/v1/me/comments/github.com/{owner}/{repo}",
      "DELETE /api/v1/me/comments/{id}",
      "GET /api/v1/developers/github.com/{owner}",
      "GET /api/v1/social/contributors/{platform}?scope=season|total&limit=",
      "GET /api/v1/fame/leaderboard?scope=season|total&limit=",
      "GET /api/v1/gizlets/github.com/{owner}/{repo}/history",
      "GET /api/v1/seasons",
      "GET /api/v1/users/{handle}/card?season=",
      "GET /api/v1/me/fame?season=",
      "GET /api/v1/me/fame/history?cursor=",
      "PUT /api/v1/me/handle",
      "GET /api/v1/me/socials",
      "PUT|DELETE /api/v1/me/socials/{platform}",
    ],
  }),
);
api.get("/api/v1/healthz", async (c) => {
  await queryOne(pgWrite(c.env), "SELECT 1");
  return c.json({ ok: true }, 200, { "cache-control": "no-store" });
});

function leaderboardLimit(c: C): number | Response {
  const raw = c.req.query("limit");
  if (raw === undefined || raw === "") return 20;
  if (!/^\d{1,3}$/.test(raw)) return apiError(c, 400, "bad_request", "limit must be an integer between 1 and 100");
  const n = Number(raw);
  if (n < 1 || n > 100) return apiError(c, 400, "bad_request", "limit must be an integer between 1 and 100");
  return n;
}

api.get("/api/v1/social/contributors/:platform", async (c) => {
  const platform = c.req.param("platform");
  if (!isSocialPlatform(platform)) {
    return apiError(c, 400, "bad_request", `platform must be one of ${SOCIAL_PLATFORMS.join(", ")}`);
  }
  const scope = (c.req.query("scope") ?? "season") as RankingScope;
  if (scope !== "season" && scope !== "total") return apiError(c, 400, "bad_request", "scope must be season or total");
  const limit = leaderboardLimit(c);
  if (limit instanceof Response) return limit;
  // Accounts' own Fame needs their GitHub logins and social profiles, from Postgres, on every platform.
  const listing = await withAuth(c, ({ pool }) => socialContributors(c.env, platform as SocialPlatform, pool, scope, limit));
  return c.json({ platform, scope, ...listing }, 200, { "cache-control": "no-store" });
});

api.get("/api/v1/fame/leaderboard", async (c) => {
  const scope = (c.req.query("scope") ?? "season") as RankingScope;
  if (scope !== "season" && scope !== "total") return apiError(c, 400, "bad_request", "scope must be season or total");
  const limit = leaderboardLimit(c);
  if (limit instanceof Response) return limit;
  const listing = await withAuth(c, ({ pool }) => fameLeaderboard(c.env, pool, scope, { limit }));
  return c.json({ scope, ...listing }, 200, { "cache-control": "no-store" });
});

/**
 * `?channel=`: `stable` or `dev`; null when not given, which the API answers as `stable`, as it
 * answered before channels. A Response when it is neither.
 */
function channelQuery(c: C): Channel | null | Response {
  const channel = c.req.query("channel");
  if (channel === undefined || channel === "") return null;
  if (!CHANNELS.includes(channel as Channel)) return apiError(c, 400, "bad_request", `channel must be ${CHANNELS.join(" or ")}`);
  return channel as Channel;
}

/** With `?channel=dev`, the newest Gizlet OS development release (card images + OTA) of every merge to main. */
api.get("/api/v1/os/releases/latest", async (c) => {
  const channel = channelQuery(c);
  if (channel instanceof Response) return channel;
  const release = await latestOsRelease(c.env.BUCKET, c.env.DL_ORIGIN, channel ?? "stable");
  if (!release) return apiError(c, 404, "not_found", "no completed Gizlet OS release");
  return c.json(release, 200, { "cache-control": "public, max-age=60" });
});

/** Local runs only: the newest account email to an address, so tests can follow its link. */
api.get("/api/v1/dev/mail", (c) => {
  if (c.env.DEV_HOST_OVERRIDE !== "1") return apiError(c, 404, "not_found", "no route for GET /api/v1/dev/mail");
  const to = (c.req.query("to") ?? "").toLowerCase();
  const mail = devOutbox.findLast((m) => m.to === to);
  if (!mail) return apiError(c, 404, "not_found", `no mail to ${to}`);
  return c.json({ ...mail, link: /https?:\/\/\S+/.exec(mail.text)?.[0] ?? null }, 200, { "cache-control": "no-store" });
});

/** Discovery accepts a primary target and one optional compatible target (e.g. static musl). */
function deviceFilter(c: C): { kind?: Kind; target?: string; compat?: string; tier?: Tier } | { error: Response } {
  const kind = (c.req.query("kind") || undefined) as Kind | undefined;
  const target = c.req.query("target") || undefined;
  const compatible = c.req.queries("compat") ?? [];
  const compat = compatible[0] || undefined;
  const tier = (c.req.query("tier") || undefined) as Tier | undefined;
  if (kind && !DISCOVERY_KINDS.includes(kind)) return { error: apiError(c, 400, "bad_request", `kind must be ${DISCOVERY_KINDS.join(" or ")}`) };
  if (tier && tier !== "lite" && tier !== "full") return { error: apiError(c, 400, "bad_request", "tier must be lite or full") };
  if (target && !TARGET.test(target)) return { error: apiError(c, 400, "bad_request", "target must be a target triple") };
  if (compatible.length > 1 || (compat && (!target || !TARGET.test(compat)))) {
    return { error: apiError(c, 400, "bad_request", "compat requires target and one compatible target triple") };
  }
  return { kind, target, compat, tier };
}

/** For cards as a client on the development channel sees them: adds to a card what its channels offer, read in one query. */
async function addChannels(env: Env, cards: readonly { repo: string }[]) {
  const channels = await releaseChannels(env, cards.map((g) => g.repo));
  return <T extends { repo: string }>(g: T): T & { channels: Channels } => ({ ...g, channels: channels.get(g.repo)! });
}

/**
 * Without `?channel=`, or with `stable`, only gizlets with a ready stable release are in the lists,
 * as before channels; with `dev`, gizlets with only development releases too, each card with its `channels`.
 */
api.get("/api/v1/featured", async (c) => {
  const filter = deviceFilter(c);
  if ("error" in filter) return filter.error;
  const channel = channelQuery(c);
  if (channel instanceof Response) return channel;
  const device = { ...filter, hosted: c.req.query("hosted") === "1", maxSplit: parseSplitQuery(c.req.query("split")) };
  if (c.req.query("view") === "counts") {
    const counts = await platformAwesomeCounts(c.env, device, listChannel(channel));
    return c.json({ platform_awesome_counts: counts, compat: filter.compat });
  }
  const lists = await featured(c.env, device, listChannel(channel));
  if (channel !== "dev") return c.json({ ...lists, compat: filter.compat });
  const add = await addChannels(c.env, [...lists.hero, ...lists.sections.flatMap((s) => s.gizlets)]);
  return c.json({
    hero: lists.hero.map(add),
    sections: lists.sections.map((s) => ({ ...s, gizlets: s.gizlets.map(add) })),
    platform_awesome_counts: lists.platform_awesome_counts,
    compat: filter.compat,
  });
});

/** Bind opt-in Launcher pagination to the device, filter and ranking policy. Keep
 * the ordinary keyset inside so a rollback can still read the position. */
function launcherCursorScope(env: Env, q: ListQuery): string {
  const policy = q.sort === "default" || q.sort === "quality" ? qualityRankEnabled(env) : null;
  const context: unknown[] = [policy, q.sort, q.scope, q.target, q.compat, q.tier, q.channel, q.hosted, q.maxSplit,
    q.kind, q.category, q.platform, q.genres?.map((genre) => genre.id), q.mark, q.awesome, q.hero, q.requiresLocalAssets, q.q, q.repos];
  if (q.excludeGenres?.length) context.push(q.excludeGenres.map((genre) => genre.id));
  return createHash("sha256").update(JSON.stringify(context)).digest("base64url").slice(0, 22);
}

function withLauncherScope(cursor: string, context: string): string {
  const data = JSON.parse(Buffer.from(cursor, "base64url").toString());
  return Buffer.from(JSON.stringify({ ...data, context })).toString("base64url");
}

function validLauncherCursor(cursor: string, context: string, sort: ListSort): boolean {
  try {
    const data = JSON.parse(Buffer.from(cursor, "base64url").toString());
    return data?.context === context && data.v === 1 && data.s === sort && Array.isArray(data.k);
  } catch {
    return false;
  }
}

/** First screen only. Each page continues on /gizlets with its own filter and server order. */
api.get("/api/v1/store/home", async (c) => {
  const filter = deviceFilter(c);
  if ("error" in filter) return filter.error;
  if (!filter.target || filter.kind) return apiError(c, 400, "bad_request", "store home requires a target and covers all kinds");
  const channel = channelQuery(c);
  if (channel instanceof Response) return channel;
  const device = {
    ...filter, channel: listChannel(channel), scope: "device" as const,
    hosted: c.req.query("hosted") === "1", maxSplit: parseSplitQuery(c.req.query("split")),
  };
  const gridLimit = 24;
  const heroLimit = 50;
  const gridQuery: ListQuery = { ...device, awesome: true, sort: "default", limit: gridLimit + 1 };
  const heroQuery: ListQuery = { ...device, hero: true, sort: "default", limit: heroLimit + 1 };
  const [grid, slides, counts] = await Promise.all([
    listGizlets(c.env, gridQuery),
    listGizlets(c.env, heroQuery),
    platformAwesomeCounts(c.env, device, device.channel),
  ]);
  const featured = grid.slice(0, gridLimit);
  const hero = slides.slice(0, heroLimit);
  const add = channel === "dev" ? await addChannels(c.env, [...featured, ...hero]) : null;
  const page = (rows: GizletRow[], more: boolean, query: ListQuery) => ({
    gizlets: rows.map((g) => {
      const card = launcherSummary(c.env, g);
      return add ? add(card) : card;
    }),
    next_cursor: more ? withLauncherScope(encodeListCursor("default", rows[rows.length - 1]!, rows.length), launcherCursorScope(c.env, query)) : null,
  });
  const body = JSON.stringify({
    featured: page(featured, grid.length > gridLimit, gridQuery),
    hero: page(hero, slides.length > heroLimit, heroQuery),
    platform_awesome_counts: counts,
    compat: filter.compat,
  });
  // The host can change which CDN serves the image URLs. Validate the exact representation.
  const etag = `W/"${createHash("sha256").update(body).digest("base64url")}"`;
  c.header("etag", etag);
  c.header("cache-control", "private, no-cache");
  if (c.req.header("if-none-match")?.split(",").some((value) => [etag, etag.slice(2), "*"].includes(value.trim()))) {
    return c.body(null, 304);
  }
  return c.body(body, 200, { "content-type": "application/json; charset=UTF-8" });
});

api.get("/api/v1/platforms", async (c) => {
  const platforms = await listPlatforms(c.env, { includeDisabled: true });
  const body = JSON.stringify({ platforms });
  const etag = `W/"${createHash("sha256").update(body).digest("base64url")}"`;
  c.header("etag", etag);
  c.header("cache-control", "public, max-age=60");
  if (c.req.header("if-none-match")?.split(",").some((value) => [etag, etag.slice(2), "*"].includes(value.trim()))) {
    return c.body(null, 304);
  }
  return c.body(body, 200, { "content-type": "application/json; charset=UTF-8" });
});

api.get("/api/v1/runtimes", async (c) => {
  const target = c.req.query("target")?.trim() || undefined;
  if (!target || !TARGET.test(target)) return apiError(c, 400, "bad_request", "target must be a target triple");
  const tier = c.req.query("tier") || "lite";
  if (tier !== "lite" && tier !== "full") return apiError(c, 400, "bad_request", "tier must be lite or full");
  const channel = channelQuery(c);
  if (channel instanceof Response) return channel;
  const effectiveChannel = listChannel(channel);
  const items = await listRuntimes(c.env, { target, tier, channel: effectiveChannel });
  const runtimes = effectiveChannel === "dev" ? items.map(await addChannels(c.env, items)) : items;
  const headers = effectiveChannel === "dev" ? { "cache-control": "no-store" } : { "cache-control": "public, max-age=60" };
  return c.json({ runtimes }, 200, headers);
});

api.get("/api/v1/gizlets", async (c) => {
  const q = c.req.query("q")?.trim().slice(0, 100) || undefined;
  const category = c.req.query("category") || undefined;
  const platform = c.req.query("platform")?.trim().toLowerCase() || undefined;
  const mark = c.req.query("mark") || undefined;
  const awesomeParam = c.req.query("awesome");
  const heroParam = c.req.query("hero");
  const localAssetsParam = c.req.query("requires_local_assets");
  const sort = (c.req.query("sort") || undefined) as ListSort | undefined;
  const scope = c.req.query("scope") || "device";
  const rawTags = c.req.queries("tag") ?? [];
  const tagList = [...new Set(rawTags.flatMap((v) => v.split(",")).map((t) => t.trim().toLowerCase()).filter(Boolean))];
  const filter = deviceFilter(c);
  if ("error" in filter) return filter.error;
  const { kind, target, compat, tier } = filter;
  const channel = channelQuery(c);
  if (channel instanceof Response) return channel;
  if (mark && !MARKS.includes(mark as Mark) && mark !== "awesome") {
    return apiError(c, 400, "bad_request", `mark must be ${MARKS.join(" or ")}`);
  }
  if (awesomeParam !== undefined && awesomeParam !== "" && awesomeParam !== "0" && awesomeParam !== "1" && awesomeParam !== "true" && awesomeParam !== "false") {
    return apiError(c, 400, "bad_request", "awesome must be 0 or 1");
  }
  const awesome = awesomeParam === "1" || awesomeParam === "true" ? true : undefined;
  if (heroParam !== undefined && heroParam !== "" && heroParam !== "0" && heroParam !== "1" && heroParam !== "true" && heroParam !== "false") {
    return apiError(c, 400, "bad_request", "hero must be 0 or 1");
  }
  const hero = heroParam ? heroParam === "1" || heroParam === "true" : undefined;
  if (localAssetsParam !== undefined && localAssetsParam !== "" && localAssetsParam !== "0" && localAssetsParam !== "1" && localAssetsParam !== "true" && localAssetsParam !== "false") {
    return apiError(c, 400, "bad_request", "requires_local_assets must be 0 or 1");
  }
  const requiresLocalAssets =
    localAssetsParam !== undefined && localAssetsParam !== ""
      ? localAssetsParam === "1" || localAssetsParam === "true"
      : undefined;
  if (sort && !LIST_SORTS.includes(sort)) return apiError(c, 400, "bad_request", `sort must be ${LIST_SORTS.join(", ")}`);
  if (scope !== "device" && scope !== "web") return apiError(c, 400, "bad_request", "scope must be device or web");
  const apiCategories = [...CATEGORIES, LAUNCHER.id] as const;
  if (category && !apiCategories.includes(canonicalCategory(category) as (typeof apiCategories)[number])) {
    return apiError(c, 400, "bad_request", `category must be one of ${apiCategories.join(", ")}`);
  }
  if (category && kind === "service") return apiError(c, 400, "bad_request", "category is for apps; services have none");
  if (platform) {
    const allowedPlatforms = await getPlatformIds(c.env, { includeDisabled: true });
    if (!allowedPlatforms.has(platform)) {
      return apiError(c, 400, "bad_request", `platform must be one of ${[...allowedPlatforms].join(", ")}`);
    }
  }
  if (platform && kind === "service") return apiError(c, 400, "bad_request", "platform is for apps; services have none");
  const limit = Math.min(Math.max(Number.parseInt(c.req.query("limit") ?? "24", 10) || 24, 1), 100);
  const cursor = c.req.query("cursor") || undefined;
  const genres = tagList.length ? GENRES.filter((genre) => tagList.some((t) => genre.tags.includes(t))) : undefined;
  const effectiveSort: ListSort = sort ?? "default";
  const requested = c.req.queries("repo");
  const repos = requested?.length === 1 && !requested[0] ? undefined : requested;
  if (repos && (repos.length > 24 || repos.some((key) => refOfKey(key)?.key !== key))) {
    return apiError(c, 400, "bad_request", "repo must be a canonical gizlet key, up to 24 per request");
  }
  const query: ListQuery = {
    q,
    repos,
    kind,
    category,
    platform: platform as GamePlatform | undefined,
    target,
    compat,
    tier,
    mark,
    awesome,
    hero,
    requiresLocalAssets,
    sort: effectiveSort,
    scope,
    genres,
    channel: listChannel(channel),
    hosted: c.req.query("hosted") === "1",
    maxSplit: scope === "device" ? parseSplitQuery(c.req.query("split")) : undefined,
    limit: limit + 1,
    cursor,
  };
  const launcher = c.req.query("view") === "launcher";
  const context = launcher ? launcherCursorScope(c.env, query) : null;
  if (cursor && context && !validLauncherCursor(cursor, context, effectiveSort)) {
    return apiError(c, 409, "stale_cursor", "The catalog or ranking changed. Request the first page again.");
  }
  const rows = await listGizlets(c.env, query);
  const page = rows.slice(0, limit);
  const card = launcher ? launcherSummary : summary;
  const cards = page.map((g) => card(c.env, g));
  const nextCursor = rows.length > limit && page.length > 0 ? encodeListCursor(effectiveSort, page[page.length - 1]!, parseCursorOffset(cursor) + limit) : null;
  return c.json({ gizlets: channel === "dev" ? cards.map(await addChannels(c.env, cards)) : cards, next_cursor: nextCursor && context ? withLauncherScope(nextCursor, context) : nextCursor, compat }, 200, repos ? noStore : {});
});

/** Why a blocked gizlet is not served: 403 `blocked`. */
const blockedError = (c: C, g: GizletRow) =>
  apiError(c, 403, "blocked", `${g.repo} is blocked: ${g.visibility_reason ?? "removed by Gizlet"}`);

/** Why a web-hidden gizlet is not open to web/community surfaces: 403 `unpublished` or `blocked`. */
const webHiddenError = (c: C, g: GizletRow) =>
  apiError(c, 403, g.visibility, `${g.repo} is ${g.visibility === "blocked" ? "blocked" : "unpublished"}: ${g.visibility_reason ?? (g.visibility === "blocked" ? "removed by Gizlet" : "hidden from the web")}`);

/** The gizlet named by the route, indexing it on first sight; any non-blocked visibility (listed, published, unpublished). */
async function gizletOr404(c: C): Promise<{ gizlet: GizletRow } | { error: Response }> {
  const r = ref(c);
  if (!r) return { error: apiError(c, 400, "bad_request", "not a GitHub repository") };
  const g = await ensureGizlet(c.env, r, c.executionCtx);
  if (!g) {
    const failed = await queryOne<{ tag: string; error: string | null }>(
      pgRead(c.env),
      "SELECT tag, error FROM releases WHERE repo = $1 AND status = 'failed' ORDER BY updated_at DESC LIMIT 1",
      [r.key],
    );
    if (failed) return { error: apiError(c, 404, "failed_checks", `${r.key} has no release that passed its checks; ${failed.tag}: ${failed.error ?? "failed"}`) };
    return { error: apiError(c, 404, "not_found", `${r.key} has no release with a gizlet.toml`) };
  }
  if (isBlocked(g.visibility)) return { error: blockedError(c, g) };
  return { gizlet: g };
}

const GIZLET = `/api/v1/gizlets/${KEY}`;

async function authenticateQualityRunner(c: C) {
  c.header("cache-control", "no-store");
  const auth = await authorizeQualityRunnerRequest(pgWrite(c.env), c.env, c.req.raw.headers);
  if (!auth.ok) {
    return { ok: false as const, response: apiError(c, auth.status, auth.code, auth.message) };
  }
  return { ok: true as const, actorId: auth.actorId, userId: auth.userId };
}

api.get("/api/v1/quality/formula", async (c) => {
  const formula = await getQualityFormula(c.env);
  return c.json(formula, 200, noStore);
});

api.get("/api/v1/quality/firefly-rules", async (c) => {
  const rules = await getFireflyRules(c.env);
  return c.json(rules, 200, noStore);
});

api.post("/api/v1/runner/quality/claim", async (c) => {
  const auth = await authenticateQualityRunner(c);
  if (!auth.ok) return auth.response;
  if (c.env.READ_ONLY_MAINTENANCE === "1") return apiError(c, 503, "maintenance", "Read-only maintenance");
  const body = (await jsonBody(c)) ?? {};
  const track = body.track;
  const workerId = typeof body.worker_id === "string" ? body.worker_id.trim() : "";
  const limit = Number(body.limit ?? 1);
  if (!isPullTrack(track) || !workerId || workerId.length > 120) {
    return apiError(c, 400, "bad_request", "track (deep_ai | device_perf) and worker_id are required");
  }
  const jobs = await claimPullQualityJobs(c.env, track, workerId, Number.isFinite(limit) ? limit : 1);
  return c.json({ jobs }, 200, noStore);
});

api.post("/api/v1/runner/quality/heartbeat", async (c) => {
  const auth = await authenticateQualityRunner(c);
  if (!auth.ok) return auth.response;
  if (c.env.READ_ONLY_MAINTENANCE === "1") return apiError(c, 503, "maintenance", "Read-only maintenance");
  const body = (await jsonBody(c)) ?? {};
  const jobId = typeof body.job_id === "string" ? body.job_id.trim() : "";
  const workerId = typeof body.worker_id === "string" ? body.worker_id.trim() : "";
  const attempt = Number(body.attempt);
  if (!jobId || !workerId || !Number.isInteger(attempt) || attempt < 1) {
    return apiError(c, 400, "bad_request", "job_id, worker_id, and positive integer attempt are required");
  }
  const res = await heartbeatPullQualityJob(c.env, jobId, workerId, attempt);
  return res.ok ? c.json(res, 200, noStore) : apiError(c, 409, "not_claimed", "Job is not actively claimed by this worker");
});

api.post("/api/v1/runner/quality/submit", async (c) => {
  const auth = await authenticateQualityRunner(c);
  if (!auth.ok) return auth.response;
  if (c.env.READ_ONLY_MAINTENANCE === "1") return apiError(c, 503, "maintenance", "Read-only maintenance");
  const body = (await jsonBody(c)) ?? {};
  const jobId = typeof body.job_id === "string" ? body.job_id.trim() : "";
  const workerId = typeof body.worker_id === "string" ? body.worker_id.trim() : "";
  const attempt = Number(body.attempt);
  const score = Number(body.score);
  const grade = typeof body.grade === "string" ? body.grade.trim() : "";
  const summary = typeof body.summary === "string" ? body.summary : "";
  const findings = Array.isArray(body.findings) ? body.findings : [];
  if (!jobId || !workerId || !Number.isInteger(attempt) || attempt < 1 || !Number.isInteger(score) || !grade) {
    return apiError(c, 400, "bad_request", "job_id, worker_id, positive integer attempt, integer score, and grade are required");
  }
  const res = await submitPullQualityResult(c.env, {
    job_id: jobId,
    worker_id: workerId,
    attempt,
    score,
    grade,
    summary,
    findings,
    meta: body.meta && typeof body.meta === "object" && !Array.isArray(body.meta) ? (body.meta as Record<string, unknown>) : {},
    judger_name: typeof body.judger_name === "string" ? body.judger_name : undefined,
    judger_version: typeof body.judger_version === "string" ? body.judger_version : undefined,
  });
  if (!res.applied) {
    const status = res.status === "stale" ? 409 : res.reason === "invalid_review" ? 400 : 409;
    return apiError(c, status, res.reason ?? "rejected", "Review submission rejected");
  }
  return c.json(res, 200, noStore);
});

api.post("/api/v1/runner/quality/report", async (c) => {
  const auth = await authenticateQualityRunner(c);
  if (!auth.ok) return auth.response;
  if (c.env.READ_ONLY_MAINTENANCE === "1") return apiError(c, 503, "maintenance", "Read-only maintenance");
  const body = (await jsonBody(c)) ?? {};
  const rawRepo = typeof body.repo === "string" ? body.repo.trim() : "";
  const parsedRepo = rawRepo ? refOfKey(rawRepo) : null;
  const track = body.track;
  const score = Number(body.score);
  if (!parsedRepo || !isPullTrack(track) || !Number.isInteger(score) || score < 0 || score > 100) {
    return apiError(c, 400, "bad_request", "repo, track (deep_ai | device_perf), and integer score (0-100) are required");
  }
  const revision = body.revision === undefined || body.revision === null ? undefined : Number(body.revision);
  const res = await submitDirectQualityReport(c.env, {
    repo: parsedRepo.key,
    track,
    score,
    grade: typeof body.grade === "string" ? body.grade : undefined,
    summary: typeof body.summary === "string" ? body.summary : "",
    findings: body.findings === undefined ? [] : body.findings,
    meta: body.meta && typeof body.meta === "object" && !Array.isArray(body.meta) ? (body.meta as Record<string, unknown>) : {},
    judger_name: typeof body.judger_name === "string" ? body.judger_name : undefined,
    judger_version: typeof body.judger_version === "string" ? body.judger_version : undefined,
    worker_id: typeof body.worker_id === "string" && body.worker_id.trim() ? body.worker_id : auth.actorId,
    tag: typeof body.tag === "string" ? body.tag : undefined,
    revision,
    file: typeof body.file === "string" ? body.file : undefined,
    sha256: typeof body.sha256 === "string" ? body.sha256 : undefined,
    target: typeof body.target === "string" ? body.target : undefined,
    tier: typeof body.tier === "string" ? body.tier : undefined,
    channel: body.channel === "stable" ? "stable" : body.channel === "dev" ? "dev" : undefined,
    dry_run: Boolean(body.dry_run),
  });
  if (!res.applied) {
    const status = res.status === "not_found" ? 404 : res.status === "stale" ? 409 : 400;
    return apiError(c, status, res.reason ?? "rejected", "Direct quality report rejected");
  }
  return c.json(res, 201, noStore);
});

function parseOptionalIntParam(raw: unknown): number | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "number") return Number.isInteger(raw) ? raw : "invalid";
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (!/^-?\d+$/.test(trimmed)) return "invalid";
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : "invalid";
  }
  return "invalid";
}

class BodyTooLargeError extends Error {
  constructor() {
    super("body_too_large");
  }
}

function cappedBodyStream(body: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array> {
  let total = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > maxBytes) {
          controller.error(new BodyTooLargeError());
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

async function readBodyBytesCapped(request: Request, maxBytes: number): Promise<Uint8Array | "too_large"> {
  const rawLength = request.headers.get("content-length");
  const contentLength = rawLength !== null && /^\d+$/.test(rawLength.trim()) ? Number(rawLength.trim()) : null;
  if (contentLength !== null && contentLength > maxBytes) return "too_large";
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  try {
    // When Content-Length is known, write directly into a single pre-allocated buffer (zero extra copy).
    if (contentLength !== null) {
      const out = new Uint8Array(contentLength);
      let offset = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        if (offset + value.byteLength > maxBytes) {
          await reader.cancel().catch(() => {});
          return "too_large";
        }
        if (offset + value.byteLength > out.byteLength) {
          // Body exceeded declared Content-Length: fall back to capped chunk growth.
          const grown = new Uint8Array(Math.min(maxBytes, Math.max(offset + value.byteLength, out.byteLength * 2)));
          grown.set(out.subarray(0, offset), 0);
          grown.set(value, offset);
          offset += value.byteLength;
          let buf = grown;
          for (;;) {
            const next = await reader.read();
            if (next.done) break;
            if (!next.value || next.value.byteLength === 0) continue;
            if (offset + next.value.byteLength > maxBytes) {
              await reader.cancel().catch(() => {});
              return "too_large";
            }
            if (offset + next.value.byteLength > buf.byteLength) {
              const resized = new Uint8Array(Math.min(maxBytes, Math.max(offset + next.value.byteLength, buf.byteLength * 2)));
              resized.set(buf.subarray(0, offset), 0);
              buf = resized;
            }
            buf.set(next.value, offset);
            offset += next.value.byteLength;
          }
          return offset === buf.byteLength ? buf : buf.subarray(0, offset);
        }
        out.set(value, offset);
        offset += value.byteLength;
      }
      return offset === out.byteLength ? out : out.subarray(0, offset);
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return "too_large";
      }
      chunks.push(value);
    }
    if (chunks.length === 1) return chunks[0]!;
    const out = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]!;
      out.set(chunk, offset);
      offset += chunk.byteLength;
      chunks[i] = new Uint8Array(0);
    }
    return out;
  } finally {
    reader.releaseLock();
  }
}

async function requireVideoWriter(
  c: C,
  fn: (writer: { repo: string; actor: string }) => Promise<Response>,
): Promise<Response> {
  c.header("cache-control", "no-store");
  if (c.env.READ_ONLY_MAINTENANCE === "1") return apiError(c, 503, "maintenance", "Read-only maintenance");
  const r = ref(c);
  if (!r) return apiError(c, 400, "bad_request", "Invalid gizlet address");
  const pool = pgWrite(c.env);
  const keyAuth = await authorizeVideoPersonalApiKey(pool, c.env, c.req.raw.headers);
  if (keyAuth.kind === "error") {
    return apiError(c, keyAuth.status, keyAuth.code, keyAuth.message);
  }
  if (keyAuth.kind === "staff") {
    return fn({ repo: r.key, actor: keyAuth.user.id });
  }
  const runnerSecret = c.env.QUALITY_RUNNER_TOKEN;
  const supplied = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
  if (runnerSecret && supplied && (await timingSafeTokensEqual(supplied, runnerSecret))) {
    return fn({ repo: r.key, actor: "runner" });
  }
  return hostedCall(c, "publish", async (caller) => {
    const u = userOf(caller);
    // Store preview videos are official-staff only (no self-serve user or developer uploads).
    if (u.via === "browser" || u.via === "desktop") {
      const staffRoles = await rolesOf(u.pool, u.user, c.env.BOOTSTRAP_ADMINS);
      if (staffRoles.includes("admin") || staffRoles.includes("curator")) {
        return fn({ repo: r.key, actor: u.user.id });
      }
    }
    throw new HostedProblem(403, "forbidden", "Only official staff (admin or curator) may manage store videos");
  });
}

api.get(`${GIZLET}/videos`, async (c) => {
  const r = await gizletOr404(c);
  if ("error" in r) return r.error;
  const videos = await listGizletVideos(c.env, r.gizlet.repo, undefined, publicStoreArt(r.gizlet));
  return c.json({ repo: r.gizlet.repo, video_url: videos[0]?.url ?? null, videos }, 200, noStore);
});

api.post(`${GIZLET}/videos`, (c) =>
  requireVideoWriter(c, async ({ repo, actor }) => {
    const ct = (c.req.header("content-type") ?? "").toLowerCase();
    let bytes: Uint8Array;
    let title: string | undefined;
    let tag: string | null | undefined;
    let source: string | undefined;
    let replace: string | null | undefined;
    let rawDuration: unknown;
    let rawWidth: unknown;
    let rawHeight: unknown;
    let rawSortOrder: unknown;

    if (ct.includes("multipart/form-data")) {
      const maxMultipartBytes = MAX_VIDEO_BYTES + 256 * 1024;
      const contentLength = Number(c.req.header("content-length") ?? "");
      if (Number.isFinite(contentLength) && contentLength > maxMultipartBytes) {
        return apiError(c, 413, "video_too_large", `Video exceeds the ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MiB limit`);
      }
      if (!c.req.raw.body) {
        return apiError(c, 400, "bad_request", "Invalid multipart form body");
      }
      let form: FormData;
      try {
        // Stream-cap multipart uploads before parsing so chunked requests without Content-Length cannot exceed Worker memory.
        const boundedReq = new Request(c.req.url, {
          method: "POST",
          headers: { "content-type": c.req.header("content-type") ?? "" },
          body: cappedBodyStream(c.req.raw.body, maxMultipartBytes),
        });
        form = await boundedReq.formData();
      } catch (err) {
        if (err instanceof BodyTooLargeError || (err instanceof Error && err.message === "body_too_large")) {
          return apiError(c, 413, "video_too_large", `Video exceeds the ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MiB limit`);
        }
        return apiError(c, 400, "bad_request", "Invalid multipart form body");
      }
      const entry = form.get("file") ?? form.get("video");
      if (!entry || typeof entry === "string") {
        return apiError(c, 400, "bad_request", "Provide a video file in the `file` or `video` form field");
      }
      if (entry.size > MAX_VIDEO_BYTES) {
        return apiError(c, 413, "video_too_large", `Video exceeds the ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MiB limit`);
      }
      bytes = new Uint8Array(await entry.arrayBuffer());
      const str = (key: string) => {
        const v = form.get(key);
        return typeof v === "string" ? v : undefined;
      };
      title = str("title");
      tag = str("tag");
      source = str("source");
      replace = str("replace");
      rawDuration = str("duration_ms");
      rawWidth = str("width");
      rawHeight = str("height");
      rawSortOrder = str("sort_order");
    } else {
      const read = await readBodyBytesCapped(c.req.raw, MAX_VIDEO_BYTES);
      if (read === "too_large") {
        return apiError(c, 413, "video_too_large", `Video exceeds the ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MiB limit`);
      }
      bytes = read;
      title = c.req.query("title");
      tag = c.req.query("tag");
      source = c.req.query("source");
      replace = c.req.query("replace");
      rawDuration = c.req.query("duration_ms");
      rawWidth = c.req.query("width");
      rawHeight = c.req.query("height");
      rawSortOrder = c.req.query("sort_order");
    }

    const durationMs = parseOptionalIntParam(rawDuration);
    const width = parseOptionalIntParam(rawWidth);
    const height = parseOptionalIntParam(rawHeight);
    const sortOrder = parseOptionalIntParam(rawSortOrder);
    if (durationMs === "invalid" || width === "invalid" || height === "invalid" || sortOrder === "invalid") {
      return apiError(c, 400, "bad_request", "duration_ms, width, height, and sort_order must be valid integers");
    }

    const res = await uploadGizletVideo(c.env, {
      repo,
      bytes,
      uploadedBy: actor,
      title,
      tag: tag ?? null,
      source,
      durationMs,
      width,
      height,
      sortOrder,
      replace: replace ?? null,
    });
    if (!res.ok) return apiError(c, res.status, res.code, res.message);
    return c.json({ video: res.video, video_url: res.video_url, videos: res.videos }, 201, noStore);
  }),
);

api.patch(`${GIZLET}/videos/:id`, (c) =>
  requireVideoWriter(c, async ({ repo }) => {
    const id = c.req.param("id");
    const body = (await jsonBody(c)) ?? {};
    const title = body.title === undefined ? undefined : typeof body.title === "string" ? body.title : null;
    const rawOrder = body.sort_order === undefined ? undefined : parseOptionalIntParam(body.sort_order);
    if (title === null || rawOrder === "invalid" || rawOrder === null) {
      return apiError(c, 400, "bad_request", "title must be a string and sort_order must be an integer");
    }
    const res = await updateGizletVideo(c.env, repo, id, { title, sortOrder: rawOrder });
    if (!res.ok) return apiError(c, res.status, res.code, res.message);
    return c.json({ video: res.video, video_url: res.video_url, videos: res.videos }, 200, noStore);
  }),
);

api.delete(`${GIZLET}/videos/:id`, (c) =>
  requireVideoWriter(c, async ({ repo }) => {
    const id = c.req.param("id");
    const res = await deleteGizletVideo(c.env, repo, id);
    if (!res.ok) return apiError(c, res.status, res.code, res.message);
    return c.json({ deleted: res.deleted, video_url: res.video_url, videos: res.videos }, 200, noStore);
  }),
);

api.get(`${GIZLET}/review`, async (c) => {
  const r = ref(c);
  const data = r && await getQualityReport(c.env, r.key);
  return data ? c.json(data, 200, noStore) : apiError(c, 404, "not_found", "No public report");
});

api.get(`${GIZLET}/review.svg`, async (c) => {
  const r = ref(c);
  const { file, tag, revision } = c.req.query();
  const data = r && await getQualityReport(c.env, r.key);
  const pkg = data?.packages.find(p => (!file || p.file === file) && (!tag || p.tag === tag) && (!revision || String(p.revision) === revision));
  if (!pkg) return apiError(c, 404, "not_found", "No public report");
  return new Response(qualityBadge(pkg), { headers: {
    ...noStore, "content-type": "image/svg+xml; charset=utf-8", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  }});
});

api.get(`${GIZLET}/releases/:tag/review`, async (c) => {
  const r = ref(c);
  const data = r && await getQualityReport(c.env, r.key);
  const tag = c.req.param("tag");
  const { target, tier, file } = c.req.query();
  const packages = data?.packages.filter(p => p.tag === tag && (!target || target === p.target) && (!tier || tier === p.tier) && (!file || file === p.file));
  return packages?.length ? c.json({ ...data, tag, packages }, 200, noStore) : apiError(c, 404, "not_found", "No public report");
});

api.get(GIZLET, async (c) => {
  const r = await gizletOr404(c);
  if ("error" in r) return r.error;
  const detail = await gizletDetail(c.env, r.gizlet);
  const { developer } = await resolveGizletCreator(c.env, r.gizlet, detail.links, c.executionCtx);
  return c.json({ ...detail, developer, visibility_reason: shownReason(r.gizlet) });
});

/** A page of the gizlet's comments, newest first, each with its replies. */
api.get(`${GIZLET}/comments`, async (c) => {
  const r = await gizletOr404(c);
  if ("error" in r) return r.error;
  if (isWebHidden(r.gizlet.visibility)) return webHiddenError(c, r.gizlet);
  const cursor = Number.parseInt(c.req.query("cursor") ?? "", 10);
  const page = await listComments(c.env, r.gizlet.repo, Number.isSafeInteger(cursor) && cursor > 0 ? cursor : null);
  return c.json({ repo: r.gizlet.repo, count: r.gizlet.comment_count, ...page }, 200, { "cache-control": "no-store" });
});

/** A developer, as GitHub describes them (plus linked Gizlet socials), and their gizlets that have a page. */
api.get("/api/v1/developers/github.com/:owner", async (c) => {
  const owner = c.req.param("owner");
  const rows = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner) ? await listGizlets(c.env, { owner, host: "github.com", scope: "developer", sort: "likes", limit: 100, offset: 0 }) : [];
  if (!rows.length) return apiError(c, 404, "not_found", `${owner} has no gizlets`);
  const developer = await resolveGithubDeveloper(c.env, rows[0]!.owner, c.executionCtx);
  return c.json({ developer, gizlets: rows.map((g) => summary(c.env, g)) });
});

/**
 * The gizlet's public history of the last 30 days (src/fame.ts): downloads counted by day; likes,
 * comments, ratings, listings and awesome marks with who did them as they showed themselves. No
 * account ids, devices or stars, and nothing taken back.
 */
api.get(`${GIZLET}/history`, async (c) => {
  const r = await gizletOr404(c);
  if ("error" in r) return r.error;
  if (isWebHidden(r.gizlet.visibility)) return webHiddenError(c, r.gizlet);
  return c.json(await gizletHistory(c.env, r.gizlet.repo), 200, { "cache-control": "public, max-age=60" });
});

/** The seasons of Fame, oldest first, with each one's tier thresholds. */
api.get("/api/v1/seasons", async (c) => {
  const now = Date.now();
  return c.json({ seasons: (await listSeasons(c.env)).map((s) => seasonJson(s, now)), tiers: TIERS.map((t) => t.key) }, 200, { "cache-control": "public, max-age=60" });
});

/** A card's season from `?season=`: null for the current one, undefined when it is not a number. */
function seasonParam(c: C): number | null | undefined {
  const s = c.req.query("season");
  if (s === undefined || s === "") return null;
  return /^\d{1,4}$/.test(s) ? Number(s) : undefined;
}

const cardJson = (env: Env, card: NonNullable<Awaited<ReturnType<typeof cardData>>>) => cardWithUrls(env.SITE_ORIGIN, card);

/** A handle's public card for a season (the current one by default). A handle that changed leads to the new one. */
api.get("/api/v1/users/:handle/card", async (c) => {
  const season = seasonParam(c);
  if (season === undefined) return apiError(c, 400, "bad_request", "season must be a season number");
  return withAuth(c, async ({ pool }) => {
    const found = await findHandle(c.env, pool, c.req.param("handle"));
    if (!found) return apiError(c, 404, "not_found", "no one has this handle");
    if ("moved" in found) {
      const q = new URL(c.req.url).search;
      return c.redirect(`/api/v1/users/${encodeURIComponent(found.moved)}/card${q}`, 302);
    }
    const user = found.user;
    const card = await cardData(c.env, { ...user, handle: user.handle! }, season);
    if (!card) return apiError(c, 404, "not_found", "no such season yet");
    return c.json(cardJson(c.env, card), 200, { "cache-control": card.current ? "public, max-age=60" : "public, max-age=3600" });
  });
});

/** The signed-in account's Fame this season (or `?season=`), its tier and its card. */
api.get("/api/v1/me/fame", (c) =>
  signedIn(c, async (u, pool) => {
    const season = seasonParam(c);
    if (season === undefined) return apiError(c, 400, "bad_request", "season must be a season number");
    const handle = await ensureHandle(c.env, pool, { id: u.id, githubLogin: u.githubLogin ?? null, handle: u.handle ?? null });
    const user = await userById(pool, u.id);
    if (!user) return apiError(c, 401, "unauthorized", "sign in first");
    const card = await cardData(c.env, { ...user, handle }, season);
    if (!card) return apiError(c, 404, "not_found", "no such season yet");
    const seasons = await listSeasons(c.env);
    const row = seasons.find((s) => s.number === card.season)!;
    return c.json({ handle, season: seasonJson(row), card: cardJson(c.env, card) }, 200, noStore);
  }),
);

/** The signed-in account's history of the last 30 days, newest first, each with how it was judged. */
api.get("/api/v1/me/fame/history", (c) =>
  signedIn(c, async (u) => {
    const cursor = Number.parseInt(c.req.query("cursor") ?? "", 10);
    return c.json(await accountHistory(c.env, u.id, Number.isSafeInteger(cursor) && cursor > 0 ? cursor : null), 200, noStore);
  }),
);

const HANDLE_PROBLEMS: Record<HandleProblem, [400 | 409, string]> = {
  format: [400, "a handle is letters, digits and single hyphens, at most 39, not starting or ending with a hyphen"],
  reserved: [400, "this word is reserved"],
  taken: [409, "someone has this handle"],
  protected: [409, "this is the GitHub login of a developer on Gizlet; only the account linked to it can use it"],
  too_soon: [409, "a handle can change once every 30 days"],
};

/** Set or change the signed-in account's handle. Body: {"handle": "..."}. */
api.put("/api/v1/me/handle", (c) =>
  signedIn(c, async (u, pool) => {
    if (notJson(c)) return apiError(c, 400, "bad_request", "send application/json");
    const b = await c.req.json<{ handle?: unknown }>().catch(() => null);
    if (typeof b?.handle !== "string") return apiError(c, 400, "bad_request", 'body must be {"handle": "..."}');
    const user = await userById(pool, u.id);
    if (!user) return apiError(c, 401, "unauthorized", "sign in first");
    const res = await setHandle(c.env, pool, user, b.handle);
    if ("problem" in res) {
      const [status, message] = HANDLE_PROBLEMS[res.problem];
      return apiError(c, status, res.problem === "too_soon" ? "too_soon" : `handle_${res.problem}`, message, res.retry_at ? { retry_at: res.retry_at } : {});
    }
    return c.json({ handle: res.handle, page_url: cardUrl(c.env.SITE_ORIGIN, res.handle, {}), verified: githubVerified({ handle: res.handle, githubLogin: user.githubLogin }) }, 200, noStore);
  }),
);

api.get(`${GIZLET}/releases`, async (c) => {
  const r = await gizletOr404(c);
  if ("error" in r) return r.error;
  return c.json({ releases: await listReleases(c.env, r.gizlet.repo) });
});

/** Release status for publishers: no cache, and never indexes. */
api.get(`${GIZLET}/releases/:tag`, async (c) => {
  const r = ref(c);
  if (!r) return apiError(c, 400, "bad_request", "not a GitHub repository");
  const tag = c.req.param("tag");
  const db = pgWrite(c.env);
  const rawRel = await queryOne<Record<string, unknown>>(db, "SELECT * FROM releases WHERE repo = $1 AND tag = $2", [r.key, tag]);
  if (!rawRel) return apiError(c, 404, "not_found", `${r.key} has no indexed release ${tag}`);
  const rel = normalizeReleaseRow(rawRel);
  const [rawPkgs, assets, g] = await Promise.all([
    queryAll<Record<string, unknown>>(db, "SELECT * FROM packages WHERE repo = $1 AND tag = $2 AND revision = $3", [r.key, tag, rel.revision]),
    getReleaseAssets(c.env, r.key, tag, rel.revision),
    getGizlet(c.env, r.key),
  ]);
  return c.json({
    ...releaseJson(c.env, rel, rawPkgs.map(normalizePackageRow), assets),
    visibility: g ? shownVisibility(g) : null,
    visibility_reason: g ? shownReason(g) : null,
  }, 200, noStore);
});

/**
 * The package to install: on `?channel=stable` (the default) the newest stable release's, on `dev`
 * the highest release's by SemVer. A channel with no release is answered like a gizlet with none.
 */
api.get(`${GIZLET}/install`, async (c) => {
  const target = c.req.query("target") ?? "";
  const tier = (c.req.query("tier") ?? "lite") as Tier;
  if (!TARGET.test(target)) return apiError(c, 400, "bad_request", "target must be a target triple such as aarch64-unknown-linux-gnu");
  if (tier !== "lite" && tier !== "full") return apiError(c, 400, "bad_request", "tier must be lite or full");
  const asked = channelQuery(c);
  if (asked instanceof Response) return asked;
  const channel = asked ?? "stable";
  const r = await gizletOr404(c);
  if ("error" in r) return r.error;
  // A device pins what it installs to GitHub's id for the repository: learn it now if the gizlet
  // was indexed from the public web, which has none. Its releases were not read as that
  // repository's, so the newest is indexed and mirrored again under the id, checked as it is.
  const shown = r.gizlet.latest_tag;
  if (r.gizlet.repository_id == null && shown) {
    const ref = { owner: r.gizlet.owner, name: r.gizlet.name_repo, key: r.gizlet.repo };
    const id = await repositoryIdAt(c.env, ref).catch(() => undefined);
    if (typeof id === "number") {
      r.gizlet = await adoptRepositoryId(c.env, r.gizlet, id);
      await indexRelease(c.env, ref, shown, { repositoryId: id }).catch((e: unknown) => console.error("re-index under the repository id failed", ref.key, e));
    }
  }
  const pkg = await pickInstallRecovering(c.env, r.gizlet, target, tier, channel);
  if (!pkg) {
    const on = await channelState(c.env, r.gizlet.repo, channel);
    if (on.pending) return apiError(c, 409, "not_ready", `${r.gizlet.name} is still being checked; try again in a minute`);
    if (!on.ready) return apiError(c, 404, "not_found", `${r.gizlet.repo} has no ${channel === "stable" ? "stable release yet" : "release that passed its checks"}`);
    return apiError(c, 404, "no_compatible_package", `${r.gizlet.name} has no package for ${target} (${tier})`);
  }
  const maxSplit = parseSplitQuery(c.req.query("split"));
  const pkgSplit = pkg.split ?? 0;
  if (pkgSplit > maxSplit) {
    return apiError(
      c,
      409,
      "launcher_upgrade_required",
      pkgSplit >= 2
        ? `${r.gizlet.name} requires Gizlet Schema 5 asset slot support; upgrade Gizlet Launcher to install it`
        : `${r.gizlet.name} uses shared asset packages (.gzla); upgrade Gizlet Launcher to install it`,
    );
  }
  const spec = pkg.spec_json ? storedSpec(pkg.spec_json, r.gizlet.repo) : null;
  const pkgSpec = packageSpecOf(pkg.spec_json, r.gizlet.repo, pkg.file, pkg.target, pkg.tier);
  const [closure, releaseAssets] = await Promise.all([
    resolvePackageRuntimes(c.env, r.gizlet.repo, pkgSpec, target, tier, channel),
    pkgSplit >= 1 ? getReleaseAssets(c.env, r.gizlet.repo, pkg.tag, pkg.revision) : Promise.resolve([]),
  ]);
  if ("problem" in closure) return apiError(c, closure.problem.status, closure.problem.code, closure.problem.message);
  const category = pkg.kind === "app" ? rowClassification(r.gizlet).category : null;
  const tags = installTags(r.gizlet, pkg.kind, spec);
  // The picked release's id and name: an older release can be the newest one for this target.
  return c.json(
    {
      repo: r.gizlet.repo,
      repository_id: pkg.repository_id,
      id: pkg.app_id,
      name: r.gizlet.name,
      kind: pkg.kind,
      category,
      tags,
      ...(pkg.kind === "app" ? { platform: spec?.platform ?? r.gizlet.platform ?? "native" } : {}),
      version: pkg.version,
      tag: pkg.tag,
      package: packageJson(c.env, pkg, pkgSpec, releaseAssets),
      runtimes: closure.runtimes,
    },
    200,
    { "cache-control": "no-store" },
  );
});

const MAX_UPDATES = 200;

/**
 * What a device's installed gizlets can update to, in one request. Each entry names the
 * repository the device installed it from and, when the install answer gave one, GitHub's
 * `repository_id` for it. Only that repository updates it (`repository_changed` once its path
 * holds another one), and only with a package whose id is the installed one: another repository
 * claiming the same id, or the repository moving to another id, never replaces an app and
 * reaches its saves. Each `status` is `update` (with the package and the `repository_id` to keep),
 * `current`, `not_found`, `blocked`, `unverified` (installed without a `repository_id`: install it
 * again to update it), `repository_changed`, `no_package` (nothing for this target
 * and tier any more) or `id_changed`. Stale gizlets are refreshed in the background, as views
 * refresh them.
 *
 * An entry may name its `channel`. Without one it is answered from the stable channel, as before
 * channels. With one, a newer release of the channel is an `update`; on `stable`, an installed
 * development release is replaced by the stable release even when that is older (`downgrade:
 * true`), and kept (`current`) while the gizlet has no stable release.
 *
 * An installed release older than the gizlet's lowest release that runs without root
 * (src/no-root.ts) gets that version as `min_unprivileged`, whatever its status: Gizlet OS, which
 * runs apps and services as their own users, marks it "Needs update".
 */
api.post("/api/v1/updates", async (c) => {
  const body = await c.req.json<{ target?: unknown; tier?: unknown; split?: unknown; installed?: unknown }>().catch(() => null);
  const target = body?.target;
  const tier = body?.tier ?? "lite";
  const maxSplit = parseSplitBody(body?.split);
  if (typeof target !== "string" || !TARGET.test(target)) return apiError(c, 400, "bad_request", "target must be a target triple such as aarch64-unknown-linux-gnu");
  if (tier !== "lite" && tier !== "full") return apiError(c, 400, "bad_request", "tier must be lite or full");
  if (!Array.isArray(body?.installed) || body.installed.length > MAX_UPDATES) return apiError(c, 400, "bad_request", `installed must be a list of at most ${MAX_UPDATES} {repo, id, version}`);
  const installed: InstalledCheckItem[] = [];
  for (const one of body.installed as unknown[]) {
    const { repo, repository_id = null, id, version, channel = null } = (one ?? {}) as Record<string, unknown>;
    if (typeof repo !== "string" || typeof id !== "string" || typeof version !== "string" || !id || !version) {
      return apiError(c, 400, "bad_request", "each installed gizlet needs repo, id and version");
    }
    if (repository_id !== null && !Number.isSafeInteger(repository_id)) return apiError(c, 400, "bad_request", "repository_id must be GitHub's repository id");
    if (channel !== null && !CHANNELS.includes(channel as Channel)) return apiError(c, 400, "bad_request", `channel must be ${CHANNELS.join(" or ")}`);
    installed.push({ repo, repository_id: repository_id as number | null, id, version, channel: channel as Channel | null });
  }
  const gizlets = await checkInstalledUpdates(c.env, {
    target,
    tier,
    maxSplit,
    installed,
    hosts: siteHosts(c.env),
    onKnownGizlet: (g, r) => scheduleRefreshIfStale(c.env, g, r, c.executionCtx),
  });
  return c.json({ gizlets }, 200, { "cache-control": "no-store" });
});

/**
 * Per-platform local-asset rule counts and latest revisions for on-demand sharded rule sync.
 * Clients compare each platform's `latest_rev` against their local shard and fetch only stale
 * platforms via `GET /api/v1/asset-rules?platform=<p>&since=<rev>&generic=1`.
 */
api.get("/api/v1/asset-rules/summary", async (c) => {
  const data = await listAssetRuleSummary(c.env);
  const body = JSON.stringify(data);
  const etag = `W/"${createHash("sha256").update(body).digest("base64url")}"`;
  const cacheControl = "public, max-age=30";
  c.header("etag", etag);
  c.header("cache-control", cacheControl);
  if (c.req.header("if-none-match")?.split(",").some((value) => [etag, etag.slice(2), "*"].includes(value.trim()))) {
    return c.body(null, 304);
  }
  return c.body(body, 200, { "content-type": "application/json; charset=UTF-8" });
});

/**
 * Incremental revision-based local-asset detection rules (`?since=<rev>&limit=500&platform=&generic=`).
 * Clients track `epoch` and monotonic `rev`, applying `upserts` + `deletes` locally so syncing
 * newly published or removed gizlets transfers only changed entries. Generic platform descriptor
 * rules are omitted unless `generic=1` (or `generic=true`) is passed.
 */
api.get("/api/v1/asset-rules", async (c) => {
  const sinceRaw = c.req.query("since");
  const limitRaw = c.req.query("limit");
  const platformRaw = c.req.query("platform")?.trim().toLowerCase() || null;
  const genericRaw = c.req.query("generic");

  let since = 0;
  if (sinceRaw !== undefined && sinceRaw !== "") {
    if (!/^\d+$/.test(sinceRaw)) return apiError(c, 400, "bad_request", "since must be a non-negative integer");
    since = Number(sinceRaw);
    if (!Number.isSafeInteger(since) || since < 0) return apiError(c, 400, "bad_request", "since out of range");
  }

  let limit = 500;
  if (limitRaw !== undefined && limitRaw !== "") {
    if (!/^\d+$/.test(limitRaw)) return apiError(c, 400, "bad_request", "limit must be a positive integer");
    limit = Number(limitRaw);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
      return apiError(c, 400, "bad_request", "limit must be between 1 and 1000");
    }
  }

  let includeGeneric = false;
  if (genericRaw !== undefined && genericRaw !== "") {
    if (genericRaw === "1" || genericRaw === "true") includeGeneric = true;
    else if (genericRaw === "0" || genericRaw === "false") includeGeneric = false;
    else return apiError(c, 400, "bad_request", "generic must be 0, 1, true, or false");
  }

  if (platformRaw) {
    const allowedPlatforms = await getPlatformIds(c.env, { includeDisabled: true });
    if (!allowedPlatforms.has(platformRaw)) {
      return apiError(c, 400, "bad_request", `platform must be one of ${[...allowedPlatforms].join(", ")}`);
    }
  }

  const page = await listAssetRuleDiff(c.env, { since, limit, platform: platformRaw, includeGeneric });
  const body = JSON.stringify(page);
  const etag = `W/"${createHash("sha256").update(body).digest("base64url")}"`;
  const cacheControl = "public, max-age=30";
  c.header("etag", etag);
  c.header("cache-control", cacheControl);
  if (c.req.header("if-none-match")?.split(",").some((value) => [etag, etag.slice(2), "*"].includes(value.trim()))) {
    return c.body(null, 304);
  }
  return c.body(body, 200, { "content-type": "application/json; charset=UTF-8" });
});

/** The hosts short links are on: the site's, and its mirrors' (SITE_DOMAINS). */
export const siteHosts = (env: Env) => [new URL(env.SITE_ORIGIN).host.toLowerCase(), ...siteDomains(env)];

/** Any way of writing a repository, or a short link to a gizlet (gizlet.io/<id>). */
api.get("/api/v1/resolve", async (c) => {
  const url = c.req.query("url") ?? "";
  let r = parseRepoAddress(url, siteHosts(c.env));
  const short = r ? null : shortLinkIn(url, siteHosts(c.env));
  let found: Awaited<ReturnType<typeof resolveLink>> = null;
  if (short) {
    found = await resolveLink(c.env, short);
    if (!found) return apiError(c, 404, "not_found", `${short} leads nowhere`);
    r = { owner: found.gizlet.owner, name: found.gizlet.name_repo, key: found.gizlet.repo };
  }
  if (!r) return apiError(c, 400, "bad_request", `${JSON.stringify(url.slice(0, 200))} is not a GitHub repository address`);
  return c.json({
    repo: r.key,
    owner: r.owner,
    name: r.name,
    api_url: `${c.env.SITE_ORIGIN}/api/v1/gizlets/${r.key}`,
    share_url: found && isWebHidden(found.gizlet.visibility) ? null : `${c.env.SITE_ORIGIN}${pagePath(r.key)}`,
    github_url: isHostedKey(r.key) ? null : `https://github.com/${r.owner}/${r.name}`,
    ...(short ? { short_link: short } : {}),
  });
});

api.get("/api/v1/handhelds/catalog", (c) =>
  c.json(
    {
      handhelds: handheldCatalog(),
      soc_groups: SOC_GROUPS.map(({ id, label, osDeck }) => ({ id, label, os_deck: osDeck })),
    },
    200,
    { "cache-control": "public, max-age=300" },
  ),
);

api.get("/api/v1/handhelds", async (c) => {
  const requested = c.req.query("status");
  const view = deviceView(requested);
  if (requested !== undefined && !view) return apiError(c, 400, "bad_request", "status must be released, developing, voting or unpicked");
  const requestedSoc = c.req.query("soc");
  const soc = parseSocGroup(requestedSoc);
  if (requestedSoc !== undefined && requestedSoc !== "" && !soc) {
    return apiError(c, 400, "bad_request", `soc must be one of ${SOC_GROUPS.map((g) => g.id).join(", ")}`);
  }
  const [counts, ports] = await Promise.all([wantCounts(c.env), portProgress(c.env)]);
  const q = c.req.query("q");
  const listing = listHandhelds(view ?? "tracked", { q, page: c.req.query("page"), soc }, counts, ports);
  const releasedUnscoped = view === "released" ? listHandhelds("released", { q }, counts, ports).rows : null;
  const releases = needsOsReleases(releasedUnscoped ?? listing.rows)
    ? await availableOsReleases(c.env.BUCKET, c.env.DL_ORIGIN)
    : null;
  const handhelds = listing.rows.flatMap((entry) => {
    const download_url = handheldImage(entry, releases);
    if (view === "released" && !download_url) return [];
    const handheld = handheldJson(entry, counts.get(entry.id) ?? 0, ports);
    return [{
      ...handheld,
      progress: handheld.status,
      estimated_release_date: handheld.status === "developing" ? ports.get(entry.id)?.estimated_release_date ?? null : null,
      can_vote: handheld.status !== "released",
      download_url,
    }];
  });
  const socGroups =
    releasedUnscoped !== null
      ? (() => {
          const bySoc = new Map<string, number>();
          for (const entry of releasedUnscoped) {
            if (!handheldImage(entry, releases)) continue;
            const g = handheldJson(entry, 0, ports).soc_group;
            bySoc.set(g, (bySoc.get(g) ?? 0) + 1);
          }
          return SOC_GROUPS.flatMap(({ id, label, osDeck }) => {
            const count = bySoc.get(id) ?? 0;
            return count > 0 || id === soc ? [{ id, label, os_deck: osDeck, count }] : [];
          });
        })()
      : listing.socGroups.map(({ id, label, osDeck, count }) => ({ id, label, os_deck: osDeck, count }));
  return c.json({
    handhelds,
    soc: soc ?? null,
    soc_groups: socGroups,
    page: listing.page,
    pages: listing.pages,
    total: view === "released" ? handhelds.length : listing.total,
  });
});

api.post("/api/v1/publish", async (c) => {
  const token = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  if (!token) return apiError(c, 401, "unauthorized", "send a GitHub Actions OIDC token: Authorization: Bearer <token>");
  let claims;
  try {
    claims = await verifyActionsToken(c.env, token);
  } catch (e) {
    if (e instanceof AuthError) return apiError(c, 401, "unauthorized", e.message);
    throw e;
  }
  const body = await c.req.json<{ tag?: unknown }>().catch(() => ({}) as { tag?: unknown });
  const fromRef = claims.ref.startsWith("refs/tags/") ? claims.ref.slice(10) : undefined;
  const tag = typeof body.tag === "string" && body.tag ? body.tag : fromRef;
  if (!tag || !TAG.test(tag)) return apiError(c, 400, "bad_request", 'body must be {"tag": "v<version>"}');
  const [owner, name] = claims.repository.split("/") as [string, string];
  const r = repoRef(owner, name);
  if (!r) return apiError(c, 400, "bad_request", `unsupported repository ${claims.repository}`);
  const g = await getGizlet(c.env, r.key);
  try {
    await assertIndexingAllowed(c.env, { repo: r.key, owner }, { existing: g });
  } catch (e) {
    if (e instanceof RepeatInfringerError) return apiError(c, 403, "repeat_infringer", e.message);
    if (e instanceof RemovedReleaseError) return apiError(c, 403, e.visibility, e.message);
    throw e;
  }
  if (!g && await isDeletedGizlet(c.env, r.key)) return apiError(c, 404, "not_found", "gizlet was deleted");
  // A private repository is read through the GitHub App, which must be installed on it.
  const src = await reader(c.env, r);
  const isPrivate = !!claims.repository_visibility && claims.repository_visibility !== "public";
  if (isPrivate && src.via !== "app") {
    return apiError(c, 403, "app_not_installed", `${claims.repository} is private: install the ${c.env.GITHUB_APP_SLUG} GitHub App on it so Gizlet can read its releases`, {
      install_url: `https://github.com/apps/${c.env.GITHUB_APP_SLUG}/installations/new`,
    });
  }
  let rel;
  try {
    const info = src.via === "app" ? await src.info() : null;
    rel = await indexRelease(c.env, r, tag, {
      repositoryId: Number(claims.repository_id),
      display: { owner, name },
      force: true,
      validateDependencies: true,
      reader: src,
      info: info ?? { id: Number(claims.repository_id), owner, name, private: isPrivate },
    });
  } catch (e) {
    if (e instanceof NotFound) return apiError(c, 404, "not_found", e.message);
    if (e instanceof RepeatInfringerError) return apiError(c, 403, "repeat_infringer", e.message);
    if (e instanceof RemovedReleaseError) return apiError(c, 403, e.visibility, e.message);
    if (e instanceof IndexError) return apiError(c, 422, "invalid_index", e.message);
    throw e;
  }
  return c.json(
    {
      repo: r.key,
      tag,
      status: rel.status,
      status_url: `${c.env.SITE_ORIGIN}/api/v1/gizlets/${r.key}/releases/${encodeURIComponent(tag)}`,
      share_url: `${c.env.SITE_ORIGIN}/${r.key}`,
    },
    202,
  );
});

// --- Hosted gizlets (src/hosted.ts, docs/hosted-publish.md) --------------------------------------

/** Who calls the hosted API: an account, through one of its credentials, or a bound repository's GitHub Actions. */
type HostedCaller =
  | { kind: "user"; user: MeUser; pool: AuthPool; via: "browser" | "desktop" | "publish" | "key"; source: Source }
  | { kind: "actions"; claims: ActionsClaims };

const looksLikeJwt = (token: string) => !token.startsWith("gzk_") && /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(token);

/**
 * Run `fn` for a caller allowed to `manage` (bind a repository, delete: the site's session or a
 * Launcher's), `publish` (also agents' publish-only device tokens and keys with the publish scope)
 * or `upload` (also the bound repository's GitHub Actions). Refusals are `{"error": ...}` answers.
 */
async function hostedCall(c: C, allow: "manage" | "publish" | "upload", fn: (caller: HostedCaller) => Promise<Response>): Promise<Response> {
  c.header("cache-control", "no-store");
  const told = c.req.header("x-gizlet-client");
  const asked = SOURCES.includes(told as Source) && told !== "github-actions" && told !== "api-key" ? (told as Source) : null;
  try {
    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (bearer && looksLikeJwt(bearer)) {
      if (allow !== "upload") throw new HostedProblem(403, "scope", "GitHub Actions can only upload development builds; publish stable releases from the publish console");
      let claims: ActionsClaims;
      try {
        claims = await verifyActionsToken(c.env, bearer);
      } catch (e) {
        if (e instanceof AuthError) return apiError(c, 401, "unauthorized", e.message);
        throw e;
      }
      return await fn({ kind: "actions", claims });
    }
    return await withAuth(c, async ({ auth, pool }) => {
      const key = personalBearer(c.req.raw.headers);
      if (key !== null) {
        const found = await apiKeyAccount(pool, key);
        if (!found) return apiError(c, 401, "unauthorized", "Invalid Gizlet key.");
        if (!found.scopes.includes("publish")) throw new HostedProblem(403, "scope", "this API key cannot publish; create one with the publish scope in Account → Security");
        if (allow === "manage") throw new HostedProblem(403, "browser_required", "use the publish console on gizlet.io or in the Launcher for this");
        return fn({ kind: "user", user: found.user, pool, via: "key", source: "api-key" });
      }
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (!session) return apiError(c, 401, "unauthorized", "sign in first");
      const s = session.session as MeSession & { updatedAt?: Date | string };
      const user = session.user as MeUser;
      if (!s.clientId) {
        // The site's session: changes come from the site's own pages only.
        if (c.req.method !== "GET" && c.req.method !== "HEAD") {
          const origin = c.req.header("origin");
          if (origin !== linkOrigin(c.env, c.req.raw) && origin !== c.env.SITE_ORIGIN) return apiError(c, 403, "invalid_origin", "Use this site's publish console.");
        }
        return fn({ kind: "user", user, pool, via: "browser", source: "web" });
      }
      if (s.clientId === "gizlet-desktop") return fn({ kind: "user", user, pool, via: "desktop", source: asked === "windows" ? "windows" : "macos" });
      if (s.clientId === PUBLISH_CLIENT) {
        if (Date.now() - new Date(s.updatedAt ?? 0).valueOf() > PUBLISH_IDLE_MS) {
          await pool.query("DELETE FROM session WHERE id = $1", [s.id]);
          return apiError(c, 401, "unauthorized", "This authorization went unused for 90 days and has ended; sign in again.");
        }
        if (allow === "manage") throw new HostedProblem(403, "browser_required", "use the publish console on gizlet.io or in the Launcher for this");
        await pool.query(`UPDATE session SET "updatedAt" = now() WHERE id = $1 AND "updatedAt" < now() - interval '1 day'`, [s.id]).catch(() => {});
        return fn({ kind: "user", user, pool, via: "publish", source: "script" });
      }
      throw new HostedProblem(403, "scope", "this sign-in cannot publish gizlets");
    });
  } catch (e) {
    if (e instanceof HostedProblem) return apiError(c, e.status, e.code, e.message, e.extra);
    throw e;
  }
}

const userOf = (caller: HostedCaller) => {
  if (caller.kind !== "user") throw new HostedProblem(403, "scope", "GitHub Actions can only upload development builds");
  return caller;
};

/** The hosted gizlet the route names, for this caller: its owner, or the GitHub Actions of the repository bound to it. */
async function hostedFor(c: C, caller: HostedCaller, { freshBranch = false } = {}): Promise<HostedRow> {
  if (caller.kind === "user") return ownHosted(c.env, ref(c), caller.user.id);
  const r = ref(c);
  const row = r ? await getHosted(c.env, r.key) : null;
  if (!row) throw new HostedProblem(404, "not_found", "no such hosted gizlet");
  await actionsMayUpload(c.env, row, caller.claims, { fresh: freshBranch });
  return row;
}

/** The GitHub gizlet the route names, when this user has admin/maintain permission on its repo now. */
async function managedGithubForUpload(c: C, caller: Extract<HostedCaller, { kind: "user" }>): Promise<GizletRow> {
  const r = ref(c);
  if (!r || isHostedKey(r.key)) throw new HostedProblem(400, "bad_request", "not a GitHub repository");
  const g = await getGizlet(c.env, r.key);
  if (!g) throw new HostedProblem(404, "not_found", `${r.key} is not a gizlet`);
  if (isBlocked(g.visibility)) {
    throw new HostedProblem(403, "blocked", `${g.repo} is blocked: ${g.visibility_reason ?? "removed by Gizlet"}`);
  }
  const account = caller.user.githubLogin ? await githubAccount(caller.pool, caller.user.id) : null;
  if (!account) throw new HostedProblem(403, "github_not_linked", "link GitHub first");
  const repo = { owner: g.owner, name: g.name_repo, key: g.repo };
  let id: number | null;
  try {
    id = await canManage(c.env, account.token, repo, g.repository_id ?? null);
    if (id === null && Boolean(g.private)) {
      const me = await githubUser(c.env, account.token);
      if (String(me.id) === account.githubId) id = await appCanManage(c.env, repo, me.login, g.repository_id ?? null);
    }
  } catch (e) {
    if (e instanceof UserTokenRejected) throw new HostedProblem(403, "github_relink", "GitHub no longer accepts the linked account; link GitHub again");
    if (e instanceof UpstreamError) throw new HostedProblem(502, "upstream_error", e.message);
    throw e;
  }
  if (id === null) throw new HostedProblem(403, "forbidden", `only admins and maintainers of ${g.owner}/${g.name_repo} can manage builds`);
  return adoptRepositoryId(c.env, g, id);
}

const HOSTED = "/api/v1/gizlets/:host{gizlet\\.io}/:owner/:repo";

/** What a gizlet.toml says, so a client needs no TOML parser. No credential needed. */
api.post("/api/v1/hosted/inspect", async (c) => {
  const body = await jsonBody(c);
  try {
    return c.json(await inspect(c.env, body?.gizlet_toml), 200, noStore);
  } catch (e) {
    if (e instanceof HostedProblem) return apiError(c, e.status, e.code, e.message, e.extra);
    throw e;
  }
});

api.get("/api/v1/hosted", (c) => hostedCall(c, "publish", async (caller) => c.json(await listHosted(c.env, userOf(caller).user.id), 200, noStore)));

api.post("/api/v1/hosted", (c) =>
  hostedCall(c, "publish", async (caller) => {
    const { user, pool, via } = userOf(caller);
    const [handle, roles] = await Promise.all([
      ensureHandle(c.env, pool, { id: user.id, githubLogin: user.githubLogin ?? null, handle: user.handle ?? null }),
      rolesOf(pool, { id: user.id, email: user.email, emailVerified: user.emailVerified }, c.env.BOOTSTRAP_ADMINS),
    ]);
    if (!handle) throw new HostedProblem(403, "handle_required", "choose a handle in your account first: it is the first part of your gizlets' addresses");
    const row = await createHosted(c.env, user, handle, await jsonBody(c), {
      pool,
      allowBindGithub: via === "browser" || via === "desktop",
      maxHosted: roles.includes("admin") ? MAX_HOSTED_ADMIN : MAX_HOSTED,
    });
    return c.json(await hostedState(c.env, row), 201, noStore);
  }),
);

function parseBuildParam(raw: string): number {
  const parsed = /^\d{1,15}$/.test(raw) ? Number(raw) : -1;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : -1;
}

async function handleManageState(c: C, caller: HostedCaller) {
  const u = userOf(caller);
  const r = ref(c);
  if (!r) throw new HostedProblem(400, "bad_request", "invalid gizlet address");
  if (isHostedKey(r.key)) return c.json(await hostedState(c.env, await ownHosted(c.env, r, u.user.id)), 200, noStore);
  const access = await gizletManageAccess(c.env, u.pool, u.user, r);
  if (!access || access.kind !== "github") {
    const exists = await getGizlet(c.env, r.key);
    if (!exists) throw new HostedProblem(404, "not_found", `${r.key} is not a gizlet`);
    throw new HostedProblem(403, "forbidden", `you do not have access to manage ${r.key}`);
  }
  return c.json(await repoManageState(c.env, access.gizlet, access.canManage), 200, noStore);
}

async function qualityOwner(c: C, caller: HostedCaller) {
  const u = userOf(caller);
  const r = ref(c);
  const access = r && await gizletManageAccess(c.env, u.pool, u.user, r);
  if (!r || !access || (access.kind === "github" && !access.canManage)) {
    throw new HostedProblem(404, "not_found", "No managed report");
  }
  return { repo: r.key, author: u.user.id };
}

api.get(`${GIZLET}/manage/review`, (c) => hostedCall(c, "publish", async caller => {
  const { repo } = await qualityOwner(c, caller);
  const report = await getQualityReport(c.env, repo, true);
  return report ? c.json(report, 200, noStore) : apiError(c, 404, "not_found", "No managed report");
}));

api.post(`${GIZLET}/manage/review/appeals`, (c) => hostedCall(c, "publish", async caller => {
  const { repo, author } = await qualityOwner(c, caller);
  const body = await jsonBody(c);
  const { job_id: job, rule, message } = body ?? {};
  if (typeof job !== "string" || job.length > 80 || typeof rule !== "string" || !QUALITY_RULE_ID_RE.test(rule) ||
      typeof message !== "string" || !message.trim() || message.length > 2000 || message.includes("\0")) {
    return apiError(c, 400, "bad_request", "Provide the review ID, rule and 1–2000 characters of explanation");
  }
  const result = await submitAppeal(c.env, repo, author, job, rule, message.trim());
  return result ? c.json(result, 201, noStore) : apiError(c, 409, "not_appealable", "Finding unavailable or already appealed");
}));

api.get(`${GIZLET}/manage`, (c) => hostedCall(c, "publish", (caller) => handleManageState(c, caller)));
api.get(`${GIZLET}/builds`, (c) => hostedCall(c, "publish", (caller) => handleManageState(c, caller)));

api.post(`${GIZLET}/builds`, (c) =>
  hostedCall(c, "upload", async (caller) => {
    if (c.req.param("host") === HOSTED_HOST) {
      const row = await hostedFor(c, caller, { freshBranch: true });
      const opener = caller.kind === "actions"
        ? { source: "github-actions" as const, commit: typeof caller.claims.sha === "string" ? caller.claims.sha : null, by: `github:${caller.claims.repository_id}` }
        : { source: caller.source, by: caller.user.id };
      return c.json(await openBuild(c.env, row, opener, await jsonBody(c)), 201, noStore);
    }
    if (caller.kind === "actions") throw new HostedProblem(403, "scope", "GitHub Actions publishes github.com gizlets through POST /api/v1/publish");
    const g = await managedGithubForUpload(c, caller);
    return c.json(await openRepoBuild(c.env, g, { source: caller.source, by: caller.user.id }, await jsonBody(c)), 201, noStore);
  }),
);

/** Stage 2: register patched packages using only the per-build upload_token (zero PG/GitHub calls). */
api.put(`${GIZLET}/builds/:build/packages`, async (c) => {
  c.header("cache-control", "no-store");
  try {
    const r = ref(c);
    if (!r) throw new HostedProblem(400, "bad_request", "invalid gizlet address");
    const n = parseBuildParam(c.req.param("build"));
    const build = await verifyBuildUploadToken(c.env, r.key, n, c.req.raw);
    return c.json(await registerBuildPackages(c.env, build, await jsonBody(c)), 200, noStore);
  } catch (e) {
    if (e instanceof HostedProblem) return apiError(c, e.status, e.code, e.message, e.extra);
    throw e;
  }
});

/** Stage 3: upload one 16 MiB blob part using only the per-build upload_token (zero PG/GitHub calls). */
api.put(`${GIZLET}/builds/:build/blobs/:sha256/:part`, async (c) => {
  c.header("cache-control", "no-store");
  try {
    const r = ref(c);
    if (!r) throw new HostedProblem(400, "bad_request", "invalid gizlet address");
    const n = parseBuildParam(c.req.param("build"));
    const build = await verifyBuildUploadToken(c.env, r.key, n, c.req.raw);
    const done = await putBuildPart(c.env, build, c.req.param("sha256"), c.req.param("part"), c.req.raw);
    return done.complete ? c.json({ sha256: c.req.param("sha256"), size: done.size }, 201, noStore) : c.body(null, 204, noStore);
  } catch (e) {
    if (e instanceof HostedProblem) return apiError(c, e.status, e.code, e.message, e.extra);
    throw e;
  }
});

/** Stage 4: submit a build via either its build upload_token or standard user/Actions credentials. */
api.post(`${GIZLET}/builds/:build/submit`, async (c) => {
  const n = parseBuildParam(c.req.param("build"));
  if (extractUploadToken(c.req.raw)) {
    c.header("cache-control", "no-store");
    try {
      const r = ref(c);
      if (!r) throw new HostedProblem(400, "bad_request", "invalid gizlet address");
      await verifyBuildUploadToken(c.env, r.key, n, c.req.raw, { allowSubmitted: true });
      return c.json(await submitBuildByNumber(c.env, r.key, n), 202, noStore);
    } catch (e) {
      if (e instanceof HostedProblem) return apiError(c, e.status, e.code, e.message, e.extra);
      throw e;
    }
  }
  return hostedCall(c, "upload", async (caller) => {
    if (c.req.param("host") === HOSTED_HOST) {
      const row = await hostedFor(c, caller);
      if (caller.kind === "actions") {
        const mine = await queryOne(
          pgWrite(c.env),
          "SELECT 1 FROM hosted_builds WHERE repo = $1 AND build = $2 AND created_by = $3",
          [row.repo, n, `github:${caller.claims.repository_id}`],
        );
        if (!mine) throw new HostedProblem(403, "not_bound", "GitHub Actions can only submit the builds they opened");
      }
      return c.json(await submitBuildByNumber(c.env, row.repo, n), 202, noStore);
    }
    if (caller.kind === "actions") throw new HostedProblem(403, "scope", "GitHub Actions publishes github.com gizlets through POST /api/v1/publish");
    const g = await managedGithubForUpload(c, caller);
    return c.json(await submitBuildByNumber(c.env, g.repo, n), 202, noStore);
  });
});

/** Stage 5: synchronously point `gizlets.stable_tag` at any ready release (or roll back). */
api.post(`${GIZLET}/stable`, (c) =>
  hostedCall(c, "publish", async (caller) => {
    const u = userOf(caller);
    if (c.req.param("host") === HOSTED_HOST) {
      const row = await hostedFor(c, u);
      return c.json(
        await setStableTag(c.env, { repo: row.repo, owner: row.owner, isHosted: true, ownerUserId: row.owner_user_id }, u.user.id, await jsonBody(c)),
        200,
        noStore,
      );
    }
    const g = await managedGithubForUpload(c, u);
    return c.json(
      await setStableTag(c.env, { repo: g.repo, owner: g.owner, isHosted: false, existingGizlet: g }, u.user.id, await jsonBody(c)),
      200,
      noStore,
    );
  }),
);

api.put(`${HOSTED}/github`, (c) =>
  hostedCall(c, "manage", async (caller) => {
    const { user, pool } = userOf(caller);
    const row = await hostedFor(c, caller);
    return c.json(await bindGithub(c.env, pool, user, row, (await jsonBody(c))?.repo), 200, noStore);
  }),
);

api.delete(`${HOSTED}/github`, (c) =>
  hostedCall(c, "manage", async (caller) => {
    await unbindGithub(c.env, await hostedFor(c, userOf(caller)));
    return c.body(null, 204, noStore);
  }),
);

api.delete(HOSTED, (c) =>
  hostedCall(c, "manage", async (caller) => {
    const row = await hostedFor(c, userOf(caller));
    if ((await jsonBody(c))?.confirm !== row.slug) throw new HostedProblem(400, "bad_request", `to delete it, send {"confirm": "${row.slug}"}`);
    await deleteHosted(c.env, row);
    return c.body(null, 204, noStore);
  }),
);

api.get("/api/v1/me/github/repos", (c) =>
  hostedCall(c, "manage", async (caller) => {
    const { user, pool } = userOf(caller);
    return c.json(await githubRepos(c.env, pool, user.id, c.req.query("q") ?? ""), 200, noStore);
  }),
);

// --- Accounts ----------------------------------------------------------------------------------

// Better Auth and deletion challenges accept sessions only. Never let a personal key
// presented alongside an ambient cookie act as that cookie in either flow.
for (const path of ["/api/v1/auth/*", "/api/v1/me/deletion/*"]) {
  api.use(path, async (c, next) => personalBearer(c.req.raw.headers) !== null
    ? apiError(c, 403, "browser_required", "A personal API key cannot manage account security.") : next());
}

const PUBLISH_AUTH_PATHS = new Set(["/api/v1/auth/device/code", "/api/v1/auth/device/token", "/api/v1/auth/get-session", "/api/v1/auth/sign-out"]);
api.use("/api/v1/auth/*", async (c, next) => {
  const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  if (!bearer || PUBLISH_AUTH_PATHS.has(new URL(c.req.url).pathname)) return next();
  const clientId = await withAuth(c, async ({ auth }) => {
    const found = await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${bearer}` }) }).catch(() => null);
    return (found?.session as MeSession | undefined)?.clientId ?? null;
  });
  return clientId === PUBLISH_CLIENT ? apiError(c, 403, "scope", "This authorization can only publish hosted gizlets.") : next();
});

api.get("/api/v1/auth/callback/:provider", async (c, next) => {
  const state = c.req.query("state");
  if (!state?.startsWith(deletionStatePrefix)) return next();
  c.header("cache-control", "no-store");
  c.header("referrer-policy", "no-referrer");
  return withAuth(c, async ({ auth, pool }) => {
    const identity = await auth.api.getSession({ headers: c.req.raw.headers });
    const code = c.req.query("code");
    if (identity && (identity.session as MeSession).clientId !== PUBLISH_CLIENT && code && !c.req.query("error")) {
      const result = await finishDeletionOAuth(c.env, auth, pool, identity, c.req.param("provider"), state, code).catch(() => null);
      if (result && "proof" in result) return c.redirect(`/account#security/delete/${result.proof}`);
    }
    return c.redirect("/account?error=delete_verify_failed#security");
  });
});

api.on(["GET", "POST"], "/api/v1/auth/*", authHandler);

type MeUser = AccountUser;
type AuthPool = ReturnType<typeof createAuth>["pool"];
/** The session of the request: a console's carries its device flow client id. */
type MeSession = { id: string; clientId?: string | null; expiresAt: Date };

/** Resolve one credential. A presented personal key takes precedence over ambient cookies,
 * even after revocation. Keys have no Better Auth session and carry no cached grants. */
async function signedIn(c: C, fn: (user: MeUser, pool: AuthPool, session: MeSession | null) => Promise<Response>, headers = c.req.raw.headers): Promise<Response> {
  return withAuth(c, async ({ auth, pool }) => {
    const key = personalBearer(headers);
    if (key !== null) {
      const user = await apiKeyUser(pool, key);
      return user ? fn(user, pool, null) : apiError(c, 401, "unauthorized", "Invalid Gizlet key.");
    }
    const session = await auth.api.getSession({ headers });
    if (!session) return apiError(c, 401, "unauthorized", "sign in first");
    if ((session.session as MeSession).clientId === PUBLISH_CLIENT) return apiError(c, 403, "scope", "This authorization can only publish hosted gizlets.");
    return fn(session.user as MeUser, pool, session.session as MeSession);
  });
}

const noStore = { "cache-control": "no-store" };

const KEYS = "/api/v1/me/api-keys";
async function manageKeys(c: C, fn: (user: MeUser, pool: AuthPool) => Promise<Response>): Promise<Response> {
  c.header("cache-control", "no-store");
  if (c.req.header("authorization")) return apiError(c, 403, "browser_required", "Use your signed-in browser to manage keys.");
  if (c.req.method !== "GET") {
    const origin = c.req.header("origin");
    if (origin !== linkOrigin(c.env, c.req.raw) && origin !== c.env.SITE_ORIGIN) return apiError(c, 403, "invalid_origin", "Use this site's account settings.");
  }
  return signedIn(c, async (u, pool, session) => {
    if (!session || session.clientId) return apiError(c, 403, "browser_required", "Use your signed-in browser to manage keys.");
    return fn(u, pool);
  });
}
api.get(KEYS, (c) => manageKeys(c, async (u, pool) => c.json({ keys: await listApiKeys(pool, u.id) }, 200, noStore)));
api.post(KEYS, (c) => manageKeys(c, async (u, pool) => {
  const body = await cloudBody<{ name?: unknown }>(c);
  const name = apiKeyName(body?.name);
  if (!name) return apiError(c, 400, "bad_name", "Give the key a name of 1 to 64 characters.");
  const scopes = apiKeyScopes((body as { scopes?: unknown } | null)?.scopes);
  if (!scopes) return apiError(c, 400, "bad_scopes", 'scopes must name at least one of "account" and "publish".');
  const created = await createApiKey(pool, u.id, name, scopes);
  return created ? c.json(created, 201, noStore) : apiError(c, 409, "too_many", "Revoke an existing key before creating another.");
}));
api.delete(`${KEYS}/:id`, (c) => manageKeys(c, async (u, pool) => await revokeApiKey(pool, u.id, c.req.param("id"))
  ? c.body(null, 204, noStore) : apiError(c, 404, "not_found", "No such key.")));

api.use("/api/v1/me/deletion/*", async (c, next) => {
  const origin = c.req.header("origin");
  if (origin !== linkOrigin(c.env, c.req.raw) && origin !== c.env.SITE_ORIGIN) return apiError(c, 403, "invalid_origin", "Use this site's account settings.");
  c.header("cache-control", "no-store");
  return next();
});

api.post("/api/v1/me/deletion/verify", (c) => withAuth(c, async ({ auth, pool }) => {
  const identity = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!identity) return apiError(c, 401, "unauthorized", "Sign in first.");
  if ((identity.session as MeSession).clientId === PUBLISH_CLIENT) return apiError(c, 403, "scope", "This authorization can only publish hosted gizlets.");
  const body = await c.req.json<{ accountId?: unknown; password?: unknown }>().catch(() => null);
  if (typeof body?.accountId !== "string") return apiError(c, 400, "delete_verify_failed", "Choose a linked sign-in method.");
  const result = await startDeletionCheck(c.env, auth, pool, identity, c.req.raw, body.accountId, typeof body.password === "string" ? body.password : undefined);
  if ("error" in result) return apiError(c, result.error === "delete_rate_limited" ? 429 : 403, result.error, "Could not verify this sign-in method.");
  return c.json(result);
}));

api.post("/api/v1/me/deletion/confirm", (c) => withAuth(c, async ({ auth, pool }) => {
  const identity = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!identity) return apiError(c, 401, "unauthorized", "Sign in first.");
  if ((identity.session as MeSession).clientId === PUBLISH_CLIENT) return apiError(c, 403, "scope", "This authorization can only publish hosted gizlets.");
  const body = await c.req.json<{ proof?: unknown; confirm?: unknown }>().catch(() => null);
  if (body?.confirm !== true || typeof body.proof !== "string" || !await deleteVerifiedAccount(pool, identity, body.proof)) {
    return apiError(c, 403, "delete_verify_failed", "Verify this account again before deleting it.");
  }
  c.executionCtx.waitUntil(withCloudPool(c.env, (own) => cleanDeletedAccount(c.env, own, identity.user.id)));
  return auth.api.signOut({ headers: c.req.raw.headers, asResponse: true });
}));

api.get("/api/v1/ai/docs", (c) => c.html(aiDocs, 200, {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'",
}));
api.get("/api/v1/ai/openapi.json", (c) => c.json(aiSpec));

api.get("/api/v1/me/openrouter", (c) => signedIn(c, async (user, pool) =>
  c.json({ connected_at: await connectionDate(pool, user.id) }, 200, noStore)));

api.on(["POST", "DELETE"], "/api/v1/me/openrouter", async (c): Promise<Response> => {
  const origin = linkOrigin(c.env, c.req.raw);
  const caller = c.req.header("origin");
  if (caller !== origin && caller !== c.env.SITE_ORIGIN) return apiError(c, 403, "invalid_origin", "Use this site's account settings.");
  return signedIn(c, async (user, pool, session) => {
    if (!session) return apiError(c, 403, "browser_required", "Use this site’s account settings.");
    if (c.req.method === "DELETE") {
      await pool.query("DELETE FROM openrouter_connection WHERE user_id=$1", [user.id]);
      return c.body(null, 204, noStore);
    }
    return c.json({ url: await startConnection(c.env, pool, user.id, session.id, origin) }, 200, noStore);
  });
});

api.get("/api/v1/me/openrouter/callback/:attempt", (c) => signedIn(c, async (user, pool, session) => {
  const code = c.req.query("code");
  if (!session) return apiError(c, 403, "browser_required", "Use this site’s account settings.");
  const connected = code && await finishConnection(c.env, pool, user.id, session.id, linkOrigin(c.env, c.req.raw), c.req.param("attempt"), code).catch((error) => {
    console.error("OpenRouter connection failed", error instanceof Error ? error.name : "unknown error");
    return false;
  });
  return c.body(null, 303, { ...noStore, "referrer-policy": "no-referrer", location: connected ? "/account#profile" : "/account?error=openrouter_link_failed#profile" });
}));

const aiRequest = async (c: C): Promise<Response> => {
  const bearer = c.req.header("authorization");
  if (!bearer || !/^Bearer \S+$/i.test(bearer)) return apiError(c, 401, "unauthorized", "A Gizlet bearer token is required.");
  return signedIn(c, async (user, pool) => {
    // The test model needs only a signed-in account: no provider, no credits (src/ai-test.ts).
    if (await asksForTestModel(c.req.raw)) return testInference(c.req.raw);
    const key = await accountKey(c.env, pool, user.id);
    if (!key) return apiError(c, 403, "openrouter_unlinked", "Connect OpenRouter in your Gizlet account.");
    return inference(c.env, c.req.raw, key).catch(() => apiError(c, 502, "upstream_error", "OpenRouter is unavailable."));
  }, new Headers({ authorization: bearer }));
};
api.get("/api/v1/models", aiRequest);
api.get("/api/v1/audio/voices", aiRequest);
api.post("/api/v1/chat/completions", aiRequest);
api.post("/api/v1/audio/speech", aiRequest);
api.post("/api/v1/audio/transcriptions", aiRequest);

/** The signed-in user (session cookie or `Authorization: Bearer <token>`), with linked sign-in methods and social profiles. */
api.get("/api/v1/me", (c) =>
  signedIn(c, async (u, pool, session) => {
    const handle = await ensureHandle(c.env, pool, { id: u.id, githubLogin: u.githubLogin ?? null, handle: u.handle ?? null });
    const [accounts, roles, contribution, socialRows] = await Promise.all([
      signInMethods(pool, u.id, activeSignInProviders(c.env)),
      rolesOf(pool, { id: u.id, email: u.email, emailVerified: u.emailVerified }, c.env.BOOTSTRAP_ADMINS),
      myContributions(c.env, u),
      listUserSocialLinks(pool, u.id),
    ]);
    return c.json(
      {
        user: {
          id: u.id,
          name: u.name,
          email: u.email,
          email_verified: u.emailVerified,
          image: u.image ?? null,
          github_login: u.githubLogin ?? null,
          link_min_length: minLengthOf(u.linkMinLength),
          handle,
          page_url: handle ? cardUrl(c.env.SITE_ORIGIN, handle, {}) : null,
          created_at: new Date(u.createdAt).toISOString(),
          roles,
        },
        socials: buildPublicSocials(u.githubLogin ?? null, socialRows),
        sign_in_methods: accounts.map((a) => a.provider),
        accounts: accounts.map(({ id, provider }) => ({ id, provider })),
        contribution,
        session: session ? { expires_at: new Date(session.expiresAt).toISOString() } : null,
      },
      200,
      noStore,
    );
  }),
);

/** The signed-in user's creator social links (GitHub OAuth + self-declared platforms). */
api.get("/api/v1/me/socials", (c) =>
  signedIn(c, async (u, pool) => {
    const rows = await listUserSocialLinks(pool, u.id);
    return c.json({ socials: buildPublicSocials(u.githubLogin ?? null, rows) }, 200, noStore);
  }),
);

/** Save or update one self-declared creator social link. Body: {"url": "...", "handle": "..."}. */
api.put("/api/v1/me/socials/:platform", (c) =>
  signedIn(c, async (u, pool, session) => {
    if (cookieMutationOriginBlocked(c, session)) return apiError(c, 403, "invalid_origin", "Use this site to manage your social profiles.");
    if (notJson(c)) return apiError(c, 400, "bad_request", "send application/json");
    const platform = c.req.param("platform").toLowerCase();
    if (!isEditableSocialPlatform(platform)) {
      return apiError(c, 400, "bad_platform", `platform must be one of ${EDITABLE_SOCIAL_PLATFORMS.join(", ")}`);
    }
    const body = await c.req.json<{ url?: unknown; handle?: unknown }>().catch(() => null);
    if (!body || typeof body !== "object") return apiError(c, 400, "bad_request", 'body must be {"url": "...", "handle": "..."}');
    const saved = await upsertUserSocialLink(pool, u.id, platform, body);
    if (!saved.ok) return apiError(c, 400, saved.problem, saved.message);
    const rows = await listUserSocialLinks(pool, u.id);
    return c.json({ social: saved.social, socials: buildPublicSocials(u.githubLogin ?? null, rows) }, 200, noStore);
  }),
);

/** Remove one self-declared creator social link (idempotent). */
api.delete("/api/v1/me/socials/:platform", (c) =>
  signedIn(c, async (u, pool, session) => {
    if (cookieMutationOriginBlocked(c, session)) return apiError(c, 403, "invalid_origin", "Use this site to manage your social profiles.");
    const platform = c.req.param("platform").toLowerCase();
    if (!isEditableSocialPlatform(platform)) {
      return apiError(c, 400, "bad_platform", `platform must be one of ${EDITABLE_SOCIAL_PLATFORMS.join(", ")}`);
    }
    const deleted = await deleteUserSocialLink(pool, u.id, platform);
    const rows = await listUserSocialLinks(pool, u.id);
    return c.json({ deleted, socials: buildPublicSocials(u.githubLogin ?? null, rows) }, 200, noStore);
  }),
);

/**
 * Gizlets in repositories of the user's linked GitHub account and its organizations, any
 * visibility, with their checks, short link and whether the user may set it (src/account.ts).
 */
api.get("/api/v1/me/gizlets", (c) => signedIn(c, async (u, pool) => c.json(await myGizlets(c.env, pool, u), 200, noStore)));

// --- Devices: consoles signed in through the device flow --------------------------------------

api.get("/api/v1/me/devices", (c) => signedIn(c, async (u, pool) => c.json({ devices: await myDevices(pool, u.id) }, 200, noStore)));

/** Sign a device out: its session ends, so its token stops working. */
api.delete("/api/v1/me/devices/:id", (c) =>
  signedIn(c, async (u, pool) => {
    if (!(await signOutDevice(pool, u.id, c.req.param("id")))) return apiError(c, 404, "not_found", "no such device");
    return c.body(null, 204);
  }),
);

/**
 * A device says what it is: {"name", "model", "os_version"}, each one line of at most 64
 * characters, replacing what it said before; one missing, empty or not a string is null. Only the
 * session of a device signed in through the device flow can, and only for itself. A handheld also
 * says how it is reached for Wi-Fi Access, `lan` (src/lan.ts); missing or null clears it. Answers
 * the device as `GET /api/v1/me/devices` lists it.
 */
api.put("/api/v1/me/device", (c) =>
  signedIn(c, async (_u, pool, session) => {
    if (!session?.clientId || !DEVICE_CLIENTS.includes(session.clientId)) {
      return apiError(c, 403, "not_a_device", "only a device signed in at gizlet.io/device says what it is");
    }
    const b = await cloudBody<{ name?: unknown; model?: unknown; os_version?: unknown; lan?: unknown }>(c);
    if (!b || Array.isArray(b)) return apiError(c, 400, "bad_request", 'send application/json {"name", "model", "os_version", "lan"}');
    const lan = parseLan(b.lan);
    if (lan === undefined) {
      return apiError(c, 400, "bad_request", '"lan" is {"key": 64 hex digits, "host": a hostname, "addresses": at most 8 IP addresses, "access": true or false}');
    }
    if (lan && session.clientId !== HANDHELD_CLIENT) return apiError(c, 403, "not_a_handheld", "only a handheld says how it is reached");
    const device = await setDeviceInfo(pool, session.id, { name: deviceName(b.name), model: deviceName(b.model), osVersion: deviceName(b.os_version), lan });
    if (!device) return apiError(c, 403, "not_a_device", "only a device signed in at gizlet.io/device says what it is");
    return c.json(device, 200, noStore);
  }),
);

// --- Wi-Fi Access: tickets that open one of the account's handhelds on its network (src/lan.ts) --

/** Keys handhelds check tickets with; they change rarely, and a handheld keeps the ones it read. */
api.get("/api/v1/lan/keys", async (c) => {
  if (!c.env.LAN_TICKET_KEY) return apiError(c, 503, "unavailable", "Wi-Fi Access is not set up on this site");
  return c.json(await lanKeys(c.env.LAN_TICKET_KEY), 200, { "cache-control": "public, max-age=3600" });
});

/**
 * A desktop Launcher or the CLI asks to open one of the account's handhelds: {"nonce" (from the
 * handheld's /lan/v1/challenge), "name" (this computer, as the handheld lists it)}. The handheld
 * must be signed in to the same account with Wi-Fi Access on.
 */
api.post("/api/v1/me/devices/:id/lan-ticket", (c) =>
  signedIn(c, async (u, pool, session) => {
    if (!session?.clientId || !COMPUTER_CLIENTS.includes(session.clientId)) {
      return apiError(c, 403, "not_a_computer", "only the desktop Launcher or the gizlet CLI opens a handheld");
    }
    const b = await cloudBody<{ nonce?: unknown; name?: unknown }>(c);
    if (!b || typeof b.nonce !== "string" || !NONCE.test(b.nonce)) return apiError(c, 400, "bad_request", 'send application/json {"nonce", "name"}');
    if (!c.env.LAN_TICKET_KEY) return apiError(c, 503, "unavailable", "Wi-Fi Access is not set up on this site");
    const handheld = await lanHandheld(pool, u.id, { id: c.req.param("id") });
    if (!handheld) return apiError(c, 404, "not_found", "no handheld of yours with Wi-Fi Access on");
    const client = { kind: "desktop" as const, name: deviceName(b.name) ?? "Computer" };
    const ticket = await signTicket(c.env.LAN_TICKET_KEY, { sub: u.id, aud: handheld.lan.key, nonce: b.nonce, client });
    return c.json({ ticket, expires_in: TICKET_SECONDS }, 200, noStore);
  }),
);

/**
 * The browser on gizlet.io/device/lan agrees to open a handheld: {"k" (its LAN key), "n" (its
 * nonce), "r" (its page, http://)}. Answers {"url"}: the handheld's /lan/callback with the ticket
 * in the fragment, for the page to go to. Only a signed-in browser, not a device or a key.
 */
api.post("/api/v1/me/lan/open", (c) =>
  signedIn(c, async (u, pool, session) => {
    if (!session || session.clientId) return apiError(c, 403, "browser_required", "Open a handheld from your signed-in browser.");
    const b = await cloudBody<{ k?: unknown; n?: unknown; r?: unknown }>(c);
    if (!b || typeof b.k !== "string" || !LAN_KEY.test(b.k) || typeof b.n !== "string" || !NONCE.test(b.n) || typeof b.r !== "string") {
      return apiError(c, 400, "bad_request", 'send application/json {"k", "n", "r"}');
    }
    if (!c.env.LAN_TICKET_KEY) return apiError(c, 503, "unavailable", "Wi-Fi Access is not set up on this site");
    const handheld = await lanHandheld(pool, u.id, { key: b.k });
    if (!handheld) return apiError(c, 404, "not_found", "no handheld of yours with Wi-Fi Access on");
    const origin = lanOrigin(b.r, handheld.lan);
    if (!origin) return apiError(c, 400, "bad_address", "that is not this handheld's address");
    const client = { kind: "browser" as const, name: browserName(c.req.header("user-agent")) };
    const ticket = await signTicket(c.env.LAN_TICKET_KEY, { sub: u.id, aud: handheld.lan.key, nonce: b.n, client });
    return c.json({ url: `${origin}/lan/callback#ticket=${ticket}` }, 200, noStore);
  }),
);

// --- Virtual LAN Gateways (src/gateways.ts) -------------------------------------------------------

function gatewayClientKind(session: MeSession | null): GatewayClientKind {
  if (session?.clientId === "gizlet-os" || session?.clientId === "gizlet-desktop" || session?.clientId === "gizlet-cli") {
    return session.clientId;
  }
  return "gizlet-cli";
}

/** Browser cookie mutations must either send JSON or carry a matching same-site Origin (CSRF guard). */
function browserCsrfBlocked(c: C): boolean {
  if (c.req.header("authorization")) return false;
  if (isJson(c)) return false;
  const origin = c.req.header("origin");
  return !origin || (origin !== linkOrigin(c.env, c.req.raw) && origin !== c.env.SITE_ORIGIN);
}

api.get("/api/v1/me/gateways", (c) =>
  signedIn(c, async (u, pool) => c.json(await listMyGateways(pool, u.id), 200, noStore)),
);

api.post("/api/v1/gateways", (c) =>
  signedIn(c, async (u, pool) => {
    const b = await cloudBody<{ name?: unknown; accept_applies?: unknown; max_devices?: unknown }>(c);
    if (!b || Array.isArray(b)) return apiError(c, 400, "bad_request", 'send application/json {"name"}');
    const name = parseGatewayName(b.name);
    if (!name) return apiError(c, 400, "bad_name", "gateway name must be 1 to 48 characters");
    if (b.accept_applies !== undefined && typeof b.accept_applies !== "boolean") {
      return apiError(c, 400, "bad_request", "accept_applies must be a boolean");
    }
    const maxDevices = parseMaxDevices(b.max_devices);
    if (maxDevices === null) return apiError(c, 400, "bad_request", "max_devices must be an integer between 2 and 253");
    const res = await createGateway(pool, u.id, { name, acceptApplies: b.accept_applies ?? true, maxDevices });
    if ("problem" in res) {
      return apiError(c, 409, "too_many_gateways", `you may own at most ${MAX_GATEWAYS_PER_USER} gateways`);
    }
    return c.json(res.gateway, 201, noStore);
  }),
);

api.post("/api/v1/gateways/apply", (c) =>
  signedIn(c, async (u, pool) => {
    const b = await cloudBody<{ join_code?: unknown }>(c);
    if (!b || Array.isArray(b)) return apiError(c, 400, "bad_request", 'send application/json {"join_code"}');
    const joinCode = parseJoinCode(b.join_code);
    if (!joinCode) return apiError(c, 400, "bad_join_code", "enter a valid join code");
    const res = await applyToGateway(pool, u.id, joinCode);
    if ("problem" in res) {
      switch (res.problem) {
        case "not_found": return apiError(c, 404, "not_found", "no gateway matches that join code");
        case "kicked": return apiError(c, 403, "kicked", "you were removed from this gateway");
        case "applies_closed": return apiError(c, 403, "applies_closed", "this gateway is not accepting join requests");
        case "already_member": return apiError(c, 409, "already_member", "you are already a member of this gateway");
        case "already_pending": return apiError(c, 409, "already_pending", "your join request is already pending approval");
      }
    }
    return c.json(res, res.status === "pending_admin" ? 201 : 200, noStore);
  }),
);

api.patch("/api/v1/gateways/:id", (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const b = await cloudBody<{ name?: unknown; accept_applies?: unknown; max_devices?: unknown; reset_join_code?: unknown }>(c);
    if (!b || Array.isArray(b)) return apiError(c, 400, "bad_request", "send a JSON object");
    const patch: { name?: string; acceptApplies?: boolean; maxDevices?: number; resetJoinCode?: boolean } = {};
    if (b.name !== undefined) {
      const name = parseGatewayName(b.name);
      if (!name) return apiError(c, 400, "bad_name", "gateway name must be 1 to 48 characters");
      patch.name = name;
    }
    if (b.accept_applies !== undefined) {
      if (typeof b.accept_applies !== "boolean") return apiError(c, 400, "bad_request", "accept_applies must be a boolean");
      patch.acceptApplies = b.accept_applies;
    }
    if (b.max_devices !== undefined) {
      const maxDevices = parseMaxDevices(b.max_devices);
      if (maxDevices === null) return apiError(c, 400, "bad_request", "max_devices must be an integer between 2 and 253");
      patch.maxDevices = maxDevices;
    }
    if (b.reset_join_code !== undefined) {
      if (typeof b.reset_join_code !== "boolean") return apiError(c, 400, "bad_request", "reset_join_code must be a boolean");
      patch.resetJoinCode = b.reset_join_code;
    }
    const res = await updateGateway(pool, u.id, id, patch);
    if ("problem" in res) {
      return res.problem === "not_found"
        ? apiError(c, 404, "not_found", "no such gateway")
        : apiError(c, 403, "forbidden", "only a gateway admin can update it");
    }
    return c.json(res.gateway, 200, noStore);
  }),
);

api.delete("/api/v1/gateways/:id", (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const res = await deleteGateway(pool, u.id, id);
    if ("problem" in res) {
      return res.problem === "not_found"
        ? apiError(c, 404, "not_found", "no such gateway")
        : apiError(c, 403, "forbidden", "only a gateway admin can delete it");
    }
    return c.body(null, 204, noStore);
  }),
);

api.get("/api/v1/gateways/:id/members", (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const res = await listGatewayMembers(pool, u.id, id);
    if ("problem" in res) {
      return res.problem === "not_found"
        ? apiError(c, 404, "not_found", "no such gateway")
        : apiError(c, 403, "forbidden", "only a gateway admin can view all members");
    }
    return c.json(res, 200, noStore);
  }),
);

api.post("/api/v1/gateways/:id/invite", (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const b = await cloudBody<{ handle?: unknown }>(c);
    if (!b || Array.isArray(b) || typeof b.handle !== "string") {
      return apiError(c, 400, "bad_request", 'send application/json {"handle"}');
    }
    const res = await inviteToGateway(c.env, pool, u.id, id, b.handle);
    if ("problem" in res) {
      switch (res.problem) {
        case "not_found": return apiError(c, 404, "not_found", "no such gateway");
        case "forbidden": return apiError(c, 403, "forbidden", "only a gateway admin can invite members");
        case "bad_handle": return apiError(c, 400, "bad_handle", "enter a valid Gizlet handle");
        case "user_not_found": return apiError(c, 404, "user_not_found", "no account has that handle");
        case "self_invite": return apiError(c, 400, "self_invite", "you cannot invite yourself");
        case "already_member": return apiError(c, 409, "already_member", "that user is already a member");
        case "already_invited": return apiError(c, 409, "already_invited", "that user already has a pending invite");
      }
    }
    return c.json(res, res.status === "pending_user" ? 201 : 200, noStore);
  }),
);

api.post("/api/v1/gateways/:id/members/:userId/approve", (c) =>
  signedIn(c, async (u, pool) => {
    if (browserCsrfBlocked(c)) return apiError(c, 403, "invalid_origin", "send application/json or use this site");
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const targetUserId = c.req.param("userId");
    const res = await approveGatewayMember(pool, u.id, id, targetUserId);
    if ("problem" in res) {
      switch (res.problem) {
        case "not_found": return apiError(c, 404, "not_found", "no such gateway or membership");
        case "forbidden": return apiError(c, 403, "forbidden", "you cannot approve this membership");
        case "invalid_state": return apiError(c, 409, "invalid_state", "this membership is not waiting for approval");
      }
    }
    return c.json(res, 200, noStore);
  }),
);

api.delete("/api/v1/gateways/:id/members/:userId", (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const targetUserId = c.req.param("userId");
    // ?status=: only while the membership still has the status the caller saw, so that an invite accepted or a
    // request approved meanwhile is not turned into kicking a member.
    const expected = c.req.query("status");
    const expectedStatus = expected === undefined ? undefined : parseGatewayMemberStatus(expected);
    if (expectedStatus === null) {
      return apiError(c, 400, "bad_request", "status must be pending_admin, pending_user, active or kicked");
    }
    const res = await removeGatewayMember(pool, u.id, id, targetUserId, expectedStatus);
    if ("problem" in res) {
      switch (res.problem) {
        case "not_found": return apiError(c, 404, "not_found", "no such gateway or membership");
        case "forbidden": return apiError(c, 403, "forbidden", "you cannot remove this member");
        case "owner_cannot_leave": return apiError(c, 400, "owner_cannot_leave", "gateway owner cannot leave; delete the gateway instead");
        case "status_changed":
          return apiError(c, 409, "status_changed", `this membership is ${res.status} now; nothing was removed`, { status: res.status });
      }
    }
    return c.json(res, 200, noStore);
  }),
);

api.put("/api/v1/gateways/:id/endpoint", (c) =>
  signedIn(c, async (u, pool, session) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const b = await cloudBody<{ endpoint_id?: unknown; direct_addrs?: unknown; takeover?: unknown }>(c);
    if (!b || Array.isArray(b)) {
      return apiError(c, 400, "bad_request", 'send application/json {"endpoint_id", "direct_addrs", "takeover"}');
    }
    const endpointId = parseEndpointId(b.endpoint_id);
    if (!endpointId) return apiError(c, 400, "bad_endpoint_id", "endpoint_id must be 64 lowercase hex characters");
    const directAddrs = parseDirectAddrs(b.direct_addrs);
    if (!directAddrs) return apiError(c, 400, "bad_direct_addrs", "direct_addrs must be at most 16 valid ip:port or [ipv6]:port entries");
    if (b.takeover !== undefined && typeof b.takeover !== "boolean") {
      return apiError(c, 400, "bad_request", "takeover must be a boolean");
    }
    const res = await upsertGatewayEndpoint(pool, u.id, session?.id ?? null, id, {
      endpointId,
      directAddrs,
      takeover: Boolean(b.takeover),
    });
    if ("problem" in res) {
      switch (res.problem) {
        case "not_found": return apiError(c, 404, "not_found", "no such gateway");
        case "forbidden": return apiError(c, 403, "forbidden", "only a gateway admin can host this gateway");
        case "host_conflict":
          return apiError(c, 409, "host_conflict", "another host is currently online for this gateway", {
            host_endpoint_id: res.host_endpoint_id,
            host_seen_at: res.host_seen_at,
          });
      }
    }
    return c.json(res, 200, noStore);
  }),
);

api.delete("/api/v1/gateways/:id/endpoint", (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const rawEndpoint = c.req.query("endpoint_id");
    let endpointId: string | undefined;
    if (rawEndpoint !== undefined) {
      const parsed = parseEndpointId(rawEndpoint);
      if (!parsed) return apiError(c, 400, "bad_endpoint_id", "endpoint_id must be 64 lowercase hex characters");
      endpointId = parsed;
    }
    const res = await clearGatewayEndpoint(pool, u.id, id, endpointId);
    if ("problem" in res) {
      return res.problem === "not_found"
        ? apiError(c, 404, "not_found", "no such gateway")
        : apiError(c, 403, "forbidden", "only a gateway admin can stop this gateway");
    }
    return c.body(null, 204, noStore);
  }),
);

api.get("/api/v1/gateways/:id/peers", (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const res = await listGatewayPeers(pool, u.id, id);
    if ("problem" in res) {
      return res.problem === "not_found"
        ? apiError(c, 404, "not_found", "no such gateway")
        : apiError(c, 403, "forbidden", "only a gateway admin can view peer endpoints");
    }
    return c.json(res, 200, noStore);
  }),
);

api.put("/api/v1/gateways/:id/peers/me", (c) =>
  signedIn(c, async (u, pool, session) => {
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const b = await cloudBody<{ endpoint_id?: unknown; direct_addrs?: unknown }>(c);
    if (!b || Array.isArray(b)) {
      return apiError(c, 400, "bad_request", 'send application/json {"endpoint_id", "direct_addrs"}');
    }
    const endpointId = parseEndpointId(b.endpoint_id);
    if (!endpointId) return apiError(c, 400, "bad_endpoint_id", "endpoint_id must be 64 lowercase hex characters");
    const directAddrs = parsePeerDirectAddrs(b.direct_addrs);
    if (!directAddrs) {
      return apiError(c, 400, "bad_direct_addrs", "direct_addrs must be 1 to 16 valid ip:port or [ipv6]:port entries");
    }
    const res = await upsertGatewayPeerEndpoint(pool, u.id, gatewayClientKind(session), id, {
      endpointId,
      directAddrs,
    });
    if ("problem" in res) {
      switch (res.problem) {
        case "not_found": return apiError(c, 404, "not_found", "no such gateway");
        case "forbidden": return apiError(c, 403, "forbidden", "only active gateway members can report an endpoint");
        case "bad_direct_addrs":
          return apiError(c, 400, "bad_direct_addrs", "direct_addrs must be 1 to 16 valid ip:port or [ipv6]:port entries");
      }
    }
    return c.json(res, 200, noStore);
  }),
);

api.delete("/api/v1/gateways/:id/peers/me", (c) =>
  signedIn(c, async (u, pool) => {
    if (browserCsrfBlocked(c)) return apiError(c, 403, "invalid_origin", "send application/json or use this site");
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    const rawEndpoint = c.req.query("endpoint_id");
    let endpointId: string | undefined;
    if (rawEndpoint !== undefined) {
      const parsed = parseEndpointId(rawEndpoint);
      if (!parsed) return apiError(c, 400, "bad_endpoint_id", "endpoint_id must be 64 lowercase hex characters");
      endpointId = parsed;
    }
    const res = await clearGatewayPeerEndpoint(pool, u.id, id, endpointId);
    if ("problem" in res) {
      return res.problem === "not_found"
        ? apiError(c, 404, "not_found", "no such gateway")
        : apiError(c, 403, "forbidden", "only active gateway members can clear their endpoint");
    }
    return c.body(null, 204, noStore);
  }),
);

api.post("/api/v1/gateways/:id/connect", (c) =>
  signedIn(c, async (u, pool, session) => {
    if (browserCsrfBlocked(c)) return apiError(c, 403, "invalid_origin", "send application/json or use this site");
    const id = c.req.param("id");
    if (!GATEWAY_ID.test(id)) return apiError(c, 404, "not_found", "no such gateway");
    let peer: { endpointId: string; directAddrs: string[] } | undefined;
    if (isJson(c)) {
      const raw = await c.req.text();
      if (raw.trim().length > 0) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return apiError(c, 400, "bad_request", 'send application/json {} or {"endpoint_id", "direct_addrs"}');
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return apiError(c, 400, "bad_request", 'send application/json {} or {"endpoint_id", "direct_addrs"}');
        }
        const b = parsed as { endpoint_id?: unknown; direct_addrs?: unknown };
        if (b.endpoint_id !== undefined || b.direct_addrs !== undefined) {
          const endpointId = parseEndpointId(b.endpoint_id);
          if (!endpointId) return apiError(c, 400, "bad_endpoint_id", "endpoint_id must be 64 lowercase hex characters");
          const directAddrs = parsePeerDirectAddrs(b.direct_addrs);
          if (!directAddrs) {
            return apiError(c, 400, "bad_direct_addrs", "direct_addrs must be 1 to 16 valid ip:port or [ipv6]:port entries");
          }
          peer = { endpointId, directAddrs };
        }
      }
    }
    const res = await connectToGateway(c.env, pool, u, gatewayClientKind(session), id, { peer });
    if ("problem" in res) {
      switch (res.problem) {
        case "unavailable": return apiError(c, 503, "unavailable", "LAN Gateway tickets are not set up on this site");
        case "not_found": return apiError(c, 404, "not_found", "no such gateway");
        case "forbidden": return apiError(c, 403, "forbidden", "only active gateway members can connect");
        case "gateway_offline": return apiError(c, 409, "gateway_offline", "this gateway is currently offline");
        case "bad_direct_addrs":
          return apiError(c, 400, "bad_direct_addrs", "direct_addrs must be 1 to 16 valid ip:port or [ipv6]:port entries");
      }
    }
    return c.json(res, 200, noStore);
  }),
);

// --- Cloud storage: the account's cloud profiles (src/cloud.ts) -----------------------------------

const CLOUD = "/api/v1/me/cloud";
const CLOUD_PROFILE = `${CLOUD}/profiles/:id`;

const isJson = (c: C) => (c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json");

/** A JSON body, sent as application/json (so another site's form cannot send one), or null. */
async function cloudBody<T>(c: C): Promise<T | null> {
  if (!isJson(c)) return null;
  const b = await c.req.json<T>().catch(() => null);
  return b && typeof b === "object" ? b : null;
}

/** The user's profile the route names, or the 404 to answer. */
async function ownProfile(c: C, u: MeUser, pool: AuthPool): Promise<{ profile: CloudProfile } | { error: Response }> {
  const profile = await getProfile(pool, u.id, c.req.param("id") ?? "");
  return profile ? { profile } : { error: apiError(c, 404, "not_found", "no such cloud profile") };
}

/** One line a device says of itself (its name with a commit, what it is with PUT /api/v1/me/device): at most 64 characters. */
function deviceName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return s ? [...s].slice(0, 64).join("") : null;
}

/** A revision number in the path, `latest` for the newest. */
function revisionParam(c: C, latest: number): number | null {
  const v = c.req.param("revision") ?? c.req.query("revision");
  if (v === undefined || v === "latest") return latest;
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** A commit's answer: the profile as the commit left it, which the device keeps as its base. */
function commitAnswer(c: C, res: CommitResult) {
  if ("problem" in res) {
    switch (res.problem) {
      case "not_found":
        return apiError(c, 404, "not_found", "no such cloud profile");
      case "conflict":
        return apiError(c, 409, "conflict", `the profile is at revision ${res.revision} now; sync with it first`, { revision: res.revision });
      case "missing":
        return apiError(c, 409, "missing_blobs", "upload these files first", { missing: res.missing.slice(0, 1000) });
      case "size_mismatch":
        return apiError(c, 400, "size_mismatch", `${res.path}: its size is not the size of the uploaded file`, { path: res.path });
      case "quota":
        return apiError(c, 507, "quota_exceeded", "the account's cloud storage is full", { used_bytes: res.used, quota_bytes: res.quota });
      case "busy":
        return apiError(c, 409, "upload_in_progress", "the same file is being uploaded; try again");
    }
  }
  if (res.trashed.length) c.executionCtx.waitUntil(withCloudPool(c.env, (own) => emptyTrash(c.env, own, res.trashed)));
  return c.json({ ...res.profile, created: res.created }, res.created ? 201 : 200, noStore);
}

/** The account's storage: quota, use, and its profiles. */
api.get(CLOUD, (c) => signedIn(c, async (u, pool) => c.json(await cloudSummary(c.env, pool, u.id), 200, noStore)));

/** A new, empty profile. Body: {"name"}. */
api.post(`${CLOUD}/profiles`, (c) =>
  signedIn(c, async (u, pool) => {
    const b = await cloudBody<{ name?: unknown }>(c);
    if (!b) return apiError(c, 400, "bad_request", 'send application/json {"name": "..."}');
    const problem = nameProblem(b.name);
    if (problem) return apiError(c, 400, "bad_name", problem);
    const res = await createProfile(pool, u.id, b.name as string);
    if ("problem" in res) return apiError(c, 409, "too_many", "an account has at most 16 cloud profiles");
    return c.json(res, 201, noStore);
  }),
);

api.get(CLOUD_PROFILE, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    return c.json({ ...r.profile, revisions: await listRevisions(pool, r.profile.id) }, 200, noStore);
  }),
);

/** Rename a profile. Body: {"name"}. */
api.patch(CLOUD_PROFILE, (c) =>
  signedIn(c, async (u, pool) => {
    const b = await cloudBody<{ name?: unknown }>(c);
    if (!b) return apiError(c, 400, "bad_request", 'send application/json {"name": "..."}');
    const problem = nameProblem(b.name);
    if (problem) return apiError(c, 400, "bad_name", problem);
    const profile = await renameProfile(pool, u.id, c.req.param("id"), b.name as string);
    return profile ? c.json(profile, 200, noStore) : apiError(c, 404, "not_found", "no such cloud profile");
  }),
);

/** Delete a profile with its history and files. Devices that sync it find it gone (404). */
api.delete(CLOUD_PROFILE, (c) =>
  signedIn(c, async (u, pool) => {
    const id = c.req.param("id");
    if (!(await deleteProfile(pool, u.id, id))) return apiError(c, 404, "not_found", "no such cloud profile");
    c.executionCtx.waitUntil(withCloudPool(c.env, (own) => purgeProfile(c.env, own, u.id, id)));
    return c.body(null, 204);
  }),
);

api.get(`${CLOUD_PROFILE}/revisions`, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    return c.json({ revision: r.profile.revision, revisions: await listRevisions(pool, r.profile.id) }, 200, noStore);
  }),
);

/** A kept revision with its files (`latest` for the newest). */
api.get(`${CLOUD_PROFILE}/revisions/:revision`, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    const n = revisionParam(c, r.profile.revision);
    const rev = n === null || n > r.profile.revision ? null : await readRevision(c.env, pool, r.profile.id, n);
    if (!rev) return apiError(c, 404, "not_found", "no such revision; only the newest are kept");
    const { list, ...meta } = rev;
    return c.json({ ...meta, files: list }, 200, noStore);
  }),
);

/**
 * Make the device's files the newest revision. Body: {"base_revision": n, "files": [{"path",
 * "size", "sha256", "mtime"?, "mode"?}], "device"?}. `base_revision` is the revision the device last
 * synced; another device's commit since then is a `409 conflict` with the `revision` it is at.
 * Files must be uploaded first (`409 missing_blobs` lists the ones that are not).
 * The body is sent with Content-Length, at most MAX_COMMIT_BODY_BYTES (`411`, `413 too_large`).
 */
api.post(`${CLOUD_PROFILE}/revisions`, (c) =>
  signedIn(c, async (u, pool, session) => {
    const length = Number(c.req.header("content-length") ?? NaN);
    if (!Number.isSafeInteger(length) || length < 0) return apiError(c, 411, "length_required", "send the file list with Content-Length");
    if (length > MAX_COMMIT_BODY_BYTES) return apiError(c, 413, "too_large", `a file list has at most ${MAX_MANIFEST_BYTES} bytes`, { max_manifest_bytes: MAX_MANIFEST_BYTES });
    const b = await cloudBody<{ base_revision?: unknown; files?: unknown; device?: unknown }>(c);
    if (!b) return apiError(c, 400, "bad_request", 'send application/json {"base_revision": n, "files": [...]}');
    const base = b.base_revision;
    if (typeof base !== "number" || !Number.isSafeInteger(base) || base < 0) return apiError(c, 400, "bad_request", "base_revision must be the revision the device last synced, 0 for none");
    const parsed = parseFiles(b.files);
    if ("problem" in parsed) return apiError(c, 400, "bad_manifest", parsed.problem);
    const id = c.req.param("id");
    const res = await commitRevision(c.env, pool, u.id, id, { base, files: parsed.files, device: deviceName(b.device), clientId: session?.clientId ?? null });
    return commitAnswer(c, res);
  }),
);

/** Make an older revision the newest again; the ones after it stay in the history. Body (application/json): {"base_revision"?}. */
api.post(`${CLOUD_PROFILE}/revisions/:revision/restore`, (c) =>
  signedIn(c, async (u, pool, session) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    const b = await cloudBody<{ base_revision?: unknown; device?: unknown }>(c);
    if (!b) return apiError(c, 400, "bad_request", 'send application/json, {} or {"base_revision": n}');
    const base = b.base_revision === undefined || b.base_revision === null ? null : b.base_revision;
    if (base !== null && (typeof base !== "number" || !Number.isSafeInteger(base))) return apiError(c, 400, "bad_request", "base_revision must be a revision");
    const n = revisionParam(c, r.profile.revision);
    const old = n === null || n < 1 || n > r.profile.revision ? null : await readRevision(c.env, pool, r.profile.id, n);
    if (!old) return apiError(c, 404, "not_found", "no such revision; only the newest are kept");
    const res = await commitRevision(c.env, pool, u.id, r.profile.id, {
      base: base as number | null,
      files: old.list,
      device: deviceName(b.device),
      clientId: session?.clientId ?? null,
      restoredFrom: old.revision,
    });
    return commitAnswer(c, res);
  }),
);

/** Which files the profile lacks. Body: {"sha256": [...]}, at most 1000. */
api.post(`${CLOUD_PROFILE}/blobs/missing`, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    const b = await cloudBody<{ sha256?: unknown }>(c);
    const hashes = b?.sha256;
    if (!Array.isArray(hashes) || hashes.length > 1000 || !hashes.every((h) => typeof h === "string" && SHA256.test(h))) {
      return apiError(c, 400, "bad_request", 'send application/json {"sha256": [...]}, at most 1000 lowercase hex digests');
    }
    return c.json({ missing: await missingBlobs(pool, r.profile.id, hashes as string[]) }, 200, noStore);
  }),
);

/**
 * Upload a file's bytes, named by their sha256, with Content-Length. R2 checks them against it.
 * `201` stored, `200` the profile had them already; `409 upload_in_progress` while the same file
 * is being uploaded; `413 too_large`, `507 quota_exceeded`.
 */
api.put(`${CLOUD_PROFILE}/blobs/:sha256`, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    const sha256 = c.req.param("sha256");
    if (!SHA256.test(sha256)) return apiError(c, 400, "bad_request", "name the file by its sha256, 64 lowercase hex digits");
    const length = c.req.header("content-length");
    const size = length === undefined ? NaN : Number(length);
    if (!Number.isSafeInteger(size) || size < 0) return apiError(c, 411, "length_required", "send the file with Content-Length");
    if (size > MAX_FILE_BYTES) return apiError(c, 413, "too_large", `a file has at most ${MAX_FILE_BYTES} bytes`, { max_file_bytes: MAX_FILE_BYTES });
    const res = await putBlob(c.env, pool, u.id, r.profile.id, sha256, size, c.req.raw.body);
    if ("problem" in res) {
      if (res.problem === "quota") return apiError(c, 507, "quota_exceeded", "the account's cloud storage is full", { used_bytes: res.used, quota_bytes: res.quota });
      if (res.problem === "checksum") return apiError(c, 400, "checksum_mismatch", "the bytes do not have this sha256");
      if (res.problem === "busy") return apiError(c, 409, "upload_in_progress", "the same file is being uploaded; try again");
      if (res.problem === "gone") return apiError(c, 404, "not_found", "no such cloud profile");
      return apiError(c, 400, "size_mismatch", "the body is not Content-Length bytes");
    }
    return c.json({ sha256, size, stored: res.status === "created" }, res.status === "created" ? 201 : 200, noStore);
  }),
);

/** A blob's bytes, whole or a `Range`. */
function blobResponse(c: C, obj: R2ObjectBody, sha256: string, extra: Record<string, string> = {}) {
  const headers = new Headers({ "content-type": "application/octet-stream", "cache-control": "private, no-store", "accept-ranges": "bytes", "x-checksum-sha256": sha256, etag: `"${sha256}"`, ...extra });
  let status = 200;
  if (obj.range && c.req.header("range")) {
    const range = obj.range as { offset?: number; length?: number; suffix?: number };
    const offset = range.suffix !== undefined ? obj.size - range.suffix : (range.offset ?? 0);
    const length = range.suffix ?? range.length ?? obj.size - offset;
    headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set("content-length", String(length));
    status = 206;
  } else {
    headers.set("content-length", String(obj.size));
  }
  return new Response(obj.body, { status, headers });
}

api.get(`${CLOUD_PROFILE}/blobs/:sha256`, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    const sha256 = c.req.param("sha256");
    const obj = SHA256.test(sha256) ? await getBlob(c.env, pool, r.profile.id, sha256, c.req.header("range") ? c.req.raw.headers : undefined) : null;
    if (!obj) return apiError(c, 404, "not_found", "the profile has no such file");
    return blobResponse(c, obj, sha256);
  }),
);

/** Download a file by its path, from the newest revision or `?revision=`. For the web: an attachment. */
api.get(`${CLOUD_PROFILE}/files`, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await ownProfile(c, u, pool);
    if ("error" in r) return r.error;
    const path = c.req.query("path");
    if (pathProblem(path)) return apiError(c, 400, "bad_request", "path must name a file in the profile");
    const n = revisionParam(c, r.profile.revision);
    const rev = n === null || n > r.profile.revision ? null : await readRevision(c.env, pool, r.profile.id, n);
    if (!rev) return apiError(c, 404, "not_found", "no such revision; only the newest are kept");
    const file = rev.list.find((f) => f.path === path);
    const obj = file ? await getBlob(c.env, pool, r.profile.id, file.sha256, c.req.header("range") ? c.req.raw.headers : undefined) : null;
    if (!file || !obj) return apiError(c, 404, "not_found", `revision ${rev.revision} has no file ${path}`);
    const name = file.path.slice(file.path.lastIndexOf("/") + 1);
    const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
    return blobResponse(c, obj, file.sha256, {
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "content-security-policy": "sandbox",
      "x-content-type-options": "nosniff",
    });
  }),
);

// --- Short links (src/links.ts) ----------------------------------------------------------------

const LINK_MESSAGES: Record<LinkProblem, string> = {
  format: "an id is lowercase letters, digits and single hyphens, starting with a letter and ending with a letter or digit",
  reserved: "that id is reserved",
  too_short: "that id is too short",
  too_long: `an id has at most ${LINK_MAX} characters`,
};

function linkError(c: C, problem: LinkProblem, min = LINK_MIN) {
  const code = problem === "reserved" ? "reserved" : problem === "too_short" ? "too_short" : "bad_link";
  return apiError(c, 400, code, problem === "too_short" ? `ids need at least ${min} characters` : LINK_MESSAGES[problem], { problem, min_length: min });
}

const linkJson = (c: C, id: string, g: Pick<GizletRow, "repo"> & { visibility?: string }) => ({
  id,
  url: shortUrl(c.env, id),
  repo: g.repo,
  share_url: g.visibility && isWebHidden(g.visibility) ? null : `${c.env.SITE_ORIGIN}${pagePath(g.repo)}`,
});

/** Where a short link leads. A 404 says whether the id could be claimed (`available`). */
api.get("/api/v1/links/:id", async (c) => {
  const id = normalizeLinkId(c.req.param("id"));
  const problem = linkProblem(id);
  if (problem) return linkError(c, problem);
  const r = await resolveLink(c.env, id);
  if (!r) {
    const held = await getLink(c.env, id);
    const available = !held || (held.expires_at !== null && held.expires_at <= Date.now());
    return apiError(c, 404, "not_found", `${id} leads nowhere`, { available });
  }
  const expires = r.link.expires_at;
  return c.json({ ...linkJson(c, id, r.gizlet), current: expires === null, expires_at: expires ? new Date(expires).toISOString() : null }, 200, noStore);
});

const MY_LINK = `/api/v1/me/gizlets/${KEY}/link`;

/**
 * The gizlet the route names, if the user may set its link now: admin or maintain on GitHub, asked
 * live: with the user's token, or for a private repository (which that token cannot see) through
 * the app installed on it. A gizlet indexed without GitHub's repository id (read from the public
 * web) takes the id GitHub just gave, so its links are bound to the repository rather than its path.
 */
async function managedGizlet(c: C, u: MeUser, pool: AuthPool): Promise<{ gizlet: Pick<GizletRow, "repo" | "repository_id"> & { visibility?: string } } | { error: Response }> {
  const r = ref(c);
  if (!r) return { error: apiError(c, 400, "bad_request", "not a GitHub repository") };
  if (isHostedKey(r.key)) {
    const hosted = await getHosted(c.env, r.key);
    if (!hosted) return { error: apiError(c, 404, "not_found", `${r.key} is not a gizlet`) };
    if (hosted.owner_user_id !== u.id) return { error: apiError(c, 403, "forbidden", `only the owner of ${r.key} can set its Gizlet ID`) };
    const g = await getGizlet(c.env, r.key);
    if (g && isBlocked(g.visibility)) return { error: blockedError(c, g) };
    return { gizlet: g ?? { repo: hosted.repo, repository_id: hosted.repository_id } };
  }
  const g = await getGizlet(c.env, r.key);
  if (!g) return { error: apiError(c, 404, "not_found", `${r.key} is not a gizlet`) };
  if (isBlocked(g.visibility)) return { error: blockedError(c, g) };
  const account = u.githubLogin ? await githubAccount(pool, u.id) : null;
  if (!account) return { error: apiError(c, 403, "github_not_linked", "link GitHub first") };
  let id: number | null;
  const repo = { owner: g.owner, name: g.name_repo, key: g.repo };
  try {
    id = await canManage(c.env, account.token, repo, g.repository_id ?? null);
    if (id === null && Boolean(g.private)) {
      // The app is asked by login, which GitHub lets people change and others then take: use the
      // login the token's owner has now, once GitHub's id for them is the linked account's.
      const me = await githubUser(c.env, account.token);
      if (String(me.id) === account.githubId) id = await appCanManage(c.env, repo, me.login, g.repository_id ?? null);
    }
  } catch (e) {
    if (e instanceof UserTokenRejected) return { error: apiError(c, 403, "github_relink", "GitHub no longer accepts the linked account; link GitHub again") };
    throw e;
  }
  if (id === null) return { error: apiError(c, 403, "forbidden", `only admins and maintainers of ${g.owner}/${g.name_repo} can set its Gizlet ID`) };
  return { gizlet: await adoptRepositoryId(c.env, g, id) };
}

/** Body: {"id": "<short id>"}. Sets the gizlet's short link; its previous one keeps working for 30 days. */
api.put(MY_LINK, (c) =>
  signedIn(c, async (u, pool) => {
    const b = await c.req.json<{ id?: unknown }>().catch(() => null);
    if (typeof b?.id !== "string") return apiError(c, 400, "bad_request", 'body must be {"id": "<short id>"}');
    const id = normalizeLinkId(b.id);
    const min = minLengthOf(u.linkMinLength);
    const problem = linkProblem(id, min);
    if (problem) return linkError(c, problem, min);
    const m = await managedGizlet(c, u, pool);
    if ("error" in m) return m.error;
    const res = await claimLink(c.env, m.gizlet, id, u.id);
    if (!res.ok && res.code === "not_found") return apiError(c, 404, "not_found", "gizlet is not indexed");
    if (!res.ok) return apiError(c, 409, "taken", `${id} is taken`);
    return c.json(linkJson(c, id, m.gizlet), 200, noStore);
  }),
);

/** Remove the gizlet's short link; it keeps working, and stays the gizlet's, for 30 days. */
api.delete(MY_LINK, (c) =>
  signedIn(c, async (u, pool) => {
    const m = await managedGizlet(c, u, pool);
    if ("error" in m) return m.error;
    const id = await releaseLink(c.env, m.gizlet);
    if (!id) return apiError(c, 404, "not_found", `${m.gizlet.repo} has no short link`);
    return c.body(null, 204);
  }),
);

// --- Ratings -----------------------------------------------------------------------------------

const ratingOf = (g: Pick<GizletRow, "rating_count" | "rating_sum">) => ({ average: ratingAverage(g.rating_count, g.rating_sum), count: g.rating_count });

/** The user's ratings, newest first. */
api.get("/api/v1/me/ratings", (c) =>
  signedIn(c, async (u) => {
    const results = await queryAll<{ repo: string; stars: number; updated_at: Date }>(
      pgWrite(c.env),
      "SELECT repo, stars, updated_at FROM ratings WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 200",
      [u.id],
    );
    return c.json({ ratings: results.map((r) => ({ repo: r.repo, stars: r.stars, updated_at: new Date(toMs(r.updated_at)).toISOString() })) }, 200, { "cache-control": "no-store" });
  }),
);

const RATING = `/api/v1/me/ratings/${KEY}`;

/** The gizlet a rating/like/comment is for: indexed, released and visible on the web. */
async function rateable(c: C): Promise<{ gizlet: GizletRow } | { error: Response }> {
  const r = ref(c);
  if (!r) return { error: apiError(c, 400, "bad_request", "not a GitHub repository") };
  const g = await getGizlet(c.env, r.key);
  if (!g?.latest_tag) return { error: apiError(c, 404, "not_found", `${r.key} is not a gizlet`) };
  if (isWebHidden(g.visibility)) return { error: webHiddenError(c, g) };
  return { gizlet: g };
}

api.get(RATING, (c) =>
  signedIn(c, async (u) => {
    const r = await rateable(c);
    if ("error" in r) return r.error;
    const mine = await queryOne<{ stars: number }>(pgWrite(c.env), "SELECT stars FROM ratings WHERE repo = $1 AND user_id = $2", [r.gizlet.repo, u.id]);
    return c.json({ repo: r.gizlet.repo, stars: mine?.stars ?? null, rating: ratingOf(r.gizlet) }, 200, { "cache-control": "no-store" });
  }),
);

/** Body: {"stars": 1-5}. One rating per account; rating again replaces it. Developers cannot rate their own gizlets. */
api.put(RATING, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await rateable(c);
    if ("error" in r) return r.error;
    const b = await c.req.json<{ stars?: unknown }>().catch(() => null);
    const stars = b?.stars;
    if (typeof stars !== "number" || !Number.isInteger(stars) || stars < 1 || stars > 5) return apiError(c, 400, "bad_request", 'body must be {"stars": 1-5}');
    if (isHostedKey(r.gizlet.repo)) {
      const h = await queryOne<{ owner_user_id: string | null }>(pgWrite(c.env), "SELECT owner_user_id FROM hosted_gizlets WHERE repo = $1", [r.gizlet.repo]);
      if (h?.owner_user_id === u.id) return apiError(c, 403, "own_gizlet", "you cannot rate your own gizlet");
    } else if (u.githubLogin && u.githubLogin.toLowerCase() === r.gizlet.owner.toLowerCase()) {
      return apiError(c, 403, "own_gizlet", "you cannot rate your own gizlet");
    }
    const nowDate = new Date();
    const previous = await withTransaction(c.env, async (client) => {
      const prev = await queryOne<{ stars: number }>(client, "SELECT stars FROM ratings WHERE repo = $1 AND user_id = $2", [r.gizlet.repo, u.id]);
      await client.query(
        `INSERT INTO ratings (repo, user_id, stars, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)
         ON CONFLICT (repo, user_id) DO UPDATE SET stars = EXCLUDED.stars, updated_at = EXCLUDED.updated_at`,
        [r.gizlet.repo, u.id, stars, nowDate],
      );
      await rescore(c.env, r.gizlet.repo, client);
      return prev?.stars ?? null;
    });
    if (previous !== stars) {
      const repo = r.gizlet.repo;
      // Asked before answering: the database connection closes with the request.
      const author = await authorOf(c.env, pool, u, repo);
      logEvent(c.env, c.executionCtx, { action: previous === null ? "rate" : "rerate", repo, actor: actorOf(u), detail: { stars, previous }, author });
    }
    const g = (await getGizlet(c.env, r.gizlet.repo))!;
    return c.json({ repo: g.repo, stars, rating: ratingOf(g), score: g.score }, 200, { "cache-control": "no-store" });
  }),
);

api.delete(RATING, (c) =>
  signedIn(c, async (u) => {
    const r = ref(c);
    if (!r) return apiError(c, 400, "bad_request", "not a GitHub repository");
    await withTransaction(c.env, async (client) => {
      await client.query("DELETE FROM ratings WHERE repo = $1 AND user_id = $2", [r.key, u.id]);
      await rescore(c.env, r.key, client);
    });
    return c.body(null, 204);
  }),
);

// --- Likes and comments (src/community.ts) ----------------------------------------------------

/** The user's likes, newest first: the repositories. */
api.get("/api/v1/me/likes", (c) => signedIn(c, async (u) => c.json({ likes: await myLikes(c.env, u.id) }, 200, noStore)));

const LIKE = `/api/v1/me/likes/${KEY}`;

/** Like a gizlet that is not taken down; liking it again changes nothing. Answered with its likes. */
api.put(LIKE, (c) =>
  signedIn(c, async (u, pool) => {
    const r = await rateable(c);
    if ("error" in r) return r.error;
    const { likes, changed } = await setLike(c.env, r.gizlet.repo, u.id, true);
    const repo = r.gizlet.repo;
    // Asked before answering: the database connection closes with the request.
    if (changed) logEvent(c.env, c.executionCtx, { action: "like", repo, actor: actorOf(u), author: await authorOf(c.env, pool, u, repo) });
    return c.json({ repo: r.gizlet.repo, liked: true, likes }, 200, noStore);
  }),
);

/** Take a like back, also of a gizlet taken down since. */
api.delete(LIKE, (c) =>
  signedIn(c, async (u) => {
    const r = ref(c);
    if (!r) return apiError(c, 400, "bad_request", "not a GitHub repository");
    const { likes, changed } = await setLike(c.env, r.key, u.id, false);
    if (changed) logEvent(c.env, c.executionCtx, { action: "unlike", repo: r.key, actor: actorOf(u) });
    return c.json({ repo: r.key, liked: false, likes }, 200, noStore);
  }),
);

// --- Bookmarks (src/bookmarks.ts) -------------------------------------------------------------

/** Browser cookie sessions (not Bearer/device/API-key callers) must carry a matching same-site Origin. */
function cookieMutationOriginBlocked(c: C, session: MeSession | null): boolean {
  if (c.req.header("authorization") || !session || session.clientId) return false;
  const origin = c.req.header("origin");
  return !origin || (origin !== linkOrigin(c.env, c.req.raw) && origin !== c.env.SITE_ORIGIN);
}

/** The user's private bookmarks, newest first: canonical lowercase repository keys. */
api.get("/api/v1/me/bookmarks", (c) =>
  signedIn(c, async (u) => c.json({ bookmarks: await listBookmarks(c.env, u.id) }, 200, noStore)),
);

/** Merge a browser's local bookmarks into the signed-in account in one atomic transaction. */
api.post("/api/v1/me/bookmarks/merge", (c) =>
  signedIn(c, async (u, _pool, session) => {
    if (cookieMutationOriginBlocked(c, session)) return apiError(c, 403, "invalid_origin", "Use this site to manage bookmarks.");
    if (notJson(c)) return apiError(c, 400, "bad_request", "send application/json");
    const b = await c.req.json<{ repos?: unknown }>().catch(() => null);
    if (!b || !Array.isArray(b.repos) || b.repos.length > MAX_BOOKMARKS || !b.repos.every((item) => typeof item === "string")) {
      return apiError(c, 400, "bad_request", `body must be {"repos": string[]} with at most ${MAX_BOOKMARKS} entries`);
    }
    const merged = await mergeBookmarks(c.env, u.id, b.repos);
    return c.json(merged, 200, noStore);
  }),
);

const BOOKMARK = `/api/v1/me/bookmarks/${KEY}`;

/** Save a gizlet privately to the signed-in account (idempotent; does not affect public likes or Fame). */
api.put(BOOKMARK, (c) =>
  signedIn(c, async (u, _pool, session) => {
    if (cookieMutationOriginBlocked(c, session)) return apiError(c, 403, "invalid_origin", "Use this site to manage bookmarks.");
    const r = await rateable(c);
    if ("error" in r) return r.error;
    if (r.gizlet.kind === "runtime") return apiError(c, 400, "bad_request", "runtimes cannot be bookmarked");
    const res = await addBookmark(c.env, u.id, r.gizlet.repo);
    if ("problem" in res) {
      if (res.problem === "too_many_bookmarks") {
        return apiError(c, 409, "too_many_bookmarks", `You may save at most ${MAX_BOOKMARKS} gizlets.`, { max: MAX_BOOKMARKS });
      }
      return apiError(c, 404, "not_found", `${r.gizlet.repo} is not a gizlet`);
    }
    return c.json({ repo: r.gizlet.repo, bookmarked: true }, 200, noStore);
  }),
);

/** Remove a private bookmark, including for a gizlet that has since been unpublished or blocked. */
api.delete(BOOKMARK, (c) =>
  signedIn(c, async (u, _pool, session) => {
    if (cookieMutationOriginBlocked(c, session)) return apiError(c, 403, "invalid_origin", "Use this site to manage bookmarks.");
    const r = ref(c);
    if (!r) return apiError(c, 400, "bad_request", "not a GitHub repository");
    await removeBookmark(c.env, u.id, r.key);
    return c.json({ repo: r.key, bookmarked: false }, 200, noStore);
  }),
);

const MY_COMMENTS = `/api/v1/me/comments/${KEY}`;

/** Ids of the user's comments on a gizlet, which they may delete. */
api.get(MY_COMMENTS, (c) =>
  signedIn(c, async (u) => {
    const r = ref(c);
    if (!r) return apiError(c, 400, "bad_request", "not a GitHub repository");
    return c.json({ repo: r.key, comments: await myComments(c.env, r.key, u.id) }, 200, noStore);
  }),
);

const COMMENT_PROBLEMS: Record<CommentProblem, [400 | 404 | 409 | 429, string]> = {
  empty: [400, "write something"],
  too_long: [400, "a comment has at most 2000 characters"],
  rate_limited: [429, "too many comments; try again in a few minutes"],
  no_parent: [404, "the comment to reply to is gone"],
  thread_full: [409, "this comment has as many replies as it can take; start a new comment"],
};

/**
 * Comment on a gizlet that is not taken down. Body: {"body": "...", "parent_id"?: n}, sent as
 * application/json (so another site's form cannot post one). Comments by the gizlet's developers
 * are marked as theirs (src/fame.ts authorOf: its owner, or an admin or maintainer of its repository
 * as GitHub answers for the linked account).
 */
api.post(MY_COMMENTS, (c) =>
  signedIn(c, async (u, pool) => {
    if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) return apiError(c, 400, "bad_request", "send application/json");
    const r = await rateable(c);
    if ("error" in r) return r.error;
    const b = await c.req.json<{ body?: unknown; parent_id?: unknown }>().catch(() => null);
    if (typeof b?.body !== "string") return apiError(c, 400, "bad_request", 'body must be {"body": "<text>", "parent_id"?: <id>}');
    const parentId = b.parent_id === undefined || b.parent_id === null ? null : Number(b.parent_id);
    if (parentId !== null && !Number.isSafeInteger(parentId)) return apiError(c, 400, "bad_request", "parent_id must be a comment id");
    // Asked of GitHub each time, so a new maintainer's comment is marked at once.
    const developer = await authorOf(c.env, pool, u, r.gizlet.repo, { fresh: true });
    const res = await addComment(c.env, {
      repo: r.gizlet.repo,
      userId: u.id,
      name: u.name || u.githubLogin || "?",
      image: u.image ?? null,
      github: u.githubLogin ?? null,
      developer,
      body: b.body,
      parentId,
    });
    if ("problem" in res) {
      const [status, message] = COMMENT_PROBLEMS[res.problem];
      return apiError(c, status, res.problem, message);
    }
    const comment = res.comment;
    logEvent(c.env, c.executionCtx, {
      action: "comment",
      repo: r.gizlet.repo,
      actor: actorOf(u),
      detail: { comment_id: comment.id, parent_id: comment.parent_id },
      author: developer,
      reply: comment.parent_id !== null,
    });
    return c.json(res.comment, 201, noStore);
  }),
);

/** Delete one of the user's comments. */
api.delete("/api/v1/me/comments/:id", (c) =>
  signedIn(c, async (u) => {
    const id = Number(c.req.param("id"));
    const deleted = Number.isSafeInteger(id) ? await deleteComment(c.env, id, u.id) : null;
    if (!deleted) return apiError(c, 404, "not_found", "no such comment of yours");
    logEvent(c.env, c.executionCtx, { action: "uncomment", repo: deleted.repo, actor: actorOf(u), detail: { comment_id: id, parent_id: deleted.parent_id } });
    return c.body(null, 204);
  }),
);

// --- Input: the account's keyboard and controller mapping -----------------------------------------

const MAX_INPUT_BYTES = 16 * 1024;

/** The account's mapping (device-input's input.json), or null for Gizlet's defaults. */
api.get("/api/v1/me/input", (c) =>
  signedIn(c, async (u) => {
    const row = await queryOne<{ mapping: unknown; updated_at: Date }>(
      pgWrite(c.env),
      "SELECT mapping, updated_at FROM input_mappings WHERE user_id = $1",
      [u.id],
    );
    return c.json({ mapping: row ? asJson(row.mapping, null) : null, updated_at: row ? new Date(toMs(row.updated_at)).toISOString() : null }, 200, noStore);
  }),
);

/**
 * Save the mapping: `{ "mapping": <input.json> }`. It is stored as device-input reads it: every
 * target listed, reserved keys dropped, dead zones clamped. A mapping equal to the defaults is
 * removed, as the Launchers do.
 */
api.put("/api/v1/me/input", (c) =>
  signedIn(c, async (u) => {
    const body = await c.req.text();
    if (body.length > MAX_INPUT_BYTES) return apiError(c, 413, "too_large", "a mapping is at most 16 KiB");
    let mapping: unknown;
    try {
      mapping = (JSON.parse(body) as { mapping?: unknown }).mapping;
    } catch {
      return apiError(c, 400, "bad_json", "send {\"mapping\": {\"version\": 1, ...}}");
    }
    if (typeof mapping !== "object" || mapping === null || Array.isArray(mapping) || (mapping as { version?: unknown }).version !== 1) {
      return apiError(c, 400, "bad_mapping", "mapping must be an input.json object with \"version\": 1");
    }
    const normalized = normalizeMapping(mapping);
    if (normalized === null) {
      await pgWrite(c.env).query("DELETE FROM input_mappings WHERE user_id = $1", [u.id]);
      return c.json({ mapping: null, updated_at: null }, 200, noStore);
    }
    const now = Date.now();
    await pgWrite(c.env).query(
      `INSERT INTO input_mappings (user_id, mapping, updated_at) VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (user_id) DO UPDATE SET mapping = EXCLUDED.mapping, updated_at = EXCLUDED.updated_at`,
      [u.id, JSON.stringify(normalized), fromMs(now)],
    );
    return c.json({ mapping: normalized, updated_at: new Date(now).toISOString() }, 200, noStore);
  }),
);

/** Back to Gizlet's defaults. */
api.delete("/api/v1/me/input", (c) =>
  signedIn(c, async (u) => {
    await pgWrite(c.env).query("DELETE FROM input_mappings WHERE user_id = $1", [u.id]);
    return c.json({ mapping: null, updated_at: null }, 200, noStore);
  }),
);

// --- Wants: handhelds people ask Gizlet OS to support -------------------------------------------

/** The handhelds the user wants, newest first. */
api.get("/api/v1/me/wants", (c) => signedIn(c, async (u) => c.json({ wants: await myWants(c.env, u.id) }, 200, noStore)));

const WANT = "/api/v1/me/wants/:handheld";

async function wantState(c: C, id: string, wanted: boolean) {
  const row = await queryOne<{ n: number }>(pgWrite(c.env), "SELECT COUNT(*) AS n FROM wants WHERE handheld = $1", [id]);
  return c.json({ handheld: id, wanted, wants: row?.n ?? 0 }, 200, { "cache-control": "no-store" });
}

/** Want a handheld that is not supported yet. Wanting it again changes nothing. */
api.put(WANT, (c) =>
  signedIn(c, async (u) => {
    const id = c.req.param("handheld");
    const entry = findCatalogHandheld(id);
    if (!entry) return apiError(c, 404, "not_found", `no handheld ${id}; see GET /api/v1/handhelds?status=unpicked`);
    if (findHandheld(id)?.status === "supported") return apiError(c, 409, "supported", `${entry.name} is supported already: ${c.env.SITE_ORIGIN}/install/${id}`);
    await pgWrite(c.env).query(
      "INSERT INTO wants (handheld, user_id, created_at) VALUES ($1, $2, $3) ON CONFLICT (handheld, user_id) DO NOTHING",
      [id, u.id, new Date()],
    );
    return wantState(c, id, true);
  }),
);

/** Take a want back, also once the handheld is supported. */
api.delete(WANT, (c) =>
  signedIn(c, async (u) => {
    const id = c.req.param("handheld");
    if (!findCatalogHandheld(id)) return apiError(c, 404, "not_found", `no handheld ${id}; see GET /api/v1/handhelds?status=unpicked`);
    await pgWrite(c.env).query("DELETE FROM wants WHERE handheld = $1 AND user_id = $2", [id, u.id]);
    return wantState(c, id, false);
  }),
);

// --- Blog helpful marks (src/blog.ts) -----------------------------------------------------------

/** Published blog posts the signed-in user marked helpful, newest first: their published slugs. */
api.get("/api/v1/me/blog/helpful", (c) => signedIn(c, async (u) => c.json({ helpful: await myHelpfulPosts(c.env, u.id) }, 200, noStore)));

const BLOG_HELPFUL = "/api/v1/me/blog/helpful/:slug{[a-z0-9-]{1,80}}";

/** Whether the signed-in user marked a published post helpful, and its count. */
api.get(BLOG_HELPFUL, (c) =>
  signedIn(c, async (u) => {
    const state = await postHelpfulState(c.env, c.req.param("slug"), u.id);
    return state ? c.json(state, 200, noStore) : apiError(c, 404, "not_found", "no such published post");
  }),
);

/** Mark a published post as helpful; marking it again changes nothing. */
api.put(BLOG_HELPFUL, (c) =>
  signedIn(c, async (u) => {
    const saved = await setPostHelpful(c.env, c.req.param("slug"), u.id, true);
    return saved
      ? c.json({ slug: saved.slug, helpful: true, helpful_count: saved.helpful_count }, 200, noStore)
      : apiError(c, 404, "not_found", "no such published post");
  }),
);

/** Remove a helpful mark from a published post. */
api.delete(BLOG_HELPFUL, (c) =>
  signedIn(c, async (u) => {
    const saved = await setPostHelpful(c.env, c.req.param("slug"), u.id, false);
    return saved
      ? c.json({ slug: saved.slug, helpful: false, helpful_count: saved.helpful_count }, 200, noStore)
      : apiError(c, 404, "not_found", "no such published post");
  }),
);
/** Writes take application/json only, so another site's form cannot post one. */
const notJson = (c: C) => !(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json");

/** The JSON body, or null; writes take application/json only, so another site's form cannot post one. */
const jsonBody = async (c: C): Promise<Record<string, unknown> | null> => (notJson(c) ? null : ((await c.req.json().catch(() => null)) as Record<string, unknown> | null));

// --- Local test & fixture hooks (DEV_HOST_OVERRIDE=1 only; 404 in production) --------------------
// Production staff & operator mutations live exclusively in gizlet/gizlet-dashboard (dashboard.gizlet.io).

api.use("/api/v1/dev/*", async (c, next) => {
  if (c.env.DEV_HOST_OVERRIDE !== "1") {
    return apiError(c, 404, "not_found", `no route for ${c.req.method} ${new URL(c.req.url).pathname}`);
  }
  await next();
});

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const VISIBILITY_ALIASES: Record<string, Visibility> = { listing: "listed", unlisted: "published" };

function optMeta(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

function parseTakedownOptions(
  b: { reason?: unknown; dmca?: unknown; takedown_kind?: unknown; claimant?: unknown; reference?: unknown } | null,
  v: unknown,
): { reason: string | null; record: { kind: TakedownKind; claimant: string | null; reference: string | null; reason: string | null } | null } | { error: string } {
  const reason = optMeta(b?.reason, 500);
  const claimant = optMeta(b?.claimant, 200);
  const reference = optMeta(b?.reference, 120);
  const rawKind = b?.takedown_kind;
  if (rawKind !== undefined && !TAKEDOWN_KINDS.includes(rawKind as TakedownKind)) {
    return { error: `takedown_kind must be ${TAKEDOWN_KINDS.join(", ")}` };
  }
  const removing = v === "unpublished" || v === "blocked";
  if (!removing) return { reason, record: null };
  const isDmca = rawKind === "dmca" || b?.dmca === true || Boolean(claimant) || Boolean(reference) || /\bdmca\b|\bcopyright\b|\binfringement\b/i.test(reason ?? "");
  const kind: TakedownKind | null = rawKind ? (rawKind as TakedownKind) : isDmca ? "dmca" : null;
  return { reason, record: kind ? { kind, claimant, reference, reason } : null };
}

function devPostInput(c: C, b: Record<string, unknown> | null): PostInput | Response {
  if (!b) return apiError(c, 400, "bad_request", "send application/json");
  const input = parsePostInput(b);
  if (isPostProblem(input)) {
    const message = {
      bad_slug: `slug must be lowercase letters, digits and single hyphens, and not one of ${RESERVED_SLUGS.join(", ")}`, no_title: "title is required",
      bad_value: input.field === "category" ? `category must be one of ${BLOG_CATEGORIES.join(", ")}` : `invalid ${input.field}`, too_long: `${input.field} is too long`,
    }[input.code];
    return apiError(c, 400, input.code, message, { field: input.field });
  }
  return input;
}

async function devPostWrite(c: C, write: () => Promise<PostWrite | PostRow | null>, status: 200 | 201 = 200): Promise<Response> {
  let w: PostWrite | PostRow | null;
  try {
    w = await write();
  } catch (e) {
    if (isPgCode(e, "23505")) w = { problem: "slug_taken" };
    else throw e;
  }
  const post = w && "problem" in w ? null : w && "post" in w ? w.post : w;
  if (post) return c.json(postJson(c.env, post), status, noStore);
  const problem = w && "problem" in w ? w.problem : "not_found";
  if (problem === "stale") return apiError(c, 409, "stale", "stale revision");
  if (problem === "slug_taken") return apiError(c, 409, "slug_taken", "another post has this slug", { field: "slug" });
  return apiError(c, 404, "not_found", "no such post");
}

api.post("/api/v1/dev/blog/posts", async (c) => {
  const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const input = devPostInput(c, b);
  if (input instanceof Response) return input;
  const { category } = input;
  if (!category) return apiError(c, 400, "no_category", `category is required: one of ${BLOG_CATEGORIES.join(", ")}`, { field: "category" });
  const authorId = typeof b?.author_id === "string" ? b.author_id : "dev-fixture";
  return devPostWrite(c, () => createPost(c.env, { ...input, category }, authorId), 201);
});

api.post("/api/v1/dev/blog/posts/:id{[0-9]{1,15}}/publish", async (c) => {
  const b = (await c.req.json<{ revision?: unknown }>().catch(() => null)) ?? {};
  const rev = typeof b.revision === "number" && Number.isSafeInteger(b.revision) && b.revision > 0 ? b.revision : 1;
  return devPostWrite(c, () => publishPost(c.env, Number(c.req.param("id")), rev, "dev-fixture"));
});

api.delete("/api/v1/dev/blog/posts/:id{[0-9]{1,15}}", async (c) =>
  (await deletePost(c.env, Number(c.req.param("id")))) ? c.body(null, 204) : apiError(c, 404, "not_found", "no such post"),
);

api.put("/api/v1/dev/blog/featured", async (c) => {
  const b = await c.req.json<{ featured?: unknown }>().catch(() => null);
  const ids = b?.featured;
  if (!Array.isArray(ids) || ids.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) {
    return apiError(c, 400, "bad_request", 'body must be {"featured": [<post id>, ...]}');
  }
  if (ids.length > FEATURED_MAX) return apiError(c, 400, "too_long", `at most ${FEATURED_MAX} posts can be pinned`);
  return c.json({ featured: await setFeatured(c.env, ids) }, 200, noStore);
});

api.post("/api/v1/dev/blog/images", async (c) => {
  if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("image/")) return apiError(c, 400, "bad_request", "image/* content type required");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length || bytes.length > BLOG_IMAGE_MAX_BYTES) return apiError(c, 400, "bad_image", "invalid image size");
  const image = await storeBlogImage(c.env, bytes);
  if (!image) return apiError(c, 400, "bad_image", "unsupported image format");
  return c.json(image, 201, noStore);
});

api.put("/api/v1/dev/blog/posts/:id/assets/:name", async (c) => {
  const postId = c.req.param("id");
  const name = c.req.param("name");
  if (!BLOG_POST_ID.test(postId)) return apiError(c, 400, "bad_request", "invalid post id");
  const contentType = blogAssetContentType(name);
  if (!contentType) return apiError(c, 400, "bad_asset_name", "invalid or unsupported asset filename");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length || bytes.length > BLOG_ASSET_MAX_BYTES) return apiError(c, 400, "bad_request", "invalid asset size");
  await c.env.BUCKET.put(blogAssetKey(postId, name), bytes, { httpMetadata: { contentType } });
  return c.json({ name, path: blogAssetPath(postId, name), size_bytes: bytes.length, content_type: contentType }, 201, noStore);
});

api.delete("/api/v1/dev/blog/posts/:id/assets/:name", async (c) => {
  const postId = c.req.param("id");
  const name = c.req.param("name");
  if (!BLOG_POST_ID.test(postId) || !blogAssetContentType(name)) return apiError(c, 400, "bad_request", "invalid post id or asset name");
  await c.env.BUCKET.delete(blogAssetKey(postId, name));
  return c.body(null, 204);
});

api.put("/api/v1/dev/handhelds/:handheld/port", async (c) => {
  const id = c.req.param("handheld");
  const device = findCatalogHandheld(id);
  if (!device) return apiError(c, 404, "not_found", "handheld is not in the catalog");
  if (findHandheld(id)?.status === "supported") return apiError(c, 409, "supported", `${device.name} is supported already`);
  const body = await c.req.json<{ progress?: unknown; estimated_release_date?: unknown }>().catch(() => null);
  const progress = body?.progress;
  const estimate = body?.estimated_release_date;
  if (estimate !== undefined && estimate !== null && !isCalendarDate(estimate)) {
    return apiError(c, 400, "bad_request", "estimated_release_date must be a date in YYYY-MM-DD format or null");
  }
  if (progress !== "developing" && progress !== "voting" && progress !== "unpicked") {
    return apiError(c, 400, "bad_request", "progress must be developing, voting or unpicked");
  }
  if (progress !== "developing" && estimate) {
    return apiError(c, 400, "bad_request", "only a developing handheld can have an estimated release date");
  }
  const port = await queryOne<{ estimated_release_date: string | null }>(
    pgWrite(c.env),
    `INSERT INTO handheld_ports (handheld, progress, estimated_release_date) VALUES ($1, $2, $3)
     ON CONFLICT (handheld) DO UPDATE SET progress = EXCLUDED.progress,
       estimated_release_date = CASE WHEN $4 THEN EXCLUDED.estimated_release_date ELSE handheld_ports.estimated_release_date END
     RETURNING estimated_release_date`,
    [id, progress, estimate ?? null, progress !== "developing" || estimate !== undefined],
  );
  return c.json({ handheld: id, progress, estimated_release_date: port?.estimated_release_date ?? null });
});

const DEV_GIZLET = `/api/v1/dev/gizlets/${KEY}`;

api.post(`${DEV_GIZLET}/awesome`, async (c) => {
  const r = ref(c);
  const existing = r ? await getGizlet(c.env, r.key) : null;
  if (!r || !existing) return apiError(c, 404, "not_found", "gizlet is not indexed");
  const b = await c.req.json<{ awesome?: unknown }>().catch(() => null);
  if (typeof b?.awesome !== "boolean") return apiError(c, 400, "bad_request", "awesome must be a boolean");
  if (existing.kind === "runtime") return apiError(c, 400, "bad_request", "runtimes cannot be marked awesome");
  if (b.awesome && Boolean(existing.requires_local_assets)) {
    return apiError(c, 400, "bad_request", "gizlets requiring local assets cannot be marked awesome");
  }
  await queryExec(pgWrite(c.env), "UPDATE gizlets SET awesome = $2 WHERE repo = $1", [r.key, b.awesome]);
  return c.json({ repo: r.key, awesome: b.awesome });
});

api.post(`${DEV_GIZLET}/hero`, async (c) => {
  const r = ref(c);
  const existing = r ? await getGizlet(c.env, r.key) : null;
  if (!r || !existing) return apiError(c, 404, "not_found", "gizlet is not indexed");
  const b = await c.req.json<{ hero?: unknown }>().catch(() => null);
  if (typeof b?.hero !== "boolean") return apiError(c, 400, "bad_request", "hero must be a boolean");
  if (existing.kind === "runtime") return apiError(c, 400, "bad_request", "runtimes cannot be marked hero");
  if (b.hero && Boolean(existing.requires_local_assets)) {
    return apiError(c, 400, "bad_request", "gizlets requiring local assets cannot be marked hero");
  }
  await queryExec(pgWrite(c.env), "UPDATE gizlets SET hero = $2 WHERE repo = $1", [r.key, b.hero]);
  return c.json({ repo: r.key, hero: b.hero });
});

api.post(`${DEV_GIZLET}/visibility`, async (c) => {
  const r = ref(c);
  const existing = r ? await getGizlet(c.env, r.key) : null;
  if (!r || !existing) return apiError(c, 404, "not_found", "gizlet is not indexed");
  const b = await c.req.json<{ visibility?: string; reason?: unknown; dmca?: unknown; takedown_kind?: unknown; claimant?: unknown; reference?: unknown }>().catch(() => null);
  const v = VISIBILITY_ALIASES[b?.visibility ?? ""] ?? b?.visibility;
  if (v !== "auto" && !VISIBILITIES.includes(v as Visibility)) return apiError(c, 400, "bad_request", `visibility must be ${VISIBILITIES.join(", ")} or auto`);
  const td = parseTakedownOptions(b, v);
  if ("error" in td) return apiError(c, 400, "bad_request", td.error);
  await withAuth(c, ({ pool }) => setVisibility(c.env, r.key, v as Visibility | "auto", td.reason, { pool }));
  const takedown = td.record ? await recordTakedown(c.env, existing, { ...td.record, visibility: v as "unpublished" | "blocked", actor: "dev-fixture" }) : null;
  const g = (await getGizlet(c.env, r.key))!;
  return c.json({
    repo: g.repo,
    visibility: shownVisibility(g),
    visibility_reason: shownReason(g),
    locked: Boolean(g.visibility_locked),
    publish: Boolean(g.publish),
    ...(takedown ? { takedown, repeat_infringer_count: takedown.strikeCount, repeat_infringer: takedown.repeatInfringer } : {}),
  });
});

api.post(`${DEV_GIZLET}/dmca`, async (c) => {
  const r = ref(c);
  const existing = r ? await getGizlet(c.env, r.key) : null;
  if (!r || !existing) return apiError(c, 404, "not_found", "gizlet is not indexed");
  const b = await c.req.json<{ visibility?: unknown; reason?: unknown; claimant?: unknown; reference?: unknown }>().catch(() => null);
  const v = b?.visibility === undefined ? "unpublished" : b.visibility;
  if (v !== "unpublished" && v !== "blocked") return apiError(c, 400, "bad_request", "visibility must be unpublished or blocked");
  const reason = optMeta(b?.reason, 500) ?? "DMCA copyright takedown notice";
  const claimant = optMeta(b?.claimant, 200);
  const reference = optMeta(b?.reference, 120);
  await withAuth(c, ({ pool }) => setVisibility(c.env, r.key, v, reason, { pool }));
  const takedown = await recordTakedown(c.env, existing, { kind: "dmca", visibility: v, claimant, reference, reason, actor: "dev-fixture" });
  const g = (await getGizlet(c.env, r.key))!;
  return c.json({
    repo: g.repo,
    visibility: shownVisibility(g),
    visibility_reason: shownReason(g),
    contact_email: DMCA_EMAIL,
    takedown,
    repeat_infringer_count: takedown.strikeCount,
    repeat_infringer: takedown.repeatInfringer,
  });
});

api.get("/api/v1/dev/dmca", async (c) => {
  const repo = c.req.query("repo")?.trim().toLowerCase() || undefined;
  const ownerKey = c.req.query("owner")?.trim().toLowerCase() || undefined;
  const activeOnly = c.req.query("active") === "1";
  const data = await listTakedowns(c.env, { repo, ownerKey, activeOnly });
  return c.json({ contact_email: DMCA_EMAIL, ...data });
});

api.delete("/api/v1/dev/comments/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const deleted = Number.isSafeInteger(id) ? await deleteComment(c.env, id, null) : null;
  if (!deleted) return apiError(c, 404, "not_found", "no such comment");
  logEvent(c.env, c.executionCtx, {
    action: "uncomment",
    repo: deleted.repo,
    actor: deleted.user_id
      ? { id: deleted.user_id, name: deleted.author_name, image: deleted.author_image, github: deleted.author_github, handle: null }
      : null,
    detail: { comment_id: id, parent_id: deleted.parent_id, by: "staff" },
  });
  return c.body(null, 204);
});

api.put("/api/v1/dev/seasons/:number", async (c) => {
  const number = Number(c.req.param("number"));
  if (!Number.isSafeInteger(number) || number < 1) return apiError(c, 400, "bad_request", "season must be a number from 1");
  const b = await c.req.json<{ starts_at?: unknown; tiers?: unknown }>().catch(() => null);
  const startsAt = typeof b?.starts_at === "string" ? Date.parse(b.starts_at) : Number.NaN;
  if (!Number.isFinite(startsAt)) return apiError(c, 400, "bad_request", 'body must be {"starts_at": "<ISO 8601>", "tiers"?: [...]}');
  let tiers: number[] | null = null;
  if (b?.tiers !== undefined) {
    tiers = parseThresholds(JSON.stringify(b.tiers));
    if (JSON.stringify(tiers) !== JSON.stringify(b.tiers)) return apiError(c, 400, "bad_request", `tiers must be ${TIERS.length} rising numbers starting at 0`);
  }
  const res = await scheduleSeason(c.env, number, startsAt, tiers);
  if (res === "not_next") return apiError(c, 409, "not_next", "only the season after the newest can be scheduled");
  if (res === "started") return apiError(c, 409, "started", "this season has started");
  if (res === "too_early") return apiError(c, 400, "too_early", "a season starts in the future, after the one before it");
  if (res === "too_late") return apiError(c, 400, "too_late", "a season starts before the one scheduled after it");
  return c.json({ seasons: (await listSeasons(c.env)).map((s) => seasonJson(s)) });
});

api.post("/api/v1/dev/fame/maintain", (c) => withAuth(c, async ({ pool }) => c.json(await maintainFame(c.env, pool, authorCheck(c.env, pool)), 200, noStore)));

api.put("/api/v1/dev/links/:id", async (c) => {
  const id = normalizeLinkId(c.req.param("id"));
  const problem = linkProblem(id);
  if (problem) return linkError(c, problem);
  const b = await c.req.json<{ repo?: unknown }>().catch(() => null);
  const r = typeof b?.repo === "string" ? parseRepoAddress(b.repo) : null;
  if (!r) return apiError(c, 400, "bad_request", 'body must be {"repo": "github.com/<owner>/<repo>"}');
  let g = await getGizlet(c.env, r.key);
  if (!g) return apiError(c, 404, "not_found", "gizlet is not indexed");
  if (g.repository_id == null) {
    const repositoryId = await repositoryIdAt(c.env, r);
    if (typeof repositoryId === "number") g = await adoptRepositoryId(c.env, g, repositoryId);
  }
  if (!(await claimLink(c.env, g, id, null, true)).ok) return apiError(c, 404, "not_found", "gizlet is not indexed");
  return c.json(linkJson(c, id, g));
});

api.delete("/api/v1/dev/links/:id", async (c) => {
  const changes = await queryExec(pgWrite(c.env), "DELETE FROM links WHERE id = $1", [normalizeLinkId(c.req.param("id"))]);
  if (!changes) return apiError(c, 404, "not_found", "no such link");
  return c.body(null, 204);
});

api.put("/api/v1/dev/users/:user/link-min-length", async (c) => {
  const b = await c.req.json<{ min_length?: unknown }>().catch(() => null);
  const n = b?.min_length;
  if (typeof n !== "number" || !Number.isInteger(n) || n < LINK_MIN || n > LINK_MAX) return apiError(c, 400, "bad_request", `min_length must be ${LINK_MIN}-${LINK_MAX}`);
  const who = c.req.param("user");
  return withAuth(c, async ({ pool }) => {
    const { rows } = await pool.query<{ id: string; email: string; linkMinLength: number }>(
      `UPDATE "user" SET "linkMinLength" = $1, "updatedAt" = now() WHERE ${who.includes("@") ? "lower(email) = lower($2)" : "id = $2"} RETURNING id, email, "linkMinLength"`,
      [n, who],
    );
    if (!rows[0]) return apiError(c, 404, "not_found", "no such user");
    return c.json({ user_id: rows[0].id, email: rows[0].email, link_min_length: rows[0].linkMinLength });
  });
});

const devRole = (granted: boolean) => async (c: C) => {
  const role = c.req.param("role");
  if (!isRole(role)) return apiError(c, 400, "bad_request", "role must be admin, editor or curator");
  return withAuth(c, async ({ pool }) => {
    const user = await setRole(pool, c.req.param("user") ?? "", role, granted, null, c.env.BOOTSTRAP_ADMINS);
    if (!user) return apiError(c, 404, "not_found", "no such user");
    return c.json({ user });
  });
};
api.put("/api/v1/dev/users/:user/roles/:role", devRole(true));
api.delete("/api/v1/dev/users/:user/roles/:role", devRole(false));

api.post(`${DEV_GIZLET}/releases/:tag/scan`, async (c) => {
  const r = ref(c);
  if (!r) return apiError(c, 404, "not_found", "gizlet is not indexed");
  const tag = c.req.param("tag");
  const db = pgWrite(c.env);
  const rawRel = await queryOne<Record<string, unknown>>(db, "SELECT * FROM releases WHERE repo = $1 AND tag = $2", [r.key, tag]);
  if (!rawRel) return apiError(c, 404, "not_found", `${r.key} has no indexed release ${tag}`);
  const rel = normalizeReleaseRow(rawRel);
  const b = await c.req.json<{ result?: unknown; revision?: unknown; engine?: unknown; report_url?: unknown; note?: unknown }>().catch(() => null);
  if (!b || (b.result !== "clean" && b.result !== "infected")) return apiError(c, 400, "bad_request", "result must be clean or infected");
  if (b.revision !== undefined && b.revision !== rel.revision) return apiError(c, 409, "revision_changed", `${tag} is at revision ${rel.revision} now; scan it again`, { revision: rel.revision });
  if (b.result === "clean" && rel.status !== "ready") return apiError(c, 409, "not_ready", `${tag} is ${rel.status}; only a ready release can be scanned clean`);
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const reportUrl = str(b.report_url, 500);
  if (reportUrl && !/^https:\/\//.test(reportUrl)) return apiError(c, 400, "bad_request", "report_url must be https");
  const report = { engine: str(b.engine, 100), report_url: reportUrl, note: str(b.note, 500), scanned_at: new Date().toISOString() };
  const job = { repo: r.key, tag, revision: rel.revision };
  let recorded: boolean;
  if (b.result === "infected") {
    recorded = await reportInfected(c.env, job, JSON.stringify(report), `malware scan${report.engine ? ` (${report.engine})` : ""}: ${report.note ?? "infected"}`);
  } else {
    const changes = await queryExec(
      db,
      "UPDATE releases SET scan = 'clean', scan_report = $1::jsonb WHERE repo = $2 AND tag = $3 AND revision = $4 AND status = 'ready'",
      [JSON.stringify(report), r.key, tag, rel.revision],
    );
    recorded = changes > 0;
    if (recorded) await rescore(c.env, r.key);
  }
  if (!recorded) return apiError(c, 409, "revision_changed", `${tag} was indexed again or changed state; scan it again`);
  const fresh = normalizeReleaseRow((await queryOne<Record<string, unknown>>(db, "SELECT * FROM releases WHERE repo = $1 AND tag = $2", [r.key, tag]))!);
  const rawPkgs = await queryAll<Record<string, unknown>>(db, "SELECT * FROM packages WHERE repo = $1 AND tag = $2", [r.key, tag]);
  const g = await getGizlet(c.env, r.key);
  return c.json({ ...releaseJson(c.env, fresh, rawPkgs.map(normalizePackageRow)), marks: g ? parse<string[]>(g.marks, []) : [] });
});
