import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

test("scanner/server/scan_server.py Python unit and security regression tests", () => {
  const res = spawnSync("python3", ["-m", "unittest", "-v", "scanner/server/test_scan_server.py"], {
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `scan_server.py tests failed:\n${res.stdout}\n${res.stderr}`);
});
