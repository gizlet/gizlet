import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../../src/env.ts";
import { gradeFor, judgePackage, CLEF_MODEL, REPORT_MODEL, MAX_NEURONS, JUDGER_VERSION } from "../../src/quality-judge.ts";
import { DEFAULT_FIREFLY_RULES, evaluateFireflyRules, estimateFireflyNeurons, reweightLegacyFireflyFindings } from "../../src/firefly-rules.ts";
import { bucketEnv, zip } from "./zip-fixture.ts";

const baseInput = {
  repo: "github.com/test/game",
  tag: "v1.0.0",
  revision: 3,
  file: "game.gzl",
  target: "aarch64-unknown-linux-gnu",
  tier: "lite",
  sha256: "abc",
  object: "package",
  size: 1,
};

function envWithZip(files: Record<string, string>, dev = true): Env {
  const archive = zip(files);
  const env = bucketEnv({ package: archive }) as Env & { DEV_HOST_OVERRIDE?: string };
  env.DEV_HOST_OVERRIDE = dev ? "1" : "0";
  (baseInput as { size: number }).size = archive.length;
  return env;
}

test("gradeFor uses the public report-card thresholds", () => {
  assert.equal(gradeFor(100), "A+");
  assert.equal(gradeFor(95), "A+");
  assert.equal(gradeFor(94), "A");
  assert.equal(gradeFor(90), "A");
  assert.equal(gradeFor(89), "B");
  assert.equal(gradeFor(80), "B");
  assert.equal(gradeFor(79), "C");
  assert.equal(gradeFor(70), "C");
  assert.equal(gradeFor(69), "D");
  assert.equal(gradeFor(60), "D");
  assert.equal(gradeFor(59), "F");
});

test("development judging statically finds duplicate Java 8 and save-directory extraction", async () => {
  const env = envWithZip({
    "manifest.json": JSON.stringify({ kind: "app", runtimes: ["github.com/gizlet/runtime-java8"] }),
    "launch.sh": "unzip bundled-jre.zip into ${GIZLET_SAVE_DIR}/jre && exec jre/bin/java",
    "jre/bin/java": "java",
  });
  const result = await judgePackage(env, {
    ...baseInput,
    spec: {
      kind: "app",
      category: "game",
      controls: [{ button: "a", action: "fire" }],
      screenshots: ["shot"],
      cover: "cover",
      description: "A complete game description.",
      license: "MIT",
      about: { en: "README.md" },
    },
  });
  const issues = result.findings.filter((finding) => finding.severity === "issue");
  assert.deepEqual(issues.map((finding) => finding.rule).sort(), ["Q101", "Q103"]);
  assert.equal(result.score, 50);
  assert.equal(result.grade, "F");
  assert.equal(result.neurons, 0);
  assert.equal(result.judger_version, JUDGER_VERSION);
  assert.equal(result.facts?.has_java_bin, true);
  assert.equal(result.facts?.save_runtime_copy_scripts.length, 1);
  assert.ok(!issues.some((finding) => /unzip bundled/.test(finding.evidence)));
});

test("Clef and GLM calls use official model inputs, validated refs, and token-based neuron estimates", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }) }, false) as Env & { AI: { run: Function } };
  const calls: Array<{ model: string; input: Record<string, unknown> }> = [];
  env.AI = {
    async run(model: string, input: Record<string, unknown>) {
      calls.push({ model, input });
      if (model === CLEF_MODEL) return { model: "clef-flash", answers: { kind: 0.98 }, usage: { input_tokens: 1000 } };
      return {
        usage: { prompt_tokens: 600, completion_tokens: 200 },
        choices: [{ message: { content: JSON.stringify({ summary: "Verified package report", findings: [{ rule: "Q201", severity: "issue", refs: ["size:package"], evidence: "size exceeds declared limit", fix: "Reduce avoidable content" }] }) } }],
      };
    },
  };
  const result = await judgePackage(env, {
    ...baseInput,
    spec: { kind: "app", max_size: 1, description: "Valid description", screenshots: ["shot"], cover: "cover", license: "MIT", about: { en: "README.md" } },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.model, CLEF_MODEL);
  assert.equal(calls[0]!.input.model, "clef-flash");
  assert.ok(calls[0]!.input.state);
  assert.ok(calls[0]!.input.questions);
  assert.equal(calls[1]!.model, REPORT_MODEL);
  assert.ok(Array.isArray(calls[1]!.input.messages));
  assert.deepEqual((calls[1]!.input.response_format as { type: string }).type, "json_schema");
  assert.ok(result.neurons > 0 && result.neurons < MAX_NEURONS);
  assert.equal(result.score, 80);
  assert.equal(result.findings.filter((finding) => finding.rule === "Q201").length, 1);
});

test("production has a safe failure when Workers AI is unavailable", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }) }, false);
  await assert.rejects(
    judgePackage(env, { ...baseInput, spec: { kind: "app" } }),
    (error: unknown) => error instanceof Error && error.message === "ai_unavailable",
  );
});

test("model-invalid output is a safe failure in production", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }) }, false) as Env & { AI: { run: Function } };
  env.AI = { async run() { return {}; } };
  await assert.rejects(
    judgePackage(env, { ...baseInput, spec: { kind: "app" } }),
    (error: unknown) => error instanceof Error && error.message === "ai_invalid",
  );
});

test("model cannot score an unrelated rule or emit unreferenced noise", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }) }, false) as Env & { AI: { run: Function } };
  env.AI = {
    async run(model: string) {
      if (model === CLEF_MODEL) return { answers: { kind: 0.5 } };
      return {
        choices: [{
          message: {
            content: JSON.stringify({
              summary: "review",
              findings: [
                { rule: "Q101", severity: "issue", refs: ["store:description"], evidence: "claimed runtime duplication", fix: "remove it" },
                { rule: "Q103", severity: "warning", refs: [], evidence: "No action required", fix: "None" },
              ],
            }),
          },
        }],
      };
    },
  };
  const result = await judgePackage(env, {
    ...baseInput,
    spec: { kind: "app", description: "A valid description", screenshots: ["shot"], cover: "cover", license: "MIT", about: { en: "README.md" } },
  });
  assert.equal(result.score, 100);
  assert.equal(result.findings.find((finding) => finding.rule === "Q101")?.severity, "warning");
  assert.equal(result.findings.find((finding) => finding.rule === "Q101")?.deduction, 0);
  assert.equal(result.findings.some((finding) => finding.rule === "Q103"), false);
});

test("normal Java class assets are retained without a build-artifact deduction", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }), "game/classes/Main.class": "bytecode" });
  const result = await judgePackage(env, { ...baseInput, spec: { kind: "app", description: "A valid description" } });
  assert.equal(result.findings.some((finding) => finding.rule === "Q203"), false);
});

test("incomplete archive inspection is an explicit failure even in development", async () => {
  const env = { DEV_HOST_OVERRIDE: "1", BUCKET: { get: async () => null } } as unknown as Env;
  await assert.rejects(
    judgePackage(env, { ...baseInput, object: "missing", size: 10, spec: { kind: "app" } }),
    (error: unknown) => error instanceof Error && error.message === "quality_archive_incomplete",
  );
});

test("Q103 requires extraction into saves in the same command", async () => {
  const fullSpec = { kind: "app", description: "Valid description", screenshots: ["shot"], cover: "cover", license: "MIT", about: { en: "README.md" } };
  for (const [script, expected] of [
    ['mkdir -p "$GIZLET_SAVE_DIR"\ntar -xf jre.tar -C /tmp/runtime', false],
    ['unzip "$GIZLET_SAVE_DIR/jre.zip" -d /tmp/runtime', false],
    ['# tar -xf jre.tar -C "$GIZLET_SAVE_DIR"', false],
    ['unzip jre.zip -d "$GIZLET_SAVE_DIR/java"', true],
    ['tar -xf openjdk8.tar -C "${GIZLET_SAVE_DIR}/jre"', true],
  ] as const) {
    const env = envWithZip({ "manifest.json": '{"kind":"app"}', "launch.sh": script });
    const result = await judgePackage(env, { ...baseInput, spec: fullSpec });
    assert.equal(result.findings.some((f) => f.rule === "Q103" && f.deduction === 25), expected, script);
  }
});

test("an undeclared Java 8 archive deducts Q101 when a shared JRE is available and omits missing-field bypasses", async () => {
  const env = envWithZip({ "manifest.json": '{"kind":"app"}', "runtime/OpenJDK8U-jre.tar.gz": "archive", "bin/launch": 'tar -xf OpenJDK8U-jre.tar.gz -C "$GIZLET_SAVE_DIR"' });
  const fullSpec = { kind: "app", description: "Valid description", screenshots: ["shot"], cover: "cover", license: "MIT", about: { en: "README.md" } };
  const result = await judgePackage(env, { ...baseInput, sharedJava8: true, spec: fullSpec });
  const q101 = result.findings.find((f) => f.rule === "Q101");
  assert.equal(q101?.severity, "issue");
  assert.equal(q101?.deduction, 25);
  assert.match(q101!.fix, /runtime-java8/);
  assert.equal(result.score, 50);
  const absent = await judgePackage(env, { ...baseInput, sharedJava8: false, spec: fullSpec });
  assert.equal(absent.findings.some((f) => f.rule === "Q101"), false);
  assert.equal(absent.score, 75);
});

test("saved facts recompute instantly under tuned rules, appeals, and legacy fallback without AI", () => {
  const facts = {
    schema: 1 as const,
    package_bytes: 600 * 1024 * 1024,
    declared_max_bytes: null,
    entry_count: 10,
    is_app: true,
    is_game: true,
    is_runtime: false,
    target: "aarch64-unknown-linux-gnu",
    kind_mismatch: null,
    category_mismatch: null,
    subcategory_mismatch: null,
    platform_mismatch: null,
    description_mismatch: false,
    shared_java8_available: false,
    declares_shared_java8: false,
    has_java_bin: false,
    java_file_count: 0,
    java_bytes: 0,
    java_sample: [],
    has_java8_archive: false,
    java8_archive_name: null,
    java8_archive_bytes: 0,
    custom_jdk: false,
    declares_shared_libs: false,
    shared_so_count: 0,
    shared_so_sample: [],
    save_runtime_copy_scripts: [],
    cross_platform_files: ["helper.exe"],
    duplicate_entries: [],
    build_artifacts: [],
    cache_bytes: 0,
    cache_paths: [],
    junk_files: [".DS_Store"],
    controls_required: true,
    controls_count: 0,
    screenshots_count: 0,
    has_cover: false,
    description_length: 0,
    has_license: false,
    has_about: false,
    asset_slot_mismatch: false,
  };
  const strict = evaluateFireflyRules(facts, DEFAULT_FIREFLY_RULES);
  assert.equal(strict.score, 0);
  assert.equal(strict.grade, "F");

  const customRules = DEFAULT_FIREFLY_RULES.map((r) =>
    r.rule === "Q401" ? { ...r, deduction: 10 } : r.rule === "Q404" || r.rule === "Q405" ? { ...r, enabled: false } : r,
  );
  const tuned = evaluateFireflyRules(facts, customRules, { acceptedRules: new Set(["Q201", "Q301", "Q104", "Q205", "Q403"]) });
  // Only Q401 (10) + Q402 (15) remain.
  assert.equal(tuned.score, 75);
  assert.equal(tuned.grade, "C");

  const legacy = reweightLegacyFireflyFindings(
    [
      { rule: "Q401", severity: "issue", deduction: 5, evidence: "no screenshots", fix: "add" },
      { rule: "Q402", severity: "issue", deduction: 5, evidence: "no cover", fix: "add" },
    ],
    DEFAULT_FIREFLY_RULES,
  );
  assert.equal(legacy.score, 65);
  assert.equal(legacy.grade, "D");

  const neurons = estimateFireflyNeurons({ clefInputTokens: 1150, glmInputTokens: 600, glmOutputTokens: 260 });
  assert.ok(neurons > 15 && neurons < 18, `expected ~16.7 N, got ${neurons}`);
});

test("Linux managed .dll assemblies and unconfirmed Java versions do not trigger false-positive deductions", async () => {
  const env = envWithZip({
    "manifest.json": '{"kind":"app"}',
    "GameData/Managed/Assembly-CSharp.dll": "managed-il",
    "runtime/jre/bin/java": "java-version-unknown",
  });
  const fullSpec = { kind: "app", description: "Valid description", screenshots: ["shot"], cover: "cover", license: "MIT", about: { en: "README.md" } };
  const result = await judgePackage(env, { ...baseInput, sharedJava8: true, spec: fullSpec });
  assert.equal(result.findings.some((f) => f.rule === "Q104"), false);
  const q101 = result.findings.find((f) => f.rule === "Q101");
  assert.equal(q101?.severity, "warning");
  assert.equal(q101?.deduction, 0);
  assert.equal(result.score, 100);
});

test("non-Java packages do not forward sharedJava8 or Java Clef answers to the report model", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }) }, false) as Env & { AI: { run: Function } };
  let glmUserPrompt = "";
  env.AI = {
    async run(model: string, input: Record<string, unknown>) {
      if (model === CLEF_MODEL) {
        return { answers: { kind: "app", duplicate_java8: 0.91, save_runtime_copy: 0.02 } };
      }
      const messages = input.messages as Array<{ role: string; content: string }>;
      glmUserPrompt = messages.find((m) => m.role === "user")?.content ?? "";
      return { choices: [{ message: { content: JSON.stringify({ summary: "Clean native app.", findings: [] }) } }] };
    },
  };
  const result = await judgePackage(env, {
    ...baseInput,
    sharedJava8: true,
    spec: { kind: "app", description: "Valid description", screenshots: ["shot"], cover: "cover", license: "MIT", about: { en: "README.md" } },
  });
  assert.equal(result.score, 100);
  assert.equal(glmUserPrompt.includes("sharedJava8"), false);
  assert.equal(glmUserPrompt.includes("duplicate_java8"), false);
  assert.equal(glmUserPrompt.includes("save_runtime_copy"), false);
});
