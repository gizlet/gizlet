/**
 * Bounded, read-only facts used by the Firefly quality judge.
 *
 * This module deliberately only reads ZIP directory records and small text prefixes through the
 * existing R2 helpers. It never executes a package, extracts an archive, follows a link, or sends
 * publisher text to a model without truncating it first.
 */
import type { Env } from "./env.ts";
import { entryStream, readDirectory, type Entry } from "./check.ts";

export const QUALITY_RULES = Object.freeze({
  Q001: 30,
  Q002: 10,
  Q003: 5,
  Q004: 10,
  Q005: 10,
  Q101: 15,
  Q102: 5,
  Q103: 15,
  Q104: 10,
  Q201: 10,
  Q202: 5,
  Q203: 5,
  Q204: 10,
  Q301: 5,
  Q401: 5,
  Q402: 5,
  Q403: 5,
} as const);

export type QualityRule = keyof typeof QUALITY_RULES;
export type QualitySeverity = "issue" | "warning" | "suggestion";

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
const JAVA_PATH = /(?:^|\/)(?:jre|jdk|java(?:8|[-_]?8)?|runtime-java8)(?:\/|$)|(?:^|\/)(?:bin\/)?java(?:\.exe)?$/i;
const SHARED_JAVA = /(?:runtime[-_]?java8|java[-_]?8|shared[^\n]{0,32}java\s*8)/i;
const CUSTOM_JDK = /(?:javac|jdk|custom\s+patch|patched\s+jre|requires?\s+(?:a\s+)?jdk)/i;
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

function specText(spec: Record<string, unknown>, pkg: Record<string, unknown>): string {
  const values = [spec.description, spec.category, spec.subcategory, spec.platform, pkg.entry, pkg.runner, pkg.payload, pkg.rootfs];
  return values.filter((item): item is string => typeof item === "string").join(" ").slice(0, 1_500);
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

function classificationFacts(
  input: QualityPackageInput,
  spec: Record<string, unknown>,
  pkg: Record<string, unknown>,
  manifest: Record<string, unknown> | null,
  refs: Record<string, string>,
  candidates: EvidenceFinding[],
): void {
  if (!manifest) return;
  const expectedKind = text(pkg.kind) ?? text(spec.kind);
  const actualKind = text(manifest.kind);
  if (expectedKind && actualKind && expectedKind !== actualKind) {
    const ref = manifestRef("kind");
    addCandidate(candidates, "Q001", "issue", `manifest.kind=${actualKind}; release declares kind=${expectedKind}`, "Make manifest.json kind match the release classification, then publish a new revision.", [ref]);
  }

  const expectedCategory = text(pkg.category) ?? text(spec.category);
  const actualCategory = text(manifest.category) ?? text(manifest.under);
  if (expectedCategory && actualCategory && expectedCategory !== actualCategory) {
    const ref = manifestRef("category");
    addCandidate(candidates, "Q002", "issue", `manifest category=${actualCategory}; release declares category=${expectedCategory}`, "Correct the store category or manifest metadata so the published classification agrees.", [ref]);
  }

  const expectedSubcategory = text(pkg.subcategory) ?? text(spec.subcategory);
  const actualSubcategory = text(manifest.subcategory);
  if (expectedSubcategory && actualSubcategory && expectedSubcategory !== actualSubcategory) {
    const ref = manifestRef("subcategory");
    addCandidate(candidates, "Q003", "issue", `manifest subcategory=${actualSubcategory}; release declares subcategory=${expectedSubcategory}`, "Correct the subcategory metadata.", [ref]);
  }

  const expectedPlatform = text(pkg.platform) ?? text(spec.platform);
  const actualPlatform = text(manifest.platform);
  if (expectedPlatform && actualPlatform && expectedPlatform !== actualPlatform) {
    const ref = manifestRef("platform");
    addCandidate(candidates, "Q004", "issue", `manifest platform=${actualPlatform}; release declares platform=${expectedPlatform}`, "Publish the package for the declared platform or correct the platform metadata.", [ref]);
  }

  const expectedDescription = text(spec.description) ?? text(pkg.description);
  const actualDescription = text(manifest.description);
  if (expectedDescription && actualDescription && expectedDescription !== actualDescription) {
    const ref = manifestRef("description");
    addCandidate(candidates, "Q005", "issue", "manifest description does not match the published description", "Update the description or manifest so the stated use agrees with the package.", [ref]);
  }

  // The package target is already selected by the caller. A manifest that explicitly names a
  // different target is a definite classification error, while an absent field remains compatible
  // with older package schemas.
  const manifestTarget = text(manifest.target);
  if (manifestTarget && manifestTarget !== input.target) {
    const ref = manifestRef("target");
    addCandidate(candidates, "Q004", "issue", `manifest target=${manifestTarget}; selected package target=${input.target}`, "Rebuild the package for the selected target or update its package metadata.", [ref]);
  }
}

function runtimeFacts(
  input: QualityPackageInput,
  spec: Record<string, unknown>,
  pkg: Record<string, unknown>,
  manifest: Record<string, unknown> | null,
  entries: EntryFact[],
  textFiles: Record<string, string>,
  refs: Record<string, string>,
  candidates: EvidenceFinding[],
): void {
  const runtimeValues = [
    ...stringList(pkg.runtimes),
    ...stringList(spec.runtimes),
    ...stringList(manifest?.runtimes),
    ...stringList(manifest?.dependencies),
  ].join(" ");
  const javaFiles = entries.filter((entry) => entry.size > 0 && JAVA_PATH.test(entry.name));
  const javaDependency = SHARED_JAVA.test(runtimeValues);
  const javaArchive = entries.find(e => e.size > 0 && /(?:jre|openjdk|temurin|zulu)[-_]?8(?:u|[._-]).*\.(?:zip|tar|gz|xz|sqfs|squashfs)$/i.test(e.name));
  const custom = /\bjavac\b|patched\s+jre|custom\s+(?:jdk|jre)/i.test(Object.values(textFiles).join("\n"));
  if (input.sharedJava8 && !javaDependency && javaArchive && !custom && spec.kind !== "runtime") {
    addCandidate(candidates, "Q101", "warning",
      `This package carries a possible Java 8 archive (${javaArchive.compressed} compressed bytes). A shared Java 8 JRE is available for this target.`,
      "If no compiler or custom patch is needed, declare github.com/gizlet/runtime-java8 in runtimes and use its read-only mount.", [pathRef(javaArchive.name)]);
  }
  if (spec.kind !== "runtime" && javaDependency && javaFiles.some(entry => /(?:^|\/)bin\/java(?:\.exe)?$/i.test(entry.name)) && !CUSTOM_JDK.test(`${runtimeValues}\n${Object.values(textFiles).join("\n")}`)) {
    const bytes = javaFiles.reduce((sum, entry) => sum + entry.size, 0);
    const javaRefs = javaFiles.slice(0, 4).map((entry) => pathRef(entry.name));
    if (refs[manifestRef("runtimes")]) javaRefs.push(manifestRef("runtimes"));
    addCandidate(
      candidates,
      "Q101",
      "issue",
      `declared shared Java 8 runtime and package contains ${javaFiles.length} Java runtime file${javaFiles.length === 1 ? "" : "s"} (${bytes} bytes): ${javaFiles.slice(0, 3).map((entry) => safeName(entry.name)).join(", ")}`,
      "Remove the compatible Java 8 runtime from the package and use the declared read-only shared runtime mount.",
      javaRefs,
    );
  }

  const nativeLibraries = entries.filter((entry) => /(?:^|\/)(?:libc|libm|libstdc\+\+|libgcc_s|ld-linux)[^/]*\.so(?:\.|$)/i.test(entry.name));
  if (nativeLibraries.length && /(?:shared|system)[-_ ]?(?:lib|library)|dynamic\s+runtime/i.test(runtimeValues)) {
    addCandidate(candidates, "Q102", "issue", `package carries ${nativeLibraries.length} system dynamic librar${nativeLibraries.length === 1 ? "y" : "ies"} already declared as shared`, "Remove system libraries that the selected shared runtime already provides.", nativeLibraries.slice(0, 4).map((entry) => pathRef(entry.name)));
  }

  const scriptNames = Object.entries(textFiles)
    .filter(([, source]) => writesRuntimeToSaves(source))
    .map(([name]) => name).slice(0, 4);
  if (scriptNames.length) {
    addCandidate(candidates, "Q103", "issue", `startup text in ${scriptNames.join(", ")} extracts a Java runtime beneath GIZLET_SAVE_DIR`, "Keep per-user settings and saves in GIZLET_SAVE_DIR, and read the shared runtime without copying it into the archive.", scriptNames.map(pathRef));
  }
}

function sizeFacts(
  input: QualityPackageInput,
  spec: Record<string, unknown>,
  pkg: Record<string, unknown>,
  entries: EntryFact[],
  refs: Record<string, string>,
  candidates: EvidenceFinding[],
): void {
  const max = expectedLimit(spec, pkg);
  if (max !== null && input.size > max) {
    addCandidate(candidates, "Q201", "issue", `package is ${input.size} bytes, above the declared ${max}-byte package limit`, "Remove avoidable package content or raise the documented limit with a concrete reason.", ["size:package"]);
  } else if (input.size > 512 * 1024 * 1024) {
    addCandidate(candidates, "Q201", "warning", `package is ${input.size} bytes and needs a size review`, "Review the largest files and document any necessary large assets.", ["size:package"]);
  }

  const byName = new Map<string, EntryFact>();
  for (const entry of entries) {
    const previous = byName.get(entry.name);
    if (previous) {
      addCandidate(candidates, "Q202", "issue", `ZIP lists ${safeName(entry.name)} more than once (${previous.size} and ${entry.size} bytes)`, "Remove the duplicate archive entry and publish one canonical resource.", [pathRef(entry.name)]);
    } else {
      byName.set(entry.name, entry);
    }
  }

  const build = entries.filter((entry) => BUILD_ARTIFACT.test(entry.name));
  if (build.length) {
    addCandidate(candidates, "Q203", "issue", `package includes build artifacts: ${build.slice(0, 4).map((entry) => `${safeName(entry.name)} (${entry.size} bytes)`).join(", ")}`, "Exclude compiler, debugger, repository and intermediate build outputs from the release archive.", build.slice(0, 6).map((entry) => pathRef(entry.name)));
  }

  const caches = entries.filter((entry) => CACHE_PATH.test(entry.name));
  const cacheBytes = caches.reduce((sum, entry) => sum + entry.size, 0);
  if (caches.length && cacheBytes >= 64 * 1024) {
    addCandidate(candidates, "Q204", "issue", `package includes ${cacheBytes} bytes of regenerable cache data in ${caches.slice(0, 3).map((entry) => safeName(entry.name)).join(", ")}`, "Remove regenerable cache contents from the package and recreate them at runtime when needed.", caches.slice(0, 6).map((entry) => pathRef(entry.name)));
  } else if (caches.length) {
    addCandidate(candidates, "Q204", "warning", `package contains a cache-like path: ${safeName(caches[0]!.name)}`, "Confirm that this cache is required and exclude it when it can be regenerated.", caches.slice(0, 4).map((entry) => pathRef(entry.name)));
  }
  refs["size:package"] = `package bytes=${input.size}, entries=${entries.length}`;
}

function storeFacts(
  spec: Record<string, unknown>,
  manifest: Record<string, unknown> | null,
  refs: Record<string, string>,
  candidates: EvidenceFinding[],
): void {
  const kind = text(spec.kind) ?? text(manifest?.kind);
  const category = text(spec.category) ?? text(manifest?.category);
  const isApp = kind === "app" || kind === null;
  const needsControls = spec.requiresControls === true || spec.controlsRequired === true || (isApp && category === "game");
  const controls = spec.controls;
  if (needsControls && Array.isArray(controls) && controls.length === 0) {
    addCandidate(candidates, "Q301", "issue", "the game is marked as requiring controls but the published controls list is empty", "Document the primary buttons and actions in the store metadata.", ["store:controls"]);
  }

  const screenshots = spec.screenshots;
  if (Array.isArray(screenshots) && screenshots.length === 0 && isApp) {
    addCandidate(candidates, "Q401", "issue", "the app has no published screenshots", "Add at least one screenshot that shows the real app or game.", ["store:screenshots"]);
  }

  if (Object.prototype.hasOwnProperty.call(spec, "cover") && (spec.cover === null || spec.cover === "") && isApp) {
    addCandidate(candidates, "Q402", "issue", "the app has no published cover image", "Add a cover that identifies the app in the store.", ["store:cover"]);
  }

  const description = text(spec.description);
  if (Object.prototype.hasOwnProperty.call(spec, "description") && (!description || description.trim().length < 12) && isApp) {
    addCandidate(candidates, "Q403", "issue", "the app description is missing or too short to explain its purpose", "Describe the app's purpose, main content and any required setup.", ["store:description"]);
  }

  if (Array.isArray(spec.assets) && spec.assets.length > 0 && manifest && !Array.isArray(manifest.assets) && kind === "app") {
    addCandidate(candidates, "Q401", "suggestion", "the release declares asset slots but manifest.json does not describe them", "Keep asset slot metadata aligned so users can understand which content is required.", [manifestRef("assets")]);
  }
  refs["store:controls"] ??= "store metadata controls";
  refs["store:screenshots"] ??= "store metadata screenshots";
  refs["store:cover"] ??= "store metadata cover";
  refs["store:description"] ??= "store metadata description";
}

export async function collectQualityEvidence(env: Env, input: QualityPackageInput): Promise<QualityFacts> {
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
        entries.push({ name: safeName(entry.name), size: entry.size, compressed: entry.compressed, method: entry.method, mode: entry.mode });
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

  classificationFacts(input, specRoot, pkg, manifest, refs, candidates);
  runtimeFacts(input, specRoot, pkg, manifest, entries, textFiles, refs, candidates);
  sizeFacts(input, specRoot, pkg, entries, refs, candidates);
  storeFacts(specRoot, manifest, refs, candidates);

  const compressedBytes = entries.reduce((sum, entry) => sum + entry.compressed, 0);
  const unpackedBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  const summaryObject = {
    identity: { repo: input.repo.slice(0, 180), tag: input.tag.slice(0, 120), revision: input.revision, file: input.file.slice(0, 180), target: input.target.slice(0, 120), tier: input.tier.slice(0, 32), sha256: input.sha256.slice(0, 80) },
    package: { bytes: input.size, compressedBytes, unpackedBytes, entries: entries.length },
    // Only structured facts go to inference. Never send script bodies, environment variables,
    // arbitrary manifest extensions, or a listing of private archive paths.
    spec: compact({ name: specRoot.name, kind: specRoot.kind, category: specRoot.category, subcategories: specRoot.subcategories ?? specRoot.tags, platform: specRoot.platform, description: text(specRoot.description, 500), runner: pkg.runner, runtimes: pkg.runtimes }),
    manifest: compact({ kind: manifest?.kind, category: manifest?.category, platform: manifest?.platform, target: manifest?.target, runtimes: manifest?.runtimes }),
    sharedJava8: input.sharedJava8,
    checks: candidates.slice(0, 18).map(({rule, severity, evidence, refs}) => ({rule, severity, evidence, refs})),
  };
  let summary = JSON.stringify(summaryObject);
  if (summary.length > MAX_SUMMARY) summary = summary.slice(0, MAX_SUMMARY);

  return { entries, manifest, text: textFiles, references: refs, candidates, packageBytes: input.size, compressedBytes, unpackedBytes, summary, ...(archiveError ? { archiveError } : {}) };
}

export function ruleDeduction(rule: string): number {
  return Object.prototype.hasOwnProperty.call(QUALITY_RULES, rule) ? QUALITY_RULES[rule as QualityRule] : 0;
}

export function isQualityRule(value: unknown): value is QualityRule {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(QUALITY_RULES, value);
}
