/**
 * Static checks of a mirrored `.gzl` package (a zip with `manifest.json`), read from R2 with
 * range requests so a package is never loaded whole. Errors fail the release: it is not
 * served, not even by link. Warnings keep the gizlet out of search and featured lists.
 */
import type { Env } from "./env";
import { ASSET_PACK_NAME, assetUsesSchema5, COLOR, DESKTOP_SESSIONS, IMAGE, isAssetMount, isLocalMountableAsset, isPackagePath, KINDS, mountsOverlap, privilegeProblem, schema3PackageProblem, type AssetKind, type DesktopSession, type DetectRule, type GamePlatform, type Kind } from "./schema.ts";

export interface Findings {
  errors: string[];
  warnings: string[];
}

export interface ExpectedAsset {
  name: string;
  mount: string;
  kind?: AssetKind;
  download?: boolean;
  required?: boolean;
  generic?: boolean;
  title?: string;
  titles?: Record<string, string>;
  detect?: DetectRule[];
  size?: number;
  sha256?: string;
}

export interface CheckedAssetPack {
  file: string;
  name: string;
  mount: string;
  size: number;
  sha256: string;
  entries: number;
  unpacked: number;
  /** Mounted entries (excluding asset.json and CHECKSUMS): landingName(mountedPath) -> { path, isDir }. */
  mounted: Map<string, { path: string; isDir: boolean }>;
  /** Exact mounted regular file paths for runner entry resolution. */
  regularPaths: Set<string>;
}

/** What gizlet.toml and the release's tag say the package's manifest.json holds. */
export interface Expected {
  id: string;
  name: string;
  /** The release's version: its tag without the `v` (src/schema.ts tagVersion). */
  version: string;
  kind: Kind;
  /** Runtime platform classification (`kind = "app"`), or none. */
  platform?: GamePlatform | null;
  runtime: number;
  target: string;
  tier: string;
  /** Package entry path, or null/undefined when omitted on a runtime. */
  entry?: string | null;
  /** A service's settings program, or none. */
  settings?: string | null;
  /** Whether gizlet.toml declares an icon (required in manifest.json for installable apps and services). */
  icon?: boolean;
  /** gizlet.toml's `background`; none when left out. */
  background?: readonly string[];
  /** gizlet.toml's `permissions`; none when left out. */
  permissions?: readonly string[];
  /** gizlet.toml's `desktop_session`; none when left out. */
  desktop_session?: DesktopSession | null;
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
  /** Expected shared asset packs (Schema 4), in gizlet.toml order. */
  assets?: readonly ExpectedAsset[] | null;
  /** Verified asset pack summaries for cross-pack disjointness and combined limit checks. */
  checkedAssets?: readonly CheckedAssetPack[] | null;
}
const EXPECTED_KEYS = ["id", "name", "version", "runtime", "target", "tier"] as const;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 20_000;
const MAX_UNPACKED = 4 * 1024 ** 3;
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_CHECKSUMS_BYTES = 4 * 1024 * 1024;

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
  if (schema === 4 || schema === 5) {
    if (manifest.kind === undefined) return { problem: `manifest.json schema ${schema} must name its kind (app or service)` };
    if (manifest.kind !== "app" && manifest.kind !== "service") return { problem: `manifest.json schema ${schema} has kind ${JSON.stringify(manifest.kind)}, not app or service` };
    return manifest.kind as Kind;
  }
  return { problem: `manifest.json has schema ${JSON.stringify(schema)}; only 1, 2, 3, 4 and 5 are supported` };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Deterministic JSON stringification with sorted keys for comparing nested Schema 5 metadata. */
function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (isPlainObject(v)) {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

function normalizeDetectRules(raw: unknown): unknown {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return raw;
  return raw.map((rule) => {
    if (!isPlainObject(rule)) return rule;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rule)) {
      if (v === undefined) continue;
      if (k === "root" && v === "") continue;
      if ((k === "dirs" || k === "exclude" || k === "sha256" || k === "checks") && Array.isArray(v) && v.length === 0) continue;
      if (k === "checks" && Array.isArray(v)) {
        out[k] = v.map((chk) => {
          if (!isPlainObject(chk)) return chk;
          const cOut: Record<string, unknown> = {};
          for (const [ck, cv] of Object.entries(chk)) {
            if (cv === undefined) continue;
            if (ck === "head_bytes" && cv === 4096 && chk.contains !== undefined) continue;
            cOut[ck] = cv;
          }
          return cOut;
        });
        continue;
      }
      out[k] = v;
    }
    return out;
  });
}

function entryInLocalAsset(entry: string, assets: readonly ExpectedAsset[]): boolean {
  for (const a of assets) {
    if (a.download !== false || a.required === false) continue;
    const kind = a.kind ?? "dir";
    if (kind === "file") {
      if (a.mount !== "" && entry === a.mount) return true;
    } else if (a.mount === "" || entry.startsWith(`${a.mount}/`)) {
      return true;
    }
  }
  return false;
}

const kindArticle = (k: Kind) => (k === "app" ? "an app" : k === "service" ? "a service" : "a runtime");

/**
 * How a manifest differs from what gizlet.toml says it holds (`runtime` defaults to 1, as on the
 * device, and `background` and `permissions` to none). Its kind follows its schema: 1 (or none) is an
 * app, 2/3 name it.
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
  if (manifest.icon !== undefined && manifest.icon !== null) {
    if (
      typeof manifest.icon !== "string" ||
      !isPackagePath(manifest.icon) ||
      /[\u0000-\u001f\u007f]/.test(manifest.icon) ||
      !IMAGE.test(manifest.icon)
    ) {
      out.push(`manifest.json icon ${JSON.stringify(manifest.icon)} is not a canonical relative .png, .jpg or .webp path`);
    }
  } else if (expected.icon && expected.kind !== "runtime" && expected.target !== WEB_TARGET) {
    out.push("manifest.json has no icon, but gizlet.toml declares one");
  }
  if (manifest.color !== undefined && manifest.color !== null) {
    if (typeof manifest.color !== "string" || !COLOR.test(manifest.color)) {
      out.push(`manifest.json color ${JSON.stringify(manifest.color)} must be #RRGGBB`);
    }
  }
  if (manifest.description !== undefined && manifest.description !== null && typeof manifest.description !== "string") {
    out.push("manifest.json description must be a string");
  }
  for (const field of ["names", "descriptions"] as const) {
    const val = manifest[field];
    if (val !== undefined && val !== null) {
      if (!isPlainObject(val) || Object.entries(val).some(([k, v]) => !k.trim() || typeof v !== "string")) {
        out.push(`manifest.json ${field} must be an object mapping language tags to strings`);
      }
    }
  }
  if (manifest.category !== undefined && manifest.category !== null) {
    if (typeof manifest.category !== "string" || !manifest.category.trim()) {
      out.push("manifest.json category must be a non-empty string");
    }
  }
  if (manifest.tags !== undefined && manifest.tags !== null) {
    if (!Array.isArray(manifest.tags) || manifest.tags.some((t) => typeof t !== "string")) {
      out.push("manifest.json tags must be a list of strings");
    }
  }
  if (manifest.memory_tier !== undefined && manifest.memory_tier !== null && typeof manifest.memory_tier !== "string") {
    out.push("manifest.json memory_tier must be a string");
  }
  // The launcher reads it from manifest.json: the package must declare what its page says.
  const background = manifest.background === undefined ? [] : manifest.background;
  if (JSON.stringify(background) !== JSON.stringify(expected.background ?? [])) {
    out.push(`manifest.json has background ${JSON.stringify(background)}, gizlet.toml says ${JSON.stringify(expected.background ?? [])}`);
  }
  // The device grants only what manifest.json declares, and refuses a list naming one twice: it must
  // declare the permissions the page lists. A set: the order grants nothing more or less.
  const permissions = manifest.permissions === undefined ? [] : manifest.permissions;
  const wantPermissions = [...(expected.permissions ?? [])].sort();
  const twice = Array.isArray(permissions) ? permissions.find((p, i) => permissions.indexOf(p) !== i) : undefined;
  if (!Array.isArray(permissions) || permissions.some((p) => typeof p !== "string")) {
    out.push(`manifest.json has permissions ${JSON.stringify(permissions)}, gizlet.toml says ${JSON.stringify(wantPermissions)}`);
  } else if (twice !== undefined) {
    out.push(`manifest.json lists the permission ${JSON.stringify(twice)} twice`);
  } else {
    const havePermissions = [...(permissions as string[])].sort();
    if (JSON.stringify(havePermissions) !== JSON.stringify(wantPermissions)) {
      out.push(`manifest.json has permissions ${JSON.stringify(havePermissions)}, gizlet.toml says ${JSON.stringify(wantPermissions)}`);
    }
  }
  if ((manifest.platform ?? null) !== (expected.platform ?? null)) {
    out.push(`manifest.json has platform ${JSON.stringify(manifest.platform ?? null)}, gizlet.toml says ${JSON.stringify(expected.platform ?? null)}`);
  }
  if (manifest.desktop_session !== undefined && manifest.desktop_session !== null) {
    if (kind !== "app") {
      out.push(`manifest.json desktop_session is for apps; ${kindArticle(kind)} has none`);
    } else if (typeof manifest.desktop_session !== "string" || !DESKTOP_SESSIONS.includes(manifest.desktop_session as DesktopSession)) {
      out.push(`manifest.json desktop_session ${JSON.stringify(manifest.desktop_session)} must be one of ${DESKTOP_SESSIONS.join(", ")}`);
    } else {
      if (manifest.desktop_session === "container" && (manifest.rootfs === undefined || manifest.rootfs === null)) {
        out.push('manifest.json desktop_session "container" requires rootfs');
      }
      if (manifest.desktop_session !== (expected.desktop_session ?? null)) {
        out.push(`manifest.json has desktop_session ${JSON.stringify(manifest.desktop_session)}, gizlet.toml says ${JSON.stringify(expected.desktop_session ?? null)}`);
      }
    }
  } else if ((expected.desktop_session ?? null) !== null) {
    out.push(`manifest.json has desktop_session ${JSON.stringify(manifest.desktop_session ?? null)}, gizlet.toml says ${JSON.stringify(expected.desktop_session ?? null)}`);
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
  const schema = manifest.schema ?? 1;
  const wantAssets = expected.assets ?? [];
  if (wantAssets.length > 0) {
    const expectedSchema = wantAssets.some((a) => assetUsesSchema5(a)) ? 5 : 4;
    if (schema !== expectedSchema) {
      out.push(`manifest.json has schema ${JSON.stringify(schema)}, but packages with [[assets]] must use schema ${expectedSchema}`);
    }
    if (!Array.isArray(manifest.assets)) {
      out.push(`manifest.json schema ${expectedSchema} must list assets matching gizlet.toml`);
    } else if (manifest.assets.length !== wantAssets.length) {
      out.push(`manifest.json lists ${manifest.assets.length} assets, gizlet.toml says ${wantAssets.length}`);
    } else {
      const allowedKeys =
        expectedSchema === 5
          ? ["name", "mount", "kind", "download", "required", "generic", "title", "titles", "detect", "size", "sha256"]
          : ["name", "mount", "size", "sha256"];
      for (let i = 0; i < wantAssets.length; i++) {
        const exp = wantAssets[i]!;
        const got = manifest.assets[i];
        if (!isPlainObject(got)) {
          out.push(`manifest.json assets[${i}] must be an object`);
          continue;
        }
        const g = got;
        for (const k of Object.keys(g)) {
          if (!allowedKeys.includes(k)) {
            out.push(`manifest.json assets[${i}] has unexpected field ${JSON.stringify(k)}`);
          }
        }
        const gotMount = g.mount === undefined ? "" : g.mount;
        if (expectedSchema === 4) {
          if (g.name !== exp.name || gotMount !== exp.mount || g.size !== exp.size || g.sha256 !== exp.sha256) {
            out.push(
              `manifest.json assets[${i}] (${JSON.stringify({ name: g.name ?? null, mount: gotMount, size: g.size ?? null, sha256: g.sha256 ?? null })}) does not match expected ${JSON.stringify(exp)}`,
            );
          }
        } else {
          const expKind = exp.kind ?? "dir";
          const expDownload = exp.download ?? true;
          const expRequired = exp.required ?? true;
          const expGeneric = exp.generic ?? false;
          const gotKind = g.kind === undefined ? "dir" : g.kind;
          const gotDownload = g.download === undefined ? true : g.download;
          const gotRequired = g.required === undefined ? true : g.required;
          const gotGeneric = g.generic === undefined ? false : g.generic;
          if (expKind === "file" && expDownload) {
            out.push(`manifest.json assets[${i}] (${exp.name}) has kind = "file" with download = true, which is not supported for .gzla directory packs`);
          }
          if (!expDownload && (g.size !== undefined || g.sha256 !== undefined)) {
            out.push(`manifest.json assets[${i}] (${exp.name}) has download = false and must not include size or sha256`);
          }
          const gotTitles = g.titles === undefined ? {} : g.titles;
          const expTitles = exp.titles ?? {};
          const titlesMatch = isPlainObject(gotTitles) && canonicalJson(gotTitles) === canonicalJson(expTitles);
          const detectMatch = canonicalJson(normalizeDetectRules(g.detect)) === canonicalJson(normalizeDetectRules(exp.detect));
          const hostedMatch = !expDownload || (g.size === exp.size && g.sha256 === exp.sha256);
          if (
            g.name !== exp.name ||
            gotMount !== exp.mount ||
            gotKind !== expKind ||
            gotDownload !== expDownload ||
            gotRequired !== expRequired ||
            gotGeneric !== expGeneric ||
            (g.title ?? null) !== (exp.title ?? null) ||
            !titlesMatch ||
            !detectMatch ||
            !hostedMatch
          ) {
            out.push(`manifest.json assets[${i}] (${JSON.stringify(g.name ?? null)}) does not match gizlet.toml slot ${JSON.stringify(exp.name)}`);
          }
        }
      }
    }
  } else {
    if (schema === 4 || schema === 5) {
      out.push(`manifest.json has schema ${schema}, which requires non-empty assets declared in gizlet.toml`);
    }
    if (manifest.assets !== undefined && (!Array.isArray(manifest.assets) || manifest.assets.length > 0)) {
      out.push("manifest.json lists assets, but gizlet.toml declares none for this package");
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

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

/** Why `head` (the first 12+ bytes of an icon file) is not a PNG, JPEG or WebP image, or null. */
export function iconImageProblem(head: Uint8Array): string | null {
  const isPng = head.length >= PNG_MAGIC.length && PNG_MAGIC.every((b, i) => head[i] === b);
  const isJpeg = head.length >= JPEG_MAGIC.length && JPEG_MAGIC.every((b, i) => head[i] === b);
  const isWebp =
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
  return isPng || isJpeg || isWebp ? null : "is not a PNG, JPEG or WebP image";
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

/** Add all strict ancestor prefixes (`a`, `a/b` for `a/b/c`) of `landed` to `ancestors`. */
function addAncestors(landed: string, ancestors: Set<string>): void {
  let slash = landed.indexOf("/");
  while (slash > 0) {
    ancestors.add(landed.slice(0, slash));
    slash = landed.indexOf("/", slash + 1);
  }
}

/** Check whether any strict ancestor prefix of `landed` is already occupied by a non-directory entry. */
function ancestorFileCollision(landed: string, occupied: Map<string, { path: string; isDir: boolean; from: string }>): { path: string; from: string } | null {
  let slash = landed.indexOf("/");
  while (slash > 0) {
    const prefix = landed.slice(0, slash);
    const hit = occupied.get(prefix);
    if (hit && !hit.isDir) return hit;
    slash = landed.indexOf("/", slash + 1);
  }
  return null;
}

const CHECKSUM_LINE = /^([0-9a-f]{64})  (.+?)\r?$/;

/** Validate one mirrored `.gzla` shared asset pack (ZIP security, asset.json, CHECKSUMS, mounted paths). */
export async function checkAssetPack(
  env: Env,
  key: string,
  file: string,
  size: number,
  expected: { id: string; name: string; mount: string; kind?: AssetKind; sha256: string },
): Promise<{ errors: string[]; warnings: string[]; pack: CheckedAssetPack | null }> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (msg: string) => errors.push(`${file} ${msg}`);
  if (!ASSET_PACK_NAME.test(expected.name) || !isAssetMount(expected.mount)) {
    return { errors: [`${file} has an invalid expected name or mount`], warnings, pack: null };
  }
  if ((expected.kind ?? "dir") !== "dir") {
    return { errors: [`${file} has kind = ${JSON.stringify(expected.kind)}, which is not supported for hosted .gzla directory packs`], warnings, pack: null };
  }
  let entries: Entry[];
  try {
    entries = await readDirectory(env, key, size);
  } catch (e) {
    if (e instanceof Bad) return { errors: [`${file} ${e.message}`], warnings, pack: null };
    throw e;
  }
  const names = new Map<string, Entry>();
  const landed = new Map<string, string>();
  const regularEntries = new Set<string>();
  let unpacked = 0;
  for (const e of entries) {
    const shown = JSON.stringify(e.name.slice(0, 120));
    const problem = pathProblem(e.name);
    if (problem) fail(`has an unsafe path ${shown}: it ${problem}`);
    const land = landingName(e.name);
    const other = landed.get(land);
    if (other !== undefined) fail(other === e.name ? `lists ${shown} twice` : `has ${shown} and ${JSON.stringify(other.slice(0, 120))}, which extract to the same place`);
    landed.set(land, e.name);
    names.set(e.name, e);
    if (land === "manifest.json" || land.endsWith("/manifest.json")) {
      fail(`contains forbidden manifest.json at ${shown}`);
    }
    if (land === ".gizlet" || land.startsWith(".gizlet/")) {
      fail(`writes to reserved .gizlet/ directory at ${shown}`);
    }
    if (e.flags & 1) fail(`has an encrypted file ${shown}`);
    if (e.method !== 0 && e.method !== 8) fail(`uses compression method ${e.method} for ${shown}; only stored and deflate are allowed`);
    if (e.size === 0xffffffff || e.compressed === 0xffffffff) fail("uses ZIP64, which is not supported");
    unpacked += e.size;
    if (e.mode !== null) {
      const type = e.mode & S_IFMT;
      if (type === S_IFLNK) fail(`has a symbolic link ${shown}`);
      const special = SPECIAL.get(type);
      if (special) fail(`has ${special} ${shown}`);
      if (e.mode & 0o6000) fail(`has a setuid or setgid file ${shown}`);
    }
    if (!e.name.endsWith("/")) regularEntries.add(e.name);
  }
  if (unpacked > MAX_UNPACKED) fail("unpacks to more than 4 GiB");
  if (errors.length) return { errors, warnings, pack: null };
  try {
    await checkLocalHeaders(env, key, size, entries);
  } catch (e) {
    if (e instanceof Bad) return { errors: [`${file} ${e.message}`], warnings, pack: null };
    throw e;
  }

  // Validate root asset.json (schema 1, strictly no version/target/tier).
  const assetJsonEntry = names.get("asset.json");
  if (!assetJsonEntry || assetJsonEntry.name.endsWith("/")) return { errors: [`${file} has no asset.json`], warnings, pack: null };
  if (assetJsonEntry.size > MAX_MANIFEST_BYTES) return { errors: [`${file} has an asset.json larger than 64 KiB`], warnings, pack: null };
  let doc: Record<string, unknown>;
  try {
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await readHead(env, key, assetJsonEntry, MAX_MANIFEST_BYTES));
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Bad("has an asset.json that is not a JSON object");
    doc = parsed as Record<string, unknown>;
  } catch (e) {
    if (e instanceof Bad) return { errors: [`${file} ${e.message}`], warnings, pack: null };
    return { errors: [`${file} has an asset.json that is not valid JSON`], warnings, pack: null };
  }
  for (const forbidden of ["version", "target", "tier"]) {
    if (forbidden in doc) fail(`asset.json must not contain ${forbidden}`);
  }
  for (const k of Object.keys(doc)) {
    if (!["schema", "id", "name", "mount", "version", "target", "tier"].includes(k)) {
      fail(`asset.json has unexpected field ${JSON.stringify(k)}`);
    }
  }
  if (doc.schema !== 1) fail(`asset.json has schema ${JSON.stringify(doc.schema ?? null)}; only 1 is supported`);
  if (doc.id !== expected.id) fail(`asset.json has id ${JSON.stringify(doc.id ?? null)}, gizlet.toml says ${JSON.stringify(expected.id)}`);
  if (doc.name !== expected.name) fail(`asset.json has name ${JSON.stringify(doc.name ?? null)}, gizlet.toml says ${JSON.stringify(expected.name)}`);
  const docMount = doc.mount === undefined ? "" : doc.mount;
  if (typeof docMount !== "string" || docMount !== expected.mount) {
    fail(`asset.json has mount ${JSON.stringify(docMount)}, gizlet.toml says ${JSON.stringify(expected.mount)}`);
  }

  // Validate root CHECKSUMS format and exact coverage of every regular entry except CHECKSUMS.
  const checksumsEntry = names.get("CHECKSUMS");
  if (!checksumsEntry || checksumsEntry.name.endsWith("/")) {
    fail("has no CHECKSUMS");
  } else if (checksumsEntry.size > MAX_CHECKSUMS_BYTES) {
    fail("has a CHECKSUMS larger than 4 MiB");
  } else {
    try {
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await readHead(env, key, checksumsEntry, MAX_CHECKSUMS_BYTES));
      const seen = new Set<string>();
      for (const rawLine of text.split("\n")) {
        if (!rawLine || rawLine === "\r") continue;
        const m = CHECKSUM_LINE.exec(rawLine);
        if (!m) {
          fail("has a malformed CHECKSUMS line");
          break;
        }
        const path = m[2]!;
        if (seen.has(path)) {
          fail(`CHECKSUMS lists ${JSON.stringify(path.slice(0, 120))} twice`);
          break;
        }
        seen.add(path);
      }
      if (!errors.length) {
        const expectedFiles = new Set(regularEntries);
        expectedFiles.delete("CHECKSUMS");
        for (const p of expectedFiles) {
          if (!seen.has(p)) {
            fail(`CHECKSUMS is missing ${JSON.stringify(p.slice(0, 120))}`);
            break;
          }
        }
        for (const p of seen) {
          if (!expectedFiles.has(p)) {
            fail(`CHECKSUMS lists missing file ${JSON.stringify(p.slice(0, 120))}`);
            break;
          }
        }
      }
    } catch (e) {
      if (e instanceof Bad) fail(e.message);
      else fail("has a CHECKSUMS that is not valid UTF-8");
    }
  }

  if (errors.length) return { errors, warnings, pack: null };

  const mounted = new Map<string, { path: string; isDir: boolean }>();
  const regularPaths = new Set<string>();
  const prefix = expected.mount ? `${expected.mount}/` : "";
  for (const e of entries) {
    if (e.name === "asset.json" || e.name === "CHECKSUMS") continue;
    const mountedPath = `${prefix}${e.name}`;
    const land = landingName(mountedPath);
    if (land === ".gizlet" || land.startsWith(".gizlet/") || land === "manifest.json") {
      fail(`mounts onto reserved path ${JSON.stringify(mountedPath.slice(0, 120))}`);
      continue;
    }
    const isDir = e.name.endsWith("/");
    mounted.set(land, { path: mountedPath, isDir });
    if (!isDir) {
      const type = e.mode == null ? null : e.mode & S_IFMT;
      if (type === null || type === 0 || type === S_IFREG) regularPaths.add(mountedPath);
    }
  }
  if (errors.length) return { errors, warnings, pack: null };

  return {
    errors,
    warnings,
    pack: {
      file,
      name: expected.name,
      mount: expected.mount,
      size,
      sha256: expected.sha256,
      entries: entries.length,
      unpacked,
      mounted,
      regularPaths,
    },
  };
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

  const checkedAssets = expected.checkedAssets ?? [];
  const localOnlyAssets = (expected.assets ?? []).filter((a) => a.download === false);
  const optionalAssetNames = new Set((expected.assets ?? []).filter((a) => a.required === false).map((a) => a.name));
  const requiredAssetRegularPaths = new Set<string>();
  let totalUnpacked = unpacked;
  let totalCompressed = size;
  if (checkedAssets.length > 0 || localOnlyAssets.length > 0) {
    if (checkedAssets.length > 0) {
      const totalEntries = entries.length + checkedAssets.reduce((n, a) => n + a.entries, 0);
      if (totalEntries > MAX_ENTRIES) fail(`together with its asset packs has more than ${MAX_ENTRIES} files`);
      for (const a of checkedAssets) {
        totalUnpacked += a.unpacked;
        totalCompressed += a.size;
        if (!optionalAssetNames.has(a.name)) {
          for (const p of a.regularPaths) requiredAssetRegularPaths.add(p);
        }
      }
      if (totalUnpacked > MAX_UNPACKED) fail("together with its asset packs unpacks to more than 4 GiB");
    }

    const occupied = new Map<string, { path: string; isDir: boolean; from: string }>();
    const occupiedAncestors = new Set<string>();
    for (const e of entries) {
      const land = landingName(e.name);
      occupied.set(land, { path: e.name, isDir: e.name.endsWith("/"), from: file });
      addAncestors(land, occupiedAncestors);
    }
    for (const a of checkedAssets) {
      for (const [land, item] of a.mounted) {
        const hit = occupied.get(land);
        if (hit && (!hit.isDir || !item.isDir)) {
          fail(`path ${JSON.stringify(item.path.slice(0, 120))} from ${a.file} collides with ${hit.from}`);
          continue;
        }
        const ancestorHit = ancestorFileCollision(land, occupied);
        if (ancestorHit) {
          fail(`path ${JSON.stringify(item.path.slice(0, 120))} from ${a.file} collides with file ${JSON.stringify(ancestorHit.path.slice(0, 120))} from ${ancestorHit.from}`);
          continue;
        }
        if (!item.isDir && occupiedAncestors.has(land)) {
          fail(`file ${JSON.stringify(item.path.slice(0, 120))} from ${a.file} collides with a directory at the same path`);
          continue;
        }
        if (!hit || !item.isDir) occupied.set(land, { path: item.path, isDir: item.isDir, from: a.file });
        addAncestors(land, occupiedAncestors);
      }
    }
    const localMountable = (expected.assets ?? []).filter((a) => isLocalMountableAsset(a));
    for (let i = 0; i < localMountable.length; i++) {
      const a = localMountable[i]!;
      for (let j = i + 1; j < localMountable.length; j++) {
        const b = localMountable[j]!;
        if (mountsOverlap(a.mount, b.mount)) {
          fail(`local asset slots ${JSON.stringify(a.name)} (${JSON.stringify(a.mount)}) and ${JSON.stringify(b.name)} (${JSON.stringify(b.mount)}) have overlapping mount paths`);
        }
      }
    }
    // Non-empty mount paths of download = false slots cannot collide with code package or hosted
    // asset paths; mount = "" overlays cleanly at root as a read-only lowerdir.
    for (const a of localOnlyAssets) {
      if (a.mount === "") continue;
      const land = landingName(a.mount);
      const hit = occupied.get(land);
      if (hit) {
        fail(`local asset slot ${JSON.stringify(a.name)} mount ${JSON.stringify(a.mount)} collides with ${JSON.stringify(hit.path.slice(0, 120))} from ${hit.from}`);
        continue;
      }
      const ancestorHit = ancestorFileCollision(land, occupied);
      if (ancestorHit) {
        fail(`local asset slot ${JSON.stringify(a.name)} mount ${JSON.stringify(a.mount)} collides with file ${JSON.stringify(ancestorHit.path.slice(0, 120))} from ${ancestorHit.from}`);
        continue;
      }
      if (occupiedAncestors.has(land)) {
        fail(`local asset slot ${JSON.stringify(a.name)} mount ${JSON.stringify(a.mount)} collides with entries under the same path`);
        continue;
      }
      occupied.set(land, { path: a.mount, isDir: (a.kind ?? "dir") === "dir", from: `local asset ${a.name}` });
      addAncestors(land, occupiedAncestors);
    }
  }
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
  if (typeof manifest.icon === "string") {
    const shown = JSON.stringify(manifest.icon.slice(0, 120));
    const iconEntry = names.get(manifest.icon);
    const type = iconEntry?.mode == null ? null : iconEntry.mode & S_IFMT;
    if (!iconEntry) fail(`has no icon file ${shown}`);
    else if (type !== null && type !== 0 && type !== S_IFREG) fail(`icon ${shown} is not a regular file`);
    else {
      try {
        const problem = iconImageProblem(await readHead(env, key, iconEntry, 12));
        if (problem) fail(`icon ${shown} ${problem}`);
      } catch (e) {
        if (e instanceof Bad) fail(e.message);
        else throw e;
      }
    }
  }

  const entry = expected.entry ?? null;
  if (expected.target === WEB_TARGET) {
    // A page the player opens in a sandboxed frame: no executable to check.
    if (expected.kind !== "app") fail(`targets ${WEB_TARGET}, which only apps can`);
    if (!entry || !/\.html?$/i.test(entry)) fail(`entry ${JSON.stringify((entry ?? "").slice(0, 120))} is not an HTML page, which a ${WEB_TARGET} package starts from`);
    const exe = entry ? names.get(entry) : undefined;
    if (!exe) fail(`has no entry file ${JSON.stringify((entry ?? "").slice(0, 120))}`);
    if (totalCompressed > MAX_WEB_PACKAGE) fail("is larger than 512 MiB, the limit for a web package");
    // The player serves files as they unpack (src/play.ts), and no more than this: a package that
    // passes must play.
    if (totalUnpacked > MAX_WEB_PACKAGE) fail("unpacks to more than 512 MiB, the limit for a web package");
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
        if (exe) {
          const type = exe.mode == null ? null : exe.mode & S_IFMT;
          if (type !== null && type !== 0 && type !== S_IFREG) fail(`entry ${JSON.stringify(entry.slice(0, 120))} is not a regular file`);
        } else if (!requiredAssetRegularPaths.has(entry) && !entryInLocalAsset(entry, expected.assets ?? [])) {
          fail(`has no entry file ${JSON.stringify(entry.slice(0, 120))}`);
        }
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
