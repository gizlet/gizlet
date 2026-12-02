import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const resolve = createRequire(import.meta.url).resolve;
const folder = new URL("../public/static/vendor/swagger-ui/", import.meta.url);
mkdirSync(folder, { recursive: true });
for (const file of ["swagger-ui-bundle.js", "swagger-ui-bundle.js.LICENSE.txt", "swagger-ui.css", "LICENSE", "NOTICE"]) {
  copyFileSync(resolve(`swagger-ui-dist/${file}`), new URL(file, folder));
}
