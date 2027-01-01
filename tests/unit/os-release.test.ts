// The RK3326 / R36 family's card image in the latest Gizlet OS release (src/os-release.ts):
// listed as rockchip.rk3326 since 0.8.0, gameconsole.r36 in 0.4.50–0.7.x, and gameconsole.r36s before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { latestOsReleases, latestR36Release, pickBoardRelease } from "../../src/os-release.ts";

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

test("latestOsReleases parses multi-SoC boards with bytes and pickBoardRelease selects by priority", async () => {
  const multi = {
    schema_version: 1,
    tag: "v0.22.1",
    boards: {
      rockchip: {
        rk3326: { image: { path: "soc/rockchip/rk3326/gizlet-os-rk3326.img.gz", checksum: "soc/rockchip/rk3326/SHA256SUMS", bytes: 204352768 } },
        rk3566: { image: { path: "soc/rockchip/rk3566/gizlet-os-rk3566.img.gz", checksum: "soc/rockchip/rk3566/SHA256SUMS", bytes: 203410112 } },
      },
      allwinner: {
        h700: { image: { path: "soc/allwinner/h700/gizlet-os-h700.img.gz", checksum: "soc/allwinner/h700/SHA256SUMS", bytes: 201920405 } },
        "h700-lpddr3": { image: { path: "soc/allwinner/h700-lpddr3/gizlet-os-h700-lpddr3.img.gz", checksum: "soc/allwinner/h700-lpddr3/SHA256SUMS", bytes: 201920370 } },
        a133: { image: { path: "soc/allwinner/a133/gizlet-os-a133.img.gz", checksum: "soc/allwinner/a133/SHA256SUMS", bytes: 202128467 } },
      },
    },
  };
  const set = await latestOsReleases(bucket({ "v0.22.1": multi }), origin);
  assert.ok(set);
  assert.equal(set.tag, "v0.22.1");
  assert.equal(pickBoardRelease(set, ["allwinner.h700"])?.filename, "gizlet-os-h700.img.gz");
  assert.equal(pickBoardRelease(set, ["allwinner.h700"])?.bytes, 201920405);
  assert.equal(pickBoardRelease(set, ["allwinner.h700-lpddr3"])?.filename, "gizlet-os-h700-lpddr3.img.gz");
  assert.equal(pickBoardRelease(set, ["allwinner.a133"])?.filename, "gizlet-os-a133.img.gz");
  assert.equal(pickBoardRelease(set, ["rockchip.rk3326", "gameconsole.r36"])?.board, "rockchip.rk3326");
  assert.equal(pickBoardRelease(set, ["rockchip.rk3566"])?.filename, "gizlet-os-rk3566.img.gz");
  assert.equal(pickBoardRelease(set, ["unknown.soc"]), null);
});

test("latestOsReleases ignores newer dev releases with boards so web /install stays stable-only", async () => {
  const devWithBoards = {
    schema_version: 1,
    tag: "v0.22.2-dev.7",
    channel: "dev",
    boards: {
      rockchip: {
        rk3326: { image: { path: "soc/rockchip/rk3326/gizlet-os-rk3326.img.gz", checksum: "soc/rockchip/rk3326/SHA256SUMS", bytes: 204352768 } },
      },
    },
  };
  const set = await latestOsReleases(
    bucket({ "v0.22.1": socManifest("v0.22.1", "rockchip", "rk3326"), "v0.22.2-dev.7": devWithBoards }),
    origin,
  );
  assert.ok(set);
  assert.equal(set.tag, "v0.22.1");
});
