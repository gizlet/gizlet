// Board / SoC card images in the latest Gizlet OS release (src/os-release.ts):
// rockchip.rk3326 (since 0.8.0; legacy gameconsole.r36 / gameconsole.r36s),
// allwinner.h700, and allwinner.a133.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boardReleaseFor, latestOsBoardsRelease, latestR36Release } from "../../src/os-release.ts";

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

const socManifest = (tag: string, vendor: string, soc: string) => ({
  schema_version: 1,
  tag,
  boards: { [vendor]: { [soc]: { image: { path: `soc/${vendor}/${soc}/gizlet-os-${soc}.img.gz`, checksum: `soc/${vendor}/${soc}/SHA256SUMS` } } } },
});

const origin = "https://gizlet.io/assets";

test("the newest release's RK3326 SoC image", async () => {
  const release = await latestR36Release(
    bucket({ "v0.7.3": manifest("v0.7.3", "r36"), "v0.8.0": socManifest("v0.8.0", "rockchip", "rk3326") }),
    origin,
  );
  assert.deepEqual(release, {
    tag: "v0.8.0",
    board: "rockchip.rk3326",
    image: "https://gizlet.io/assets/releases/v0.8.0/soc/rockchip/rk3326/gizlet-os-rk3326.img.gz",
    filename: "gizlet-os-rk3326.img.gz",
    checksum: "https://gizlet.io/assets/releases/v0.8.0/soc/rockchip/rk3326/SHA256SUMS",
  });
});

test("multi-SoC release exposes rockchip.rk3326, allwinner.h700 and allwinner.a133", async () => {
  const multi = {
    schema_version: 1,
    tag: "v0.9.0",
    boards: {
      rockchip: {
        rk3326: { image: { path: "soc/rockchip/rk3326/gizlet-os-rk3326.img.gz", checksum: "soc/rockchip/rk3326/SHA256SUMS" } },
      },
      allwinner: {
        h700: { image: { path: "soc/allwinner/h700/gizlet-os-h700.img.gz", checksum: "soc/allwinner/h700/SHA256SUMS" } },
        a133: { image: { path: "soc/allwinner/a133/gizlet-os-a133.img.gz", checksum: "soc/allwinner/a133/SHA256SUMS" } },
      },
    },
  };
  const release = await latestOsBoardsRelease(bucket({ "v0.9.0": multi }), origin);
  assert.equal(release?.tag, "v0.9.0");
  assert.deepEqual(boardReleaseFor(release, ["allwinner.h700"]), {
    tag: "v0.9.0",
    board: "allwinner.h700",
    image: "https://gizlet.io/assets/releases/v0.9.0/soc/allwinner/h700/gizlet-os-h700.img.gz",
    filename: "gizlet-os-h700.img.gz",
    checksum: "https://gizlet.io/assets/releases/v0.9.0/soc/allwinner/h700/SHA256SUMS",
  });
  assert.deepEqual(boardReleaseFor(release, ["allwinner.a133"]), {
    tag: "v0.9.0",
    board: "allwinner.a133",
    image: "https://gizlet.io/assets/releases/v0.9.0/soc/allwinner/a133/gizlet-os-a133.img.gz",
    filename: "gizlet-os-a133.img.gz",
    checksum: "https://gizlet.io/assets/releases/v0.9.0/soc/allwinner/a133/SHA256SUMS",
  });
  assert.equal(boardReleaseFor(release, ["rockchip.rk3566"]), null);
});

test("rockchip.rk3326 takes precedence when a manifest lists both", async () => {
  const mixed = {
    schema_version: 1,
    tag: "v0.8.0",
    boards: {
      rockchip: { rk3326: { image: { path: "soc/rockchip/rk3326/gizlet-os-rk3326.img.gz", checksum: "soc/rockchip/rk3326/SHA256SUMS" } } },
      gameconsole: { r36: { image: { path: "boards/gameconsole/r36/gizlet-os-r36.img.gz", checksum: "boards/gameconsole/r36/SHA256SUMS" } } },
    },
  };
  const release = await latestR36Release(bucket({ "v0.8.0": mixed }), origin);
  assert.equal(release?.board, "rockchip.rk3326");
  assert.equal(release?.filename, "gizlet-os-rk3326.img.gz");
});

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
