/**
 * Self-hosted R2 range-indexed GeoIP lookup (`GGEO` v1) for mirror-forwarded client IPs.
 *
 * Direct requests use Cloudflare's `request.cf`. Mirrored requests resolve `clientIp` inside
 * `ctx.waitUntil()` via a 3-tier cache:
 *   1. Isolate LRU map (max 4,096 entries)
 *   2. Cloudflare Cache API (`caches.default`, 24h TTL)
 *   3. Single R2 range read against `_internal/geoip/v1/geo.bin` (with ~520 KiB directory in RAM)
 */
import { normalizeIp, parseIpv4, parseIpv6 } from "./client-ip.ts";

export const GEOIP_R2_KEY = "_internal/geoip/v1/geo.bin";
export const GEOIP_MAGIC = 0x4f454747; // "GGEO" little-endian
export const GEOIP_VERSION = 1;
export const GEOIP_HEADER_BYTES = 64;
export const GEOIP_V4_BUCKETS = 65536;
export const GEOIP_V4_DIR_BYTES = GEOIP_V4_BUCKETS * 8;
export const GEOIP_V4_ENTRY_BYTES = 8;
export const GEOIP_V6_DIR_ENTRY_BYTES = 12;
export const GEOIP_V6_ENTRY_BYTES = 16;
const MAX_LOC_RECORD_BYTES = 160;
const LRU_MAX = 4096;
const LOC_CACHE_MAX = 8192;
const INDEX_RETRY_MS = 5 * 60 * 1000;
const INDEX_TTL_MS = 60 * 60 * 1000;
const EDGE_CACHE_TTL_SECONDS = 86400;

export interface GeoLocation {
  country: string;
  region: string;
  city: string;
}

export const EMPTY_GEO: GeoLocation = { country: "", region: "", city: "" };

export interface GeoHeader {
  builtAt: number;
  dictOffset: number;
  dictByteLength: number;
  v4DirOffset: number;
  v4RangesOffset: number;
  v4RangeCount: number;
  v6DirOffset: number;
  v6BucketCount: number;
  v6RangesOffset: number;
  v6RangeCount: number;
}

export type GeoRangeResult = Uint8Array | "stale" | null;

export interface GeoRangeReader {
  readRange(offset: number, length: number, expectedEtag?: string | null): Promise<GeoRangeResult>;
  headEtag?(): Promise<string | null>;
}

const decoder = new TextDecoder();

/** Parse the 64-byte `GGEO` v1 header, or return null if invalid. */
export function parseGeoHeader(buf: Uint8Array): GeoHeader | null {
  if (buf.byteLength < GEOIP_HEADER_BYTES) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint32(0, true) !== GEOIP_MAGIC) return null;
  if (view.getUint32(4, true) !== GEOIP_VERSION) return null;
  const builtAt = view.getUint32(8, true);
  const dictOffset = view.getUint32(12, true);
  const dictByteLength = view.getUint32(16, true);
  const v4DirOffset = view.getUint32(20, true);
  const v4RangesOffset = view.getUint32(24, true);
  const v4RangeCount = view.getUint32(28, true);
  const v6DirOffset = view.getUint32(32, true);
  const v6BucketCount = view.getUint32(36, true);
  const v6RangesOffset = view.getUint32(40, true);
  const v6RangeCount = view.getUint32(44, true);
  if (v4DirOffset < GEOIP_HEADER_BYTES || v6DirOffset < v4DirOffset + GEOIP_V4_DIR_BYTES) return null;
  if (dictOffset < v6DirOffset + v6BucketCount * GEOIP_V6_DIR_ENTRY_BYTES) return null;
  return {
    builtAt,
    dictOffset,
    dictByteLength,
    v4DirOffset,
    v4RangesOffset,
    v4RangeCount,
    v6DirOffset,
    v6BucketCount,
    v6RangesOffset,
    v6RangeCount,
  };
}

/** Decode one `(country, region, city)` record from a location dictionary slice. */
export function decodeGeoLocation(buf: Uint8Array, offset = 0): GeoLocation | null {
  if (offset + 3 > buf.byteLength) return null;
  let pos = offset;
  const cLen = buf[pos++]!;
  if (pos + cLen + 2 > buf.byteLength) return null;
  const country = decoder.decode(buf.subarray(pos, pos + cLen));
  pos += cLen;
  const rLen = buf[pos++]!;
  if (pos + rLen + 1 > buf.byteLength) return null;
  const region = decoder.decode(buf.subarray(pos, pos + rLen));
  pos += rLen;
  const cityLen = buf[pos++]!;
  if (pos + cityLen > buf.byteLength) return null;
  const city = decoder.decode(buf.subarray(pos, pos + cityLen));
  return { country, region, city };
}

/** Binary search a sorted IPv4 `/16` bucket for `lo16` (`0..65535`). */
export function searchV4Bucket(
  bucket: Uint8Array,
  lo16: number,
): { startLo: number; endLo: number; locOffset: number } | null {
  const count = Math.floor(bucket.byteLength / GEOIP_V4_ENTRY_BYTES);
  if (count === 0) return null;
  const view = new DataView(bucket.buffer, bucket.byteOffset, bucket.byteLength);
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const base = mid * GEOIP_V4_ENTRY_BYTES;
    const startLo = view.getUint16(base, true);
    const endLo = view.getUint16(base + 2, true);
    if (lo16 < startLo) {
      hi = mid - 1;
    } else if (lo16 > endLo) {
      lo = mid + 1;
    } else {
      return { startLo, endLo, locOffset: view.getUint32(base + 4, true) };
    }
  }
  return null;
}

/** Binary search the sparse IPv6 `/16` directory for `prefix16`. */
export function searchV6Dir(
  dir: Uint8Array,
  bucketCount: number,
  prefix16: number,
): { offset: number; count: number } | null {
  if (bucketCount === 0 || dir.byteLength < bucketCount * GEOIP_V6_DIR_ENTRY_BYTES) return null;
  const view = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  let lo = 0;
  let hi = bucketCount - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const base = mid * GEOIP_V6_DIR_ENTRY_BYTES;
    const p16 = view.getUint16(base, true);
    if (prefix16 < p16) {
      hi = mid - 1;
    } else if (prefix16 > p16) {
      lo = mid + 1;
    } else {
      return { offset: view.getUint32(base + 4, true), count: view.getUint32(base + 8, true) };
    }
  }
  return null;
}

/** Binary search a sorted IPv6 `/16` bucket for `lo48` (bits 16..63 as bigint). */
export function searchV6Bucket(
  bucket: Uint8Array,
  lo48: bigint,
): { start48: bigint; end48: bigint; locOffset: number } | null {
  const count = Math.floor(bucket.byteLength / GEOIP_V6_ENTRY_BYTES);
  if (count === 0) return null;
  const view = new DataView(bucket.buffer, bucket.byteOffset, bucket.byteLength);
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const base = mid * GEOIP_V6_ENTRY_BYTES;
    const start48 = (BigInt(view.getUint32(base, true)) << 16n) | BigInt(view.getUint16(base + 4, true));
    const end48 = (BigInt(view.getUint32(base + 6, true)) << 16n) | BigInt(view.getUint16(base + 10, true));
    if (lo48 < start48) {
      hi = mid - 1;
    } else if (lo48 > end48) {
      lo = mid + 1;
    } else {
      return { start48, end48, locOffset: view.getUint32(base + 12, true) };
    }
  }
  return null;
}

interface LoadedIndex {
  header: GeoHeader;
  v4Dir: DataView;
  v6Dir: Uint8Array;
  etag: string | null;
  loadedAt: number;
}

/** In-memory + R2-backed GeoIP lookup engine (safe to reuse across requests in one isolate). */
export class GeoIpLookup {
  private index: LoadedIndex | null = null;
  private loading: Promise<LoadedIndex | null> | null = null;
  private missingUntil = 0;
  private lru = new Map<string, GeoLocation>();
  private locCache = new Map<number, GeoLocation>();
  private readonly indexTtlMs: number;
  private readonly nowFn: () => number;

  constructor(opts: { indexTtlMs?: number; now?: () => number } = {}) {
    this.indexTtlMs = opts.indexTtlMs ?? INDEX_TTL_MS;
    this.nowFn = opts.now ?? (() => Date.now());
  }

  private lruGet(key: string): GeoLocation | undefined {
    const hit = this.lru.get(key);
    if (!hit) return undefined;
    this.lru.delete(key);
    this.lru.set(key, hit);
    return hit;
  }

  private lruSet(key: string, value: GeoLocation): void {
    if (this.lru.has(key)) this.lru.delete(key);
    else if (this.lru.size >= LRU_MAX) {
      const oldest = this.lru.keys().next().value;
      if (oldest !== undefined) this.lru.delete(oldest);
    }
    this.lru.set(key, value);
  }

  private locGet(offset: number): GeoLocation | undefined {
    const hit = this.locCache.get(offset);
    if (!hit) return undefined;
    this.locCache.delete(offset);
    this.locCache.set(offset, hit);
    return hit;
  }

  private locSet(offset: number, value: GeoLocation): void {
    if (this.locCache.has(offset)) this.locCache.delete(offset);
    else if (this.locCache.size >= LOC_CACHE_MAX) {
      const oldest = this.locCache.keys().next().value;
      if (oldest !== undefined) this.locCache.delete(oldest);
    }
    this.locCache.set(offset, value);
  }

  private invalidateIndex(): void {
    this.index = null;
    this.lru.clear();
    this.locCache.clear();
  }

  private async ensureIndex(reader: GeoRangeReader, forceReload = false): Promise<LoadedIndex | null> {
    const now = this.nowFn();
    if (!forceReload && this.index && now - this.index.loadedAt < this.indexTtlMs) return this.index;
    if (!forceReload && !this.index && now < this.missingUntil) return null;
    if (this.loading) return this.loading;

    this.loading = (async () => {
      try {
        const etag = reader.headEtag ? await reader.headEtag().catch(() => null) : null;
        if (!forceReload && this.index && etag && this.index.etag === etag) {
          this.index.loadedAt = this.nowFn();
          return this.index;
        }
        const headBuf = await reader.readRange(0, GEOIP_HEADER_BYTES, etag);
        if (!headBuf || headBuf === "stale") {
          this.missingUntil = this.nowFn() + INDEX_RETRY_MS;
          return forceReload ? null : this.index;
        }
        const header = parseGeoHeader(headBuf);
        if (!header) {
          this.missingUntil = this.nowFn() + INDEX_RETRY_MS;
          return null;
        }
        const dirLen = header.dictOffset - header.v4DirOffset;
        const dirBuf = await reader.readRange(header.v4DirOffset, dirLen, etag);
        if (!dirBuf || dirBuf === "stale" || dirBuf.byteLength < GEOIP_V4_DIR_BYTES + header.v6BucketCount * GEOIP_V6_DIR_ENTRY_BYTES) {
          this.missingUntil = this.nowFn() + INDEX_RETRY_MS;
          return forceReload ? null : this.index;
        }
        const v4Dir = new DataView(dirBuf.buffer, dirBuf.byteOffset, GEOIP_V4_DIR_BYTES);
        const v6Start = header.v6DirOffset - header.v4DirOffset;
        const v6Dir = dirBuf.subarray(v6Start, v6Start + header.v6BucketCount * GEOIP_V6_DIR_ENTRY_BYTES);
        if (this.index && (this.index.etag !== etag || this.index.header.builtAt !== header.builtAt)) {
          this.lru.clear();
          this.locCache.clear();
        }
        this.index = { header, v4Dir, v6Dir, etag, loadedAt: this.nowFn() };
        this.missingUntil = 0;
        return this.index;
      } catch {
        this.missingUntil = this.nowFn() + INDEX_RETRY_MS;
        return forceReload ? null : this.index;
      } finally {
        this.loading = null;
      }
    })();

    return this.loading;
  }

  private async readLocation(reader: GeoRangeReader, idx: LoadedIndex, locOffset: number): Promise<GeoLocation | "stale"> {
    const cached = this.locGet(locOffset);
    if (cached) return cached;
    if (locOffset >= idx.header.dictByteLength) return EMPTY_GEO;
    const len = Math.min(MAX_LOC_RECORD_BYTES, idx.header.dictByteLength - locOffset);
    const slice = await reader.readRange(idx.header.dictOffset + locOffset, len, idx.etag);
    if (slice === "stale") return "stale";
    if (!slice) return EMPTY_GEO;
    const loc = decodeGeoLocation(slice, 0) ?? EMPTY_GEO;
    this.locSet(locOffset, loc);
    return loc;
  }

  /** Lookup IPv4 or IPv6 address using versioned L1 LRU -> edge cache -> ETag-pinned R2 range reads. */
  async lookup(
    rawIp: string,
    reader: GeoRangeReader,
    edgeCache?: { match(key: string): Promise<GeoLocation | null>; put(key: string, value: GeoLocation): Promise<void> },
  ): Promise<GeoLocation> {
    const ip = normalizeIp(rawIp);
    if (!ip) return EMPTY_GEO;
    for (let attempt = 0; attempt < 2; attempt++) {
      const idx = await this.ensureIndex(reader, attempt > 0);
      if (!idx) return EMPTY_GEO;
      const ver = idx.etag ?? String(idx.header.builtAt);
      const res = await this.lookupWithIndex(ip, idx, ver, reader, edgeCache);
      if (res !== "stale") return res;
      this.invalidateIndex();
    }
    return EMPTY_GEO;
  }

  private async lookupWithIndex(
    ip: string,
    idx: LoadedIndex,
    ver: string,
    reader: GeoRangeReader,
    edgeCache?: { match(key: string): Promise<GeoLocation | null>; put(key: string, value: GeoLocation): Promise<void> },
  ): Promise<GeoLocation | "stale"> {
    const v4 = parseIpv4(ip);
    if (v4 !== null) {
      const p24Key = `${ver}:v4:${v4 >>> 8}`;
      const exactKey = `${ver}:v4e:${v4}`;
      const l1 = this.lruGet(exactKey) ?? this.lruGet(p24Key);
      if (l1) return l1;

      if (edgeCache) {
        const l2 = (await edgeCache.match(p24Key)) ?? (await edgeCache.match(exactKey));
        if (l2) {
          this.lruSet(exactKey, l2);
          return l2;
        }
      }

      const hi16 = v4 >>> 16;
      const lo16 = v4 & 0xffff;
      const dirOff = hi16 * 8;
      const byteOffset = idx.v4Dir.getUint32(dirOff, true);
      const count = idx.v4Dir.getUint32(dirOff + 4, true);
      if (count === 0) {
        this.lruSet(exactKey, EMPTY_GEO);
        return EMPTY_GEO;
      }
      const bucket = await reader.readRange(idx.header.v4RangesOffset + byteOffset, count * GEOIP_V4_ENTRY_BYTES, idx.etag);
      if (bucket === "stale") return "stale";
      if (!bucket) return EMPTY_GEO;
      const hit = searchV4Bucket(bucket, lo16);
      if (!hit) {
        this.lruSet(exactKey, EMPTY_GEO);
        return EMPTY_GEO;
      }
      const loc = await this.readLocation(reader, idx, hit.locOffset);
      if (loc === "stale") return "stale";
      const covers24 = hit.startLo <= (lo16 & 0xff00) && hit.endLo >= (lo16 | 0x00ff);
      const cacheKey = covers24 ? p24Key : exactKey;
      this.lruSet(cacheKey, loc);
      if (edgeCache) await edgeCache.put(cacheKey, loc).catch(() => {});
      return loc;
    }

    const v6 = parseIpv6(ip);
    if (v6 === null) return EMPTY_GEO;
    const net64 = v6 >> 64n;
    const p48Key = `${ver}:v6:${(net64 >> 16n).toString(16)}`;
    const exact64Key = `${ver}:v6e:${net64.toString(16)}`;
    const l1 = this.lruGet(exact64Key) ?? this.lruGet(p48Key);
    if (l1) return l1;

    if (edgeCache) {
      const l2 = (await edgeCache.match(p48Key)) ?? (await edgeCache.match(exact64Key));
      if (l2) {
        this.lruSet(exact64Key, l2);
        return l2;
      }
    }

    const prefix16 = Number(net64 >> 48n);
    const lo48 = net64 & 0xffffffffffffn;
    const dirHit = searchV6Dir(idx.v6Dir, idx.header.v6BucketCount, prefix16);
    if (!dirHit || dirHit.count === 0) {
      this.lruSet(exact64Key, EMPTY_GEO);
      return EMPTY_GEO;
    }
    const bucket = await reader.readRange(idx.header.v6RangesOffset + dirHit.offset, dirHit.count * GEOIP_V6_ENTRY_BYTES, idx.etag);
    if (bucket === "stale") return "stale";
    if (!bucket) return EMPTY_GEO;
    const hit = searchV6Bucket(bucket, lo48);
    if (!hit) {
      this.lruSet(exact64Key, EMPTY_GEO);
      return EMPTY_GEO;
    }
    const loc = await this.readLocation(reader, idx, hit.locOffset);
    if (loc === "stale") return "stale";
    const p48Start = lo48 & 0xffffffff0000n;
    const p48End = lo48 | 0xffffn;
    const covers48 = hit.start48 <= p48Start && hit.end48 >= p48End;
    const cacheKey = covers48 ? p48Key : exact64Key;
    this.lruSet(cacheKey, loc);
    if (edgeCache) await edgeCache.put(cacheKey, loc).catch(() => {});
    return loc;
  }
}

const sharedLookup = new GeoIpLookup();

/** Strip weak prefix and surrounding quotes so R2 `onlyIf.etagMatches` receives a raw unquoted ETag. */
function normalizeR2Etag(etag: string | null | undefined): string | null {
  if (!etag) return null;
  const cleaned = etag.trim().replace(/^W\//i, "").replace(/^"+|"+$/g, "");
  return cleaned || null;
}

/** Build an R2-backed range reader for `_internal/geoip/v1/geo.bin` pinned to the loaded ETag. */
export function r2GeoReader(bucket: R2Bucket): GeoRangeReader {
  return {
    async readRange(offset: number, length: number, expectedEtag?: string | null): Promise<GeoRangeResult> {
      if (length <= 0) return null;
      const rawEtag = normalizeR2Etag(expectedEtag);
      const obj = await bucket.get(GEOIP_R2_KEY, {
        range: { offset, length },
        ...(rawEtag ? { onlyIf: { etagMatches: rawEtag } } : {}),
      });
      if (!obj) return null;
      if (!("body" in obj)) return "stale";
      return new Uint8Array(await obj.arrayBuffer());
    },
    async headEtag(): Promise<string | null> {
      const head = await bucket.head(GEOIP_R2_KEY);
      return normalizeR2Etag(head?.etag ?? head?.httpEtag);
    },
  };
}

/** Resolve geographic location from Cloudflare `request.cf` (direct) or R2 GeoIP (mirrored). */
export async function resolveGeo(
  request: Request,
  clientIp: string,
  viaMirror: boolean,
  bucket: R2Bucket | undefined,
  siteOrigin: string,
): Promise<GeoLocation> {
  if (!viaMirror) {
    const cf = (request as Request & { cf?: { country?: unknown; region?: unknown; city?: unknown } }).cf;
    const country = typeof cf?.country === "string" && cf.country !== "XX" && cf.country !== "T1" ? cf.country : "";
    const region = typeof cf?.region === "string" ? cf.region : "";
    const city = typeof cf?.city === "string" ? cf.city : "";
    return { country, region, city };
  }
  if (!bucket || !clientIp) return EMPTY_GEO;
  const edgeCache =
    typeof caches !== "undefined" && caches.default
      ? {
          async match(key: string): Promise<GeoLocation | null> {
            const url = `${siteOrigin}/_internal/geoip/v1/${encodeURIComponent(key)}`;
            const res = await caches.default.match(new Request(url)).catch(() => undefined);
            if (!res) return null;
            return (await res.json().catch(() => null)) as GeoLocation | null;
          },
          async put(key: string, value: GeoLocation): Promise<void> {
            const url = `${siteOrigin}/_internal/geoip/v1/${encodeURIComponent(key)}`;
            const res = new Response(JSON.stringify(value), {
              headers: {
                "content-type": "application/json",
                "cache-control": `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
              },
            });
            await caches.default.put(new Request(url), res);
          },
        }
      : undefined;
  return sharedLookup.lookup(clientIp, r2GeoReader(bucket), edgeCache);
}
