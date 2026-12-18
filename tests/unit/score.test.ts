import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pkcs1ToPkcs8 } from "../../src/pem.ts";
import { downloadPoints, ratingAverage, SCORE_SQL } from "../../src/score.ts";

let db: PGlite;
before(async () => {
  db = await PGlite.create();
});
after(async () => {
  await db.close();
});

/** The score SQL, run by Postgres. warnings null: no release is ready. */
async function computeScore(i: { ratingCount: number; ratingSum: number; downloads: number; marks: string[]; warnings: number | null }): Promise<number> {
  const res = await db.query<{ score: number }>(
    `SELECT ${SCORE_SQL} AS score FROM (SELECT $1::integer AS n, $2::integer AS s, $3::text AS ready_tag, $4::integer AS warnings, $5::boolean AS scanned, $6::double precision AS dl) AS x`,
    [i.ratingCount, i.ratingSum, i.warnings === null ? null : "v1", i.warnings ?? 0, i.marks.includes("scanned"), downloadPoints(i.downloads)],
  );
  return Number(res.rows[0]!.score);
}

const base = { ratingCount: 0, ratingSum: 0, downloads: 0, marks: [] as string[], warnings: 0 as number | null };

test("score: an unrated, undownloaded gizlet that passed its checks", async () => {
  // 25 for ratings at the prior (3 stars), 15 for clean checks.
  assert.equal(await computeScore(base), 40);
  assert.equal(await computeScore({ ...base, warnings: 2 }), 33);
  assert.equal(await computeScore({ ...base, warnings: null }), 25);
});

test("score: marks, downloads and ratings", async () => {
  assert.equal(await computeScore({ ...base, marks: ["scanned"] }), 50);
  assert.equal(await computeScore({ ...base, downloads: 9999 }), 65);
  assert.equal(await computeScore({ ...base, downloads: 1e9 }), 65);
  // One 5-star vote moves the mean from 3 to (15 + 5) / 6, not to 5.
  assert.equal(await computeScore({ ...base, ratingCount: 1, ratingSum: 5 }), 44);
  assert.equal(await computeScore({ ratingCount: 1000, ratingSum: 5000, downloads: 1e6, marks: ["scanned"], warnings: 0 }), 100);
  assert.equal(await computeScore({ ...base, ratingCount: 1000, ratingSum: 1000, warnings: null }), 0);
});

test("rating average", () => {
  assert.equal(ratingAverage(0, 0), null);
  assert.equal(ratingAverage(3, 13), 4.33);
});

test("a PKCS#1 key (as GitHub issues them) becomes the same PKCS#8 key", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pkcs1 = privateKey.export({ type: "pkcs1", format: "der" });
  const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" });
  assert.deepEqual(Buffer.from(pkcs1ToPkcs8(new Uint8Array(pkcs1))), pkcs8);
});
