import assert from "node:assert/strict";
import { test } from "node:test";
import { getGizlet, installTags, summary } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { storedSpec } from "../../src/schema.ts";
import { d1, migrated } from "./d1-sqlite.ts";

const TARGET = "aarch64-unknown-linux-gnu";
const NOW = Date.now();

function makeEnv(db: ReturnType<typeof migrated>): Env {
  return {
    DB: d1(db) as unknown as D1Database,
    SITE_ORIGIN: "https://gizlet.io",
    DL_ORIGIN: "https://gizlet.io/assets",
  } as unknown as Env;
}

function seedGizlet(
  db: ReturnType<typeof migrated>,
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
  db.prepare(
    `INSERT INTO gizlets (
       repo, owner, name_repo, repository_id, app_id, name, kind, category, tags,
       latest_tag, stable_tag, version, targets, tiers, visibility, publish,
       created_at, updated_at, checked_at
     ) VALUES (?, ?, ?, 101, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'listed', 1, ?, ?, ?)`,
  ).run(
    opts.repo,
    owner!,
    nameRepo!,
    opts.appId,
    opts.name,
    opts.kind,
    opts.category,
    JSON.stringify(opts.rawTags),
    opts.tag,
    opts.tag,
    opts.version,
    JSON.stringify([TARGET]),
    JSON.stringify(["lite"]),
    NOW,
    NOW,
    NOW,
  );
}

test("installTags and summary().tags return canonical tags for apps, services, and runtimes", async () => {
  const db = migrated();
  seedGizlet(db, {
    repo: "github.com/test/runner-game",
    appId: "dev.test.runner",
    name: "Runner",
    kind: "app",
    category: "game",
    rawTags: ["retro", "jump", "unknown-tag"],
    version: "1.2.0",
    tag: "v1.2.0",
  });
  seedGizlet(db, {
    repo: "github.com/test/vpn-svc",
    appId: "dev.test.vpn",
    name: "VPN",
    kind: "service",
    category: "app",
    rawTags: ["vpn", "backup"],
    version: "2.0.0",
    tag: "v2.0.0",
  });
  seedGizlet(db, {
    repo: "github.com/test/shared-rt",
    appId: "dev.test.rt",
    name: "Runtime",
    kind: "runtime",
    category: "app",
    rawTags: ["utility"],
    version: "1.0.0",
    tag: "v1.0.0",
  });

  const env = makeEnv(db);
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
});
