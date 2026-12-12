import { compareVersions, type Channel } from "./schema.ts";

/** A stable Gizlet OS release, tagged on main; the macOS and Windows Launchers tag theirs the same way. */
export const OS_TAG = /^v(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}$/;
/** A development release of Gizlet OS's launcher and runtime, uploaded on every merge to main (no card image). */
export const OS_DEV_TAG = /^v(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}-dev\.(?:0|[1-9][0-9]{0,8})$/;
export const OS_FILE = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/;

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
type BoardImage = { image?: { path?: string; checksum?: string } };

/**
 * The RK3326 / R36 family's card image in the latest release, and the board it is listed under.
 * Gizlet OS 0.8.0+ lists the shared RK3326 image as `rockchip.rk3326`; 0.4.50–0.7.x list it as
 * `gameconsole.r36`; earlier releases list the R36S's own image as `gameconsole.r36s`.
 */
export async function latestR36Release(bucket: R2Bucket, origin: string) {
  const tag = await latestOsTag(bucket);
  if (!tag) return null;
  const manifest = await bucket.get(`releases/${tag}/manifest.json`);
  const data = await manifest?.json<{
    tag?: string;
    schema_version?: number;
    boards?: {
      rockchip?: { rk3326?: BoardImage };
      gameconsole?: { r36?: BoardImage; r36s?: BoardImage };
    };
  }>().catch(() => null);
  const candidates: readonly [string, BoardImage["image"]][] = [
    ["rockchip.rk3326", data?.boards?.rockchip?.rk3326?.image],
    ["gameconsole.r36", data?.boards?.gameconsole?.r36?.image],
    ["gameconsole.r36s", data?.boards?.gameconsole?.r36s?.image],
  ];
  const match = candidates.find(([, entry]) => entry !== undefined);
  if (!match) return null;
  const [board, image] = match;
  if (data?.schema_version !== 1 || data.tag !== tag || typeof image?.path !== "string" ||
      typeof image.checksum !== "string" || !OS_FILE.test(image.path) || !OS_FILE.test(image.checksum)) return null;
  const base = `${origin}/releases/${tag}`;
  return {
    tag,
    board,
    image: `${base}/${image.path}`,
    filename: image.path.split("/").pop()!,
    checksum: `${base}/${image.checksum}`,
  };
}

export type R36Release = NonNullable<Awaited<ReturnType<typeof latestR36Release>>>;

export function availableR36Release(bucket: R2Bucket, origin: string) {
  return latestR36Release(bucket, origin).catch((error: unknown) => {
    console.error("Could not load the R36 release", error);
    return null;
  });
}
