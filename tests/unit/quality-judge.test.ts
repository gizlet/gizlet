import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../../src/env.ts";
import { gradeFor, judgePackage, CLEF_MODEL, REPORT_MODEL, MAX_NEURONS } from "../../src/quality-judge.ts";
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
    size: (env as unknown as { BUCKET: unknown }) ? baseInput.size : baseInput.size,
    spec: { kind: "app", category: "game", controls: [{ button: "a", action: "fire" }], screenshots: ["shot"], cover: "cover", description: "A complete game description." },
  });
  const issues = result.findings.filter((finding) => finding.severity === "issue");
  assert.deepEqual(issues.map((finding) => finding.rule).sort(), ["Q101", "Q103"]);
  assert.equal(result.score, 70);
  assert.equal(result.grade, "C");
  assert.equal(result.neurons, 0);
  assert.ok(!issues.some((finding) => /unzip bundled/.test(finding.evidence)));
});

test("Clef and GLM calls use official model inputs and validated refs", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }) }, false) as Env & { AI: { run: Function } };
  const calls: Array<{ model: string; input: Record<string, unknown> }> = [];
  env.AI = {
    async run(model: string, input: Record<string, unknown>) {
      calls.push({ model, input });
      if (model === CLEF_MODEL) return { model: "clef-flash", answers: { kind: 0.98 } };
      return {
        choices: [{ message: { content: JSON.stringify({ summary: "Verified package report", findings: [{ rule: "Q201", severity: "issue", refs: ["size:package"], evidence: "size exceeds declared limit", fix: "Reduce avoidable content" }] }) } }],
      };
    },
  };
  const result = await judgePackage(env, { ...baseInput, spec: { kind: "app", max_size: 1, description: "Valid description", screenshots: ["shot"], cover: "cover" } });
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.model, CLEF_MODEL);
  assert.equal(calls[0]!.input.model, "clef-flash");
  assert.ok(calls[0]!.input.state);
  assert.ok(calls[0]!.input.questions);
  assert.equal(calls[1]!.model, REPORT_MODEL);
  assert.ok(Array.isArray(calls[1]!.input.messages));
  assert.deepEqual((calls[1]!.input.response_format as { type: string }).type, "json_schema");
  assert.equal(result.neurons, MAX_NEURONS);
  assert.equal(result.score, 90);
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

test("model cannot score an unrelated rule from a valid but mismatched reference", async () => {
  const env = envWithZip({ "manifest.json": JSON.stringify({ kind: "app" }) }, false) as Env & { AI: { run: Function } };
  env.AI = {
    async run(model: string) {
      if (model === CLEF_MODEL) return { answers: { kind: 0.5 } };
      return { choices: [{ message: { content: JSON.stringify({ summary: "review", findings: [{ rule: "Q101", severity: "issue", refs: ["store:description"], evidence: "claimed runtime duplication", fix: "remove it" }] }) } }] };
    },
  };
  const result = await judgePackage(env, { ...baseInput, spec: { kind: "app", description: "A valid description" } });
  assert.equal(result.score, 100);
  assert.equal(result.findings.find((finding) => finding.rule === "Q101")?.severity, "warning");
  assert.equal(result.findings.find((finding) => finding.rule === "Q101")?.deduction, 0);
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
  for (const [script, expected] of [
    ['mkdir -p "$GIZLET_SAVE_DIR"\ntar -xf jre.tar -C /tmp/runtime', false],
    ['unzip "$GIZLET_SAVE_DIR/jre.zip" -d /tmp/runtime', false],
    ['# tar -xf jre.tar -C "$GIZLET_SAVE_DIR"', false],
    ['unzip jre.zip -d "$GIZLET_SAVE_DIR/java"', true],
    ['tar -xf openjdk8.tar -C "${GIZLET_SAVE_DIR}/jre"', true],
  ] as const) {
    const env = envWithZip({ "manifest.json": '{"kind":"app"}', "launch.sh": script });
    const result = await judgePackage(env, { ...baseInput, spec: { kind: "app" } });
    assert.equal(result.findings.some(f => f.rule === "Q103" && f.deduction === 15), expected, script);
  }
});

test("an undeclared Java 8 archive suggests an available shared JRE without assuming compatibility", async () => {
  const env = envWithZip({ "manifest.json": '{"kind":"app"}', "runtime/OpenJDK8U-jre.tar.gz": "archive", "bin/launch": 'tar -xf OpenJDK8U-jre.tar.gz -C "$GIZLET_SAVE_DIR"' });
  const result = await judgePackage(env, { ...baseInput, sharedJava8: true, spec: { kind: "app" } });
  const hint = result.findings.find(f => f.rule === "Q101");
  assert.equal(hint?.severity, "warning");
  assert.match(hint!.fix, /runtime-java8/);
  assert.equal(result.score, 85);
  const absent = await judgePackage(env, { ...baseInput, sharedJava8: false, spec: { kind: "app" } });
  assert.equal(absent.findings.some(f => f.rule === "Q101"), false);
});
