import { compareVersions, type Channel } from "./schema.ts";

/** A stable Gizlet OS release, tagged on main; the macOS and Windows Launchers tag theirs the same way. */
export const OS_TAG = /^v(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}$/;
/** A development release of Gizlet OS's launcher and runtime, uploaded on every merge to main (no card image). */
export const OS_DEV_TAG = /^v(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}-dev\.(?:0|[1-9][0-9]{0,8})$/;
export const OS_FILE = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/;
const BOARD_PART = /^[a-z0-9_-]{1,64}$/;

/**
 * The newest complete release (its manifest, uploaded last, is there): on `stable`, of `vX.Y.Z`
 * directories only; on `dev`, the highest by SemVer of those and `vX.Y.Z-dev.N` ones.
 */
export async function latestOsTag(bucket: R2Bucket, channel: Channel = "stable"): Promise<string | null> {
  const tags: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: "releases/", delimiter: "/", cursor });
    for (const directory of page.delimitedPrefixes) {
      const tag = directory.slice("releases/".length, -1);
      if (OS_TAG.test(tag) || (channel === "dev" && OS_DEV_TAG.test(tag))) tags.push(tag);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  if (channel === "dev") {
    // A numeric collation would put v0.4.58-dev.1 after v0.4.58.
    tags.sort((first, second) => compareVersions(second, first));
  } else {
    const versions = new Intl.Collator("en", { numeric: true });
    tags.sort((first, second) => versions.compare(second, first));
  }
  for (const tag of tags) {
    if (await bucket.head(`releases/${tag}/manifest.json`)) return tag;
  }
  return null;
}

export async function latestOsRelease(bucket: R2Bucket, origin: string, channel: Channel = "stable") {
  const tag = await latestOsTag(bucket, channel);
  if (!tag) return null;
  const base = `${origin}/releases/${tag}`;
  const signature = await bucket.head(`releases/${tag}/manifest.json.sig`);
  return { tag, manifest_url: `${base}/manifest.json`, signature_url: signature ? `${base}/manifest.json.sig` : null };
}

/** A board's card image in a release manifest: the image and its SHA256SUMS, relative to the release. */
type BoardImage = { image?: { path?: string; checksum?: string; bytes?: unknown } };

export interface OsBoardRelease {
  tag: string;
  board: string;
  image: string;
  filename: string;
  checksum: string;
  bytes?: number;
}

export interface OsReleaseSet {
  tag: string;
  boards: Record<string, OsBoardRelease>;
}

/**
 * Every valid board card image in the latest stable Gizlet OS release manifest, keyed by
 * `<vendor>.<board>` (e.g. `rockchip.rk3326`, `rockchip.rk3566`, `allwinner.h700`, `allwinner.h700-lpddr3`, `allwinner.a133`).
 */
export async function latestOsReleases(bucket: R2Bucket, origin: string): Promise<OsReleaseSet | null> {
  const tag = await latestOsTag(bucket);
  if (!tag) return null;
  const manifest = await bucket.get(`releases/${tag}/manifest.json`);
  const data = await manifest?.json<{
    tag?: string;
    schema_version?: number;
    boards?: Record<string, Record<string, BoardImage | undefined> | undefined>;
  }>().catch(() => null);
  if (data?.schema_version !== 1 || data.tag !== tag || !data.boards || typeof data.boards !== "object") return null;

  const base = `${origin}/releases/${tag}`;
  const boards: Record<string, OsBoardRelease> = {};
  for (const [vendor, models] of Object.entries(data.boards)) {
    if (!BOARD_PART.test(vendor) || !models || typeof models !== "object") continue;
    for (const [model, entry] of Object.entries(models)) {
      if (!BOARD_PART.test(model)) continue;
      const image = entry?.image;
      if (typeof image?.path !== "string" || typeof image.checksum !== "string" || !OS_FILE.test(image.path) || !OS_FILE.test(image.checksum)) continue;
      const key = `${vendor}.${model}`;
      const resolved: OsBoardRelease = {
        tag,
        board: key,
        image: `${base}/${image.path}`,
        filename: image.path.split("/").pop()!,
        checksum: `${base}/${image.checksum}`,
      };
      if (typeof image.bytes === "number" && Number.isFinite(image.bytes) && image.bytes > 0) {
        resolved.bytes = image.bytes;
      }
      boards[key] = resolved;
    }
  }
  return Object.keys(boards).length > 0 ? { tag, boards } : null;
}

export function pickBoardRelease(releases: OsReleaseSet | null, candidates: readonly string[]): OsBoardRelease | null {
  if (!releases) return null;
  for (const key of candidates) {
    const match = releases.boards[key];
    if (match) return match;
  }
  return null;
}

export function availableOsReleases(bucket: R2Bucket, origin: string) {
  return latestOsReleases(bucket, origin).catch((error: unknown) => {
    console.error("Could not load the OS releases", error);
    return null;
  });
}

const RK3326_BOARDS = ["rockchip.rk3326", "gameconsole.r36", "gameconsole.r36s"] as const;

/**
 * The RK3326 / R36 family's card image in the latest release, and the board it is listed under.
 * Gizlet OS 0.8.0+ lists the shared RK3326 image as `rockchip.rk3326`; 0.4.50–0.7.x list it as
 * `gameconsole.r36`; earlier releases list the R36S's own image as `gameconsole.r36s`.
 */
export async function latestR36Release(bucket: R2Bucket, origin: string): Promise<OsBoardRelease | null> {
  return pickBoardRelease(await latestOsReleases(bucket, origin), RK3326_BOARDS);
}

export type R36Release = OsBoardRelease;

export function availableR36Release(bucket: R2Bucket, origin: string) {
  return latestR36Release(bucket, origin).catch((error: unknown) => {
    console.error("Could not load the R36 release", error);
    return null;
  });
}
