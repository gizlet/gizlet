/**
 * The data behind gizlet.io/account for the signed-in user: profile, the handhelds they want and the
 * devices signed in, their cloud storage, their gizlets, short links, sign-in methods, and their
 * staff roles (src/roles.ts), which show a link to the standalone Staff Dashboard (`dashboard.gizlet.io`).
 * The page is public/static/app/views/account.js; the API (src/api.ts) serves the same data under /v1/me.
 */
import type { Pool } from "pg";
import { activeSignInProviders } from "./auth";
import { cardData, cardUrl, type CardData } from "./card";
import { cloudSummary } from "./cloud";
import { connectionDate } from "./openrouter";
import { rolesOf, type Role } from "./roles";
import { myContributions } from "./contributors";
import { getGizlet, isBlocked, normalizeGizletRow, shownReason, SUMMARY_COLS, summary, type GizletRow } from "./db";
import { findCatalogHandheld, handheldJson, portProgress } from "./devices";
import type { Env } from "./env";
import { pgWrite, queryAll, toMs } from "./pg";
import { accountHistory } from "./fame";
import { appCanManage, canManage, githubUser, UpstreamError, UserTokenRejected, userOrgs, userRepos } from "./github";
import { ensureHandle, HANDLE_CHANGE_MS, userById } from "./handles";
import { listMyGateways } from "./gateways";
import { HANDHELD_CLIENT, storedLan, type Lan } from "./lan";
import { getHosted, hostedState, repoManageState, type HostedRow } from "./hosted";
import { adoptRepositoryId, currentLinks, minLengthOf, shortUrl } from "./links";
import { card } from "./pages";
import { isHostedKey, pagePath, type RepoRef } from "./repo";
import { buildPublicSocials, listUserSocialLinks, type PublicSocialLink, type UserSocialRow } from "./social-profiles";

/** The Better Auth user with our fields (src/auth.ts). */
export interface AccountUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  githubLogin?: string | null;
  linkMinLength?: number | null;
  /** The account's page and card, gizlet.io/@<handle> (src/handles.ts). */
  handle?: string | null;
  handleChangedAt?: Date | string | null;
  createdAt: Date | string;
}

/** The user's GitHub OAuth token, from linking or signing in with GitHub. */
export async function githubToken(pool: Pool, userId: string): Promise<string | null> {
  return (await githubAccount(pool, userId))?.token ?? null;
}

/** The user's linked GitHub account: its OAuth token, and GitHub's id for the account, which never changes. */
export async function githubAccount(pool: Pool, userId: string): Promise<{ token: string; githubId: string } | null> {
  const { rows } = await pool.query<{ accessToken: string | null; accountId: string }>(
    `SELECT "accessToken", "accountId" FROM account WHERE "userId" = $1 AND "providerId" = 'github' ORDER BY "updatedAt" DESC LIMIT 1`,
    [userId],
  );
  const a = rows[0];
  return a?.accessToken ? { token: a.accessToken, githubId: a.accountId } : null;
}

/** Active sign-in methods and the Better Auth account ids, which unlinking needs. */
export async function signInMethods(pool: Pool, userId: string, activeProviders?: readonly string[]) {
  const { rows } = activeProviders
    ? await pool.query<{ id: string; providerId: string; accountId: string }>(
        `SELECT id, "providerId", "accountId" FROM account WHERE "userId"=$1 AND "providerId" = ANY($2::text[]) ORDER BY "createdAt"`,
        [userId, [...activeProviders]],
      )
    : await pool.query<{ id: string; providerId: string; accountId: string }>(
        `SELECT id, "providerId", "accountId" FROM account WHERE "userId"=$1 ORDER BY "createdAt"`,
        [userId],
      );
  return rows.map((method) => method.providerId === "credential"
    ? { id: method.id, provider: "email" }
    : { id: method.id, provider: method.providerId, subject: method.accountId });
}

/** The handhelds the user wants, newest first, with how many people want each. */
export async function myWants(env: Env, userId: string) {
  const [results, ports] = await Promise.all([
    queryAll<{ handheld: string; created_at: Date | string | number; n: number }>(
      pgWrite(env),
      `SELECT w.handheld, w.created_at, (SELECT COUNT(*) FROM wants x WHERE x.handheld = w.handheld) AS n
         FROM wants w WHERE w.user_id = $1 ORDER BY w.created_at DESC`,
      [userId],
    ),
    portProgress(env),
  ]);
  return results.flatMap((w) => {
    const h = findCatalogHandheld(w.handheld);
    return h ? [{ ...handheldJson(h, w.n, ports), wanted_at: new Date(toMs(w.created_at)).toISOString() }] : [];
  });
}

const iso = (d: Date | string) => new Date(d).toISOString();

type DeviceRow = {
  id: string;
  clientId: string;
  userAgent: string | null;
  deviceName: string | null;
  deviceModel: string | null;
  osVersion: string | null;
  lanKey: string | null;
  lanHost: string | null;
  lanAddresses: string | null;
  lanAccess: boolean | null;
  createdAt: Date;
  updatedAt: Date;
};

const DEVICE_COLUMNS = `id, "clientId", "userAgent", "deviceName", "deviceModel", "osVersion", "lanKey", "lanHost", "lanAddresses", "lanAccess", "createdAt", "updatedAt"`;

/** A signed-in device as the API shows it; name, model and os_version are null until it reports them. */
function deviceJson(s: DeviceRow) {
  return {
    id: s.id,
    client_id: s.clientId,
    name: s.deviceName ?? null,
    model: s.deviceModel ?? null,
    os_version: s.osVersion ?? null,
    lan: storedLan(s),
    user_agent: s.userAgent || null,
    signed_in_at: iso(s.createdAt),
    last_active_at: iso(s.updatedAt),
  };
}

/** Consoles and tools signed in through the device flow (their sessions carry a client id). */
export async function myDevices(pool: Pool, userId: string) {
  const { rows } = await pool.query<DeviceRow>(
    `SELECT ${DEVICE_COLUMNS} FROM session WHERE "userId" = $1 AND "clientId" IS NOT NULL AND "expiresAt" > now() ORDER BY "updatedAt" DESC`,
    [userId],
  );
  return rows.map(deviceJson);
}

/** What a device says of itself, each one line or null, and how a handheld is reached (src/lan.ts). */
export type DeviceInfo = { name: string | null; model: string | null; osVersion: string | null; lan: Lan | null };

/**
 * Record what the device signed in with this session says of itself, replacing what it said before,
 * and return it as listed. The row is written only when something changed, and `updatedAt` (its
 * "last active") is left alone. Null when the session is not a device's.
 */
export async function setDeviceInfo(pool: Pool, sessionId: string, info: DeviceInfo) {
  await pool.query(
    `UPDATE session SET "deviceName" = $2, "deviceModel" = $3, "osVersion" = $4,
        "lanKey" = $5, "lanHost" = $6, "lanAddresses" = $7, "lanAccess" = $8
      WHERE id = $1 AND "clientId" IS NOT NULL
        AND ("deviceName", "deviceModel", "osVersion", "lanKey", "lanHost", "lanAddresses", "lanAccess")
          IS DISTINCT FROM ($2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::boolean)`,
    [sessionId, info.name, info.model, info.osVersion, info.lan?.key ?? null, info.lan?.host ?? null,
      info.lan ? JSON.stringify(info.lan.addresses) : null, info.lan ? info.lan.access : null],
  );
  const { rows } = await pool.query<DeviceRow>(`SELECT ${DEVICE_COLUMNS} FROM session WHERE id = $1 AND "clientId" IS NOT NULL`, [sessionId]);
  return rows[0] ? deviceJson(rows[0]) : null;
}

/** One of the user's handhelds with Wi-Fi Access on, by its session id or its LAN key; null when there is none. */
export async function lanHandheld(pool: Pool, userId: string, by: { id: string } | { key: string }) {
  const [column, value] = "id" in by ? ["id", by.id] : ["lanKey", by.key];
  const { rows } = await pool.query<DeviceRow>(
    `SELECT ${DEVICE_COLUMNS} FROM session
      WHERE "${column}" = $1 AND "userId" = $2 AND "clientId" = $3 AND "expiresAt" > now() AND "lanAccess" IS TRUE
      ORDER BY "updatedAt" DESC LIMIT 1`,
    [value, userId, HANDHELD_CLIENT],
  );
  const device = rows[0] ? deviceJson(rows[0]) : null;
  return device?.lan ? { ...device, lan: device.lan } : null;
}

/** Sign out one of the user's devices; false when it is not theirs or not a device. */
export async function signOutDevice(pool: Pool, userId: string, sessionId: string): Promise<boolean> {
  // Clear hosted LAN Gateway endpoints before DELETE FROM session triggers ON DELETE SET NULL.
  await pool.query(
    `UPDATE "lanGateway"
        SET "hostSessionId" = NULL, "hostEndpointId" = NULL, "hostDirectAddrs" = NULL, "hostSeenAt" = NULL, "updatedAt" = now()
      WHERE "hostSessionId" = $1
        AND EXISTS (SELECT 1 FROM session WHERE id = $1 AND "userId" = $2 AND "clientId" IS NOT NULL)`,
    [sessionId, userId],
  );
  const res = await pool.query(`DELETE FROM session WHERE id = $1 AND "userId" = $2 AND "clientId" IS NOT NULL`, [sessionId, userId]);
  return (res.rowCount ?? 0) > 0;
}

/** How GitHub answered for the user: fine, no longer accepting their token, or not at all. */
export type GithubState = "ok" | "relink" | "unavailable";

type CheckState = "ready" | "checking" | "failed" | "none";
const checkState = (status: string | undefined): CheckState =>
  status === "ready" ? "ready" : status === "failed" ? "failed" : status === undefined ? "none" : "checking";

function unreleasedHostedSummary(env: Env, h: HostedRow): ReturnType<typeof summary> {
  return {
    repo: h.repo,
    owner: h.owner,
    id: h.app_id,
    name: h.name,
    names: {},
    description: "",
    descriptions: {},
    kind: "app",
    category: "app",
    platform: "native",
    requires_local_assets: false,
    curated: false,
    awesome: false,
    hero: false,
    tags: [],
    color: null,
    license: null,
    icon_url: null,
    cover_url: null,
    pattern_url: null,
    play_url: null,
    device_icon_url: null,
    device_cover_url: null,
    version: null,
    tag: null,
    created_at: new Date(toMs(h.created_at)).toISOString(),
    updated_at: new Date(toMs(h.created_at)).toISOString(),
    targets: [],
    tiers: [],
    background: [],
    permissions: [],
    downloads: 0,
    marks: [],
    rating: { average: null, count: 0 },
    score: 0,
    likes: 0,
    comments: 0,
    fame: 0,
    private: false,
    visibility: "published",
    publish: true,
    share_url: `${env.SITE_ORIGIN}${pagePath(h.repo)}`,
    api_url: `${env.SITE_ORIGIN}/api/v1/gizlets/${h.repo}`,
    hosted: true,
  };
}

/**
 * The user's hosted gizlets plus gizlets in repositories of their GitHub account, organizations,
 * and collaborator repositories, with their newest release's checks, Gizlet ID, and whether the
 * user may manage them.
 */
export async function myGizlets(env: Env, pool: Pool, user: AccountUser) {
  const login = user.githubLogin ?? null;
  const min = minLengthOf(user.linkMinLength);
  const db = pgWrite(env);
  const hostedRows = await queryAll<HostedRow>(
    db,
    "SELECT * FROM hosted_gizlets WHERE owner_user_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 200",
    [user.id],
  );

  let hostedIndexed: GizletRow[] = [];
  if (hostedRows.length) {
    const raw = await queryAll<Record<string, unknown>>(
      db,
      `SELECT ${SUMMARY_COLS} FROM gizlets WHERE repo = ANY($1::text[])`,
      [hostedRows.map((h) => h.repo)],
    );
    hostedIndexed = raw.map(normalizeGizletRow);
  }
  const indexedHosted = new Map(hostedIndexed.map((g) => [g.repo, g]));

  let repos = new Map<string, { id: number; manage: boolean }>();
  let github: GithubState | null = null;
  let githubGizlets: GizletRow[] = [];
  if (login) {
    const token = await githubToken(pool, user.id);
    const owners = [login];
    github = token ? "ok" : "relink";
    if (token) {
      try {
        const [r, orgs] = await Promise.all([userRepos(env, token), userOrgs(env, token)]);
        repos = r;
        owners.push(...orgs);
      } catch (e) {
        if (e instanceof UserTokenRejected) github = "relink";
        else if (e instanceof UpstreamError || e instanceof TypeError) github = "unavailable";
        else throw e;
      }
    }
    const rawGithub = await queryAll<Record<string, unknown>>(
      db,
      `SELECT ${SUMMARY_COLS} FROM gizlets WHERE repo LIKE 'github.com/%'
        AND (lower(owner) = ANY($1::text[]) OR repo = ANY($2::text[]))
        ORDER BY updated_at DESC LIMIT 200`,
      [owners.map((o) => o.toLowerCase()), [...repos.keys()]],
    );
    githubGizlets = rawGithub.map(normalizeGizletRow);
  }

  const allKeys = [...hostedRows.map((h) => h.repo), ...githubGizlets.map((g) => g.repo)];
  const [releases, links] = allKeys.length
    ? await Promise.all([
        queryAll<{ repo: string; tag: string; status: string; error: string | null }>(
          db,
          `SELECT DISTINCT ON (repo) repo, tag, status, error
             FROM releases
            WHERE repo = ANY($1::text[])
            ORDER BY repo, published_at DESC`,
          [allKeys],
        ),
        currentLinks(env, [
          ...hostedRows.map((h) => ({ repo: h.repo, repository_id: h.repository_id })),
          ...githubGizlets,
        ]),
      ])
    : [[], new Map<string, string>()];
  const latestRel = new Map(releases.map((r) => [r.repo, r]));

  const items = [
    ...hostedRows.map((h) => {
      const g = indexedHosted.get(h.repo);
      const rel = latestRel.get(h.repo);
      const id = links.get(h.repo);
      const takenDown = g ? isBlocked(g.visibility) : false;
      return {
        sortAt: g ? g.updated_at : toMs(h.created_at),
        item: {
          ...(g ? summary(env, g) : unreleasedHostedSummary(env, h)),
          owner: g?.owner ?? h.owner,
          visibility_reason: g ? shownReason(g) : null,
          release: rel ? { tag: rel.tag, status: rel.status, error: rel.error } : null,
          checks: checkState(rel?.status),
          link: id ? { id, url: shortUrl(env, id) } : null,
          gizlet_id: id ?? null,
          taken_down: takenDown,
          can_link: !takenDown,
          can_manage: !takenDown,
          hosted: true,
          bound_github: h.github_repo ? `github.com/${h.github_repo}` : null,
        },
      };
    }),
    ...githubGizlets.map((g) => {
      const rel = latestRel.get(g.repo);
      const id = links.get(g.repo);
      const own = g.owner.toLowerCase() === login!.toLowerCase();
      const seen = repos.get(g.repo);
      // The user's repository at this path must be the gizlet's, not another one created there since.
      // Their token does not list private repositories; managing it asks GitHub through the app.
      const manage = seen ? seen.manage && (g.repository_id == null || seen.id === g.repository_id) : own || Boolean(g.private);
      const takenDown = isBlocked(g.visibility);
      return {
        sortAt: g.updated_at,
        item: {
          ...summary(env, g),
          owner: g.owner,
          visibility_reason: shownReason(g),
          release: rel ? { tag: rel.tag, status: rel.status, error: rel.error } : null,
          checks: checkState(rel?.status),
          link: id ? { id, url: shortUrl(env, id) } : null,
          gizlet_id: id ?? null,
          taken_down: takenDown,
          can_link: !takenDown && manage,
          can_manage: !takenDown && manage,
          hosted: false,
          bound_github: null as string | null,
        },
      };
    }),
  ];
  items.sort((a, b) => b.sortAt - a.sortAt);
  return {
    github_login: login,
    github,
    link_min_length: min,
    gizlets: items.map((x) => x.item),
  };
}

/** Check whether `user` may open (and whether they may manage) a gizlet's management console. */
export async function gizletManageAccess(
  env: Env,
  pool: Pool,
  user: AccountUser,
  ref: RepoRef,
): Promise<
  | { kind: "hosted"; row: HostedRow; githubState: GithubState | null }
  | { kind: "github"; gizlet: GizletRow; canManage: boolean; githubState: GithubState | null }
  | null
> {
  if (isHostedKey(ref.key)) {
    const row = await getHosted(env, ref.key);
    if (!row || row.owner_user_id !== user.id) return null;
    return { kind: "hosted", row, githubState: user.githubLogin ? "ok" : null };
  }
  let g = await getGizlet(env, ref.key);
  if (!g) return null;
  const login = user.githubLogin ?? null;
  if (!login) return null;
  const account = await githubAccount(pool, user.id);
  let githubState: GithubState = account ? "ok" : "relink";
  let canManageRepo = false;
  const ownerLower = g.owner.toLowerCase();
  let associated = ownerLower === login.toLowerCase();
  if (account) {
    const repo = { owner: g.owner, name: g.name_repo, key: g.repo };
    try {
      let id = await canManage(env, account.token, repo, g.repository_id ?? null);
      if (id === null && Boolean(g.private)) {
        const me = await githubUser(env, account.token);
        if (String(me.id) === account.githubId) id = await appCanManage(env, repo, me.login, g.repository_id ?? null);
      }
      if (id !== null) {
        g = await adoptRepositoryId(env, g, id);
        canManageRepo = true;
        associated = true;
      } else if (!associated) {
        const [repos, orgs] = await Promise.all([userRepos(env, account.token), userOrgs(env, account.token)]);
        if ((!g.private && orgs.some((o) => o.toLowerCase() === ownerLower)) || repos.has(g.repo)) associated = true;
      }
    } catch (e) {
      if (e instanceof UserTokenRejected) githubState = "relink";
      else if (e instanceof UpstreamError || e instanceof TypeError) githubState = "unavailable";
      else throw e;
    }
  }
  if (!associated) return null;
  return { kind: "github", gizlet: g, canManage: canManageRepo, githubState };
}

/** Data for `/account/gizlets/:host/:owner/:repo` (views/gizlet-manage.js). */
export async function gizletManagePageData(env: Env, pool: Pool, user: AccountUser, ref: RepoRef) {
  const access = await gizletManageAccess(env, pool, user, ref);
  if (!access) return null;
  const state = access.kind === "hosted"
    ? await hostedState(env, access.row)
    : await repoManageState(env, access.gizlet, access.canManage);
  return {
    state,
    host: new URL(env.SITE_ORIGIN).host,
    link_min_length: minLengthOf(user.linkMinLength),
    github_login: user.githubLogin ?? null,
    github_state: access.githubState,
    githubEnabled: Boolean(env.GITHUB_CLIENT_ID),
  };
}

export interface AccountData {
  openrouter: Date | null;
  user: AccountUser;
  methods: Awaited<ReturnType<typeof signInMethods>>;
  wants: Awaited<ReturnType<typeof myWants>>;
  devices: Awaited<ReturnType<typeof myDevices>>;
  cloud: Awaited<ReturnType<typeof cloudSummary>>;
  gateways: Awaited<ReturnType<typeof listMyGateways>>;
  mine: Awaited<ReturnType<typeof myGizlets>>;
  roles: Role[];
  contribution: Awaited<ReturnType<typeof myContributions>>;
  socials: UserSocialRow[];
  publicSocials: PublicSocialLink[];
  /** This season's card, its handle (null until it has one) and when it may change again, and the account's history of the last 30 days. */
  fame: { handle: string | null; card: CardData; next_change_at: string | null; history: Awaited<ReturnType<typeof accountHistory>> };
}

/** The account's card this season and its own history, for the account page's Fame tab. */
async function accountFame(env: Env, pool: Pool, user: AccountUser): Promise<AccountData["fame"]> {
  const handle = await ensureHandle(env, pool, { id: user.id, githubLogin: user.githubLogin ?? null, handle: user.handle ?? null });
  const row = (await userById(pool, user.id))!;
  const [card, history] = await Promise.all([cardData(env, { ...row, handle }, null), accountHistory(env, user.id, null, 30)]);
  const changed = row.handleChangedAt ? new Date(row.handleChangedAt).getTime() + HANDLE_CHANGE_MS : null;
  return { handle, card: card!, next_change_at: changed && changed > Date.now() ? new Date(changed).toISOString() : null, history };
}

export async function accountData(env: Env, pool: Pool, user: AccountUser): Promise<AccountData> {
  const [methods, wants, devices, cloud, gateways, mine, role, contribution, openrouter, fame, socials] = await Promise.all([
    signInMethods(pool, user.id, activeSignInProviders(env)),
    myWants(env, user.id),
    myDevices(pool, user.id),
    cloudSummary(env, pool, user.id),
    listMyGateways(pool, user.id),
    myGizlets(env, pool, user),
    rolesOf(pool, { id: user.id, email: user.email, emailVerified: user.emailVerified }, env.BOOTSTRAP_ADMINS),
    myContributions(env, user),
    connectionDate(pool, user.id),
    accountFame(env, pool, user),
    listUserSocialLinks(pool, user.id),
  ]);
  const publicSocials = buildPublicSocials(user.githubLogin ?? null, socials);
  return { user, methods, wants, devices, cloud, gateways, mine, roles: role, contribution, openrouter, fame, socials, publicSocials };
}

/** The account page's data (public/static/app/views/account.js), as JSON: art sized for the web, dates as strings. */
export function accountPageData(env: Env, d: AccountData, githubEnabled: boolean) {
  const { user, mine } = d;
  return {
    user: { id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, image: user.image ?? null, createdAt: new Date(user.createdAt).toISOString() },
    socials: d.socials,
    contribution: d.contribution,
    openrouter: d.openrouter?.toISOString() ?? null,
    fame: { ...d.fame, page_url: d.fame.handle ? cardUrl(env.SITE_ORIGIN, d.fame.handle, {}) : null },
    methods: d.methods,
    wants: d.wants,
    devices: d.devices,
    cloud: d.cloud,
    gateways: d.gateways,
    mine: {
      github_login: mine.github_login,
      github: mine.github,
      link_min_length: mine.link_min_length,
      gizlets: mine.gizlets.map((g) => ({
        ...card(env, g),
        visibility: g.visibility,
        publish: g.publish,
        taken_down: g.taken_down,
        checks: g.checks,
        release: g.release,
        link: g.link,
        gizlet_id: g.gizlet_id,
        can_link: g.can_link,
        can_manage: g.can_manage,
        hosted: g.hosted,
        bound_github: g.bound_github,
      })),
    },
    host: new URL(env.SITE_ORIGIN).host,
    githubEnabled,
    xEnabled: Boolean(env.X_CLIENT_ID && env.X_CLIENT_SECRET),
    discordEnabled: Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET),
    /** The user's staff roles (src/roles.ts) and the standalone Staff Dashboard origin. */
    staff: { roles: d.roles, dashboardUrl: env.DASHBOARD_ORIGIN || null },
  };
}
