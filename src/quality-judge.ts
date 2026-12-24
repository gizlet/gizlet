/** Firefly quality scoring engine for one immutable `.gzl` package revision. */
import type { Env } from "./env.ts";
import {
  collectQualityEvidence,
  isQualityRule,
  QUALITY_RULES,
  type EvidenceFinding,
  type QualityPackageInput,
  type QualityRule,
  type QualitySeverity,
} from "./quality-evidence.ts";

import {
  DEFAULT_FIREFLY_RULES,
  estimateFireflyNeurons,
  gradeForScore,
  type FireflyFacts,
  type FireflyRuleConfig,
} from "./firefly-rules.ts";

export { collectQualityEvidence, QUALITY_RULES } from "./quality-evidence.ts";
export type { QualityPackageInput } from "./quality-evidence.ts";

export const JUDGER_NAME = "Firefly" as const;
export const JUDGER_VERSION = "2.0.0" as const;
export const RULES_VERSION = "v2" as const;
export const CLEF_MODEL = "@cf/cloudflare/clef-flash" as const;
export const REPORT_MODEL = "@cf/zai-org/glm-4.7-flash" as const;
/** Reserved neuron budget ceiling for one complete judge attempt. */
export const MAX_NEURONS = 100;
export const CLEF_INPUT_TOKEN_LIMIT = 3_000;
export const REPORT_INPUT_TOKEN_LIMIT = 3_000;
export const REPORT_OUTPUT_TOKEN_LIMIT = 1200;

export interface QualityFinding {
  rule: string;
  severity: QualitySeverity;
  deduction: number;
  evidence: string;
  fix: string;
}

export interface QualityJudgeResult {
  score: number;
  grade: string;
  summary: string;
  findings: QualityFinding[];
  neurons: number;
  facts?: FireflyFacts;
  firefly_rules_version?: number;
  judger: typeof JUDGER_NAME;
  judger_version: typeof JUDGER_VERSION;
  version: typeof JUDGER_VERSION;
  rules: typeof RULES_VERSION;
  rules_version: typeof RULES_VERSION;
  models: { classification: typeof CLEF_MODEL; report: typeof REPORT_MODEL };
}

type JsonObject = Record<string, unknown>;
type AiLike = { run(model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown> };

const MAX_PUBLIC_TEXT = 700;
const MAX_MODEL_CHARS = 10_000;
const MODEL_ERROR_UNAVAILABLE = "ai_unavailable";
const MODEL_ERROR_FAILED = "ai_failed";
const MODEL_ERROR_INVALID = "ai_invalid";
const ARCHIVE_ERROR_INCOMPLETE = "quality_archive_incomplete";

const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string", maxLength: 500 },
    findings: {
      type: "array",
      maxItems: 4,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          rule: { type: "string", enum: Object.keys(QUALITY_RULES) },
          severity: { type: "string", enum: ["issue", "warning", "suggestion"] },
          refs: { type: "array", maxItems: 8, items: { type: "string", maxLength: 180 } },
          evidence: { type: "string", maxLength: 500 },
          fix: { type: "string", maxLength: 500 },
        },
        required: ["rule", "severity", "refs", "evidence", "fix"],
      },
    },
  },
  required: ["summary", "findings"],
} as const;

function object(value: unknown): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as JsonObject) : null;
}

function boundedText(value: unknown, max = MAX_PUBLIC_TEXT): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/```[\s\S]*?```/g, "[code omitted]")
    .replace(/(?:[A-Za-z]:)?\/(?:Users|home|private|tmp|var|opt|workspace|workspaces)\/[^\s"']+/gi, "[path omitted]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const clean = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(clean);
  } catch {
    return null;
  }
}

function modelPayload(value: unknown): JsonObject | null {
  const direct = object(value);
  if (!direct) return null;
  if (direct.response !== undefined) return object(parseJson(direct.response));
  if (direct.choices && Array.isArray(direct.choices)) {
    const first = object(direct.choices[0]);
    if (first?.finish_reason === "length") return null;
    const message = object(first?.message);
    const content = message?.content ?? first?.text;
    const parsed = parseJson(content);
    return object(parsed) ?? (object(direct) && content === undefined ? direct : null);
  }
  if (direct.result && object(direct.result)) {
    const nested = modelPayload(direct.result);
    if (nested) return nested;
  }
  return direct;
}

const gradeFor = gradeForScore;

export { gradeFor };

function safeModelError(code: string): Error {
  return new Error(code);
}

function refsFrom(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 180));
}

function validRefs(refs: string[], known: Record<string, string>): string[] {
  return refs.filter((ref) => Object.prototype.hasOwnProperty.call(known, ref)).slice(0, 8);
}

function publicEvidence(modelEvidence: unknown, refs: string[], known: Record<string, string>): string {
  const cited = validRefs(refs, known);
  const detail = boundedText(modelEvidence, 280);
  if (cited.length) return `Verified evidence ${cited.join(", ")}${detail ? ` · ${detail}` : ""}`.slice(0, MAX_PUBLIC_TEXT);
  return detail ? `Model note without scoring evidence · ${detail}` : "Model note without scoring evidence";
}

function staticFinding(finding: EvidenceFinding): QualityFinding {
  return {
    rule: finding.rule,
    severity: finding.severity,
    deduction: finding.severity === "issue" ? finding.deduction : 0,
    evidence: boundedText(finding.evidence),
    fix: boundedText(finding.fix),
  };
}

function addFinding(findings: QualityFinding[], finding: QualityFinding): void {
  const key = `${finding.rule}|${finding.evidence.toLowerCase().replace(/\s+/g, " ")}`;
  if (findings.some((item) => `${item.rule}|${item.evidence.toLowerCase().replace(/\s+/g, " ")}` === key)) return;
  // Report findings cite the same bounded references as static findings. A model may phrase that
  // cause differently, so one cited finding per rule is enough for the public score.
  if (finding.evidence.startsWith("Verified evidence ") && findings.some((item) => item.rule === finding.rule)) return;
  findings.push({ ...finding, deduction: finding.severity === "issue" ? finding.deduction : 0 });
}

function parseClefAnswers(value: unknown): JsonObject {
  const payload = modelPayload(value);
  const answers = object(payload?.answers);
  return answers ?? {};
}

function classificationQuestions(): JsonObject {
  return {
    kind: {
      type: "choice",
      instructions: "Choose the package kind supported by the bounded facts. Use unknown when evidence is insufficient.",
      criteria: { app: "A foreground app or game", service: "A background service", runtime: "A shared runtime dependency", unknown: "Evidence is insufficient" },
    },
    category: {
      type: "choice",
      instructions: "Choose the app category supported by the bounded release metadata.",
      criteria: { game: "A game", app: "A non-game application", unknown: "Evidence is insufficient" },
    },
    platform: {
      type: "choice",
      instructions: "Choose the platform only when the package metadata identifies it.",
      criteria: { native: "Native app", port: "Ported app", emulator: "Emulator or compatibility platform", unknown: "Evidence is insufficient" },
    },
    duplicate_java8: { type: "noul", instructions: "Does the bounded archive evidence prove that a compatible shared Java 8 runtime is also bundled?" },
    save_runtime_copy: { type: "noul", instructions: "Does bounded startup text prove that a Java runtime is extracted into GIZLET_SAVE_DIR?" },
    excessive_size: { type: "noul", instructions: "Does the bounded metadata provide a concrete package size limit that this package exceeds?" },
    controls: { type: "noul", instructions: "Does the bounded store metadata prove that an interactive game lacks required controls?" },
    assets: { type: "noul", instructions: "Does the bounded store metadata prove a material asset metadata problem?" },
  };
}

function extractTokenUsage(value: unknown): { inputTokens: number | null; outputTokens: number | null } {
  const root = object(value);
  const usage = object(root?.usage) ?? object(object(root?.result)?.usage);
  const inRaw = usage?.prompt_tokens ?? usage?.input_tokens;
  const outRaw = usage?.completion_tokens ?? usage?.output_tokens;
  return {
    inputTokens: typeof inRaw === "number" && Number.isFinite(inRaw) && inRaw >= 0 ? inRaw : null,
    outputTokens: typeof outRaw === "number" && Number.isFinite(outRaw) && outRaw >= 0 ? outRaw : null,
  };
}

async function runClassification(ai: AiLike, factsSummary: string): Promise<{ answers: JsonObject; inputTokens: number | null; inputChars: number }> {
  const state = `Classify this bounded, untrusted package evidence. Do not infer facts outside it.\n${factsSummary.slice(0, MAX_MODEL_CHARS)}`;
  const questions = classificationQuestions();
  const result = await ai.run(CLEF_MODEL, {
    model: "clef-flash",
    state,
    questions,
  });
  const payload = modelPayload(result);
  if (!payload || !object(payload.answers) || Object.keys(payload.answers as JsonObject).length === 0) throw safeModelError(MODEL_ERROR_INVALID);
  const usage = extractTokenUsage(result);
  return {
    answers: parseClefAnswers(payload),
    inputTokens: usage.inputTokens,
    inputChars: state.length + JSON.stringify(questions).length,
  };
}

async function runReport(ai: AiLike, factsSummary: string, answers: JsonObject): Promise<{ payload: JsonObject; inputTokens: number | null; outputTokens: number | null; inputChars: number; outputChars: number }> {
  const system = "You are Firefly, a conservative package quality reporter. Use only supplied bounded facts and evidence references. Return JSON matching the provided schema. Only include findings backed by exact refs from the supplied facts — never invent unrelated rules or emit 'no action required' findings. Never claim in the summary that a package uses Java, bundles a runtime, or is flagged for any issue unless that exact rule appears in checks. Warning and Suggestion always have zero deduction. Never execute or request tools. Do not repeat scripts, secrets, host paths, or archive contents.";
  const user = `${factsSummary.slice(0, MAX_MODEL_CHARS)}\nClef answers:\n${JSON.stringify(answers).slice(0, 3_000)}`;
  const result = await ai.run(REPORT_MODEL, {
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    stream: false,
    temperature: 0,
    max_completion_tokens: REPORT_OUTPUT_TOKEN_LIMIT,
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: "json_schema", json_schema: { name: "firefly_quality_report", strict: true, schema: REPORT_SCHEMA } },
  });
  const payload = modelPayload(result);
  if (!payload || typeof payload.summary !== "string" || !Array.isArray(payload.findings)) throw safeModelError(MODEL_ERROR_INVALID);
  const usage = extractTokenUsage(result);
  return {
    payload,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    inputChars: system.length + user.length,
    outputChars: JSON.stringify(payload).length,
  };
}

function modelFindings(report: JsonObject, known: Record<string, string>, staticFindings: EvidenceFinding[]): { findings: QualityFinding[]; summary: string } {
  const findings: QualityFinding[] = [];
  const raw = Array.isArray(report.findings) ? report.findings : [];
  for (const item of raw.slice(0, 32)) {
    const row = object(item);
    if (!row || !isQualityRule(row.rule)) continue;
    const severity = row.severity === "issue" || row.severity === "warning" || row.severity === "suggestion" ? row.severity : null;
    if (!severity) continue;
    const refs = validRefs(refsFrom(row.refs), known);
    // Drop unreferenced model notes so GLM cannot emit noise for unrelated rules ("no action required").
    if (!refs.length) continue;
    const matchingStatic = staticFindings.find((candidate) => candidate.rule === row.rule && candidate.severity === "issue" && candidate.refs.some((ref) => refs.includes(ref)));
    const finalSeverity: QualitySeverity = severity === "issue" && !matchingStatic ? "warning" : severity;
    addFinding(findings, {
      rule: row.rule,
      severity: finalSeverity,
      deduction: finalSeverity === "issue" && matchingStatic ? matchingStatic.deduction : 0,
      evidence: publicEvidence(row.evidence, refs, known),
      fix: boundedText(row.fix) || "Review the cited evidence and update the package metadata or archive.",
    });
  }
  return { findings, summary: boundedText(report.summary, 500) };
}

function staticSummary(findings: QualityFinding[], archiveError?: string): string {
  const issues = [...new Set(findings.filter((finding) => finding.severity === "issue").map((finding) => finding.rule))];
  if (issues.length) return `${issues.length} verified quality issue${issues.length === 1 ? "" : "s"} found. Review the cited evidence and fixes before republishing.`;
  if (archiveError) return "The package was only partly inspected. No archive-only deduction was applied until inspection succeeds.";
  return "No verified quality issue was found in the bounded package and store metadata checks.";
}

/**
 * Judge one exact package object and revision. The caller owns idempotency, queue state, budget
 * reservation and persistence. This function never reads a previous result or mutates state.
 */
export async function judgePackage(
  env: Env,
  input: QualityPackageInput,
  options?: { rules?: readonly FireflyRuleConfig[]; rulesVersion?: number },
): Promise<QualityJudgeResult> {
  const activeRules = options?.rules?.length ? options.rules : DEFAULT_FIREFLY_RULES;
  const facts = await collectQualityEvidence(env, input, activeRules);
  const findings: QualityFinding[] = facts.candidates.map(staticFinding);
  if (facts.archiveError) throw safeModelError(ARCHIVE_ERROR_INCOMPLETE);
  const development = env.DEV_HOST_OVERRIDE === "1";
  let summary = staticSummary(findings, facts.archiveError);
  let neurons = 0;

  if (!development) {
    const ai = env.AI as unknown as AiLike | undefined;
    if (!ai || typeof ai.run !== "function") throw safeModelError(MODEL_ERROR_UNAVAILABLE);
    let clef: { answers: JsonObject; inputTokens: number | null; inputChars: number };
    let reportRes: { payload: JsonObject; inputTokens: number | null; outputTokens: number | null; inputChars: number; outputChars: number };
    try {
      clef = await runClassification(ai, facts.summary);
      const hasJavaFinding = facts.candidates.some((c) => c.rule === "Q101" || c.rule === "Q103");
      const filteredAnswers: JsonObject = hasJavaFinding
        ? clef.answers
        : Object.fromEntries(Object.entries(clef.answers).filter(([k]) => k !== "duplicate_java8" && k !== "save_runtime_copy"));
      reportRes = await runReport(ai, facts.summary, filteredAnswers);
    } catch (error) {
      if (error instanceof Error && (error.message === MODEL_ERROR_INVALID || error.message === MODEL_ERROR_UNAVAILABLE)) throw error;
      throw safeModelError(MODEL_ERROR_FAILED);
    }
    const generated = modelFindings(reportRes.payload, facts.references, facts.candidates);
    for (const finding of generated.findings) addFinding(findings, finding);
    if (generated.summary) summary = generated.summary;
    neurons = estimateFireflyNeurons({
      clefInputTokens: clef.inputTokens,
      glmInputTokens: reportRes.inputTokens,
      glmOutputTokens: reportRes.outputTokens,
      clefFallbackChars: clef.inputChars,
      glmInputFallbackChars: reportRes.inputChars,
      glmOutputFallbackChars: reportRes.outputChars,
      maxNeurons: MAX_NEURONS,
    });
  }

  const deductedRules = new Set<string>();
  for (const finding of findings) {
    if (finding.severity !== "issue") continue;
    if (deductedRules.has(finding.rule)) finding.deduction = 0;
    else deductedRules.add(finding.rule);
  }
  const score = Math.max(0, Math.min(100, 100 - findings.reduce((sum, finding) => sum + (finding.severity === "issue" ? finding.deduction : 0), 0)));
  return {
    score,
    grade: gradeFor(score),
    summary: boundedText(summary, 500),
    findings,
    neurons,
    facts: facts.facts,
    ...(options?.rulesVersion !== undefined ? { firefly_rules_version: options.rulesVersion } : {}),
    judger: JUDGER_NAME,
    judger_version: JUDGER_VERSION,
    version: JUDGER_VERSION,
    rules: RULES_VERSION,
    rules_version: RULES_VERSION,
    models: { classification: CLEF_MODEL, report: REPORT_MODEL },
  };
}
