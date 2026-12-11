/**
 * Static checks of a mirrored `.gzl` package (a zip with `manifest.json`), read from R2 with
 * range requests so a package is never loaded whole. Errors fail the release: it is not
 * served, not even by link. Warnings keep the gizlet out of search and featured lists.
 */
import type { Env } from "./env";
import { KINDS, privilegeProblem, schema3PackageProblem, type GamePlatform, type Kind } from "./schema.ts";

export interface Findings {
  errors: string[];
  warnings: string[];
}

/** What gizlet.toml and the release's tag say the package's manifest.json holds. */
export interface Expected {
  id: string;
  name: string;
  /** The release's version: its tag without the `v` (src/schema.ts tagVersion). */
  version: string;
  kind: Kind;
  /** Game platform classification (`app` + `category = "game"`), or none. */
  platform?: GamePlatform | null;
  runtime: number;
  target: string;
  tier: string;
  /** Package entry path, or null/undefined when omitted on a runtime. */
  entry?: string | null;
  /** A service's settings program, or none. */
  settings?: string | null;
  /** gizlet.toml's `background`; none when left out. */
  background?: readonly string[];
  /** A SquashFS root filesystem inside the package, or none. */
  rootfs?: string | null;
  /** A service's kernel capabilities; none when left out or empty. */
  capabilities?: readonly string[] | null;
  /** App runner source key, or none. */
  runner?: string | null;
  /** Runtime dependency source keys, or none. */
  runtimes?: readonly string[] | null;
  /** Runner arguments, or none. */
  args?: readonly string[] | null;
  /** App SquashFS payload inside the package, or none. */
  payload?: string | null;
  /** Runtime mount filenames, or none. */
  mount_names?: readonly string[] | null;
}
const EXPECTED_KEYS = ["id", "name", "version", "runtime", "target", "tier"] as const;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 20_000;
const MAX_UNPACKED = 4 * 1024 ** 3;
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 64 * 1024;

const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFLNK = 0o120000;
/** The first bytes of a SquashFS image: its superblock's magic, 0x73717368 little-endian. */
const SQUASHFS_MAGIC = [0x68, 0x73, 0x71, 0x73];
const SPECIAL = new Map([
  [0o020000, "a character device"],
  [0o060000, "a block device"],
  [0o010000, "a FIFO"],
  [0o140000, "a socket"],
]);

/** ELF e_machine per target architecture. */
const ELF_MACHINE: Record<string, number> = {
  aarch64: 183,
  x86_64: 62,
  i686: 3,
  i586: 3,
  arm: 40,
  armv7: 40,
  riscv64: 243,
  riscv64gc: 243,
  loongarch64: 258,
};

export interface Entry {
  name: string;
  /** The name exactly as stored in the central directory. */
  raw: Uint8Array;
  flags: number;
  method: number;
  compressed: number;
  size: number;
  offset: number;
  /** Unix mode when the archive was written on Unix. */
  mode: number | null;
}

class Bad extends Error {}

/** Extra fields that give an entry a different name (Info-ZIP Unicode Path). */
const NAME_OVERRIDES = new Set([0x7075]);
const UTF8_FLAG = 1 << 11;
/** Local headers are read in windows of this size, at most MAX_LOCAL_READS of them. */
const LOCAL_WINDOW = 1024 * 1024;
const MAX_LOCAL_READS = 2000;

/** The ids of the extra fields in an extra block; null when the block is malformed. */
function extraIds(extra: Uint8Array): number[] | null {
  const v = view(extra);
  const ids: number[] = [];
  let p = 0;
  while (p + 4 <= extra.length) {
    ids.push(v.getUint16(p, true));
    p += 4 + v.getUint16(p + 2, true);
  }
  return p === extra.length ? ids : null;
}

/**
 * An entry's name as every extractor reads it, or why it cannot be read one way: names must be
 * ASCII, or UTF-8 with the UTF-8 flag set (without it extractors read CP437), and no extra
 * field may give the entry another name.
 */
function entryName(raw: Uint8Array, flags: number, extra: Uint8Array): { name: string } | { problem: string } {
  const ids = extraIds(extra);
  if (!ids) return { problem: "has a damaged extra field" };
  if (ids.some((id) => NAME_OVERRIDES.has(id))) return { problem: "has an extra field that renames it (Unicode Path)" };
  if (raw.some((b) => b >= 0x80) && !(flags & UTF8_FLAG)) return { problem: "has a non-ASCII name without the UTF-8 flag" };
  try {
    return { name: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw) };
  } catch {
    return { problem: "has a name that is not valid UTF-8" };
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Every local header must match its central directory entry: same name bytes, and no extra
 * field that renames it. Extractors that read local headers then see the names checked here.
 */
async function checkLocalHeaders(env: Env, key: string, size: number, entries: Entry[]): Promise<void> {
  const sorted = [...entries].sort((a, b) => a.offset - b.offset);
  let reads = 0;
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i]!.offset;
    if (++reads > MAX_LOCAL_READS) throw new Bad("has too many large files to check");
    const buf = await range(env, key, start, Math.min(LOCAL_WINDOW, size - start));
    while (i < sorted.length) {
      const e = sorted[i]!;
      const o = e.offset - start;
      if (o + 30 > buf.length) {
        if (o > 0) break;
        throw new Bad(`has a damaged entry for ${JSON.stringify(e.name.slice(0, 120))}`);
      }
      const shown = JSON.stringify(e.name.slice(0, 120));
      const l = view(buf);
      if (l.getUint32(o, true) !== LOCAL) throw new Bad(`has a damaged entry for ${shown}`);
      const nameLength = l.getUint16(o + 26, true);
      const extraLength = l.getUint16(o + 28, true);
      // A header is at most 30 + 2 × 65535 bytes, well within one window from its start.
      if (o + 30 + nameLength + extraLength > buf.length) {
        if (o > 0) break;
        throw new Bad(`has a damaged entry for ${shown}`);
      }
      if (!sameBytes(buf.subarray(o + 30, o + 30 + nameLength), e.raw)) throw new Bad(`has a local header for ${shown} with another name`);
      const ids = extraIds(buf.subarray(o + 30 + nameLength, o + 30 + nameLength + extraLength));
      if (!ids) throw new Bad(`has a damaged extra field for ${shown}`);
      if (ids.some((id) => NAME_OVERRIDES.has(id))) throw new Bad(`has a local header for ${shown} with an extra field that renames it (Unicode Path)`);
      i++;
    }
  }
}

async function range(env: Env, key: string, offset: number, length: number): Promise<Uint8Array> {
  if (length <= 0) return new Uint8Array();
  const obj = await env.BUCKET.get(key, { range: { offset, length } });
  if (!obj) throw new Error(`${key} is not in R2`);
  return new Uint8Array(await obj.arrayBuffer());
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export async function readDirectory(env: Env, key: string, size: number): Promise<Entry[]> {
  const tailLength = Math.min(size, 22 + 0xffff);
  const tail = await range(env, key, size - tailLength, tailLength);
  const t = view(tail);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (t.getUint32(i, true) === EOCD) {
      at = i;
      break;
    }
  }
  if (at < 0) throw new Bad("is not a zip archive");
  const count = t.getUint16(at + 10, true);
  const dirSize = t.getUint32(at + 12, true);
  const dirOffset = t.getUint32(at + 16, true);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) throw new Bad("uses ZIP64, which is not supported");
  if (count > MAX_ENTRIES) throw new Bad(`has more than ${MAX_ENTRIES} files`);
  if (dirSize > MAX_DIRECTORY_BYTES || dirOffset + dirSize > size) throw new Bad("has a damaged central directory");
  const dir = await range(env, key, dirOffset, dirSize);
  const d = view(dir);
  const entries: Entry[] = [];
  let p = 0;
  while (p + 46 <= dir.length && d.getUint32(p, true) === CENTRAL) {
    const madeBy = d.getUint16(p + 4, true);
    const nameLength = d.getUint16(p + 28, true);
    const extraLength = d.getUint16(p + 30, true);
    const commentLength = d.getUint16(p + 32, true);
    const external = d.getUint32(p + 38, true);
    if (p + 46 + nameLength + extraLength > dir.length) break;
    const raw = dir.slice(p + 46, p + 46 + nameLength);
    const flags = d.getUint16(p + 8, true);
    const named = entryName(raw, flags, dir.subarray(p + 46 + nameLength, p + 46 + nameLength + extraLength));
    if ("problem" in named) throw new Bad(`has an entry that ${named.problem}`);
    entries.push({
      name: named.name,
      raw,
      flags,
      method: d.getUint16(p + 10, true),
      compressed: d.getUint32(p + 20, true),
      size: d.getUint32(p + 24, true),
      offset: d.getUint32(p + 42, true),
      mode: madeBy >> 8 === 3 ? external >>> 16 : null,
    });
    p += 46 + nameLength + extraLength + commentLength;
  }
  if (entries.length !== count) throw new Bad("has a damaged central directory");
  return entries;
}

async function inflateHead(data: Uint8Array, max: number): Promise<Uint8Array> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } catch (e) {
    // The input may be cut short on purpose: what came out before that is enough.
    if (total === 0) throw new Bad(`has a file that does not decompress: ${String(e)}`);
  } finally {
    reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(Math.min(total, max));
  let off = 0;
  for (const c of chunks) {
    const part = c.subarray(0, out.length - off);
    out.set(part, off);
    off += part.length;
    if (off >= out.length) break;
  }
  return out;
}

/** Where an entry's stored bytes start in the archive. */
async function dataStart(env: Env, key: string, e: Entry): Promise<number> {
  const local = await range(env, key, e.offset, 30);
  const l = view(local);
  if (local.length < 30 || l.getUint32(0, true) !== LOCAL) throw new Bad(`has a damaged entry for ${e.name}`);
  return e.offset + 30 + l.getUint16(26, true) + l.getUint16(28, true);
}

/** An entry's whole contents as a stream, inflated when it is deflated. */
export async function entryStream(env: Env, key: string, e: Entry): Promise<ReadableStream<Uint8Array>> {
  const start = await dataStart(env, key, e);
  if (e.compressed === 0) return new Blob([]).stream();
  const obj = await env.BUCKET.get(key, { range: { offset: start, length: e.compressed } });
  if (!obj) throw new Error(`${key} is not in R2`);
  const body = e.method === 0 ? obj.body : obj.body.pipeThrough(new DecompressionStream("deflate-raw"));
  return body.pipeThrough(atMost(e.size));
}

/**
 * Passes on at most `size` bytes and fails past them. An entry's size is the publisher's word: a
 * deflated entry that inflates to more than it declares is cut off, not streamed on.
 */
function atMost(size: number): TransformStream<Uint8Array, Uint8Array> {
  let left = size;
  return new TransformStream({
    transform(chunk, out) {
      if (chunk.length > left) {
        if (left > 0) out.enqueue(chunk.subarray(0, left));
        left = 0;
        out.error(new Error("the entry is larger than its declared size"));
        return;
      }
      left -= chunk.length;
      out.enqueue(chunk);
    },
  });
}

/** The target of packages the gizlet.io player runs in a browser. */
export const WEB_TARGET = "wasm32-unknown-emscripten";
/** A web package is downloaded file by file as it plays, so it may not be as large as others. */
export const MAX_WEB_PACKAGE = 512 * 1024 * 1024;

/** The first `max` bytes of an entry's contents. */
async function readHead(env: Env, key: string, e: Entry, max: number): Promise<Uint8Array> {
  const local = await range(env, key, e.offset, 30);
  const l = view(local);
  if (local.length < 30 || l.getUint32(0, true) !== LOCAL) throw new Bad(`has a damaged entry for ${e.name}`);
  const start = e.offset + 30 + l.getUint16(26, true) + l.getUint16(28, true);
  if (e.method === 0) return range(env, key, start, Math.min(max, e.compressed));
  // Deflate rarely expands data by more than a few bytes per 16 KiB, and never shrinks it below 1/1032.
  return inflateHead(await range(env, key, start, Math.min(e.compressed, Math.max(max * 2, 256 * 1024))), max);
}

/** A package's manifest.json, which must be a JSON object; throws otherwise. */
export function parseManifest(text: string): Record<string, unknown> {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new Bad(`has a manifest.json that is not valid JSON: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`);
  }
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) throw new Bad("has a manifest.json that is not a JSON object");
  return doc as Record<string, unknown>;
}

/**
 * The kind a package's manifest.json declares: schema 1 (or no `schema`) is always an app, and
 * schema 2 names `app` or `service` in `kind`. A string says why the manifest is not supported.
 */
export function manifestKind(manifest: Record<string, unknown>): Kind | { problem: string } {
  const schema = manifest.schema ?? 1;
  if (schema === 1) {
    if (manifest.kind !== undefined && manifest.kind !== "app") return { problem: `manifest.json schema 1 is always an app, but it has kind ${JSON.stringify(manifest.kind)}; use schema 2` };
    return "app";
  }
  if (schema === 2) {
    if (manifest.kind === undefined) return { problem: "manifest.json schema 2 must name its kind (app or service)" };
    if (manifest.kind !== "app" && manifest.kind !== "service") return { problem: `manifest.json has kind ${JSON.stringify(manifest.kind)}, not app or service` };
    return manifest.kind as Kind;
  }
  if (schema === 3) {
    if (manifest.kind === undefined) return { problem: "manifest.json schema 3 must name its kind (app, service or runtime)" };
    if (!KINDS.includes(manifest.kind as Kind)) return { problem: `manifest.json has kind ${JSON.stringify(manifest.kind)}, not app, service or runtime` };
    return manifest.kind as Kind;
  }
  return { problem: `manifest.json has schema ${JSON.stringify(schema)}; only 1, 2 and 3 are supported` };
}

const kindArticle = (k: Kind) => (k === "app" ? "an app" : k === "service" ? "a service" : "a runtime");

/**
 * How a manifest differs from what gizlet.toml says it holds (`runtime` defaults to 1, as on the
 * device, and `background` to none). Its kind follows its schema: 1 (or none) is an app, 2/3 name it.
 */
export function manifestMismatches(manifest: Record<string, unknown>, expected: Expected): string[] {
  const kind = manifestKind(manifest);
  if (typeof kind !== "string") return [kind.problem];
  // The version is the release's, from its tag: a development release's packages carry the tag's
  // prerelease part, which the committed gizlet.toml does not.
  const out = EXPECTED_KEYS.filter((k) => (k === "runtime" ? (manifest.runtime ?? 1) : manifest[k]) !== expected[k]).map((k) =>
    k === "version"
      ? `manifest.json has version ${JSON.stringify(manifest.version ?? null)}, the release's tag says ${JSON.stringify(expected.version)}`
      : `manifest.json has ${k} ${JSON.stringify(manifest[k] ?? null)}, gizlet.toml says ${JSON.stringify(expected[k])}`,
  );
  if ((manifest.entry ?? null) !== (expected.entry ?? null)) {
    out.push(`manifest.json has entry ${JSON.stringify(manifest.entry ?? null)}, gizlet.toml says ${JSON.stringify(expected.entry ?? null)}`);
  }
  if ((manifest.settings ?? null) !== (expected.settings ?? null)) {
    out.push(`manifest.json has settings ${JSON.stringify(manifest.settings ?? null)}, gizlet.toml says ${JSON.stringify(expected.settings ?? null)}`);
  }
  // The launcher reads it from manifest.json: the package must declare what its page says.
  const background = manifest.background === undefined ? [] : manifest.background;
  if (JSON.stringify(background) !== JSON.stringify(expected.background ?? [])) {
    out.push(`manifest.json has background ${JSON.stringify(background)}, gizlet.toml says ${JSON.stringify(expected.background ?? [])}`);
  }
  if ((manifest.platform ?? null) !== (expected.platform ?? null)) {
    out.push(`manifest.json has platform ${JSON.stringify(manifest.platform ?? null)}, gizlet.toml says ${JSON.stringify(expected.platform ?? null)}`);
  }
  if (kind !== expected.kind) out.push(`manifest.json is ${kindArticle(kind)}, gizlet.toml says kind ${JSON.stringify(expected.kind)}`);
  // A device reads these from the manifest alone, so its own kind decides what it may declare.
  const privilege = privilegeProblem(kind, manifest, "manifest.json ");
  if (privilege) out.push(privilege);
  else {
    if ((manifest.rootfs ?? null) !== (expected.rootfs ?? null)) {
      out.push(`manifest.json has rootfs ${JSON.stringify(manifest.rootfs ?? null)}, gizlet.toml says ${JSON.stringify(expected.rootfs ?? null)}`);
    }
    // A set: the order they are listed in grants nothing more or less.
    const have = [...((manifest.capabilities as string[] | undefined) ?? [])].sort();
    const want = [...(expected.capabilities ?? [])].sort();
    if (JSON.stringify(have) !== JSON.stringify(want)) {
      out.push(`manifest.json has capabilities ${JSON.stringify(have)}, gizlet.toml says ${JSON.stringify(want)}`);
    }
  }
  const s3Problem = schema3PackageProblem(kind, manifest, "manifest.json ");
  if (s3Problem) out.push(s3Problem);
  else {
    if ((manifest.runner ?? null) !== (expected.runner ?? null)) {
      out.push(`manifest.json has runner ${JSON.stringify(manifest.runner ?? null)}, gizlet.toml says ${JSON.stringify(expected.runner ?? null)}`);
    }
    const haveRuntimes = Array.isArray(manifest.runtimes) ? [...new Set(manifest.runtimes)] : (manifest.runtimes ?? []);
    if (JSON.stringify(haveRuntimes) !== JSON.stringify(expected.runtimes ?? [])) {
      out.push(`manifest.json has runtimes ${JSON.stringify(haveRuntimes)}, gizlet.toml says ${JSON.stringify(expected.runtimes ?? [])}`);
    }
    const haveArgs = manifest.args === undefined ? [] : manifest.args;
    if (JSON.stringify(haveArgs) !== JSON.stringify(expected.args ?? [])) {
      out.push(`manifest.json has args ${JSON.stringify(haveArgs)}, gizlet.toml says ${JSON.stringify(expected.args ?? [])}`);
    }
    if ((manifest.payload ?? null) !== (expected.payload ?? null)) {
      out.push(`manifest.json has payload ${JSON.stringify(manifest.payload ?? null)}, gizlet.toml says ${JSON.stringify(expected.payload ?? null)}`);
    }
    const haveMounts = Array.isArray(manifest.mount_names) ? [...new Set(manifest.mount_names)] : (manifest.mount_names ?? []);
    if (JSON.stringify(haveMounts) !== JSON.stringify(expected.mount_names ?? [])) {
      out.push(`manifest.json has mount_names ${JSON.stringify(haveMounts)}, gizlet.toml says ${JSON.stringify(expected.mount_names ?? [])}`);
    }
  }
  return out;
}

/**
 * Why a zip entry name is not a canonical relative path, or null when it is: slash-separated
 * segments with no empty, `.` or `..` segment (a directory may end in one `/`), no backslash,
 * drive letter or control character. Canonical names cannot alias each other through
 * an extractor's path normalization.
 */
export function pathProblem(name: string): string | null {
  if (!name) return "is empty";
  if (name.includes("\\") || /^[A-Za-z]:/.test(name)) return "is not a relative POSIX path";
  if (/[\u0000-\u001f\u007f]/.test(name)) return "has a control character";
  const segments = (name.endsWith("/") ? name.slice(0, -1) : name).split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return "is not canonical (empty, . or .. segment)";
  return null;
}

/**
 * The name an entry lands at on any filesystem: without a directory's trailing slash,
 * Unicode NFC and case-folded, so `game` and `Game` (or a file and a directory) collide.
 */
export function landingName(name: string): string {
  return name.replace(/\/$/, "").normalize("NFC").toLowerCase();
}

/** Bytes of an entry executable read for its headers. */
export const EXECUTABLE_HEAD_BYTES = 4096;
const MAX_HOSTED_GAME = 4 * 1024 * 1024;

export function hostedGameProblem(bytes: Uint8Array): string | null {
  if (bytes.length < 8 || bytes.length > MAX_HOSTED_GAME || !WebAssembly.validate(bytes as Uint8Array<ArrayBuffer>)) {
    return "is not a valid WebAssembly game module of at most 4 MiB";
  }
  let offset = 8;
  function unsigned(): number {
    let value = 0;
    let shift = 0;
    let part: number;
    do {
      part = bytes[offset++]!;
      value += (part & 127) * 2 ** shift;
      shift += 7;
    } while (part & 128);
    return value;
  }
  while (offset < bytes.length) {
    const section = bytes[offset++]!;
    const length = unsigned();
    const end = offset + length;
    if (section === 2 && unsigned() !== 0) return "imports host capabilities; hosted games must have zero imports";
    offset = end;
  }
  return null;
}

/** Mach-O CPU types per target architecture. */
const MACHO_CPU: Record<string, number> = { aarch64: 0x0100000c, arm64: 0x0100000c, arm64e: 0x0100000c, x86_64: 0x01000007, x86_64h: 0x01000007 };
/** PE/COFF machine types per target architecture. */
const PE_MACHINE: Record<string, number> = { x86_64: 0x8664, aarch64: 0xaa64, i686: 0x14c, i586: 0x14c, thumbv7a: 0x1c4 };
const MH_EXECUTE = 2;
const ET_EXEC = 2;
const ET_DYN = 3;

/**
 * Why `head` (the first EXECUTABLE_HEAD_BYTES of the entry) is not an executable for `target`,
 * or null. Checks the format's header and that the architecture matches: the ELF machine and
 * type on Linux; on macOS a thin Mach-O executable of that CPU type, or a universal binary with
 * a slice for it; on Windows a PE image of that machine type.
 */
export function executableProblem(target: string, head: Uint8Array): string | null {
  const [arch = ""] = target.split("-");
  const v = view(head);
  if (target.includes("-linux")) {
    if (head.length < 20 || head[0] !== 0x7f || head[1] !== 0x45 || head[2] !== 0x4c || head[3] !== 0x46) return "is not an ELF executable";
    const little = head[5] !== 2;
    const type = v.getUint16(16, little);
    if (type !== ET_EXEC && type !== ET_DYN) return `is an ELF file of type ${type}, not an executable`;
    const machine = v.getUint16(18, little);
    const want = ELF_MACHINE[arch];
    if (want !== undefined && machine !== want) return `is built for ELF machine ${machine}, not ${arch}`;
    return null;
  }
  if (target.includes("-apple-")) {
    const want = MACHO_CPU[arch];
    if (want === undefined) return `targets ${arch}, which macOS does not run`;
    if (head.length < 16) return "is not a Mach-O executable";
    const le = v.getUint32(0, true);
    if (le === 0xfeedfacf || le === 0xfeedface) {
      const cpu = v.getUint32(4, true);
      if (cpu !== want) return `is a Mach-O executable for CPU type 0x${cpu.toString(16)}, not ${arch}`;
      if (v.getUint32(12, true) !== MH_EXECUTE) return "is a Mach-O file that is not an executable";
      return null;
    }
    const be = v.getUint32(0, false);
    if (be === 0xcafebabe || be === 0xcafebabf) {
      const count = v.getUint32(4, false);
      const stride = be === 0xcafebabf ? 32 : 20;
      // Java class files share this magic; their "count" (the class file version) is far larger.
      if (count < 1 || count > 16 || 8 + count * stride > head.length) return "is not a Mach-O executable";
      for (let i = 0; i < count; i++) if (v.getUint32(8 + i * stride, false) === want) return null;
      return `is a universal binary with no ${arch} slice`;
    }
    return "is not a Mach-O executable";
  }
  if (target.includes("-windows")) {
    const want = PE_MACHINE[arch];
    if (want === undefined) return `targets ${arch}, which has no known Windows machine type`;
    if (head.length < 0x40 || head[0] !== 0x4d || head[1] !== 0x5a) return "is not a Windows executable";
    const pe = v.getUint32(0x3c, true);
    if (pe < 0x40 || pe + 24 > head.length || v.getUint32(pe, true) !== 0x00004550) return "is not a Windows executable (no PE header in its first 4 KiB)";
    const machine = v.getUint16(pe + 4, true);
    if (machine !== want) return `is a Windows executable for machine 0x${machine.toString(16)}, not ${arch}`;
    if (!(v.getUint16(pe + 22, true) & 0x0002)) return "is a PE file that is not an executable image";
    return null;
  }
  return null;
}

/** Check one mirrored package. Findings name the package file. */
export async function checkPackage(env: Env, key: string, file: string, size: number, expected: Expected): Promise<Findings> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (msg: string) => errors.push(`${file} ${msg}`);
  let entries: Entry[];
  try {
    entries = await readDirectory(env, key, size);
  } catch (e) {
    if (e instanceof Bad) return { errors: [`${file} ${e.message}`], warnings };
    throw e;
  }
  const names = new Map<string, Entry>();
  const landed = new Map<string, string>();
  let unpacked = 0;
  for (const e of entries) {
    const shown = JSON.stringify(e.name.slice(0, 120));
    const problem = pathProblem(e.name);
    if (problem) fail(`has an unsafe path ${shown}: it ${problem}`);
    const other = landed.get(landingName(e.name));
    if (other !== undefined) fail(other === e.name ? `lists ${shown} twice` : `has ${shown} and ${JSON.stringify(other.slice(0, 120))}, which extract to the same place`);
    landed.set(landingName(e.name), e.name);
    names.set(e.name, e);
    if (e.flags & 1) fail(`has an encrypted file ${JSON.stringify(e.name.slice(0, 120))}`);
    if (e.method !== 0 && e.method !== 8) fail(`uses compression method ${e.method} for ${JSON.stringify(e.name.slice(0, 120))}; only stored and deflate are allowed`);
    if (e.size === 0xffffffff || e.compressed === 0xffffffff) fail("uses ZIP64, which is not supported");
    unpacked += e.size;
    if (e.mode !== null) {
      const type = e.mode & S_IFMT;
      if (type === S_IFLNK) fail(`has a symbolic link ${JSON.stringify(e.name.slice(0, 120))}`);
      const special = SPECIAL.get(type);
      if (special) fail(`has ${special} ${JSON.stringify(e.name.slice(0, 120))}`);
      if (e.mode & 0o6000) fail(`has a setuid or setgid file ${JSON.stringify(e.name.slice(0, 120))}`);
    }
  }
  if (unpacked > MAX_UNPACKED) fail("unpacks to more than 4 GiB");
  if (errors.length) return { errors, warnings };
  try {
    await checkLocalHeaders(env, key, size, entries);
  } catch (e) {
    if (e instanceof Bad) return { errors: [`${file} ${e.message}`], warnings };
    throw e;
  }

  const manifestEntry = names.get("manifest.json");
  if (!manifestEntry) return { errors: [`${file} has no manifest.json`], warnings };
  if (manifestEntry.size > MAX_MANIFEST_BYTES) return { errors: [`${file} has a manifest.json larger than 64 KiB`], warnings };
  let manifest: Record<string, unknown>;
  try {
    manifest = parseManifest(new TextDecoder().decode(await readHead(env, key, manifestEntry, MAX_MANIFEST_BYTES)));
  } catch (e) {
    if (e instanceof Bad) return { errors: [`${file} ${e.message}`], warnings };
    throw e;
  }
  for (const m of manifestMismatches(manifest, expected)) fail(m);
  if (errors.length) return { errors, warnings };
  const checkSquashFs = async (path: string, field: "rootfs" | "payload") => {
    const shown = JSON.stringify(path.slice(0, 120));
    const image = names.get(path);
    const type = image?.mode == null ? null : image.mode & S_IFMT;
    if (!image) fail(`has no ${field} file ${shown}`);
    else if (type !== null && type !== 0 && type !== S_IFREG) fail(`${field} ${shown} is not a regular file`);
    else {
      try {
        const head = await readHead(env, key, image, SQUASHFS_MAGIC.length);
        if (!SQUASHFS_MAGIC.every((b, i) => head[i] === b)) fail(`${field} ${shown} is not a SquashFS image`);
      } catch (e) {
        if (e instanceof Bad) fail(e.message);
        else throw e;
      }
    }
  };
  if (expected.kind === "runtime" && !expected.rootfs) fail("runtime package has no rootfs");
  if (expected.rootfs) await checkSquashFs(expected.rootfs, "rootfs");
  if (expected.payload) await checkSquashFs(expected.payload, "payload");

  const entry = expected.entry ?? null;
  if (expected.target === WEB_TARGET) {
    // A page the player opens in a sandboxed frame: no executable to check.
    if (expected.kind !== "app") fail(`targets ${WEB_TARGET}, which only apps can`);
    if (!entry || !/\.html?$/i.test(entry)) fail(`entry ${JSON.stringify((entry ?? "").slice(0, 120))} is not an HTML page, which a ${WEB_TARGET} package starts from`);
    const exe = entry ? names.get(entry) : undefined;
    if (!exe) fail(`has no entry file ${JSON.stringify((entry ?? "").slice(0, 120))}`);
    if (size > MAX_WEB_PACKAGE) fail("is larger than 512 MiB, the limit for a web package");
    // The player serves files as they unpack (src/play.ts), and no more than this: a package that
    // passes must play.
    let unpacked = 0;
    for (const e of names.values()) unpacked += e.size;
    if (unpacked > MAX_WEB_PACKAGE) fail("unpacks to more than 512 MiB, the limit for a web package");
    return { errors, warnings };
  }
  if (expected.kind === "runtime") {
    // Runtime entries may live inside rootfs; validate only when present in the outer zip.
    const exe = entry ? names.get(entry) : undefined;
    if (exe && entry) {
      try {
        const problem = executableProblem(expected.target, await readHead(env, key, exe, EXECUTABLE_HEAD_BYTES));
        if (problem) fail(`entry ${JSON.stringify(entry.slice(0, 120))} ${problem}`);
        if (exe.mode !== null && !(exe.mode & 0o111)) warnings.push(`${file} entry ${JSON.stringify(entry.slice(0, 120))} is not executable`);
      } catch (e) {
        if (e instanceof Bad) fail(e.message);
        else throw e;
      }
    }
  } else if (expected.kind === "app" && expected.runner) {
    // Runner-backed apps run scripts, ROMs, ISOs or payloads through their runner runtime; no ELF check.
    if (!expected.payload) {
      if (!entry) fail('has no entry file ""');
      else {
        const exe = names.get(entry);
        const type = exe?.mode == null ? null : exe.mode & S_IFMT;
        if (!exe) fail(`has no entry file ${JSON.stringify(entry.slice(0, 120))}`);
        else if (type !== null && type !== 0 && type !== S_IFREG) fail(`entry ${JSON.stringify(entry.slice(0, 120))} is not a regular file`);
      }
    }
  } else {
    const exe = entry ? names.get(entry) : undefined;
    if (!entry || !exe) fail(`has no entry file ${JSON.stringify((entry ?? "").slice(0, 120))}`);
    else {
      try {
        const hosted = entry.endsWith(".wasm") && expected.kind === "app" &&
          (expected.target.endsWith("-apple-darwin") || expected.target.includes("-pc-windows-"));
        let problem: string | null;
        if (hosted) {
          if (exe.size > MAX_HOSTED_GAME) problem = "exceeds the 4 MiB hosted game limit";
          else {
            const bytes = await readHead(env, key, exe, exe.size + 1);
            problem = bytes.length !== exe.size ? "has an invalid module length" : hostedGameProblem(bytes);
          }
        } else {
          problem = executableProblem(expected.target, await readHead(env, key, exe, EXECUTABLE_HEAD_BYTES));
        }
        if (problem) fail(`entry ${JSON.stringify(entry.slice(0, 120))} ${problem}`);
        if (!hosted && exe.mode !== null && !(exe.mode & 0o111)) warnings.push(`${file} entry ${JSON.stringify(entry.slice(0, 120))} is not executable`);
      } catch (e) {
        if (e instanceof Bad) fail(e.message);
        else throw e;
      }
    }
  }
  if (expected.settings) {
    const program = names.get(expected.settings);
    if (!program) fail(`has no settings file ${JSON.stringify(expected.settings.slice(0, 120))}`);
    else if (program.mode !== null && !(program.mode & 0o111)) warnings.push(`${file} settings ${JSON.stringify(expected.settings.slice(0, 120))} is not executable`);
  }
  return { errors, warnings };
}
