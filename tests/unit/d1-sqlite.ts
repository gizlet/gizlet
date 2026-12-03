// A D1 database for unit tests, over Node's in-memory SQLite: prepare/bind/first/all/run and batch,
// which runs its statements in one transaction as D1 does.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

const DIR = new URL("../../migrations/d1/", import.meta.url);
export const MIGRATIONS = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

/** A database with the D1 migrations applied, those before `until` only when it is given. */
export function migrated(until?: string): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const f of MIGRATIONS.filter((f) => !until || f < until)) db.exec(readFileSync(new URL(f, DIR), "utf8"));
  return db;
}

export const applyMigration = (db: DatabaseSync, name: string) => db.exec(readFileSync(new URL(name, DIR), "utf8"));

const plain = (row: unknown) => ({ ...(row as Record<string, unknown>) });

class Statement {
  private db: DatabaseSync;
  private sql: string;
  private params: SQLInputValue[];
  constructor(db: DatabaseSync, sql: string, params: SQLInputValue[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params: unknown[]) {
    return new Statement(this.db, this.sql, params as SQLInputValue[]);
  }
  async first<T>(column?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (!row) return null;
    return (column ? (row as Record<string, unknown>)[column] : plain(row)) as T;
  }
  async all<T>() {
    return this.execute() as { results: T[]; meta: { changes: number } };
  }
  async run() {
    return this.execute();
  }
  /** Rows for a statement that returns some, else the changes it made. */
  execute() {
    const statement = this.db.prepare(this.sql);
    if (statement.columns().length) return { results: statement.all(...this.params).map(plain), meta: { changes: 0 } };
    const done = statement.run(...this.params);
    return { results: [], meta: { changes: Number(done.changes) } };
  }
}

/** `env.DB` for code under test, over `db`. */
export function d1(db: DatabaseSync) {
  return {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.exec("BEGIN");
      try {
        const results = statements.map((s) => s.execute());
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

/** A stand-in for the accounts' Postgres pool: the queries src/fame.ts makes of "user". */
export function accounts(users: { id: string; login: string | null }[]) {
  return {
    async query(sql: string, params: unknown[]) {
      const wanted = new Set((params[0] as string[]).map((v) => v.toLowerCase()));
      const byId = /WHERE id = ANY/.test(sql);
      const rows = users.filter((u) => (byId ? wanted.has(u.id.toLowerCase()) : u.login !== null && wanted.has(u.login.toLowerCase()))).map((u) => ({ id: u.id, login: u.login?.toLowerCase() ?? null }));
      return { rows };
    },
  };
}
