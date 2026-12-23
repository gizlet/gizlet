// Fame cards (src/card.ts): an account's season drawn as a collectible card. The page draws it
// (behaviors/card.js) and its PNGs are screenshots of the same drawing (card-capture.js), so both
// show the same card. Each face is printed on a 2D canvas, the parts cut in foil are drawn again into
// a mask, and the foil is lit from the mask: on the CPU at a fixed angle for a still card and its
// PNGs, with WebGL while the card is moved. The finish follows the tier.

/** The card's own units: 1000 × 631, a credit card's proportions. */
export const WIDTH = 1000;
export const HEIGHT = 631;
const MARGIN = 64;
const RIGHT = WIDTH - MARGIN;
const RING = { x: 752, y: 322, avatar: 84 };
const FULL = Math.PI * 2;
/** The angle a still card and its PNGs are lit from. */
export const REST = { x: 0, y: 0 };
/** The size of the foil's mask for WebGL. */
const MASK = { width: 2048, height: 1024 };

const LETTERING = {
  figure: { family: "Playfair Display", weight: 800, style: "italic", spread: -0.01, fallback: "Georgia, serif" },
  name: { family: "Comfortaa", weight: 700, style: "normal", scale: 1.02, spread: 0, fallback: "Quicksand, system-ui, sans-serif" },
  label: { family: "Schibsted Grotesk", weight: 600, spread: 0.22, fallback: "Arial, sans-serif" },
};
/** The faces the card needs before it is drawn. */
export const FONT_FACES = ['italic 800 40px "Playfair Display"', '700 40px "Comfortaa"', '600 40px "Schibsted Grotesk"'];

const MARK = {
  body: "M14 5H45L57 17V52A7 7 0 0 1 50 59H14A7 7 0 0 1 7 52V12A7 7 0 0 1 14 5Z",
  letter: "M41.6 24A12.5 12.5 0 1 0 44.5 32",
  cursor: [33, 30, 12.8, 4.4],
};
/** The tray's `g_`: a single round-ended line, like the name after it. */
const TRAY = { g: "M8.5 7a3.5 3.5 0 1 0-7 0a3.5 3.5 0 1 0 7 0M8.5 3.5v7c0 2.5-1.5 3.5-3.5 3.5H3.5", cursor: "M11.5 12h3" };

/** Each tier's finish, by tier (src/fame-rules.ts TIERS). Light finishes keep dark type. */
export const FINISHES = [
  { key: "graphite", light: false, body: ["#5a5d63", "#3e4146", "#2a2c30"], ink: "#eceef1", mid: "#a6aab2", line: "#8d919a", edge: "#26282c", rim: "rgba(255,255,255,.22)", foil: { tone: [0.85, 0.88, 0.94], spectrum: 0, intensity: 0.5, sparkle: 0 } },
  { key: "bronze", light: false, body: ["#ad835f", "#87603f", "#5c3e27"], ink: "#fcecdd", mid: "#e6c6a6", line: "#d0a783", edge: "#4b321f", rim: "rgba(255,226,196,.32)", foil: { tone: [1, 0.74, 0.52], spectrum: 0, intensity: 0.62, sparkle: 0 } },
  { key: "silver", light: true, body: ["#f4f6f7", "#cfd4d8", "#a3a9b0"], ink: "#16191d", mid: "#4b525a", line: "#6c747c", edge: "#7d848b", rim: "rgba(255,255,255,.85)", foil: { tone: [0.82, 0.9, 1], spectrum: 0.05, intensity: 0.6, sparkle: 0 } },
  { key: "gold", light: true, body: ["#f4e3b5", "#d3b06c", "#a6814a"], ink: "#2a1e0d", mid: "#5c4524", line: "#7a5f35", edge: "#8c6a37", rim: "rgba(255,246,214,.85)", foil: { tone: [1, 0.83, 0.48], spectrum: 0.12, intensity: 0.72, sparkle: 0 } },
  { key: "platinum", light: false, body: ["#7f8996", "#5b6471", "#363c47"], ink: "#f6f8fb", mid: "#cfd6df", line: "#a9b2bd", edge: "#2f353f", rim: "rgba(235,242,255,.45)", foil: { tone: [0.88, 0.93, 1], spectrum: 0.6, intensity: 0.92, sparkle: 0.18 } },
  { key: "blackgold", light: false, body: ["#2b2b2e", "#161618", "#0a0a0b"], ink: "#ead096", mid: "#a8915f", line: "#8f7849", edge: "#0b0b0c", rim: "rgba(234,208,150,.3)", foil: { tone: [1, 0.82, 0.46], spectrum: 0.85, intensity: 1, sparkle: 0.4 } },
  { key: "prism", light: false, body: ["#272a3a", "#15161f", "#0a0a10"], ink: "#f3f1ff", mid: "#b0b2ce", line: "#7e82aa", edge: "linear-gradient(90deg,#7fb0ff,#e58bff,#ffd36b,#7ff0d0,#7fb0ff)", rim: "rgba(220,220,255,.38)", foil: { tone: [0.9, 0.9, 1], spectrum: 1, intensity: 1.12, sparkle: 1 } },
];
export const TIER_NAMES = ["GRAPHITE", "BRONZE", "SILVER", "GOLD", "PLATINUM", "BLACK GOLD", "PRISM"];
/** How much Fame in a day lights each of the ring's six segments for that day. */
const DAY_LEVELS = [1, 4, 10, 25, 60, 150];
const ROLES = { player: "PLAYER", creator: "CREATOR", player_creator: "PLAYER & CREATOR" };

const format = (value) => value.toLocaleString("en-US");
const polar = (radius, angle) => [RING.x + Math.cos(angle) * radius, RING.y + Math.sin(angle) * radius];

function random(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Load the card's faces; a face that will not load is drawn in its fallback. */
export async function loadFonts(fonts = document.fonts) {
  const loads = FONT_FACES.map((face) => fonts.load(face, "GIZLET 0123456789, abcdefghijklmnopqrstuvwxyz-&").catch(() => []));
  await Promise.race([Promise.all(loads), new Promise((resolve) => setTimeout(resolve, 6000))]);
}

/** The account's picture (a same-origin PNG, or one served with CORS), or null without one or when it will not load. */
export function loadAvatar(url) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function font(role, size, extra = {}) {
  const entry = LETTERING[role];
  const scaled = size * (entry.scale || 1);
  const { spread = entry.spread || 0, ...rest } = extra;
  return { family: `"${entry.family}", ${entry.fallback}`, weight: entry.weight, style: entry.style || "normal", size: scaled, tracking: spread * scaled, ...rest };
}

function inscribe(ctx, content, left, baseline, { size, weight = 500, style = "normal", family = "sans-serif", color = null, tracking = 0, align = "left" }) {
  ctx.font = `${style} ${weight} ${size}px ${family}`;
  const chars = Array.from(content);
  const span = tracking ? chars.reduce((sum, char) => sum + ctx.measureText(char).width, 0) + tracking * (chars.length - 1) : ctx.measureText(content).width;
  if (!color) return span;
  let cursor = align === "right" ? left - span : align === "center" ? left - span / 2 : left;
  ctx.fillStyle = color;
  if (!tracking) ctx.fillText(content, cursor, baseline);
  else
    for (const char of chars) {
      ctx.fillText(char, cursor, baseline);
      cursor += ctx.measureText(char).width + tracking;
    }
  return span;
}

function mark(ctx, left, top, size, color, weight = 2.6) {
  if (!color) return;
  ctx.save();
  ctx.translate(left, top);
  ctx.scale(size / 64, size / 64);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = weight;
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D(MARK.body));
  ctx.stroke(new Path2D(MARK.letter));
  ctx.fillRect(...MARK.cursor);
  ctx.restore();
}

function surface(ctx, finish) {
  const base = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  finish.body.forEach((color, index) => base.addColorStop(index / 2, color));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const sample = random(811);
  for (let row = 0; row < HEIGHT; row += 0.5) {
    ctx.fillStyle = `rgba(${sample() > 0.5 ? "255,255,255" : "0,0,0"},${sample() * 0.035})`;
    ctx.fillRect(0, row, WIDTH, 0.5);
  }
  const bloom = ctx.createRadialGradient(WIDTH * 0.18, -HEIGHT * 0.1, 0, WIDTH * 0.18, -HEIGHT * 0.1, WIDTH * 0.9);
  bloom.addColorStop(0, "rgba(255,255,255,.14)");
  bloom.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function waves(ctx, color, alpha) {
  if (!color) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.7;
  for (let index = 0; index < 56; index++) {
    ctx.beginPath();
    for (let step = 0; step <= 200; step++) {
      const fraction = step / 200;
      const left = fraction * (WIDTH + 80) - 40;
      const top = 372 + index * 5.2 - 120 * fraction + 22 * Math.sin(fraction * 7.2 + index * 0.06) + 9 * Math.cos(fraction * 15.5 - index * 0.04);
      if (step) ctx.lineTo(left, top);
      else ctx.moveTo(left, top);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function sector(ctx, inner, outer, from, to) {
  ctx.beginPath();
  ctx.arc(RING.x, RING.y, outer, from, to);
  ctx.arc(RING.x, RING.y, inner, to, from, true);
  ctx.closePath();
}

function circle(ctx, radius, color, weight, alpha = 1) {
  if (!color) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.beginPath();
  ctx.arc(RING.x, RING.y, radius, 0, FULL);
  ctx.stroke();
  ctx.restore();
}

function spokes(ctx, count, inner, outer, color, weight, alpha = 1, major = 0, majorOuter = outer) {
  if (!color) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.beginPath();
  for (let index = 0; index < count; index++) {
    const angle = -Math.PI / 2 + (FULL * index) / count;
    const reach = major && index % major === 0 ? majorOuter : outer;
    ctx.moveTo(...polar(inner, angle));
    ctx.lineTo(...polar(reach, angle));
  }
  ctx.stroke();
  ctx.restore();
}

function arcText(ctx, content, radius, center, face, color) {
  if (!color) return;
  ctx.save();
  ctx.font = `${face.style} ${face.weight} ${face.size}px ${face.family}`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  const chars = Array.from(content);
  const widths = chars.map((char) => ctx.measureText(char).width);
  const span = widths.reduce((sum, value) => sum + value, 0) + face.tracking * (chars.length - 1);
  let cursor = center + span / 2 / radius;
  chars.forEach((char, index) => {
    const at = cursor - widths[index] / 2 / radius;
    ctx.save();
    ctx.translate(...polar(radius, at));
    ctx.rotate(at - Math.PI / 2);
    ctx.fillText(char, 0, 0);
    ctx.restore();
    cursor -= (widths[index] + face.tracking) / radius;
  });
  ctx.restore();
}

/** The season ring: a cell a day from twelve o'clock, lit by that day's Fame; the arc outside is the season so far. */
function seasonRing(ctx, card, finish, printing, tint) {
  const days = Math.max(1, card.ring.days);
  const start = -Math.PI / 2;
  const slice = FULL / days;
  const today = card.ring.elapsed;
  const lit = tint(1, finish.ink);
  const accent = tint(2, finish.ink);
  const cell = Math.min(0.32, (0.32 * 92) / days);
  if (printing) spokes(ctx, 120, 93, 96.5, finish.line, 0.7, 0.6, 10, 100);
  for (let day = 0; day < days; day++) {
    const middle = start + (day + 0.5) * slice;
    const half = slice * Math.max(cell, 0.18);
    const glow = day < today ? DAY_LEVELS.filter((step) => (card.ring.values[day] ?? 0) >= step).length : 0;
    for (let segment = 0; segment < 6; segment++) {
      let color = null;
      let alpha = 1;
      if (segment < glow) {
        color = lit;
        alpha = printing ? 0.9 : 1;
      } else if (printing && day < today) {
        color = finish.line;
        alpha = 0.22;
      } else if (printing && segment === 0) {
        color = finish.line;
        alpha = 0.16;
      }
      if (!color) continue;
      const inner = 106 + segment * 8.6;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      sector(ctx, inner, inner + 6.3, middle - half, middle + half);
      ctx.fill();
      ctx.restore();
    }
  }
  const reach = start + today * slice;
  const pointer = start + (today - 0.5) * slice;
  if (printing) {
    ctx.save();
    ctx.strokeStyle = finish.line;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(RING.x, RING.y, 163, reach, start + FULL);
    ctx.stroke();
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let day = 0; day <= days; day += 7) {
      ctx.moveTo(...polar(168, start + day * slice));
      ctx.lineTo(...polar(171.5, start + day * slice));
    }
    ctx.stroke();
    ctx.restore();
    circle(ctx, 179, finish.line, 0.6, 0.35);
  }
  if (accent && today > 0) {
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.fillStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(RING.x, RING.y, 163, start, reach);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(...polar(166.5, pointer));
    ctx.lineTo(...polar(174.5, pointer - 0.024));
    ctx.lineTo(...polar(174.5, pointer + 0.024));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const caption = card.ring.rolling ? `SEASON ${card.season}  ·  LAST ${days} DAYS` : `SEASON ${card.season}  ·  DAY ${today} / ${days}`;
  arcText(ctx, caption, 192, Math.PI / 2, font("label", 11, { spread: 0.32 }), printing ? finish.mid : null);
}

/** The portrait in full colour, set in a recessed medallion with a metallic bezel. */
function portrait(ctx, card, finish, printing, tint, avatar) {
  const radius = RING.avatar;
  const sourceWidth = avatar ? avatar.naturalWidth || avatar.width : 0;
  const sourceHeight = avatar ? avatar.naturalHeight || avatar.height : 0;
  const hasAvatar = sourceWidth > 0 && sourceHeight > 0;
  if (printing) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(RING.x, RING.y, radius, 0, FULL);
    ctx.clip();

    // Recessed medallion well behind transparent avatars or empty portraits.
    const well = ctx.createRadialGradient(RING.x - radius * 0.25, RING.y - radius * 0.25, 0, RING.x, RING.y, radius * 1.15);
    if (finish.light) {
      well.addColorStop(0, "#f7f8fa");
      well.addColorStop(1, finish.body[1]);
    } else {
      well.addColorStop(0, finish.body[1]);
      well.addColorStop(1, finish.body[2]);
    }
    ctx.fillStyle = well;
    ctx.fillRect(RING.x - radius, RING.y - radius, radius * 2, radius * 2);

    if (hasAvatar) {
      const scale = Math.max((radius * 2) / sourceWidth, (radius * 2) / sourceHeight);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(avatar, RING.x - (sourceWidth * scale) / 2, RING.y - (sourceHeight * scale) / 2, sourceWidth * scale, sourceHeight * scale);
    } else {
      ctx.save();
      ctx.globalAlpha = 0.3;
      mark(ctx, RING.x - 28, RING.y - 28, 56, finish.mid, 2.2);
      ctx.restore();
    }

    // Whisper-light top-left crystal reflection aligned with the card's bloom, keeping faces crisp.
    const glaze = ctx.createLinearGradient(RING.x - radius, RING.y - radius, RING.x + radius * 0.25, RING.y + radius * 0.25);
    glaze.addColorStop(0, "rgba(255,255,255,.08)");
    glaze.addColorStop(0.45, "rgba(255,255,255,.015)");
    glaze.addColorStop(0.7, "rgba(255,255,255,0)");
    ctx.fillStyle = glaze;
    ctx.fillRect(RING.x - radius, RING.y - radius, radius * 2, radius * 2);

    // Narrow edge depth so bright avatars still seat cleanly into the bezel.
    const seat = ctx.createRadialGradient(RING.x, RING.y, radius * 0.87, RING.x, RING.y, radius);
    seat.addColorStop(0, "rgba(0,0,0,0)");
    seat.addColorStop(1, finish.light ? "rgba(0,0,0,.14)" : "rgba(0,0,0,.2)");
    ctx.fillStyle = seat;
    ctx.fillRect(RING.x - radius, RING.y - radius, radius * 2, radius * 2);

    // Fine inner bevel specular along the glass edge.
    const innerRim = ctx.createLinearGradient(RING.x - radius, RING.y - radius, RING.x + radius, RING.y + radius);
    innerRim.addColorStop(0, "rgba(255,255,255,.42)");
    innerRim.addColorStop(0.45, "rgba(255,255,255,.05)");
    innerRim.addColorStop(1, "rgba(0,0,0,.22)");
    ctx.strokeStyle = innerRim;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(RING.x, RING.y, radius - 0.75, 0, FULL);
    ctx.stroke();
    ctx.restore();

    // Recessed groove separating the portrait from the sculpted metallic bezel.
    circle(ctx, radius + 0.8, "#000", 1.5, finish.light ? 0.14 : 0.5);

    // Sculpted metallic bezel ring echoing the outer season arc's weight.
    const bezel = ctx.createLinearGradient(RING.x - radius - 4, RING.y - radius - 4, RING.x + radius + 4, RING.y + radius + 4);
    if (finish.light) {
      bezel.addColorStop(0, "#ffffff");
      bezel.addColorStop(0.48, finish.mid);
      bezel.addColorStop(1, finish.ink);
    } else {
      bezel.addColorStop(0, finish.ink);
      bezel.addColorStop(0.5, finish.mid);
      bezel.addColorStop(1, finish.ink);
    }
    circle(ctx, radius + 3.1, bezel, 2.4, finish.light ? 0.82 : 0.9);

    // Fine outer hairline stepping into the ring's compass ticks.
    circle(ctx, radius + 6.4, finish.line, 0.7, 0.52);
  } else {
    // Keep background foil waves out of the portrait medallion.
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(RING.x, RING.y, radius + 1.4, 0, FULL);
    ctx.fill();
    ctx.restore();

    if (!hasAvatar && card.tier.index >= 4) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      mark(ctx, RING.x - 28, RING.y - 28, 56, "#fff", 2.2);
      ctx.restore();
    }

    // High tiers get a whisper of prismatic refraction strictly along the crystal rim.
    if (card.tier.index >= 4) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(RING.x, RING.y, radius, 0, FULL);
      ctx.clip();
      const prismEdge = ctx.createRadialGradient(RING.x, RING.y, radius * 0.78, RING.x, RING.y, radius);
      prismEdge.addColorStop(0, "rgba(255,255,255,0)");
      prismEdge.addColorStop(0.7, "rgba(255,255,255,.05)");
      prismEdge.addColorStop(1, `rgba(255,255,255,${card.tier.index >= 6 ? 0.28 : 0.18})`);
      ctx.fillStyle = prismEdge;
      ctx.fillRect(RING.x - radius, RING.y - radius, radius * 2, radius * 2);
      ctx.restore();
    }

    // Foil-cut primary bezel ring (and fine outer collar on top tiers).
    circle(ctx, radius + 3.1, tint(1, finish.ink), 2.4, 1);
    circle(ctx, radius + 6.4, tint(5, finish.ink), 0.7, 0.65);
  }
}

/** The `g_` before the name, as wide as it draws. */
function traySymbol(ctx, left, baseline, xHeight, color) {
  const scale = (xHeight * 0.86) / 7;
  if (color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.translate(left - 0.7 * scale, baseline - 10.5 * scale);
    ctx.scale(scale, scale);
    ctx.lineWidth = 1.6;
    ctx.stroke(new Path2D(TRAY.g));
    ctx.stroke(new Path2D(TRAY.cursor));
    ctx.restore();
  }
  return 14.6 * scale + xHeight * 0.55;
}

function fit(ctx, content, role, size, limit, extra = {}) {
  let face;
  do {
    face = font(role, size, extra);
    size -= 2;
  } while (inscribe(ctx, content, 0, 0, { ...face, color: null }) > limit && size > 8);
  return face;
}

function ascentOf(ctx, content, face) {
  inscribe(ctx, content, 0, 0, { ...face, color: null });
  return ctx.measureText(content).actualBoundingBoxAscent;
}

function fameNumber(ctx, card, left, baseline, finish, printing) {
  const label = format(card.fame);
  let size = 264;
  let face;
  let ascent;
  for (;;) {
    face = font("figure", size);
    ascent = ascentOf(ctx, label, face);
    if ((inscribe(ctx, label, 0, 0, { ...face, color: null }) <= 470 && ascent <= 180) || size <= 80) break;
    size -= 4;
  }
  const bounds = { top: baseline - ascent, bottom: baseline + ctx.measureText(label).actualBoundingBoxDescent };
  if (!printing) {
    if (card.tier.index >= 4) inscribe(ctx, label, left, baseline, { ...face, color: "#fff" });
    return bounds;
  }
  ctx.save();
  ctx.globalAlpha = finish.light ? 0.28 : 0.6;
  inscribe(ctx, label, left + 2, baseline + 3, { ...face, color: "#000" });
  ctx.globalAlpha = finish.light ? 0.9 : 0.16;
  inscribe(ctx, label, left - 1, baseline - 1.5, { ...face, color: "#fff" });
  ctx.restore();
  const fill = ctx.createLinearGradient(0, baseline - ascent, 0, baseline);
  fill.addColorStop(0, finish.ink);
  fill.addColorStop(0.6, finish.mid);
  fill.addColorStop(1, finish.ink);
  inscribe(ctx, label, left, baseline, { ...face, color: fill });
  return bounds;
}

function pips(ctx, card, edge, top, filled, empty) {
  FINISHES.forEach((_, index) => {
    const color = index <= card.tier.index ? filled : empty;
    if (!color) return;
    ctx.save();
    ctx.globalAlpha = index <= card.tier.index ? 1 : 0.45;
    ctx.fillStyle = color;
    ctx.fillRect(edge - (FINISHES.length - index) * 24 + 6, top, 18, 3);
    ctx.restore();
  });
}

function header(ctx, finish, tint) {
  mark(ctx, MARGIN, 48, 44, tint(0, finish.ink, true));
  inscribe(ctx, "GIZLET", MARGIN + 62, 83, font("label", 24, { spread: 0.3, color: tint(2, finish.ink, true) }));
}

/** A check in a circle, then the words, right-aligned at `right`. */
function verifiedMark(ctx, right, baseline, color) {
  if (!color) return;
  const face = font("label", 15, { align: "right", color });
  const span = inscribe(ctx, "GITHUB VERIFIED", right, baseline, face);
  const cx = right - span - 16;
  const cy = baseline - 5.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, FULL);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 3.6, cy + 0.2);
  ctx.lineTo(cx - 0.9, cy + 2.9);
  ctx.lineTo(cx + 3.8, cy - 2.6);
  ctx.stroke();
  ctx.restore();
}

function tintFor(card, finish, printing) {
  return (minimum, color, textual = false) => (printing ? color : card.tier.index >= minimum && !(textual && finish.light) ? "#fff" : null);
}

function drawFront(ctx, card, assets, printing) {
  const finish = FINISHES[card.tier.index];
  const tint = tintFor(card, finish, printing);
  const quiet = printing ? finish.mid : null;
  if (printing) surface(ctx, finish);
  waves(ctx, tint(6, finish.line), printing ? 0.08 : 0.45);
  seasonRing(ctx, card, finish, printing, tint);
  portrait(ctx, card, finish, printing, tint, assets.avatar);
  header(ctx, finish, tint);
  const tierName = TIER_NAMES[card.tier.index];
  inscribe(ctx, tierName, RIGHT, 83, { ...fit(ctx, tierName, "figure", 34, 300, { spread: 0.06 }), align: "right", color: tint(2, finish.ink, true) });
  pips(ctx, card, RIGHT, 98, tint(2, finish.ink, true), printing ? finish.line : null);
  const figure = fameNumber(ctx, card, MARGIN - 4, 430, finish, printing);
  inscribe(ctx, `FAME  ·  SEASON ${card.season}`, MARGIN, figure.top - 30, font("label", 15, { spread: 0.32, color: quiet }));
  const name = card.handle ?? "";
  let size = 50;
  let face;
  let baseline;
  let xHeight;
  let symbolWidth;
  for (;;) {
    face = font("name", size);
    const nameWidth = inscribe(ctx, name, 0, 0, { ...face, color: null });
    const metrics = ctx.measureText(name || "x");
    xHeight = ctx.measureText("x").actualBoundingBoxAscent;
    symbolWidth = traySymbol(ctx, 0, 0, xHeight, null);
    baseline = Math.min(536, 552 - Math.max(metrics.actualBoundingBoxDescent, xHeight * 0.62));
    const top = baseline - Math.max(metrics.actualBoundingBoxAscent, xHeight * 1.3);
    if ((symbolWidth + nameWidth <= 460 && top >= figure.bottom + 10) || size <= 24) break;
    size -= 2;
  }
  traySymbol(ctx, MARGIN, baseline, xHeight, tint(2, finish.mid, true));
  if (name) inscribe(ctx, name, MARGIN + symbolWidth, baseline, { ...face, color: tint(5, finish.ink, true) });
  inscribe(ctx, ROLES[card.role] ?? ROLES.player, MARGIN, 584, font("label", 15, { color: quiet }));
  if (card.verified) verifiedMark(ctx, RIGHT, 584, quiet);
}

function drawBack(ctx, card, assets, printing) {
  const finish = FINISHES[card.tier.index];
  const tint = tintFor(card, finish, printing);
  const quiet = printing ? finish.mid : null;
  if (printing) surface(ctx, finish);
  waves(ctx, tint(6, finish.line), printing ? 0.07 : 0.45);
  header(ctx, finish, tint);
  inscribe(ctx, `SEASON ${card.season}`, RIGHT, 81, font("label", 15, { align: "right", color: quiet }));
  const divider = 372;
  const crafted = 412;
  const half = (RIGHT - crafted) / 2;
  const baseline = 362;
  const figures = [
    { total: card.collected, left: MARGIN, limit: divider - MARGIN - 40 },
    { total: card.crafted_downloads, left: crafted, limit: half - 40, caption: "DOWNLOADS" },
    { total: card.crafted_likes, left: crafted + half, limit: half - 40, caption: "LIKES" },
  ];
  let size = 124;
  let face;
  let ascent;
  for (;;) {
    face = font("figure", size);
    ascent = Math.max(...figures.map(({ total }) => ascentOf(ctx, format(total), face)));
    if ((figures.every(({ total, limit }) => inscribe(ctx, format(total), 0, 0, { ...face, color: null }) <= limit) && ascent <= 110) || size <= 40) break;
    size -= 4;
  }
  const heading = baseline - ascent - 32;
  inscribe(ctx, "GAMES COLLECTED", MARGIN, heading, font("label", 15, { color: quiet }));
  inscribe(ctx, "GAMES CRAFTED", crafted, heading, font("label", 15, { color: quiet }));
  for (const { total, left, caption } of figures) {
    inscribe(ctx, format(total), left - 3, baseline, { ...face, color: tint(4, finish.ink, true) });
    if (caption) inscribe(ctx, caption, left, baseline + 38, font("label", 13, { color: quiet }));
  }
  if (printing) {
    ctx.save();
    ctx.fillStyle = finish.line;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(divider, heading - 16, 1, baseline + 60 - heading);
    ctx.restore();
  }
  const next = card.next;
  const floor = card.thresholds[card.tier.index] ?? 0;
  const share = next ? Math.max(0, Math.min(1, (card.fame - floor) / (next.minimum - floor))) : 1;
  const track = 470;
  if (printing) {
    ctx.save();
    ctx.fillStyle = finish.line;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(MARGIN, track - 0.5, RIGHT - MARGIN, 1);
    ctx.restore();
  }
  const reached = tint(2, finish.ink, true);
  if (reached && share > 0) {
    ctx.save();
    ctx.fillStyle = reached;
    ctx.fillRect(MARGIN, track - 2, (RIGHT - MARGIN) * share, 4);
    ctx.restore();
  }
  const tierName = TIER_NAMES[card.tier.index];
  inscribe(ctx, tierName, MARGIN, 526, { ...fit(ctx, tierName, "figure", 30, 400, { spread: 0.06 }), color: tint(2, finish.ink, true) });
  inscribe(ctx, next ? `${format(next.minimum - card.fame)} TO ${TIER_NAMES[card.tier.index + 1]}` : "TOP TIER", RIGHT, 524, font("label", 15, { align: "right", color: quiet }));
}

/** The faces, and where each one's foil grooves turn around. */
export const FACES = {
  front: { draw: drawFront, center: [RING.x / WIDTH, RING.y / HEIGHT] },
  back: { draw: drawBack, center: [0.5, 0.5] },
};

/** A face as printed, at `width` × `height` pixels. */
export function printFace(side, card, assets, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
  FACES[side].draw(ctx, card, assets, true);
  return canvas;
}

/** The parts of a face cut in foil, white on transparent, at `width` × `height` pixels. */
export function maskFace(side, card, assets, width = MASK.width, height = MASK.height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
  FACES[side].draw(ctx, card, assets, false);
  return canvas;
}

// The foil's light, the same in both versions: a diffraction foil whose grooves circle the face's
// center, lit from a direction that leans with the card.
const RATIO = HEIGHT / WIDTH;
const fract = (x) => x - Math.floor(x);
const glitter = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);

/** Light a mask on the CPU: the foil layer, to be screened over the print. */
export function foilCpu(mask, card, side, lean = REST) {
  const width = mask.width;
  const height = mask.height;
  const { tone, spectrum, intensity, sparkle } = FINISHES[card.tier.index].foil;
  const [cx, cy] = FACES[side].center;
  const cover = mask.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, width, height).data;
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d");
  const image = ctx.createImageData(width, height);
  const pixels = image.data;
  const lx = -0.3 + lean.x * 0.85;
  const ly = 0.38 + lean.y * 0.85;
  const lightAngle = Math.atan2(ly, lx);
  const cells = [220, 220 * RATIO];
  for (let py = 0; py < height; py++) {
    const v = (py + 0.5) / height;
    for (let px = 0; px < width; px++) {
      const i = (py * width + px) * 4;
      const alpha = cover[i + 3] / 255;
      if (alpha === 0) {
        pixels[i + 3] = 255;
        continue;
      }
      const u = (px + 0.5) / width;
      const ox = u - cx;
      const oy = (v - cy) * RATIO;
      const distance = Math.hypot(ox, oy);
      const gx = ox / Math.max(distance, 0.0001);
      const gy = oy / Math.max(distance, 0.0001);
      const wave = (gx * lx + gy * ly) * 1.35 + distance * 2.4 + (u * 0.45 + v * 0.3);
      const sweep = Math.exp(-(((u * 0.82 + v * 0.5 - 0.66 - lean.x * 0.6 + lean.y * 0.42) * 3) ** 2));
      const grain = 0.5 + 0.5 * Math.cos(2 * (Math.atan2(gy, gx) - lightAngle));
      const lit = (0.2 + 0.5 * sweep + 0.3 * grain * grain) * intensity;
      const seed = glitter(Math.floor(u * cells[0]), Math.floor(v * cells[1]));
      const twinkle = seed >= 0.982 ? Math.max(0, Math.sin(seed * 91 + lean.x * 7 - lean.y * 5)) ** 24 : 0;
      for (let channel = 0; channel < 3; channel++) {
        const rainbow = (0.5 + 0.5 * Math.cos(FULL * (wave + channel * 0.33 + (channel === 2 ? 0.01 : 0)))) ** 1.25;
        const plain = tone[channel] * (0.6 + 0.55 * sweep);
        const bright = rainbow * (0.75 + 0.4 * sweep);
        const color = (plain + (bright - plain) * spectrum) * lit + sparkle * twinkle * 1.6;
        pixels[i + channel] = Math.max(0, Math.min(255, color * alpha * 255));
      }
      pixels[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

const VERTEX = `
attribute vec2 position;
varying vec2 uv;
void main(){ uv=vec2(position.x*.5+.5,.5-position.y*.5); gl_Position=vec4(position,0.,1.); }`;
const FRAGMENT = `
precision highp float;
varying vec2 uv;
uniform sampler2D mask;
uniform vec2 lean;
uniform vec2 center;
uniform float ratio;
uniform float spectrum;
uniform float intensity;
uniform float sparkle;
uniform vec3 tone;
const float tau=6.2831853;
float glitter(vec2 cell){ return fract(sin(cell.x*127.1+cell.y*311.7)*43758.5453); }
void main(){
  float cover=texture2D(mask,uv).a;
  vec2 offset=(uv-center)*vec2(1.,ratio);
  float distance=length(offset);
  vec2 groove=offset/max(distance,.0001);
  vec2 light=vec2(-.3,.38)+lean*.85;
  float wave=dot(groove,light)*1.35+distance*2.4+dot(uv,vec2(.45,.3));
  vec3 rainbow=pow(.5+.5*cos(tau*(wave+vec3(0.,.33,.67))),vec3(1.25));
  float sweep=exp(-pow((uv.x*.82+uv.y*.5-.66-lean.x*.6+lean.y*.42)*3.,2.));
  float grain=.5+.5*cos(2.*(atan(groove.y,groove.x)-atan(light.y,light.x)));
  float lit=(.2+.5*sweep+.3*grain*grain)*intensity;
  vec3 color=mix(tone*(.6+.55*sweep),rainbow*(.75+.4*sweep),spectrum)*lit;
  float seed=glitter(floor(uv*vec2(220.,220.*ratio)));
  float twinkle=step(.982,seed)*pow(max(0.,sin(seed*91.+lean.x*7.-lean.y*5.)),24.);
  gl_FragColor=vec4((color+sparkle*twinkle*1.6)*cover,1.);
}`;

/** Light a mask with WebGL into `canvas`, as the card moves; null where WebGL is missing. */
export function foilGl(canvas) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, premultipliedAlpha: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const slots = Object.fromEntries(["lean", "center", "ratio", "spectrum", "intensity", "sparkle", "tone"].map((name) => [name, gl.getUniformLocation(program, name)]));
  return {
    load(mask) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    draw(card, side, lean) {
      const density = Math.min(devicePixelRatio, 2);
      const width = Math.max(2, Math.round(canvas.clientWidth * density));
      const height = Math.max(2, Math.round(canvas.clientHeight * density));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      const { tone, spectrum, intensity, sparkle } = FINISHES[card.tier.index].foil;
      gl.uniform2f(slots.lean, lean.x, lean.y);
      gl.uniform2f(slots.center, ...FACES[side].center);
      gl.uniform1f(slots.ratio, RATIO);
      gl.uniform1f(slots.spectrum, spectrum);
      gl.uniform1f(slots.intensity, intensity);
      gl.uniform1f(slots.sparkle, sparkle);
      gl.uniform3f(slots.tone, ...tone);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** The card's corner radius at a width, as the page rounds it (3.7% of the width). */
export const cornerRadius = (width) => width * 0.037;

/**
 * A face lit at rest as one image, `width` × `height`, its corners rounded and transparent: what the
 * page shows while the card is still, and what its PNGs are.
 */
export function stillFace(side, card, assets, width, height) {
  const print = printFace(side, card, assets, width, height);
  const foil = foilCpu(maskFace(side, card, assets, width, height), card, side, REST);
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d");
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, cornerRadius(width));
  ctx.clip();
  ctx.drawImage(print, 0, 0);
  ctx.globalCompositeOperation = "screen";
  ctx.drawImage(foil, 0, 0);
  return out;
}

/** What a screen reader says of the card. */
export function describe(card) {
  return `${card.handle ? `@${card.handle}` : ""} · ${TIER_NAMES[card.tier.index]} · ${format(card.fame)} Fame · Season ${card.season}`;
}
