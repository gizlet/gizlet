// Fame cards' PNGs (src/card-image.ts): drawn once per version, the current season's at most every 10
// minutes, a past season's only when it changes; a failed drawing falls back to the last one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CardBusy, cardImage, REDRAW_MS } from "../../src/card-image.ts";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";

function bucket() {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    async put(key: string, value: ArrayBuffer) {
      objects.set(key, new Uint8Array(value));
    },
    async get(key: string) {
      const bytes = objects.get(key);
      return bytes ? { body: new Response(bytes).body! } : null;
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };
}

const text = async (image: { body: ReadableStream }) => new Response(image.body).text();

test("the current season's card is drawn again at most every 10 minutes, and a past season's when it changes", async () => {
  const pg = await createTestPg();
  try {
    await seedUser(pg.pool, "u1");
    await pg.pool.query("INSERT INTO seasons (number, started_at, tiers) VALUES (3, to_timestamp(0), '[]'::jsonb)");
    const env = testEnv(pg.pool, { BUCKET: bucket() }) as never as Parameters<typeof cardImage>[0] & { BUCKET: ReturnType<typeof bucket> };
    const face = { userId: "u1", season: 0, side: "front" as const, frame: "card" as const };
    const drawn: string[] = [];
    const draw = (label: string) => async () => {
      drawn.push(label);
      return new TextEncoder().encode(label).buffer as ArrayBuffer;
    };
    const t0 = 1_800_000_000_000;

    const first = await cardImage(env, face, { version: "aaa", current: true }, draw("aaa"), t0);
    assert.equal(await text(first), "aaa");
    assert.equal(first.version, "aaa");
    // The same version is never drawn again.
    assert.equal(await text(await cardImage(env, face, { version: "aaa", current: true }, draw("again"), t0 + REDRAW_MS * 3)), "aaa");
    // Fame changed: within 10 minutes of the last drawing the card stays as it was drawn.
    const stale = await cardImage(env, face, { version: "bbb", current: true }, draw("bbb"), t0 + REDRAW_MS - 1);
    assert.equal(await text(stale), "aaa");
    assert.equal(stale.version, "aaa");
    // Then it is drawn again, and the old picture goes.
    const fresh = await cardImage(env, face, { version: "bbb", current: true }, draw("bbb"), t0 + REDRAW_MS);
    assert.equal(await text(fresh), "bbb");
    assert.deepEqual(drawn, ["aaa", "bbb"]);
    assert.deepEqual([...env.BUCKET.objects.keys()], ["cards/u1/s0/front-card-bbb.png"]);

    // A past season's card is drawn as soon as its version changes.
    const past = { ...face, season: 3 };
    await cardImage(env, past, { version: "p1", current: false }, draw("p1"), t0);
    assert.equal(await text(await cardImage(env, past, { version: "p2", current: false }, draw("p2"), t0 + 1000)), "p2");

    // A drawing that fails answers the last one; with none, the failure.
    const failing = async () => {
      throw new Error("no browser");
    };
    assert.equal(await text(await cardImage(env, face, { version: "ccc", current: true }, failing, t0 + REDRAW_MS * 5)), "bbb");
    await assert.rejects(cardImage(env, { ...face, side: "back" }, { version: "ccc", current: true }, failing, t0), /no browser/);
    // The failed attempt does not hold the face: the next one draws.
    assert.equal(await text(await cardImage(env, face, { version: "ccc", current: true }, draw("ccc"), t0 + REDRAW_MS * 5 + 1)), "ccc");
  } finally {
    await pg.close();
  }
});

test("a face is drawn once however many ask for it at first: the others wait for that drawing, or say it is being drawn", async () => {
  const pg = await createTestPg();
  try {
    await seedUser(pg.pool, "u2");
    const env = testEnv(pg.pool, { BUCKET: bucket() }) as never as Parameters<typeof cardImage>[0];
    const face = { userId: "u2", season: 0, side: "front" as const, frame: "og" as const };
    const card = { version: "v1", current: true };
    let draws = 0;
    let finish!: () => void;
    const slow = async () => {
      draws++;
      await new Promise<void>((resolve) => (finish = resolve));
      return new TextEncoder().encode("drawn").buffer as ArrayBuffer;
    };
    const t0 = Date.now();
    const first = cardImage(env, face, card, slow, t0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const others = Array.from({ length: 7 }, () => cardImage(env, face, card, slow, t0, 5_000));
    await assert.rejects(cardImage(env, face, card, slow, t0, 50), CardBusy);
    finish();
    for (const image of [await first, ...(await Promise.all(others))]) assert.equal(await text(image), "drawn");
    assert.equal(draws, 1);
  } finally {
    await pg.close();
  }
});
