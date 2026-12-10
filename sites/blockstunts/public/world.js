// World generation: a 512x512 heightfield where one cell is a quarter of a
// "minecraft block" (so ~4x the resolution), plus a closed race track carved
// into it. Everything is deterministic from a numeric seed.

export const N = 512;
export const MASK = N - 1;
export const SEA = 14;          // water surface height, in cells
export const ROAD_HALF = 4;     // asphalt half-width, in cells
export const KERB = 5.5;        // asphalt + kerb half-width
const BLEND = 7;                // full road height out to here, then blends into terrain
const REACH = 20;               // terrain stops feeling the road beyond here

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, y, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, s), b = hash2(ix + 1, iy, s);
  const c = hash2(ix, iy + 1, s), d = hash2(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function packRGB(r, g, b) {
  return (255 << 24) | (Math.max(0, Math.min(255, b | 0)) << 16) | (Math.max(0, Math.min(255, g | 0)) << 8) | Math.max(0, Math.min(255, r | 0));
}

export function buildWorld(seed) {
  const rand = rng(seed);
  const s1 = (rand() * 1e6) | 0, s2 = (rand() * 1e6) | 0, s3 = (rand() * 1e6) | 0, s4 = (rand() * 1e6) | 0;

  const terrain = (x, y) =>
    26 +
    (vnoise(x / 120, y / 120, s1) - 0.5) * 28 +
    (vnoise(x / 45, y / 45, s2) - 0.5) * 14 +
    (vnoise(x / 18, y / 18, s3) - 0.5) * 6 +
    (vnoise(x / 7, y / 7, s4) - 0.5) * 2.4;

  // ---- track: a wobbly closed loop, star-shaped around the map centre ----
  const p1 = rand() * 6.28, p2 = rand() * 6.28, p3 = rand() * 6.28, sq = 0.78 + rand() * 0.2;
  let path = null;
  for (let amp = 1, tries = 0; tries < 10; tries++, amp *= 0.85) {
    const fine = [];
    for (let k = 0; k < 8000; k++) {
      const th = (k / 8000) * Math.PI * 2;
      const r = 108 + amp * (26 * Math.sin(2 * th + p1) + 15 * Math.sin(3 * th + p2) + 6 * Math.sin(5 * th + p3));
      fine.push([N / 2 + r * Math.cos(th), N / 2 + r * Math.sin(th) * sq]);
    }
    // resample at ~1 cell spacing
    const cum = [0];
    for (let k = 1; k <= fine.length; k++) {
      const a = fine[k - 1], b = fine[k % fine.length];
      cum.push(cum[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = cum[cum.length - 1];
    const M = Math.round(total);
    const px = new Float32Array(M), py = new Float32Array(M);
    let k = 0;
    for (let i = 0; i < M; i++) {
      const target = (i / M) * total;
      while (cum[k + 1] < target) k++;
      const f = (target - cum[k]) / (cum[k + 1] - cum[k]);
      const a = fine[k], b = fine[(k + 1) % fine.length];
      px[i] = a[0] + (b[0] - a[0]) * f;
      py[i] = a[1] + (b[1] - a[1]) * f;
    }
    // tightest corner: heading change over a 6-cell stride
    let worst = 0;
    for (let i = 0; i < M; i++) {
      const a = Math.atan2(py[(i + 6) % M] - py[i], px[(i + 6) % M] - px[i]);
      const b = Math.atan2(py[(i + 12) % M] - py[(i + 6) % M], px[(i + 12) % M] - px[(i + 6) % M]);
      let d = Math.abs(b - a);
      if (d > Math.PI) d = Math.PI * 2 - d;
      worst = Math.max(worst, d);
    }
    path = { px, py, M };
    if (worst < 0.5) break; // radius of curvature > ~12 cells
  }
  const { px, py, M } = path;

  // road height: terrain under the centreline, smoothed hard, then ramps added
  let rh = new Float32Array(M);
  for (let i = 0; i < M; i++) rh[i] = Math.max(SEA + 4, terrain(px[i], py[i]));
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float32Array(M);
    const w = 20;
    for (let i = 0; i < M; i++) {
      let sum = 0;
      for (let j = -w; j <= w; j++) sum += rh[(i + j + M) % M];
      out[i] = sum / (2 * w + 1);
    }
    rh = out;
  }
  // jump ramps: climb RAMP_H over RAMP_L cells, then fall off the lip
  const RAMP_H = 4, RAMP_L = 14;
  const ramps = [0.2, 0.5, 0.8].map((f) => Math.floor(f * M));
  const rampAt = new Int16Array(M).fill(-1);
  for (const s0 of ramps) {
    for (let j = 0; j < RAMP_L; j++) {
      const i = (s0 + j) % M;
      rh[i] += RAMP_H * ((j + 1) / RAMP_L);
      rampAt[i] = j;
    }
  }

  // stamp the path into the grid: nearest centreline point per cell
  const dist = new Float32Array(N * N).fill(1e9);
  const near = new Int32Array(N * N).fill(-1);
  for (let i = 0; i < M; i++) {
    const cx = px[i], cy = py[i];
    const x0 = Math.floor(cx - REACH), x1 = Math.ceil(cx + REACH);
    const y0 = Math.floor(cy - REACH), y1 = Math.ceil(cy + REACH);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d > REACH) continue;
        const c = (y & MASK) * N + (x & MASK);
        if (d < dist[c]) { dist[c] = d; near[c] = i; }
      }
    }
  }

  // ---- heights + colours ----
  const hr = new Uint8Array(N * N);   // render/physics ground height (water clamped to SEA)
  const raw = new Uint8Array(N * N);  // height before the water clamp
  const road = new Uint8Array(N * N); // 1 asphalt/kerb, 0 not
  const col = new Uint32Array(N * N);
  const side = new Uint32Array(N * N);

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const c = y * N + x;
      let h = terrain(x + 0.5, y + 0.5);
      const rr = Math.hypot(x - N / 2, y - N / 2);
      if (rr > 185) h += Math.pow((rr - 185) / 6, 1.6);
      const d = dist[c];
      if (d < REACH) {
        let w = 1;
        if (d > BLEND) { const t = (d - BLEND) / (REACH - BLEND); w = 1 - t * t * (3 - 2 * t); }
        h = h * (1 - w) + rh[near[c]] * w;
      }
      h = Math.max(1, Math.min(250, Math.round(h)));
      raw[c] = h;
      hr[c] = Math.max(h, SEA);
    }
  }

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const c = y * N + x;
      const h = raw[c];
      const j = 0.9 + hash2(x, y, s1 ^ 77) * 0.2;
      let r, g, b;
      const d = dist[c], ni = near[c];
      if (d <= KERB && ni >= 0) {
        road[c] = 1;
        const ramp = rampAt[ni] >= 0;
        if (d <= ROAD_HALF) {
          const v = 62 + hash2(x, y, 5) * 10;
          r = g = b = v;
          if (ni < 4) { // chequered start line
            const chk = ((x >> 1) + (y >> 1)) & 1;
            r = g = b = chk ? 235 : 30;
          } else if (ramp) {
            const stripe = (rampAt[ni] >> 1) & 1;
            r = stripe ? 250 : 40; g = stripe ? 190 : 40; b = stripe ? 30 : 40;
          } else if (d < 0.6 && ((ni / 5) | 0) % 2 === 0) {
            r = g = b = 215;
          }
        } else {
          const k = ((ni / 3) | 0) & 1;
          r = k ? 225 : 235; g = k ? 40 : 235; b = k ? 40 : 235;
        }
      } else if (h < SEA) {
        const depth = Math.min(1, (SEA - h) / 8);
        r = 50 - 30 * depth; g = 120 - 50 * depth; b = 190 - 50 * depth;
        r *= j; g *= j; b *= j;
      } else if (h <= SEA + 1) {
        r = 214; g = 198; b = 140; r *= j; g *= j; b *= j;
      } else if (h < 38) {
        const patch = vnoise(x / 9, y / 9, s2) > 0.55;
        r = patch ? 78 : 92; g = patch ? 150 : 168; b = patch ? 62 : 70;
        r *= j; g *= j; b *= j;
      } else if (h < 52) {
        const m = 0.8 + (h - 38) / 60;
        r = 118 * m; g = 112 * m; b = 104 * m; r *= j; g *= j; b *= j;
      } else {
        r = 236; g = 240; b = 248; r *= j; g *= j; b *= j;
      }
      // fake sun from the north-west: steps facing it are bright, away are dim
      const hw = hr[y * N + ((x - 1) & MASK)], hn = hr[((y - 1) & MASK) * N + x];
      const lit = 1 + 0.07 * Math.max(-3, Math.min(3, (hw - hr[c]) + (hn - hr[c]) > 0 ? -1 : 1));
      r *= lit; g *= lit; b *= lit;
      col[c] = packRGB(r, g, b);
      side[c] = packRGB(r * 0.68, g * 0.68, b * 0.7);
    }
  }

  // tangents for the path
  const tx = new Float32Array(M), ty = new Float32Array(M);
  for (let i = 0; i < M; i++) {
    const a = (i + 2) % M, b = (i - 2 + M) % M;
    const dx = px[a] - px[b], dy = py[a] - py[b], l = Math.hypot(dx, dy) || 1;
    tx[i] = dx / l; ty[i] = dy / l;
  }
  // curvature (heading change per cell) for the rival's cornering speed
  const curv = new Float32Array(M);
  for (let i = 0; i < M; i++) {
    const a = Math.atan2(ty[(i + 10) % M], tx[(i + 10) % M]);
    const b = Math.atan2(ty[i], tx[i]);
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    curv[i] = Math.abs(d) / 10;
  }

  return { seed, hr, raw, road, col, side, dist, near, path: { px, py, tx, ty, rh, curv, M } };
}

// bilinear ground height for physics; cell (ix,iy) has its height at its centre
export function groundAt(world, x, y) {
  const fx = x - 0.5, fy = y - 0.5;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const u = fx - ix, v = fy - iy;
  const hr = world.hr;
  const a = hr[(iy & MASK) * N + (ix & MASK)], b = hr[(iy & MASK) * N + ((ix + 1) & MASK)];
  const c = hr[((iy + 1) & MASK) * N + (ix & MASK)], d = hr[((iy + 1) & MASK) * N + ((ix + 1) & MASK)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
