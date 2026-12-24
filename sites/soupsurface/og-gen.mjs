// node og-gen.mjs [out.png] — a CPU still for the share card (no deps, no GPU).
// Same idea as the live shader, much simplified: a 45-degree view, lenses from the real
// physics sim, each one refracting the bowl and mirroring a softbox.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import * as S from "./public/lib/sim.js";

const out = process.argv[2] || new URL("./public/og.png", import.meta.url).pathname;
const w = 1200, h = 630;
const sim = S.createSim(20260105, 110);
for (let i = 0; i < 240; i++) S.step(sim, 1 / 30, 1);
const cam = S.makeCamera(45, 1.55, w / h);
const drops = sim.drops.map((d) => ({ x: d.x, y: d.y, r: S.dropRadius(d) }));

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vn = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1); return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy; };
const fbm = (x, y) => 0.5 * vn(x, y) + 0.25 * vn(x * 2.03 + 17, y * 2.03 + 9) + 0.125 * vn(x * 4.1 + 3, y * 4.1 + 5);
const mix = (a, b, t) => a + (b - a) * t;

// the bowl contents at plane position (x, y)
function bed(x, y) {
  let c = [0.36 * (0.75 + 0.5 * fbm(x * 5, y * 5)), 0.15 * (0.75 + 0.5 * fbm(x * 5, y * 5)), 0.04];
  for (let k = 0; k < 4; k++) {
    const a = k * 1.3, cs = Math.cos(a), sn = Math.sin(a), qx = (x - 0.5) * cs - (y - 0.5) * sn, qy = (x - 0.5) * sn + (y - 0.5) * cs;
    const s = qy * 17 + fbm(qx * 2.2, qy * 2.2 + k * 5) * 9, f = s - Math.floor(s);
    const band = Math.min(1, f / 0.07) * (1 - Math.min(1, Math.max(0, (f - 0.72) / 0.07)));
    const cover = Math.min(1, Math.max(0, (fbm(qx * 3 + k * 13, qy * 3 + 7) - 0.4) / 0.14));
    const sh = 0.72 + 0.28 * Math.sin(Math.PI * Math.min(1, f / 0.75)), al = band * cover * 0.96;
    c = [mix(c[0], 0.95 * sh, al), mix(c[1], 0.88 * sh, al), mix(c[2], 0.7 * sh, al)];
  }
  for (let gx = Math.floor(x / 0.16) - 1; gx <= Math.floor(x / 0.16) + 1; gx++) for (let gy = Math.floor(y / 0.16) - 1; gy <= Math.floor(y / 0.16) + 1; gy++) {
    if (hash(gx, gy + 3.1) > 0.55) continue;
    const cx = (gx + 0.25 + 0.5 * hash(gx, gy)) * 0.16, cy = (gy + 0.25 + 0.5 * hash(gy, gx)) * 0.16, a = hash(gx + 8, gy) * 3.14;
    const dx = x - cx, dy = y - cy, lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a);
    const r = Math.hypot(lx / (0.05 + 0.04 * hash(gx, gy + 1)), ly / (0.028 + 0.02 * hash(gx + 2, gy)));
    if (r < 1) { const m = fbm(lx * 60, ly * 9) > 0.62 ? 0.5 : 0; c = [mix(mix(0.66, 0.5, Math.max(0, r - 0.55) / 0.45), 0.93, m), mix(mix(0.24, 0.35, r), 0.72, m), mix(mix(0.2, 0.3, r), 0.66, m)]; }
  }
  const sx = 0.62, sy = 0.4, dx = x - sx, dy = y - sy, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
  if (r < 0.085 * (0.42 + 0.58 * Math.abs(Math.cos(4 * th)) ** 2.6)) c = r < 0.017 ? [0.35, 0.16, 0.1] : [0.88 - 0.28 * Math.min(1, r / 0.04), 0.45 - 0.18 * Math.min(1, r / 0.04), 0.3 - 0.14 * Math.min(1, r / 0.04)];
  for (let gx = Math.floor(x / 0.065) - 1; gx <= Math.floor(x / 0.065) + 1; gx++) for (let gy = Math.floor(y / 0.065) - 1; gy <= Math.floor(y / 0.065) + 1; gy++) {
    if (hash(gx + 5, gy) > 0.2) continue;
    const cx = (gx + 0.2 + 0.6 * hash(gx, gy + 9)) * 0.065, cy = (gy + 0.2 + 0.6 * hash(gy, gx + 9)) * 0.065, R = 0.016, rr = Math.hypot(x - cx, y - cy);
    if (rr < R && rr > 0.55 * R) c = [mix(0.2, 0.72, 1 - Math.min(1, (rr - 0.55 * R) / (0.3 * R))), mix(0.55, 0.86, 1 - Math.min(1, (rr - 0.55 * R) / (0.3 * R))), mix(0.12, 0.45, 1 - Math.min(1, (rr - 0.55 * R) / (0.3 * R)))];
  }
  return c.map((v) => Math.max(v, 0) ** 2.2);
}

const box = (d, a, hx, hy) => { const cs = d[0] * a[0] + d[1] * a[1] + d[2] * a[2]; if (cs < 0.1) return 0;
  const ex = [-1, 0, 0], ey = [0, 0, 1]; // matches the shader basis for an axis along +y
  const gx = (d[0] * ex[0] + d[1] * ex[1] + d[2] * ex[2]) / cs, gy = (d[0] * ey[0] + d[1] * ey[1] + d[2] * ey[2]) / cs;
  return Math.abs(gx) < hx && Math.abs(gy) < hy ? 1 : 0; };
const el = (62 * Math.PI) / 180, axis = [0, Math.cos(el), Math.sin(el)];
const env = (d) => 0.02 + 40 * box(d, axis, 0.5, 0.34);

const frame = new Float32Array(w * h * 3);
for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
  const nx = (px + 0.5) / w, ny = (py + 0.5) / h;
  const sx = (nx * 2 - 1) * cam.aspect * cam.tanH, sy = (1 - ny * 2) * cam.tanH;
  let D = [0, 1, 2].map((i) => cam.fwd[i] + cam.right[i] * sx + cam.up[i] * sy);
  const L = Math.hypot(...D); D = D.map((v) => v / L);
  let col = [0.01, 0.007, 0.005];
  if (D[2] < -0.03) {
    const t = -cam.origin[2] / D[2], x = cam.origin[0] + D[0] * t, y = cam.origin[1] + D[1] * t, rb = Math.hypot(x - 0.5, y - 0.5);
    if (rb < 0.6) {
      let gx = 0, gy = 0, cov = 0;
      for (const d of drops) {
        const qx = x - d.x, qy = y - d.y, r2 = (qx * qx + qy * qy) / (d.r * d.r);
        if (r2 < 1) { const tt = 0.16 * d.r * 0.5; gx += (-2 * tt * qx) / (d.r * d.r); gy += (-2 * tt * qy) / (d.r * d.r); cov = 1; }
      }
      const n = (() => { const m = Math.hypot(gx, gy, 1); return [-gx / m, -gy / m, 1 / m]; })();
      const dn = D[0] * n[0] + D[1] * n[1] + D[2] * n[2];
      let Rv = [D[0] - 2 * dn * n[0], D[1] - 2 * dn * n[1], D[2] - 2 * dn * n[2]]; Rv[2] = Math.max(Rv[2], 0.02);
      const cosi = Math.max(0, -dn), F0 = cov ? 0.036 : 0.02, fres = F0 + (1 - F0) * (1 - cosi) ** 5;
      const slant = [D[0] / -D[2], D[1] / -D[2]], depth = 0.3;
      const bc = bed(x + (slant[0] * 0.75 + gx) * depth, y + (slant[1] * 0.75 + gy) * depth);
      const lit = 0.05 + 0.3 * (cov ? 1.6 : 1);
      const wall = 1 - 0.55 * Math.min(1, Math.max(0, (rb - 0.5) / 0.1));
      const tint = cov ? [1, 0.86, 0.5] : [1, 1, 1];
      const e = env(Rv) * fres;
      col = [e + bc[0] * lit * tint[0] * 0.55 * wall, e + bc[1] * lit * tint[1] * 0.55 * wall, e + bc[2] * lit * tint[2] * 0.55 * wall];
    } else if (rb < 0.73) col = [0.2, 0.08, 0.04].map((v, i) => v * (1 - (rb - 0.6) / 0.2) + [0, 0, 0][i]);
  }
  for (let c = 0; c < 3; c++) {
    const x = col[c], m = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    frame[(py * w + px) * 3 + c] = Math.min(1, Math.max(0, m)) ** (1 / 2.2);
  }
}

const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
const raw = Buffer.alloc((w * 3 + 1) * h);
for (let y = 0; y < h; y++) for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = Math.round(frame[y * w * 3 + x] * 255);
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
console.log("wrote", out, w, h, S.stats(sim));
