import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { calculateJwkThumbprint, createLocalJWKSet, jwtVerify } from "jose";
import { browserName, lanAddress, lanKeys, lanOrigin, parseLan, routableAddress, signTicket, storedLan, type Lan } from "../../src/lan.ts";

const KEY = "9f3c00000000000000000000000000000000000000000000000000000000e21a";

test("the production key's id is the one Gizlet OS has built in", async () => {
  const kid = await calculateJwkThumbprint({ kty: "OKP", crv: "Ed25519", x: "QcMsfXrEyg2hc5eE5E4PpS4lCk1vR6n5A9SoqAti3pk" });
  assert.equal(kid, "Qws6A0BSw_UuSe1oKN6OgxX5DnTKCmy7InBbReAl6Fs");
});

test("addresses: IPv4 (including USB link-local) and global IPv6 for handhelds; routableAddress rejects 169.254/16", () => {
  assert.equal(lanAddress("10.0.8.23"), "10.0.8.23");
  assert.equal(lanAddress("169.254.10.137"), "169.254.10.137");
  assert.equal(lanAddress("2001:DB8:0:0::23"), "2001:db8::23");
  assert.equal(routableAddress("10.0.8.23"), "10.0.8.23");
  assert.equal(routableAddress("2001:DB8:0:0::23"), "2001:db8::23");
  assert.equal(routableAddress("169.254.10.137"), null);
  assert.equal(routableAddress("169.254.1.2"), null);
  for (const bad of ["127.0.0.1", "0.0.0.0", "224.0.0.251", "10.0.8.256", "010.0.8.1", "169.254.01.2", "::1", "::", "fe80::1", "fe80::1%wlan0", "ff02::fb", "::ffff:10.0.0.1", "gizlet-a1b2", "[2001:db8::1]", "1.2.3"]) {
    assert.equal(lanAddress(bad), null, bad);
    assert.equal(routableAddress(bad), null, bad);
  }
});

test("lan as a handheld sends it", () => {
  assert.equal(parseLan(undefined), null);
  assert.equal(parseLan(null), null);
  assert.deepEqual(parseLan({ key: KEY, host: "Gizlet-A1B2", addresses: ["10.0.8.23", "10.0.8.23", "169.254.10.137"], access: false }), {
    key: KEY,
    host: "gizlet-a1b2",
    addresses: ["10.0.8.23", "169.254.10.137"],
    access: false,
  });
  for (const bad of [
    [],
    "x",
    { key: KEY.toUpperCase(), host: "h", addresses: [], access: true },
    { key: KEY, host: "h.local", addresses: [], access: true },
    { key: KEY, host: "h", addresses: "10.0.0.1", access: true },
    { key: KEY, host: "h", addresses: Array(9).fill("10.0.0.1"), access: true },
    { key: KEY, host: "h", addresses: [], access: "yes" },
  ]) {
    assert.equal(parseLan(bad), undefined, JSON.stringify(bad));
  }
});

test("a stored lan reads back, and an incomplete one is none", () => {
  const row = { lanKey: KEY, lanHost: "gizlet-a1b2", lanAddresses: '["10.0.8.23"]', lanAccess: true };
  assert.deepEqual(storedLan(row), { key: KEY, host: "gizlet-a1b2", addresses: ["10.0.8.23"], access: true });
  assert.equal(storedLan({ ...row, lanKey: null }), null);
  assert.equal(storedLan({ ...row, lanAccess: null }), null);
  assert.deepEqual(storedLan({ ...row, lanAddresses: "not json" })?.addresses, []);
});

test("a browser goes back only to the handheld's own http address", () => {
  const lan: Lan = { key: KEY, host: "gizlet-a1b2", addresses: ["10.0.8.23", "169.254.10.137", "2001:db8::23"], access: true };
  assert.equal(lanOrigin("http://gizlet-a1b2.local", lan), "http://gizlet-a1b2.local");
  assert.equal(lanOrigin("http://GIZLET-A1B2.local:80/", lan), "http://gizlet-a1b2.local");
  assert.equal(lanOrigin("http://gizlet-a1b2", lan), "http://gizlet-a1b2");
  assert.equal(lanOrigin("http://10.0.8.23", lan), "http://10.0.8.23");
  assert.equal(lanOrigin("http://169.254.10.137", lan), "http://169.254.10.137");
  assert.equal(lanOrigin("http://[2001:db8::23]", lan), "http://[2001:db8::23]");
  for (const bad of [
    "https://gizlet-a1b2.local",
    "http://gizlet-a1b2.local:8080",
    "http://gizlet-a1b2.local/lan/callback",
    "http://gizlet-a1b2.local?x=1",
    "http://gizlet-a1b2.local#x",
    "http://user@gizlet-a1b2.local",
    "http://gizlet-a1b2.local.evil.example",
    "http://10.0.8.24",
    "http://169.254.10.138",
    "javascript:alert(1)",
    "//gizlet-a1b2.local",
    "",
  ]) {
    assert.equal(lanOrigin(bad, lan), null, bad);
  }
});

test("browser names", () => {
  assert.equal(browserName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15"), "Safari");
  assert.equal(browserName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"), "Chrome");
  assert.equal(browserName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0"), "Edge");
  assert.equal(browserName("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"), "Firefox");
  assert.equal(browserName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1"), "Chrome");
  assert.equal(browserName(undefined), "Browser");
});

test("a ticket verifies with the published key and says what the handheld checks", async () => {
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const jwks = await lanKeys(pem.replace(/\n/g, "\\n"));
  assert.equal(jwks.keys.length, 1);
  assert.equal("d" in jwks.keys[0]!, false);
  const ticket = await signTicket(pem, { sub: "user-1", aud: KEY, nonce: "AAAAAAAAAAAAAAAAAAAAAA", client: { kind: "desktop", name: "Mac" } });
  const { payload, protectedHeader } = await jwtVerify(ticket, createLocalJWKSet(jwks), { issuer: "gizlet.io", audience: KEY, algorithms: ["EdDSA"] });
  assert.equal(protectedHeader.kid, jwks.keys[0]!.kid);
  assert.equal(payload.sub, "user-1");
  assert.equal(payload.nonce, "AAAAAAAAAAAAAAAAAAAAAA");
  assert.deepEqual(payload.client, { kind: "desktop", name: "Mac" });
  assert.equal(payload.exp! - payload.iat!, 120);
  assert.equal(typeof payload.jti, "string");
  // Another key's ticket does not verify.
  const other = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const forged = await signTicket(other, { sub: "user-1", aud: KEY, nonce: "AAAAAAAAAAAAAAAAAAAAAA", client: { kind: "desktop", name: "Mac" } });
  await assert.rejects(jwtVerify(forged, createLocalJWKSet(jwks)));
});
