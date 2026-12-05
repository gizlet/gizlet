// The R36 family's card image in the latest Gizlet OS release (src/os-release.ts): listed as
// gameconsole.r36 since the R36S V30 and R36MAX2 share one image (0.4.50), as gameconsole.r36s before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { latestR36Release } from "../../src/os-release.ts";

/** An R2 bucket holding these manifests, by release tag. */
function bucket(manifests: Record<string, unknown>) {
  const keys = Object.keys(manifests).map((tag) => `releases/${tag}/manifest.json`);
  return {
    async list() {
      return { delimitedPrefixes: Object.keys(manifests).map((tag) => `releases/${tag}/`), truncated: false };
    },
    async head(key: string) {
      return keys.includes(key) ? {} : null;
    },
    async get(key: string) {
      const tag = key.split("/")[1]!;
      return key.endsWith("/manifest.json") && tag in manifests ? { json: async () => manifests[tag] } : null;
    },
  } as unknown as R2Bucket;
}

const manifest = (tag: string, board: string) => ({
  schema_version: 1,
  tag,
  boards: { gameconsole: { [board]: { image: { path: `boards/gameconsole/${board}/gizlet-os-${board}.img.gz`, checksum: `boards/gameconsole/${board}/SHA256SUMS` } } } },
});

const origin = "https://gizlet.io/assets";

test("the newest release's R36 family image", async () => {
  const release = await latestR36Release(bucket({ "v0.4.49": manifest("v0.4.49", "r36s"), "v0.4.51": manifest("v0.4.51", "r36") }), origin);
  assert.deepEqual(release, {
    tag: "v0.4.51",
    board: "gameconsole.r36",
    image: "https://gizlet.io/assets/releases/v0.4.51/boards/gameconsole/r36/gizlet-os-r36.img.gz",
    filename: "gizlet-os-r36.img.gz",
    checksum: "https://gizlet.io/assets/releases/v0.4.51/boards/gameconsole/r36/SHA256SUMS",
  });
});

test("a release from before the R36 family lists the R36S's own image", async () => {
  const release = await latestR36Release(bucket({ "v0.4.49": manifest("v0.4.49", "r36s") }), origin);
  assert.equal(release?.board, "gameconsole.r36s");
  assert.equal(release?.image, "https://gizlet.io/assets/releases/v0.4.49/boards/gameconsole/r36s/gizlet-os-r36s.img.gz");
});

test("a release with neither has no image", async () => {
  assert.equal(await latestR36Release(bucket({ "v0.4.52": manifest("v0.4.52", "other") }), origin), null);
});
