// In-memory PGlite harness for unit tests, exposing a standard node-postgres Pool-compatible
// interface (including transactions via connect()/release() and pg_trgm extension).
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { attachTestPool } from "../../src/pg.ts";

const DIR = new URL("../../migrations/pg/", import.meta.url);
export const PG_MIGRATIONS = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

export interface TestPg {
  pglite: PGlite;
  pool: Pool;
  close(): Promise<void>;
}

/**
 * Wrap a PGlite instance in a `pg.Pool`-compatible adapter (supports `pool.query`, `pool.connect()`
 * with `client.query`/`client.release`, and `int8` safe number conversion matching `src/pg.ts`).
 */
export function wrapPGliteAsPool(db: PGlite): Pool {
  const runQuery = async <R extends QueryResultRow = QueryResultRow>(
    text: string | { text: string; values?: unknown[] },
    values?: unknown[],
  ): Promise<QueryResult<R>> => {
    const sql = typeof text === "string" ? text : text.text;
    const params = typeof text === "string" ? values : text.values;
    const res = await db.query<R>(sql, params);
    const rows = res.rows.map((row) => normalizeRow(row));
    return {
      rows,
      rowCount: res.affectedRows ?? rows.length,
      command: "",
      oid: 0,
      fields: [],
    } as QueryResult<R>;
  };

  let chain = Promise.resolve();
  const acquire = async () => {
    let release!: () => void;
    const prev = chain;
    chain = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        release();
      }
    };
  };

  return {
    query: async <R extends QueryResultRow = QueryResultRow>(
      text: string | { text: string; values?: unknown[] },
      values?: unknown[],
    ): Promise<QueryResult<R>> => {
      const release = await acquire();
      try {
        return await runQuery<R>(text, values);
      } finally {
        release();
      }
    },
    connect: async () => {
      // Serialize concurrent connect() and pool.query() callers on the single PGlite session.
      const release = await acquire();
      return {
        query: runQuery,
        release,
      } as unknown as PoolClient;
    },
    end: async () => {},
  } as unknown as Pool;
}

function normalizeRow<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === "bigint") out[k] = Number(v);
    else out[k] = v;
  }
  return out as T;
}

/** Create a migrated in-memory PGlite database with all `migrations/pg/*.sql` applied. */
export async function createTestPg(until?: string): Promise<TestPg> {
  const pglite = await PGlite.create(undefined, { extensions: { pg_trgm } });
  for (const f of PG_MIGRATIONS.filter((name) => !until || name < until)) {
    await pglite.exec(readFileSync(new URL(f, DIR), "utf8"));
  }
  const pool = wrapPGliteAsPool(pglite);
  return {
    pglite,
    pool,
    close: () => pglite.close(),
  };
}

/** Seed a minimal user in `public."user"` (and optional GitHub account row) for tests with FKs. */
export async function seedUser(
  pool: Pool,
  input:
    | string
    | {
        id: string;
        name?: string;
        email?: string;
        handle?: string | null;
        githubLogin?: string | null;
        githubId?: string | null;
        createdAt?: Date | number;
      },
): Promise<void> {
  const u = typeof input === "string" ? { id: input } : input;
  const email = u.email ?? `${u.id}@example.test`;
  const name = u.name ?? u.id;
  const createdAt = u.createdAt !== undefined ? (u.createdAt instanceof Date ? u.createdAt : new Date(u.createdAt)) : new Date();
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", "githubLogin", handle, "createdAt", "updatedAt")
     VALUES ($1, $2, $3, true, $4, $5, $6, $6)
     ON CONFLICT (id) DO NOTHING`,
    [u.id, name, email, u.githubLogin ?? null, u.handle ?? null, createdAt],
  );
  if (u.githubLogin) {
    await pool.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
       VALUES ($1, $2, 'github', $3, $4, $4)
       ON CONFLICT (id) DO NOTHING`,
      [`gh-${u.id}`, u.githubId ?? u.id, u.id, createdAt],
    );
  }
}

/** Build a test Env bound to `pool` (with `DEV_HOST_OVERRIDE: "1"` by default). */
export function testEnv<E extends Record<string, unknown>>(pool: Pool, extra: E = {} as E) {
  return attachTestPool(
    {
      HYPERDRIVE: { connectionString: "postgresql://test" } as unknown as Hyperdrive,
      DEV_HOST_OVERRIDE: "1",
      SITE_ORIGIN: "https://gizlet.io",
      DL_ORIGIN: "https://gizlet.io/assets",
      ...extra,
    },
    pool,
  );
}
