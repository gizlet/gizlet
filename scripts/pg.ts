// Postgres migrations for Gizlet (migrations/pg/*.sql, applied in name order).
//
//   node scripts/pg.ts migrate               # apply pending migrations to $DATABASE_URL
//   node scripts/pg.ts verify-cutover        # verify IDENTITY sequences and legacy D1 backfill parity before deploy
//   node scripts/pg.ts mark-cutover-complete # record d1_cutover_verified AFTER the new Neon Worker is live
//   node scripts/pg.ts generate <name>       # write the next migration for changes to src/auth.ts
//   node scripts/pg.ts serve <port> [dir] # Postgres (PGlite) for local runs: in memory, or kept in <dir>
//
// `generate` applies the existing migrations to an in-memory database and asks Better Auth
// what its options in src/auth.ts still need.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { getMigrations } from "better-auth/db/migration";
import pg from "pg";
import { authOptions } from "../src/auth.ts";
import { servePGlite } from "./pg-server.ts";

const DIR = join(import.meta.dirname, "..", "migrations", "pg");

const LEGACY_GIZLET_D1_ID = process.env.LEGACY_GIZLET_D1_ID || "aea72ef2-aafb-4a5a-b6dc-047c9953788f";

async function queryLegacyD1<T extends Record<string, unknown>>(sql: string): Promise<T[] | null> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) return null;
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(LEGACY_GIZLET_D1_ID)}/query`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ sql }),
    },
  );
  if (res.status === 404) return null;
  const json = (await res.json()) as { success?: boolean; errors?: { code?: number; message?: string }[]; result?: { results?: T[] }[] };
  if (!res.ok || !json.success) {
    const notFound = json.errors?.some((e) => e.code === 7404 || /not found/i.test(e.message ?? ""));
    if (notFound) return null;
    throw new Error(`Legacy D1 query failed (${res.status}): ${JSON.stringify(json.errors ?? json)}`);
  }
  return json.result?.[0]?.results ?? [];
}

async function verifyCutover(pool: pg.Pool, options: { recordMarker?: boolean } = {}): Promise<void> {
  const { recordMarker = false } = options;
  const identityTables = ["comments", "fame_events", "blog_posts", "takedowns"] as const;
  for (const table of identityTables) {
    const stats = (await pool.query<{ max_id: string | null }>(`SELECT max(id)::text AS max_id FROM public.${table}`)).rows[0]!;
    const maxId = Number(stats.max_id ?? 0);
    if (maxId > 0) {
      const seqNameRow = (
        await pool.query<{ seq: string | null }>(`SELECT pg_get_serial_sequence($1, 'id') AS seq`, [`public.${table}`])
      ).rows[0];
      const seqName = seqNameRow?.seq;
      if (!seqName || !/^[a-zA-Z0-9_."]+$/.test(seqName)) {
        throw new Error(`public.${table}: unable to resolve IDENTITY sequence (${seqName})`);
      }
      const seq = (
        await pool.query<{ last_value: string | null; is_called: boolean }>(
          `SELECT last_value::text AS last_value, is_called FROM ${seqName}`,
        )
      ).rows[0];
      const lastVal = Number(seq?.last_value ?? 0);
      if (!seq || !seq.is_called || lastVal < maxId) {
        throw new Error(`public.${table}: IDENTITY sequence (last_value=${lastVal}, is_called=${seq?.is_called}) is behind MAX(id)=${maxId}`);
      }
    }
  }

  const cutoverMarker = await pool.query<{ ok: number }>(
    `SELECT 1 AS ok FROM public.system_state WHERE key = 'd1_cutover_verified'`,
  );
  if (cutoverMarker.rows.length > 0) {
    console.log("verified public cutover marker (d1_cutover_verified) and all IDENTITY sequences");
    return;
  }

  const parityTables = ["gizlets", "releases", "blog_posts", "comments", "takedowns"] as const;
  let checkedLegacyD1 = false;
  for (const table of parityTables) {
    const pgCount = Number((await pool.query<{ cnt: string }>(`SELECT count(*)::text AS cnt FROM public.${table}`)).rows[0]!.cnt);
    const d1Rows = await queryLegacyD1<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${table}`);
    if (d1Rows === null) {
      console.log(`verified public.${table}: pg=${pgCount}; legacy D1 skipped/retired`);
      continue;
    }
    checkedLegacyD1 = true;
    const d1Count = Number(d1Rows[0]?.cnt ?? 0);
    if (pgCount < d1Count) {
      throw new Error(
        `public.${table} backfill incomplete: Postgres has ${pgCount} rows while legacy D1 has ${d1Count} rows. Run scripts/migrate-d1-to-neon.ts before deploying.`,
      );
    }
    console.log(`verified public.${table}: pg=${pgCount} >= d1=${d1Count}`);
  }
  if (recordMarker && checkedLegacyD1) {
    await pool.query(
      `INSERT INTO public.system_state (key, updated_at) VALUES ('d1_cutover_verified', now())
       ON CONFLICT (key) DO UPDATE SET updated_at = now()`,
    );
    console.log("recorded public.system_state.d1_cutover_verified cutover completion marker");
  }
}

async function migrate(pool: pg.Pool): Promise<string[]> {
  await pool.query("CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const done = new Set((await pool.query<{ name: string }>("SELECT name FROM _migrations")).rows.map((r) => r.name));
  const applied: string[] = [];
  for (const name of (await readdir(DIR)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(await readFile(join(DIR, name), "utf8"));
      await client.query("INSERT INTO _migrations (name) VALUES ($1)", [name]);
      await client.query("COMMIT");
      applied.push(name);
    } catch (e) {
      await client.query("ROLLBACK");
      throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      client.release();
    }
  }
  return applied;
}

async function serve(port: number, dataDir?: string): Promise<{ url: string; stop: () => Promise<void> }> {
  const db = await PGlite.create(dataDir, { extensions: { pg_trgm } });
  const server = await servePGlite(db, port);
  return {
    url: server.url,
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}

const [command, arg, dir] = process.argv.slice(2);
if (command === "migrate") {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    const applied = await migrate(pool);
    console.log(applied.length ? `applied ${applied.join(", ")}` : "no pending migrations");
  } finally {
    await pool.end();
  }
} else if (command === "verify-cutover") {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await verifyCutover(pool, { recordMarker: false });
  } finally {
    await pool.end();
  }
} else if (command === "mark-cutover-complete") {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await verifyCutover(pool, { recordMarker: true });
  } finally {
    await pool.end();
  }
} else if (command === "generate") {
  if (!arg || !/^[a-z0-9_]+$/.test(arg)) throw new Error("usage: node scripts/pg.ts generate <snake_case_name>");
  const db = await serve(0);
  const pool = new pg.Pool({ connectionString: db.url, max: 1 });
  try {
    await migrate(pool);
    const env = { SITE_ORIGIN: "https://gizlet.io", GITHUB_API: "https://api.github.com", BETTER_AUTH_SECRET: "x".repeat(32), MAIL_FROM: "x" };
    const plan = await getMigrations(authOptions(env, pool), { throwOnUnsafe: true });
    const sql = (await plan.compileMigrations()).trim();
    if (!sql) {
      console.log("the schema is up to date");
    } else {
      const next = String((await readdir(DIR)).filter((f) => f.endsWith(".sql")).length + 1).padStart(4, "0");
      const file = join(DIR, `${next}_${arg}.sql`);
      await writeFile(file, `-- Generated by scripts/pg.ts from the Better Auth options in src/auth.ts.\n${sql}\n`);
      console.log(`wrote ${file}`);
    }
  } finally {
    await pool.end();
    await db.stop();
  }
} else if (command === "serve") {
  const db = await serve(Number(arg ?? 54320), dir);
  console.log(db.url);
  const stop = () => db.stop().then(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
} else {
  console.error("usage: node scripts/pg.ts migrate | verify-cutover | mark-cutover-complete | generate <name> | serve <port>");
  process.exit(2);
}
