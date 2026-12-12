// Minify the site's scripts and stylesheet (public/static) in place, before they are tested and deployed
// (.github/workflows/ci.yml): `pnpm minify` on CI, `pnpm minify --in-place` elsewhere, and
// `git checkout public/static` to undo it.
//
// Each file is minified on its own, so the pages still load their scripts by path, and the Worker
// bundles the same minified views it renders pages with. The pages' HTML lives in template literals,
// which esbuild keeps as written; after minifying, a line break left in the code can only be in one of
// them. Each break and the indentation around it becomes one space, as the browser would render it,
// except inside <pre> and <textarea>, and a break that ends a template after text rather than after a
// tag (the line ending each rule of the gizlets' colours, theme.js): that one is the text's own. The
// result is parsed again before it is written.
import { transform } from "esbuild";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

const ROOT = new URL("../public/static/", import.meta.url).pathname;

if (!process.argv.includes("--in-place") && process.env.CI !== "true") {
  console.error("This rewrites public/static in place. Run it with --in-place (and undo it with `git checkout public/static`).");
  process.exit(2);
}

async function* files(dir: string): AsyncGenerator<string> {
  if (dir === join(ROOT, "vendor")) return;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (/\.(?:js|css)$/.test(entry.name)) yield path;
  }
}

const KEEP = /<(pre|textarea)\b[\s\S]*?<\/\1>/g;
const collapse = (code: string) =>
  code.replace(/[ \t]*\n\s*/g, (space, at: number) =>
    (space === "\n" && code[at - 1] === "`" && code[at + 1] === "`") ||
    (code[at + space.length] === "`" && !/[>`]/.test(code[at - 1] ?? ""))
      ? space
      : " ",
  );

/** The template literals' line breaks and indentation, as one space; <pre> and <textarea> as they are. */
function squeeze(code: string): string {
  const body = code.replace(/\n$/, "");
  let out = "";
  let last = 0;
  for (const m of body.matchAll(KEEP)) {
    out += collapse(body.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return `${out}${collapse(body.slice(last))}\n`;
}

let before = 0;
let after = 0;
for await (const path of files(ROOT)) {
  const source = await readFile(path, "utf8");
  const name = relative(ROOT, path);
  let code: string;
  if (path.endsWith(".css")) {
    code = (await transform(source, { loader: "css", minify: true, charset: "utf8", legalComments: "none" })).code;
  } else {
    // The service worker and the end of blog posts' frames are classic scripts; the rest are modules.
    const format = name === "app/sw.js" || name === "blog-frame.js" ? "iife" : "esm";
    code = squeeze((await transform(source, { loader: "js", format, minify: true, charset: "utf8", legalComments: "none", sourcefile: name })).code);
    await transform(code, { loader: "js", format, sourcefile: name });
  }
  await writeFile(path, code);
  const breaks = code.replace(KEEP, "").slice(0, -1).split("\n").length - 1;
  const [from, to] = [Buffer.byteLength(source), Buffer.byteLength(code)];
  before += from;
  after += to;
  console.log(`${name.padEnd(34)} ${String(from).padStart(7)} -> ${String(to).padStart(7)} bytes${breaks ? `, ${breaks} line breaks kept as text` : ""}`);
}
console.log(`${"total".padEnd(34)} ${String(before).padStart(7)} -> ${String(after).padStart(7)} bytes`);
