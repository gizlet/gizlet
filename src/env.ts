export interface Env {
  /** Mirrored packages and store art, keyed github.com/<owner>/<repo>/<tag>/<file>. */
  BUCKET: R2Bucket;
  /** Cloudflare Images: scales store art into the PNGs handhelds draw (src/device-art.ts). */
  IMAGES: ImagesBinding;
  MIRROR: Queue<MirrorJob>;
  SCAN?: Queue<ScanJobMessage>;
  SCAN_MODE?: string;
  QUALITY?: Queue<{ id: string }>;
  AI?: Ai;
  QUALITY_RANK?: string;
  QUALITY_DAILY_NEURONS?: string;
  /** Optional fallback bearer token for external pull quality runners (`deep_ai`, `device_perf`). Staff Personal API Keys (`account` scope, `admin`/`curator` role) work without setting this. */
  QUALITY_RUNNER_TOKEN?: string;
  /** Strong-consistency Neon Postgres via Hyperdrive (caching disabled): auth, writes, transactions, crons. */
  HYPERDRIVE: Hyperdrive;
  /** Short-TTL cached Neon Postgres via Hyperdrive: anonymous public read-only SELECT queries. */
  HYPERDRIVE_READ?: Hyperdrive;
  /** Cloud storage of accounts' profiles (src/cloud.ts), keyed users/<userId>/profiles/<profileId>/. Private: only the API reads it. */
  CLOUD: R2Bucket;
  /** Bytes each account may store in the cloud; 1 GiB when unset. */
  CLOUD_QUOTA_BYTES?: string;
  /** "1" rejects write methods with 503 during planned maintenance windows. */
  READ_ONLY_MAINTENANCE?: string;

  SITE_ORIGIN: string;
  /** Origin of the standalone staff dashboard (dashboard.gizlet.io) allowed for SSO redirects. */
  DASHBOARD_ORIGIN?: string;
  /** Comma-separated bootstrap super-admins (`id:<userId>` or verified `email:<address>`), synced with gizlet-dashboard. */
  BOOTSTRAP_ADMINS?: string;
  DL_ORIGIN: string;
  /** Trusted mirror hostname to public Store image CDN hostname. */
  STORE_ART_CDNS?: Record<string, string>;
  /** Set only on the current request when it arrived through a configured mirror. */
  STORE_ART_ORIGIN?: string;
  /** github.com, or a fixture server in local tests. */
  GITHUB_WEB: string;
  GITHUB_RAW: string;
  /** api.github.com, or a fixture server in local tests. */
  GITHUB_API: string;
  /** The Gizlet GitHub App that reads repositories it is installed on, private ones included. Off without both. */
  GITHUB_APP_CLIENT_ID?: string;
  /** Its private key, PEM (PKCS#1 as GitHub issues it, or PKCS#8); a literal `\n` stands for a newline. */
  GITHUB_APP_PRIVATE_KEY?: string;
  /** The app's slug, for its install link. */
  GITHUB_APP_SLUG: string;
  /** A viewed gizlet is checked for a new release at most this often. */
  REFRESH_AFTER_SECONDS: string;
  /** Gizlets per Explore page; 24 when unset (local tests use fewer). */
  EXPLORE_PAGE_SIZE?: string;
  OIDC_ISSUER: string;
  OIDC_AUDIENCE: string;
  /** Override for the issuer's JWKS URL (local tests only). */
  OIDC_JWKS_URL?: string;
  KEEP_MIRRORED_RELEASES: string;
  /** Bytes in each part of a hosted gizlet's upload but the last (src/hosted.ts); 64 MiB when unset. Tests make it small. */
  HOSTED_PART_SIZE?: string;
  /** "1" uses local fixtures for development and tests. */
  DEV_HOST_OVERRIDE: string;

  /** Signs and encrypts Better Auth cookies and tokens. */
  BETTER_AUTH_SECRET: string;
  /**
   * Signs Wi-Fi Access tickets (src/lan.ts): an Ed25519 private key, PKCS#8 PEM; a literal `\n`
   * stands for a newline. Gizlet OS has the public key built in. Without it no ticket is signed.
   */
  LAN_TICKET_KEY?: string;
  /** GitHub OAuth app; GitHub sign-in is off without it. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_OAUTH_MIRRORS?: string;
  /** Optional legacy X/Discord OAuth credentials (sign-in only for pre-existing accounts; new linking is disabled). */
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  X_OAUTH_MIRRORS?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_OAUTH_MIRRORS?: string;
  /** Optional official Gizlet profile URLs pinned at rank 0 on each platform's leaderboard. */
  GIZLET_X_URL?: string;
  GIZLET_BILIBILI_URL?: string;
  GIZLET_XIAOHONGSHU_URL?: string;
  GIZLET_DOUYIN_URL?: string;
  GIZLET_YOUTUBE_URL?: string;
  GIZLET_TIKTOK_URL?: string;
  GIZLET_WEIBO_URL?: string;
  /** Account emails (Cloudflare Email Sending), from MAIL_FROM. Local runs log them instead. */
  MAIL?: SendEmail;
  MAIL_FROM: string;
  /** Domains links in our emails may use (src/auth.ts); set at deploy from the SITE_DOMAINS GitHub variable. */
  SITE_DOMAINS?: string;
  /** Comma-separated IPv4/IPv6 addresses or CIDRs of trusted gizlet-mirror nodes (checked against CF-Connecting-IP). */
  TRUSTED_MIRROR_IPS?: string;
  /** Cloudflare Workers Analytics Engine dataset for non-blocking HTTP request telemetry (`gizlet_http_v1`). */
  HTTP_STATS?: AnalyticsEngineDataset;
  /** This deploy's version: it names the paths of the site's scripts and stylesheet (src/index.ts). */
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  /** Set by src/site.ts on the request it makes for /_data/<lang>/...: the page's data, as JSON, in that language. */
  DATA_LANG?: string;
  /** Cloudflare Browser Run: draws Fame cards' PNGs from their pages (src/card.ts). */
  BROWSER?: Fetcher;
  /** Local runs only: a renderer that does the same with a local Chromium (scripts/card-renderer.ts). */
  CARD_RENDERER_URL?: string;
}

export interface MirrorJob {
  repo: string;
  tag: string;
  /** The release revision the job was queued for; jobs for older revisions do nothing. */
  revision: number;
}

export interface ScanJobMessage {
  id: string;
  repo: string;
  tag: string;
  revision: number;
}

/** The part of ExecutionContext the Worker uses (Hono's and workers-types' differ). */
export interface Waiter {
  waitUntil(promise: Promise<unknown>): void;
}
