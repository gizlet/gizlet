/**
 * Wi-Fi Access: a computer or a browser opens a handheld on its own network, as the account the
 * handheld is signed in to.
 *
 * Only gizlet.io knows which handheld is whose, so it signs a ticket (a JWT, EdDSA) that names the
 * account (`sub`), the handheld (`aud`: the SHA-256 of its LAN certificate's public key, hex) and
 * the one-time nonce the handheld gave out (`nonce`). The handheld checks it offline with the public
 * key built into Gizlet OS or read from `GET /api/v1/lan/keys`, and only for its own account.
 *
 * A handheld says how it is reached with `PUT /api/v1/me/device` (`lan`: key, hostname, addresses,
 * switch). The desktop Launcher asks for a ticket with `POST /api/v1/me/devices/{id}/lan-ticket`; a
 * browser is sent here by the handheld (`/device/lan`), and after the user agrees it goes back to
 * the handheld with the ticket in the URL fragment, which no server or log sees.
 */
import { calculateJwkThumbprint, exportJWK, importPKCS8, SignJWT, type JWK } from "jose";

/** How a handheld is reached on its network, as it last said. */
export type Lan = { key: string; host: string; addresses: string[]; access: boolean };

/** Who may ask for a ticket for one of the account's handhelds: the desktop Launchers and the CLI. */
export const COMPUTER_CLIENTS = ["gizlet-desktop", "gizlet-cli"];
/** The only client that reports `lan`. */
export const HANDHELD_CLIENT = "gizlet-os";
/** How long a ticket is good for; the handheld times its nonce by its own clock. */
export const TICKET_SECONDS = 120;
/** How long a virtual-LAN Gateway admission ticket is good for (checked only on handshake). */
export const GW_TICKET_SECONDS = 300;
/** Distinct JWT typ so Wi-Fi Access tickets and Gateway tickets can never be substituted for each other. */
export const GW_TICKET_TYP = "gizlet-gw+jwt";
/** Client kinds that may present a Gateway admission ticket. */
export type GatewayClientKind = "gizlet-os" | "gizlet-desktop" | "gizlet-cli";
/** A handheld's LAN key: lowercase hex SHA-256. */
export const LAN_KEY = /^[0-9a-f]{64}$/;
/** A nonce the handheld gave out. */
export const NONCE = /^[A-Za-z0-9_-]{16,64}$/;
const HOST = /^[A-Za-z0-9-]{1,63}$/;
const MAX_ADDRESSES = 8;

function normalizeAddress(s: string, allowIpv4LinkLocal: boolean): string | null {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (v4) {
    const parts = v4.slice(1).map((p) => (p.length > 1 && p.startsWith("0") ? NaN : Number(p)));
    if (parts.some((p) => !(p >= 0 && p <= 255))) return null;
    const [a, b] = parts as [number, number];
    if (a === 0 || a === 127 || a >= 224 || (!allowIpv4LinkLocal && a === 169 && b === 254)) return null;
    return parts.join(".");
  }
  if (!s.includes(":") || /[%\s/\[\]]/.test(s)) return null;
  let host: string;
  try {
    host = new URL(`http://[${s}]/`).hostname;
  } catch {
    return null;
  }
  const v6 = host.slice(1, -1);
  if (v6 === "::" || v6 === "::1" || /^fe[89ab][0-9a-f]?:/i.test(v6) || /^ff/i.test(v6) || /^::ffff:/i.test(v6) || v6.includes(".")) return null;
  return v6;
}

/** A routable IPv4 or global IPv6 address, normalized; null for loopback, link-local, multicast, zones and junk. */
export function routableAddress(s: string): string | null {
  return normalizeAddress(s, false);
}

/**
 * An address a handheld can be reached at, normalized: routable IPv4, direct USB CDC-NCM IPv4
 * link-local (`169.254.0.0/16`), or global IPv6; null for anything else (loopback, IPv6 link-local,
 * multicast, zones).
 */
export function lanAddress(s: string): string | null {
  return normalizeAddress(s, true);
}

/** `lan` as a handheld sends it: the value, null for none, or undefined when it is not valid. */
export function parseLan(v: unknown): Lan | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return undefined;
  const { key, host, addresses, access } = v as Record<string, unknown>;
  if (typeof key !== "string" || !LAN_KEY.test(key)) return undefined;
  if (typeof host !== "string" || !HOST.test(host)) return undefined;
  if (typeof access !== "boolean") return undefined;
  if (!Array.isArray(addresses) || addresses.length > MAX_ADDRESSES) return undefined;
  const list: string[] = [];
  for (const a of addresses) {
    const n = typeof a === "string" ? lanAddress(a) : null;
    if (!n) return undefined;
    if (!list.includes(n)) list.push(n);
  }
  return { key, host: host.toLowerCase(), addresses: list, access };
}

/** `lan` as stored on a session row, or null when it is incomplete. */
export function storedLan(row: { lanKey: string | null; lanHost: string | null; lanAddresses: string | null; lanAccess: boolean | null }): Lan | null {
  if (!row.lanKey || !row.lanHost || row.lanAccess === null || row.lanAccess === undefined) return null;
  let addresses: unknown = [];
  try {
    addresses = JSON.parse(row.lanAddresses ?? "[]");
  } catch {
    addresses = [];
  }
  return {
    key: row.lanKey,
    host: row.lanHost,
    addresses: Array.isArray(addresses) ? addresses.filter((a): a is string => typeof a === "string") : [],
    access: Boolean(row.lanAccess),
  };
}

/**
 * The handheld's page a browser goes back to: `r` must be `http://` and the handheld's hostname,
 * `<hostname>.local` or one of its addresses, on port 80, with nothing after it. Its origin, or null.
 */
export function lanOrigin(r: string, lan: Lan): string | null {
  let url: URL;
  try {
    url = new URL(r);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" || url.username || url.password || url.port || url.search || url.hash || url.pathname !== "/") return null;
  if (!/^http:\/\/[^/?#]+\/?$/i.test(r)) return null;
  const host = url.hostname.toLowerCase();
  const names = [lan.host, `${lan.host}.local`, ...lan.addresses.map((a) => (a.includes(":") ? `[${a}]` : a))];
  return names.includes(host) ? url.origin : null;
}

/** The browser a page was opened in, as a handheld lists it among what is connected. */
export function browserName(userAgent: string | undefined | null): string {
  const ua = userAgent ?? "";
  if (/\bEdg(?:e|A|iOS)?\//.test(ua)) return "Edge";
  if (/\b(?:OPR|Opera)\//.test(ua)) return "Opera";
  if (/\b(?:Firefox|FxiOS)\//.test(ua)) return "Firefox";
  if (/\b(?:Chrome|CriOS|Chromium)\//.test(ua)) return "Chrome";
  if (/\bVersion\/[\d.]+.*\bSafari\//.test(ua) || /\bAppleWebKit\b.*\bMobile\//.test(ua)) return "Safari";
  return "Browser";
}

type Signer = { key: CryptoKey; jwk: JWK & { kid: string } };
let signerCache: { pem: string; signer: Promise<Signer> } | undefined;

/** The ticket key from `LAN_TICKET_KEY` (PKCS#8 PEM, Ed25519; a literal `\n` stands for a newline). */
function signer(pem: string): Promise<Signer> {
  if (signerCache?.pem === pem) return signerCache.signer;
  const made = (async () => {
    const key = await importPKCS8(pem.replace(/\\n/g, "\n"), "EdDSA", { extractable: true });
    const { x } = await exportJWK(key);
    if (!x) throw new Error("LAN_TICKET_KEY is not an Ed25519 key");
    const pub = { kty: "OKP", crv: "Ed25519", x };
    const kid = await calculateJwkThumbprint(pub);
    return { key, jwk: { ...pub, kid, alg: "EdDSA", use: "sig" } };
  })();
  signerCache = { pem, signer: made };
  made.catch(() => {
    if (signerCache?.signer === made) signerCache = undefined;
  });
  return made;
}

/** The public keys handhelds check tickets with (`GET /api/v1/lan/keys`). */
export async function lanKeys(pem: string): Promise<{ keys: JWK[] }> {
  return { keys: [(await signer(pem)).jwk] };
}

export type TicketClient = { kind: "desktop" | "browser"; name: string };

/** A ticket that lets `client`, signed in as `sub`, open the handheld whose key is `aud`, once. */
export async function signTicket(pem: string, t: { sub: string; aud: string; nonce: string; client: TicketClient }): Promise<string> {
  const { key, jwk } = await signer(pem);
  return new SignJWT({ nonce: t.nonce, client: t.client })
    .setProtectedHeader({ alg: "EdDSA", kid: jwk.kid, typ: "JWT" })
    .setIssuer("gizlet.io")
    .setSubject(t.sub)
    .setAudience(t.aud)
    .setIssuedAt()
    .setExpirationTime(`${TICKET_SECONDS}s`)
    .setJti(crypto.randomUUID())
    .sign(key);
}

/**
 * A short-lived offline admission ticket for a Gizlet virtual LAN Gateway (gizlet/lan).
 * Uses the same Ed25519 signing key as Wi-Fi Access (published at GET /api/v1/lan/keys) but is
 * isolated by `typ: "gizlet-gw+jwt"` and `aud: "gateway:<id>"`. Carries only user-level identity
 * (never a device ID).
 */
export async function signGatewayTicket(
  pem: string,
  t: { gatewayId: string; sub: string; handle: string; client: GatewayClientKind; rev: number },
): Promise<string> {
  const { key, jwk } = await signer(pem);
  return new SignJWT({ handle: t.handle, client: t.client, rev: t.rev })
    .setProtectedHeader({ alg: "EdDSA", kid: jwk.kid, typ: GW_TICKET_TYP })
    .setIssuer("gizlet.io")
    .setSubject(t.sub)
    .setAudience(`gateway:${t.gatewayId}`)
    .setIssuedAt()
    .setExpirationTime(`${GW_TICKET_SECONDS}s`)
    .setJti(crypto.randomUUID())
    .sign(key);
}
