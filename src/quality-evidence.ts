/**
 * Bounded, read-only facts used by the Firefly quality judge.
 *
 * This module deliberately only reads ZIP directory records and small text prefixes through the
 * existing R2 helpers. It never executes a package, extracts an archive, follows a link, or sends
 * publisher text to a model without truncating it first.
 */
import type { Env } from "./env.ts";
import { entryStream, readDirectory, type Entry } from "./check.ts";
import {
  DEFAULT_FIREFLY_DEDUCTIONS,
  DEFAULT_FIREFLY_RULES,
  evaluateFireflyRules,
  FIREFLY_FACTS_SCHEMA,
  isFireflyRuleId,
  type FireflyFacts,
  type FireflyRuleConfig,
  type FireflyRuleId,
  type FireflySeverity,
} from "./firefly-rules.ts";

export const QUALITY_RULES = DEFAULT_FIREFLY_DEDUCTIONS;

export type QualityRule = FireflyRuleId;
export type QualitySeverity = FireflySeverity;

export interface QualityPackageInput {
  repo: string;
  tag: string;
  revision: number;
  file: string;
  target: string;
  tier: string;
  sha256: string;
  object: string;
  size: number;
  spec: unknown;
  sharedJava8?: boolean;
}

export interface EvidenceFinding {
  rule: QualityRule;
  severity: QualitySeverity;
  deduction: number;
  evidence: string;
  fix: string;
  /** Stable references are private to the judge and make model output auditable. */
  refs: string[];
  source: "static" | "clef" | "glm";
}

export interface EntryFact {
  name: string;
  size: number;
  compressed: number;
  method: number;
  mode: number | null;
}

export interface QualityFacts {
  entries: EntryFact[];
  manifest: Record<string, unknown> | null;
  text: Record<string, string>;
  references: Record<string, string>;
  candidates: EvidenceFinding[];
  facts: FireflyFacts;
  packageBytes: number;
  compressedBytes: number;
  unpackedBytes: number;
  summary: string;
  archiveError?: string;
}

const MAX_TEXT_ENTRY = 16 * 1024;
const MAX_TEXT_TOTAL = 128 * 1024;
const MAX_TEXT_ENTRIES = 24;
const MAX_ENTRIES_FOR_JUDGE = 20_000;
const MAX_NAME = 160;
const MAX_SUMMARY = 11_500;
const TEXT_EXT = /\.(?:sh|bash|command|cmd|bat|ps1|py|rb|js|mjs|ts|json|toml|ini|cfg|conf|txt|md|yaml|yml)$/i;
const SCRIPT_NAME = /(?:^|\/)(?:run|start|launch|launcher|install|setup|boot|init|entry|game|play)[^/]*$/i;
const BUILD_ARTIFACT = /(?:^|\/)(?:\.git|node_modules|target\/debug|target\/incremental|__pycache__|\.gradle|dist\/debug)(?:\/|$)|\.(?:o|pdb|ilk|pyc)$/i;
const CACHE_PATH = /(?:^|\/)(?:cache|caches|\.cache|tmp|temp|__pycache__)(?:\/|$)/i;
const CLUTTER_PATH = /(?:^|\/)(?:\.DS_Store|Thumbs\.db|__MACOSX)(?:\/|$)/i;
const CROSS_PLATFORM_BIN = /\.(?:dmg|msi|pkg)$/i;
const JAVA_PATH = /(?:^|\/)(?:jre|jdk|java(?:8|[-_]?8)?|runtime-java8)(?:\/|$)|(?:^|\/)(?:bin\/)?java(?:\.exe)?$/i;
const JAVA8_ARCHIVE = /(?:jre|openjdk|temurin|zulu)[-_]?8(?:u|[._-]).*\.(?:zip|tar|gz|xz|sqfs|squashfs)$/i;
const SHARED_JAVA = /(?:runtime[-_]?java8|java[-_]?8|shared[^\n]{0,32}java\s*8)/i;
const SHARED_LIBS = /(?:shared|system)[-_ ]?(?:lib|library)|dynamic\s+runtime/i;
const SYSTEM_SO = /(?:^|\/)(?:libc|libm|libstdc\+\+|libgcc_s|ld-linux)[^/]*\.so(?:\.|$)/i;
const CUSTOM_JDK = /(?:\bjavac\b|custom\s+(?:patch|jdk|jre)|patched\s+jre|requires?\s+(?:a\s+)?jdk\b)/i;
// Match an explicit output argument in the same command as the JRE archive.
// Merely using the save directory elsewhere (or reading an archive from it) is legitimate.
function writesRuntimeToSaves(source: string): boolean {
  return source.replace(/\\\r?\n/g, ' ').split(/[\r\n;&|]+/).some(raw => {
    const cmd = raw.trim().replace(/\s+#.*$/, '');
    if (!/^(?:exec\s+)?(?:\S+\/)?(?:unzip|7z|tar|bsdtar|cp|rsync)\s/.test(cmd)) return false;
    if (!/(?:jre|jdk|java|runtime)/i.test(cmd)) return false;
    const dest = /(?:\s(?:-d\s*|-C\s*|-o\s*|--directory(?:=|\s+)|into\s+))"?\$(?:GIZLET_SAVE_DIR\b|\{GIZLET_SAVE_DIR\})(?=\/|"|\s|$)/;
    if (dest.test(cmd)) return true;
    return /^(?:exec\s+)?(?:\S+\/)?(?:cp|rsync)\s/.test(cmd) && /\s"?\$(?:GIZLET_SAVE_DIR\b|\{GIZLET_SAVE_DIR\})(?:\/[^\s"]*)?"?$/.test(cmd);
  });
}

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").slice(0, max);
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 32).filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 180));
}

function compact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return value.slice(0, 400);
  if (depth >= 3) return typeof value === "object" ? "[nested value omitted]" : undefined;
  if (Array.isArray(value)) return value.slice(0, 16).map((item) => compact(item, depth + 1));
  const record = object(value);
  if (!record) return undefined;
  return Object.fromEntries(Object.entries(record).slice(0, 32).map(([key, item]) => [key.slice(0, 100), compact(item, depth + 1)]));
}

function firstObject(...values: unknown[]): Record<string, unknown> {
  for (const value of values) {
    const out = object(value);
    if (out) return out;
  }
  return {};
}

function packageSpec(spec: unknown, input: QualityPackageInput): Record<string, unknown> {
  const root = object(spec) ?? {};
  const candidates = [root.package, root.packageSpec, root.selectedPackage];
  const packages = Array.isArray(root.packages) ? root.packages : [];
  for (const candidate of packages.slice(0, 100)) {
    const pkg = object(candidate);
    if (!pkg) continue;
    if (pkg.target === input.target && pkg.tier === input.tier) return pkg;
    if (pkg.file === input.file) return pkg;
  }
  return firstObject(...candidates, root);
}

function safeName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, "?").slice(0, MAX_NAME);
}

function safeEvidence(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").slice(0, 700);
}

function addCandidate(
  candidates: EvidenceFinding[],
  rule: QualityRule,
  severity: QualitySeverity,
  evidence: string,
  fix: string,
  refs: string[],
  source: "static" | "clef" | "glm" = "static",
): void {
  const deduction = severity === "issue" ? QUALITY_RULES[rule] : 0;
  const key = `${rule}|${evidence.toLowerCase().replace(/\s+/g, " ").slice(0, 240)}`;
  if (candidates.some((item) => `${item.rule}|${item.evidence.toLowerCase().replace(/\s+/g, " ").slice(0, 240)}` === key)) return;
  candidates.push({ rule, severity, deduction, evidence: safeEvidence(evidence), fix: safeEvidence(fix), refs: refs.slice(0, 8), source });
}

async function readBounded(env: Env, key: string, entry: Entry, limit: number): Promise<Uint8Array> {
  const stream = await entryStream(env, key, entry);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < limit) {
      const next = await reader.read();
      if (next.done) break;
      if (!next.value?.length) continue;
      const part = next.value.subarray(0, Math.max(0, limit - total));
      if (part.length) {
        chunks.push(part);
        total += part.length;
      }
      if (total >= limit) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function readText(env: Env, key: string, entry: Entry, limit: number): Promise<string | null> {
  try {
    const bytes = await readBounded(env, key, entry, limit);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  } catch {
    return null;
  }
}

function pathRef(name: string): string {
  return `zip:${safeName(name)}`;
}

function manifestRef(key: string): string {
  return `manifest:${key}`;
}

function expectedLimit(spec: Record<string, unknown>, pkg: Record<string, unknown>): number | null {
  for (const value of [
    pkg.max_size,
    pkg.maxSize,
    pkg.max_package_bytes,
    pkg.maxPackageBytes,
    spec.max_size,
    spec.maxSize,
    spec.max_package_bytes,
    spec.maxPackageBytes,
    spec.size_limit,
  ]) {
    const parsed = number(value);
    if (parsed !== null && parsed > 0) return parsed;
  }
  return null;
}

function parseManifest(bytes: string | null): Record<string, unknown> | null {
  if (!bytes || bytes.length > 64 * 1024) return null;
  try {
    const parsed: unknown = JSON.parse(bytes);
    return object(parsed);
  } catch {
    return null;
  }
}

function maxDescriptionLength(specRoot: Record<string, unknown>): number {
  let maxLen = 0;
  const primary = text(specRoot.description, 2000);
  if (primary) maxLen = Math.max(maxLen, primary.trim().length);
  const localized = object(specRoot.descriptions);
  if (localized) {
    for (const val of Object.values(localized)) {
      const s = text(val, 2000);
      if (s) maxLen = Math.max(maxLen, s.trim().length);
    }
  }
  return maxLen;
}

function hasAboutDoc(specRoot: Record<string, unknown>): boolean {
  const direct = text(specRoot.about, 2000);
  if (direct && direct.trim().length > 0) return true;
  const aboutMap = object(specRoot.about);
  if (!aboutMap) return false;
  return Object.values(aboutMap).some((v) => {
    const s = text(v, 500);
    return Boolean(s && s.trim().length > 0);
  });
}

function buildFireflyFacts(
  input: QualityPackageInput,
  spec: Record<string, unknown>,
  pkg: Record<string, unknown>,
  manifest: Record<string, unknown> | null,
  entries: EntryFact[],
  textFiles: Record<string, string>,
): FireflyFacts {
  const kind = text(pkg.kind) ?? text(spec.kind) ?? text(manifest?.kind);
  const category = text(pkg.category) ?? text(spec.category) ?? text(manifest?.category);
  const isRuntime = kind === "runtime";
  const isApp = kind === "app" || kind === null;
  const isGame = isApp && category === "game";

  let kindMismatch: string | null = null;
  let categoryMismatch: string | null = null;
  let subcategoryMismatch: string | null = null;
  let platformMismatch: string | null = null;
  let descriptionMismatch = false;

  if (manifest) {
    const expectedKind = text(pkg.kind) ?? text(spec.kind);
    const actualKind = text(manifest.kind);
    if (expectedKind && actualKind && expectedKind !== actualKind) {
      kindMismatch = `manifest.kind=${actualKind}; release declares kind=${expectedKind}`;
    }

    const expectedCategory = text(pkg.category) ?? text(spec.category);
    const actualCategory = text(manifest.category) ?? text(manifest.under);
    if (expectedCategory && actualCategory && expectedCategory !== actualCategory) {
      categoryMismatch = `manifest category=${actualCategory}; release declares category=${expectedCategory}`;
    }

    const expectedSubcategory = text(pkg.subcategory) ?? text(spec.subcategory);
    const actualSubcategory = text(manifest.subcategory);
    if (expectedSubcategory && actualSubcategory && expectedSubcategory !== actualSubcategory) {
      subcategoryMismatch = `manifest subcategory=${actualSubcategory}; release declares subcategory=${expectedSubcategory}`;
    }

    const expectedPlatform = text(pkg.platform) ?? text(spec.platform);
    const actualPlatform = text(manifest.platform);
    if (expectedPlatform && actualPlatform && expectedPlatform !== actualPlatform) {
      platformMismatch = `manifest platform=${actualPlatform}; release declares platform=${expectedPlatform}`;
    }
    const manifestTarget = text(manifest.target);
    if (!platformMismatch && manifestTarget && manifestTarget !== input.target) {
      platformMismatch = `manifest target=${manifestTarget}; selected package target=${input.target}`;
    }

    const expectedDescription = text(spec.description) ?? text(pkg.description);
    const actualDescription = text(manifest.description);
    if (expectedDescription && actualDescription && expectedDescription !== actualDescription) {
      descriptionMismatch = true;
    }
  }

  const runtimeValues = [
    ...stringList(pkg.runtimes),
    ...stringList(spec.runtimes),
    ...stringList(manifest?.runtimes),
    ...stringList(manifest?.dependencies),
  ].join(" ");
  const scriptBlob = Object.values(textFiles).join("\n");
  const javaFiles = entries.filter((entry) => entry.size > 0 && JAVA_PATH.test(entry.name));
  const javaArchive = entries.find((e) => e.size > 0 && JAVA8_ARCHIVE.test(e.name));
  const nativeLibraries = entries.filter((entry) => SYSTEM_SO.test(entry.name));
  const saveScripts = Object.entries(textFiles)
    .filter(([, source]) => writesRuntimeToSaves(source))
    .map(([name]) => safeName(name))
    .slice(0, 4);

  const isLinuxTarget = input.target.toLowerCase().includes("linux");
  const crossPlatformFiles = isLinuxTarget
    ? entries.filter((e) => CROSS_PLATFORM_BIN.test(e.name)).slice(0, 8).map((e) => safeName(e.name))
    : [];

  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const entry of entries) {
    if (seen.has(entry.name)) {
      if (duplicates.length < 8 && !duplicates.includes(entry.name)) duplicates.push(safeName(entry.name));
    } else {
      seen.add(entry.name);
    }
  }

  const buildArtifacts = entries
    .filter((entry) => BUILD_ARTIFACT.test(entry.name))
    .slice(0, 8)
    .map((entry) => `${safeName(entry.name)} (${entry.size} bytes)`);
  const caches = entries.filter((entry) => CACHE_PATH.test(entry.name));
  const cacheBytes = caches.reduce((sum, entry) => sum + entry.size, 0);
  const junkFiles = entries
    .filter((entry) => CLUTTER_PATH.test(entry.name))
    .slice(0, 8)
    .map((entry) => safeName(entry.name));

  const controlsRequired = spec.requiresControls === true || spec.controlsRequired === true || isGame;
  const controlsCount = Array.isArray(spec.controls) ? spec.controls.length : 0;
  const screenshotsCount = Array.isArray(spec.screenshots)
    ? spec.screenshots.filter((s) => typeof s === "string" && s.trim().length > 0).length
    : 0;
  const hasCover = typeof spec.cover === "string" && spec.cover.trim().length > 0;
  const hasLicense = typeof spec.license === "string" && spec.license.trim().length > 0;
  const hasAbout = hasAboutDoc(spec);
  const assetSlotMismatch = Array.isArray(spec.assets) && spec.assets.length > 0 && Boolean(manifest) && !Array.isArray(manifest?.assets) && isApp;

  return {
    schema: FIREFLY_FACTS_SCHEMA,
    package_bytes: input.size,
    declared_max_bytes: expectedLimit(spec, pkg),
    entry_count: entries.length,
    is_app: isApp,
    is_game: isGame,
    is_runtime: isRuntime,
    target: input.target.slice(0, 120),
    kind_mismatch: kindMismatch,
    category_mismatch: categoryMismatch,
    subcategory_mismatch: subcategoryMismatch,
    platform_mismatch: platformMismatch,
    description_mismatch: descriptionMismatch,
    shared_java8_available: Boolean(input.sharedJava8),
    declares_shared_java8: SHARED_JAVA.test(runtimeValues),
    has_java_bin: javaFiles.some((entry) => /(?:^|\/)bin\/java(?:\.exe)?$/i.test(entry.name)),
    java_file_count: javaFiles.length,
    java_bytes: javaFiles.reduce((sum, entry) => sum + entry.size, 0),
    java_sample: javaFiles.slice(0, 4).map((entry) => safeName(entry.name)),
    has_java8_archive: Boolean(javaArchive),
    java8_archive_name: javaArchive ? safeName(javaArchive.name) : null,
    java8_archive_bytes: javaArchive ? javaArchive.compressed : 0,
    custom_jdk: CUSTOM_JDK.test(`${runtimeValues}\n${scriptBlob}`),
    declares_shared_libs: SHARED_LIBS.test(runtimeValues),
    shared_so_count: nativeLibraries.length,
    shared_so_sample: nativeLibraries.slice(0, 4).map((entry) => safeName(entry.name)),
    save_runtime_copy_scripts: saveScripts,
    cross_platform_files: crossPlatformFiles,
    duplicate_entries: duplicates,
    build_artifacts: buildArtifacts,
    cache_bytes: cacheBytes,
    cache_paths: caches.slice(0, 6).map((entry) => safeName(entry.name)),
    junk_files: junkFiles,
    controls_required: controlsRequired,
    controls_count: controlsCount,
    screenshots_count: screenshotsCount,
    has_cover: hasCover,
    description_length: maxDescriptionLength(spec),
    has_license: hasLicense,
    has_about: hasAbout,
    asset_slot_mismatch: assetSlotMismatch,
  };
}

export async function collectQualityEvidence(
  env: Env,
  input: QualityPackageInput,
  rules: readonly FireflyRuleConfig[] = DEFAULT_FIREFLY_RULES,
): Promise<QualityFacts> {
  const entries: EntryFact[] = [];
  const textFiles: Record<string, string> = {};
  const refs: Record<string, string> = {};
  const candidates: EvidenceFinding[] = [];
  const specRoot = object(input.spec) ?? {};
  const pkg = packageSpec(input.spec, input);
  const archiveKey = text(input.object, 512);
  let archiveError: string | undefined;
  let manifestText: string | null = null;

  if (archiveKey && env.BUCKET && Number.isFinite(input.size) && input.size > 0) {
    try {
      const listed = await readDirectory(env, archiveKey, Math.min(Math.floor(input.size), Number.MAX_SAFE_INTEGER));
      const selected = listed.slice(0, MAX_ENTRIES_FOR_JUDGE);
      for (const entry of selected) {
        entries.push({ name: entry.name, size: entry.size, compressed: entry.compressed, method: entry.method, mode: entry.mode });
        refs[pathRef(entry.name)] = `ZIP entry ${safeName(entry.name)} size=${entry.size} compressed=${entry.compressed}`;
      }
      if (listed.length > selected.length) archiveError = `archive has ${listed.length} entries, judge inspected ${selected.length}`;
      const manifestEntry = listed.find((entry) => entry.name === "manifest.json");
      if (manifestEntry) manifestText = await readText(env, archiveKey, manifestEntry, 64 * 1024);
      else archiveError = "manifest.json is missing";
      let usedText = 0;
      let textEntries = 0;
      for (const entry of listed) {
        if (usedText >= MAX_TEXT_TOTAL || textEntries >= MAX_TEXT_ENTRIES || entry.name === "manifest.json" || entry.size === 0 || entry.size > MAX_TEXT_ENTRY) continue;
        if (!SCRIPT_NAME.test(entry.name) && !(TEXT_EXT.test(entry.name) && /launch|start|run|install|setup|boot/i.test(entry.name))) continue;
        textEntries++;
        const value = await readText(env, archiveKey, entry, Math.min(MAX_TEXT_ENTRY, MAX_TEXT_TOTAL - usedText));
        if (value === null) continue;
        textFiles[safeName(entry.name)] = value.slice(0, MAX_TEXT_ENTRY);
        usedText += value.length;
      }
    } catch (error) {
      archiveError = error instanceof Error ? error.message.slice(0, 240) : "archive inspection failed";
    }
  } else {
    archiveError = "package object is unavailable for static inspection";
  }

  const manifest = parseManifest(manifestText);
  if (manifest) {
    for (const key of Object.keys(manifest).slice(0, 64)) refs[manifestRef(key)] = `manifest.${safeName(key)}=${safeEvidence(JSON.stringify(manifest[key]))}`;
  } else if (!archiveError) {
    archiveError = "manifest.json is invalid or unreadable";
  }
  if (archiveError) {
    addCandidate(candidates, "Q201", "warning", `static package inspection was incomplete: ${archiveError}`, "Retry the inspection before treating archive-based suggestions as verified.", ["archive:inspection"]);
    refs["archive:inspection"] = archiveError;
  }

  refs["size:package"] = `package bytes=${input.size}, entries=${entries.length}`;
  refs["store:controls"] = "store metadata controls";
  refs["store:screenshots"] = "store metadata screenshots";
  refs["store:cover"] = "store metadata cover";
  refs["store:description"] = "store metadata description";
  refs["store:license"] = "store metadata license";
  refs["store:about"] = "store metadata about";

  const facts = buildFireflyFacts(input, specRoot, pkg, manifest, entries, textFiles);
  const evaluated = evaluateFireflyRules(facts, rules);
  for (const f of evaluated.findings) {
    candidates.push({
      rule: f.rule,
      severity: f.severity,
      deduction: f.deduction,
      evidence: safeEvidence(f.evidence),
      fix: safeEvidence(f.fix),
      refs: (f.refs ?? []).slice(0, 8),
      source: "static",
    });
  }

  const compressedBytes = entries.reduce((sum, entry) => sum + entry.compressed, 0);
  const unpackedBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  const hasJavaContext = facts.java_file_count > 0 || facts.has_java8_archive || facts.declares_shared_java8;
  const summaryObject = {
    identity: { repo: input.repo.slice(0, 180), tag: input.tag.slice(0, 120), revision: input.revision, file: input.file.slice(0, 180), target: input.target.slice(0, 120), tier: input.tier.slice(0, 32), sha256: input.sha256.slice(0, 80) },
    package: { bytes: input.size, compressedBytes, unpackedBytes, entries: entries.length },
    // Only structured facts go to inference. Never send script bodies, environment variables,
    // arbitrary manifest extensions, or a listing of private archive paths.
    spec: compact({ name: specRoot.name, kind: specRoot.kind, category: specRoot.category, subcategories: specRoot.subcategories ?? specRoot.tags, platform: specRoot.platform, description: text(specRoot.description, 500), runner: pkg.runner, runtimes: pkg.runtimes }),
    manifest: compact({ kind: manifest?.kind, category: manifest?.category, platform: manifest?.platform, target: manifest?.target, runtimes: manifest?.runtimes }),
    ...(hasJavaContext && input.sharedJava8 ? { sharedJava8AvailableForTarget: true } : {}),
    checks: candidates.slice(0, 24).map(({ rule, severity, deduction, evidence, refs }) => ({ rule, severity, deduction, evidence, refs })),
  };
  let summary = JSON.stringify(summaryObject);
  if (summary.length > MAX_SUMMARY) summary = summary.slice(0, MAX_SUMMARY);

  return { entries, manifest, text: textFiles, references: refs, candidates, facts, packageBytes: input.size, compressedBytes, unpackedBytes, summary, ...(archiveError ? { archiveError } : {}) };
}

export function ruleDeduction(rule: string): number {
  return isFireflyRuleId(rule) ? DEFAULT_FIREFLY_DEDUCTIONS[rule] : 0;
}

export function isQualityRule(value: unknown): value is QualityRule {
  return isFireflyRuleId(value);
}
