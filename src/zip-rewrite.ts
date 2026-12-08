/**
 * Give a .gzl package another version without touching anything else in it: a hosted gizlet's
 * build is uploaded with whatever version its developer's computer wrote, and the same bytes are
 * released as `X.Y.Z-dev.N` and later as `X.Y.Z` (src/hosted.ts). Only `manifest.json`'s
 * `version`, and the `manifest.json` line of `CHECKSUMS`, change: both entries are written again,
 * stored, after the others, whose local headers and data are copied byte for byte, followed by a
 * new central directory. ZIP64 archives are refused, as the checks refuse them (src/check.ts).
 *
 * Kept free of Worker bindings: `read` and `stream` reach the original bytes, so the unit tests
 * run it on a buffer and the Worker on an R2 object.
 */

export class ZipRewriteError extends Error {}

/** The original package's bytes: a slice, and a stream of a (possibly large) slice. */
export interface ZipSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
  stream(offset: number, length: number): Promise<ReadableStream<Uint8Array>>;
}

export interface Rewritten {
  /** The new package's length, known before a byte of it is read. */
  size: number;
  /** The manifest as written, for the caller's own checks. */
  manifest: Record<string, unknown>;
  body(): ReadableStream<Uint8Array>;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MANIFEST = "manifest.json";
const CHECKSUMS = "CHECKSUMS";
/** Both rewritten entries are small: refuse to inflate anything bigger. */
const MAX_SMALL = 4 * 1024 * 1024;
/** Match src/check.ts: refuse an oversized central directory before buffering it in memory. */
const MAX_ENTRIES = 20_000;
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;

interface CentralEntry {
  name: string;
  /** The whole central record, to copy with its local offset patched. */
  record: Uint8Array;
  flags: number;
  method: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
  time: number;
  date: number;
  madeBy: number;
  external: number;
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

let CRC_TABLE: Uint32Array | undefined;
export function crc32(data: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_SMALL) {
      await reader.cancel();
      throw new ZipRewriteError("has a manifest.json or CHECKSUMS too large to read");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

function parseCentral(dir: Uint8Array, count: number): CentralEntry[] {
  const v = view(dir);
  const entries: CentralEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.length || v.getUint32(p, true) !== CENTRAL) throw new ZipRewriteError("has a damaged central directory");
    const nameLength = v.getUint16(p + 28, true);
    const extraLength = v.getUint16(p + 30, true);
    const commentLength = v.getUint16(p + 32, true);
    const end = p + 46 + nameLength + extraLength + commentLength;
    if (end > dir.length) throw new ZipRewriteError("has a damaged central directory");
    const compressed = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const offset = v.getUint32(p + 42, true);
    if (compressed === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new ZipRewriteError("uses ZIP64, which is not supported");
    entries.push({
      name: new TextDecoder().decode(dir.subarray(p + 46, p + 46 + nameLength)),
      record: dir.slice(p, end),
      madeBy: v.getUint16(p + 4, true),
      flags: v.getUint16(p + 8, true),
      method: v.getUint16(p + 10, true),
      time: v.getUint16(p + 12, true),
      date: v.getUint16(p + 14, true),
      crc: v.getUint32(p + 16, true),
      compressed,
      size,
      offset,
      external: v.getUint32(p + 38, true),
    });
    p = end;
  }
  return entries;
}

async function entryBytes(src: ZipSource, e: CentralEntry): Promise<Uint8Array> {
  if (e.flags & 1) throw new ZipRewriteError(`has an encrypted ${e.name}`);
  if (e.compressed > MAX_SMALL || e.size > MAX_SMALL) throw new ZipRewriteError(`has a ${e.name} too large to read`);
  const head = await src.read(e.offset, 30);
  const h = view(head);
  if (head.length < 30 || h.getUint32(0, true) !== LOCAL) throw new ZipRewriteError(`has a damaged entry for ${e.name}`);
  const start = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
  const data = await src.read(start, e.compressed);
  if (data.length !== e.compressed) throw new ZipRewriteError(`has a damaged entry for ${e.name}`);
  let out: Uint8Array;
  if (e.method === 0) out = data;
  else if (e.method === 8) out = await inflateRaw(data);
  else throw new ZipRewriteError(`compresses ${e.name} with a method other than deflate`);
  if (out.length !== e.size || crc32(out) !== e.crc) throw new ZipRewriteError(`has a damaged ${e.name}`);
  return out;
}

/** A stored entry's local header and data, and its central record (offset patched in later). */
function storedEntry(name: string, data: Uint8Array, like: CentralEntry): { local: Uint8Array; central: (offset: number) => Uint8Array } {
  const nameBytes = new TextEncoder().encode(name);
  const crc = crc32(data);
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const l = view(local);
  l.setUint32(0, LOCAL, true);
  l.setUint16(4, 20, true);
  l.setUint16(6, 0, true);
  l.setUint16(8, 0, true);
  l.setUint16(10, like.time, true);
  l.setUint16(12, like.date, true);
  l.setUint32(14, crc, true);
  l.setUint32(18, data.length, true);
  l.setUint32(22, data.length, true);
  l.setUint16(26, nameBytes.length, true);
  l.setUint16(28, 0, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);
  return {
    local,
    central: (offset) => {
      const c = new Uint8Array(46 + nameBytes.length);
      const v = view(c);
      v.setUint32(0, CENTRAL, true);
      v.setUint16(4, like.madeBy, true);
      v.setUint16(6, 20, true);
      v.setUint16(8, 0, true);
      v.setUint16(10, 0, true);
      v.setUint16(12, like.time, true);
      v.setUint16(14, like.date, true);
      v.setUint32(16, crc, true);
      v.setUint32(20, data.length, true);
      v.setUint32(24, data.length, true);
      v.setUint16(28, nameBytes.length, true);
      v.setUint32(38, like.external, true);
      v.setUint32(42, offset, true);
      c.set(nameBytes, 46);
      return c;
    },
  };
}

type Segment = { offset: number; length: number } | { bytes: Uint8Array };

function segmentStream(src: ZipSource, segments: Segment[]): ReadableStream<Uint8Array> {
  let i = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      for (;;) {
        if (reader) {
          const { done, value } = await reader.read();
          if (!done) {
            ctrl.enqueue(value);
            return;
          }
          reader = null;
          i++;
          continue;
        }
        const s = segments[i];
        if (!s) {
          ctrl.close();
          return;
        }
        if ("bytes" in s) {
          i++;
          if (s.bytes.length) {
            ctrl.enqueue(s.bytes);
            return;
          }
          continue;
        }
        if (s.length === 0) {
          i++;
          continue;
        }
        reader = (await src.stream(s.offset, s.length)).getReader();
      }
    },
    async cancel(reason) {
      await reader?.cancel(reason);
    },
  });
}

/**
 * The package with `version` in its manifest. Throws ZipRewriteError for a package that cannot be
 * rewritten (no manifest.json or CHECKSUMS at its root, a manifest that is not a JSON object,
 * ZIP64, encryption, damage).
 */
export async function rewriteVersion(src: ZipSource, version: string): Promise<Rewritten> {
  const tailLength = Math.min(src.size, 22 + 0xffff);
  const tail = await src.read(src.size - tailLength, tailLength);
  const t = view(tail);
  let at = -1;
  for (let p = tail.length - 22; p >= 0; p--) {
    if (t.getUint32(p, true) === EOCD) {
      at = p;
      break;
    }
  }
  if (at < 0) throw new ZipRewriteError("is not a ZIP archive");
  const count = t.getUint16(at + 10, true);
  const dirSize = t.getUint32(at + 12, true);
  const dirOffset = t.getUint32(at + 16, true);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) throw new ZipRewriteError("uses ZIP64, which is not supported");
  if (t.getUint16(at + 4, true) !== 0 || t.getUint16(at + 6, true) !== 0) throw new ZipRewriteError("spans several disks");
  const eocdOffset = src.size - tailLength + at;
  if (count > MAX_ENTRIES) throw new ZipRewriteError(`has more than ${MAX_ENTRIES} files`);
  if (dirSize > MAX_DIRECTORY_BYTES || dirOffset + dirSize > eocdOffset) throw new ZipRewriteError("has a damaged central directory");
  const entries = parseCentral(await src.read(dirOffset, dirSize), count);

  const manifestEntry = entries.find((e) => e.name === MANIFEST);
  const checksumsEntry = entries.find((e) => e.name === CHECKSUMS);
  if (!manifestEntry) throw new ZipRewriteError("has no manifest.json at its root");
  if (!checksumsEntry) throw new ZipRewriteError("has no CHECKSUMS at its root");
  if (entries.filter((e) => e.name === MANIFEST || e.name === CHECKSUMS).length !== 2) throw new ZipRewriteError("has manifest.json or CHECKSUMS twice");

  let manifest: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await entryBytes(src, manifestEntry)));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    manifest = parsed as Record<string, unknown>;
  } catch (e) {
    if (e instanceof ZipRewriteError) throw e;
    throw new ZipRewriteError("has a manifest.json that is not a JSON object");
  }
  manifest.version = version;
  const manifestBytes = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
  const manifestSum = hex(await crypto.subtle.digest("SHA-256", manifestBytes as Uint8Array<ArrayBuffer>));

  let checksums: string;
  try {
    checksums = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await entryBytes(src, checksumsEntry));
  } catch (e) {
    if (e instanceof ZipRewriteError) throw e;
    throw new ZipRewriteError("has a CHECKSUMS that is not UTF-8");
  }
  let replaced = 0;
  const lines = checksums.split("\n").map((line) => {
    const m = /^([0-9a-fA-F]{64})( [ *])(.*?)(\r?)$/.exec(line);
    if (!m || m[3] !== MANIFEST) return line;
    replaced++;
    return `${manifestSum}${m[2]}${m[3]}${m[4]}`;
  });
  if (replaced !== 1) throw new ZipRewriteError("has a CHECKSUMS without exactly one line for manifest.json");
  const checksumsBytes = new TextEncoder().encode(lines.join("\n"));

  // Everything but the two rewritten entries, in place order, each from its local header to the next.
  const kept = entries.filter((e) => e !== manifestEntry && e !== checksumsEntry);
  const starts = [...entries.map((e) => e.offset)].sort((a, b) => a - b);
  const spanEnd = (offset: number) => starts.find((s) => s > offset) ?? dirOffset;
  const segments: Segment[] = [];
  const newOffset = new Map<CentralEntry, number>();
  let pos = 0;
  if (starts[0]! > 0) {
    segments.push({ offset: 0, length: starts[0]! });
    pos = starts[0]!;
  }
  for (const e of [...kept].sort((a, b) => a.offset - b.offset)) {
    const length = spanEnd(e.offset) - e.offset;
    if (length < 30) throw new ZipRewriteError(`has a damaged entry for ${e.name}`);
    newOffset.set(e, pos);
    segments.push({ offset: e.offset, length });
    pos += length;
  }
  const rewritten = [
    [manifestEntry, storedEntry(MANIFEST, manifestBytes, manifestEntry)],
    [checksumsEntry, storedEntry(CHECKSUMS, checksumsBytes, checksumsEntry)],
  ] as const;
  const centralFor = new Map<CentralEntry, Uint8Array>();
  for (const [entry, made] of rewritten) {
    segments.push({ bytes: made.local });
    centralFor.set(entry, made.central(pos));
    pos += made.local.length;
  }
  const dirStart = pos;
  const records = entries.map((e) => {
    const made = centralFor.get(e);
    if (made) return made;
    const copy = e.record.slice();
    view(copy).setUint32(42, newOffset.get(e)!, true);
    return copy;
  });
  const newDirSize = records.reduce((n, r) => n + r.length, 0);
  const end = new Uint8Array(22);
  const ev = view(end);
  ev.setUint32(0, EOCD, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, newDirSize, true);
  ev.setUint32(16, dirStart, true);
  for (const r of records) segments.push({ bytes: r });
  segments.push({ bytes: end });
  const size = dirStart + newDirSize + end.length;
  if (size > 0xffffffff) throw new ZipRewriteError("would need ZIP64, which is not supported");
  return { size, manifest, body: () => segmentStream(src, segments) };
}
