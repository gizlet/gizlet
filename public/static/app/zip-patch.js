// Zero-copy client-side ZIP version patcher for `.gzl` packages.
//
// Reads only the EOCD, Central Directory, `manifest.json`, and `CHECKSUMS` from a File/Blob.
// When `manifest.json`'s `version` differs from `targetVersion`, writes a new stored
// `manifest.json` + updated `CHECKSUMS` + rebuilt Central Directory + EOCD into a tiny tail
// buffer, and returns a zero-copy `Blob` combining coalesced `file.slice(start, end)` ranges
// of all unchanged entries with the tail buffer. Every unchanged entry's raw local header,
// compressed data, optional data descriptor, Unix permissions (`external`), and timestamps
// remain byte-for-byte identical.

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MANIFEST = "manifest.json";
const ASSET_META = "asset.json";
const CHECKSUMS = "CHECKSUMS";
const MAX_META_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 20_000;
const MAX_CD_BYTES = 8 * 1024 * 1024;
const NL = String.fromCharCode(10);

export class ZipPatchError extends Error {}

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

let crcTable;
export function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function readSlice(blob, offset, length) {
  return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_META_BYTES) {
      await reader.cancel();
      throw new ZipPatchError("manifest.json or CHECKSUMS is too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Parse EOCD and Central Directory of a ZIP Blob/File. */
async function parseZipDirectory(file) {
  const size = file.size;
  if (size < 22) throw new ZipPatchError("not a ZIP archive");
  const tailLen = Math.min(size, 65_557);
  const tail = await readSlice(file, size - tailLen, tailLen);
  const tv = view(tail);

  let eocdPos = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === EOCD && i + 22 + tv.getUint16(i + 20, true) === tail.length) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) throw new ZipPatchError("not a ZIP archive");

  const disk = tv.getUint16(eocdPos + 4, true);
  const cdDisk = tv.getUint16(eocdPos + 6, true);
  const countDisk = tv.getUint16(eocdPos + 8, true);
  const count = tv.getUint16(eocdPos + 10, true);
  const dirSize = tv.getUint32(eocdPos + 12, true);
  const dirOffset = tv.getUint32(eocdPos + 16, true);
  if (disk !== 0 || cdDisk !== 0 || countDisk !== count) throw new ZipPatchError("spans several disks");
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) {
    throw new ZipPatchError("uses ZIP64, which is not supported");
  }
  const eocdAbs = size - tailLen + eocdPos;
  if (count > MAX_ENTRIES) throw new ZipPatchError(`has more than ${MAX_ENTRIES} files`);
  if (dirSize > MAX_CD_BYTES || dirOffset + dirSize > eocdAbs) throw new ZipPatchError("has a damaged central directory");

  const cd = await readSlice(file, dirOffset, dirSize);
  const cv = view(cd);
  const dec = new TextDecoder();
  const entries = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cv.getUint32(p, true) !== CENTRAL) throw new ZipPatchError("has a damaged central directory");
    const nameLen = cv.getUint16(p + 28, true);
    const extraLen = cv.getUint16(p + 30, true);
    const commentLen = cv.getUint16(p + 32, true);
    const end = p + 46 + nameLen + extraLen + commentLen;
    if (end > cd.length) throw new ZipPatchError("has a damaged central directory");
    const compressed = cv.getUint32(p + 20, true);
    const uncompressed = cv.getUint32(p + 24, true);
    const offset = cv.getUint32(p + 42, true);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff || offset === 0xffffffff) {
      throw new ZipPatchError("uses ZIP64, which is not supported");
    }
    if (offset >= dirOffset) throw new ZipPatchError("has a damaged central directory");
    entries.push({
      name: dec.decode(cd.subarray(p + 46, p + 46 + nameLen)),
      record: cd.slice(p, end),
      madeBy: cv.getUint16(p + 4, true),
      flags: cv.getUint16(p + 8, true),
      method: cv.getUint16(p + 10, true),
      time: cv.getUint16(p + 12, true),
      date: cv.getUint16(p + 14, true),
      crc: cv.getUint32(p + 16, true),
      compressed,
      size: uncompressed,
      offset,
      external: cv.getUint32(p + 38, true),
    });
    p = end;
  }
  return { entries, dirOffset };
}

/** Read and decompress a small metadata entry (`manifest.json` or `CHECKSUMS`). */
async function readEntryBytes(file, entry) {
  if (entry.flags & 1) throw new ZipPatchError(`has an encrypted ${entry.name}`);
  if (entry.compressed > MAX_META_BYTES || entry.size > MAX_META_BYTES) {
    throw new ZipPatchError(`has a ${entry.name} too large to read`);
  }
  const lfh = await readSlice(file, entry.offset, 30);
  const lv = view(lfh);
  if (lfh.length < 30 || lv.getUint32(0, true) !== LOCAL) throw new ZipPatchError(`has a damaged entry for ${entry.name}`);
  const dataOffset = entry.offset + 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
  const comp = await readSlice(file, dataOffset, entry.compressed);
  if (comp.length !== entry.compressed) throw new ZipPatchError(`has a damaged entry for ${entry.name}`);
  let out;
  if (entry.method === 0) out = comp;
  else if (entry.method === 8) out = await inflateRaw(comp);
  else throw new ZipPatchError(`compresses ${entry.name} with an unsupported method`);
  if (out.length !== entry.size || crc32(out) !== entry.crc) {
    throw new ZipPatchError(`has a damaged ${entry.name}`);
  }
  return out;
}

/** Build a stored (method 0) local file header + payload and matching central directory record. */
function buildStoredEntry(name, data, template) {
  const nameBytes = new TextEncoder().encode(name);
  const crc = crc32(data);
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const lv = view(local);
  lv.setUint32(0, LOCAL, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, 0, true);
  lv.setUint16(8, 0, true);
  lv.setUint16(10, template.time, true);
  lv.setUint16(12, template.date, true);
  lv.setUint32(14, crc, true);
  lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true);
  lv.setUint16(26, nameBytes.length, true);
  lv.setUint16(28, 0, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);

  return {
    local,
    central(offset) {
      const rec = new Uint8Array(46 + nameBytes.length);
      const cv = view(rec);
      cv.setUint32(0, CENTRAL, true);
      cv.setUint16(4, template.madeBy, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, template.time, true);
      cv.setUint16(14, template.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(38, template.external, true);
      cv.setUint32(42, offset, true);
      rec.set(nameBytes, 46);
      return rec;
    },
  };
}

/** Read and parse `manifest.json` from a `.gzl` File/Blob (for slot matching). */
export async function readManifest(file) {
  const { entries } = await parseZipDirectory(file);
  const entry = entries.find((e) => e.name === MANIFEST);
  if (!entry) throw new ZipPatchError("has no manifest.json at its root");
  const raw = await readEntryBytes(file, entry);
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(raw));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch (e) {
    if (e instanceof ZipPatchError) throw e;
    throw new ZipPatchError("has a manifest.json that is not a JSON object");
  }
}

/** Read and parse `asset.json` from a `.gzla` File/Blob (for shared asset slot matching). */
export async function readAssetMeta(file) {
  const { entries } = await parseZipDirectory(file);
  const matches = entries.filter((e) => e.name === ASSET_META);
  if (matches.length !== 1) {
    throw new ZipPatchError(matches.length === 0 ? "has no asset.json at its root" : "has asset.json twice");
  }
  const raw = await readEntryBytes(file, matches[0]);
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(raw));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    if (
      parsed.schema !== 1 ||
      typeof parsed.id !== "string" ||
      typeof parsed.name !== "string" ||
      (parsed.mount !== undefined && typeof parsed.mount !== "string")
    ) {
      throw new ZipPatchError("has an invalid asset.json");
    }
    return { ...parsed, mount: parsed.mount ?? "" };
  } catch (e) {
    if (e instanceof ZipPatchError) throw e;
    throw new ZipPatchError("has an asset.json that is not a JSON object");
  }
}

function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

function isSchema5Asset(a) {
  return (
    (a.kind ?? "dir") !== "dir" ||
    a.download === false ||
    a.required === false ||
    Boolean(a.generic) ||
    Boolean(a.title) ||
    Boolean(a.titles && Object.keys(a.titles).length > 0) ||
    Boolean(a.detect && a.detect.length > 0)
  );
}

function formatManifestAsset(a, schema) {
  if (schema === 4) {
    return { name: a.name, mount: a.mount ?? "", sha256: a.sha256, size: a.size };
  }
  const download = a.download !== false;
  return {
    name: a.name,
    ...(a.title ? { title: a.title } : {}),
    ...(a.titles && Object.keys(a.titles).length ? { titles: a.titles } : {}),
    kind: a.kind ?? "dir",
    mount: a.mount ?? "",
    download,
    required: a.required !== false,
    ...(a.generic ? { generic: true } : {}),
    ...(a.detect?.length ? { detect: a.detect } : {}),
    ...(download ? { size: a.size, sha256: a.sha256 } : {}),
  };
}

/**
 * Produce a zero-copy Blob with `manifest.json`'s `version` set to `targetVersion` (and, when
 * `resolvedAssets` is non-empty, `schema = 4` or `5` + `manifest.assets` updated cleanly) and its
 * `CHECKSUMS` entry updated. Returns the original file untouched when already up to date.
 *
 * By default `resolvedAssets` is treated as the complete authoritative slot list for the package
 * (as returned by `POST .../builds`). Pass `{ mergeHostedOnly: true }` to explicitly merge a
 * partial hosted-only list into an existing Schema 5 manifest while keeping `download = false`
 * slots untouched.
 */
export async function patchZipVersion(file, targetVersion, resolvedAssets = null, { mergeHostedOnly = false } = {}) {
  const { entries, dirOffset } = await parseZipDirectory(file);
  const manifestMatches = entries.filter((e) => e.name === MANIFEST);
  const checksumsMatches = entries.filter((e) => e.name === CHECKSUMS);
  if (manifestMatches.length !== 1) throw new ZipPatchError(manifestMatches.length === 0 ? "has no manifest.json at its root" : "has manifest.json twice");
  if (checksumsMatches.length !== 1) throw new ZipPatchError(checksumsMatches.length === 0 ? "has no CHECKSUMS at its root" : "has CHECKSUMS twice");
  const manifestEntry = manifestMatches[0];
  const checksumsEntry = checksumsMatches[0];

  let manifest;
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await readEntryBytes(file, manifestEntry)));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    manifest = parsed;
  } catch (e) {
    if (e instanceof ZipPatchError) throw e;
    throw new ZipPatchError("has a manifest.json that is not a JSON object");
  }

  let targetSchema = null;
  let normalizedAssets = null;
  if (Array.isArray(resolvedAssets) && resolvedAssets.length > 0) {
    if (mergeHostedOnly) {
      const existingAssets = Array.isArray(manifest.assets) ? manifest.assets : null;
      if (manifest.schema !== 5 || !existingAssets) {
        throw new ZipPatchError("mergeHostedOnly requires an existing schema 5 manifest with assets");
      }
      const resolvedByName = new Map(resolvedAssets.map((a) => [a.name, a]));
      for (const a of resolvedAssets) {
        if (a.download === false) {
          throw new ZipPatchError(`mergeHostedOnly cannot include non-hosted asset ${JSON.stringify(a.name)}`);
        }
        if (!existingAssets.some((e) => e && e.name === a.name && e.download !== false)) {
          throw new ZipPatchError(`mergeHostedOnly asset ${JSON.stringify(a.name)} does not match an existing hosted slot`);
        }
      }
      targetSchema = 5;
      normalizedAssets = existingAssets.map((e) => {
        const upd = e ? resolvedByName.get(e.name) : undefined;
        if (!upd) return e;
        return formatManifestAsset({ ...e, ...upd, download: true }, 5);
      });
    } else {
      targetSchema = resolvedAssets.some(isSchema5Asset) ? 5 : 4;
      normalizedAssets = resolvedAssets.map((a) => formatManifestAsset(a, targetSchema));
    }
  }

  const assetsUpToDate =
    !normalizedAssets ||
    (manifest.schema === targetSchema &&
      typeof manifest.kind === "string" &&
      manifest.kind.length > 0 &&
      canonicalJson(manifest.assets) === canonicalJson(normalizedAssets));

  if (manifest.version === targetVersion && assetsUpToDate) {
    return { blob: file, manifest, patched: false };
  }

  manifest.version = targetVersion;
  if (normalizedAssets) {
    manifest.schema = targetSchema;
    if (!manifest.kind) manifest.kind = "app";
    manifest.assets = normalizedAssets;
  }
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest, null, 2) + NL);
  const manifestSum = hex(await crypto.subtle.digest("SHA-256", manifestBytes));

  let checksumsText;
  try {
    checksumsText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await readEntryBytes(file, checksumsEntry));
  } catch (e) {
    if (e instanceof ZipPatchError) throw e;
    throw new ZipPatchError("has a CHECKSUMS that is not UTF-8");
  }
  let replaced = 0;
  const lines = checksumsText.split(NL).map((line) => {
    const m = /^([0-9a-fA-F]{64})( [ *])(.*?)(\r?)$/.exec(line);
    if (!m || m[3] !== MANIFEST) return line;
    replaced++;
    return `${manifestSum}${m[2]}${m[3]}${m[4]}`;
  });
  if (replaced !== 1) throw new ZipPatchError("has a CHECKSUMS without exactly one line for manifest.json");
  const checksumsBytes = new TextEncoder().encode(lines.join(NL));

  // Compute each entry's raw local span [offset, nextOffset) and coalesce contiguous kept spans.
  const allByOffset = [...entries].sort((a, b) => a.offset - b.offset);
  const nextStart = new Map();
  for (let i = 0; i < allByOffset.length; i++) {
    const curr = allByOffset[i];
    const next = i + 1 < allByOffset.length ? allByOffset[i + 1].offset : dirOffset;
    if (next <= curr.offset) throw new ZipPatchError("has overlapping or duplicate entry offsets");
    nextStart.set(curr, next);
  }

  const ranges = [];
  const pushRange = (offset, length) => {
    if (length <= 0) return;
    const prev = ranges[ranges.length - 1];
    if (prev && prev.offset + prev.length === offset) prev.length += length;
    else ranges.push({ offset, length });
  };

  let pos = 0;
  if (allByOffset.length > 0 && allByOffset[0].offset > 0) {
    pushRange(0, allByOffset[0].offset);
    pos = allByOffset[0].offset;
  }

  const newOffset = new Map();
  for (const e of allByOffset) {
    if (e === manifestEntry || e === checksumsEntry) continue;
    const length = nextStart.get(e) - e.offset;
    if (length < 30) throw new ZipPatchError(`has a damaged entry for ${e.name}`);
    newOffset.set(e, pos);
    pushRange(e.offset, length);
    pos += length;
  }

  const newManifest = buildStoredEntry(MANIFEST, manifestBytes, manifestEntry);
  const newChecksums = buildStoredEntry(CHECKSUMS, checksumsBytes, checksumsEntry);
  const centralFor = new Map();

  const manifestOffset = pos;
  centralFor.set(manifestEntry, newManifest.central(manifestOffset));
  pos += newManifest.local.length;

  const checksumsOffset = pos;
  centralFor.set(checksumsEntry, newChecksums.central(checksumsOffset));
  pos += newChecksums.local.length;

  const dirStart = pos;
  const records = entries.map((e) => {
    const made = centralFor.get(e);
    if (made) return made;
    const copy = e.record.slice();
    view(copy).setUint32(42, newOffset.get(e), true);
    return copy;
  });
  const newDirSize = records.reduce((n, r) => n + r.length, 0);
  const eocd = new Uint8Array(22);
  const ev = view(eocd);
  ev.setUint32(0, EOCD, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, newDirSize, true);
  ev.setUint32(16, dirStart, true);

  const totalSize = dirStart + newDirSize + eocd.length;
  if (totalSize > 0xffffffff) throw new ZipPatchError("would need ZIP64, which is not supported");

  const tailSize = newManifest.local.length + newChecksums.local.length + newDirSize + eocd.length;
  const tailBuffer = new Uint8Array(tailSize);
  let tp = 0;
  tailBuffer.set(newManifest.local, tp); tp += newManifest.local.length;
  tailBuffer.set(newChecksums.local, tp); tp += newChecksums.local.length;
  for (const r of records) {
    tailBuffer.set(r, tp);
    tp += r.length;
  }
  tailBuffer.set(eocd, tp);

  const slices = ranges.map((r) => file.slice(r.offset, r.offset + r.length));
  const blob = new Blob([...slices, tailBuffer], { type: "application/vnd.gizlet.package+zip" });
  return { blob, manifest, patched: true };
}
