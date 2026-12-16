import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLIENT_IP_HEADER,
  isIpInRanges,
  normalizeIp,
  parseIpv4,
  parseIpv6,
  parseTrustedMirrors,
  resolveClient,
  RESOLVED_IP_HEADER,
  withResolvedIp,
} from "../../src/client-ip.ts";

const ENV = {
  SITE_ORIGIN: "https://gizlet.io",
  SITE_DOMAINS: "gizlet.io,gizlet.cc,hk.gizlet.io",
  TRUSTED_MIRROR_IPS: "144.34.144.189, 198.51.100.0/24, 2001:db8:abcd::/48",
};

test("normalizeIp validates IPv4, IPv6, and unmaps IPv4-mapped IPv6", () => {
  assert.equal(normalizeIp("203.0.113.5"), "203.0.113.5");
  assert.equal(normalizeIp("  144.34.144.189 "), "144.34.144.189");
  assert.equal(normalizeIp("::ffff:203.0.113.5"), "203.0.113.5");
  assert.equal(normalizeIp("2001:0DB8:0000:0000:0000:0000:0000:0001"), "2001:db8::1");
  assert.equal(normalizeIp("2001:db8::1"), "2001:db8::1");

  for (const bad of ["", "01.2.3.4", "256.0.0.1", "1.2.3.4:443", "1.2.3", "not-an-ip", "2001:db8:::1", "fe80::1%eth0", "[::1]"]) {
    assert.equal(normalizeIp(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
  assert.equal(parseIpv4("1.0.8.1"), 0x01000801);
  assert.equal(parseIpv6("::1"), 1n);
});

test("parseTrustedMirrors and isIpInRanges match exact IPs and CIDRs", () => {
  const ranges = parseTrustedMirrors(ENV.TRUSTED_MIRROR_IPS);
  assert.equal(isIpInRanges("144.34.144.189", ranges), true);
  assert.equal(isIpInRanges("144.34.144.188", ranges), false);
  assert.equal(isIpInRanges("198.51.100.42", ranges), true);
  assert.equal(isIpInRanges("198.51.101.42", ranges), false);
  assert.equal(isIpInRanges("2001:db8:abcd:1234::1", ranges), true);
  assert.equal(isIpInRanges("2001:db8:abce::1", ranges), false);
});

test("resolveClient accepts forwarded IP only from trusted mirrors", () => {
  // Trusted mirror forwarding real end-user IP + allowed mirror domain
  const mirrored = new Request("https://gizlet.io/api/v1/os/releases/latest", {
    headers: {
      "cf-connecting-ip": "144.34.144.189",
      [CLIENT_IP_HEADER]: "113.87.12.34",
      "x-forwarded-host": "gizlet.cc",
    },
  });
  assert.deepEqual(resolveClient(mirrored, ENV), {
    clientIp: "113.87.12.34",
    peerIp: "144.34.144.189",
    site: "gizlet.cc",
    viaMirror: true,
  });

  // Trusted mirror with unknown X-Forwarded-Host falls back to site="mirror"
  const unknownHost = new Request("https://gizlet.io/api/v1/gizlets", {
    headers: {
      "cf-connecting-ip": "198.51.100.9",
      [CLIENT_IP_HEADER]: "2001:db8::42",
      "x-forwarded-host": "evil.example",
    },
  });
  assert.deepEqual(resolveClient(unknownHost, ENV), {
    clientIp: "2001:db8::42",
    peerIp: "198.51.100.9",
    site: "mirror",
    viaMirror: true,
  });

  // Untrusted caller spoofing X-Gizlet-Client-IP and X-Forwarded-Host is ignored
  const spoofed = new Request("https://gizlet.io/api/v1/auth/sign-in/email", {
    headers: {
      "cf-connecting-ip": "203.0.113.77",
      [CLIENT_IP_HEADER]: "113.87.12.34",
      "x-forwarded-host": "gizlet.cc",
    },
  });
  assert.deepEqual(resolveClient(spoofed, ENV), {
    clientIp: "203.0.113.77",
    peerIp: "203.0.113.77",
    site: "gizlet.io",
    viaMirror: false,
  });

  // Trusted mirror sending invalid X-Gizlet-Client-IP falls back to peerIp
  const invalidFwd = new Request("https://gizlet.io/api/v1/gizlets", {
    headers: {
      "cf-connecting-ip": "144.34.144.189",
      [CLIENT_IP_HEADER]: "not-an-ip",
      "x-forwarded-host": "gizlet.cc",
    },
  });
  assert.deepEqual(resolveClient(invalidFwd, ENV), {
    clientIp: "144.34.144.189",
    peerIp: "144.34.144.189",
    site: "gizlet.io",
    viaMirror: false,
  });
});

test("withResolvedIp strips forged internal header and preserves POST body", async () => {
  const req = new Request("https://gizlet.io/api/v1/auth/sign-in/email", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [RESOLVED_IP_HEADER]: "1.1.1.1",
    },
    body: JSON.stringify({ email: "a@example.com" }),
  });
  const rewritten = withResolvedIp(req, "203.0.113.9");
  assert.equal(rewritten.headers.get(RESOLVED_IP_HEADER), "203.0.113.9");
  assert.deepEqual(await rewritten.json(), { email: "a@example.com" });

  const stripped = withResolvedIp(
    new Request("https://gizlet.io/api/v1/auth/get-session", { headers: { [RESOLVED_IP_HEADER]: "1.1.1.1" } }),
    "",
  );
  assert.equal(stripped.headers.has(RESOLVED_IP_HEADER), false);
});
