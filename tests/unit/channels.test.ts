// Release channels (src/schema.ts): a version with a prerelease part is a development release, and a
// development release's tag adds that part to the version its committed gizlet.toml says.
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { test } from "node:test";
import { latestOsRelease, latestOsTag } from "../../src/os-release.ts";
import { channelOf, compareVersions, parseGizletToml, stableVersionSql, tagVersion, withVersion } from "../../src/schema.ts";

const VERSIONS: [string, "stable" | "dev"][] = [
  ["0.4.1", "stable"],
  ["1.20.4.5", "stable"],
  ["1.0.0+build.7", "stable"],
  ["0.4.2-dev.17", "dev"],
  ["1.0.0-rc.1", "dev"],
  ["1.0.0-rc.1+build-2", "dev"],
  ["v0.4.2-dev.17", "dev"],
];

test("a version with a prerelease part is on the dev channel, others on stable", () => {
  for (const [version, channel] of VERSIONS) assert.equal(channelOf(version), channel, version);
});

test("SQL agrees with channelOf", async () => {
  const db = await PGlite.create();
  try {
    for (const [version, channel] of VERSIONS) {
      const res = await db.query<{ stable: boolean }>(`SELECT (${stableVersionSql("$1::text")}) AS stable`, [version]);
      assert.equal(res.rows[0]!.stable, channel === "stable", version);
    }
  } finally {
    await db.close();
  }
});

test("a stable release published after development releases of its version ranks above them", () => {
  assert.equal(compareVersions("0.4.1", "0.4.1-dev.20"), 1);
  assert.equal(compareVersions("0.4.2-dev.17", "0.4.1"), 1);
  assert.equal(compareVersions("0.4.2-dev.17", "0.4.2-dev.9"), 1);
});

test("a tag is v<version>, or adds a prerelease part to a version without one", () => {
  assert.equal(tagVersion("v0.4.1", "0.4.1"), "0.4.1");
  assert.equal(tagVersion("0.4.1", "0.4.1"), "0.4.1");
  assert.equal(tagVersion("v0.4.2-dev.17", "0.4.2"), "0.4.2-dev.17");
  assert.equal(tagVersion("v1.20.4.5-dev.3", "1.20.4.5"), "1.20.4.5-dev.3");
  // A version written with its own prerelease part keeps today's rule: the tag is exactly it.
  assert.equal(tagVersion("v1.0.0-rc.1", "1.0.0-rc.1"), "1.0.0-rc.1");
  assert.equal(tagVersion("v1.0.0-rc.1-dev.2", "1.0.0-rc.1"), null);
  assert.equal(tagVersion("v1.0.0+b-dev.2", "1.0.0+b"), null);
  // Another version, a build part, or an empty or malformed prerelease part.
  assert.equal(tagVersion("v0.5.0-dev.1", "0.4.2"), null);
  assert.equal(tagVersion("v0.4.2+build", "0.4.2"), null);
  assert.equal(tagVersion("v0.4.2-", "0.4.2"), null);
  assert.equal(tagVersion("v0.4.2-dev..1", "0.4.2"), null);
  assert.equal(tagVersion("v0.4.20", "0.4.2"), null);
});

test("a development release's packages are named with its full version", () => {
  const spec = parseGizletToml(`id = "dev.example.app"
name = "App"
version = "0.4.2"
[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "game"
`);
  const dev = withVersion(spec, "0.4.2-dev.17");
  assert.equal(dev.version, "0.4.2-dev.17");
  assert.deepEqual(dev.packages, [{ target: "aarch64-unknown-linux-gnu", tier: "lite", entry: "game", file: "dev.example.app-0.4.2-dev.17-aarch64-unknown-linux-gnu-lite.gzl" }]);
  assert.equal(spec.packages[0]!.file, "dev.example.app-0.4.2-aarch64-unknown-linux-gnu-lite.gzl");
  assert.equal(withVersion(spec, "0.4.2"), spec);
});

/** An R2 bucket with these release directories; `true` when the directory has its manifest. */
function bucket(dirs: Record<string, boolean>) {
  return {
    async list() {
      return { delimitedPrefixes: Object.keys(dirs).map((tag) => `releases/${tag}/`), truncated: false };
    },
    async head(key: string) {
      const [, tag, file] = key.split("/");
      return (file === "manifest.json" || file === "manifest.json.sig") && dirs[tag!] ? {} : null;
    },
  } as unknown as R2Bucket;
}

test("Gizlet OS: without a channel only vX.Y.Z; on dev, the highest of those and vX.Y.Z-dev.N", async () => {
  const dirs = { "v0.4.57": true, "v0.4.9": true, "v0.4.58-dev.211": true, "v0.4.58-dev.212": false, "v0.4.57-dev.300": true, "gizlet-ai-v1.2.0": true };
  assert.equal(await latestOsTag(bucket(dirs)), "v0.4.57");
  assert.equal(await latestOsTag(bucket(dirs), "stable"), "v0.4.57");
  // dev.212 has no manifest yet (its upload is not finished), so dev.211 is the newest.
  assert.equal(await latestOsTag(bucket(dirs), "dev"), "v0.4.58-dev.211");
  // After v0.4.58, its development releases rank below it, though a numeric collation would not say so.
  assert.equal(await latestOsTag(bucket({ "v0.4.58": true, "v0.4.58-dev.212": true }), "dev"), "v0.4.58");
  assert.deepEqual(await latestOsRelease(bucket(dirs), "https://gizlet.io/assets", "dev"), {
    tag: "v0.4.58-dev.211",
    manifest_url: "https://gizlet.io/assets/releases/v0.4.58-dev.211/manifest.json",
    signature_url: "https://gizlet.io/assets/releases/v0.4.58-dev.211/manifest.json.sig",
  });
});
