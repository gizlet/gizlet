/**
 * Fame cards' PNGs, kept in R2 by the version of what they show (src/card.ts makes the version and the
 * drawing). A face is drawn again when its version changes, but the current season's at most every
 * REDRAW_MS: within that, the last drawing is answered. A past season's changes only with its version.
 */

export const CARD_SIDES = ["front", "back"] as const;
export type CardSide = (typeof CARD_SIDES)[number];
/** `card` is the card alone on a transparent ground; `og` is the card on a dark ground for link previews. */
export const CARD_FRAMES = { card: { width: 2000, height: 1262 }, og: { width: 1200, height: 630 } } as const;
export type CardFrame = keyof typeof CARD_FRAMES;

/** How long the current season's card is shown as it was drawn before it is drawn again. */
export const REDRAW_MS = 10 * 60 * 1000;

/** How long a request waits for another one's first drawing of a face before it gives up. */
export const WAIT_MS = 15_000;

/** Another request is drawing this face for the first time, and did not finish while this one waited. */
export class CardBusy extends Error {}

/** What of the Worker's environment the cache uses. */
export interface CardEnv {
  DB: D1Database;
  BUCKET: R2Bucket;
}

/** Which face of which card. */
export interface CardFace {
  userId: string;
  season: number;
  side: CardSide;
  frame: CardFrame;
}

/** What of a card decides whether it is drawn again. */
export interface CardVersion {
  version: string;
  /** The season is still running. */
  current: boolean;
}

interface CardRow {
  version: string | null;
  object: string | null;
  rendered_at: number | null;
  rendering_at: number | null;
}

export interface CardImage {
  body: ReadableStream;
  /** The version it shows, which may be older than the card's for up to REDRAW_MS. */
  version: string;
  etag: string;
}

/**
 * A face of a card as a PNG: the one drawn for this version, else, for the current season within
 * REDRAW_MS of the last drawing, that one, else a new drawing of the page at `captureUrl`. One request
 * at a time draws a face; the others answer the last drawing, or wait up to `wait` ms for the first.
 */
export async function cardImage(env: CardEnv, face: CardFace, card: CardVersion, draw: () => Promise<ArrayBuffer>, now = Date.now(), wait = WAIT_MS): Promise<CardImage> {
  const { userId, side, frame } = face;
  const where = [userId, face.season, side, frame] as const;
  const row = await env.DB.prepare("SELECT version, object, rendered_at, rendering_at FROM fame_cards WHERE user_id = ? AND season = ? AND side = ? AND frame = ?").bind(...where).first<CardRow>();
  const stored = async (r: CardRow | null) => {
    if (!r?.object || !r.version) return null;
    const obj = await env.BUCKET.get(r.object);
    return obj ? { body: obj.body, version: r.version, etag: `"${r.version}-${r.rendered_at}"` } : null;
  };
  if (row?.version === card.version) {
    const hit = await stored(row);
    if (hit) return hit;
  }
  if (card.current && row?.rendered_at && now - row.rendered_at < REDRAW_MS) {
    const recent = await stored(row);
    if (recent) return recent;
  }
  // One drawing at a time per face: another request meanwhile gets the last one, if there is one.
  const lease = await env.DB.prepare(
    `INSERT INTO fame_cards (user_id, season, side, frame, rendering_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (user_id, season, side, frame) DO UPDATE SET rendering_at = excluded.rendering_at
       WHERE fame_cards.rendering_at IS NULL OR fame_cards.rendering_at < ?6
     RETURNING 1 AS ok`,
  )
    .bind(...where, now, now - 60_000)
    .first<{ ok: number }>();
  if (!lease) {
    const last = await stored(row);
    if (last) return last;
    // The face's first drawing is under way: answer it once it is there rather than draw it again.
    const select = env.DB.prepare("SELECT version, object, rendered_at, rendering_at FROM fame_cards WHERE user_id = ? AND season = ? AND side = ? AND frame = ?").bind(...where);
    for (const until = Date.now() + wait; Date.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(500, wait)));
      const drawn = await stored(await select.first<CardRow>());
      if (drawn) return drawn;
    }
    throw new CardBusy("the card is being drawn");
  }
  try {
    const png = await draw();
    const object = `cards/${userId}/s${face.season}/${side}-${frame}-${card.version}.png`;
    await env.BUCKET.put(object, png, { httpMetadata: { contentType: "image/png" } });
    await env.DB.prepare("UPDATE fame_cards SET version = ?, object = ?, rendered_at = ?, rendering_at = NULL WHERE user_id = ? AND season = ? AND side = ? AND frame = ?")
      .bind(card.version, object, now, ...where)
      .run();
    if (row?.object && row.object !== object) await env.BUCKET.delete(row.object);
    return { body: new Response(png).body!, version: card.version, etag: `"${card.version}-${now}"` };
  } catch (e) {
    await env.DB.prepare("UPDATE fame_cards SET rendering_at = NULL WHERE user_id = ? AND season = ? AND side = ? AND frame = ?").bind(...where).run();
    const last = await stored(row);
    if (last) return last;
    throw e;
  }
}
