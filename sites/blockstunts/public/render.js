// Software renderer: a Comanche-style voxel-space heightfield march (nearest
// cell sampling, so the world stays blocky) into a small ImageData, then flat-
// shaded polygon cars drawn over it, 1991 style.

import { N, MASK } from "./world.js";

export const W = 400;
export const H = 225;
const FOCAL = W / 2; // 90 degree horizontal fov
const MAXZ = 420;
const FOG = [186, 214, 238];

export function makeRenderer(canvas) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(W, H);
  const u32 = new Uint32Array(img.data.buffer);
  const dbuf = new Float32Array(W * H);
  const skyRow = new Uint32Array(H);
  return { ctx, img, u32, dbuf, skyRow, canvas };
}

const pack = (r, g, b) => (255 << 24) | (b << 16) | (g << 8) | r;

// cam: { x, y, h, yaw, horizon }  (forward = (cos yaw, sin yaw), right = (sin yaw, -cos yaw))
export function renderWorld(R, world, cam) {
  const { u32, dbuf, skyRow } = R;
  const { hr, col, side } = world;
  const fx = Math.cos(cam.yaw), fy = Math.sin(cam.yaw);
  const rx = Math.sin(cam.yaw), ry = -Math.cos(cam.yaw);
  const hz = cam.horizon;
  const ch = cam.h;
  const cx = ((cam.x % N) + N) % N, cy = ((cam.y % N) + N) % N;

  for (let y = 0; y < H; y++) {
    const t = Math.max(0, Math.min(1, y / Math.max(1, hz)));
    // deep blue overhead fading to the fog colour at the horizon
    skyRow[y] = pack(
      (60 + (FOG[0] - 60) * t * t) | 0,
      (120 + (FOG[1] - 120) * t * t) | 0,
      (215 + (FOG[2] - 215) * t) | 0
    );
  }
  dbuf.fill(1e9);

  for (let i = 0; i < W; i++) {
    const s = (2 * (i + 0.5)) / W - 1;
    const dx = fx + rx * s, dy = fy + ry * s;
    let ybuf = H;
    let z = 1, zprev = 0.5, dz = 0.5, prevh = 1e9;
    while (z < MAXZ && ybuf > 0) {
      const px = ((cx + dx * z + 4096) | 0) & MASK;
      const py = ((cy + dy * z + 4096) | 0) & MASK;
      const idx = (py << 9) | px;
      const h = hr[idx];
      const y = (hz + ((ch - h) * FOCAL) / z) | 0;
      if (y < ybuf) {
        let top = col[idx], sd = side[idx];
        const f = Math.min(1, (z / MAXZ) * (z / MAXZ) * 1.15);
        if (f > 0.01) {
          const f1 = 1 - f;
          top = pack(((top & 255) * f1 + FOG[0] * f) | 0, (((top >> 8) & 255) * f1 + FOG[1] * f) | 0, (((top >> 16) & 255) * f1 + FOG[2] * f) | 0);
          sd = pack(((sd & 255) * f1 + FOG[0] * f) | 0, (((sd >> 8) & 255) * f1 + FOG[1] * f) | 0, (((sd >> 16) & 255) * f1 + FOG[2] * f) | 0);
        }
        let topEnd = ybuf;
        if (h > prevh) {
          // a step up ahead of us: only the sliver between the cell's far and
          // near edges is top face, the rest down to the previous span is wall
          const rows = ch > h ? ((ch - h) * FOCAL * (1 / zprev - 1 / z)) : 0;
          topEnd = Math.min(ybuf, y + Math.ceil(rows));
        }
        const y0 = y < 0 ? 0 : y;
        for (let yy = y0; yy < ybuf; yy++) {
          const o = yy * W + i;
          u32[o] = yy < topEnd ? top : sd;
          dbuf[o] = z;
        }
        ybuf = y;
      }
      prevh = h;
      zprev = z;
      z += dz;
      dz = 0.5 + z * 0.012;
    }
    for (let y = 0, e = Math.min(ybuf, H); y < e; y++) u32[y * W + i] = skyRow[y];
  }
  R.ctx.putImageData(R.img, 0, 0);
}

// ---- cars ----

function project(cam, x, y, z) {
  const dx = x - cam.x, dy = y - cam.y;
  const fx = Math.cos(cam.yaw), fy = Math.sin(cam.yaw);
  const depth = dx * fx + dy * fy;
  const right = dx * Math.sin(cam.yaw) - dy * Math.cos(cam.yaw);
  return { d: depth, sx: W / 2 + (right * FOCAL) / depth, sy: cam.horizon + ((cam.h - z) * FOCAL) / depth };
}

// [centre fwd, centre right, centre up, length, width, height, colourKey]
const BOX = [
  [0, 0, 1.5, 7, 3.6, 1.2, "body"],
  [-0.4, 0, 2.7, 3.2, 2.6, 1.2, "cab"],
  [-3.3, 0, 3.0, 0.9, 4.0, 0.3, "wing"],
  [-3.3, 1.2, 2.3, 0.4, 0.4, 1.3, "dark"],
  [-3.3, -1.2, 2.3, 0.4, 0.4, 1.3, "dark"],
  [2.4, 2.0, 0.8, 1.7, 0.9, 1.7, "dark"],
  [2.4, -2.0, 0.8, 1.7, 0.9, 1.7, "dark"],
  [-2.4, 2.0, 0.8, 1.7, 0.9, 1.7, "dark"],
  [-2.4, -2.0, 0.8, 1.7, 0.9, 1.7, "dark"],
];
// corner signs and the shade of each face (top, bottom, front, back, left, right)
const FACES = [
  { v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], k: 1.0 },
  { v: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]], k: 0.4 },
  { v: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]], k: 0.85 },
  { v: [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]], k: 0.6 },
  { v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], k: 0.78 },
  { v: [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]], k: 0.7 },
];

// car: { x, y, z, yaw, pitch }, paint: [r,g,b]
export function drawCar(R, cam, car, paint, opts = {}) {
  const { ctx, dbuf } = R;
  const cy = Math.cos(car.yaw), sy = Math.sin(car.yaw);
  const cp = Math.cos(car.pitch), sp = Math.sin(car.pitch);
  const wp = (lf, lr, lu) => {
    const f2 = lf * cp - lu * sp, u2 = lf * sp + lu * cp;
    return [car.x + cy * f2 + sy * lr, car.y + sy * f2 - cy * lr, car.z + u2];
  };

  const centre = project(cam, car.x, car.y, car.z + 2);
  if (centre.d < 2 || centre.d > 330) return;
  if (opts.occlude) {
    // hidden if the terrain at the car's screen position is nearer than it
    const sxp = Math.round(centre.sx), syp = Math.round(centre.sy);
    if (sxp < 0 || sxp >= W || syp < 0 || syp >= H) return;
    if (dbuf[syp * W + sxp] < centre.d - 3) return;
  }

  // ground shadow
  const sh = [[-4, -2.4], [4, -2.4], [4, 2.4], [-4, 2.4]].map(([a, b]) => {
    const wx = car.x + cy * a + sy * b, wy = car.y + sy * a - cy * b;
    return project(cam, wx, wy, car.groundZ ?? car.z);
  });
  if (sh.every((p) => p.d > 0.5)) {
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    sh.forEach((p, i) => (i ? ctx.lineTo(p.sx, p.sy) : ctx.moveTo(p.sx, p.sy)));
    ctx.fill();
  }

  const polys = [];
  const colors = { body: paint, cab: paint.map((c) => c * 0.8), wing: paint.map((c) => c * 0.55), dark: [26, 26, 30] };
  for (const [lf, lr, lu, len, wid, hei, key] of BOX) {
    const base = colors[key];
    for (const f of FACES) {
      const pts = f.v.map(([a, b, c]) => project(cam, ...wp(lf + (a * len) / 2, lr + (b * wid) / 2, lu + (c * hei) / 2)));
      if (pts.some((p) => p.d < 0.5)) continue;
      let d = 0;
      for (const p of pts) d += p.d;
      let shade = f.k;
      // windshield: the front face of the cabin is glass
      let rgb = base;
      if (key === "cab" && f.k === 0.85) rgb = [30, 50, 70];
      polys.push({ d: d / 4, pts, rgb, shade });
    }
  }
  polys.sort((a, b) => b.d - a.d);
  for (const p of polys) {
    ctx.fillStyle = `rgb(${(p.rgb[0] * p.shade) | 0},${(p.rgb[1] * p.shade) | 0},${(p.rgb[2] * p.shade) | 0})`;
    ctx.beginPath();
    p.pts.forEach((q, i) => (i ? ctx.lineTo(q.sx, q.sy) : ctx.moveTo(q.sx, q.sy)));
    ctx.closePath();
    ctx.fill();
  }
}
