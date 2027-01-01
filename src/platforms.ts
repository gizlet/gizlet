/**
 * Database-backed runtime platform catalog (`platforms` table, migrations 0036 & 0045).
 *
 * Production workers cache the platform list in memory for 30s (`DEV_HOST_OVERRIDE=1` bypasses the
 * cache so local tests see DB edits immediately). If the table is empty or unreachable in a minimal
 * unit harness, callers fall back to `DEFAULT_PLATFORMS` loaded directly from `spec/platforms.json`
 * (the single source of truth shared with the `gizlet-rom` Rust crate).
 */
import defaultPlatformsJson from "../spec/platforms.json" with { type: "json" };
import type { Env } from "./env.ts";
import { asJson, pgRead, queryAll } from "./pg.ts";
import { platformAlias } from "./schema.ts";

export interface SaveImportPolicy {
  extensions: string[];
  companion_extensions: string[];
  target_ext: string;
  max_bytes: number;
}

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
  preserves_rom_stem: boolean;
  save_import: SaveImportPolicy | null;
}

export const PLATFORM_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export const DEFAULT_PLATFORMS: readonly PlatformRecord[] = defaultPlatformsJson as PlatformRecord[];
const DEFAULT_BY_ID = new Map<string, PlatformRecord>(DEFAULT_PLATFORMS.map((p) => [p.id, p]));

const CACHE_TTL_MS = 30_000;
let cached: { at: number; rows: PlatformRecord[] } | null = null;

export function clearPlatformCache(): void {
  cached = null;
}

function normalizeSaveImportPolicy(raw: unknown): SaveImportPolicy | null {
  const parsed = asJson<Record<string, unknown> | null>(raw, null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const toExts = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string" && x.startsWith(".") && x.length > 1)
      : [];
  const extensions = toExts(parsed.extensions);
  if (!extensions.length) return null;
  const target_ext =
    typeof parsed.target_ext === "string" && parsed.target_ext.startsWith(".") && parsed.target_ext.length > 1
      ? parsed.target_ext
      : ".srm";
  const maxBytesRaw = Number(parsed.max_bytes);
  const max_bytes =
    Number.isFinite(maxBytesRaw) && maxBytesRaw > 0 ? Math.floor(maxBytesRaw) : 16 * 1024 * 1024;
  return {
    extensions,
    companion_extensions: toExts(parsed.companion_extensions),
    target_ext,
    max_bytes,
  };
}

function normalizePlatformRow(raw: Record<string, unknown>): PlatformRecord {
  const id = String(raw.id);
  const fallback = DEFAULT_BY_ID.get(id);
  const namesRaw = asJson<Record<string, unknown>>(raw.names, {});
  const names: Record<string, string> = {};
  for (const [k, v] of Object.entries(namesRaw)) {
    if (typeof v === "string" && v.trim()) names[k] = v;
  }
  const toStrings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  return {
    id,
    name: String(raw.name),
    names,
    color: String(raw.color),
    aliases: toStrings(raw.aliases),
    folder_hints: toStrings(raw.folder_hints),
    sort_order: Number(raw.sort_order ?? 100),
    enabled: Boolean(raw.enabled),
    system: Boolean(raw.system),
    preserves_rom_stem:
      raw.preserves_rom_stem === undefined
        ? (fallback?.preserves_rom_stem ?? false)
        : Boolean(raw.preserves_rom_stem),
    save_import:
      raw.save_import === undefined
        ? (fallback?.save_import ?? null)
        : normalizeSaveImportPolicy(raw.save_import),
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
      `SELECT *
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
