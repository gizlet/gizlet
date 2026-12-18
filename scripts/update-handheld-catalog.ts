/**
 * Sync, normalize, classify by SoC image group, and verify `src/handheld-catalog.json`.
 *
 * Usage:
 *   node scripts/update-handheld-catalog.ts --check
 *   node scripts/update-handheld-catalog.ts --sync-space
 *   OPENAI_API_KEY=... node scripts/update-handheld-catalog.ts --sync-space --llm
 *
 * Existing catalog IDs are always preserved so D1 `wants` and `handheld_ports` rows stay valid.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { classifySocGroup, SOC_GROUPS, type CatalogEntry, type SocGroupId } from "../src/devices.ts";

const CATALOG_URL = new URL("../src/handheld-catalog.json", import.meta.url);
const SPACE_API_URL = "https://handhelds.space/api/handhelds";
const SOC_RANK = new Map<SocGroupId, number>(SOC_GROUPS.map((g, i) => [g.id, i]));

const MAKER_CANONICAL: Record<string, string> = {
  anbernic: "Anbernic",
  powkiddy: "PowKiddy",
  retroid: "Retroid",
  "retroid pocket": "Retroid",
  ayaneo: "AYANEO",
  ayn: "AYN",
  trimui: "TRIMUI",
  miyoo: "Miyoo",
  kinhank: "KinHank",
  "game console": "Game Console",
  gameforce: "GameForce",
  gemeforce: "GameForce",
  gamemt: "GameMT",
  sony: "Sony",
  asus: "ASUS",
  hardkernel: "Hardkernel",
  mangmi: "Mangmi",
  szdiier: "SZDiiER",
  openpandora: "OpenPandora",
  "openpandora gmbh": "OpenPandora",
  snail: "Snail Games",
  "snail games": "Snail Games",
  "one netbook": "One-Netbook",
  "one-netbook": "One-Netbook",
  onexplayer: "One-Netbook",
  "blaze europe": "Blaze",
  "funny playing": "FunnyPlaying",
  retroflag: "RetroFlag",
  gaminja: "Gaminja",
  sjgam: "SJGAM",
  boyhom: "BOYHOM",
  unbranded: "",
  unknown: "",
  "未知寨厂": "",
  "鲁班比特": "LubanBit",
  "代代星": "Daidaixing",
  "方糖联盟": "Sugar Alliance",
  "乐天游": "Lotiyo",
  "蜗牛": "Snail Games",
  "m大": "M-Da",
  "arduboy,seeed studio": "Arduboy",
};

interface SpaceHandheld {
  id: string;
  name: string;
  brand?: string;
  soc?: string;
  displays?: Array<{ resolution?: { width?: number; height?: number } }>;
}

function normalizeMaker(raw?: string): string {
  const m = (raw ?? "").trim();
  if (!m) return "";
  return MAKER_CANONICAL[m.toLowerCase()] ?? m;
}

function normalizeNamePrefix(name: string, maker: string): string {
  const n = name.replace(/\s+/g, " ").trim();
  if (!maker || !n) return n;
  if (n.toLowerCase().startsWith(`${maker.toLowerCase()} `)) {
    return `${maker}${n.slice(maker.length)}`;
  }
  for (const [oldPrefix, newPrefix] of [
    ["One Netbook ", "One-Netbook "],
    ["Funny Playing ", "FunnyPlaying "],
  ] as const) {
    if (n.toLowerCase().startsWith(oldPrefix.toLowerCase())) {
      return `${newPrefix}${n.slice(oldPrefix.length)}`;
    }
  }
  return n;
}

function normalizeSoc(raw?: string): string {
  let s = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const zhReplacements: ReadonlyArray<[RegExp, string]> = [
    [/虎贲\s*(T\d+)/gi, "Unisoc $1"],
    [/联发科\s*天玑\s*(\d+)/gi, "MediaTek Dimensity $1"],
    [/天玑\s*(\d+)/gi, "MediaTek Dimensity $1"],
    [/Qualcomm\s*骁龙\s*(\d+)/gi, "Qualcomm Snapdragon $1"],
    [/骁龙\s*(\d+)/gi, "Qualcomm Snapdragon $1"],
    [/晶晨\s*(S\w+)/gi, "Amlogic $1"],
    [/MediaTek8核高端处理器6595/gi, "MediaTek MT6595"],
  ];
  for (const [re, rep] of zhReplacements) s = s.replace(re, rep);
  s = s
    .replace(/\bAllwinner A133 Plus\b/gi, "Allwinner A133P")
    .replace(/\bUnisoc Tiger (T\d+)\b/gi, "Unisoc $1")
    .replace(/\bMediaTekMTK(\d+)\(/g, "MediaTek MT$1 (")
    .replace(/\bMediaTek MTK(\d+)\b/g, "MediaTek MT$1")
    .replace(/\bHi-Chip Semiconductor B210\b/g, "Hi-Chip B210")
    .replace(/\bActions Semiconductor (AT[MJ]\w+)\b/g, "Actions $1")
    .replace(/\bAMD Ryzen AI 9 HX370\b/g, "AMD Ryzen AI 9 HX 370")
    .replace(/^Lunar Lake$/i, "Intel Core Ultra (Lunar Lake)");
  return s;
}

function normalizeScreen(raw?: string): string {
  const s = (raw ?? "").trim();
  return s ? s.replace(/(\d+)\s*[xX×]\s*(\d+)/g, "$1×$2") : "";
}

function normalizeEntry(raw: CatalogEntry): CatalogEntry {
  const maker = normalizeMaker(raw.maker);
  const name = normalizeNamePrefix(raw.name, maker);
  const soc = normalizeSoc(raw.soc);
  const screen = normalizeScreen(raw.screen);
  const socGroup = classifySocGroup(soc);
  const entry: CatalogEntry = { id: raw.id, name };
  if (maker) entry.maker = maker;
  if (soc) entry.soc = soc;
  entry.socGroup = socGroup;
  if (screen) entry.screen = screen;
  if (raw.wiki) entry.wiki = raw.wiki;
  if (raw.space) entry.space = raw.space;
  if (raw.aliases?.length) {
    const seen = new Set<string>([name.toLowerCase()]);
    const aliases = raw.aliases
      .map((a) => a.trim())
      .filter((a) => {
        if (!a || seen.has(a.toLowerCase())) return false;
        seen.add(a.toLowerCase());
        return true;
      });
    if (aliases.length) entry.aliases = aliases;
  }
  return entry;
}

function formatCatalog(entries: CatalogEntry[]): string {
  const sorted = entries.toSorted((a, b) => {
    const rankDiff = (SOC_RANK.get(a.socGroup ?? "other") ?? 99) - (SOC_RANK.get(b.socGroup ?? "other") ?? 99);
    if (rankDiff !== 0) return rankDiff;
    const nameDiff = a.name.toLowerCase().localeCompare(b.name.toLowerCase(), "en");
    return nameDiff || a.id.localeCompare(b.id);
  });
  return `[\n${sorted.map((e, i) => `  ${JSON.stringify(e)}${i + 1 < sorted.length ? "," : ""}`).join("\n")}\n]\n`;
}

async function syncFromSpaceApi(entries: CatalogEntry[]): Promise<{ entries: CatalogEntry[]; added: CatalogEntry[] }> {
  const res = await fetch(SPACE_API_URL, { headers: { "user-agent": "gizlet-catalog-sync" } });
  if (!res.ok) throw new Error(`Handhelds Space API returned HTTP ${res.status}`);
  const spaceList = (await res.json()) as SpaceHandheld[];
  const bySpace = new Map(entries.filter((e) => e.space).map((e) => [e.space!, e]));
  const byId = new Map(entries.map((e) => [e.id, e]));
  const added: CatalogEntry[] = [];

  for (const sp of spaceList) {
    const res0 = sp.displays?.[0]?.resolution;
    const screen = res0?.width && res0?.height ? `${res0.width}×${res0.height}` : "";
    const existing = bySpace.get(sp.id) ?? byId.get(sp.id);
    if (existing) {
      if (!existing.maker && sp.brand) existing.maker = sp.brand;
      if (!existing.soc && sp.soc) existing.soc = sp.soc;
      if (!existing.screen && screen) existing.screen = screen;
      if (!existing.space) existing.space = sp.id;
    } else {
      const maker = normalizeMaker(sp.brand);
      const rawName = sp.name.trim();
      const name = maker && !rawName.toLowerCase().startsWith(maker.toLowerCase()) ? `${maker} ${rawName}` : rawName;
      const fresh = normalizeEntry({ id: sp.id, name, maker, soc: sp.soc, screen, space: sp.id });
      entries.push(fresh);
      added.push(fresh);
    }
  }
  return { entries, added };
}

async function enrichWithLlmApi(targets: CatalogEntry[]): Promise<void> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("--llm requires OPENAI_API_KEY in the environment");
  if (!targets.length) return;
  const baseUrl = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.OPENAI_MODEL ?? "gpt-4.1-mini";

  for (let i = 0; i < targets.length; i += 40) {
    const batch = targets.slice(i, i + 40);
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "handheld_catalog_enrich",
            strict: true,
            schema: {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      name: { type: "string" },
                      maker: { type: "string" },
                      soc: { type: "string" },
                      screen: { type: "string" },
                    },
                    required: ["id", "name", "maker", "soc", "screen"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["items"],
              additionalProperties: false,
            },
          },
        },
        messages: [
          {
            role: "system",
            content:
              "Normalize retro gaming handheld entries to clean English `name`, `maker`, `soc` (no Chinese characters), and `screen` (WIDTH×HEIGHT). Preserve exact `id`s. Leave unknown `soc`/`screen` empty rather than guessing.",
          },
          { role: "user", content: JSON.stringify(batch) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`LLM API returned HTTP ${res.status}`);
    const payload = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error("LLM API returned an empty response");
    const cleaned = (JSON.parse(content) as { items: Array<Required<Pick<CatalogEntry, "id" | "name" | "maker" | "soc" | "screen">>> }).items;
    const byId = new Map(cleaned.map((x) => [x.id, x]));
    for (const item of batch) {
      const hit = byId.get(item.id);
      if (!hit) continue;
      if (hit.name) item.name = hit.name;
      if (hit.maker) item.maker = hit.maker;
      if (hit.soc) item.soc = hit.soc;
      if (hit.screen) item.screen = hit.screen;
    }
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const checkOnly = args.has("--check");
  const syncSpace = args.has("--sync-space");
  const useLlm = args.has("--llm");

  const originalText = readFileSync(CATALOG_URL, "utf8");
  let entries = JSON.parse(originalText) as CatalogEntry[];

  let llmTargets: CatalogEntry[] = [];
  if (syncSpace) {
    const synced = await syncFromSpaceApi(entries);
    entries = synced.entries;
    llmTargets = synced.added;
    console.log(`Synced Handhelds Space API: +${synced.added.length} new entries`);
  }
  if (useLlm) {
    const targets = llmTargets.length ? llmTargets : entries.filter((e) => !e.soc || !e.maker);
    await enrichWithLlmApi(targets);
    console.log(`Enriched ${targets.length} entries via LLM API`);
  }

  const normalized = entries.map(normalizeEntry);
  const nextText = formatCatalog(normalized);

  if (checkOnly) {
    if (nextText !== originalText) {
      console.error("src/handheld-catalog.json is out of sync; run `node scripts/update-handheld-catalog.ts`");
      process.exit(1);
    }
    console.log(`src/handheld-catalog.json OK (${normalized.length} entries)`);
    return;
  }

  writeFileSync(CATALOG_URL, nextText, "utf8");
  console.log(`Updated src/handheld-catalog.json (${normalized.length} entries)`);
}

await main();
