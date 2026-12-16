import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGeoBinary, parseCsvLine } from "../../scripts/build-geoip.ts";
import { EMPTY_GEO, GeoIpLookup, parseGeoHeader, r2GeoReader, type GeoRangeReader } from "../../src/geoip.ts";

function memoryReader(binary: Uint8Array, etag = '"v1"'): GeoRangeReader & { reads: number } {
  const reader = {
    reads: 0,
    async readRange(offset: number, length: number): Promise<Uint8Array | null> {
      reader.reads++;
      if (offset < 0 || offset >= binary.byteLength) return null;
      return binary.subarray(offset, Math.min(binary.byteLength, offset + length));
    },
    async headEtag(): Promise<string | null> {
      return etag;
    },
  };
  return reader;
}

test("parseCsvLine handles quoted fields and escaped quotes", () => {
  assert.deepEqual(
    parseCsvLine('1.0.0.0,1.0.0.255,OC,AU,Queensland,"South Brisbane",-27.47,153.01'),
    ["1.0.0.0", "1.0.0.255", "OC", "AU", "Queensland", "South Brisbane", "-27.47", "153.01"],
  );
  assert.deepEqual(
    parseCsvLine('1.0.0.0,1.0.0.1,AS,CN,"Guangdong, ""South""",Shenzhen,0,0'),
    ["1.0.0.0", "1.0.0.1", "AS", "CN", 'Guangdong, "South"', "Shenzhen", "0", "0"],
  );
});

test("buildGeoBinary + GeoIpLookup resolves IPv4, cross-/16 spans, IPv6, and caches hits", async () => {
  const { binary, stats } = await buildGeoBinary(
    [
      // Ignored private / ZZ entry
      { startIp: "0.0.0.0", endIp: "0.255.255.255", country: "ZZ", region: "", city: "" },
      // Adjacent ranges in same city should coalesce
      { startIp: "1.0.8.0", endIp: "1.0.11.255", country: "CN", region: "Guangdong", city: "Guangzhou" },
      { startIp: "1.0.12.0", endIp: "1.0.15.255", country: "CN", region: "Guangdong", city: "Guangzhou" },
      // Cross-/16 boundary span
      { startIp: "113.87.250.0", endIp: "113.88.5.255", country: "CN", region: "Guangdong", city: "Shenzhen" },
      // Sub-/24 narrow range (must not pollute neighbors in the same /24)
      { startIp: "198.51.100.0", endIp: "198.51.100.15", country: "JP", region: "Tokyo", city: "Shibuya" },
      { startIp: "198.51.100.16", endIp: "198.51.100.255", country: "US", region: "California", city: "San Jose" },
      // IPv6 entries
      { startIp: "2409:8a55::", endIp: "2409:8a55:ffff:ffff:ffff:ffff:ffff:ffff", country: "CN", region: "Zhejiang", city: "Hangzhou" },
      { startIp: "2606:4700::", endIp: "2606:4700:ffff:ffff:ffff:ffff:ffff:ffff", country: "US", region: "California", city: "San Francisco" },
    ],
    1765800000,
  );

  const header = parseGeoHeader(binary);
  assert.ok(header);
  assert.equal(header.builtAt, 1765800000);
  // Coalesced 1.0.8..15 into 1, split 113.87..88 into 2, plus 2 narrow ranges = 5 IPv4 entries
  assert.equal(stats.v4Ranges, 5);
  assert.equal(stats.v6Ranges, 2);

  const reader = memoryReader(binary);
  const geo = new GeoIpLookup();

  assert.deepEqual(await geo.lookup("1.0.8.42", reader), { country: "CN", region: "Guangdong", city: "Guangzhou" });
  assert.deepEqual(await geo.lookup("1.0.15.200", reader), { country: "CN", region: "Guangdong", city: "Guangzhou" });
  // Cross-/16 split lookups
  assert.deepEqual(await geo.lookup("113.87.252.1", reader), { country: "CN", region: "Guangdong", city: "Shenzhen" });
  assert.deepEqual(await geo.lookup("113.88.2.99", reader), { country: "CN", region: "Guangdong", city: "Shenzhen" });
  // Sub-/24 precision check
  assert.deepEqual(await geo.lookup("198.51.100.5", reader), { country: "JP", region: "Tokyo", city: "Shibuya" });
  assert.deepEqual(await geo.lookup("198.51.100.200", reader), { country: "US", region: "California", city: "San Jose" });
  // IPv4-mapped IPv6
  assert.deepEqual(await geo.lookup("::ffff:1.0.10.5", reader), { country: "CN", region: "Guangdong", city: "Guangzhou" });
  // IPv6 lookups
  assert.deepEqual(await geo.lookup("2409:8a55:1234::1", reader), { country: "CN", region: "Zhejiang", city: "Hangzhou" });
  assert.deepEqual(await geo.lookup("2606:4700:4700::1111", reader), { country: "US", region: "California", city: "San Francisco" });
  // Unmapped addresses
  assert.deepEqual(await geo.lookup("0.0.0.1", reader), EMPTY_GEO);
  assert.deepEqual(await geo.lookup("2001:db8::1", reader), EMPTY_GEO);
  assert.deepEqual(await geo.lookup("invalid", reader), EMPTY_GEO);

  // L1 LRU cache hit avoids additional R2 reads
  const readsBefore = reader.reads;
  assert.deepEqual(await geo.lookup("1.0.8.99", reader), { country: "CN", region: "Guangdong", city: "Guangzhou" });
  assert.equal(reader.reads, readsBefore);
});

test("GeoIpLookup gracefully degrades when R2 file is missing", async () => {
  const missing: GeoRangeReader = {
    async readRange() { return null; },
    async headEtag() { return null; },
  };
  const geo = new GeoIpLookup();
  assert.deepEqual(await geo.lookup("113.87.1.1", missing), EMPTY_GEO);
});

test("GeoIpLookup reloads on ETag mismatch mid-lookup and refreshes cached IPs after TTL expiry", async () => {
  const v1 = await buildGeoBinary(
    [
      { startIp: "1.0.8.0", endIp: "1.0.8.255", country: "CN", region: "Guangdong", city: "Guangzhou" },
      { startIp: "1.0.9.0", endIp: "1.0.9.255", country: "CN", region: "Fujian", city: "Fuzhou" },
    ],
    1765800000,
  );
  const v2 = await buildGeoBinary(
    [
      { startIp: "1.0.8.0", endIp: "1.0.8.255", country: "CN", region: "Guangdong", city: "Shenzhen" },
      { startIp: "1.0.9.0", endIp: "1.0.9.255", country: "JP", region: "Tokyo", city: "Shinjuku" },
    ],
    1768400000,
  );

  let activeBinary = v1.binary;
  let activeEtag = '"etag-v1"';
  let now = 1_000_000;
  const edgeStore = new Map<string, { country: string; region: string; city: string }>();
  const edgeCache = {
    async match(key: string) { return edgeStore.get(key) ?? null; },
    async put(key: string, value: { country: string; region: string; city: string }) { edgeStore.set(key, value); },
  };

  const reader: GeoRangeReader = {
    async readRange(offset, length, expectedEtag) {
      if (expectedEtag && expectedEtag !== activeEtag) return "stale";
      return activeBinary.subarray(offset, Math.min(activeBinary.byteLength, offset + length));
    },
    async headEtag() {
      return activeEtag;
    },
  };

  const geo = new GeoIpLookup({ indexTtlMs: 60_000, now: () => now });
  assert.deepEqual(await geo.lookup("1.0.8.5", reader, edgeCache), { country: "CN", region: "Guangdong", city: "Guangzhou" });

  // Replace the R2 object while the isolate still holds v1's directory (before TTL expires).
  // A lookup for an uncached IP in a non-empty bucket triggers ETag mismatch ("stale"), reloads v2, and succeeds.
  activeBinary = v2.binary;
  activeEtag = '"etag-v2"';
  assert.deepEqual(await geo.lookup("1.0.9.5", reader, edgeCache), { country: "JP", region: "Tokyo", city: "Shinjuku" });
  // Previously cached IP now resolves to v2 because reload invalidated caches and versioned keys.
  assert.deepEqual(await geo.lookup("1.0.8.5", reader, edgeCache), { country: "CN", region: "Guangdong", city: "Shenzhen" });

  // Now simulate TTL expiry with repeated requests for the exact same cached IP.
  const v3 = await buildGeoBinary(
    [{ startIp: "1.0.8.0", endIp: "1.0.8.255", country: "CN", region: "Beijing", city: "Beijing" }],
    1771000000,
  );
  activeBinary = v3.binary;
  activeEtag = '"etag-v3"';
  now += 61_000;
  assert.deepEqual(await geo.lookup("1.0.8.5", reader, edgeCache), { country: "CN", region: "Beijing", city: "Beijing" });
});

test("r2GeoReader passes raw unquoted etag (not quoted httpEtag) to R2 onlyIf.etagMatches", async () => {
  const { binary } = await buildGeoBinary([
    { startIp: "111.197.0.0", endIp: "111.197.255.255", country: "CN", region: "Beijing", city: "Beijing" },
  ]);
  const rawEtag = "19bbc25dd252d529953d770f645a719c";
  const seenEtags: string[] = [];
  const fakeBucket = {
    async head() {
      return { etag: rawEtag, httpEtag: `"${rawEtag}"` };
    },
    async get(_key: string, opts?: { range?: { offset: number; length: number }; onlyIf?: { etagMatches?: string } }) {
      const match = opts?.onlyIf?.etagMatches;
      if (match !== undefined) {
        if (match.startsWith('"') || match.endsWith('"')) {
          throw new TypeError(`Conditional ETag should not be wrapped in quotes (${match}).`);
        }
        seenEtags.push(match);
        if (match !== rawEtag) return { etag: rawEtag };
      }
      const offset = opts?.range?.offset ?? 0;
      const length = opts?.range?.length ?? binary.byteLength;
      const slice = binary.subarray(offset, offset + length);
      return {
        etag: rawEtag,
        body: new ReadableStream(),
        async arrayBuffer() {
          return slice.slice().buffer;
        },
      };
    },
  } as unknown as R2Bucket;

  const geo = new GeoIpLookup();
  const res = await geo.lookup("111.197.38.29", r2GeoReader(fakeBucket));
  assert.deepEqual(res, { country: "CN", region: "Beijing", city: "Beijing" });
  assert.ok(seenEtags.length >= 3);
  assert.ok(seenEtags.every((e) => e === rawEtag));
});
