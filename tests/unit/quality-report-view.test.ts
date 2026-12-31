import { strict as assert } from "node:assert";
import test from "node:test";
import * as qualityReport from "../../public/static/app/views/quality-report.js";

const data = {
  repo: "github.com/fixture-org/quality-demo",
  page: "/github.com/fixture-org/quality-demo",
  name: "Quality Demo",
  tag: "v1.2.0",
  packages: [
    {
      tag: "v1.2.0", revision: 4, file: "demo-lite.gzl", target: "aarch64-unknown-linux-gnu", tier: "lite", size: 1024 * 1024,
      status: "complete", report: {
        id: "review-1", created_at: "2026-12-20T12:00:00Z", judger_name: "Quality Judge", judger_version: "1.1.0", score: 72, grade: "C", summary: "Two verified findings",
        findings: [
          { rule: "Q101", severity: "issue", deduction: 15, evidence: "Bundled runtime", fix: "Use the shared runtime" },
          { rule: "Q201", severity: "warning", deduction: 0, evidence: "Duplicate asset", fix: "Remove the duplicate" },
          { rule: "Q401", severity: "suggestion", deduction: 0, evidence: "Screenshot could be clearer", fix: "Add a focused screenshot" },
        ],
      }, history: [],
    },
    { tag: "v1.2.0", revision: 4, file: "demo-full.gzl", target: "aarch64-unknown-linux-gnu", tier: "full", size: 0, status: "pending", report: null, history: [] },
    { tag: "v1.2.0", revision: 4, file: "demo-win.gzl", target: "x86_64-pc-windows-msvc", tier: "lite", size: 0, status: "failed", report: null, history: [] },
  ],
};

test("quality report view renders score metadata and all finding severities", () => {
  const output = qualityReport.render(data, { lang: "en", search: "" }).toString();
  assert.match(output, /Quality Demo/);
  assert.match(output, /Quality Judge/);
  assert.match(output, /1\.1\.0/);
  assert.match(output, /Issues/);
  assert.match(output, /Warnings/);
  assert.match(output, /Suggestions/);
  assert.match(output, /In review/);
  assert.match(output, /Review failed/);
});

test("quality report view keeps package selection link-first and translates its chrome", () => {
  const output = qualityReport.render(data, { lang: "ja", search: "file=demo-full.gzl" }).toString();
  assert.match(output, /パッケージを選択/);
  assert.match(output, /レビュー中/);
  assert.match(output, /demo-full\.gzl/);
  assert.match(output, /href="\/github\.com\/fixture-org\/quality-demo\/review\?file=demo-lite\.gzl\u0026amp;tag=v1\.2\.0\u0026amp;revision=4"/);
  assert.doesNotMatch(output, /onclick=/i);
});

test("a pending or failed rerun keeps the previous effective result visible", () => {
  for (const status of ["pending", "failed"]) {
    const output = qualityReport.render({ ...data, packages: [{ ...data.packages[0], status }] }, { lang: "en", search: "" }).toString();
    assert.match(output, /Two verified findings/);
    assert.match(output, /Q101/);
    assert.match(output, status === "pending" ? /In review/ : /Review failed/);
  }
});

test("quality report view renders composite score, scan badge, and track cards", () => {
  const output = qualityReport.render({
    ...data,
    formula: { version: 2, mode: "weighted_mean_renorm", expression: "round(sum(s*w)/sum(w))" },
    packages: [{
      ...data.packages[0],
      composite: { score: 82, grade: "B" },
      scan: { verdict: "clean", engine: "clamav+yara-x", defs_version: "defs-1" },
      tracks: {
        firefly: { track: "firefly", label: "Firefly", mode: "push", weight: 0.5, status: "complete", report: { score: 70, grade: "C", findings: [{ rule: "Q101", severity: "issue", deduction: 15, evidence: "Bundled runtime", fix: "Use shared JRE" }] } },
        deep_ai: { track: "deep_ai", label: "Deep AI", mode: "pull", weight: 0.3, status: "complete", report: { score: 90, grade: "A", findings: [{ rule: "D201", severity: "issue", deduction: 10, evidence: "Overlap", fix: "Pad 4px" }] } },
        device_perf: { track: "device_perf", label: "Device Perf", mode: "pull", weight: 0.2, status: "complete", report: { score: 100, grade: "A+", findings: [] } },
      },
      report: { id: "perf-1", judger_name: "DevicePerf", judger_version: "1.0.0", score: 100, grade: "A+", summary: "Locked 60 fps", findings: [] },
    }],
  }, { lang: "en", search: "" }).toString();
  assert.match(output, /82/);
  assert.match(output, /Malware scan/);
  assert.match(output, /Deep AI/);
  assert.match(output, /Device Perf/);
  assert.match(output, /Formula v2:/);
  assert.match(output, /Q101/);
  assert.match(output, /D201/);
});

test("quality report view renders fill-missing defaults, judger name, and deep evaluation details", () => {
  const output = qualityReport.render({
    ...data,
    formula: { version: 3, mode: "weighted_mean_fill_missing", expression: "round(sum(coalesce(s,m)*w)/sum(w))" },
    packages: [{
      ...data.packages[0],
      composite: { score: 75, grade: "C" },
      tracks: {
        firefly: { track: "firefly", label: "Firefly", mode: "push", weight: 0.2, missing_score: 50, enabled: true, status: "complete", report: { judger_name: "Firefly", score: 95, grade: "A+", findings: [] } },
        deep_ai: {
          track: "deep_ai", label: "Deep AI", mode: "pull", weight: 0.4, missing_score: 50, enabled: true, status: "complete",
          report: {
            judger_name: "奈奈酱", score: 90, grade: "A", findings: [],
            details: {
              dimensions: { playability: 92 },
              math_metrics: { frame_stability: 0.98 },
              craftsmanship: "操作手感打磨到位",
            },
          },
        },
        device_perf: { track: "device_perf", label: "Device Perf", mode: "pull", weight: 0.4, missing_score: 50, enabled: true, status: "unrated", report: null },
      },
      report: { id: "deep-1", judger_name: "奈奈酱", judger_version: "2027.1", score: 90, grade: "A", summary: "很棒的作品", findings: [] },
    }],
  }, { lang: "zh-CN", search: "" }).toString();
  assert.match(output, /缺失轨道按默认分计入/);
  assert.match(output, /未测默认 50 分/);
  assert.match(output, /奈奈酱/);
  assert.match(output, /playability/);
  assert.match(output, /操作手感打磨到位/);
});
