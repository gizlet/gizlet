import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool } from "pg";
import { getGizlet, installTags, summary } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { storedSpec } from "../../src/schema.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

const TARGET = "aarch64-unknown-linux-gnu";
const NOW = new Date();

function makeEnv(pool: Pool): Env {
  return testEnv(pool) as unknown as Env;
}

async function seedGizlet(
  pool: Pool,
  opts: {
    repo: string;
    appId: string;
    name: string;
    kind: "app" | "service" | "runtime";
    category: string;
    rawTags: string[];
    version: string;
    tag: string;
  },
) {
  const [, owner, nameRepo] = opts.repo.split("/");
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, repository_id, app_id, name, kind, category, tags,
       latest_tag, stable_tag, version, targets, tiers, visibility, publish,
       created_at, updated_at, checked_at
     ) VALUES ($1, $2, $3, 101, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12::text[], $13::text[], 'listed', true, $14, $14, $14)`,
    [
      opts.repo,
      owner!,
      nameRepo!,
      opts.appId,
      opts.name,
      opts.kind,
      opts.category,
      opts.rawTags,
      opts.tag,
      opts.tag,
      opts.version,
      [TARGET],
      ["lite"],
      NOW,
    ],
  );
}

test("installTags and summary().tags return canonical tags for apps, services, and runtimes", async () => {
  const db = await createTestPg();
  try {
    await seedGizlet(db.pool, {
      repo: "github.com/test/runner-game",
      appId: "dev.test.runner",
      name: "Runner",
      kind: "app",
      category: "game",
      rawTags: ["retro", "jump", "unknown-tag"],
      version: "1.2.0",
      tag: "v1.2.0",
    });
    await seedGizlet(db.pool, {
      repo: "github.com/test/vpn-svc",
      appId: "dev.test.vpn",
      name: "VPN",
      kind: "service",
      category: "app",
      rawTags: ["vpn", "backup"],
      version: "2.0.0",
      tag: "v2.0.0",
    });
    await seedGizlet(db.pool, {
      repo: "github.com/test/shared-rt",
      appId: "dev.test.rt",
      name: "Runtime",
      kind: "runtime",
      category: "app",
      rawTags: ["utility"],
      version: "1.0.0",
      tag: "v1.0.0",
    });

    const env = makeEnv(db.pool);
    const appRow = (await getGizlet(env, "github.com/test/runner-game"))!;
    const svcRow = (await getGizlet(env, "github.com/test/vpn-svc"))!;
    const rtRow = (await getGizlet(env, "github.com/test/shared-rt"))!;

    // Fallback to rowClassification when spec is null
    assert.deepEqual(installTags(appRow, "app", null), ["arcade", "platformer"]);
    assert.deepEqual(installTags(svcRow, "service", null), ["network", "sync"]);
    assert.deepEqual(installTags(rtRow, "runtime", null), []);

    // Picked release spec_json tags (e.g., dev channel with updated tags) win over row fallback
    const devSpec = storedSpec(
      JSON.stringify({
        schema: 2,
        id: "dev.test.runner",
        name: "Runner",
        version: "1.3.0-dev.1",
        kind: "app",
        category: "game",
        tags: ["shmup", "roguelike"],
        packages: [{ file: "runner.gzl", target: TARGET, tier: "lite", entry: "bin/run" }],
      }),
      appRow.repo,
    );
    assert.deepEqual(installTags(appRow, "app", devSpec), ["rpg", "shooter"]);

    // /v1/updates `about` uses summary(env, g).tags
    assert.deepEqual(summary(env, appRow).tags, ["arcade", "platformer"]);
    assert.deepEqual(summary(env, svcRow).tags, ["network", "sync"]);
    assert.deepEqual(summary(env, rtRow).tags, []);
  } finally {
    await db.close();
  }
});
