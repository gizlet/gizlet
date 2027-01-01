// Pure ES-module ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–16, up to
// 450 UTF-8 bytes) with crisp single-path SVG rendering. Zero runtime dependencies, CSP-safe,
// works identically in browsers, Service Workers, and Node tests.

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}

/** ISO/IEC 18004 Table 9 for ECC Level M: [ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]. */
const VERSION_M = [
  null,
  [10, 1, 16, 0, 0], // v1  (16 data bytes)
  [16, 1, 28, 0, 0], // v2  (28)
  [26, 1, 44, 0, 0], // v3  (44)
  [18, 2, 32, 0, 0], // v4  (64)
  [24, 2, 43, 0, 0], // v5  (86)
  [16, 4, 27, 0, 0], // v6  (108)
  [18, 4, 31, 0, 0], // v7  (124)
  [22, 2, 38, 2, 39], // v8  (154)
  [22, 3, 36, 2, 37], // v9  (182)
  [26, 4, 43, 1, 44], // v10 (216)
  [30, 1, 50, 4, 51], // v11 (254)
  [22, 6, 36, 2, 37], // v12 (290)
  [22, 8, 37, 1, 38], // v13 (334)
  [24, 4, 40, 5, 41], // v14 (365)
  [24, 5, 41, 5, 42], // v15 (415)
  [28, 7, 45, 3, 46], // v16 (453)
];

/** Alignment pattern center coordinates (ISO/IEC 18004 Annex E), Versions 1–16. */
const ALIGN = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
];

const MASKS = [
  (r, c) => ((r + c) & 1) === 0,
  (r) => (r & 1) === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (((r >> 1) + Math.floor(c / 3)) & 1) === 0,
  (r, c) => ((r * c) & 1) + ((r * c) % 3) === 0,
  (r, c) => ((((r * c) & 1) + ((r * c) % 3)) & 1) === 0,
  (r, c) => ((((r + c) & 1) + ((r * c) % 3)) & 1) === 0,
];

function rsGenerator(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      if (poly[j]) next[j + 1] ^= EXP[LOG[poly[j]] + LOG[factor]];
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen, gen) {
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor) {
      const logF = LOG[factor];
      for (let j = 0; j < ecLen; j++) {
        const g = gen[j + 1];
        if (g) rem[j] ^= EXP[logF + LOG[g]];
      }
    }
  }
  return rem;
}

function bchFormat(mask) {
  // ECC level M indicator = 00 -> 5-bit data is simply `mask` (0..7).
  let d = mask << 10;
  for (let i = 4; i >= 0; i--) {
    if (d & (1 << (i + 10))) d ^= 0x537 << i;
  }
  return ((mask << 10) | d) ^ 0x5412;
}

function bchVersion(version) {
  let d = version << 12;
  for (let i = 5; i >= 0; i--) {
    if (d & (1 << (i + 12))) d ^= 0x1f25 << i;
  }
  return (version << 12) | d;
}

function buildCodewords(bytes, version) {
  const [ecLen, g1, d1, g2, d2] = VERSION_M[version];
  const dataCap = g1 * d1 + g2 * d2;
  const bits = [];
  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  push(0b0100, 4); // Byte mode
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const maxBits = dataCap * 8;
  push(0, Math.min(4, maxBits - bits.length));
  while (bits.length & 7) bits.push(0);

  const data = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    data[i >> 3] = byte;
  }
  for (let i = bits.length >> 3, pad = 0; i < dataCap; i++, pad ^= 1) {
    data[i] = pad ? 0x11 : 0xec;
  }

  const gen = rsGenerator(ecLen);
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < g1; i++) {
    const blk = data.subarray(offset, offset + d1);
    offset += d1;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecLen, gen));
  }
  for (let i = 0; i < g2; i++) {
    const blk = data.subarray(offset, offset + d2);
    offset += d2;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecLen, gen));
  }

  const maxDataLen = Math.max(d1, d2);
  const out = new Uint8Array(dataCap + (g1 + g2) * ecLen);
  let pos = 0;
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) out[pos++] = blk[i];
  }
  for (let i = 0; i < ecLen; i++) {
    for (const ec of ecBlocks) out[pos++] = ec[i];
  }
  return out;
}

function makeBaseMatrix(version) {
  const size = 17 + version * 4;
  const mod = new Uint8Array(size * size);
  const fn = new Uint8Array(size * size);
  const setFn = (r, c, v) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    mod[r * size + c] = v ? 1 : 0;
    fn[r * size + c] = 1;
  };

  // Finder patterns + 1-module white separator
  for (const [fr, fc] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFn(fr + dr, fc + dc, dark);
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, (i & 1) === 0);
    setFn(i, 6, (i & 1) === 0);
  }

  // Alignment patterns (v >= 2): skip only the 3 positions overlapping finder corners.
  const centers = ALIGN[version];
  for (const ar of centers) {
    for (const ac of centers) {
      if ((ar < 9 && ac < 9) || (ar < 9 && ac >= size - 8) || (ar >= size - 8 && ac < 9)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFn(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Reserve format info strips + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (!fn[8 * size + i]) setFn(8, i, 0);
    if (!fn[i * size + 8]) setFn(i, 8, 0);
  }
  for (let i = size - 8; i < size; i++) {
    setFn(8, i, 0);
    setFn(i, 8, 0);
  }
  setFn(size - 8, 8, 1);

  // Version info blocks (v >= 7)
  if (version >= 7) {
    const bits = bchVersion(version);
    for (let i = 0; i < 18; i++) {
      const bit = (bits >> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFn(r, c, bit);
      setFn(c, r, bit);
    }
  }

  return { size, mod, fn };
}

function writeFormat(mod, size, mask) {
  const bits = bchFormat(mask);
  const bit = (i) => (bits >> i) & 1;
  // Top-left horizontal & vertical (skip timing at index 6)
  for (let i = 0; i <= 5; i++) mod[8 * size + i] = bit(14 - i);
  mod[8 * size + 7] = bit(8);
  mod[8 * size + 8] = bit(7);
  mod[7 * size + 8] = bit(6);
  for (let i = 0; i <= 5; i++) mod[(5 - i) * size + 8] = bit(5 - i);
  // Bottom-left vertical & top-right horizontal
  for (let i = 0; i <= 6; i++) mod[(size - 1 - i) * size + 8] = bit(14 - i);
  for (let i = 0; i <= 7; i++) mod[8 * size + (size - 8 + i)] = bit(7 - i);
}

function placeData(mod, fn, size, codewords) {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = right - dc;
        const idx = r * size + c;
        if (fn[idx]) continue;
        mod[idx] = bitIndex < totalBits ? (codewords[bitIndex >> 3] >> (7 - (bitIndex & 7))) & 1 : 0;
        bitIndex++;
      }
    }
    upward = !upward;
  }
}

function penalty(mod, size) {
  let score = 0;
  let dark = 0;
  // N1 (runs >= 5) + N3 (finder-like 1:1:3:1:1 with 4 light modules) on rows & cols
  for (let a = 0; a < size; a++) {
    let rRun = 1;
    let cRun = 1;
    let rPrev = mod[a * size];
    let cPrev = mod[a];
    dark += rPrev;
    for (let b = 1; b < size; b++) {
      const rv = mod[a * size + b];
      const cv = mod[b * size + a];
      dark += rv;
      if (rv === rPrev) rRun++;
      else {
        if (rRun >= 5) score += rRun - 2;
        rRun = 1;
        rPrev = rv;
      }
      if (cv === cPrev) cRun++;
      else {
        if (cRun >= 5) score += cRun - 2;
        cRun = 1;
        cPrev = cv;
      }
    }
    if (rRun >= 5) score += rRun - 2;
    if (cRun >= 5) score += cRun - 2;
    for (let b = 0; b <= size - 11; b++) {
      let rPat = 0;
      let cPat = 0;
      for (let k = 0; k < 11; k++) {
        rPat = (rPat << 1) | mod[a * size + b + k];
        cPat = (cPat << 1) | mod[(b + k) * size + a];
      }
      if (rPat === 0b10111010000 || rPat === 0b00001011101) score += 40;
      if (cPat === 0b10111010000 || cPat === 0b00001011101) score += 40;
    }
  }
  // N2 (2x2 same-color blocks)
  for (let r = 0; r < size - 1; r++) {
    const row = r * size;
    for (let c = 0; c < size - 1; c++) {
      const v = mod[row + c];
      if (v === mod[row + c + 1] && v === mod[row + size + c] && v === mod[row + size + c + 1]) score += 3;
    }
  }
  // N4 (dark ratio balance)
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

/** Encode a UTF-8 string into a QR matrix (`{ version, size, modules }`), or null if too long. */
export function encodeQr(text) {
  const bytes = new TextEncoder().encode(String(text ?? ""));
  let version = 0;
  for (let v = 1; v < VERSION_M.length; v++) {
    const [, g1, d1, g2, d2] = VERSION_M[v];
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    if (headerBits + bytes.length * 8 <= (g1 * d1 + g2 * d2) * 8) {
      version = v;
      break;
    }
  }
  if (!version) return null;

  const codewords = buildCodewords(bytes, version);
  const { size, mod: base, fn } = makeBaseMatrix(version);
  placeData(base, fn, size, codewords);

  let best = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.slice();
    const flip = MASKS[mask];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (!fn[idx] && flip(r, c)) candidate[idx] ^= 1;
      }
    }
    writeFormat(candidate, size, mask);
    const s = penalty(candidate, size);
    if (s < bestScore) {
      bestScore = s;
      best = candidate;
    }
  }
  return { version, size, modules: best };
}

/** Render a crisp, zero-inline-style, single-path inline SVG QR code with a 4-module quiet zone. */
export function qrSvg(text, { margin = 4 } = {}) {
  const qr = encodeQr(text);
  if (!qr) return "";
  const { size, modules } = qr;
  const full = size + margin * 2;
  const parts = [];
  for (let r = 0; r < size; r++) {
    const row = r * size;
    let c = 0;
    while (c < size) {
      if (!modules[row + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && modules[row + c]) c++;
      parts.push(`M${start + margin} ${r + margin}h${c - start}v1h-${c - start}z`);
    }
  }
  return `<svg class="qr-svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><rect width="${full}" height="${full}" fill="#fff"/><path fill="#101114" d="${parts.join("")}"/></svg>`;
}
