/**
 * Compile DB-IP City Lite CSV (or `.csv.gz`) into the compact `GGEO` v1 R2 range-indexed binary.
 *
 * Usage:
 *   node scripts/build-geoip.ts <input.csv|input.csv.gz> <output.bin> [meta.json]
 *   node scripts/build-geoip.ts --download <output.bin> [meta.json]
 */
import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { createGunzip } from "node:zlib";
import { parseIpv4, parseIpv6 } from "../src/client-ip.ts";
import {
  GEOIP_HEADER_BYTES,
  GEOIP_MAGIC,
  GEOIP_V4_BUCKETS,
  GEOIP_V4_DIR_BYTES,
  GEOIP_V4_ENTRY_BYTES,
  GEOIP_V6_DIR_ENTRY_BYTES,
  GEOIP_V6_ENTRY_BYTES,
  GEOIP_VERSION,
} from "../src/geoip.ts";

export interface GeoRowInput {
  startIp: string;
  endIp: string;
  country: string;
  region: string;
  city: string;
}

const encoder = new TextEncoder();

function truncateUtf8(s: string, maxBytes: number): Uint8Array {
  const bytes = encoder.encode(s.trim());
  if (bytes.byteLength <= maxBytes) return bytes;
  let end = maxBytes;
  // Walk back past UTF-8 continuation bytes (10xxxxxx) so we never cut a multi-byte char in half.
  while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end);
}

/** Parse one RFC 4180 CSV line (handles quoted fields and escaped `""`). */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === ",") {
      fields.push(cur);
      cur = "";
    } else if (ch === '"' && cur.length === 0) {
      inQuotes = true;
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

interface V4Entry {
  startLo: number;
  endLo: number;
  locOffset: number;
}

interface V6Entry {
  start48: bigint;
  end48: bigint;
  locOffset: number;
}

/** Build a `GGEO` v1 binary buffer from an iterable of `(startIp, endIp, country, region, city)` rows. */
export async function buildGeoBinary(
  rows: AsyncIterable<GeoRowInput> | Iterable<GeoRowInput>,
  builtAt = Math.floor(Date.now() / 1000),
): Promise<{ binary: Uint8Array; stats: { v4Ranges: number; v6Ranges: number; v6Buckets: number; locations: number; bytes: number } }> {
  const locOffsets = new Map<string, number>();
  const dictChunks: Uint8Array[] = [];
  let dictLen = 0;

  const internLocation = (country: string, region: string, city: string): number => {
    const key = `${country}\0${region}\0${city}`;
    const existing = locOffsets.get(key);
    if (existing !== undefined) return existing;
    const cBytes = truncateUtf8(country, 16);
    const rBytes = truncateUtf8(region, 64);
    const cityBytes = truncateUtf8(city, 64);
    const rec = new Uint8Array(3 + cBytes.byteLength + rBytes.byteLength + cityBytes.byteLength);
    let p = 0;
    rec[p++] = cBytes.byteLength;
    rec.set(cBytes, p);
    p += cBytes.byteLength;
    rec[p++] = rBytes.byteLength;
    rec.set(rBytes, p);
    p += rBytes.byteLength;
    rec[p++] = cityBytes.byteLength;
    rec.set(cityBytes, p);
    const offset = dictLen;
    locOffsets.set(key, offset);
    dictChunks.push(rec);
    dictLen += rec.byteLength;
    return offset;
  };

  const v4Buckets: V4Entry[][] = Array.from({ length: GEOIP_V4_BUCKETS }, () => []);
  const v6Buckets = new Map<number, V6Entry[]>();

  for await (const row of rows) {
    const country = row.country.trim().toUpperCase();
    if (!country || country === "ZZ" || country === "XX") continue;
    const s4 = parseIpv4(row.startIp.trim());
    if (s4 !== null) {
      const e4 = parseIpv4(row.endIp.trim());
      if (e4 === null || e4 < s4) continue;
      const locOffset = internLocation(country, row.region, row.city);
      const startHi = s4 >>> 16;
      const endHi = e4 >>> 16;
      for (let hi = startHi; hi <= endHi; hi++) {
        const startLo = hi === startHi ? (s4 & 0xffff) : 0;
        const endLo = hi === endHi ? (e4 & 0xffff) : 0xffff;
        v4Buckets[hi]!.push({ startLo, endLo, locOffset });
      }
      continue;
    }
    const s6 = parseIpv6(row.startIp.trim());
    if (s6 !== null) {
      const e6 = parseIpv6(row.endIp.trim());
      if (e6 === null || e6 < s6) continue;
      const locOffset = internLocation(country, row.region, row.city);
      const s64 = s6 >> 64n;
      const e64 = e6 >> 64n;
      const startP16 = Number(s64 >> 48n);
      const endP16 = Number(e64 >> 48n);
      // Skip degenerate gigantic unallocated IPv6 spans (> 64 /16 blocks).
      if (endP16 - startP16 > 64) continue;
      for (let p16 = startP16; p16 <= endP16; p16++) {
        const start48 = p16 === startP16 ? (s64 & 0xffffffffffffn) : 0n;
        const end48 = p16 === endP16 ? (e64 & 0xffffffffffffn) : 0xffffffffffffn;
        let list = v6Buckets.get(p16);
        if (!list) {
          list = [];
          v6Buckets.set(p16, list);
        }
        list.push({ start48, end48, locOffset });
      }
    }
  }

  // Sort and coalesce adjacent identical entries in each IPv4 bucket.
  let totalV4 = 0;
  for (let hi = 0; hi < GEOIP_V4_BUCKETS; hi++) {
    const raw = v4Buckets[hi]!;
    if (raw.length === 0) continue;
    raw.sort((a, b) => a.startLo - b.startLo || a.endLo - b.endLo);
    const merged: V4Entry[] = [];
    for (const cur of raw) {
      const prev = merged[merged.length - 1];
      if (!prev) {
        merged.push({ ...cur });
      } else if (cur.startLo <= prev.endLo + 1 && cur.locOffset === prev.locOffset) {
        if (cur.endLo > prev.endLo) prev.endLo = cur.endLo;
      } else if (cur.startLo > prev.endLo) {
        merged.push({ ...cur });
      }
    }
    v4Buckets[hi] = merged;
    totalV4 += merged.length;
  }

  // Sort and coalesce each IPv6 bucket.
  const v6Keys = [...v6Buckets.keys()].sort((a, b) => a - b);
  let totalV6 = 0;
  for (const p16 of v6Keys) {
    const raw = v6Buckets.get(p16)!;
    raw.sort((a, b) => (a.start48 < b.start48 ? -1 : a.start48 > b.start48 ? 1 : a.end48 < b.end48 ? -1 : a.end48 > b.end48 ? 1 : 0));
    const merged: V6Entry[] = [];
    for (const cur of raw) {
      const prev = merged[merged.length - 1];
      if (!prev) {
        merged.push({ ...cur });
      } else if (cur.start48 <= prev.end48 + 1n && cur.locOffset === prev.locOffset) {
        if (cur.end48 > prev.end48) prev.end48 = cur.end48;
      } else if (cur.start48 > prev.end48) {
        merged.push({ ...cur });
      }
    }
    v6Buckets.set(p16, merged);
    totalV6 += merged.length;
  }

  // Compute section offsets (Header -> v4Dir -> v6Dir -> dict -> v4Ranges -> v6Ranges).
  const v4DirOffset = GEOIP_HEADER_BYTES;
  const v6DirOffset = v4DirOffset + GEOIP_V4_DIR_BYTES;
  const dictOffset = v6DirOffset + v6Keys.length * GEOIP_V6_DIR_ENTRY_BYTES;
  const v4RangesOffset = dictOffset + dictLen;
  const v6RangesOffset = v4RangesOffset + totalV4 * GEOIP_V4_ENTRY_BYTES;
  const totalBytes = v6RangesOffset + totalV6 * GEOIP_V6_ENTRY_BYTES;

  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);

  // Header
  view.setUint32(0, GEOIP_MAGIC, true);
  view.setUint32(4, GEOIP_VERSION, true);
  view.setUint32(8, builtAt >>> 0, true);
  view.setUint32(12, dictOffset, true);
  view.setUint32(16, dictLen, true);
  view.setUint32(20, v4DirOffset, true);
  view.setUint32(24, v4RangesOffset, true);
  view.setUint32(28, totalV4, true);
  view.setUint32(32, v6DirOffset, true);
  view.setUint32(36, v6Keys.length, true);
  view.setUint32(40, v6RangesOffset, true);
  view.setUint32(44, totalV6, true);

  // Location dictionary
  let dictPos = dictOffset;
  for (const chunk of dictChunks) {
    out.set(chunk, dictPos);
    dictPos += chunk.byteLength;
  }

  // IPv4 directory & ranges
  let v4BytePos = 0;
  for (let hi = 0; hi < GEOIP_V4_BUCKETS; hi++) {
    const entries = v4Buckets[hi]!;
    const dirPos = v4DirOffset + hi * 8;
    view.setUint32(dirPos, v4BytePos, true);
    view.setUint32(dirPos + 4, entries.length, true);
    for (const e of entries) {
      const pos = v4RangesOffset + v4BytePos;
      view.setUint16(pos, e.startLo, true);
      view.setUint16(pos + 2, e.endLo, true);
      view.setUint32(pos + 4, e.locOffset, true);
      v4BytePos += GEOIP_V4_ENTRY_BYTES;
    }
  }

  // IPv6 sparse directory & ranges
  let v6BytePos = 0;
  for (let i = 0; i < v6Keys.length; i++) {
    const p16 = v6Keys[i]!;
    const entries = v6Buckets.get(p16)!;
    const dirPos = v6DirOffset + i * GEOIP_V6_DIR_ENTRY_BYTES;
    view.setUint16(dirPos, p16, true);
    view.setUint16(dirPos + 2, 0, true);
    view.setUint32(dirPos + 4, v6BytePos, true);
    view.setUint32(dirPos + 8, entries.length, true);
    for (const e of entries) {
      const pos = v6RangesOffset + v6BytePos;
      view.setUint32(pos, Number(e.start48 >> 16n), true);
      view.setUint16(pos + 4, Number(e.start48 & 0xffffn), true);
      view.setUint32(pos + 6, Number(e.end48 >> 16n), true);
      view.setUint16(pos + 10, Number(e.end48 & 0xffffn), true);
      view.setUint32(pos + 12, e.locOffset, true);
      v6BytePos += GEOIP_V6_ENTRY_BYTES;
    }
  }

  return {
    binary: out,
    stats: {
      v4Ranges: totalV4,
      v6Ranges: totalV6,
      v6Buckets: v6Keys.length,
      locations: locOffsets.size,
      bytes: totalBytes,
    },
  };
}

async function* csvRowsFromStream(stream: NodeJS.ReadableStream): AsyncGenerator<GeoRowInput> {
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const fields = parseCsvLine(line);
    if (fields.length < 6) continue;
    yield {
      startIp: fields[0]!,
      endIp: fields[1]!,
      country: fields[3]!,
      region: fields[4]!,
      city: fields[5]!,
    };
  }
}

async function resolveLatestDbIpUrl(): Promise<{ url: string; edition: string }> {
  const now = new Date();
  for (let delta = 0; delta <= 2; delta++) {
    let year = now.getUTCFullYear();
    let month = now.getUTCMonth() + 1 - delta;
    while (month <= 0) {
      month += 12;
      year--;
    }
    const edition = `${year}-${String(month).padStart(2, "0")}`;
    const url = `https://download.db-ip.com/free/dbip-city-lite-${edition}.csv.gz`;
    const head = await fetch(url, { method: "HEAD", headers: { "user-agent": "gizlet-geoip-builder" } });
    if (head.ok) return { url, edition };
  }
  throw new Error("Could not locate a recent DB-IP City Lite release");
}

async function main() {
  const [input, output, metaPath] = process.argv.slice(2);
  if (!input || !output) {
    console.error("Usage: node scripts/build-geoip.ts <input.csv|input.csv.gz|--download> <output.bin> [meta.json]");
    process.exit(2);
  }

  let stream: NodeJS.ReadableStream;
  let source = input;
  if (input === "--download") {
    const latest = await resolveLatestDbIpUrl();
    source = latest.url;
    console.log(`Downloading ${latest.url}...`);
    const res = await fetch(latest.url, { headers: { "user-agent": "gizlet-geoip-builder" } });
    if (!res.ok || !res.body) throw new Error(`Download failed: ${res.status}`);
    const { Readable } = await import("node:stream");
    stream = Readable.fromWeb(res.body as unknown as import("node:stream/web").ReadableStream).pipe(createGunzip());
  } else {
    const raw = createReadStream(input);
    stream = input.endsWith(".gz") ? raw.pipe(createGunzip()) : raw;
  }

  const builtAt = Math.floor(Date.now() / 1000);
  const { binary, stats } = await buildGeoBinary(csvRowsFromStream(stream), builtAt);
  writeFileSync(output, binary);
  const meta = {
    version: GEOIP_VERSION,
    built_at: new Date(builtAt * 1000).toISOString(),
    source,
    ...stats,
  };
  if (metaPath) writeFileSync(metaPath, JSON.stringify(meta, null, 2) + "\n");
  console.log("Built GeoIP binary:", JSON.stringify(meta));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
