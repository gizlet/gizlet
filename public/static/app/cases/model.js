// The Pocket Museum panels use a 600-unit print width. Sticker rectangles are in
// the coordinate system of each shell's original texture (see museum/pack/NOTICE.txt).
import { pageOf, shell } from "../ui.js";

const cartridges = {
  gba: { height: 357, sticker: [77, 99, 446, 222] },
  gb: { height: 684, sticker: [62, 174, 476, 425] },
  nes: { height: 660, sticker: [190, 39, 368, 451] },
  fc: { height: 390, sticker: [45, 59, 510, 275] },
};

// Keep the store's URLs, including revision queries and regional art CDNs.
function imageUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value, document.baseURI);
    if (url.protocol === "https:" || (url.protocol === "http:" && url.origin === location.origin)) return url.href;
  } catch {
    // An unusable image leaves the printed pattern in place.
  }
  return null;
}

export function readModel(json, messages) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof data?.repo !== "string" || typeof data.name !== "string" || !data.name.trim()) return null;
  if (!/^(github\.com|gizlet\.io)\/[a-z\d-]+\/(?!\.\.?$)[\w.-]+$/i.test(data.repo)) return null;

  const platform = typeof data.platform === "string" ? data.platform.toLowerCase() : "";
  const type = Object.hasOwn(cartridges, platform) ? platform : "fc";
  const family = platform === "port" ? messages.port.toUpperCase()
    : platform === "portmaster" ? "PortMaster"
    : platform && platform !== "native" ? platform.toUpperCase() : "GIZLET";
  const version = typeof data.version === "string" && data.version ? `v${data.version.replace(/^v/i, "")}` : "";
  const name = data.name.trim();
  return {
    name, path: pageOf(data.repo), family, version, type,
    lines: titleLines(name),
    colorClass: shell({ repo: data.repo, color: typeof data.color === "string" ? data.color : null }),
    height: type === "gba" ? 612 : 732,
    cartridge: cartridges[type],
    icon: imageUrl(data.icon_url),
    cover: imageUrl(data.cover_url),
    shots: Array.isArray(data.screenshots) ? data.screenshots.slice(0, 3).map(imageUrl) : [],
  };
}

function span(part, ...contents) {
  const element = document.createElement("span");
  element.className = `gbx-${part}`;
  element.append(...contents);
  return element;
}

// Estimate em widths before layout, even when the boxes are in a hidden gallery.
const widthOf = (char) => /\s/.test(char) ? 0.3 : /[\x00-\x7f]/.test(char) ? 0.62 : 1;
const units = (text) => Array.from(text).reduce((sum, char) => sum + widthOf(char), 0);

function titleLines(name) {
  const parts = name.split(/[:：]/).map((part) => part.trim());
  if (parts.length === 2 && parts.every(Boolean)) return parts;
  const width = units(name);
  if (width <= 6.2) return [name];

  const chars = Array.from(name);
  let offset = 0;
  let best = Infinity;
  let split = 0;
  for (let i = 1; i < chars.length; i++) {
    offset += widthOf(chars[i - 1]);
    const penalty = /[a-z0-9]/i.test(chars[i - 1]) && /[a-z0-9]/i.test(chars[i]) ? 3 : 0;
    const score = Math.abs(width - 2 * offset) + penalty;
    if (score < best) {
      best = score;
      split = i;
    }
  }
  return [chars.slice(0, split).join("").trim(), chars.slice(split).join("").trim()];
}

function fitted(part, text, width, maxSize) {
  const line = span(part, text);
  const size = Math.min(maxSize, width / (units(text) + 0.35));
  line.style.setProperty("font-size", `${Math.max(14, Math.floor(size))}px`);
  return line;
}

function title(model, surface) {
  const two = model.lines.length === 2;
  const [width, maxSize] = {
    front: [482, two ? 73 : 89],
    back: [473, two ? 49 : 75],
    book: [395, two ? 41 : 59],
    cart: [355, two ? 30 : 42],
  }[surface];
  const plate = span(`title gbx-title-${surface}`);
  model.lines.forEach((text, i) => {
    const series = surface === "front" && two && i === 0;
    plate.append(fitted(series ? "series" : "line", text, width, series ? 48 : maxSize));
  });
  return plate;
}

function print(part, ...sources) {
  const frame = span(part);
  const urls = [...new Set(sources.filter(Boolean))];
  if (!urls.length) return frame;
  const image = document.createElement("img");
  image.alt = "";
  image.draggable = false;
  image.decoding = "async";
  image.loading = "lazy";
  image.addEventListener("error", () => {
    if (urls.length) image.src = urls.shift();
    else image.remove();
  });
  image.src = urls.shift();
  frame.append(image);
  return frame;
}

function face(part, ...contents) {
  return span(`face gbx-${part}`, ...contents);
}

function front(model) {
  // Store icons are square. A landscape cover is the second choice here.
  const label = print("label", model.icon, model.cover);
  label.append(span("seal"), title(model, "front"));
  return face("front", fitted("family", model.family, 460, model.height * 0.05), label);
}

function spine(model) {
  const name = fitted("spine-title", model.name, model.height * 0.6, 53);
  name.style.setProperty("max-width", `${model.height * 0.62}px`);
  return span("binding",
    print("mini", model.icon, model.cover),
    name,
    fitted("spine-platform", model.family, 93, 27),
    fitted("spine-version", model.version, 93, 22),
  );
}

function walls(model, part) {
  return [
    face(`left gbx-${part}`, spine(model)),
    face(`right gbx-${part}`, spine(model)),
    face(`top gbx-${part}`),
    face(`bottom gbx-${part}`),
  ];
}

function back(model) {
  const { shots, cover, icon, family, version } = model;
  return face("back",
    print("wide", shots[0], cover, icon),
    print("upper", shots[1], icon, cover),
    print("lower", shots[2], cover, icon),
    title(model, "back"), span("seal"),
    fitted("format", family, 185, 29), fitted("code", version, 190, 25),
  );
}

export const edition = (model) => [model.family, model.version].filter(Boolean).join("　/　");

function manual(model, messages) {
  return face("manual",
    span("manual-label", messages.manual),
    print("page", model.cover, model.icon),
    title(model, "book"), fitted("manual-code", edition(model), 405, 24),
  );
}

function cartridge(model) {
  const sticker = print("sticker", model.cover, model.icon);
  sticker.append(fitted("sticker-title", model.name, model.cartridge.sticker[2] - 18, 34));
  ["left", "top", "width", "height"].forEach((property, i) => {
    sticker.style.setProperty(property, `${model.cartridge.sticker[i]}px`);
  });
  const chip = span(`chip gbx-${model.type}`,
    face("chip-front", sticker),
    face("chip-back", title(model, "cart"), fitted("chip-code", edition(model), 330, 23)),
    face("chip-left"), face("chip-right"), face("chip-top"), face("chip-bottom"),
  );
  chip.style.setProperty("height", `${model.cartridge.height}px`);
  return chip;
}

// Only the viewer needs the interior, split binding, rear screenshots and cartridge.
export function makeCase(model, messages, interactive = false) {
  const body = span("body");
  if (interactive) {
    body.append(
      back(model), ...walls(model, "base"), face("tray"), span("seat", cartridge(model)),
      span("door", front(model), ...walls(model, "lid"), manual(model, messages)),
    );
  } else {
    body.append(front(model), ...walls(model, "whole"));
  }
  body.style.setProperty("height", `${model.height}px`);
  const volume = span("volume", span("shadow"), span("pivot", body));
  volume.classList.add(model.colorClass);
  volume.setAttribute("aria-hidden", "true");
  return volume;
}
