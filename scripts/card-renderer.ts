// Local runs only (scripts/dev.sh): draws Fame cards' PNGs as Cloudflare Browser Run does in
// production (src/card.ts), with the Chromium Playwright installs (`pnpm exec playwright install
// chromium`). The Worker posts {url, width, height, transparent} to CARD_RENDERER_URL and gets the
// page's PNG once it marks itself `<html data-ready>`.
//
//   node scripts/card-renderer.ts [port]
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser } from "@playwright/test";

let browser: Promise<Browser> | null = null;
const launch = () => (browser ??= chromium.launch());

const server = createServer(async (req, res) => {
  if (req.method !== "POST") {
    res.writeHead(405).end();
    return;
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    const { url, width, height, transparent } = JSON.parse(body) as { url: string; width: number; height: number; transparent: boolean };
    const page = await (await launch()).newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    try {
      const answer = await page.goto(url, { waitUntil: "load", timeout: 20_000 });
      if (!answer?.ok()) throw new Error(`the card page answered ${answer?.status() ?? "nothing"}`);
      await page.waitForSelector("html[data-ready]", { state: "attached", timeout: 20_000 });
      const png = await page.screenshot({ type: "png", omitBackground: transparent, clip: { x: 0, y: 0, width, height } });
      res.writeHead(200, { "content-type": "image/png" }).end(png);
    } finally {
      await page.close();
    }
  } catch (e) {
    console.error("card render failed", e);
    res.writeHead(503, { "content-type": "text/plain" }).end(e instanceof Error ? e.message : String(e));
  }
});

server.listen(Number(process.argv[2] ?? 0), "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    server.close();
    await (await browser?.catch(() => null))?.close();
    process.exit(0);
  });
}
