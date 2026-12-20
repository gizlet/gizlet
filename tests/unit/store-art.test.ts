import assert from "node:assert/strict";
import { test } from "node:test";
import { assetDownloadUrl, packageUrl, storeArtUrl } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";

const site = "https://gizlet.io/assets";
const cdn = "https://dl.gizway.com/assets";
const env = { DL_ORIGIN: site, STORE_ART_ORIGIN: cdn } as Env;
const work = { repo: "gizlet.io/author/game", private: false, publish: true, visibility: "published", art_revision: "1.1740000000000" } as const;

test("hosted Store images preserve the source key, tag and nested image paths", () => {
  const path = "/gizlet.io/author/game/v1.0.0%2B1/store/covers/Art%2B1.JPEG";
  assert.equal(storeArtUrl(env, work, "v1.0.0+1", "store/covers/Art+1.JPEG"), `${cdn}${path}?rev=1.1740000000000`);
  assert.equal(storeArtUrl(env, { ...work, art_revision: "2.1740000000000" }, "v1.0.0+1", "store/covers/Art+1.JPEG"), `${cdn}${path}?rev=2.1740000000000`);
  assert.equal(storeArtUrl(env, { ...work, art_revision: null }, "v1.0.0+1", "store/covers/Art+1.JPEG"), site + path);
  assert.equal(storeArtUrl({ DL_ORIGIN: site } as Env, work, "v1.0.0+1", "store/covers/Art+1.JPEG"), site + path);
});

test("non-public images and hash-pinned downloads keep the site origin", () => {
  for (const change of [{ private: true }, { publish: false }, { visibility: "unpublished" }, { visibility: "blocked" }] as const) {
    assert.equal(storeArtUrl(env, { ...work, ...change }, "v1.0.0", "~device/icon.png"), `${site}/${work.repo}/v1.0.0/~device/icon.png`);
  }
  const release = { repo: work.repo, tag: "v1.0.0", sha256: "a".repeat(64) };
  assert.equal(packageUrl(env, { ...release, file: "game.gzl" }), `${site}/${work.repo}/v1.0.0/game.gzl?sha256=${release.sha256}`);
  assert.equal(assetDownloadUrl(env, { ...release, file: "data.gzla" }), `${site}/${work.repo}/v1.0.0/data.gzla?sha256=${release.sha256}`);
});
