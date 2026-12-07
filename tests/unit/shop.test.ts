import assert from "node:assert/strict";
import { test } from "node:test";
import { MESSAGES } from "../../src/i18n.ts";
import { DISCORD_URL } from "../../public/static/app/ui.js";
import { render } from "../../public/static/app/views/shop.js";

const ctx = { lang: "en", t: MESSAGES.en };

test("the shop invites merchants when there are no purchase links", () => {
  const page = String(render({ regions: [] }, ctx));
  assert.ok(page.includes(ctx.t.shop.empty));
  assert.ok(page.includes(ctx.t.shop.early));
  assert.ok(page.includes(`href="${DISCORD_URL}"`));
  assert.doesNotMatch(page, /<details/);
});

test("only regions with shops appear, with localized labels and direct purchase links", () => {
  const regions = [
    { region: "JP", shops: [{ name: "A & B", url: "https://example.com/shop" }] },
    { region: "US", shops: [] },
  ];
  const page = String(render({ regions }, ctx));
  assert.match(page, /<summary>Japan<\/summary>/);
  assert.match(page, /href="https:\/\/example.com\/shop"[^>]*>A &amp; B/);
  assert.doesNotMatch(page, /United States/);
  assert.ok(!page.includes(ctx.t.shop.empty));
  assert.ok(page.includes(`href="${DISCORD_URL}"`));
  assert.match(String(render({ regions }, { t: MESSAGES.ja, lang: "ja" })), /<summary>日本<\/summary>/);
});
