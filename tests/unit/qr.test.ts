import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error: browser module has no type declarations.
import { encodeQr, qrSvg } from "../../public/static/app/qr.js";

test("encodeQr selects compact versions (v1..v16) and lays down valid finder and timing patterns", () => {
  const samples = [
    ["https://x.com/idy", 2],
    ["https://space.bilibili.com/12345678", 3],
    ["https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes", 4],
    ["https://search.bilibili.com/upuser?keyword=%E6%AF%9B%E6%AF%9B%E5%A4%9A%E4%BA%86%E5%B0%B1%E6%98%AF%E8%8D%89%E5%8E%9F", 7],
    [`https://www.xiaohongshu.com/search_result/?keyword=${"a".repeat(240)}&type=51`, 13],
  ] as const;

  for (const [text, expectedMinVersion] of samples) {
    const qr = encodeQr(text);
    assert.ok(qr, text);
    assert.ok(qr.version >= expectedMinVersion && qr.version <= 16, `v${qr.version} for ${text}`);
    assert.equal(qr.size, 17 + qr.version * 4);
    assert.equal(qr.modules.length, qr.size * qr.size);
    const at = (r: number, c: number) => qr.modules[r * qr.size + c];
    // Top-left 7x7 finder corners & center
    assert.equal(at(0, 0), 1);
    assert.equal(at(0, 6), 1);
    assert.equal(at(6, 0), 1);
    assert.equal(at(3, 3), 1);
    assert.equal(at(1, 1), 0);
    // White separator
    assert.equal(at(7, 0), 0);
    assert.equal(at(0, 7), 0);
    // Fixed dark module at (size - 8, 8)
    assert.equal(at(qr.size - 8, 8), 1);
    // Timing pattern alternates starting dark at (6, 8)
    assert.equal(at(6, 8), 1);
    assert.equal(at(6, 9), 0);
    assert.equal(at(8, 6), 1);
    assert.equal(at(9, 6), 0);
  }
  assert.equal(encodeQr("a".repeat(500)), null);
});

test("qrSvg renders CSP-safe single-path SVG with quiet zone and no inline style", () => {
  const svg = qrSvg("https://space.bilibili.com/123456");
  assert.match(svg, /^<svg class="qr-svg" viewBox="0 0 \d+ \d+" shape-rendering="crispEdges"/);
  assert.doesNotMatch(svg, /\bstyle=/i);
  assert.match(svg, /<rect width="\d+" height="\d+" fill="#fff"\/>/);
  assert.match(svg, /<path fill="#101114" d="M\d+ \d+h\d+v1h-\d+z/);
  assert.equal(qrSvg("a".repeat(500)), "");
});
