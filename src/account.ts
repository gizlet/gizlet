/**
 * The data behind gizlet.io/account for the signed-in user: profile, the handhelds they want and the
 * devices signed in, their cloud storage, their gizlets, short links, sign-in methods, and their
 * staff roles, which add the Blog editor, Apps and Users tabs (src/roles.ts). The page is
 * public/static/app/views/account.js; the API (src/api.ts) serves the same data under /v1/me.
 */
import type { Pool } from "pg";
import { cardData, cardUrl, type CardData } from "./card";
import { cloudSummary } from "./cloud";
import { connectionDate } from "./openrouter";
import { rolesOf, type Role } from "./roles";
import { myContributions } from "./contributors";
import { isRemoved, shownReason, summary, type GizletRow } from "./db";
import { findCatalogHandheld, handheldJson, portProgress } from "./devices";
import type { Env } from "./env";
import { accountHistory } from "./fame";
import { UpstreamError, UserTokenRejected, userOrgs, userRepos } from "./github";
import { ensureHandle, HANDLE_CHANGE_MS, userById } from "./handles";
import { HANDHELD_CLIENT, storedLan, type Lan } from "./lan";
import { currentLinks, minLengthOf, shortUrl } from "./links";
import { card } from "./pages";

/** The Better Auth user with our fields (src/auth.ts). */
export interface AccountUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  githubLogin?: string | null;
  xLogin?: string | null;
  discordUsername?: string | null;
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

/** Sign-in methods and the Better Auth account ids, which unlinking needs. */
export async function signInMethods(pool: Pool, userId: string) {
  const { rows } = await pool.query<{ id: string; providerId: string; accountId: string }>(
    `SELECT id, "providerId", "accountId" FROM account WHERE "userId"=$1 ORDER BY "createdAt"`, [userId],
  );
  return rows.map((method) => method.providerId === "credential"
    ? { id: method.id, provider: "email" }
    : { id: method.id, provider: method.providerId, subject: method.accountId });
}

/** The handhelds the user wants, newest first, with how many people want each. */
export async function myWants(env: Env, userId: string) {
  const [{ results }, ports] = await Promise.all([env.DB.prepare(
    "SELECT w.handheld, w.created_at, (SELECT COUNT(*) FROM wants x WHERE x.handheld = w.handheld) AS n FROM wants w WHERE w.user_id = ? ORDER BY w.created_at DESC",
  )
    .bind(userId)
    .all<{ handheld: string; created_at: number; n: number }>(), portProgress(env)]);
  return results.flatMap((w) => {
    const h = findCatalogHandheld(w.handheld);
    return h ? [{ ...handheldJson(h, w.n, ports), wanted_at: new Date(w.created_at).toISOString() }] : [];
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
  const res = await pool.query(`DELETE FROM session WHERE id = $1 AND "userId" = $2 AND "clientId" IS NOT NULL`, [sessionId, userId]);
  return (res.rowCount ?? 0) > 0;
}

/** How GitHub answered for the user: fine, no longer accepting their token, or not at all. */
export type GithubState = "ok" | "relink" | "unavailable";

type CheckState = "ready" | "checking" | "failed" | "none";
const checkState = (status: string | undefined): CheckState =>
  status === "ready" ? "ready" : status === "failed" ? "failed" : status === undefined ? "none" : "checking";

/**
 * The gizlets in repositories of the user's GitHub account and its organizations, and those
 * GitHub lists among the user's repositories (collaborator too), with their newest release's
 * checks, short link, and whether the user may set it (admin or maintain on the repository).
 */
export async function myGizlets(env: Env, pool: Pool, user: AccountUser) {
  const login = user.githubLogin ?? null;
  const min = minLengthOf(user.linkMinLength);
  if (!login) return { github_login: null, github: null, link_min_length: min, gizlets: [] };
  const token = await githubToken(pool, user.id);
  let repos = new Map<string, { id: number; manage: boolean }>();
  const owners = [login];
  let github: GithubState = token ? "ok" : "relink";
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
  const { results } = await env.DB.prepare(
    `SELECT * FROM gizlets WHERE lower(owner) IN (SELECT lower(value) FROM json_each(?1)) OR repo IN (SELECT value FROM json_each(?2))
      ORDER BY updated_at DESC LIMIT 200`,
  )
    .bind(JSON.stringify(owners), JSON.stringify([...repos.keys()]))
    .all<GizletRow>();
  const { results: releases } = await env.DB.prepare(
    `SELECT r.repo, r.tag, r.status, r.error FROM releases r WHERE r.repo IN (SELECT value FROM json_each(?1))
       AND r.published_at = (SELECT max(x.published_at) FROM releases x WHERE x.repo = r.repo)`,
  )
    .bind(JSON.stringify(results.map((g) => g.repo)))
    .all<{ repo: string; tag: string; status: string; error: string | null }>();
  const links = await currentLinks(env, results);
  return {
    github_login: login,
    github,
    link_min_length: min,
    gizlets: results.map((g) => {
      const rel = releases.find((r) => r.repo === g.repo);
      const id = links.get(g.repo);
      const own = g.owner.toLowerCase() === login.toLowerCase();
      const seen = repos.get(g.repo);
      // The user's repository at this path must be the gizlet's, not another one created there since.
      // Their token does not list private repositories; setting a link asks GitHub through the app.
      const manage = seen ? seen.manage && (g.repository_id == null || seen.id === g.repository_id) : own || g.private === 1;
      return {
        ...summary(env, g),
        owner: g.owner,
        visibility_reason: shownReason(g),
        release: rel ? { tag: rel.tag, status: rel.status, error: rel.error } : null,
        checks: checkState(rel?.status),
        link: id ? { id, url: shortUrl(env, id) } : null,
        /** Taken down by an admin (unpublished or blocked), unlike a gizlet whose gizlet.toml opts out of the lists. */
        taken_down: isRemoved(g.visibility),
        can_link: !isRemoved(g.visibility) && manage,
      };
    }),
  };
}

export interface AccountData {
  openrouter: Date | null;
  user: AccountUser;
  methods: Awaited<ReturnType<typeof signInMethods>>;
  wants: Awaited<ReturnType<typeof myWants>>;
  devices: Awaited<ReturnType<typeof myDevices>>;
  cloud: Awaited<ReturnType<typeof cloudSummary>>;
  mine: Awaited<ReturnType<typeof myGizlets>>;
  roles: Role[];
  contribution: Awaited<ReturnType<typeof myContributions>>;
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
  const [methods, wants, devices, cloud, mine, role, contribution, openrouter, fame] = await Promise.all([
    signInMethods(pool, user.id),
    myWants(env, user.id),
    myDevices(pool, user.id),
    cloudSummary(env, pool, user.id),
    myGizlets(env, pool, user),
    rolesOf(pool, user.id),
    myContributions(env, user),
    connectionDate(pool, user.id),
    accountFame(env, pool, user),
  ]);
  return { user, methods, wants, devices, cloud, mine, roles: role, contribution, openrouter, fame };
}

/** The account page's data (public/static/app/views/account.js), as JSON: art sized for the web, dates as strings. */
export function accountPageData(env: Env, d: AccountData, githubEnabled: boolean) {
  const { user, mine } = d;
  return {
    user: { name: user.name, email: user.email, emailVerified: user.emailVerified, image: user.image ?? null, x_login: user.xLogin ?? null, discord_username: user.discordUsername ?? null, createdAt: new Date(user.createdAt).toISOString() },
    contribution: d.contribution,
    openrouter: d.openrouter?.toISOString() ?? null,
    fame: { ...d.fame, page_url: d.fame.handle ? cardUrl(env.SITE_ORIGIN, d.fame.handle, {}) : null },
    methods: d.methods,
    wants: d.wants,
    devices: d.devices,
    cloud: d.cloud,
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
        can_link: g.can_link,
      })),
    },
    host: new URL(env.SITE_ORIGIN).host,
    githubEnabled,
    xEnabled: Boolean(env.X_CLIENT_ID && env.X_CLIENT_SECRET),
    discordEnabled: Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET),
    /** The user's staff roles (src/roles.ts), which add tabs, and their id, which the Users tab marks. */
    staff: { roles: d.roles, me: user.id },
  };
}
