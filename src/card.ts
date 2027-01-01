/**
 * Fame cards: an account's season as a collectible card, at gizlet.io/@<handle>. The page draws it in
 * the browser (public/static/app/fame-card.js); its PNGs are screenshots of the same drawing, made by
 * Cloudflare Browser Run (the BROWSER binding) from the page's capture mode and kept in R2 by the
 * version of what they show. The current season's card is drawn again at most every 10 minutes; a
 * past season's only when its version changes.
 */
import type { Env } from "./env";
import { listSeasons, seasonAt, seasonStats, type SeasonRow } from "./fame";
import { DAY_MS, parseThresholds, ringDays, TIERS } from "./fame-rules";
import { githubVerified, type HandleUser } from "./handles";
import { CARD_FRAMES, CARD_SIDES, cardImage as storedCardImage, REDRAW_MS, type CardFrame, type CardImage, type CardSide } from "./card-image";
import { renderDeviceArt } from "./device-art";
import { readCapped } from "./github";
import { pgRead, pgWrite, queryOne, toMs } from "./pg";
import { buildPublicSocials, listUserSocialLinks, type PublicSocialLink } from "./social-profiles";

/** The card's drawing: bump it when fame-card.js draws differently, so cards are drawn again. */
export const CARD_DESIGN = "2";


const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string | ArrayBuffer) => hex(await crypto.subtle.digest("SHA-256", typeof s === "string" ? new TextEncoder().encode(s) : s));

const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
/** How long a copy of a picture stands before it is read again, or a failed read is tried again. */
const AVATAR_RECHECK_MS = DAY_MS;

/**
 * The account's picture as the card draws it: copied into R2 as a 320×320 PNG named by its hash,
 * so the canvas can read it from Gizlet and the PNG never depends on another site. Read again a day
 * after it was copied, since a picture can change at the same address (GitHub's do); the last copy
 * stays while the source cannot be read. Null without one, or when it was never read.
 */
export async function cardAvatar(env: Env, userId: string, source: string | null): Promise<string | null> {
  if (!source) return null;
  const db = pgWrite(env);
  const known = await queryOne<{ object: string | null; checked_at: Date }>(
    db,
    "SELECT object, checked_at FROM fame_avatars WHERE user_id = $1 AND source = $2",
    [userId, source],
  );
  const url = (object: string) => `${env.DL_ORIGIN}/${object}`;
  if (known && Date.now() - toMs(known.checked_at) < AVATAR_RECHECK_MS) return known.object ? url(known.object) : null;
  let object: string | null = null;
  try {
    const address = new URL(source);
    if (address.protocol === "https:" || env.DEV_HOST_OVERRIDE === "1") {
      if (address.hostname === "avatars.githubusercontent.com") address.searchParams.set("s", "320");
      const res = await fetch(address.href, { headers: { "user-agent": "gizlet.io" } });
      if (res.ok) {
        const png = await renderDeviceArt(env, await readCapped(res, MAX_AVATAR_BYTES), { source: "avatar", width: 320, height: 320 });
        if (png) {
          object = `avatars/${(await sha256(png)).slice(0, 16)}.png`;
          await env.BUCKET.put(object, png, { httpMetadata: { contentType: "image/png" } });
        }
      } else {
        await res.body?.cancel();
      }
    }
  } catch (e) {
    console.error("card avatar copy failed", e);
  }
  object ??= known?.object ?? null;
  await db.query(
    `INSERT INTO fame_avatars (user_id, source, object, checked_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, source) DO UPDATE SET object = EXCLUDED.object, checked_at = EXCLUDED.checked_at`,
    [userId, source, object, new Date()],
  );
  // The picture changed: its old copy goes, unless another account has the same picture.
  if (known?.object && known.object !== object && !(await queryOne(db, "SELECT 1 FROM fame_avatars WHERE object = $1 LIMIT 1", [known.object]))) {
    await env.BUCKET.delete(known.object);
  }
  return object ? url(object) : null;
}

export type CardRole = "player" | "creator" | "player_creator";

export interface CardData {
  /** Null until the account has one: its page waits for it, and the card shows no name. */
  handle: string | null;
  name: string;
  avatar_url: string | null;
  github_login: string | null;
  verified: boolean;
  season: number;
  /** The seasons the card can show, oldest first. */
  seasons: number[];
  /** The season is still running, so the card changes. */
  current: boolean;
  fame: number;
  tier: { index: number; key: string; name: string };
  next: { key: string; name: string; minimum: number } | null;
  thresholds: number[];
  /** The season ring: one value per day, and how many of the days have passed. */
  ring: { days: number; elapsed: number; values: number[]; rolling: boolean };
  role: CardRole;
  collected: number;
  crafted_downloads: number;
  crafted_likes: number;
  /** Structured social links (GitHub OAuth + self-declared creator platforms); excluded from PNG hash. */
  socials: PublicSocialLink[];
  /** Changes whenever anything the card shows does. */
  version: string;
}

/** The account's card for a season (the current one when `seasonNumber` is null); null for a season that has not started. */
export async function cardData(env: Env, user: HandleUser, seasonNumber: number | null, now = Date.now()): Promise<CardData | null> {
  const seasons = await listSeasons(env);
  const current = seasonAt(seasons, now);
  const season: SeasonRow | undefined = seasonNumber === null ? current : seasons.find((s) => s.number === seasonNumber && s.started_at <= now);
  if (!season) return null;
  const login = user.githubLogin ?? null;
  const [stats, avatar, works, socialRows] = await Promise.all([
    seasonStats(env, season, user.id, login),
    cardAvatar(env, user.id, user.image),
    // Gizlets in its GitHub login's repositories, or hosted by the account.
    queryOne(
      pgRead(env),
      `SELECT 1 FROM gizlets WHERE visibility NOT IN ('unpublished', 'blocked')
         AND (($1::text IS NOT NULL AND lower(owner) = lower($1) AND repo LIKE 'github.com/%')
           OR repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = $2))
       LIMIT 1`,
      [login, user.id],
    ),
    listUserSocialLinks(pgRead(env), user.id),
  ]);
  const socials = buildPublicSocials(login, socialRows);
  const thresholds = parseThresholds(season.tiers);
  const ring = ringDays(season, now);
  const next = stats.tier + 1 < TIERS.length ? { ...TIERS[stats.tier + 1]!, minimum: thresholds[stats.tier + 1]! } : null;
  const player = stats.own > 0 || stats.collected > 0;
  const creator = Boolean(works) || stats.crafted > 0;
  const data: Omit<CardData, "version"> = {
    handle: user.handle,
    name: user.name,
    avatar_url: avatar,
    github_login: login,
    verified: githubVerified(user),
    season: season.number,
    seasons: seasons.filter((s) => s.started_at <= now).map((s) => s.number),
    current: season.number === current.number,
    fame: stats.fame,
    tier: { index: stats.tier, ...TIERS[stats.tier]! },
    next,
    thresholds,
    ring: { days: ring.days.length, elapsed: ring.elapsed, values: ring.days.map((d) => stats.daily[d] ?? 0), rolling: season.number === 0 },
    role: player && creator ? "player_creator" : creator ? "creator" : "player",
    collected: stats.collected,
    crafted_downloads: stats.crafted_downloads,
    crafted_likes: stats.crafted_likes,
    socials,
  };
  // The name and socials are not drawn on the card PNG; exclude them from the PNG version hash.
  const { name: _name, seasons: _seasons, current: _current, socials: _socials, ...face } = data;
  return { ...data, version: (await sha256(JSON.stringify({ design: CARD_DESIGN, ...face }))).slice(0, 12) };
}

export interface CardQuery {
  format: "html" | "png";
  side: CardSide;
  season: number | null;
  frame: CardFrame;
  version: string | null;
  capture: boolean;
}

/** The page's query, or what is wrong with it. */
export function parseCardQuery(q: Record<string, string | undefined>): CardQuery | { problem: string } {
  const format = q.format ?? "html";
  if (format !== "html" && format !== "png") return { problem: "format must be html or png" };
  const side = q.side ?? "front";
  if (!(CARD_SIDES as readonly string[]).includes(side)) return { problem: "side must be front or back" };
  const frame = q.frame ?? "card";
  if (!(frame in CARD_FRAMES)) return { problem: "frame must be card or og" };
  if (q.frame !== undefined && format !== "png" && q.capture === undefined) return { problem: "frame is for format=png" };
  let season: number | null = null;
  if (q.season !== undefined) {
    if (!/^\d{1,4}$/.test(q.season)) return { problem: "season must be a season number" };
    season = Number(q.season);
  }
  const version = q.v ?? null;
  if (version !== null && !/^[0-9a-f]{1,32}$/.test(version)) return { problem: "v must be a card version" };
  return { format, side: side as CardSide, season, frame: frame as CardFrame, version, capture: q.capture === "1" };
}

/** The page's address with a query, for links and PNGs. */
export function cardUrl(origin: string, handle: string, params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) q.set(k, String(v));
  const s = q.toString();
  return `${origin}/@${handle}${s ? `?${s}` : ""}`;
}

/** A card as the API and the page give it: what it shows, and where its page and PNGs are. */
export function cardJson(origin: string, card: CardData) {
  const at = (params: Record<string, string | number | null>) => (card.handle ? cardUrl(origin, card.handle, params) : null);
  const season = card.current ? null : card.season;
  return {
    ...card,
    page_url: at({ season }),
    png: {
      front: at({ format: "png", season, v: card.version }),
      back: at({ format: "png", side: "back", season, v: card.version }),
      og: at({ format: "png", frame: "og", season, v: card.version }),
    },
  };
}

export { CARD_FRAMES, CARD_SIDES, REDRAW_MS, type CardFrame, type CardSide };

export class RenderUnavailable extends Error {}

/**
 * A screenshot of a page at `width`×`height`, once it says it is ready (`<html data-ready>`):
 * through Cloudflare Browser Run, or on local runs the renderer at CARD_RENDERER_URL
 * (scripts/card-renderer.ts).
 */
async function screenshot(env: Env, url: string, width: number, height: number, transparent: boolean): Promise<ArrayBuffer> {
  if (env.CARD_RENDERER_URL) {
    const res = await fetch(env.CARD_RENDERER_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, width, height, transparent }) });
    if (!res.ok) throw new RenderUnavailable(`the renderer answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.arrayBuffer();
  }
  if (!env.BROWSER) throw new RenderUnavailable("no browser to draw cards with");
  const { default: puppeteer } = await import("@cloudflare/puppeteer");
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    const answer = await page.goto(url, { waitUntil: "load", timeout: 20_000 });
    // The page refuses a version it no longer shows (409): this drawing is not for that version.
    if (!answer?.ok()) throw new RenderUnavailable(`the card page answered ${answer?.status() ?? "nothing"}`);
    await page.waitForSelector("html[data-ready]", { timeout: 20_000 });
    const png = await page.screenshot({ type: "png", omitBackground: transparent, clip: { x: 0, y: 0, width, height } });
    return (png as Uint8Array).slice().buffer as ArrayBuffer;
  } finally {
    await browser.close();
  }
}

/**
 * A face of a card as a PNG (src/card-image.ts): the one drawn for this version, else, for the current
 * season within REDRAW_MS of the last drawing, that one, else a new screenshot of the page at `captureUrl`.
 */
export function cardImage(env: Env, userId: string, card: CardData, side: CardSide, frame: CardFrame, captureUrl: string, now = Date.now()): Promise<CardImage> {
  const size = CARD_FRAMES[frame];
  return storedCardImage(env, { userId, season: card.season, side, frame }, card, () => screenshot(env, captureUrl, size.width, size.height, frame === "card"), now);
}
