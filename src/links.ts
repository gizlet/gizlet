/**
 * Short links: gizlet.io/<id> opens a gizlet's page. An id names one gizlet, and a gizlet has at
 * most one current id. Changing or removing it keeps the old id pointing at the same gizlet for
 * LINK_HOLD_MS, so links already shared keep working and nobody else can take it meanwhile.
 */
import { isBlocked, normalizeGizletRow, type GizletRow } from "./db.ts";
import type { Env } from "./env";
import { fromMs, pgRead, pgWrite, queryAll, queryOne, toMs, toMsOrNull, withTransaction, type PgExecutor } from "./pg.ts";
import { isHostedKey } from "./repo.ts";

export const LINK_MIN = 3;
export const LINK_MAX = 32;
export const DEFAULT_LINK_MIN_LENGTH = 6;
export const LINK_HOLD_MS = 30 * 24 * 60 * 60 * 1000;

const LINK_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export const RESERVED = new Set([
  "account", "assets", "blog", "login", "device", "devices", "dmca", "explore", "install", "flash", "open", "os", "static", "status", "favicon",
  "play", "controllers", "sdk", "shop", "create", "publish", "hosted",
  "about", "admin", "api", "app", "apps", "auth", "browse", "dashboard", "developer", "developers", "dl", "docs",
  "download", "downloads", "gizlet", "gizlets", "github", "help", "home", "legal", "link", "links", "logout", "mail", "me",
  "new", "news", "official", "privacy", "profile", "register", "releases", "search", "security", "settings", "signin",
  "signout", "signup", "status", "store", "support", "team", "terms", "u", "user", "users", "www",
]);

export type LinkProblem = "format" | "reserved" | "too_short" | "too_long";

export const normalizeLinkId = (id: string) => id.trim().toLowerCase();

export function linkProblem(id: string, minLength = LINK_MIN): LinkProblem | null {
  if (id.length > LINK_MAX) return "too_long";
  if (!LINK_ID.test(id)) return "format";
  if (RESERVED.has(id)) return "reserved";
  if (id.length < Math.max(LINK_MIN, minLength)) return "too_short";
  return null;
}

export const minLengthOf = (n: number | null | undefined) => (typeof n === "number" && Number.isInteger(n) ? n : DEFAULT_LINK_MIN_LENGTH);

export interface LinkRow {
  id: string;
  gizlet: string;
  repo: string;
  repository_id: number | null;
  user_id: string | null;
  expires_at: number | null;
  created_at: number;
}

function normalizeLink(raw: Record<string, unknown>): LinkRow {
  return {
    id: String(raw.id),
    gizlet: String(raw.gizlet),
    repo: String(raw.repo),
    repository_id: raw.repository_id == null ? null : Number(raw.repository_id),
    user_id: (raw.user_id as string | null) ?? null,
    expires_at: toMsOrNull(raw.expires_at as Date | string | number | null),
    created_at: toMs(raw.created_at as Date | string | number),
  };
}

type Gizlet = Pick<GizletRow, "repo" | "repository_id">;

export const gizletKey = (g: Gizlet) => (g.repository_id != null ? `id:${g.repository_id}` : `repo:${g.repo}`);

const keysArray = (g: Gizlet): string[] => (g.repository_id != null ? [`id:${g.repository_id}`, `repo:${g.repo}`] : [`repo:${g.repo}`]);

export const sameGizlet = (l: Pick<LinkRow, "gizlet">, g: Gizlet) => keysArray(g).includes(l.gizlet);

const live = (l: LinkRow, now: number) => l.expires_at === null || l.expires_at > now;

export async function getLink(env: Env, id: string): Promise<LinkRow | null> {
  const row = await queryOne(pgRead(env), "SELECT * FROM links WHERE id = $1", [id]);
  return row ? normalizeLink(row) : null;
}

async function linkTarget(env: Env, l: LinkRow): Promise<GizletRow | null> {
  const db = pgRead(env);
  if (l.repository_id != null) {
    const row = await queryOne(db, "SELECT * FROM gizlets WHERE repository_id = $1 ORDER BY updated_at DESC LIMIT 1", [l.repository_id]);
    return row ? normalizeGizletRow(row) : null;
  }
  const row = await queryOne(db, "SELECT * FROM gizlets WHERE repo = $1", [l.repo]);
  return row ? normalizeGizletRow(row) : null;
}

export async function resolveLink(env: Env, id: string): Promise<{ link: LinkRow; gizlet: GizletRow } | null> {
  const l = await getLink(env, id);
  if (!l || !live(l, Date.now())) return null;
  const g = await linkTarget(env, l);
  if (!g || isBlocked(g.visibility)) return null;
  return { link: l, gizlet: g };
}

export async function currentLink(env: Env, g: Gizlet): Promise<string | null> {
  const row = await queryOne<{ id: string }>(
    pgRead(env),
    "SELECT id FROM links WHERE expires_at IS NULL AND gizlet = ANY($1::text[]) ORDER BY created_at DESC LIMIT 1",
    [keysArray(g)],
  );
  return row?.id ?? null;
}

export async function currentLinks(env: Env, gizlets: Gizlet[]): Promise<Map<string, string>> {
  if (!gizlets.length) return new Map();
  const keys = [...new Set(gizlets.flatMap(keysArray))];
  const results = (
    await queryAll(pgRead(env), "SELECT * FROM links WHERE expires_at IS NULL AND gizlet = ANY($1::text[]) ORDER BY created_at DESC", [keys])
  ).map(normalizeLink);
  const out = new Map<string, string>();
  for (const g of gizlets) {
    const l = results.find((x) => sameGizlet(x, g));
    if (l) out.set(g.repo, l.id);
  }
  return out;
}

export type ClaimResult = { ok: true; id: string } | { ok: false; code: "taken" | "not_found" };

export async function claimLink(env: Env, g: Gizlet, id: string, userId: string | null, force = false): Promise<ClaimResult> {
  const now = Date.now();
  const keys = keysArray(g);
  const existsSql = isHostedKey(g.repo)
    ? "SELECT 1 FROM hosted_gizlets WHERE repo = $1 AND deleted_at IS NULL"
    : "SELECT 1 FROM gizlets WHERE repo = $1";
  return withTransaction(env, async (client) => {
    // Serialize claims in global order: short id first, then sorted gizlet identity keys (deadlock-free).
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`link:id:${id}`]);
    for (const k of [...new Set(keys)].sort()) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`link:gizlet:${k}`]);
    }
    const exists = await queryOne(client, existsSql, [g.repo]);
    if (!exists) return { ok: false, code: "not_found" as const };

    if (!force) {
      const conflict = await queryOne(
        client,
        `SELECT 1 FROM links o
          WHERE o.id = $1 AND NOT (o.gizlet = ANY($2::text[]))
            AND (o.expires_at IS NULL OR o.expires_at > $3)`,
        [id, keys, fromMs(now)],
      );
      if (conflict) return { ok: false, code: "taken" as const };
    }

    await client.query(
      "UPDATE links SET expires_at = $1 WHERE expires_at IS NULL AND gizlet = ANY($2::text[]) AND id <> $3",
      [fromMs(now + LINK_HOLD_MS), keys, id],
    );

    const res = await client.query(
      `INSERT INTO links (id, gizlet, repo, repository_id, user_id, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6)
       ON CONFLICT (id) DO UPDATE SET
         gizlet = excluded.gizlet,
         repo = excluded.repo,
         repository_id = excluded.repository_id,
         user_id = excluded.user_id,
         expires_at = NULL,
         created_at = excluded.created_at
       WHERE $7::boolean OR links.gizlet = ANY($8::text[]) OR (links.expires_at IS NOT NULL AND links.expires_at <= $6)`,
      [id, gizletKey(g), g.repo, g.repository_id ?? null, userId, fromMs(now), force, keys],
    );
    if ((res.rowCount ?? 0) > 0) return { ok: true, id };
    return { ok: false, code: "taken" as const };
  });
}

export async function releaseLink(env: Env, g: Gizlet): Promise<string | null> {
  const keys = keysArray(g);
  return withTransaction(env, async (client) => {
    for (const k of [...new Set(keys)].sort()) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`link:gizlet:${k}`]);
    }
    const row = await queryOne<{ id: string }>(
      client,
      "UPDATE links SET expires_at = $1 WHERE expires_at IS NULL AND gizlet = ANY($2::text[]) RETURNING id",
      [fromMs(Date.now() + LINK_HOLD_MS), keys],
    );
    return row?.id ?? null;
  });
}

export async function adoptRepositoryId<T extends Gizlet>(env: Env, g: T, id: number): Promise<T> {
  if (g.repository_id != null) return g;
  await withTransaction(env, async (client) => {
    await client.query("UPDATE gizlets SET repository_id = $1 WHERE repo = $2 AND repository_id IS NULL", [id, g.repo]);
    await bindLinks(client, g.repo, id);
  });
  return { ...g, repository_id: id };
}

/**
 * Move a repository's path-bound links onto its GitHub repository id inside an active transaction,
 * holding the path's current link if the id already has one.
 */
export async function bindLinks(exec: PgExecutor, repo: string, id: number): Promise<void> {
  const [byId, byPath] = [`id:${id}`, `repo:${repo}`];
  await exec.query(
    `UPDATE links SET expires_at = $1
      WHERE gizlet = $2 AND expires_at IS NULL
        AND EXISTS (SELECT 1 FROM links o WHERE o.gizlet = $3 AND o.expires_at IS NULL)`,
    [fromMs(Date.now() + LINK_HOLD_MS), byPath, byId],
  );
  await exec.query("UPDATE links SET gizlet = $1, repository_id = $2 WHERE gizlet = $3", [byId, id, byPath]);
}

export const shortUrl = (env: Pick<Env, "SITE_ORIGIN">, id: string) => `${env.SITE_ORIGIN}/${id}`;

export function shortLinkIn(input: string, hosts: string[]): string | null {
  const m = /^(?:https?:\/\/)?([^/?#\s]+)\/([^/?#\s]+)\/?(?:[?#]\S*)?$/i.exec(input.trim());
  if (!m || !hosts.includes(m[1]!.toLowerCase().replace(/^www\./, ""))) return null;
  const id = normalizeLinkId(m[2]!);
  return linkProblem(id) ? null : id;
}
