/**
 * `gizlet.toml`, the file a developer writes at the root of a gizlet's repository
 * (docs/gizlet-toml.md). The registry reads it at a release's tag.
 */
import { parse as parseToml } from "smol-toml";
import { canonicalCategory, EMULATOR, findGenre, GENRES, inGenre, subcategoryIds } from "./categories.ts";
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
export const GAME_PLATFORMS = ["native", "portmaster", "nes", "snes", "gb", "gba", "pce", "wswan", "psp", "dc", "naomi", "atomiswave"] as const;
export type GamePlatform = (typeof GAME_PLATFORMS)[number];

export interface AssetSpec {
  /** Shared asset pack identifier (`^[a-z0-9][a-z0-9._-]{0,31}$`), unique within gizlet.toml. */
  name: string;
  /** Relative POSIX mount path under the app root (`""` mounts at the app root). */
  mount: string;
  /** The release asset archive: `<id>-assets-<name>.gzla`. */
  file: string;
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
  /** Optional runtime platform (`native`, `portmaster`, `nes`, ...); only for `kind = "app"`. */
  platform?: GamePlatform;
}

/** What an app may declare in `background`: only `audio`. Services always run in the background. */
export const BACKGROUNDS = ["audio"] as const;
export type Background = (typeof BACKGROUNDS)[number];

/**
 * What an app may declare in `permissions` (docs/gizlet-toml.md#permissions): installed apps, starting
 * them, the device's status, the built-in Launcher's pages, device controls, removable storage,
 * every app's saves and local packages. Gizlet OS refuses a package that declares anything else.
 */
export const PERMISSIONS = ["apps.read", "apps.launch", "status.read", "system.open", "device.control", "fs.external", "saves.manage", "packages.manage"] as const;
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
const COLOR = /^#[0-9a-fA-F]{6}$/;
const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const IMAGE = /\.(png|jpe?g|webp)$/i;
/** The largest package the registry accepts and mirrors. */
export const MAX_PACKAGE_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_TOML_BYTES = 64 * 1024;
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

const FIELDS = ["id", "name", "names", "version", "description", "descriptions", "kind", "category", "subcategories", "tags", "color", "license", "runtime", "publish", "web_play", "links", "icon", "cover", "pattern", "screenshots", "about", "controls", "assets", "packages", "hosted", "background", "permissions", "platform"] as const;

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

/** Parse and validate gizlet.toml. */
export function parseGizletToml(text: string, repo?: string): GizletToml {
  let doc: Table;
  try {
    doc = parseToml(text) as Table;
  } catch (e) {
    throw new IndexError(`gizlet.toml is not valid TOML: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`);
  }
  const spec = parseSpec(doc);
  spec.tags = browserReleaseTags(repo, spec, spec.tags);
  return spec;
}

export function parseSpec(o: Table): GizletToml {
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
    if (typeof o.platform !== "string" || !GAME_PLATFORMS.includes(o.platform as GamePlatform)) {
      throw new IndexError(`platform must be one of ${GAME_PLATFORMS.join(", ")}`);
    }
    platform = o.platform as GamePlatform;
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
    assets = rawAssets.map((a, i): AssetSpec => {
      const f = `assets[${i}]`;
      if (!isTable(a)) throw new IndexError(`${f} must be a table`);
      only(a, f, ["name", "mount"]);
      const name = str(a.name, `${f}.name`, 32);
      if (!ASSET_PACK_NAME.test(name)) {
        throw new IndexError(`${f}.name ${JSON.stringify(name)} must match ^[a-z0-9][a-z0-9._-]{0,31}$`);
      }
      if (seenAssets.has(name)) throw new IndexError(`${f}.name ${JSON.stringify(name)} is listed twice`);
      seenAssets.add(name);
      let mount = "";
      if (a.mount !== undefined) {
        if (typeof a.mount !== "string" || !isAssetMount(a.mount)) {
          throw new IndexError(`${f}.mount ${JSON.stringify(a.mount)} must be empty or a canonical relative POSIX path outside .gizlet/`);
        }
        mount = a.mount;
      }
      const file = assetFile(id, name);
      if (!isAssetName(file)) throw new IndexError(`${f}: the asset pack name ${file} is too long`);
      return { name, mount, file };
    });
  }
  const declaredAssetNames = new Set(assets.map((a) => a.name));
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
        if (!declaredAssetNames.has(refName)) {
          throw new IndexError(`${f}.assets[${j}] ${JSON.stringify(refName)} is not declared in [[assets]]`);
        }
        if (seenRefs.has(refName)) throw new IndexError(`${f}.assets lists ${JSON.stringify(refName)} twice`);
        seenRefs.add(refName);
        referencedAssets.add(refName);
        resolvedRefs.push(refName);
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

export function storedSpec(json: string, repo?: string): GizletToml {
  const spec = JSON.parse(json) as GizletToml;
  return { ...spec, ...storedClassification(spec, repo) };
}

/**
 * Whether a stored release describes the same gizlet.toml as a freshly parsed one, including
 * releases whose stored metadata predates kinds or subcategories.
 */
export function sameSpec(storedJson: string, spec: GizletToml, repo?: string): boolean {
  if (storedJson === JSON.stringify(spec)) return true;
  try {
    const stored = JSON.parse(storedJson) as Partial<GizletToml>;
    const kind = stored.kind ?? "app";
    if (kind !== spec.kind) return false;
    const { category, tags } = storedClassification(stored, repo);
    return JSON.stringify({ ...stored, category, tags }) === JSON.stringify({ ...spec, kind: stored.kind });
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
  `instr(CASE WHEN instr(${col}, '+') > 0 THEN substr(${col}, 1, instr(${col}, '+') - 1) ELSE ${col} END, '-') = 0`;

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
