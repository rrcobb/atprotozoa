// Minimal QR Code encoder: byte mode, error-correction level M, versions 1-10
// (up to 214 bytes). Written for keyswap, which only ever encodes one short URL.
// The version cap is a payload cap, not a safety margin: a key link is ~150
// bytes and a short message fits too; anything longer is shown as text only.

const VERSIONS = {
  // [ecc codewords per block, [blocks, data codewords per block] groups...]
  1: [10, [1, 16]],
  2: [16, [1, 28]],
  3: [26, [1, 44]],
  4: [18, [2, 32]],
  5: [24, [2, 43]],
  6: [16, [4, 27]],
  7: [18, [4, 31]],
  8: [22, [2, 38], [2, 39]],
  9: [22, [3, 36], [2, 37]],
  10: [26, [4, 43], [1, 44]],
};
const ALIGN = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x; LOG[x] = i;
    x <<= 1; if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsGenerator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= gmul(g[j], EXP[i]);
    }
    g = next;
  }
  return g;
}
function rsRemainder(data, n) {
  const gen = rsGenerator(n);
  const rem = new Array(n).fill(0);
  for (const b of data) {
    const f = b ^ rem.shift();
    rem.push(0);
    if (f) for (let i = 0; i < n; i++) rem[i] ^= gmul(gen[i + 1], f);
  }
  return rem;
}

function capacity(v) {
  const [, ...groups] = VERSIONS[v];
  return groups.reduce((s, [n, k]) => s + n * k, 0);
}

function bitsFor(bytes, v) {
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v >= 10 ? 16 : 8);
  for (const b of bytes) put(b, 8);
  const cap = capacity(v) * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out.push(b);
  }
  return out;
}

function interleave(data, v) {
  const [eccLen, ...groups] = VERSIONS[v];
  const blocks = [];
  let pos = 0;
  for (const [n, k] of groups) for (let i = 0; i < n; i++) { blocks.push(data.slice(pos, pos + k)); pos += k; }
  const eccs = blocks.map((b) => rsRemainder(b, eccLen));
  const out = [];
  const maxK = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxK; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < eccLen; i++) for (const e of eccs) out.push(e[i]);
  return out;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0,
];

function penalty(m, size) {
  let p = 0, dark = 0;
  const line = (get) => {
    let run = 1, prev = get(0);
    for (let i = 1; i <= size; i++) {
      const cur = i < size ? get(i) : null;
      if (cur === prev) run++;
      else { if (run >= 5) p += 3 + run - 5; run = 1; prev = cur; }
    }
    // finder-like 1011101 with 4 light modules on either side
    const s = [];
    for (let i = 0; i < size; i++) s.push(get(i) ? 1 : 0);
    const pat = [1, 0, 1, 1, 1, 0, 1];
    for (let i = 0; i + 7 <= size; i++) {
      if (!pat.every((b, j) => s[i + j] === b)) continue;
      const before = i >= 4 && s.slice(i - 4, i).every((b) => b === 0);
      const after = i + 11 <= size && s.slice(i + 7, i + 11).every((b) => b === 0);
      if (before || after) p += 40;
    }
  };
  for (let r = 0; r < size; r++) line((i) => m[r][i]);
  for (let c = 0; c < size; c++) line((i) => m[i][c]);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    if (m[r][c]) dark++;
    if (r + 1 < size && c + 1 < size && m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
  }
  const total = size * size;
  p += 10 * (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1);
  return p;
}

// Returns { size, modules } where modules[y][x] is true for a dark module.
export function encode(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1;
  while (v <= 10 && bytes.length + 2 + (v >= 10 ? 1 : 0) > capacity(v)) v++;
  if (v > 10) throw new Error("too long for a QR code here (" + bytes.length + " bytes)");
  const size = 17 + 4 * v;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark, isFn = true) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    mod[y][x] = dark; if (isFn) fn[y][x] = true;
  };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, d !== 4 && d !== 2);
    }
  }
  const ap = ALIGN[v];
  for (const ay of ap) for (const ax of ap) {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === ap[ap.length - 1]) || (ay === 6 && ax === ap[ap.length - 1])) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  const drawFormat = (mask) => {
    const data = mask; // level M = 00
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const b = (i) => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, b(i));
    set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, b(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, bit); set(b, a, bit);
    }
  }

  const codewords = interleave(bitsFor(bytes, v), v);
  const dbits = [];
  for (const cw of codewords) for (let i = 7; i >= 0; i--) dbits.push((cw >>> i) & 1);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!fn[y][x] && k < dbits.length) mod[y][x] = dbits[k++] === 1;
    }
  }

  let best = null, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const trial = mod.map((row) => row.slice());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (!fn[y][x] && MASKS[mask](y, x)) trial[y][x] = !trial[y][x];
    }
    const saved = mod.map((row) => row.slice());
    for (let y = 0; y < size; y++) mod[y] = trial[y];
    drawFormat(mask);
    const score = penalty(mod, size);
    if (score < bestScore) { bestScore = score; best = mod.map((row) => row.slice()); }
    for (let y = 0; y < size; y++) mod[y] = saved[y];
  }
  return { size, modules: best, version: v };
}

// Paint onto a <canvas>: dark modules on a white quiet zone (scanners want it).
export function drawQR(canvas, text, px = 4) {
  const { size, modules } = encode(text);
  const quiet = 4;
  const dim = (size + quiet * 2) * px;
  canvas.width = dim; canvas.height = dim;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, dim, dim);
  ctx.fillStyle = "#000";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (modules[y][x]) ctx.fillRect((x + quiet) * px, (y + quiet) * px, px, px);
  }
}
