/**
 * Database-backed runtime platform catalog (`platforms` table, migration 0036).
 *
 * Production workers cache the platform list in memory for 30s (`DEV_HOST_OVERRIDE=1` bypasses the
 * cache so local tests see DB edits immediately). If the table is empty or unreachable in a minimal
 * unit harness, callers fall back to `DEFAULT_PLATFORMS`.
 */
import type { Env } from "./env.ts";
import { asJson, pgRead, queryAll } from "./pg.ts";
import { platformAlias } from "./schema.ts";

export interface PlatformRecord {
  id: string;
  name: string;
  names: Record<string, string>;
  color: string;
  aliases: string[];
  folder_hints: string[];
  sort_order: number;
  enabled: boolean;
  system: boolean;
}

export const PLATFORM_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export const DEFAULT_PLATFORMS: readonly PlatformRecord[] = [
  { id: "native", name: "Native", names: { en: "Native", "zh-CN": "原生", "zh-TW": "原生", ja: "ネイティブ" }, color: "#16a2a0", aliases: [], folder_hints: [], sort_order: 10, enabled: true, system: true },
  { id: "port", name: "Port", names: { en: "Port", "zh-CN": "移植", "zh-TW": "移植", ja: "移植" }, color: "#8b5294", aliases: ["ports"], folder_hints: [], sort_order: 20, enabled: true, system: true },
  { id: "portmaster", name: "PortMaster", names: {}, color: "#6e6e6e", aliases: [], folder_hints: [], sort_order: 30, enabled: false, system: false },
  { id: "nes", name: "NES", names: {}, color: "#d9484d", aliases: ["fc", "famicom", "红白机", "紅白機"], folder_hints: ["nes", "fc", "famicom"], sort_order: 40, enabled: true, system: false },
  { id: "snes", name: "SNES", names: {}, color: "#5b5fe0", aliases: ["sfc", "超任"], folder_hints: ["snes", "sfc", "super"], sort_order: 50, enabled: true, system: false },
  { id: "gb", name: "GB", names: {}, color: "#5f8f2b", aliases: ["gbc", "gameboy", "gameboycolor"], folder_hints: ["/gb/", "gbc", "gameboy"], sort_order: 60, enabled: true, system: false },
  { id: "gba", name: "GBA", names: {}, color: "#4b42c9", aliases: ["gameboyadvance"], folder_hints: ["gba"], sort_order: 70, enabled: true, system: false },
  { id: "pce", name: "PCE", names: {}, color: "#d63b72", aliases: ["pcengine", "pc-engine"], folder_hints: ["pce", "pcengine", "tg16"], sort_order: 80, enabled: true, system: false },
  { id: "wswan", name: "WSwan", names: {}, color: "#1ca3d8", aliases: ["wonderswan", "wsc", "wonderswancolor"], folder_hints: ["wswan", "wonderswan", "/ws/"], sort_order: 90, enabled: true, system: false },
  { id: "psp", name: "PSP", names: {}, color: "#2a66c9", aliases: ["playstationportable"], folder_hints: ["psp"], sort_order: 100, enabled: true, system: false },
  { id: "dc", name: "DC", names: {}, color: "#e86f1c", aliases: ["dreamcast"], folder_hints: ["dc", "dreamcast"], sort_order: 110, enabled: true, system: false },
  { id: "naomi", name: "NAOMI", names: {}, color: "#4a628a", aliases: ["naomi2"], folder_hints: ["naomi"], sort_order: 120, enabled: true, system: false },
  { id: "atomiswave", name: "Atomiswave", names: {}, color: "#e09a14", aliases: [], folder_hints: ["atomiswave"], sort_order: 130, enabled: true, system: false },
  { id: "fbneo", name: "FBNeo", names: {}, color: "#d9534f", aliases: ["cps1", "cps2", "cps3", "arcade", "varcade", "fba", "fbalpha", "finalburn", "finalburnneo"], folder_hints: ["fbneo", "fba", "fbalpha", "finalburn", "/cps/", "cps1", "cps2", "cps3", "arcade"], sort_order: 140, enabled: true, system: false },
  { id: "neogeo", name: "Neo Geo", names: {}, color: "#c89b2b", aliases: ["neo-geo", "neogeoaes", "neogeomvs"], folder_hints: ["neogeo", "neo-geo", "neogeomvs", "neogeoaes", "arcade", "fbneo", "fba"], sort_order: 150, enabled: true, system: false },
  { id: "mame", name: "MAME", names: {}, color: "#2b85c9", aliases: ["mame2003", "mame2003plus", "mame2003-plus"], folder_hints: ["mame", "arcade"], sort_order: 160, enabled: true, system: false },
  { id: "md", name: "MD", names: {}, color: "#2f5ec4", aliases: ["megadrive", "mega-drive", "genesis", "sega-genesis", "gen"], folder_hints: ["/md/", "megadrive", "mega-drive", "genesis", "/gen/", "/smd/"], sort_order: 170, enabled: true, system: false },
  { id: "sms", name: "SMS", names: {}, color: "#c43c3c", aliases: ["mastersystem", "master-system"], folder_hints: ["sms", "mastersystem", "master-system"], sort_order: 180, enabled: true, system: false },
  { id: "gg", name: "GG", names: {}, color: "#3b72b8", aliases: ["gamegear", "game-gear"], folder_hints: ["/gg/", "gamegear", "game-gear"], sort_order: 190, enabled: true, system: false },
  { id: "sega32x", name: "32X", names: {}, color: "#a8385c", aliases: ["32x", "sega-32x"], folder_hints: ["sega32x", "32x", "sega-32x"], sort_order: 200, enabled: true, system: false },
  { id: "segacd", name: "Sega CD", names: {}, color: "#3668a8", aliases: ["megacd", "mega-cd", "sega-cd"], folder_hints: ["segacd", "sega-cd", "megacd", "mega-cd", "/scd/"], sort_order: 210, enabled: true, system: false },
  { id: "saturn", name: "Saturn", names: {}, color: "#5c6f9c", aliases: ["segasaturn", "sega-saturn"], folder_hints: ["saturn"], sort_order: 220, enabled: true, system: false },
  { id: "psx", name: "PSX", names: {}, color: "#4568c7", aliases: ["ps1", "ps", "psone", "playstation"], folder_hints: ["psx", "ps1", "psone", "playstation"], sort_order: 230, enabled: true, system: false },
  { id: "n64", name: "N64", names: {}, color: "#2b9158", aliases: ["nintendo64", "nintendo-64"], folder_hints: ["n64", "nintendo64", "nintendo-64"], sort_order: 240, enabled: true, system: false },
  { id: "nds", name: "NDS", names: {}, color: "#6b7c93", aliases: ["ds", "nintendods", "nintendo-ds"], folder_hints: ["nds", "/ds/", "nintendods", "nintendo-ds"], sort_order: 250, enabled: true, system: false },
  { id: "atari2600", name: "Atari 2600", names: {}, color: "#c76d2b", aliases: ["atari-2600", "a2600", "2600"], folder_hints: ["atari2600", "atari-2600", "a2600", "2600"], sort_order: 260, enabled: true, system: false },
  { id: "lynx", name: "Lynx", names: {}, color: "#c25438", aliases: ["atarilynx", "atari-lynx"], folder_hints: ["lynx", "atarilynx", "atari-lynx"], sort_order: 270, enabled: true, system: false },
  { id: "ngp", name: "NGP", names: {}, color: "#2e88a6", aliases: ["ngpc", "neogeopocket", "neogeo-pocket"], folder_hints: ["ngp", "ngpc", "neogeopocket", "neogeo-pocket"], sort_order: 280, enabled: true, system: false },
  { id: "msx", name: "MSX", names: {}, color: "#4c78a8", aliases: ["msx1", "msx2", "msx2+"], folder_hints: ["msx"], sort_order: 290, enabled: true, system: false },
  { id: "vb", name: "VB", names: {}, color: "#c92a35", aliases: ["virtualboy", "virtual-boy"], folder_hints: ["/vb/", "virtualboy", "virtual-boy"], sort_order: 300, enabled: true, system: false },
  { id: "gw", name: "G&W", names: {}, color: "#9c7a3c", aliases: ["gameandwatch", "game-and-watch", "gamewatch"], folder_hints: ["/gw/", "gameandwatch", "game-and-watch", "gamewatch"], sort_order: 310, enabled: true, system: false },
  { id: "pico8", name: "PICO-8", names: {}, color: "#d9387a", aliases: ["pico-8"], folder_hints: ["pico8", "pico-8", "/pico/"], sort_order: 320, enabled: true, system: false },
  { id: "dos", name: "DOS", names: {}, color: "#526e8c", aliases: ["dosbox", "msdos", "ms-dos"], folder_hints: ["/dos/", "dosbox", "msdos", "ms-dos", "/pc/"], sort_order: 330, enabled: true, system: false },
  { id: "j2me", name: "J2ME", names: {}, color: "#d46a28", aliases: ["java", "java2me", "freej2me"], folder_hints: ["j2me", "java2me", "freej2me", "/java/"], sort_order: 340, enabled: true, system: false },
  { id: "openbor", name: "OpenBOR", names: {}, color: "#8c4ab8", aliases: ["open-bor"], folder_hints: ["openbor", "open-bor", "/bor/"], sort_order: 350, enabled: true, system: false },
  { id: "easyrpg", name: "EasyRPG", names: {}, color: "#36966b", aliases: ["easy-rpg", "rpgmaker", "rpg2000", "rpg2003"], folder_hints: ["easyrpg", "easy-rpg", "rpgmaker", "rpg2000", "rpg2003"], sort_order: 360, enabled: true, system: false },
];

const CACHE_TTL_MS = 30_000;
let cached: { at: number; rows: PlatformRecord[] } | null = null;

export function clearPlatformCache(): void {
  cached = null;
}

function normalizePlatformRow(raw: Record<string, unknown>): PlatformRecord {
  const namesRaw = asJson<Record<string, unknown>>(raw.names, {});
  const names: Record<string, string> = {};
  for (const [k, v] of Object.entries(namesRaw)) {
    if (typeof v === "string" && v.trim()) names[k] = v;
  }
  const toStrings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  return {
    id: String(raw.id),
    name: String(raw.name),
    names,
    color: String(raw.color),
    aliases: toStrings(raw.aliases),
    folder_hints: toStrings(raw.folder_hints),
    sort_order: Number(raw.sort_order ?? 100),
    enabled: Boolean(raw.enabled),
    system: Boolean(raw.system),
  };
}

/** Load all platform rows ordered by `(sort_order, id)`, using a 30s isolate cache in production. */
export async function listPlatforms(
  env: Env,
  opts: { includeDisabled?: boolean } = {},
): Promise<PlatformRecord[]> {
  const useCache = env.DEV_HOST_OVERRIDE !== "1";
  let rows: PlatformRecord[];
  if (useCache && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    rows = cached.rows;
  } else {
    const raw = await queryAll<Record<string, unknown>>(
      pgRead(env),
      `SELECT id, name, names, color, aliases, folder_hints, sort_order, enabled, system
         FROM platforms
        ORDER BY sort_order ASC, id ASC`,
    );
    rows = raw.length ? raw.map(normalizePlatformRow) : [...DEFAULT_PLATFORMS];
    if (useCache) cached = { at: Date.now(), rows };
  }
  return opts.includeDisabled ? rows : rows.filter((p) => p.enabled);
}

/** Set of valid platform IDs from the `platforms` table. */
export async function getPlatformIds(
  env: Env,
  opts: { includeDisabled?: boolean } = {},
): Promise<Set<string>> {
  const rows = await listPlatforms(env, opts);
  return new Set(rows.map((p) => p.id));
}

/** Resolve a canonical platform slug or any configured alias (case-insensitive) against `platforms`. */
export function resolvePlatformFromList(
  platforms: readonly PlatformRecord[],
  raw?: string | null,
): string | undefined {
  const q = raw?.trim().toLowerCase();
  if (!q) return undefined;
  const byId = new Set(platforms.map((p) => p.id));
  if (byId.has(q)) return q;
  for (const p of platforms) {
    if (p.aliases.some((a) => a.toLowerCase() === q)) return p.id;
  }
  const fallback = platformAlias(q);
  if (fallback && byId.has(fallback)) return fallback;
  return undefined;
}
