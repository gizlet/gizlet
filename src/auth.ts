/**
 * Gizlet accounts: Better Auth on Postgres (Neon through Hyperdrive), mounted at /api/v1/auth for
 * browser and device clients.
 *
 * Sign-in: email + password, GitHub, and the OAuth device flow (RFC 8628) for consoles:
 * the console shows a code, the user approves it at gizlet.io/device, and the console gets a
 * bearer token for the same account.
 *
 * An email account has no session until its address is confirmed: sign-up mails a link, and
 * opening it verifies the address and signs the user in. Signing in unconfirmed mails a new one.
 * Changing the address mails a link to the new one, and the change happens once it is opened.
 *
 * Sessions a console got through the device flow carry its client id, so the account page can
 * list the devices signed in and sign each out. They do not expire with time: a console stays
 * signed in until it signs out, the account page signs it out, or the account is deleted.
 */
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { bearer } from "better-auth/plugins/bearer";
import { deviceAuthorization } from "better-auth/plugins/device-authorization";
import { Pool } from "pg";
// With its extension: Node runs this file too (tests, scripts/pg.ts).
import { MAIL, requestLocale } from "./i18n.ts";
import { DEFAULT_LINK_MIN_LENGTH, RESERVED } from "./links.ts";
import { pgWrite } from "./pg.ts";

/** The settings auth needs; a subset of the Worker's Env so scripts can build the same schema. */
export interface AuthEnv {
  SITE_ORIGIN: string;
  DASHBOARD_ORIGIN?: string;
  GITHUB_API: string;
  /** github.com, or the fixture server on local runs. */
  GITHUB_WEB?: string;
  BETTER_AUTH_SECRET: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Trusted mirror domains whose callback URLs are registered in the GitHub OAuth app. */
  GITHUB_OAUTH_MIRRORS?: string;
  /** Optional legacy X/Discord OAuth credentials: sign-in only for pre-existing linked accounts. */
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  X_OAUTH_MIRRORS?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_OAUTH_MIRRORS?: string;
  /** Cloudflare Email Sending, from MAIL_FROM. */
  MAIL?: SendEmail;
  MAIL_FROM: string;
  /**
   * The domains links in our emails may use, comma-separated: "gizlet.io,gizlet.xyz". Each email
   * links to the domain its request came in on, if listed; else to SITE_ORIGIN.
   */
  SITE_DOMAINS?: string;
  /** "1" for local runs (pnpm dev, tests): account emails are logged and kept in devOutbox instead of sent. */
  DEV_HOST_OVERRIDE?: string;
}

/**
 * Device flow clients: Gizlet OS, the gizlet CLI, the macOS and Windows Launchers (gizlet-desktop),
 * and agents publishing hosted gizlets (gizlet-publish, whose sessions reach only that API: src/hosted.ts).
 */
export const DEVICE_CLIENTS = ["gizlet-os", "gizlet-cli", "gizlet-desktop", "gizlet-publish"];
/** The client whose sessions may only publish hosted gizlets. */
export const PUBLISH_CLIENT = "gizlet-publish";
/** A gizlet-publish session unused for this long is signed out. */
export const PUBLISH_IDLE_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Custom rate-limit rules for OAuth device authorization endpoints.
 *
 * - `/device`: Better Auth's plugin defaults to `{ window: expiresIn (900s), max: 5 }`. An 8-char
 *   base32 user code has 32^8 (~1.1e12) combinations, so 30 requests per 60 s keeps brute-force
 *   infeasible while preventing 15-minute lockouts on typos, retries, or shared NATs.
 * - `/device/token`: Better Auth's DB limiter resets a bucket only after `window` seconds of
 *   inactivity. With `interval: "5s"` and `expiresIn: "15m"`, a polling device never idles past the
 *   default 10 s window (180 polls/device) and would hit default `max: 100` at ~8.3 min; 600 covers
 *   3+ devices behind one NAT for the full 15 m while RFC 8628 `pollingInterval` (`slow_down`)
 *   throttles each individual device code.
 */
export const DEVICE_RATE_LIMITS = {
  "/device": { window: 60, max: 30 },
  "/device/token": { window: 10, max: 600 },
} as const;

/** Return path for /device after sign-in: keeps only `user_code`, dropping stray query parameters. */
export function deviceNextPath(userCode: string): string {
  return userCode ? `/device?${new URLSearchParams({ user_code: userCode })}` : "/device";
}

/** Whether `?next=` on /login returns to device authorization (`/device`, `/device?...`, or `/device#...`). */
export function isDeviceNext(next: string | undefined): boolean {
  return next === "/device" || Boolean(next && (next.startsWith("/device?") || next.startsWith("/device#")));
}

/** Short label for the signed-in account shown on /device; avoids placeholder emails. */
export function deviceAccountLabel(user: { handle?: string | null; name?: string | null; githubLogin?: string | null }): string {
  if (user.handle) return `@${user.handle}`;
  const name = user.name?.trim();
  if (name) return name;
  return user.githubLogin ? `@${user.githubLogin}` : "";
}

/** A handheld's own id (X-Gizlet-Device), which its downloads carry before and after it signs in. */
export const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** How long a device flow session lasts: in effect, until it is signed out. */
const DEVICE_SESSION_MS = 100 * 365 * 24 * 60 * 60 * 1000;
/** How stale a console session's "last active" time may get before reading the session moves it. */
const LAST_ACTIVE_STEP_MS = 24 * 60 * 60 * 1000;

/**
 * Whether account emails can go out: through Cloudflare Email Sending, or into the log on local
 * runs. Mail carries sign-in links, so production never logs it.
 */
function canSendMail(env: AuthEnv): boolean {
  return Boolean(env.MAIL) || env.DEV_HOST_OVERRIDE === "1";
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Mail of local runs, newest last, for the tests to follow links in (GET /api/v1/dev/mail). */
export const devOutbox: Mail[] = [];

/** "Name <address>" or a bare address. */
export function parseAddress(s: string): { name: string; email: string } | string {
  const m = /^\s*(.*?)\s*<([^<>\s]+)>\s*$/.exec(s);
  return m ? { name: m[1]!.replace(/^"|"$/g, ""), email: m[2]! } : s.trim();
}

async function sendMail(env: AuthEnv, mail: Mail): Promise<void> {
  if (env.DEV_HOST_OVERRIDE === "1") {
    console.log(`mail to ${mail.to}: ${mail.subject}\n${mail.text}`);
    devOutbox.push({ ...mail, to: mail.to.toLowerCase() });
    if (devOutbox.length > 200) devOutbox.shift();
    return;
  }
  if (!env.MAIL) throw new Error("mail is not configured");
  await env.MAIL.send({ from: parseAddress(env.MAIL_FROM), to: mail.to, subject: mail.subject, text: mail.text });
}

/** Account emails in the language of the request that caused them. */
const mailText = (request: Request | undefined) => MAIL[requestLocale(request?.headers)];

/** SITE_DOMAINS as bare lowercase domains; "https://" and trailing slashes are allowed there. */
export function siteDomains(env: Pick<AuthEnv, "SITE_DOMAINS">): string[] {
  return (env.SITE_DOMAINS ?? "")
    .split(/[,\s]+/)
    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, ""))
    .filter(Boolean);
}

/**
 * The origin for links in an email: the domain its request came in on, if SITE_DOMAINS lists it,
 * else SITE_ORIGIN. A proxy in front of the Worker (mirror/) names its domain in
 * X-Forwarded-Host. Anyone can run one, or send that header, so only listed domains are used:
 * the links carry sign-in and reset tokens.
 */
export function linkOrigin(env: Pick<AuthEnv, "SITE_ORIGIN" | "SITE_DOMAINS">, request: Request | undefined): string {
  if (!request) return env.SITE_ORIGIN;
  const host = (request.headers.get("x-forwarded-host")?.split(",")[0] ?? new URL(request.url).hostname).trim().toLowerCase();
  for (const d of siteDomains(env)) if (host === d || host === `api.${d}` || host === `www.${d}`) return `https://${d}`;
  return env.SITE_ORIGIN;
}

/** A link Better Auth built on SITE_ORIGIN, moved to the request's domain (see linkOrigin). */
const mailLink = (env: AuthEnv, url: string, request: Request | undefined) =>
  url.startsWith(`${env.SITE_ORIGIN}/`) ? linkOrigin(env, request) + url.slice(env.SITE_ORIGIN.length) : url;

/**
 * Keep the user's GitHub login and picture current. The login ties the account to the gizlets in
 * their repositories; the picture is the account's. An account without a handle (src/handles.ts)
 * takes its login when nobody has it.
 */
async function syncGithubLogin(
  pool: Pool,
  account: { providerId: string; accountId: string; userId: string },
  profile: { id: string; login: string; avatar_url: string } | undefined,
): Promise<void> {
  if (account.providerId !== "github" || !profile || String(profile.id) !== account.accountId) return;
  const { login, avatar_url } = profile;
  if (typeof login !== "string") return;
  const image = typeof avatar_url === "string" && /^https:\/\//.test(avatar_url) ? avatar_url : null;
  await pool.query(`UPDATE "user" SET "githubLogin" = $1, image = coalesce($2, image) WHERE id = $3`, [login, image, account.userId]);
  if (RESERVED.has(login.toLowerCase())) return;
  await pool
    .query(
      `UPDATE "user" SET handle = $1 WHERE id = $2 AND handle IS NULL
          AND NOT EXISTS (SELECT 1 FROM "user" o WHERE lower(o.handle) = lower($1))
          AND NOT EXISTS (SELECT 1 FROM "handleHold" h WHERE h.handle = lower($1) AND h."userId" <> $2 AND h."expiresAt" > now())`,
      [login, account.userId],
    )
    .catch((e: unknown) => console.error("default handle failed", e));
}

/**
 * Sign-in providers currently usable to authenticate in this deployment.
 * Disabled legacy provider rows (e.g. retired twitter/discord rows when their credentials are not
 * configured) are excluded from `signInMethods()` and cannot satisfy last-account unlink checks.
 */
export function activeSignInProviders(
  env: Pick<
    AuthEnv,
    "GITHUB_CLIENT_ID" | "GITHUB_CLIENT_SECRET" | "X_CLIENT_ID" | "X_CLIENT_SECRET" | "DISCORD_CLIENT_ID" | "DISCORD_CLIENT_SECRET"
  >,
): string[] {
  const providers = ["credential"];
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) providers.push("github");
  if (env.X_CLIENT_ID && env.X_CLIENT_SECRET) providers.push("twitter");
  if (env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET) providers.push("discord");
  return providers;
}

/** Unlinking an OAuth provider clears its mirrored column on `"user"`. */
async function forgetSocialLogin(pool: Pool, account: { providerId: string; userId: string }): Promise<void> {
  if (account.providerId === "github") await pool.query(`UPDATE "user" SET "githubLogin" = NULL, image = NULL WHERE id = $1`, [account.userId]);
  if (account.providerId === "twitter") await pool.query(`UPDATE "user" SET "xLogin" = NULL WHERE id = $1`, [account.userId]);
  if (account.providerId === "discord") await pool.query(`UPDATE "user" SET "discordUsername" = NULL WHERE id = $1`, [account.userId]);
}

/**
 * Local runs only: Better Auth talks to github.com and api.github.com directly, so send those
 * requests to the fixture server (GITHUB_WEB, GITHUB_API) instead. The browser's trip to GitHub's
 * authorize page is rewritten the same way (devGithubResponse in src/api.ts).
 */
export function devGithubUrl(env: Pick<AuthEnv, "GITHUB_WEB" | "GITHUB_API" | "DEV_HOST_OVERRIDE">, url: string): string {
  if (env.GITHUB_WEB && url.startsWith("https://github.com/")) return `${env.GITHUB_WEB}/${url.slice("https://github.com/".length)}`;
  if (url.startsWith("https://api.github.com/") && env.GITHUB_API !== "https://api.github.com") return `${env.GITHUB_API}/${url.slice("https://api.github.com/".length)}`;
  return url;
}

let devEnv: AuthEnv | null = null;
function useDevGithub(env: AuthEnv) {
  if (env.DEV_HOST_OVERRIDE !== "1") return;
  if (!devEnv) {
    const real = globalThis.fetch;
    globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const to = devEnv ? devGithubUrl(devEnv, url) : url;
      if (to === url) return real(input, init);
      return real(input instanceof Request ? new Request(to, input) : to, init);
    };
  }
  devEnv = env;
}

export function authOptions(
  env: AuthEnv,
  pool: Pool,
  request?: Request,
  background?: (promise: Promise<unknown>) => void,
): BetterAuthOptions {
  const site = new URL(env.SITE_ORIGIN);
  const usableProviders = new Set(activeSignInProviders(env));
  let githubProfile: { id: string; login: string; avatar_url: string } | undefined;
  const github: NonNullable<BetterAuthOptions["socialProviders"]>["github"] = env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        redirectURI: `${linkOrigin({ SITE_ORIGIN: env.SITE_ORIGIN, SITE_DOMAINS: env.GITHUB_OAUTH_MIRRORS }, request)}/api/v1/auth/callback/github`,
        scope: ["read:org"],
        mapProfileToUser(profile) {
          githubProfile = profile;
          return {};
        },
      }
    : undefined;
  // Legacy sign-in only: if an environment still carries X or Discord OAuth credentials, preserve
  // sign-in for pre-existing linked accounts (`disableSignUp: true`), while blocking new links in
  // `hooks.before` so creator social profiles live in `user_social_links`.
  const twitter: NonNullable<BetterAuthOptions["socialProviders"]>["twitter"] = env.X_CLIENT_ID && env.X_CLIENT_SECRET
    ? {
        clientId: env.X_CLIENT_ID,
        clientSecret: env.X_CLIENT_SECRET,
        redirectURI: `${linkOrigin({ SITE_ORIGIN: env.SITE_ORIGIN, SITE_DOMAINS: env.X_OAUTH_MIRRORS }, request)}/api/v1/auth/callback/twitter`,
        disableSignUp: true,
        disableDefaultScope: true,
        scope: ["users.read", "tweet.read"],
      }
    : undefined;
  const discord: NonNullable<BetterAuthOptions["socialProviders"]>["discord"] = env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
    ? {
        clientId: env.DISCORD_CLIENT_ID,
        clientSecret: env.DISCORD_CLIENT_SECRET,
        redirectURI: `${linkOrigin({ SITE_ORIGIN: env.SITE_ORIGIN, SITE_DOMAINS: env.DISCORD_OAUTH_MIRRORS }, request)}/api/v1/auth/callback/discord`,
        disableSignUp: true,
        disableDefaultScope: true,
        scope: ["identify"],
        prompt: "consent",
        mapProfileToUser(profile) {
          if (!/^\d{17,20}$/.test(profile.id)) throw new Error("Invalid Discord user id");
          return { email: `${profile.id}@discord.placeholder.invalid`, emailVerified: false };
        },
      }
    : undefined;
  return {
    appName: "Gizlet",
    baseURL: env.SITE_ORIGIN,
    basePath: "/api/v1/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: pool,
    trustedOrigins: [
      env.SITE_ORIGIN,
      ...(env.DASHBOARD_ORIGIN?.trim()
        ? (() => {
            try {
              return [new URL(env.DASHBOARD_ORIGIN.trim()).origin];
            } catch {
              return [];
            }
          })()
        : []),
    ],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      // No session until the address is confirmed. Signing up again with a taken address
      // answers like a new sign-up (no account enumeration) and mails the owner instead.
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      onExistingUserSignUp: async ({ user }, request) => {
        const t = mailText(request);
        await sendMail(env, { to: user.email, subject: t.existingSubject, text: t.existingText(`${linkOrigin(env, request)}/login`) });
      },
      // Without it, Better Auth answers password-reset requests with an error instead.
      sendResetPassword: canSendMail(env)
        ? async ({ user, url }, request) => {
            const t = mailText(request);
            await sendMail(env, { to: user.email, subject: t.resetSubject, text: t.resetText(mailLink(env, url, request)) });
          }
        : undefined,
      // The reset link went to the address, so it is confirmed too.
      onPasswordReset: async ({ user }) => {
        await pool.query(`UPDATE "user" SET "emailVerified" = true WHERE id = $1`, [user.id]);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: canSendMail(env)
        ? async ({ user, url }, request) => {
            const t = mailText(request);
            // A confirmed account asking for this is changing its address; `user.email` is the new one.
            const change = user.emailVerified === true;
            await sendMail(env, {
              to: user.email,
              subject: change ? t.changeSubject : t.verifySubject,
              text: (change ? t.changeText : t.verifyText)(mailLink(env, url, request)),
            });
          }
        : undefined,
    },
    // read:org, besides the provider's read:user and user:email, lists the organizations whose gizlets the account may manage.
    socialProviders: { ...(github ? { github } : {}), ...(twitter ? { twitter } : {}), ...(discord ? { discord } : {}) },
    account: {
      // Signing in with GitHub never joins an existing account by email: an unverified
      // password account could otherwise capture it. Users link GitHub while signed in.
      // Linking needs a session, so the GitHub account's email may differ from the account's.
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        trustedProviders: ["github", ...(twitter ? ["twitter"] : []), ...(discord ? ["discord"] : [])],
        allowDifferentEmails: true,
      },
    },
    user: {
      changeEmail: { enabled: true },
      additionalFields: {
        githubLogin: { type: "string", required: false, input: false },
        // The shortest short link (src/links.ts) the account may claim; admins change it.
        linkMinLength: { type: "number", required: false, input: false, defaultValue: DEFAULT_LINK_MIN_LENGTH },
        // The account's page and card, gizlet.io/@<handle> (src/handles.ts), and when it last changed.
        handle: { type: "string", required: false, input: false },
        handleChangedAt: { type: "date", required: false, input: false },
      },
    },
    session: {
      additionalFields: {
        // The device flow client (src/auth.ts DEVICE_CLIENTS) of a console's session; null for browsers.
        clientId: { type: "string", required: false, input: false },
        // The handheld's own id (X-Gizlet-Device) when it signed in; its downloads before go to the account (src/fame.ts).
        deviceId: { type: "string", required: false, input: false },
        // What a console says of itself (PUT /api/v1/me/device, src/api.ts): its name (the
        // handheld's hostname), model and system version, for the account's list of devices.
        deviceName: { type: "string", required: false, input: false },
        deviceModel: { type: "string", required: false, input: false },
        osVersion: { type: "string", required: false, input: false },
        // How a handheld is reached on its network for Wi-Fi Access (src/lan.ts): the SHA-256 of
        // its LAN certificate's public key (hex), its hostname, its addresses (JSON array) and
        // whether the switch is on. Null until a handheld reports them.
        lanKey: { type: "string", required: false, input: false },
        lanHost: { type: "string", required: false, input: false },
        lanAddresses: { type: "string", required: false, input: false },
        lanAccess: { type: "boolean", required: false, input: false },
      },
    },
    databaseHooks: {
      account: {
        create: { after: async (a) => { await syncGithubLogin(pool, a, githubProfile); } },
        update: { after: async (a) => { await syncGithubLogin(pool, a, githubProfile); } },
        delete: {
          before: async (account) => {
            // Disabled legacy provider rows (e.g. twitter/discord when credentials are unset) must
            // never satisfy the last-account check when unlinking an active sign-in method.
            const { rows } = await pool.query<{ providerId: string }>(
              `SELECT "providerId" FROM account WHERE "userId" = $1 AND id <> $2`,
              [account.userId, account.id],
            );
            if (!rows.some((r) => usableProviders.has(r.providerId))) {
              throw new APIError("BAD_REQUEST", {
                code: "FAILED_TO_UNLINK_LAST_ACCOUNT",
                message: "You can't unlink your last active sign-in method.",
              });
            }
          },
          after: async (a) => forgetSocialLogin(pool, a),
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            const clientId = ctx?.path === "/device/token" ? (ctx.body as { client_id?: unknown } | undefined)?.client_id : undefined;
            if (typeof clientId === "string" && DEVICE_CLIENTS.includes(clientId)) {
              const device = ctx?.headers?.get("x-gizlet-device")?.trim();
              // A console stays signed in until it signs out, the account page signs it out or the
              // account is deleted. So far off, Better Auth's refresh (due 6 days before the end) never comes.
              const expiresAt = new Date(Date.now() + DEVICE_SESSION_MS);
              return { data: { ...session, clientId, expiresAt, ...(device && DEVICE_ID.test(device) ? { deviceId: device } : {}) } };
            }
          },
        },
      },
    },
    hooks: {
      // Legacy X/Discord credentials (when present) only preserve sign-in for existing accounts;
      // new OAuth links are disallowed because creator social profiles live in `user_social_links`.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/link-social") return;
        const provider = (ctx.body as { provider?: unknown } | undefined)?.provider;
        if (provider === "twitter" || provider === "discord") {
          throw new APIError("BAD_REQUEST", {
            code: "PROVIDER_NOT_FOUND",
            message: "X and Discord are managed as profile links under Account -> Profile.",
          });
        }
      }),
      // A console's session is never refreshed, which is what moved updatedAt (the account page's
      // "last active"); move it here instead, at most once a day, whenever the session is read.
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/get-session") return;
        const session = (ctx.context.returned as { session?: { id?: string; clientId?: string | null; updatedAt?: Date | string } } | null)?.session;
        if (!session?.id || !session.clientId || !DEVICE_CLIENTS.includes(session.clientId)) return;
        const idleMs = Date.now() - new Date(session.updatedAt ?? 0).valueOf();
        if (session.clientId === PUBLISH_CLIENT) {
          // Enforce the 90-day idle expiry before anything can touch updatedAt; only actual publish
          // API calls (hostedCall in src/api.ts) refresh a publish token's last-active time.
          if (idleMs > PUBLISH_IDLE_MS) {
            await pool.query("DELETE FROM session WHERE id = $1", [session.id]).catch(() => {});
            ctx.context.returned = null;
          }
          return;
        }
        if (idleMs < LAST_ACTIVE_STEP_MS) return;
        const update = pool.query(`UPDATE session SET "updatedAt" = now() WHERE id = $1`, [session.id]).catch(() => {});
        if (background) background(update);
        else await update;
      }),
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: {
        "/device": { ...DEVICE_RATE_LIMITS["/device"] },
        "/device/token": { ...DEVICE_RATE_LIMITS["/device/token"] },
      },
    },
    advanced: {
      // Cookies for gizlet.io and its subdomains; devices use bearer tokens instead.
      crossSubDomainCookies: site.hostname === "localhost" || site.hostname === "127.0.0.1" ? { enabled: false } : { enabled: true, domain: site.hostname },
      useSecureCookies: site.protocol === "https:",
      ipAddress: { ipAddressHeaders: ["x-gizlet-resolved-ip", "cf-connecting-ip"] },
      database: {
        // Migrations (migrations/pg/*.sql, scripts/pg.ts) own the schema; runtime validation would
        // introspect pg_catalog on every per-request Better Auth instance.
        validateSchema: false,
      },
      ...(background ? { backgroundTasks: { handler: background } } : {}),
    },
    plugins: [
      bearer(),
      deviceAuthorization({
        verificationUri: `${env.SITE_ORIGIN}/device`,
        expiresIn: "15m",
        interval: "5s",
        validateClient: (id) => DEVICE_CLIENTS.includes(id),
      }),
    ],
  };
}

/** One Better Auth instance per request: reuses the request-scoped `pgWrite` pool when inside `withPgScope`. */
export function createAuth(env: AuthEnv & { HYPERDRIVE: Hyperdrive }, request?: Request) {
  useDevGithub(env);
  let ownedPool: Pool | null = null;
  let pool: Pool;
  try {
    pool = pgWrite(env);
  } catch {
    ownedPool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
    pool = ownedPool;
  }
  const background: Promise<unknown>[] = [];
  const track = (promise: Promise<unknown>) => {
    background.push(promise.catch(() => {}));
  };
  return {
    auth: betterAuth(authOptions(env, pool, request, track)),
    pool,
    close: async () => {
      while (background.length) await Promise.allSettled(background.splice(0));
      if (ownedPool) await ownedPool.end().catch(() => {});
    },
  };
}

export type Auth = ReturnType<typeof createAuth>["auth"];
