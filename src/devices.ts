/**
 * Devices: every handheld we know of, and for each supported handheld what writing a released Gizlet
 * OS image to its card needs. Signed-in users press "I want it" on handhelds that are not supported
 * yet (the `wants` table). The pages are public/static/app/views/install.js (pick an image deck /
 * handheld, or vote for one) and handheld.js (that handheld's four-step guide).
 */
import type { Env } from "./env";
import { pgRead, queryAll } from "./pg.ts";
import catalogData from "./handheld-catalog.json" with { type: "json" };
import { pickBoardRelease, type OsBoardRelease, type OsReleaseSet } from "./os-release.ts";

export type Status = "supported" | "wanted";
type PortProgress = "developing" | "voting" | "unpicked";
interface Port {
  progress: PortProgress;
  estimated_release_date: string | null;
}
export type DeviceView = PortProgress | "released";
export type HandheldForm = "vert" | "vert-no" | "vert-one" | "horiz" | "horiz-no" | "mini" | "cube" | "clam";
export type DeckId = "rk3326" | "rk3566" | "h700" | "a133";
export type CardTagKind = "verified" | "auto" | "manual" | "community";

/**
 * Canonical SoC groups, ordered with the four shipped Gizlet OS image SoCs first (`rk3326`,
 * `rk3566`, `h700`, `a133`), followed by major retro-Linux and handheld chipset families.
 */
export const SOC_GROUPS = [
  { id: "rk3326", osDeck: "rk3326" as DeckId | null, label: "RK3326" },
  { id: "rk3566", osDeck: "rk3566" as DeckId | null, label: "RK3566" },
  { id: "h700", osDeck: "h700" as DeckId | null, label: "Allwinner H700" },
  { id: "a133", osDeck: "a133" as DeckId | null, label: "Allwinner A133" },
  { id: "rockchip", osDeck: null as DeckId | null, label: "Rockchip" },
  { id: "allwinner", osDeck: null as DeckId | null, label: "Allwinner" },
  { id: "amlogic", osDeck: null as DeckId | null, label: "Amlogic" },
  { id: "snapdragon", osDeck: null as DeckId | null, label: "Snapdragon" },
  { id: "mediatek", osDeck: null as DeckId | null, label: "MediaTek" },
  { id: "unisoc", osDeck: null as DeckId | null, label: "Unisoc" },
  { id: "ingenic", osDeck: null as DeckId | null, label: "Ingenic" },
  { id: "broadcom", osDeck: null as DeckId | null, label: "Broadcom" },
  { id: "x86", osDeck: null as DeckId | null, label: "x86" },
  { id: "other", osDeck: null as DeckId | null, label: "Other" },
] as const;

export type SocGroupId = (typeof SOC_GROUPS)[number]["id"];

const SOC_GROUP_BY_ID = new Map<string, (typeof SOC_GROUPS)[number]>(SOC_GROUPS.map((g) => [g.id, g]));
const SOC_GROUP_RANK = new Map<SocGroupId, number>(SOC_GROUPS.map((g, i) => [g.id, i]));

/** Deterministically map any SoC string to its canonical SoC image / chipset group. */
export function classifySocGroup(soc?: string): SocGroupId {
  const s = (soc ?? "").toLowerCase();
  if (!s) return "other";
  if (/\b(rk3326s?|px30)\b/.test(s)) return "rk3326";
  if (/\bh700\b/.test(s)) return "h700";
  if (/\ba133p?\b/.test(s)) return "a133";
  if (/\brk3566\b/.test(s)) return "rk3566";
  if (/rockchip|\brk[0-9]{4}/.test(s)) return "rockchip";
  if (/allwinner|\bf1c[0-9]+|\ba(10|13|20|33|64|523|527)\b|\bh(2|3|5|6|616|618)\b|\bv3s\b/.test(s)) return "allwinner";
  if (/amlogic|\bs9(05|12|22)/.test(s)) return "amlogic";
  if (/qualcomm|snapdragon|dragonwing|\bsdm[0-9]|\bsm[0-9]{4}|\bmsm[0-9]/.test(s)) return "snapdragon";
  if (/mediatek|dimensity|helio|\bmtk?[0-9]{4}/.test(s)) return "mediatek";
  if (/unisoc|spreadtrum|\bt(310|606|610|616|618|620|700|820)\b/.test(s)) return "unisoc";
  if (/ingenic|\bjz47|\bx1830|\bx1000/.test(s)) return "ingenic";
  if (/broadcom|\bbcm[0-9]{4}/.test(s)) return "broadcom";
  if (/\bamd\b|ryzen|athlon|van gogh|aerith|sephiroth|mendocino|zen\s*[234]|lunar lake|meteor lake|arrow lake|intel\s+(core|atom|celeron|pentium|arc|n[0-9]{3}|z[0-9]{4}|m[357]|i[3579])|\bx86/.test(s)) {
    return "x86";
  }
  return "other";
}

export function parseSocGroup(raw: string | undefined): SocGroupId | undefined {
  if (!raw) return undefined;
  const key = raw.trim().toLowerCase();
  return SOC_GROUP_BY_ID.has(key) ? (key as SocGroupId) : undefined;
}

export interface CatalogEntry {
  id: string;
  name: string;
  maker?: string;
  soc?: string;
  socGroup?: SocGroupId;
  screen?: string;
  wiki?: string;
  space?: string;
  aliases?: string[];
}

export interface Handheld extends CatalogEntry {
  maker: string;
  soc: string;
  screen: string;
  status: Status;
}

interface VariantDef {
  id: string;
  boards: readonly string[];
}

export interface Supported extends Handheld {
  status: "supported";
  /** Silhouette drawn by ui.js handheld() / handheldMini(). */
  form: HandheldForm;
  /** Body colour of the drawing: a class in site.css. */
  body: string;
  /** Whether the sticks have RGB rings (RG40XX H/V, RG CubeXX). */
  rgb?: boolean;
  /** Which OS image deck this handheld belongs to. */
  deck: DeckId;
  /** Whether U-Boot selects this board automatically or the user picks it when flashing. */
  selectMode: "auto" | "manual";
  /** Whether this specific device has been verified on physical hardware. */
  verified: boolean;
  /** Device tree filename(s) for this handheld. */
  dtb: string;
  specs: { soc: string; cpu: string; gpu: string; ram: string; screen: string; storage: string };
  /** The screens/boards the current image drives: keys of `devices.panels` in public/static/app/i18n. */
  panels: string[];
  /** Primary release manifest board keys (src/os-release.ts) whose card image boots it. */
  boards: readonly string[];
  /** Additional or alternate image variants offered for manual download (e.g. H700 LPDDR4 + LPDDR3). */
  variants?: readonly VariantDef[];
  /** The image's short name in the desktop app's list; handhelds with the same one share it. */
  image: string;
  /** The card slot the system card goes in, as printed on the shell. */
  slot: string;
}

const RK3326_R36S_BOARDS = ["rockchip.rk3326", "gameconsole.r36", "gameconsole.r36s"] as const;
const RK3326_R36_BOARDS = ["rockchip.rk3326", "gameconsole.r36"] as const;
const RK3326_ONLY_BOARDS = ["rockchip.rk3326"] as const;
const RK3566_BOARDS = ["rockchip.rk3566"] as const;
const H700_BOARDS = ["allwinner.h700"] as const;
const H700_VARIANTS: readonly VariantDef[] = [
  { id: "h700", boards: ["allwinner.h700"] },
  { id: "h700-lpddr3", boards: ["allwinner.h700-lpddr3"] },
];
const A133_BOARDS = ["allwinner.a133"] as const;

const RK3566_SPECS_BASE = {
  soc: "Rockchip RK3566",
  cpu: "4× Cortex-A55, 1.8 GHz",
  gpu: "Mali-G52 MP2",
  screen: '3.5", 640×480 IPS',
  storage: "microSD (TF1)",
};

const H700_SPECS_BASE = {
  soc: "Allwinner H700",
  cpu: "4× Cortex-A53, 1.5 GHz",
  gpu: "Mali-G31 MP2",
  ram: "1 GB LPDDR4 / LPDDR3",
  storage: "microSD (TF1)",
};

/**
 * Supported handhelds across the four shipped Gizlet OS SoC images:
 * Rockchip RK3326 (R36 family), Rockchip RK3566 (Anbernic RG353 family),
 * Allwinner H700 (Anbernic RG XX family), and Allwinner A133P (TRIMUI Brick Pro).
 * Every `id` matches `src/handheld-catalog.json` so existing votes and port records carry over cleanly.
 */
export const SUPPORTED: Supported[] = [
  {
    id: "r36s",
    name: "R36S",
    maker: "Game Console",
    soc: "Rockchip RK3326",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert",
    body: "body-smoke",
    deck: "rk3326",
    selectMode: "auto",
    verified: true,
    dtb: "r36s-v30 / v12 / v20 / g80c",
    specs: {
      soc: "Rockchip RK3326",
      cpu: "4× Cortex-A35, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB DDR3L",
      screen: '3.5", 640×480 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["v30p4", "panel0", "variants"],
    boards: RK3326_R36S_BOARDS,
    image: "R36",
    slot: "TF1",
  },
  {
    id: "r36max2",
    name: "R36MAX2",
    maker: "Game Console",
    soc: "Rockchip RK3326",
    screen: '4.5", 1024×768',
    status: "supported",
    form: "vert",
    body: "body-sky",
    deck: "rk3326",
    selectMode: "auto",
    verified: true,
    dtb: "r36max-1024.dtb",
    specs: {
      soc: "Rockchip RK3326",
      cpu: "4× Cortex-A35, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB",
      screen: '4.5", 1024×768 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["max2"],
    boards: RK3326_R36_BOARDS,
    image: "R36",
    slot: "TF1",
  },
  {
    id: "k36",
    name: "Kinhank K36",
    maker: "KinHank",
    soc: "Rockchip RK3326",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert",
    body: "body-sun",
    deck: "rk3326",
    selectMode: "manual",
    verified: false,
    dtb: "k36.dtb",
    specs: {
      soc: "Rockchip RK3326",
      cpu: "4× Cortex-A35, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB DDR3L",
      screen: '3.5", 640×480 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["k36"],
    boards: RK3326_ONLY_BOARDS,
    image: "R36",
    slot: "TF1",
  },
  {
    id: "rgb20s",
    name: "Powkiddy RGB20S",
    maker: "Powkiddy",
    soc: "Rockchip RK3326",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert",
    body: "body-coral",
    deck: "rk3326",
    selectMode: "manual",
    verified: false,
    dtb: "rgb20s.dtb",
    specs: {
      soc: "Rockchip RK3326",
      cpu: "4× Cortex-A35, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB DDR3L",
      screen: '3.5", 640×480 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["rgb20s"],
    boards: RK3326_ONLY_BOARDS,
    image: "R36",
    slot: "TF1",
  },
  {
    id: "rgb10x",
    name: "Powkiddy RGB10X",
    maker: "Powkiddy",
    soc: "Rockchip RK3326",
    screen: '3.5", 640×480',
    status: "supported",
    form: "horiz",
    body: "body-cobalt",
    deck: "rk3326",
    selectMode: "manual",
    verified: false,
    dtb: "rgb10x.dtb",
    specs: {
      soc: "Rockchip RK3326",
      cpu: "4× Cortex-A35, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB DDR3L",
      screen: '3.5", 640×480 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["rgb10x"],
    boards: RK3326_ONLY_BOARDS,
    image: "R36",
    slot: "TF1",
  },
  {
    id: "rg353v",
    name: "RG353V",
    maker: "Anbernic",
    soc: "Rockchip RK3566",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert",
    body: "body-plum",
    deck: "rk3566",
    selectMode: "manual",
    verified: false,
    dtb: "rg353v.dtb",
    specs: { ...RK3566_SPECS_BASE, ram: "2 GB LPDDR4" },
    panels: ["rk3566_353v"],
    boards: RK3566_BOARDS,
    image: "RK3566",
    slot: "TF1",
  },
  {
    id: "rg-353vs",
    name: "RG353VS",
    maker: "Anbernic",
    soc: "Rockchip RK3566",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert",
    body: "body-smoke",
    deck: "rk3566",
    selectMode: "manual",
    verified: false,
    dtb: "rg353vs.dtb",
    specs: { ...RK3566_SPECS_BASE, ram: "1 GB LPDDR4" },
    panels: ["rk3566_353vs"],
    boards: RK3566_BOARDS,
    image: "RK3566",
    slot: "TF1",
  },
  {
    id: "rg-353m",
    name: "RG353M",
    maker: "Anbernic",
    soc: "Rockchip RK3566",
    screen: '3.5", 640×480',
    status: "supported",
    form: "horiz",
    body: "body-cobalt",
    deck: "rk3566",
    selectMode: "manual",
    verified: false,
    dtb: "rg353m.dtb",
    specs: { ...RK3566_SPECS_BASE, ram: "2 GB LPDDR4" },
    panels: ["rk3566_353m"],
    boards: RK3566_BOARDS,
    image: "RK3566",
    slot: "TF1",
  },
  {
    id: "rg-353p",
    name: "RG353P",
    maker: "Anbernic",
    soc: "Rockchip RK3566",
    screen: '3.5", 640×480',
    status: "supported",
    form: "horiz",
    body: "body-silver",
    deck: "rk3566",
    selectMode: "manual",
    verified: false,
    dtb: "rg353p.dtb",
    specs: { ...RK3566_SPECS_BASE, ram: "2 GB LPDDR4" },
    panels: ["rk3566_353p"],
    boards: RK3566_BOARDS,
    image: "RK3566",
    slot: "TF1",
  },
  {
    id: "rg-353ps",
    name: "RG353PS",
    maker: "Anbernic",
    soc: "Rockchip RK3566",
    screen: '3.5", 640×480',
    status: "supported",
    form: "horiz",
    body: "body-ivory",
    deck: "rk3566",
    selectMode: "manual",
    verified: false,
    dtb: "rg353ps.dtb",
    specs: { ...RK3566_SPECS_BASE, ram: "1 GB LPDDR4" },
    panels: ["rk3566_353ps"],
    boards: RK3566_BOARDS,
    image: "RK3566",
    slot: "TF1",
  },
  {
    id: "rg40xxh",
    name: "RG40XX H",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '4.0", 640×480',
    status: "supported",
    form: "horiz",
    body: "body-smoke",
    rgb: true,
    deck: "h700",
    selectMode: "manual",
    verified: true,
    dtb: "rg40xx-h / v2-panel",
    specs: { ...H700_SPECS_BASE, screen: '4.0", 640×480 IPS' },
    panels: ["h700_40h"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-40xx-v",
    name: "RG40XX V",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '4.0", 640×480',
    status: "supported",
    form: "vert-one",
    body: "body-cobalt",
    rgb: true,
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "rg40xx-v / v2-panel",
    specs: { ...H700_SPECS_BASE, screen: '4.0", 640×480 IPS' },
    panels: ["h700_40v"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-35xx-pro",
    name: "RG35XX Pro",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert",
    body: "body-mint",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "sun50i-h700-anbernic-rg35xx-pro.dtb",
    specs: { ...H700_SPECS_BASE, screen: '3.5", 640×480 IPS' },
    panels: ["h700_35pro"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg35xxplus",
    name: "RG35XX Plus",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert-no",
    body: "body-ivory",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "rg35xx-plus / rev6-panel",
    specs: { ...H700_SPECS_BASE, screen: '3.5", 640×480 IPS' },
    panels: ["h700_35plus"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-35xx-h",
    name: "RG35XX H",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.5", 640×480',
    status: "supported",
    form: "horiz",
    body: "body-sky",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "rg35xx-h / rev6-panel",
    specs: { ...H700_SPECS_BASE, screen: '3.5", 640×480 IPS' },
    panels: ["h700_35h"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-35xx-sp",
    name: "RG35XX SP",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.5", 640×480',
    status: "supported",
    form: "clam",
    body: "body-silver",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "rg35xx-sp / v2-panel",
    specs: { ...H700_SPECS_BASE, screen: '3.5", 640×480 IPS' },
    panels: ["h700_35sp"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-35xx-2024",
    name: "RG35XX 2024",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.5", 640×480',
    status: "supported",
    form: "vert-no",
    body: "body-smoke",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "rg35xx-2024 / rev6-panel",
    specs: { ...H700_SPECS_BASE, screen: '3.5", 640×480 IPS' },
    panels: ["h700_35_2024"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-cube-xx",
    name: "RG CubeXX",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.95", 720×720',
    status: "supported",
    form: "cube",
    body: "body-sun",
    rgb: true,
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "sun50i-h700-anbernic-rgcubexx.dtb",
    specs: { ...H700_SPECS_BASE, screen: '3.95", 720×720 IPS (1:1)' },
    panels: ["h700_cubexx"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-34xx",
    name: "RG34XX",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.4", 720×480',
    status: "supported",
    form: "horiz-no",
    body: "body-coral",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "sun50i-h700-anbernic-rg34xx.dtb",
    specs: { ...H700_SPECS_BASE, screen: '3.4", 720×480 IPS (3:2)' },
    panels: ["h700_34xx"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg-34xx-sp",
    name: "RG34XX SP",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.4", 720×480',
    status: "supported",
    form: "clam",
    body: "body-sun",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "rg34xx-sp / v2-panel",
    specs: { ...H700_SPECS_BASE, screen: '3.4", 720×480 IPS (3:2)' },
    panels: ["h700_34sp"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg28xx",
    name: "RG28XX",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '2.83", 640×480',
    status: "supported",
    form: "mini",
    body: "body-coral",
    deck: "h700",
    selectMode: "manual",
    verified: false,
    dtb: "sun50i-h700-anbernic-rg28xx.dtb",
    specs: { ...H700_SPECS_BASE, screen: '2.83", 640×480 IPS' },
    panels: ["h700_28xx"],
    boards: H700_BOARDS,
    variants: H700_VARIANTS,
    image: "H700",
    slot: "TF1",
  },
  {
    id: "trimui-brick-pro",
    name: "TRIMUI Brick Pro",
    maker: "TRIMUI",
    soc: "Allwinner A133P",
    screen: '4.0", 1024×768',
    status: "supported",
    form: "vert",
    body: "body-ivory",
    deck: "a133",
    selectMode: "auto",
    verified: true,
    dtb: "sun50i-a133-trimui-brick-pro.dtb",
    specs: {
      soc: "Allwinner A133P",
      cpu: "4× Cortex-A53, 1.8 GHz",
      gpu: "PowerVR GE8300",
      ram: "1 GB LPDDR3",
      screen: '4.0", 1024×768 IPS',
      storage: "microSD (TF)",
    },
    panels: ["a133_brick_pro"],
    boards: A133_BOARDS,
    image: "A133",
    slot: "TF",
  },
];

interface DeckThumb {
  form: HandheldForm;
  body: string;
  rgb?: boolean;
  label: string;
}

interface DeckCardDef {
  key: string;
  id: string;
  name: string;
  screen: string;
  form: HandheldForm;
  body: string;
  rgb?: boolean;
  dtb: string;
  tagKind: CardTagKind;
  search: string;
}

interface ImageDeckDef {
  id: DeckId;
  soc: string;
  thumbs: readonly DeckThumb[];
  variants: readonly VariantDef[];
  cards: readonly DeckCardDef[];
}

const byId = new Map(SUPPORTED.map((h) => [h.id, h]));

function cardFromSupported(id: string, extraSearch = ""): DeckCardDef {
  const h = byId.get(id)!;
  return {
    key: h.id,
    id: h.id,
    name: h.name,
    screen: h.screen,
    form: h.form,
    body: h.body,
    rgb: h.rgb,
    dtb: h.dtb,
    tagKind: h.verified ? "verified" : (h.deck === "rk3326" || h.deck === "rk3566") && h.selectMode === "manual" ? "manual" : "community",
    search: [h.name, h.id, h.maker, h.soc, h.dtb, extraSearch].filter(Boolean).join(" ").toLowerCase(),
  };
}

export const IMAGE_DECKS: readonly ImageDeckDef[] = [
  {
    id: "rk3326",
    soc: "RK3326",
    thumbs: [
      { form: "vert", body: "body-coral", label: "V20" },
      { form: "vert", body: "body-smoke", label: "R36S" },
      { form: "vert", body: "body-sky", label: "MAX2" },
    ],
    variants: [{ id: "rk3326", boards: RK3326_R36S_BOARDS }],
    cards: [
      {
        key: "r36s-v30",
        id: "r36s",
        name: "R36S / R36S V30",
        screen: '3.5", 640×480',
        form: "vert",
        body: "body-smoke",
        dtb: "r36s-v30.dtb",
        tagKind: "verified",
        search: "r36s v12 v30 panel0 panel4 original game console rk3326",
      },
      {
        key: "r36s-v12",
        id: "r36s",
        name: "R36S V12 Clone",
        screen: '3.5", 640×480',
        form: "vert",
        body: "body-plum",
        dtb: "r36s-v12.dtb",
        tagKind: "verified",
        search: "r36s v12 clone type2 emmc 8gb rk3326",
      },
      {
        key: "r36s-v20",
        id: "r36s",
        name: "R36S V20",
        screen: '3.5", 640×480',
        form: "vert",
        body: "body-coral",
        dtb: "r36s-v20.dtb",
        tagKind: "verified",
        search: "r36s v20 clone type1 2025 rk3326",
      },
      {
        key: "r36s-g80c",
        id: "r36s",
        name: "G80C / G80CA",
        screen: '3.5", 640×480',
        form: "vert",
        body: "body-mint",
        dtb: "g80c.dtb",
        tagKind: "verified",
        search: "r36s g80c g80ca clone type2 rk3326",
      },
      cardFromSupported("r36max2", "max 2 1024x768"),
      cardFromSupported("k36", "kinhank k36 clone"),
      cardFromSupported("rgb20s", "powkiddy rgb20s 泡机堂 vertical dual sticks"),
      cardFromSupported("rgb10x", "powkiddy rgb10x 泡机堂 horizontal single stick"),
    ],
  },
  {
    id: "rk3566",
    soc: "Rockchip RK3566",
    thumbs: [
      { form: "vert", body: "body-smoke", label: "VS" },
      { form: "vert", body: "body-plum", label: "353V" },
      { form: "horiz", body: "body-cobalt", label: "353M" },
    ],
    variants: [{ id: "rk3566", boards: RK3566_BOARDS }],
    cards: [
      cardFromSupported("rg353v", "rg-353v rg353 v1 v2 emmc android vertical"),
      cardFromSupported("rg-353vs", "rg353vs rg353 v1 v2 vertical"),
      cardFromSupported("rg-353m", "rg353m rg353 metal horizontal"),
      cardFromSupported("rg-353p", "rg353p rg353 horizontal"),
      cardFromSupported("rg-353ps", "rg353ps rg353 horizontal"),
    ],
  },
  {
    id: "h700",
    soc: "Allwinner H700",
    thumbs: [
      { form: "clam", body: "body-silver", label: "SP" },
      { form: "horiz", body: "body-smoke", rgb: true, label: "40H" },
      { form: "cube", body: "body-sun", rgb: true, label: "CUBE" },
    ],
    variants: H700_VARIANTS,
    cards: [
      cardFromSupported("rg40xxh", "rg40xx h lpddr3 rgb"),
      cardFromSupported("rg-40xx-v", "rg40xx v rg40xxv rgb"),
      cardFromSupported("rg-35xx-pro", "rg35xx pro rg35xxpro"),
      cardFromSupported("rg35xxplus", "rg35xx plus rg-35xx-plus"),
      cardFromSupported("rg-35xx-h", "rg35xx h rg35xxh"),
      cardFromSupported("rg-35xx-sp", "rg35xx sp rg35xxsp"),
      cardFromSupported("rg-35xx-2024", "rg35xx 2024"),
      cardFromSupported("rg-cube-xx", "rgcubexx cube xx 720x720 rgb"),
      cardFromSupported("rg-34xx", "rg34xx gba"),
      cardFromSupported("rg-34xx-sp", "rg34xx sp"),
      cardFromSupported("rg28xx", "rg-28xx"),
    ],
  },
  {
    id: "a133",
    soc: "Allwinner A133P",
    thumbs: [{ form: "vert", body: "body-ivory", label: "BRICK" }],
    variants: [{ id: "a133", boards: A133_BOARDS }],
    cards: [cardFromSupported("trimui-brick-pro", "tg4040 powervr 1024x768")],
  },
];

/** Handhelds people can ask for. Specs only where they are the same across units. */
const WANTED: Handheld[] = [
  { id: "r35s", name: "R35S", maker: "Game Console", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "r36h", name: "R36H", maker: "Game Console", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "rg351p", name: "RG351P", maker: "Anbernic", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "rg351m", name: "RG351M", maker: "Anbernic", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "rg351v", name: "RG351V", maker: "Anbernic", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "oga", name: "ODROID-GO Advance", maker: "Hardkernel", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "ogs", name: "ODROID-GO Super", maker: "Hardkernel", soc: "Rockchip RK3326", screen: '5", 854×480', status: "wanted" },
  { id: "rgb10", name: "RGB10", maker: "Powkiddy", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "rgb30", name: "RGB30", maker: "Powkiddy", soc: "Rockchip RK3566", screen: '4", 720×720', status: "wanted" },
  { id: "trimui-brick-hammer-pro-u", name: "TRIMUI Brick Hammer Pro U", maker: "TRIMUI", soc: "Qualcomm Snapdragon G2 Gen 1", screen: '3.95", 1024×768', status: "wanted" },
];

export const HANDHELDS: Handheld[] = [...SUPPORTED, ...WANTED];

const rawCatalog = catalogData as CatalogEntry[];
const references = new Map<string, CatalogEntry>(rawCatalog.map((entry) => [entry.id, entry]));
const tracked = new Map(HANDHELDS.map((entry) => [entry.id, entry]));
export const findHandheld = (id: string) => tracked.get(id);
export const findCatalogHandheld = (id: string) => tracked.get(id) ?? references.get(id);

export function socGroupOf(entry: CatalogEntry): SocGroupId {
  const supported = byId.get(entry.id);
  if (supported) return supported.deck;
  if (entry.socGroup && SOC_GROUP_BY_ID.has(entry.socGroup)) return entry.socGroup;
  const ref = references.get(entry.id);
  if (ref?.socGroup && SOC_GROUP_BY_ID.has(ref.socGroup)) return ref.socGroup;
  return classifySocGroup(entry.soc ?? ref?.soc);
}

const catalog: CatalogEntry[] = [
  ...HANDHELDS,
  ...rawCatalog.filter((entry) => !tracked.has(entry.id)),
];

/** Authoritative handheld catalog for external consumers (e.g. dashboard.gizlet.io). */
export function handheldCatalog() {
  return catalog.map((h) => {
    const reference = references.get(h.id);
    const known = tracked.get(h.id);
    return {
      id: h.id,
      name: h.name,
      maker: h.maker ?? "",
      soc: h.soc ?? "",
      soc_group: socGroupOf(h),
      screen: h.screen ?? "",
      supported: known?.status === "supported",
      tracked: Boolean(known),
      wiki: reference?.wiki ?? null,
      space: reference?.space ?? null,
    };
  });
}
const CATALOG_PAGE_SIZE = 40;

/** How many accounts want each handheld. */
export async function wantCounts(env: Env): Promise<Map<string, number>> {
  const results = await queryAll<{ handheld: string; n: number }>(
    pgRead(env),
    "SELECT handheld, COUNT(*)::integer AS n FROM wants GROUP BY handheld",
  );
  return new Map(results.map((r) => [r.handheld, Number(r.n)]));
}

export async function portProgress(env: Env): Promise<Map<string, Port>> {
  const results = await queryAll<Port & { handheld: string }>(
    pgRead(env),
    "SELECT handheld, progress, estimated_release_date FROM handheld_ports",
  );
  return new Map(results.map(({ handheld, ...port }) => [handheld, port]));
}

export function handheldStatus(id: string, ports: ReadonlyMap<string, Port>): DeviceView {
  if (findHandheld(id)?.status === "supported") return "released";
  return ports.get(id)?.progress ?? (tracked.has(id) ? "voting" : "unpicked");
}

export function handheldJson(entry: CatalogEntry, wants: number, ports: ReadonlyMap<string, Port>) {
  const { id, name, maker = "", soc = "", screen = "" } = entry;
  return { id, name, maker, soc, soc_group: socGroupOf(entry), screen, status: handheldStatus(id, ports), wants };
}

/** Whether any of these needs the latest OS release manifest (src/os-release.ts) for its download. */
export const needsOsReleases = (entries: readonly CatalogEntry[]) => entries.some((entry) => SUPPORTED.some((s) => s.id === entry.id));
export const needsR36Release = needsOsReleases;

/** The primary card image a handheld downloads: the release matching its SoC board. */
export function handheldImage(entry: CatalogEntry, releases: OsReleaseSet | OsBoardRelease | null) {
  const supported = SUPPORTED.find((s) => s.id === entry.id);
  if (!supported || !releases) return null;
  if ("boards" in releases) {
    return pickBoardRelease(releases, supported.boards)?.image ?? null;
  }
  return supported.boards.includes(releases.board) ? releases.image : null;
}

const haystack = (h: CatalogEntry) => {
  const ref = references.get(h.id);
  const group = socGroupOf(h);
  const groupLabel = SOC_GROUP_BY_ID.get(group)?.label ?? "";
  return [
    h.name,
    h.maker,
    h.soc,
    group,
    groupLabel,
    h.id,
    ref?.name,
    ...(h.aliases ?? []),
    ...(ref?.aliases ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
};

export function deviceView(status: string | undefined): DeviceView | undefined {
  switch (status) {
    case "released": case "supported": return "released";
    case "developing": case "development": return "developing";
    case "voting": case "all": case "wanted": return "voting";
    case "unpicked": case "catalog": return "unpicked";
  }
}

export interface SocGroupCount {
  id: SocGroupId;
  label: string;
  osDeck: DeckId | null;
  count: number;
}

export function listHandhelds(
  view: DeviceView | "tracked",
  query: { q?: string; page?: string; soc?: SocGroupId },
  wants: ReadonlyMap<string, number>,
  ports: ReadonlyMap<string, Port>,
  keepUnmatched = false,
) {
  const q = (query.q ?? "").trim().slice(0, 60);
  const needle = q.toLowerCase();
  const soc = query.soc ?? null;
  const matches = (entry: CatalogEntry) => !needle || haystack(entry).includes(needle);
  const source = view === "tracked" ? HANDHELDS : catalog.filter((entry) => handheldStatus(entry.id, ports) === view);
  const countSource = keepUnmatched ? source : source.filter(matches);
  const countsBySoc = new Map<SocGroupId, number>();
  for (const entry of countSource) {
    const g = socGroupOf(entry);
    countsBySoc.set(g, (countsBySoc.get(g) ?? 0) + 1);
  }
  const socGroups: SocGroupCount[] = SOC_GROUPS.flatMap((g) => {
    const count = countsBySoc.get(g.id) ?? 0;
    return count > 0 || g.id === soc ? [{ id: g.id, label: g.label, osDeck: g.osDeck, count }] : [];
  });
  const socTotal = countSource.length;
  const scoped = soc ? source.filter((entry) => socGroupOf(entry) === soc) : source;
  const ranked = scoped.toSorted((first, second) => {
    const voteDiff = (wants.get(second.id) ?? 0) - (wants.get(first.id) ?? 0);
    if (voteDiff !== 0) return voteDiff;
    const rankDiff = (SOC_GROUP_RANK.get(socGroupOf(first)) ?? 99) - (SOC_GROUP_RANK.get(socGroupOf(second)) ?? 99);
    if (rankDiff !== 0) return rankDiff;
    return first.name.localeCompare(second.name, "en", { sensitivity: "base" });
  });
  const entries = keepUnmatched ? ranked : ranked.filter(matches);
  const pages = view === "unpicked" ? Math.max(1, Math.ceil(entries.length / CATALOG_PAGE_SIZE)) : 1;
  const requested = /^[1-9][0-9]*$/.test(query.page ?? "") ? Number(query.page) : 1;
  const page = Math.min(requested, pages);
  const rows = view === "unpicked" ? entries.slice((page - 1) * CATALOG_PAGE_SIZE, page * CATALOG_PAGE_SIZE) : entries;
  return { q, soc, socGroups, socTotal, matches, rows, page, pages, total: entries.length };
}

/** The views of the Install page's list: the handhelds not supported yet. The supported ones are its image decks. */
type ListView = Exclude<DeviceView, "released">;

/**
 * The Install page (public/static/app/views/install.js): four OS image decks that fan out into
 * every supported handheld/board with direct image downloads, followed by the catalog list to vote in.
 */
export function installData(
  query: { q?: string; status?: string; soc?: string; page?: string },
  wants: ReadonlyMap<string, number>,
  ports: ReadonlyMap<string, Port>,
  releases: OsReleaseSet | null = null,
) {
  const asked = deviceView(query.status);
  const view: ListView = asked && asked !== "released" ? asked : "voting";
  const soc = parseSocGroup(query.soc);
  const isCatalog = view === "unpicked";
  const { q, socGroups, socTotal, matches, rows, page, pages } = listHandhelds(view, { q: query.q, page: query.page, soc }, wants, ports, !isCatalog);
  const decks = IMAGE_DECKS.map((deck) => ({
    id: deck.id,
    soc: deck.soc,
    thumbs: deck.thumbs,
    variants: deck.variants.map((v) => ({
      id: v.id,
      release: pickBoardRelease(releases, v.boards),
    })),
    cards: deck.cards.map((c) => {
      const h = byId.get(c.id)!;
      return {
        key: c.key,
        id: c.id,
        name: c.name,
        maker: h.maker,
        screen: c.screen,
        form: c.form,
        body: c.body,
        rgb: Boolean(c.rgb),
        dtb: c.dtb,
        slot: h.slot,
        tagKind: c.tagKind,
        search: c.search,
      };
    }),
  }));
  return {
    view,
    q,
    soc: soc ?? "",
    socTotal,
    socGroups,
    page,
    pages,
    isCatalog,
    supported: SUPPORTED.length,
    total: catalog.length,
    decks,
    handhelds: SUPPORTED.map(({ id, name, maker, screen, body, form }) => ({ id, name, maker, screen, body, form })),
    shown: rows.some(matches),
    rows: rows.map((h) => {
      const reference = references.get(h.id);
      const group = socGroupOf(h);
      return {
        id: h.id,
        name: h.name,
        maker: h.maker && !h.name.toLowerCase().startsWith(`${h.maker.toLowerCase()} `) ? h.maker : "",
        soc: h.soc || reference?.soc || "",
        socGroup: group,
        osImage: Boolean(SOC_GROUP_BY_ID.get(group)?.osDeck),
        estimate: view === "developing" ? (ports.get(h.id)?.estimated_release_date ?? null) : null,
        wiki: reference?.wiki ?? null,
        space: reference?.space ?? null,
        votes: wants.get(h.id) ?? 0,
        search: haystack(h),
        matches: matches(h),
      };
    }),
  };
}

/**
 * One supported handheld's guide (public/static/app/views/handheld.js); null for any other. Its own
 * words (what it cannot run, its notes) are in the strings, `devices.guides.<id>`.
 */
export function handheldData(id: string, releases: OsReleaseSet | OsBoardRelease | null) {
  const d = SUPPORTED.find((s) => s.id === id);
  if (!d) return null;
  const reference = references.get(d.id);
  const release = releases
    ? ("boards" in releases ? pickBoardRelease(releases, d.boards) : (d.boards.includes(releases.board) ? releases : null))
    : null;
  const downloads = d.variants
    ? d.variants
        .map((v) => ({
          id: v.id,
          release: releases && "boards" in releases ? pickBoardRelease(releases, v.boards) : (v.boards.some((b) => release?.board === b) ? release : null),
        }))
        .filter((item): item is { id: string; release: OsBoardRelease } => item.release !== null)
    : (release ? [{ id: d.deck, release }] : []);
  return {
    id: d.id,
    name: d.name,
    maker: d.maker,
    form: d.form,
    body: d.body,
    rgb: Boolean(d.rgb),
    deck: d.deck,
    selectMode: d.selectMode,
    verified: d.verified,
    dtb: d.dtb,
    specs: d.specs,
    panels: d.panels,
    boards: [...d.boards],
    image: d.image,
    slot: d.slot,
    /** The other handhelds the same image boots. */
    sharesImage: SUPPORTED.filter((s) => s.id !== d.id && s.image === d.image).map((s) => s.name),
    wiki: reference?.wiki ?? null,
    space: reference?.space ?? null,
    release,
    downloads,
  };
}
