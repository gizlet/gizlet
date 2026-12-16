/**
 * Trusted client IP and mirror-site resolution.
 *
 * Direct requests use Cloudflare's unforgeable `CF-Connecting-IP`. Requests arriving from an
 * address listed in `TRUSTED_MIRROR_IPS` (checked against `CF-Connecting-IP`) may forward the
 * end-user's socket IP via `X-Gizlet-Client-IP` and the mirror hostname via `X-Forwarded-Host`
 * (validated against `SITE_DOMAINS`). Any other caller's forwarded headers are ignored.
 */
import { siteDomains } from "./auth.ts";

export const CLIENT_IP_HEADER = "x-gizlet-client-ip";
export const RESOLVED_IP_HEADER = "x-gizlet-resolved-ip";

export interface ClientIpEnv {
  SITE_ORIGIN: string;
  SITE_DOMAINS?: string;
  TRUSTED_MIRROR_IPS?: string;
}

export interface ResolvedClient {
  /** End-user IP (normalized IPv4 or IPv6), or empty string if unavailable. */
  clientIp: string;
  /** Immediate TCP peer IP reported by Cloudflare (`CF-Connecting-IP`), or empty string. */
  peerIp: string;
  /** Canonical hostname that received the request (`gizlet.io`, `gizlet.cc`, or `mirror`). */
  site: string;
  /** True when the request was accepted from a trusted mirror in `TRUSTED_MIRROR_IPS`. */
  viaMirror: boolean;
}

export type TrustedRange =
  | { version: 4; network: number; mask: number }
  | { version: 6; network: bigint; mask: bigint };

const IPV4_PART = /^(?:0|[1-9][0-9]{0,2})$/;
const HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;
const MASK_128 = (1n << 128n) - 1n;

/** Parse a strict dotted-quad IPv4 address into an unsigned 32-bit integer, or null. */
export function parseIpv4(raw: string): number | null {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!IPV4_PART.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value * 256) + n;
  }
  return value >>> 0;
}

export function formatIpv4(n: number): string {
  return `${(n >>> 24) & 0xff}.${(n >>> 16) & 0xff}.${(n >>> 8) & 0xff}.${n & 0xff}`;
}

/** Parse a strict RFC 4291 IPv6 address (including IPv4-embedded suffix) into a 128-bit bigint, or null. */
export function parseIpv6(raw: string): bigint | null {
  if (!raw || raw.includes("%") || raw.includes("[") || raw.includes("]") || raw.includes(" ")) return null;
  const doubleColon = raw.split("::");
  if (doubleColon.length > 2) return null;

  const parseSide = (side: string, allowEmbeddedV4: boolean): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      if (allowEmbeddedV4 && i === tokens.length - 1 && tok.includes(".")) {
        const v4 = parseIpv4(tok);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!HEX_GROUP.test(tok)) return null;
        groups.push(Number.parseInt(tok, 16));
      }
    }
    return groups;
  };

  let groups: number[];
  if (doubleColon.length === 2) {
    const left = parseSide(doubleColon[0]!, false);
    const right = parseSide(doubleColon[1]!, true);
    if (!left || !right) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const all = parseSide(raw, true);
    if (!all || all.length !== 8) return null;
    groups = all;
  }

  let out = 0n;
  for (const g of groups) out = (out << 16n) | BigInt(g);
  return out;
}

/** Format a 128-bit IPv6 value into RFC 5952 compressed lowercase form. */
export function formatIpv6(v: bigint): string {
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((v >> BigInt(i * 16)) & 0xffffn));
  let bestStart = -1;
  let bestLen = 1;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === 0) {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestStart === -1) return groups.map((g) => g.toString(16)).join(":");
  const left = groups.slice(0, bestStart).map((g) => g.toString(16)).join(":");
  const right = groups.slice(bestStart + bestLen).map((g) => g.toString(16)).join(":");
  return `${left}::${right}`;
}

/**
 * Validate and canonicalize an IPv4 or IPv6 literal.
 * IPv4-mapped IPv6 addresses (`::ffff:a.b.c.d`) are canonicalized to their IPv4 form.
 */
export function normalizeIp(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || trimmed.length > 64) return null;
  const v4 = parseIpv4(trimmed);
  if (v4 !== null) return formatIpv4(v4);
  const v6 = parseIpv6(trimmed);
  if (v6 === null) return null;
  // IPv4-mapped IPv6 ::ffff:0:0/96
  if ((v6 >> 32n) === 0xffffn) return formatIpv4(Number(v6 & 0xffffffffn));
  return formatIpv6(v6);
}

let cachedMirrorSpec: string | undefined;
let cachedMirrorRanges: TrustedRange[] = [];

/** Parse comma/whitespace-separated IPv4/IPv6 addresses and CIDRs. Invalid entries are skipped. */
export function parseTrustedMirrors(raw: string | undefined): TrustedRange[] {
  const spec = raw ?? "";
  if (spec === cachedMirrorSpec) return cachedMirrorRanges;
  const ranges: TrustedRange[] = [];
  for (const token of spec.split(/[\s,]+/)) {
    const entry = token.trim();
    if (!entry) continue;
    const slash = entry.indexOf("/");
    const ipPart = slash === -1 ? entry : entry.slice(0, slash);
    const prefixPart = slash === -1 ? null : entry.slice(slash + 1);
    const v4 = parseIpv4(ipPart);
    if (v4 !== null) {
      const bits = prefixPart === null ? 32 : (/^(?:0|[1-9][0-9]*)$/.test(prefixPart) ? Number(prefixPart) : -1);
      if (bits < 0 || bits > 32) continue;
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      ranges.push({ version: 4, network: (v4 & mask) >>> 0, mask });
      continue;
    }
    const v6 = parseIpv6(ipPart);
    if (v6 !== null) {
      const bits = prefixPart === null ? 128 : (/^(?:0|[1-9][0-9]*)$/.test(prefixPart) ? Number(prefixPart) : -1);
      if (bits < 0 || bits > 128) continue;
      const mask = bits === 0 ? 0n : (MASK_128 << BigInt(128 - bits)) & MASK_128;
      ranges.push({ version: 6, network: v6 & mask, mask });
    }
  }
  cachedMirrorSpec = spec;
  cachedMirrorRanges = ranges;
  return ranges;
}

export function isIpInRanges(ip: string, ranges: readonly TrustedRange[]): boolean {
  if (!ip || ranges.length === 0) return false;
  const v4 = parseIpv4(ip);
  if (v4 !== null) {
    for (const r of ranges) {
      if (r.version === 4 && ((v4 & r.mask) >>> 0) === r.network) return true;
    }
    return false;
  }
  const v6 = parseIpv6(ip);
  if (v6 === null) return false;
  for (const r of ranges) {
    if (r.version === 6 && (v6 & r.mask) === r.network) return true;
  }
  return false;
}

function defaultHost(siteOrigin: string): string {
  try {
    return new URL(siteOrigin).hostname.toLowerCase();
  } catch {
    return "gizlet.io";
  }
}

/** Resolve the authoritative client IP and site host for analytics and rate limiting. */
export function resolveClient(request: Request, env: ClientIpEnv): ResolvedClient {
  const peerIp = normalizeIp(request.headers.get("cf-connecting-ip")) ?? "";
  const canonicalHost = defaultHost(env.SITE_ORIGIN);
  if (peerIp && isIpInRanges(peerIp, parseTrustedMirrors(env.TRUSTED_MIRROR_IPS))) {
    const forwardedIp = normalizeIp(request.headers.get(CLIENT_IP_HEADER));
    if (forwardedIp) {
      const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase() ?? "";
      const allowedHosts = siteDomains(env);
      const site = forwardedHost && allowedHosts.includes(forwardedHost) ? forwardedHost : "mirror";
      return { clientIp: forwardedIp, peerIp, site, viaMirror: true };
    }
  }
  return { clientIp: peerIp, peerIp, site: canonicalHost, viaMirror: false };
}

/**
 * Return a request with any client-supplied internal resolved-IP header stripped and replaced by
 * the trusted `clientIp`, so Better Auth's rate limiter uses the real end-user address.
 */
export function withResolvedIp(request: Request, clientIp: string): Request {
  const headers = new Headers(request.headers);
  headers.delete(RESOLVED_IP_HEADER);
  if (clientIp) headers.set(RESOLVED_IP_HEADER, clientIp);
  return new Request(request, { headers });
}
