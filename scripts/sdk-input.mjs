// node scripts/sdk-input.mjs <tag>: copies gizlet/device-input's web module at <tag> (v2.0.0) into
// public/sdk/input/2.0.0/ and points public/sdk/input/1.js at it (src/sdk.ts serves them).
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tag = process.argv[2];
const m = /^v(\d+\.\d+\.\d+)$/.exec(tag ?? "");
if (!m) {
  console.error("usage: node scripts/sdk-input.mjs vX.Y.Z");
  process.exit(2);
}
const version = m[1];
const work = mkdtempSync(join(tmpdir(), "device-input-"));
try {
  execFileSync("git", ["-c", "advice.detachedHead=false", "clone", "--quiet", "--depth", "1", "--branch", tag, "https://github.com/gizlet/device-input", work], { stdio: "inherit" });
  const out = new URL(`../public/sdk/input/${version}/`, import.meta.url).pathname;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const file of readdirSync(join(work, "web/src"))) {
    // emscripten.js is linked into games, not loaded by pages.
    if (file.endsWith(".js") && file !== "emscripten.js") cpSync(join(work, "web/src", file), join(out, file));
  }
  writeFileSync(
    new URL("../public/sdk/input/1.js", import.meta.url),
    `// gizlet-input entry: the newest release, ${version}. Each release stays at /sdk/input/<version>/index.js.\n// Since 2.0.0, textMode forwarding is intentionally removed (setTextMode is a no-op, nextChar returns "")\n// so existing web packages keep working via their on-screen keyboards without IME/textMode lockups.\nexport * from "./${version}/index.js";\n`,
  );
  console.log(`public/sdk/input/${version}/ and 1.js`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
