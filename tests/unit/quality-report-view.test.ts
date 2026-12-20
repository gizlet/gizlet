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
