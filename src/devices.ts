/**
 * Devices: every handheld we know of, and for each supported handheld what writing a released Gizlet
 * OS image to its card needs. Signed-in users press "I want it" on handhelds that are not supported
 * yet (the `wants` table). The pages are public/static/app/views/install.js (pick a handheld, or vote
 * for one) and handheld.js (that handheld's four-step guide).
 */
import type { Env } from "./env";
import catalogData from "./handheld-catalog.json";
import { boardReleaseFor, type OsBoardsRelease } from "./os-release";

export type Status = "supported" | "wanted";
type PortProgress = "developing" | "voting" | "unpicked";
interface Port {
  progress: PortProgress;
  estimated_release_date: string | null;
}
export type DeviceView = PortProgress | "released";

export interface CatalogEntry {
  id: string;
  name: string;
  maker?: string;
  soc?: string;
  screen?: string;
  wiki?: string;
  space?: string;
}

export interface Handheld extends CatalogEntry {
  maker: string;
  soc: string;
  screen: string;
  status: Status;
}

interface Supported extends Handheld {
  status: "supported";
  /** Body colour of the drawing: a class in site.css. */
  body: string;
  specs: { soc: string; cpu: string; gpu: string; ram: string; screen: string; storage: string };
  /** The screens the current image drives: keys of `devices.panels` in public/static/app/i18n. */
  panels: string[];
  /** The release manifest's boards (src/os-release.ts) whose card image boots it. */
  boards: string[];
  /** The image's name in the desktop app's list; handhelds with the same one share it. */
  image: string;
  /** The card slot the system card goes in, as printed on the shell. */
  slot: string;
}

/**
 * The RK3326 image selects the board's device tree at boot. On boards with multiple
 * supported displays the kernel probes the panel ID. See gizlet/os, soc/rockchip/rk3326.
 */
export const SUPPORTED: Supported[] = [
  {
    id: "r36s",
    name: "R36S",
    maker: "Game Console",
    soc: "Rockchip RK3326",
    screen: '3.5", 640×480',
    status: "supported",
    body: "body-smoke",
    specs: {
      soc: "Rockchip RK3326",
      cpu: "4× Cortex-A35, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB DDR3L",
      screen: '3.5", 640×480 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["v30p4", "panel0", "variants"],
    boards: ["rockchip.rk3326", "gameconsole.r36", "gameconsole.r36s"],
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
    body: "body-sky",
    specs: {
      soc: "Rockchip RK3326",
      cpu: "4× Cortex-A35, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB",
      screen: '4.5", 1024×768 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["max2"],
    boards: ["rockchip.rk3326", "gameconsole.r36"],
    image: "R36",
    slot: "TF1",
  },
  {
    id: "rg35xxplus",
    name: "RG35XX Plus",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '3.5", 640×480',
    status: "supported",
    body: "body-mint",
    specs: {
      soc: "Allwinner H700",
      cpu: "4× Cortex-A53, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB LPDDR4",
      screen: '3.5", 640×480 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["h700plus"],
    boards: ["allwinner.h700"],
    image: "H700",
    slot: "TF1",
  },
  {
    id: "rg40xxh",
    name: "RG40XX H",
    maker: "Anbernic",
    soc: "Allwinner H700",
    screen: '4", 640×480',
    status: "supported",
    body: "body-sun",
    specs: {
      soc: "Allwinner H700",
      cpu: "4× Cortex-A53, 1.5 GHz",
      gpu: "Mali-G31 MP2",
      ram: "1 GB LPDDR4",
      screen: '4", 640×480 IPS',
      storage: "microSD (TF1)",
    },
    panels: ["h700rg40"],
    boards: ["allwinner.h700"],
    image: "H700",
    slot: "TF1",
  },
  {
    id: "trimui-brick-pro",
    name: "TRIMUI Brick Pro",
    maker: "TRIMUI",
    soc: "Allwinner A133P",
    screen: '3.95", 1024×768',
    status: "supported",
    body: "body-coral",
    specs: {
      soc: "Allwinner A133P",
      cpu: "4× Cortex-A53, 1.8 GHz",
      gpu: "PowerVR GE8300",
      ram: "1 GB LPDDR3",
      screen: '3.95", 1024×768 IPS',
      storage: "microSD (TF)",
    },
    panels: ["brickpro"],
    boards: ["allwinner.a133"],
    image: "A133",
    slot: "TF",
  },
];

/** Handhelds people can ask for. Specs only where they are the same across units. */
const WANTED: Handheld[] = [
  { id: "r35s", name: "R35S", maker: "Game Console", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "r36h", name: "R36H", maker: "Game Console", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "k36", name: "K36", maker: "Kinhank", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "rg351p", name: "RG351P", maker: "Anbernic", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "rg351m", name: "RG351M", maker: "Anbernic", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "rg351v", name: "RG351V", maker: "Anbernic", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "oga", name: "ODROID-GO Advance", maker: "Hardkernel", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "ogs", name: "ODROID-GO Super", maker: "Hardkernel", soc: "Rockchip RK3326", screen: '5", 854×480', status: "wanted" },
  { id: "rgb10", name: "RGB10", maker: "Powkiddy", soc: "Rockchip RK3326", screen: '3.5", 480×320', status: "wanted" },
  { id: "rgb20s", name: "RGB20S", maker: "Powkiddy", soc: "Rockchip RK3326", screen: '3.5", 640×480', status: "wanted" },
  { id: "rg353v", name: "RG353V", maker: "Anbernic", soc: "Rockchip RK3566", screen: '3.5", 640×480', status: "wanted" },
  { id: "rgb30", name: "RGB30", maker: "Powkiddy", soc: "Rockchip RK3566", screen: '4", 720×720', status: "wanted" },
  { id: "trimui-brick-hammer-pro-u", name: "TRIMUI Brick Hammer Pro U", maker: "TRIMUI", soc: "Qualcomm Snapdragon G2 Gen 1", screen: '3.95", 1024×768', status: "wanted" },
];

export const HANDHELDS: Handheld[] = [...SUPPORTED, ...WANTED];

const references = new Map<string, CatalogEntry>(catalogData.map((entry) => [entry.id, entry]));
const tracked = new Map(HANDHELDS.map((entry) => [entry.id, entry]));
export const findHandheld = (id: string) => tracked.get(id);
export const findCatalogHandheld = (id: string) => tracked.get(id) ?? references.get(id);

const catalog: CatalogEntry[] = [
  ...HANDHELDS,
  ...catalogData.filter((entry) => !tracked.has(entry.id)),
];
const CATALOG_PAGE_SIZE = 40;

/** How many accounts want each handheld. */
export async function wantCounts(env: Env): Promise<Map<string, number>> {
  const { results } = await env.DB.prepare("SELECT handheld, COUNT(*) AS n FROM wants GROUP BY handheld").all<{ handheld: string; n: number }>();
  return new Map(results.map((r) => [r.handheld, r.n]));
}

export async function portProgress(env: Env): Promise<Map<string, Port>> {
  const { results } = await env.DB.prepare("SELECT handheld, progress, estimated_release_date FROM handheld_ports").all<Port & { handheld: string }>();
  return new Map(results.map(({ handheld, ...port }) => [handheld, port]));
}

export function handheldStatus(id: string, ports: ReadonlyMap<string, Port>): DeviceView {
  if (findHandheld(id)?.status === "supported") return "released";
  return ports.get(id)?.progress ?? (tracked.has(id) ? "voting" : "unpicked");
}

export function handheldJson(entry: CatalogEntry, wants: number, ports: ReadonlyMap<string, Port>) {
  const { id, name, maker = "", soc = "", screen = "" } = entry;
  return { id, name, maker, soc, screen, status: handheldStatus(id, ports), wants };
}

/** Whether any of these needs the latest Gizlet OS release (src/os-release.ts) for its download. */
export const needsOsRelease = (entries: readonly CatalogEntry[]) => entries.some((entry) => SUPPORTED.some((s) => s.id === entry.id));
export const needsR36Release = needsOsRelease;

/** The card image a handheld downloads: the release's matching board image, if present. */
export function handheldImage(entry: CatalogEntry, release: OsBoardsRelease | null) {
  const supported = SUPPORTED.find((s) => s.id === entry.id);
  return supported ? (boardReleaseFor(release, supported.boards)?.image ?? null) : null;
}

const haystack = (h: CatalogEntry) => [h.name, h.maker, h.soc, h.id, references.get(h.id)?.name].filter(Boolean).join(" ").toLowerCase();

export function deviceView(status: string | undefined): DeviceView | undefined {
  switch (status) {
    case "released": case "supported": return "released";
    case "developing": case "development": return "developing";
    case "voting": case "all": case "wanted": return "voting";
    case "unpicked": case "catalog": return "unpicked";
  }
}

export function listHandhelds(
  view: DeviceView | "tracked",
  query: { q?: string; page?: string },
  wants: ReadonlyMap<string, number>,
  ports: ReadonlyMap<string, Port>,
  keepUnmatched = false,
) {
  const q = (query.q ?? "").trim().slice(0, 60);
  const needle = q.toLowerCase();
  const matches = (entry: CatalogEntry) => !needle || haystack(entry).includes(needle);
  const source = view === "tracked" ? HANDHELDS : catalog.filter((entry) => handheldStatus(entry.id, ports) === view);
  const ranked = source.toSorted((first, second) => (wants.get(second.id) ?? 0) - (wants.get(first.id) ?? 0));
  const entries = keepUnmatched ? ranked : ranked.filter(matches);
  const pages = view === "unpicked" ? Math.max(1, Math.ceil(entries.length / CATALOG_PAGE_SIZE)) : 1;
  const requested = /^[1-9][0-9]*$/.test(query.page ?? "") ? Number(query.page) : 1;
  const page = Math.min(requested, pages);
  const rows = view === "unpicked" ? entries.slice((page - 1) * CATALOG_PAGE_SIZE, page * CATALOG_PAGE_SIZE) : entries;
  return { q, matches, rows, page, pages, total: entries.length };
}

/** The views of the Install page's list: the handhelds not supported yet. The supported ones are its cards. */
type ListView = Exclude<DeviceView, "released">;

/**
 * The Install page (public/static/app/views/install.js): the supported handhelds, each opening its
 * guide, and the list of the others to vote for, "voting" unless `?status=` asks for another.
 */
export function installData(
  query: { q?: string; status?: string; page?: string },
  wants: ReadonlyMap<string, number>,
  ports: ReadonlyMap<string, Port>,
) {
  const asked = deviceView(query.status);
  const view: ListView = asked && asked !== "released" ? asked : "voting";
  const isCatalog = view === "unpicked";
  const { q, matches, rows, page, pages } = listHandhelds(view, query, wants, ports, !isCatalog);
  return {
    view,
    q,
    page,
    pages,
    isCatalog,
    supported: SUPPORTED.length,
    total: catalog.length,
    handhelds: SUPPORTED.map(({ id, name, maker, screen, body }) => ({ id, name, maker, screen, body })),
    shown: rows.some(matches),
    rows: rows.map((h) => {
      const reference = references.get(h.id);
      return {
        id: h.id,
        name: h.name,
        maker: h.maker && !h.name.toLowerCase().startsWith(`${h.maker.toLowerCase()} `) ? h.maker : "",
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
export function handheldData(id: string, release: OsBoardsRelease | null) {
  const d = SUPPORTED.find((s) => s.id === id);
  if (!d) return null;
  const reference = references.get(d.id);
  return {
    id: d.id,
    name: d.name,
    maker: d.maker,
    body: d.body,
    specs: d.specs,
    panels: d.panels,
    boards: d.boards,
    image: d.image,
    slot: d.slot,
    /** The other handhelds the same image boots. */
    sharesImage: SUPPORTED.filter((s) => s.id !== d.id && s.image === d.image).map((s) => s.name),
    wiki: reference?.wiki ?? null,
    space: reference?.space ?? null,
    release: boardReleaseFor(release, d.boards),
  };
}
