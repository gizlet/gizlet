/**
 * `gizlet.toml`, the file a developer writes at the root of a gizlet's repository
 * (docs/gizlet-toml.md). The registry reads it at a release's tag.
 */
import { parse as parseToml } from "smol-toml";
import { canonicalCategory, EMULATOR, findGenre, GENRES, inGenre, LAUNCHER, LAUNCHER_PERMISSIONS, subcategoryIds } from "./categories.ts";
import { hostedRef, HOSTED_HOST, refOfKey } from "./repo.ts";

export type Tier = "lite" | "full";
/** What a gizlet's packages are: `app` (foreground programs and games), `service` (background), or `runtime` (shared/runner dependencies). */
export type Kind = "app" | "service" | "runtime";
export const KINDS: readonly Kind[] = ["app", "service", "runtime"];
/** Kinds exposed in public catalog discovery (`Explore`, `/api/v1/featured`, `/api/v1/gizlets`). */
export const DISCOVERY_KINDS: readonly Kind[] = ["app", "service"];
/** How an app is presented in the store. Services and runtimes have none. */
export const CATEGORIES = ["game", "app"] as const;
export type Category = (typeof CATEGORIES)[number];
/** Top-level runtime platform classifications for `kind = "app"` (games and apps). */
export const GAME_PLATFORMS = [
  "native", "port", "portmaster",
  "nes", "snes", "gb", "gba", "pce", "wswan", "psp", "dc", "naomi", "atomiswave",
  "fbneo", "neogeo", "mame",
  "md", "sms", "gg", "sega32x", "segacd", "saturn",
  "psx", "n64", "nds",
  "atari2600", "lynx", "ngp", "msx", "vb", "gw", "pico8",
  "dos", "j2me", "openbor", "easyrpg",
] as const;
export type BuiltinGamePlatform = (typeof GAME_PLATFORMS)[number];
/** Runtime platform identifier for `kind = "app"` (backed by the `platforms` table; `GAME_PLATFORMS` holds the built-in defaults). */
export type GamePlatform = string;

/** Whether a gizlet requires at least one user-supplied local asset (`download = false`, `required !== false`). */
export function specRequiresLocalAssets(spec: Pick<GizletToml, "assets">): boolean {
  return (spec.assets ?? []).some((a) => a.download === false && a.required !== false);
}

/** Aliases used by the handheld and common ROM directory names. GBC and GB share one catalog. */
export function platformAlias(value?: string) {
  switch (value) {
    case "fc": case "famicom": case "红白机": case "紅白機": return "nes";
    case "sfc": case "超任": return "snes";
    case "gbc": case "gameboy": case "gameboycolor": return "gb";
    case "gameboyadvance": return "gba";
    case "pcengine": case "pc-engine": return "pce";
    case "wonderswan": case "wsc": case "wonderswancolor": return "wswan";
    case "dreamcast": return "dc";
    case "playstationportable": return "psp";
    case "cps1": case "cps2": case "cps3": case "arcade": case "varcade": case "fba": case "fbalpha": return "fbneo";
    case "neo-geo": return "neogeo";
    case "megadrive": case "mega-drive": case "genesis": case "sega-genesis": return "md";
    case "mastersystem": case "master-system": return "sms";
    case "gamegear": case "game-gear": return "gg";
    case "32x": case "sega-32x": return "sega32x";
    case "megacd": case "mega-cd": case "sega-cd": return "segacd";
    case "segasaturn": case "sega-saturn": return "saturn";
    case "ps1": case "ps": case "psone": case "playstation": return "psx";
    case "nintendo64": case "nintendo-64": return "n64";
    case "ds": case "nintendods": case "nintendo-ds": return "nds";
    case "atari-2600": case "2600": return "atari2600";
    case "atarilynx": case "atari-lynx": return "lynx";
    case "ngpc": case "neogeopocket": case "neogeo-pocket": return "ngp";
    case "msx1": case "msx2": case "msx2+": return "msx";
    case "virtualboy": case "virtual-boy": return "vb";
    case "gameandwatch": case "game-and-watch": return "gw";
    case "pico-8": return "pico8";
    case "dosbox": case "msdos": case "ms-dos": return "dos";
    case "java": return "j2me";
    default: return value;
  }
}

export type AssetKind = "dir" | "file";
export const ASSET_KINDS: readonly AssetKind[] = ["dir", "file"];

export interface DetectCheck {
  /** Required in `dir` mode (must appear in the rule's `files`); forbidden in `file` mode. */
  file?: string;
  min_bytes?: number;
  max_bytes?: number;
  offset?: number;
  equals?: string | string[];
  contains?: string;
  head_bytes?: number;
  zip_entries?: string[];
  head_sha256?: string[];
}

export interface DetectRule {
  /** `dir` mode only: Steam AppID for desktop library lookup. */
  steam_app_id?: number;
  /** `dir` mode only: candidate directory names (case-insensitive single segments). */
  dirs?: string[];
  /** `dir` mode required: 1..16 normalized relative paths that must all exist as non-empty regular files. */
  files?: string[];
  /** `dir` mode only: normalized relative paths whose presence excludes the directory. */
  exclude?: string[];
  /** `dir` mode only: normalized relative subpath mounted instead of the matched directory root. */
  root?: string;
  /** `file` mode required: 1..8 lowercase dot-prefixed file extensions (e.g. `.gba`, `.iso`). */
  extensions?: string[];
  /** `file` mode only: 64-hex lowercase SHA-256 whitelist (for small files <= 64 MiB). */
  sha256?: string[];
  /** Optional O(1) read-only verification checks (<= 4). */
  checks?: DetectCheck[];
}

export interface AssetSpec {
  /** Shared asset slot identifier (`^[a-z0-9][a-z0-9._-]{0,31}$`), unique within gizlet.toml. */
  name: string;
  /** Relative POSIX mount path under the app root (`""` mounts at the app root; non-empty for `kind = "file"`). */
  mount: string;
  /** The release asset archive `<id>-assets-<name>.gzla` for hosted (`download !== false`) slots, or `""` for local-only (`download = false`) slots. */
  file: string;
  /** Slot resource kind (`"dir"` default, or `"file"`). Omitted when `"dir"` to keep Schema 4 specs unchanged. */
  kind?: AssetKind;
  /** Whether hosted as `.gzla` (`true` default) or local-only (`false`). Omitted when `true`. */
  download?: boolean;
  /** Whether required to launch (`true` default) or optional DLC (`false`). Omitted when `true`. */
  required?: boolean;
  /** Whether this local file slot defines a generic platform-wide ROM auto-discovery descriptor (`false` default). */
  generic?: boolean;
  /** Display title in Launcher asset slot lists (max 80 chars). */
  title?: string;
  /** Localized display titles keyed by language tag (max 80 chars each). */
  titles?: Record<string, string>;
  /** Up to 4 declarative local detection rules (`[[assets.detect]]`). */
  detect?: DetectRule[];
}

/**
 * Split capability level stored in `packages.split`:
 *   0 = single package (Schema 1-3)
 *   1 = required hosted split `.gzla` packs (Schema 4)
 *   2 = Schema 5 asset slots (optional DLC, local unhosted, file kind, title/titles, or detect rules)
 */
export type SplitLevel = 0 | 1 | 2;

/** Whether an `[[assets]]` slot uses any Schema 5 feature beyond Schema 4 defaults. */
export function assetUsesSchema5(
  a: Pick<AssetSpec, "kind" | "download" | "required" | "generic" | "title" | "titles" | "detect">,
): boolean {
  return (
    (a.kind ?? "dir") !== "dir" ||
    (a.download ?? true) !== true ||
    (a.required ?? true) !== true ||
    Boolean(a.generic) ||
    Boolean(a.title) ||
    Boolean(a.titles && Object.keys(a.titles).length > 0) ||
    Boolean(a.detect && a.detect.length > 0)
  );
}

/** Whether a slot can be locally mounted at runtime (`download = false` or declares `[[assets.detect]]`). */
export function isLocalMountableAsset(a: Pick<AssetSpec, "download" | "detect">): boolean {
  return a.download === false || Boolean(a.detect && a.detect.length > 0);
}

/** Whether two normalized mount paths are identical or ancestor/descendant of each other (case/NFC-folded). */
export function mountsOverlap(a: string, b: string): boolean {
  const la = a.normalize("NFC").toLowerCase();
  const lb = b.normalize("NFC").toLowerCase();
  if (la === lb || la === "" || lb === "") return true;
  return la.startsWith(`${lb}/`) || lb.startsWith(`${la}/`);
}

/** Compute `packages.split` (0, 1, or 2) from the assets referenced by `pkg`. */
export function packageSplitLevel(spec: Pick<GizletToml, "assets">, pkg: Pick<PackageSpec, "assets">): SplitLevel {
  const names = pkg.assets ?? [];
  if (!names.length) return 0;
  const byName = new Map((spec.assets ?? []).map((a) => [a.name, a]));
  for (const name of names) {
    const a = byName.get(name);
    if (a && assetUsesSchema5(a)) return 2;
  }
  return 1;
}

/** Minimum compatible manifest.json schema (4 or 5) for a package with `assets`, or null when it references none. */
export function packageAssetsSchema(spec: Pick<GizletToml, "assets">, pkg: Pick<PackageSpec, "assets">): 4 | 5 | null {
  const level = packageSplitLevel(spec, pkg);
  return level === 2 ? 5 : level === 1 ? 4 : null;
}

/** Parse `?split=` query parameter into capability level (`"2"` -> 2, `"1"` -> 1, omitted/other -> 0). */
export function parseSplitQuery(value: string | undefined | null): SplitLevel {
  if (value === "2") return 2;
  if (value === "1") return 1;
  return 0;
}

/** Parse JSON body `split` field into capability level (`2` -> 2, `true` or `1` -> 1, omitted/other -> 0). */
export function parseSplitBody(value: unknown): SplitLevel {
  if (value === 2) return 2;
  if (value === true || value === 1) return 1;
  return 0;
}

export interface PackageSpec {
  target: string;
  tier: Tier;
  /** The executable's path inside the package (or inside `rootfs`/`payload`, or a mounted `.gzla` when using `runner`); optional for `runtime`. */
  entry?: string;
  /** A service's settings program inside the package, which the launcher's page for it runs; only when declared. */
  settings?: string;
  /** A SquashFS root filesystem inside the package, which the OS mounts read-only; required for `runtime`, optional for `app`. */
  rootfs?: string;
  /** The kernel capabilities a service runs with (CAPABILITIES); only when it declares any. */
  capabilities?: Capability[];
  /** An app's runner runtime source key (`github.com/<owner>/<repo>` or `gizlet.io/<owner>/<slug>`); only for `app`. */
  runner?: string;
  /** Deduplicated runtime dependency source keys; only for `app` or `runtime`. */
  runtimes?: string[];
  /** Static arguments passed to the runner; only for `app` with `runner`. */
  args?: string[];
  /** Canonical path to a SquashFS payload inside the `.gzl` package; only for `app` with `runner`. */
  payload?: string;
  /** Single-segment mount filenames for a `runtime` SquashFS rootfs (e.g. `frt_3.5.2.squashfs`). */
  mount_names?: string[];
  /** Shared asset pack names referenced from top-level `[[assets]]`, in declared order (Schema 4). */
  assets?: string[];
  /** The release asset: `<id>-<version>-<target>-<tier>.gzl`. */
  file: string;
}

/** Combined, deduplicated runtime dependencies of a package (`runner` auto-included alongside `runtimes`). */
export function packageDependencies(p: Pick<PackageSpec, "runner" | "runtimes">): string[] {
  return [...new Set([...(p.runner ? [p.runner] : []), ...(p.runtimes ?? [])])];
}

/**
 * The only kernel capabilities a service may declare: network ones. Apps and services run as their
 * own unprivileged users on Gizlet OS, and a service gets these and nothing else.
 */
export const CAPABILITIES = ["CAP_NET_ADMIN", "CAP_NET_BIND_SERVICE", "CAP_NET_RAW"] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * Why a package's `rootfs` or `capabilities` is not allowed for a gizlet of `kind`, or null:
 * `rootfs` (apps only) must be a canonical path inside the package, `capabilities` (services only)
 * a list of CAPABILITIES without repeats. `field` starts each message: `packages[0].` for
 * gizlet.toml, `manifest.json ` for a package's manifest. Whether `rootfs` is a file in the package
 * is for the package's checks (src/check.ts).
 */
export function privilegeProblem(kind: Kind, p: { rootfs?: unknown; capabilities?: unknown }, field: string): string | null {
  if (kind === "runtime" && p.rootfs === undefined) {
    return `${field}rootfs is required for runtimes`;
  }
  if (p.rootfs !== undefined) {
    if (kind === "service") return `${field}rootfs is for apps and runtimes; a service has no root filesystem of its own`;
    if (typeof p.rootfs !== "string" || !isPackagePath(p.rootfs)) return `${field}rootfs ${JSON.stringify(p.rootfs)} is not a canonical path inside the package`;
  }
  if (p.capabilities !== undefined) {
    if (kind !== "service") return `${field}capabilities is for services; ${kind === "runtime" ? "a runtime" : "an app"} runs with none`;
    if (!Array.isArray(p.capabilities)) return `${field}capabilities must be a list of ${CAPABILITIES.join(", ")}`;
    const seen = new Set<unknown>();
    for (const [i, c] of p.capabilities.entries()) {
      if (!CAPABILITIES.includes(c as Capability)) {
        return `${field}capabilities[${i}] ${JSON.stringify(c)} is not allowed; a service may only declare ${CAPABILITIES.join(", ")}`;
      }
      if (seen.has(c)) return `${field}capabilities lists ${c} twice`;
      seen.add(c);
    }
  }
  return null;
}

/** Whether `s` is a canonical lowercase Gizlet source key (`github.com/<o>/<r>` or `gizlet.io/<o>/<s>`). */
export function isSourceKey(s: unknown): s is string {
  if (typeof s !== "string" || !s) return false;
  const r = refOfKey(s);
  return Boolean(r && r.key === s && !s.endsWith(".git"));
}

/** Single-segment mount filename: non-empty, <= 200 chars, no `/`, `\`, `:`, control chars, `.`, or `..`. */
export function isMountName(s: unknown): s is string {
  return typeof s === "string" && isPackagePath(s) && !s.includes("/") && !s.includes("..") && !/[\u0000-\u001f\u007f]/.test(s);
}

/**
 * Why a package or manifest's Schema 3 fields (`runner`, `runtimes`, `args`, `payload`, `mount_names`)
 * are invalid for `kind`, or null when valid.
 */
export function schema3PackageProblem(
  kind: Kind,
  p: { runner?: unknown; runtimes?: unknown; args?: unknown; payload?: unknown; mount_names?: unknown },
  field: string,
): string | null {
  if (p.runner !== undefined) {
    if (kind !== "app") return `${field}runner is only for apps`;
    if (!isSourceKey(p.runner)) return `${field}runner must be a lowercase source key (github.com/<owner>/<repo> or gizlet.io/<owner>/<slug>)`;
  }
  if (p.runtimes !== undefined) {
    if (kind === "service") return `${field}runtimes is only for apps and runtimes`;
    if (!Array.isArray(p.runtimes) || p.runtimes.length > 16) return `${field}runtimes must be a list of at most 16 source keys`;
    for (const [i, rt] of p.runtimes.entries()) {
      if (!isSourceKey(rt)) return `${field}runtimes[${i}] must be a lowercase source key (github.com/<owner>/<repo> or gizlet.io/<owner>/<slug>)`;
    }
  }
  if (p.args !== undefined) {
    if (kind !== "app") return `${field}args is only for apps`;
    if (p.runner === undefined) return `${field}args requires runner`;
    if (!Array.isArray(p.args) || p.args.length > 32) return `${field}args must be a list of at most 32 strings`;
    for (const [i, arg] of p.args.entries()) {
      if (typeof arg !== "string" || arg.length > 1024) return `${field}args[${i}] must be a string of at most 1024 characters`;
    }
  }
  if (p.payload !== undefined) {
    if (kind !== "app") return `${field}payload is only for apps`;
    if (p.runner === undefined) return `${field}payload requires runner`;
    if (typeof p.payload !== "string" || !isPackagePath(p.payload)) {
      return `${field}payload ${JSON.stringify(p.payload)} is not a canonical path inside the package`;
    }
  }
  if (p.mount_names !== undefined) {
    if (kind !== "runtime") return `${field}mount_names is only for runtimes`;
    if (!Array.isArray(p.mount_names) || p.mount_names.length > 16) return `${field}mount_names must be a list of at most 16 filenames`;
    for (const [i, name] of p.mount_names.entries()) {
      if (!isMountName(name)) return `${field}mount_names[${i}] ${JSON.stringify(name)} must be a single-segment filename without / or ..`;
    }
  }
  return null;
}

export interface GizletToml {
  id: string;
  name: string;
  names: Record<string, string>;
  version: string;
  description: string | null;
  descriptions: Record<string, string>;
  /** `app` for apps, and for every release indexed before kinds existed. */
  kind: Kind;
  /** `app` for a service, which has no category of its own; the API shows none for it. */
  category: Category;
  /** Canonical subcategory IDs, stored under the registry's existing tags key. */
  tags: string[];
  color: string | null;
  license: string | null;
  runtime: number;
  /** The developer's site and social accounts, keyed by LINK_KINDS, in that order. */
  links: Record<string, string>;
  /** Repository paths at the release tag. */
  icon: string | null;
  cover: string | null;
  /** A tile repeated across the top of the gizlet's page, drawn at half its pixel size. */
  pattern: string | null;
  screenshots: string[];
  /** Long description per language: repository paths of Markdown files. */
  about: Record<string, string>;
  controls: Control[];
  /** Optional shared asset packs (`[[assets]]`), referenced by one or more `[[packages]]` entries. */
  assets?: AssetSpec[];
  packages: PackageSpec[];
  /** `publish = false` in gizlet.toml keeps the gizlet out of store discovery; absent means true. */
  publish?: false;
  web_play?: true;
  /** A hosted gizlet's key (`gizlet.io/<owner>/<slug>`, src/hosted.ts): this project is published by uploading it there. */
  hosted?: string;
  /**
   * What an app keeps doing once Gizlet OS sends it to the background: `audio` keeps it playing
   * from the home screen. Left out when none, so releases indexed before it keep the same spec.
   */
  background?: Background[];
  /**
   * What an app may ask of Gizlet OS beyond what every app may, each once a profile grants it, in
   * gizlet.toml's order. Left out when none, so releases indexed before it keep the same spec.
   */
  permissions?: Permission[];
  /** Optional Linux desktop session host mode (`"guarded"` or `"container"`); only for `kind = "app"`. */
  desktop_session?: DesktopSession;
  /** Optional runtime platform (`native`, `port`, `portmaster`, `nes`, ...); only for `kind = "app"`. */
  platform?: GamePlatform;
}

/** What an app may declare in `background`: only `audio`. Services always run in the background. */
export const BACKGROUNDS = ["audio"] as const;
export type Background = (typeof BACKGROUNDS)[number];

/** Linux desktop session host modes an app may opt into on Gizlet OS. */
export const DESKTOP_SESSIONS = ["guarded", "container"] as const;
export type DesktopSession = (typeof DESKTOP_SESSIONS)[number];

/**
 * What an app may declare in `permissions` (docs/gizlet-toml.md#permissions): installed apps, starting
 * them, the device's status, the built-in Launcher's pages, device controls, removable storage,
 * every app's saves, local packages, stateless local asset scanning and Store installs. Gizlet OS
 * refuses a package that declares anything else.
 */
export const PERMISSIONS = ["apps.read", "apps.launch", "status.read", "system.open", "device.control", "fs.external", "saves.manage", "packages.manage", "assets.scan", "store.install"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const BUTTONS = ["dpad", "a", "b", "x", "y", "l", "r", "start", "select"] as const;
export interface Control {
  button: (typeof BUTTONS)[number];
  action: string;
  actions: Record<string, string>;
}

/**
 * Links a gizlet may give, in the order the store shows them. `hosts` are the only hosts a link
 * of that kind may point at, so a link labelled Discord leads to Discord; `website` and
 * `mastodon` (any instance) may point anywhere. Names are the services' own.
 */
export const LINK_KINDS: readonly { key: string; name: string; hosts?: string[] }[] = [
  { key: "website", name: "Website" },
  { key: "x", name: "X", hosts: ["x.com", "twitter.com"] },
  { key: "bluesky", name: "Bluesky", hosts: ["bsky.app"] },
  { key: "mastodon", name: "Mastodon" },
  { key: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  { key: "twitch", name: "Twitch", hosts: ["twitch.tv"] },
  { key: "discord", name: "Discord", hosts: ["discord.gg", "discord.com"] },
  { key: "bilibili", name: "Bilibili", hosts: ["bilibili.com", "b23.tv"] },
  { key: "weibo", name: "Weibo", hosts: ["weibo.com"] },
  { key: "xiaohongshu", name: "小红书", hosts: ["xiaohongshu.com", "xhslink.com"] },
  { key: "douyin", name: "抖音", hosts: ["douyin.com", "iesdouyin.com"] },
  { key: "tiktok", name: "TikTok", hosts: ["tiktok.com"] },
  { key: "itch", name: "itch.io", hosts: ["itch.io"] },
  { key: "steam", name: "Steam", hosts: ["store.steampowered.com", "steamcommunity.com"] },
  { key: "patreon", name: "Patreon", hosts: ["patreon.com"] },
  { key: "kofi", name: "Ko-fi", hosts: ["ko-fi.com"] },
  { key: "afdian", name: "爱发电", hosts: ["afdian.com", "afdian.net"] },
];

/** gizlet.toml is missing a field, has a wrong one, or is not TOML. */
export class IndexError extends Error {}

const ASSET = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}$/;
const PATH_PART = /^[A-Za-z0-9._+-]+$/;
const ID = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;
export const TARGET = /^[a-z0-9_]+(-[a-z0-9_.]+){2,3}$/;
export const COLOR = /^#[0-9a-fA-F]{6}$/;
const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const IMAGE = /\.(png|jpe?g|webp)$/i;
/** The largest package the registry accepts and mirrors. */
export const MAX_PACKAGE_BYTES = 2 * 1024 * 1024 * 1024;
/** The default per-user cap for the combined compressed `.gzl` packages in one app release. */
export const DEFAULT_APP_PACKAGE_LIMIT_BYTES = 100 * 1024 * 1024;
/** The largest configurable cap, matching 32 packages at the current per-package maximum. */
export const MAX_APP_PACKAGE_LIMIT_BYTES = 32 * MAX_PACKAGE_BYTES;
export const MAX_TOML_BYTES = 64 * 1024;

export function normalizeAppPackageLimit(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_APP_PACKAGE_LIMIT_BYTES ? n : DEFAULT_APP_PACKAGE_LIMIT_BYTES;
}

export function totalPackageBytes(sizes: readonly number[]): number {
  return sizes.reduce((total, size) => total + size, 0);
}
/** Runtimes a gizlet may ask for. */
export const RUNTIMES = [1];

/** A release asset name: one path segment. */
export function isAssetName(s: string): boolean {
  return ASSET.test(s) && !s.includes("..");
}

/** A canonical relative repository path: `/`-separated parts of `[A-Za-z0-9._+-]`, none `.` or `..`. */
export function isRepoPath(s: string): boolean {
  return s.length <= 200 && s.split("/").every((p) => PATH_PART.test(p) && p !== "." && p !== "..");
}

/** The release asset holding a package. */
export const packageFile = (id: string, version: string, target: string, tier: Tier) => `${id}-${version}-${target}-${tier}.gzl`;
/** Maximum number of `[[assets]]` packs a gizlet.toml may declare. */
export const MAX_ASSETS = 8;
/** Valid `[[assets]].name`: lower-case ASCII letters, digits, `.`, `_`, `-`, 1–32 chars. */
export const ASSET_PACK_NAME = /^[a-z0-9][a-z0-9._-]{0,31}$/;
/** The release asset holding a shared asset pack (version- and target-independent). */
export const assetFile = (id: string, name: string) => `${id}-assets-${name}.gzla`;

/**
 * Valid `[[assets]].mount`: empty string (app root) or a canonical relative POSIX path that does
 * not touch the reserved `.gizlet` metadata directory or contain control characters.
 */
export function isAssetMount(s: string): boolean {
  if (s === "") return true;
  if (!isPackagePath(s) || /[\u0000-\u001f\u007f]/.test(s)) return false;
  const first = s.split("/", 1)[0]!.normalize("NFC").toLowerCase();
  return first !== ".gizlet";
}

export const MAX_DETECT_RULES = 4;
const MAX_DETECT_DIRS = 8;
const MAX_DETECT_FILES = 16;
const MAX_DETECT_EXCLUDE = 8;
const MAX_DETECT_EXTENSIONS = 8;
const MAX_DETECT_SHA256 = 16;
const MAX_DETECT_CHECKS = 4;
const MAX_DETECT_OFFSET = 1024 * 1024;
const MAX_DETECT_LITERAL_BYTES = 64;
const MAX_DETECT_EQUALS_ITEMS = 16;
const MAX_DETECT_HEAD_BYTES = 65536;
const MAX_DETECT_ZIP_ENTRIES = 8;
const SHA256_LOWER = /^[0-9a-f]{64}$/;
const DETECT_EXT = /^\.[a-z0-9][a-z0-9._+-]{0,15}$/;
const UTF8_ENC = new TextEncoder();

/** Normalized relative POSIX path for `[[assets.detect]]` (`files`, `exclude`, `root`, `zip_entries`). */
export function isDetectPath(s: unknown): s is string {
  return typeof s === "string" && isPackagePath(s) && !/[\u0000-\u001f\u007f]/.test(s);
}

/** Single-segment directory name for `[[assets.detect]].dirs` (spaces allowed, e.g. "GTA San Andreas"). */
function isDetectDirName(s: unknown): s is string {
  return (
    typeof s === "string" &&
    s.length > 0 &&
    s.length <= 200 &&
    s.trim().length > 0 &&
    !/[/\\:\u0000-\u001f\u007f]/.test(s) &&
    s !== "." &&
    s !== ".."
  );
}

function isDetectExtension(s: unknown): s is string {
  return typeof s === "string" && DETECT_EXT.test(s) && !s.includes("..") && !s.endsWith(".");
}

function detectLiteral(v: unknown, field: string): string {
  if (typeof v !== "string" || v.length === 0 || UTF8_ENC.encode(v).length > MAX_DETECT_LITERAL_BYTES) {
    throw new IndexError(`${field} must be a non-empty string of at most ${MAX_DETECT_LITERAL_BYTES} UTF-8 bytes`);
  }
  return v;
}

function parseDetectCheck(raw: unknown, field: string, kind: AssetKind, ruleFiles: readonly string[]): DetectCheck {
  if (!isTable(raw)) throw new IndexError(`${field} must be a table`);
  if (kind === "file" && raw.file !== undefined) {
    throw new IndexError(`${field}.file is only allowed when kind = "dir"`);
  }
  only(
    raw,
    field,
    kind === "dir"
      ? ["file", "min_bytes", "max_bytes", "offset", "equals", "contains", "head_bytes", "zip_entries", "head_sha256"]
      : ["min_bytes", "max_bytes", "offset", "equals", "contains", "head_bytes", "zip_entries", "head_sha256"],
  );

  const out: DetectCheck = {};
  if (kind === "dir") {
    if (typeof raw.file !== "string" || !isDetectPath(raw.file)) {
      throw new IndexError(`${field}.file must be a canonical relative path listed in files`);
    }
    if (!ruleFiles.includes(raw.file)) {
      throw new IndexError(`${field}.file ${JSON.stringify(raw.file)} must appear in the rule's files list`);
    }
    out.file = raw.file;
  }

  let hasCondition = false;
  if (raw.min_bytes !== undefined) {
    if (typeof raw.min_bytes !== "number" || !Number.isSafeInteger(raw.min_bytes) || raw.min_bytes < 0) {
      throw new IndexError(`${field}.min_bytes must be a non-negative integer`);
    }
    out.min_bytes = raw.min_bytes;
    hasCondition = true;
  }
  if (raw.max_bytes !== undefined) {
    if (typeof raw.max_bytes !== "number" || !Number.isSafeInteger(raw.max_bytes) || raw.max_bytes < 0) {
      throw new IndexError(`${field}.max_bytes must be a non-negative integer`);
    }
    out.max_bytes = raw.max_bytes;
    hasCondition = true;
  }
  if (out.min_bytes !== undefined && out.max_bytes !== undefined && out.min_bytes > out.max_bytes) {
    throw new IndexError(`${field}.min_bytes (${out.min_bytes}) must not exceed max_bytes (${out.max_bytes})`);
  }

  if (raw.offset !== undefined || raw.equals !== undefined) {
    if (raw.offset === undefined || raw.equals === undefined) {
      throw new IndexError(`${field}: offset and equals must be specified together`);
    }
    if (typeof raw.offset !== "number" || !Number.isSafeInteger(raw.offset) || raw.offset < 0 || raw.offset > MAX_DETECT_OFFSET) {
      throw new IndexError(`${field}.offset must be an integer between 0 and ${MAX_DETECT_OFFSET}`);
    }
    out.offset = raw.offset;
    if (typeof raw.equals === "string") {
      out.equals = detectLiteral(raw.equals, `${field}.equals`);
    } else if (Array.isArray(raw.equals) && raw.equals.length >= 1 && raw.equals.length <= MAX_DETECT_EQUALS_ITEMS) {
      const seen = new Set<string>();
      out.equals = raw.equals.map((item, j) => {
        const s = detectLiteral(item, `${field}.equals[${j}]`);
        if (seen.has(s)) throw new IndexError(`${field}.equals lists ${JSON.stringify(s)} twice`);
        seen.add(s);
        return s;
      });
    } else {
      throw new IndexError(`${field}.equals must be a non-empty string or a list of 1 to ${MAX_DETECT_EQUALS_ITEMS} strings`);
    }
    hasCondition = true;
  }

  if (raw.head_bytes !== undefined && raw.contains === undefined) {
    throw new IndexError(`${field}.head_bytes requires contains`);
  }
  if (raw.contains !== undefined) {
    out.contains = detectLiteral(raw.contains, `${field}.contains`);
    if (raw.head_bytes !== undefined) {
      if (typeof raw.head_bytes !== "number" || !Number.isSafeInteger(raw.head_bytes) || raw.head_bytes < 1 || raw.head_bytes > MAX_DETECT_HEAD_BYTES) {
        throw new IndexError(`${field}.head_bytes must be an integer between 1 and ${MAX_DETECT_HEAD_BYTES}`);
      }
      out.head_bytes = raw.head_bytes;
    }
    hasCondition = true;
  }

  if (raw.zip_entries !== undefined) {
    if (!Array.isArray(raw.zip_entries) || raw.zip_entries.length < 1 || raw.zip_entries.length > MAX_DETECT_ZIP_ENTRIES) {
      throw new IndexError(`${field}.zip_entries must be a list of 1 to ${MAX_DETECT_ZIP_ENTRIES} canonical relative paths`);
    }
    const seen = new Set<string>();
    out.zip_entries = raw.zip_entries.map((item, j) => {
      if (!isDetectPath(item)) throw new IndexError(`${field}.zip_entries[${j}] ${JSON.stringify(item)} is not a canonical relative path`);
      if (seen.has(item)) throw new IndexError(`${field}.zip_entries lists ${JSON.stringify(item)} twice`);
      seen.add(item);
      return item;
    });
    hasCondition = true;
  }

  if (raw.head_sha256 !== undefined) {
    if (!Array.isArray(raw.head_sha256) || raw.head_sha256.length < 1 || raw.head_sha256.length > MAX_DETECT_SHA256) {
      throw new IndexError(`${field}.head_sha256 must be a list of 1 to ${MAX_DETECT_SHA256} lowercase SHA-256 hex digests`);
    }
    const seen = new Set<string>();
    out.head_sha256 = raw.head_sha256.map((item, j) => {
      if (typeof item !== "string" || !SHA256_LOWER.test(item)) {
        throw new IndexError(`${field}.head_sha256[${j}] must be 64 lowercase hex characters`);
      }
      if (seen.has(item)) throw new IndexError(`${field}.head_sha256 lists ${item} twice`);
      seen.add(item);
      return item;
    });
    hasCondition = true;
  }

  if (!hasCondition) {
    throw new IndexError(`${field} must specify at least one condition (min_bytes/max_bytes, offset+equals, contains, zip_entries, or head_sha256)`);
  }
  return out;
}

function parseDetectRules(raw: unknown, field: string, kind: AssetKind, generic = false): DetectRule[] {
  const items = list(raw, field, MAX_DETECT_RULES);
  return items.map((entry, i): DetectRule => {
    const rf = `${field}[${i}]`;
    if (!isTable(entry)) throw new IndexError(`${rf} must be a table`);

    if (kind === "dir") {
      for (const bad of ["extensions", "sha256"] as const) {
        if (entry[bad] !== undefined) throw new IndexError(`${rf}.${bad} is only allowed when kind = "file"`);
      }
      only(entry, rf, ["steam_app_id", "dirs", "files", "exclude", "root", "checks"]);

      if (!Array.isArray(entry.files) || entry.files.length < 1 || entry.files.length > MAX_DETECT_FILES) {
        throw new IndexError(`${rf}.files must be a list of 1 to ${MAX_DETECT_FILES} canonical relative paths`);
      }
      const seenFiles = new Set<string>();
      const files = entry.files.map((item, j) => {
        if (!isDetectPath(item)) throw new IndexError(`${rf}.files[${j}] ${JSON.stringify(item)} is not a canonical relative path`);
        if (seenFiles.has(item)) throw new IndexError(`${rf}.files lists ${JSON.stringify(item)} twice`);
        seenFiles.add(item);
        return item;
      });

      const rule: DetectRule = { files };

      if (entry.steam_app_id !== undefined) {
        if (typeof entry.steam_app_id !== "number" || !Number.isSafeInteger(entry.steam_app_id) || entry.steam_app_id < 1) {
          throw new IndexError(`${rf}.steam_app_id must be a positive integer`);
        }
        rule.steam_app_id = entry.steam_app_id;
      }

      if (entry.dirs !== undefined) {
        const rawDirs = list(entry.dirs, `${rf}.dirs`, MAX_DETECT_DIRS);
        const seenDirs = new Set<string>();
        const dirs = rawDirs.map((item, j) => {
          if (!isDetectDirName(item)) throw new IndexError(`${rf}.dirs[${j}] ${JSON.stringify(item)} must be a single-segment directory name`);
          if (seenDirs.has(item)) throw new IndexError(`${rf}.dirs lists ${JSON.stringify(item)} twice`);
          seenDirs.add(item);
          return item;
        });
        if (dirs.length) rule.dirs = dirs;
      }

      if (entry.exclude !== undefined) {
        const rawExclude = list(entry.exclude, `${rf}.exclude`, MAX_DETECT_EXCLUDE);
        const seenExclude = new Set<string>();
        const exclude = rawExclude.map((item, j) => {
          if (!isDetectPath(item)) throw new IndexError(`${rf}.exclude[${j}] ${JSON.stringify(item)} is not a canonical relative path`);
          if (seenExclude.has(item)) throw new IndexError(`${rf}.exclude lists ${JSON.stringify(item)} twice`);
          seenExclude.add(item);
          return item;
        });
        if (exclude.length) rule.exclude = exclude;
      }

      if (entry.root !== undefined) {
        if (typeof entry.root !== "string" || (entry.root !== "" && !isDetectPath(entry.root))) {
          throw new IndexError(`${rf}.root ${JSON.stringify(entry.root)} must be empty or a canonical relative path`);
        }
        if (entry.root !== "") rule.root = entry.root;
      }

      if (entry.checks !== undefined) {
        const rawChecks = list(entry.checks, `${rf}.checks`, MAX_DETECT_CHECKS);
        const checks = rawChecks.map((c, j) => parseDetectCheck(c, `${rf}.checks[${j}]`, "dir", files));
        if (checks.length) rule.checks = checks;
      }

      return rule;
    }

    if (generic) {
      for (const bad of ["steam_app_id", "files", "root", "sha256"] as const) {
        if (entry[bad] !== undefined) {
          throw new IndexError(
            bad === "sha256"
              ? `${rf}.sha256 is not allowed when generic = true`
              : `${rf}.${bad} is only allowed when kind = "dir"`,
          );
        }
      }
      only(entry, rf, ["extensions", "dirs", "exclude", "checks"]);
    } else {
      for (const bad of ["steam_app_id", "dirs", "files", "exclude", "root"] as const) {
        if (entry[bad] !== undefined) throw new IndexError(`${rf}.${bad} is only allowed when kind = "dir"`);
      }
      only(entry, rf, ["extensions", "sha256", "checks"]);
    }

    if (!Array.isArray(entry.extensions) || entry.extensions.length < 1 || entry.extensions.length > MAX_DETECT_EXTENSIONS) {
      throw new IndexError(`${rf}.extensions must be a list of 1 to ${MAX_DETECT_EXTENSIONS} lowercase dot-prefixed extensions`);
    }
    const seenExt = new Set<string>();
    const extensions = entry.extensions.map((item, j) => {
      if (!isDetectExtension(item)) {
        throw new IndexError(`${rf}.extensions[${j}] ${JSON.stringify(item)} must be a lowercase dot-prefixed extension such as ".gba"`);
      }
      if (seenExt.has(item)) throw new IndexError(`${rf}.extensions lists ${JSON.stringify(item)} twice`);
      seenExt.add(item);
      return item;
    });

    const rule: DetectRule = { extensions };

    if (generic && entry.dirs !== undefined) {
      const rawDirs = list(entry.dirs, `${rf}.dirs`, MAX_DETECT_DIRS);
      const seenDirs = new Set<string>();
      const dirs = rawDirs.map((item, j) => {
        if (!isDetectDirName(item)) throw new IndexError(`${rf}.dirs[${j}] ${JSON.stringify(item)} must be a single-segment directory name`);
        if (seenDirs.has(item)) throw new IndexError(`${rf}.dirs lists ${JSON.stringify(item)} twice`);
        seenDirs.add(item);
        return item;
      });
      if (dirs.length) rule.dirs = dirs;
    }

    if (generic && entry.exclude !== undefined) {
      const rawExclude = list(entry.exclude, `${rf}.exclude`, MAX_DETECT_EXCLUDE);
      const seenExclude = new Set<string>();
      const exclude = rawExclude.map((item, j) => {
        if (!isDetectPath(item)) throw new IndexError(`${rf}.exclude[${j}] ${JSON.stringify(item)} is not a canonical relative path`);
        if (seenExclude.has(item)) throw new IndexError(`${rf}.exclude lists ${JSON.stringify(item)} twice`);
        seenExclude.add(item);
        return item;
      });
      if (exclude.length) rule.exclude = exclude;
    }

    if (entry.sha256 !== undefined) {
      const rawSha = list(entry.sha256, `${rf}.sha256`, MAX_DETECT_SHA256);
      const seenSha = new Set<string>();
      const sha256 = rawSha.map((item, j) => {
        if (typeof item !== "string" || !SHA256_LOWER.test(item)) {
          throw new IndexError(`${rf}.sha256[${j}] must be 64 lowercase hex characters`);
        }
        if (seenSha.has(item)) throw new IndexError(`${rf}.sha256 lists ${item} twice`);
        seenSha.add(item);
        return item;
      });
      if (sha256.length) rule.sha256 = sha256;
    }

    if (entry.checks !== undefined) {
      const rawChecks = list(entry.checks, `${rf}.checks`, MAX_DETECT_CHECKS);
      const checks = rawChecks.map((c, j) => parseDetectCheck(c, `${rf}.checks[${j}]`, "file", []));
      if (checks.length) rule.checks = checks;
    }

    return rule;
  });
}

type Table = Record<string, unknown>;
const isTable = (v: unknown): v is Table => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);

function only(t: Table, field: string, keys: readonly string[]) {
  for (const k of Object.keys(t)) {
    if (!keys.includes(k)) throw new IndexError(`${field ? `${field}.` : ""}${k} is not a gizlet.toml field`);
  }
}

function str(v: unknown, field: string, max = 200): string {
  if (typeof v !== "string" || !v.trim() || v.length > max) {
    throw new IndexError(`${field} must be a non-empty string of at most ${max} characters`);
  }
  return v.trim();
}

function optStr(v: unknown, field: string, max: number): string | null {
  return v === undefined ? null : str(v, field, max);
}

function langMap(v: unknown, field: string, max: number): Record<string, string> {
  if (v === undefined) return {};
  if (!isTable(v)) throw new IndexError(`${field} must be a table of language tags`);
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) {
    if (!LANG.test(k)) throw new IndexError(`${field}.${k} is not a language tag`);
    out[k] = str(val, `${field}.${k}`, max);
  }
  return out;
}

function list(v: unknown, field: string, max: number): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) throw new IndexError(`${field} must be a list of at most ${max}`);
  return v;
}

function repoPath(v: unknown, field: string): string {
  const s = str(v, field);
  if (!isRepoPath(s)) throw new IndexError(`${field} ${JSON.stringify(s)} is not a canonical repository path`);
  return s;
}

/** A repository path of a PNG, JPEG or WebP image. */
function image(v: unknown, field: string): string {
  const s = repoPath(v, field);
  if (!IMAGE.test(s)) throw new IndexError(`${field} must be a .png, .jpg or .webp file`);
  return s;
}

function linkMap(v: unknown): Record<string, string> {
  if (v === undefined) return {};
  if (!isTable(v)) throw new IndexError("links must be a table");
  only(v, "links", LINK_KINDS.map((k) => k.key));
  const out: Record<string, string> = {};
  for (const kind of LINK_KINDS) {
    if (v[kind.key] === undefined) continue;
    const f = `links.${kind.key}`;
    const s = str(v[kind.key], f, 300);
    let url: URL;
    try {
      url = new URL(s);
    } catch {
      throw new IndexError(`${f} must be an https:// URL`);
    }
    if (url.protocol !== "https:" || url.username || url.password) throw new IndexError(`${f} must be an https:// URL`);
    const host = url.hostname.toLowerCase();
    if (kind.hosts && !kind.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
      throw new IndexError(`${f} must be a link to ${kind.hosts.join(" or ")}`);
    }
    out[kind.key] = url.href;
  }
  return out;
}

function controlList(v: unknown): Control[] {
  return list(v, "controls", 12).map((c, i) => {
    const f = `controls[${i}]`;
    if (!isTable(c)) throw new IndexError(`${f} must be a table`);
    only(c, f, ["button", "action", "actions"]);
    if (!BUTTONS.includes(c.button as Control["button"])) throw new IndexError(`${f}.button must be one of ${BUTTONS.join(", ")}`);
    return { button: c.button as Control["button"], action: str(c.action, `${f}.action`, 60), actions: langMap(c.actions, `${f}.actions`, 60) };
  });
}

/** A canonical relative path inside a package: no empty, `.` or `..` parts, no `\`, `:` or NUL. */
export function isPackagePath(s: string): boolean {
  return s.length > 0 && s.length <= 200 && !/[\\:\0]/.test(s) && s.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}

const FIELDS = ["id", "name", "names", "version", "description", "descriptions", "kind", "category", "subcategories", "tags", "color", "license", "runtime", "publish", "web_play", "links", "icon", "cover", "pattern", "screenshots", "about", "controls", "assets", "packages", "hosted", "background", "permissions", "desktop_session", "platform"] as const;

/** `desktop_session`: `"guarded"` or `"container"`, only for an app. Undefined when left out. */
function parseDesktopSession(v: unknown, kind: unknown): DesktopSession | undefined {
  if (v === undefined) return undefined;
  if (kind !== "app") throw new IndexError(`desktop_session is for apps; a ${kind} has none`);
  if (typeof v !== "string" || !DESKTOP_SESSIONS.includes(v as DesktopSession)) {
    throw new IndexError(`desktop_session must be one of ${DESKTOP_SESSIONS.join(", ")}`);
  }
  return v as DesktopSession;
}

/** `permissions`: a list of PERMISSIONS, each at most once, and only for an app. Empty when left out. */
function parsePermissions(v: unknown, kind: unknown): Permission[] {
  if (v === undefined) return [];
  if (kind !== "app") throw new IndexError(`permissions are for apps; a ${kind} has none`);
  const out: Permission[] = [];
  list(v, "permissions", PERMISSIONS.length).forEach((value, i) => {
    if (!PERMISSIONS.includes(value as Permission)) throw new IndexError(`permissions[${i}] must be one of ${PERMISSIONS.join(", ")}`);
    if (out.includes(value as Permission)) throw new IndexError(`permissions[${i}] ${JSON.stringify(value)} is listed twice`);
    out.push(value as Permission);
  });
  return out;
}

/** `background`: a list of BACKGROUNDS, each at most once, and only for an app. Empty when left out. */
function parseBackground(v: unknown, kind: unknown): Background[] {
  if (v === undefined) return [];
  if (kind === "service") throw new IndexError("background is for apps; a service already runs in the background");
  if (kind === "runtime") throw new IndexError("background is for apps; a runtime has none");
  const out: Background[] = [];
  list(v, "background", 8).forEach((value, i) => {
    if (!BACKGROUNDS.includes(value as Background)) throw new IndexError(`background[${i}] must be one of ${BACKGROUNDS.join(", ")}`);
    if (out.includes(value as Background)) throw new IndexError(`background[${i}] ${JSON.stringify(value)} is listed twice`);
    out.push(value as Background);
  });
  return out;
}

function parseSubcategories(doc: Table, under: string): string[] {
  if (doc.subcategories === undefined) {
    const legacy = list(doc.tags, "tags", 12).map((tag, index) => str(tag, `tags[${index}]`, 32).toLowerCase());
    if (under === "app" && inGenre(EMULATOR, legacy)) return [EMULATOR.id];
    return subcategoryIds(under, legacy);
  }
  const allowed = GENRES.filter((genre) => genre.under === canonicalCategory(under)).map((genre) => genre.id);
  if (under === "app") allowed.push(EMULATOR.id);
  const chosen = new Set(list(doc.subcategories, "subcategories", allowed.length).map((value, index) => {
    const id = str(value, `subcategories[${index}]`, 32);
    const genre = findGenre(id);
    if (!genre || !allowed.includes(genre.id)) {
      throw new IndexError(`subcategories[${index}] ${JSON.stringify(id)} is not available under ${under}; choose from ${allowed.join(", ")}`);
    }
    return genre.id;
  }));
  if (under === "app" && chosen.has(EMULATOR.id)) return [EMULATOR.id];
  return subcategoryIds(under, [...chosen]);
}

function listingCategory(under: string, tags: readonly string[]): Category {
  if (under === "app" && inGenre(EMULATOR, tags)) return "game";
  return canonicalCategory(under) as Category;
}

type Listing = { id?: string; version?: string | null; kind?: Kind; category?: string; tags?: string[] };

function browserReleaseTags(repo: string | undefined, spec: Listing, tags: string[]): string[] {
  const oldRelease = repo === "github.com/gizlet/browser" && spec.id === "io.gizlet.browser" &&
    ["0.1.1", "0.1.2", "0.1.3"].includes(spec.version ?? "");
  return oldRelease && spec.category === "app" && spec.kind !== "service" && tags.every((tag) => tag === "utility")
    ? ["productivity", "learning"] : tags;
}

export interface ParseGizletOptions {
  /** Valid platform IDs from the `platforms` table; defaults to the built-in `GAME_PLATFORMS` list. */
  allowedPlatforms?: ReadonlySet<string>;
}

/** Parse and validate gizlet.toml. */
export function parseGizletToml(text: string, repo?: string, opts?: ParseGizletOptions): GizletToml {
  let doc: Table;
  try {
    doc = parseToml(text) as Table;
  } catch (e) {
    throw new IndexError(`gizlet.toml is not valid TOML: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`);
  }
  const spec = parseSpec(doc, opts);
  spec.tags = browserReleaseTags(repo, spec, spec.tags);
  return spec;
}

export function parseSpec(o: Table, opts?: ParseGizletOptions): GizletToml {
  only(o, "", FIELDS);
  const id = str(o.id, "id", 128);
  if (!ID.test(id)) throw new IndexError("id must be reverse-DNS (lowercase)");
  const version = str(o.version, "version", 64);
  if (!VERSION.test(version)) throw new IndexError("version may only use letters, digits and . + -");
  const kind = o.kind ?? "app";
  if (!KINDS.includes(kind as Kind)) throw new IndexError(`kind must be ${KINDS.join(", ")}`);
  if (kind !== "app" && o.category !== undefined) throw new IndexError(`category is for apps; a ${kind} has none`);
  if (kind === "runtime" && o.subcategories !== undefined) throw new IndexError("subcategories are not allowed for runtimes");
  if (kind === "runtime" && o.tags !== undefined) throw new IndexError("tags are not allowed for runtimes");
  const under = o.category ?? "app";
  const category = under === "learning" ? "app" : under;
  if (!CATEGORIES.includes(category as Category)) throw new IndexError(`category must be one of ${CATEGORIES.join(", ")}`);
  const tags = kind === "runtime" ? [] : parseSubcategories(o, kind === "service" ? kind : under as string);
  let platform: GamePlatform | undefined;
  if (o.platform !== undefined) {
    if (kind !== "app") throw new IndexError('platform is only for apps (kind = "app")');
    const allowed = opts?.allowedPlatforms;
    if (
      typeof o.platform !== "string" ||
      !(allowed ? allowed.has(o.platform) : (GAME_PLATFORMS as readonly string[]).includes(o.platform))
    ) {
      const list = allowed ? [...allowed].join(", ") : GAME_PLATFORMS.join(", ");
      throw new IndexError(`platform must be one of ${list}`);
    }
    platform = o.platform;
  }
  const color = optStr(o.color, "color", 7);
  if (color && !COLOR.test(color)) throw new IndexError("color must be #RRGGBB");
  const runtime = o.runtime ?? 1;
  if (typeof runtime !== "number" || !RUNTIMES.includes(runtime)) throw new IndexError(`runtime must be one of ${RUNTIMES.join(", ")}`);
  const publish = o.publish ?? true;
  if (o.web_play !== undefined && typeof o.web_play !== "boolean") throw new IndexError("web_play must be true or false");
  if (kind === "runtime" && o.web_play !== undefined) throw new IndexError("web_play is for apps");
  if (o.web_play && kind === "service") throw new IndexError("web_play is for apps");
  if (typeof publish !== "boolean") throw new IndexError("publish must be true or false");
  const background = parseBackground(o.background, kind);
  const permissions = parsePermissions(o.permissions, kind);
  const desktop_session = parseDesktopSession(o.desktop_session, kind);
  // The Launchers shelf lists only apps a profile can actually choose as its home screen.
  if (tags.includes(LAUNCHER.id) && !permissions.some((p) => (LAUNCHER_PERMISSIONS as readonly string[]).includes(p))) {
    throw new IndexError(`subcategories "launcher" needs permissions with ${LAUNCHER_PERMISSIONS.join(" or ")}: without them Gizlet OS cannot use the app as a home screen`);
  }
  if (desktop_session === "container" && tags.includes(LAUNCHER.id)) {
    throw new IndexError('desktop_session "container" cannot use the "launcher" subcategory; use "guarded" for a custom desktop launcher');
  }
  const about = langMap(o.about, "about", 200);
  for (const [k, p] of Object.entries(about)) {
    if (!isRepoPath(p) || !/\.md$/i.test(p)) throw new IndexError(`about.${k} must be the repository path of a .md file`);
  }
  let hosted: string | undefined;
  if (o.hosted !== undefined) {
    const value = str(o.hosted, "hosted", 160);
    const [host, owner, slug, ...rest] = value.split("/");
    const r = host === HOSTED_HOST && !rest.length ? hostedRef(owner ?? "", slug ?? "") : null;
    if (!r || r.key !== value) throw new IndexError(`hosted must be a hosted gizlet's address in lower case: ${HOSTED_HOST}/<owner>/<slug>`);
    hosted = value;
  }
  let assets: AssetSpec[] = [];
  if (o.assets !== undefined) {
    if (kind === "runtime") throw new IndexError("assets are only for apps and services; a runtime cannot declare [[assets]]");
    const rawAssets = list(o.assets, "assets", MAX_ASSETS);
    const seenAssets = new Set<string>();
    let genericCount = 0;
    assets = rawAssets.map((a, i): AssetSpec => {
      const f = `assets[${i}]`;
      if (!isTable(a)) throw new IndexError(`${f} must be a table`);
      only(a, f, ["name", "mount", "kind", "download", "required", "generic", "title", "titles", "detect"]);
      const name = str(a.name, `${f}.name`, 32);
      if (!ASSET_PACK_NAME.test(name)) {
        throw new IndexError(`${f}.name ${JSON.stringify(name)} must match ^[a-z0-9][a-z0-9._-]{0,31}$`);
      }
      if (seenAssets.has(name)) throw new IndexError(`${f}.name ${JSON.stringify(name)} is listed twice`);
      seenAssets.add(name);
      let assetKind: AssetKind = "dir";
      if (a.kind !== undefined) {
        if (!ASSET_KINDS.includes(a.kind as AssetKind)) {
          throw new IndexError(`${f}.kind must be ${ASSET_KINDS.join(" or ")}`);
        }
        assetKind = a.kind as AssetKind;
      }
      let download = true;
      if (a.download !== undefined) {
        if (typeof a.download !== "boolean") throw new IndexError(`${f}.download must be true or false`);
        download = a.download;
      }
      let required = true;
      if (a.required !== undefined) {
        if (typeof a.required !== "boolean") throw new IndexError(`${f}.required must be true or false`);
        required = a.required;
      }
      let generic = false;
      if (a.generic !== undefined) {
        if (typeof a.generic !== "boolean") throw new IndexError(`${f}.generic must be true or false`);
        generic = a.generic;
      }
      let mount = "";
      if (a.mount !== undefined) {
        if (typeof a.mount !== "string" || !isAssetMount(a.mount)) {
          throw new IndexError(`${f}.mount ${JSON.stringify(a.mount)} must be empty or a canonical relative POSIX path outside .gizlet/`);
        }
        mount = a.mount;
      }
      if (assetKind === "file" && mount === "") {
        throw new IndexError(`${f}.mount must be a non-empty relative path when kind = "file"`);
      }
      if (assetKind === "file" && download) {
        throw new IndexError(`${f}: kind = "file" requires download = false (hosted .gzla packs are directory archives; use kind = "dir" for hosted files)`);
      }
      if (generic) {
        genericCount += 1;
        if (genericCount > 1) {
          throw new IndexError(`${f}: at most one [[assets]] slot may set generic = true`);
        }
        if (kind !== "app") {
          throw new IndexError(`${f}.generic is only allowed for apps (kind = "app")`);
        }
        if (!platform || platform === "native") {
          throw new IndexError(`${f}: generic = true requires a non-native platform (e.g. platform = "nes")`);
        }
        if (assetKind !== "file") {
          throw new IndexError(`${f}: generic = true requires kind = "file"`);
        }
        if (download) {
          throw new IndexError(`${f}: generic = true requires download = false`);
        }
        if (!required) {
          throw new IndexError(`${f}: generic = true requires required = true`);
        }
      }
      const title = a.title === undefined ? undefined : str(a.title, `${f}.title`, 80);
      const titles = langMap(a.titles, `${f}.titles`, 80);
      const detect = a.detect === undefined ? [] : parseDetectRules(a.detect, `${f}.detect`, assetKind, generic);
      if (generic && detect.length === 0) {
        throw new IndexError(`${f}: generic = true requires at least one [[assets.detect]] rule`);
      }
      let file = "";
      if (download) {
        file = assetFile(id, name);
        if (!isAssetName(file)) throw new IndexError(`${f}: the asset pack name ${file} is too long`);
      }
      // Omit Schema 5 fields when at Schema 4 defaults so Schema 4 specs stay identical.
      return {
        name,
        mount,
        file,
        ...(assetKind !== "dir" ? { kind: assetKind } : {}),
        ...(!download ? { download: false } : {}),
        ...(!required ? { required: false } : {}),
        ...(generic ? { generic: true } : {}),
        ...(title !== undefined ? { title } : {}),
        ...(Object.keys(titles).length ? { titles } : {}),
        ...(detect.length ? { detect } : {}),
      };
    });
  }
  const declaredAssetByName = new Map(assets.map((a) => [a.name, a]));
  const referencedAssets = new Set<string>();

  const pkgs = list(o.packages, "packages", 32);
  if (!pkgs.length) throw new IndexError("packages must list at least one package");
  const seen = new Set<string>();
  const packages = pkgs.map((p, i): PackageSpec => {
    const f = `packages[${i}]`;
    if (!isTable(p)) throw new IndexError(`${f} must be a table`);
    only(p, f, ["target", "tier", "entry", "settings", "rootfs", "capabilities", "runner", "runtimes", "args", "payload", "mount_names", "assets"]);
    const target = str(p.target, `${f}.target`, 64);
    if (!TARGET.test(target)) throw new IndexError(`${f}.target is not a target triple`);
    if (p.tier !== "lite" && p.tier !== "full") throw new IndexError(`${f}.tier must be lite or full`);
    let entry: string | undefined;
    if (p.entry !== undefined || kind !== "runtime") {
      entry = str(p.entry, `${f}.entry`);
      if (!isPackagePath(entry)) throw new IndexError(`${f}.entry ${JSON.stringify(entry)} is not a canonical path inside the package`);
    }
    let settings: string | undefined;
    if (p.settings !== undefined) {
      if (kind !== "service") throw new IndexError(`${f}.settings is for services; ${kind === "runtime" ? "a runtime has none" : "an app has its own screen"}`);
      settings = str(p.settings, `${f}.settings`);
      if (!isPackagePath(settings)) throw new IndexError(`${f}.settings ${JSON.stringify(settings)} is not a canonical path inside the package`);
    }
    const privilege = privilegeProblem(kind as Kind, p, `${f}.`);
    if (privilege) throw new IndexError(privilege);
    if (desktop_session === "container" && p.rootfs === undefined) {
      throw new IndexError(`${f}.rootfs is required when desktop_session = "container"`);
    }
    const s3 = schema3PackageProblem(kind as Kind, p, `${f}.`);
    if (s3) throw new IndexError(s3);
    let pkgAssets: string[] | undefined;
    if (p.assets !== undefined) {
      if (kind === "runtime") throw new IndexError(`${f}.assets is not allowed for runtimes`);
      const rawRefs = list(p.assets, `${f}.assets`, MAX_ASSETS);
      const seenRefs = new Set<string>();
      const resolvedRefs: string[] = [];
      for (const [j, item] of rawRefs.entries()) {
        const refName = str(item, `${f}.assets[${j}]`, 32);
        if (!declaredAssetByName.has(refName)) {
          throw new IndexError(`${f}.assets[${j}] ${JSON.stringify(refName)} is not declared in [[assets]]`);
        }
        if (seenRefs.has(refName)) throw new IndexError(`${f}.assets lists ${JSON.stringify(refName)} twice`);
        seenRefs.add(refName);
        referencedAssets.add(refName);
        resolvedRefs.push(refName);
      }
      // Locally mountable slots (download = false or declaring detect) in the same package cannot
      // share identical or ancestor/descendant mount paths.
      const localMountable = resolvedRefs
        .map((n) => declaredAssetByName.get(n)!)
        .filter((a) => isLocalMountableAsset(a));
      for (let aIdx = 0; aIdx < localMountable.length; aIdx++) {
        for (let bIdx = aIdx + 1; bIdx < localMountable.length; bIdx++) {
          const a = localMountable[aIdx]!;
          const b = localMountable[bIdx]!;
          if (mountsOverlap(a.mount, b.mount)) {
            throw new IndexError(
              `${f}.assets: locally mountable slots ${JSON.stringify(a.name)} (mount ${JSON.stringify(a.mount)}) and ${JSON.stringify(b.name)} (mount ${JSON.stringify(b.mount)}) have overlapping mount paths`,
            );
          }
        }
      }
      const genericSlots = resolvedRefs
        .map((n) => declaredAssetByName.get(n)!)
        .filter((a) => Boolean(a.generic));
      if (genericSlots.length > 0) {
        const gSlot = genericSlots[0]!;
        if (p.runner === undefined) {
          throw new IndexError(`${f}: packages referencing generic asset ${JSON.stringify(gSlot.name)} must declare runner`);
        }
        if (entry !== gSlot.mount) {
          throw new IndexError(
            `${f}.entry ${JSON.stringify(entry)} must match generic asset ${JSON.stringify(gSlot.name)} mount ${JSON.stringify(gSlot.mount)}`,
          );
        }
        if (p.rootfs !== undefined || p.payload !== undefined) {
          throw new IndexError(`${f}: packages referencing generic asset ${JSON.stringify(gSlot.name)} must not declare rootfs or payload`);
        }
      }
      if (resolvedRefs.length) pkgAssets = resolvedRefs;
    }
    if (seen.has(`${target} ${p.tier}`)) throw new IndexError(`${f}: ${target} (${p.tier}) is listed twice`);
    seen.add(`${target} ${p.tier}`);
    const file = packageFile(id, version, target, p.tier);
    if (!isAssetName(file)) throw new IndexError(`${f}: the package name ${file} is too long`);
    // Left out when not declared (or empty), so releases indexed before these fields keep the same spec.
    const capabilities = p.capabilities as Capability[] | undefined;
    const runtimes = p.runtimes === undefined ? undefined : [...new Set(p.runtimes as string[])];
    const args = p.args as string[] | undefined;
    const mount_names = p.mount_names === undefined ? undefined : [...new Set(p.mount_names as string[])];
    return {
      target,
      tier: p.tier,
      ...(entry === undefined ? {} : { entry }),
      ...(settings === undefined ? {} : { settings }),
      ...(p.rootfs === undefined ? {} : { rootfs: p.rootfs as string }),
      ...(capabilities?.length ? { capabilities: [...capabilities] } : {}),
      ...(p.runner === undefined ? {} : { runner: p.runner as string }),
      ...(runtimes?.length ? { runtimes } : {}),
      ...(args?.length ? { args: [...args] } : {}),
      ...(p.payload === undefined ? {} : { payload: p.payload as string }),
      ...(mount_names?.length ? { mount_names } : {}),
      ...(pkgAssets?.length ? { assets: pkgAssets } : {}),
      file,
    };
  });
  for (const a of assets) {
    if (!referencedAssets.has(a.name)) {
      throw new IndexError(`assets ${JSON.stringify(a.name)} is not referenced by any [[packages]] entry`);
    }
  }
  return {
    id,
    name: str(o.name, "name", 80),
    names: langMap(o.names, "names", 80),
    version,
    description: optStr(o.description, "description", 500),
    descriptions: langMap(o.descriptions, "descriptions", 500),
    kind: kind as Kind,
    category: kind !== "app" ? "app" : listingCategory(under as string, tags),
    tags,
    color,
    license: optStr(o.license, "license", 64),
    links: linkMap(o.links),
    runtime,
    icon: o.icon === undefined ? null : image(o.icon, "icon"),
    cover: o.cover === undefined ? null : image(o.cover, "cover"),
    pattern: o.pattern === undefined ? null : image(o.pattern, "pattern"),
    screenshots: list(o.screenshots, "screenshots", 8).map((s, i) => image(s, `screenshots[${i}]`)),
    about,
    controls: controlList(o.controls),
    ...(assets.length ? { assets } : {}),
    packages,
    ...(publish ? {} : { publish: false as const }),
    ...(o.web_play ? { web_play: true as const } : {}),
    ...(hosted ? { hosted } : {}),
    ...(background.length ? { background } : {}),
    ...(permissions.length ? { permissions } : {}),
    ...(desktop_session ? { desktop_session } : {}),
    ...(platform ? { platform } : {}),
  };
}

/** Which of the four platforms a package's target is for: how the publish consoles group a build's packages. */
export type Platform = "gizlet-os" | "windows" | "macos" | "web";
export function platformOf(target: string): Platform {
  if (target === "wasm32-unknown-emscripten") return "web";
  if (target.includes("-windows")) return "windows";
  if (target.endsWith("-apple-darwin")) return "macos";
  return "gizlet-os";
}

export function storedClassification(spec: Listing, repo?: string) {
  const kind = spec.kind ?? "app";
  const under = spec.category ?? "app";
  const rawTags = spec.tags ?? [];
  const category = kind !== "app" ? "app" : listingCategory(under, rawTags);
  const tags = kind === "runtime" ? [] : under === "app" && category === "game" ? [EMULATOR.id] : subcategoryIds(kind === "service" ? kind : under, rawTags);
  return { kind, category, tags: browserReleaseTags(repo, spec, tags) };
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqualJson(v, b[i]));
  }
  if (typeof a === "object") {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
    const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
    return ak.length === bk.length && ak.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && deepEqualJson(ao[k], bo[k]));
  }
  return false;
}

export function storedSpec(json: string | GizletToml, repo?: string): GizletToml {
  const spec = (typeof json === "string" ? JSON.parse(json) : json) as GizletToml;
  return { ...spec, ...storedClassification(spec, repo) };
}

/**
 * Whether a stored release describes the same gizlet.toml as a freshly parsed one, including
 * releases whose stored metadata predates kinds or subcategories.
 */
export function sameSpec(storedJson: string | Partial<GizletToml>, spec: GizletToml, repo?: string): boolean {
  if (typeof storedJson === "string" && storedJson === JSON.stringify(spec)) return true;
  try {
    const stored = (typeof storedJson === "string" ? JSON.parse(storedJson) : storedJson) as Partial<GizletToml>;
    const kind = stored.kind ?? "app";
    if (kind !== spec.kind) return false;
    const { category, tags } = storedClassification(stored, repo);
    return deepEqualJson({ ...stored, category, tags }, { ...spec, kind: stored.kind });
  } catch {
    return false;
  }
}

/**
 * Compare versions by SemVer precedence: 1.2.3 < 1.2.4-rc.2 < 1.2.4-rc.10 < 1.2.4.
 * A leading `v` and build metadata (`+...`) are ignored; missing or non-numeric core parts count as 0.
 */
export function compareVersions(a: string, b: string): number {
  const split = (v: string) => {
    const s = v.replace(/^v/, "").split("+", 1)[0]!;
    const dash = s.indexOf("-");
    const core = dash < 0 ? s : s.slice(0, dash);
    return { core: core.split(".").map((x) => Number.parseInt(x, 10) || 0), pre: dash < 0 ? null : s.slice(dash + 1).split(".") };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < Math.max(x.core.length, y.core.length); i++) {
    const d = (x.core[i] ?? 0) - (y.core[i] ?? 0);
    if (d) return Math.sign(d);
  }
  // A release ranks above its prereleases.
  if (!x.pre || !y.pre) return x.pre === y.pre ? 0 : x.pre ? -1 : 1;
  const numeric = /^\d+$/;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const pn = numeric.test(p);
    const qn = numeric.test(q);
    // Numeric identifiers compare as numbers and rank below alphanumeric ones.
    if (pn && qn) return Math.sign(Number(p) - Number(q)) || (p < q ? -1 : 1);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/**
 * The Store's two channels. A release whose version has a prerelease part (after `-`, before any
 * `+build`) is on `dev`; one without is on `stable`. Clients that name no channel get `stable`.
 */
export type Channel = "stable" | "dev";
export const CHANNELS: readonly Channel[] = ["stable", "dev"];

export function channelOf(version: string): Channel {
  return version.replace(/^v/, "").split("+", 1)[0]!.includes("-") ? "dev" : "stable";
}

/** SQL: the version in column `col` is on the stable channel, as channelOf says. */
export const stableVersionSql = (col: string) =>
  `strpos(split_part(${col}, '+', 1), '-') = 0`;

const PRERELEASE = /^[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/;

/**
 * The version of the release at `tag`, whose gizlet.toml says `version`: the tag without its `v`
 * when that is the version, or when the version has no suffix and the tag adds a prerelease part
 * (`v0.4.2-dev.17` for `0.4.2`, as CI tags a development release). Null when the tag fits neither.
 */
export function tagVersion(tag: string, version: string): string | null {
  const t = tag.replace(/^v/, "");
  if (t === version) return t;
  if (/[-+]/.test(version) || !t.startsWith(`${version}-`)) return null;
  return PRERELEASE.test(t.slice(version.length + 1)) && VERSION.test(t) ? t : null;
}

/** A gizlet.toml as a release of `version` has it: CI builds a development release's packages under that version. */
export function withVersion(spec: GizletToml, version: string): GizletToml {
  if (version === spec.version) return spec;
  const packages = spec.packages.map((p) => {
    const file = packageFile(spec.id, version, p.target, p.tier);
    if (!isAssetName(file)) throw new IndexError(`the package name ${file} is too long`);
    return { ...p, file };
  });
  return { ...spec, version, packages };
}

/** `lite` runs on lite and full devices; `full` only on full. */
export function tierRunsOn(pkg: Tier, device: Tier): boolean {
  return pkg === "lite" || device === "full";
}
