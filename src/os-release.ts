export const OS_TAG = /^v(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}$/;
export const OS_FILE = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/;

export async function latestOsTag(bucket: R2Bucket): Promise<string | null> {
  const tags: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: "releases/", delimiter: "/", cursor });
    for (const directory of page.delimitedPrefixes) {
      const tag = directory.slice("releases/".length, -1);
      if (OS_TAG.test(tag)) tags.push(tag);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const versions = new Intl.Collator("en", { numeric: true });
  tags.sort((first, second) => versions.compare(second, first));
  for (const tag of tags) {
    if (await bucket.head(`releases/${tag}/manifest.json`)) return tag;
  }
  return null;
}

export async function latestOsRelease(bucket: R2Bucket, origin: string) {
  const tag = await latestOsTag(bucket);
  if (!tag) return null;
  const base = `${origin}/releases/${tag}`;
  const signature = await bucket.head(`releases/${tag}/manifest.json.sig`);
  return { tag, manifest_url: `${base}/manifest.json`, signature_url: signature ? `${base}/manifest.json.sig` : null };
}

/** A board's card image in a release manifest: the image and its SHA256SUMS, relative to the release. */
type BoardImage = { image?: { path?: string; checksum?: string } };

/**
 * The R36S's card image in the latest release. Gizlet OS 0.4.50 builds one image for the R36 family
 * (the R36S V30 and R36MAX2) and lists it as `gameconsole.r36`; releases before it list `gameconsole.r36s`.
 */
export async function latestR36sRelease(bucket: R2Bucket, origin: string) {
  const tag = await latestOsTag(bucket);
  if (!tag) return null;
  const manifest = await bucket.get(`releases/${tag}/manifest.json`);
  const data = await manifest?.json<{
    tag?: string;
    schema_version?: number;
    boards?: { gameconsole?: { r36?: BoardImage; r36s?: BoardImage } };
  }>().catch(() => null);
  const boards = data?.boards?.gameconsole;
  const image = boards?.r36?.image ?? boards?.r36s?.image;
  if (data?.schema_version !== 1 || data.tag !== tag || typeof image?.path !== "string" ||
      typeof image.checksum !== "string" || !OS_FILE.test(image.path) || !OS_FILE.test(image.checksum)) return null;
  const base = `${origin}/releases/${tag}`;
  return {
    tag,
    image: `${base}/${image.path}`,
    filename: image.path.split("/").pop()!,
    checksum: `${base}/${image.checksum}`,
  };
}

export type R36sRelease = NonNullable<Awaited<ReturnType<typeof latestR36sRelease>>>;

export function availableR36sRelease(bucket: R2Bucket, origin: string) {
  return latestR36sRelease(bucket, origin).catch((error: unknown) => {
    console.error("Could not load the R36S release", error);
    return null;
  });
}
