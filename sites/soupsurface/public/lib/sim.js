// Oil on broth: the physics half of soupsurface. Pure JS, no DOM, so it runs under node.
//
// Every droplet is a thin lens with a fixed edge slope, so its volume goes as R^3
// (R = the radius of the circle with the same area). Its outline is R times a few
// Fourier modes of the angle, so it can be an oval, a lobed plate or a crumpled
// slab: old oil grows a skin ("hard") that keeps a shape instead of relaxing round,
// presses against neighbours like crustal plates and only fuses after sustained
// pressure. Volume is the conserved quantity: merging moves volume
// from the smaller lens into the larger one over a few tenths of a second (the
// renderer smooth-unions the two overlapping lenses, which is what forms the
// neck) and splitting hands half to each child. Nothing but drip() ever adds oil.

export const BOWL = { cx: 0.5, cy: 0.5, r: 0.58 };
// Slots in the GPU drop buffer (1024 vec4s = 16 KB). drip/sprinkle stop here.
export const CAP = 1024;
export const R_MIN = 0.005;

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

const vol = (r) => r * r * r;
const MODES = 4; // outline harmonics k = 2..5, stored as (cos, sin) pairs
const radius = (v) => Math.cbrt(v);
const ease = (s) => s * s * (3 - 2 * s);

// Light rigs, in gnomonic sky coordinates around the rig axis (1.0 = 45 degrees off axis).
// Radiance is premultiplied into color in the shader; ambient is the dim room.
const W = [1, 0.95, 0.86];
export const RIGS = [
  { id: "softbox", name: "softbox", ambient: [0.012, 0.009, 0.007],
    shapes: [{ t: "rect", x: 0, y: 0, hx: 0.42, hy: 0.3, c: W, k: 34 }] },
  { id: "window", name: "window", ambient: [0.006, 0.01, 0.016],
    shapes: [-1, 1].flatMap((i) => [-1, 1].map((j) => ({ t: "rect", x: i * 0.17, y: j * 0.23, hx: 0.15, hy: 0.21, c: [0.82, 0.92, 1], k: 46 }))) },
  { id: "ring", name: "ring light", ambient: [0.008, 0.006, 0.006],
    shapes: Array.from({ length: 12 }, (_, i) => ({ t: "disc", x: Math.cos((i / 12) * 6.2832) * 0.4, y: Math.sin((i / 12) * 6.2832) * 0.4, hx: 0.05, hy: 0.05, c: [1, 0.97, 0.92], k: 90 })) },
  { id: "strips", name: "strip lights", ambient: [0.006, 0.006, 0.01],
    shapes: [{ t: "rect", x: -0.55, y: 0, hx: 0.07, hy: 0.6, c: [1, 0.98, 0.95], k: 60 }, { t: "rect", x: 0.55, y: 0, hx: 0.07, hy: 0.6, c: [0.9, 0.95, 1], k: 60 }] },
  { id: "leds", name: "neon leds", ambient: [0.004, 0.004, 0.008],
    shapes: [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => ({ t: "disc", x: i * 0.3, y: j * 0.3, hx: 0.045, hy: 0.045, c: [[0.2, 0.9, 1], [1, 0.25, 0.7], [1, 0.7, 0.2]][(i + j + 2) % 3], k: 120 }))) },
  { id: "sunset", name: "sunset", ambient: [0.03, 0.016, 0.016],
    shapes: [{ t: "disc", x: 0, y: -0.04, hx: 0.11, hy: 0.11, c: [1, 0.55, 0.2], k: 130 }, { t: "rect", x: 0, y: -0.27, hx: 4, hy: 0.09, c: [1, 0.45, 0.2], k: 12 }, { t: "rect", x: 0, y: 0.3, hx: 4, hy: 0.2, c: [0.55, 0.3, 0.5], k: 3 }] },
];

// Gentle swirl: a stream function of a few drifting sines. Strength scales with heat.
const WAVES = [[9.1, 3.3, 0.7, 0.31], [-4.2, 8.7, 1.1, 0.23], [6.4, -7.9, 0.5, 0.19], [-11.3, -2.1, 1.7, 0.13]];
function flow(x, y, t, heat, out) {
  let ux = 0, uy = 0;
  for (const [kx, ky, w, a] of WAVES) {
    const c = Math.cos(kx * x + ky * y + w * t) * a;
    ux += ky * c; uy -= kx * c;
  }
  out[0] = ux * 0.0035 * heat; out[1] = uy * 0.0035 * heat;
}

export function createSim(seed, count) {
  const rand = rng(seed ^ 0x5eed);
  const sim = {
    rand, t: 0, drops: [], merging: [], merges: 0, splits: 0, added: 0,
    gravity: [0, 0], initial: 0,
  };
  for (let n = 0; n < count; n++) {
    for (let tries = 0; tries < 40; tries++) {
      const r = R_MIN + 0.034 * Math.pow(rand(), 2.2);
      const a = rand() * 6.2832, d = Math.sqrt(rand()) * (BOWL.r - r - 0.01);
      const x = BOWL.cx + Math.cos(a) * d, y = BOWL.cy + Math.sin(a) * d;
      if (sim.drops.every((o) => Math.hypot(o.x - x, o.y - y) > radius(o.V) + r + 0.004)) {
        const d = mk(sim, x, y, vol(r));
        // skinned plates start as ovals and lobed slabs, fluid oil as slightly wobbly lenses
        roughen(sim, d, 0.3 + 0.9 * d.hard);
        bump(d, 2, sim.rand() * 6.2832, 0.35 * d.hard);
        limitShape(d);
        sim.drops.push(d);
        break;
      }
    }
  }
  sim.initial = totalVolume(sim);
  return sim;
}

// A third of the oil stays fluid (hard = 0, fuses on touch); the rest has a skin of
// varying stiffness, which decides how long a shape persists and how long two
// plates must be pressed together before they merge.
function mk(sim, x, y, V, hard) {
  if (hard === undefined) { const q = sim.rand(); hard = q < 0.35 ? 0 : 0.2 + 0.7 * sim.rand(); }
  return { x, y, vx: 0, vy: 0, V, busy: false, cool: 0, hard, w: 0, m: new Array(2 * MODES).fill(0), press: 0, with: null };
}
// area-preserving: the mean of rho^2 over the angle is 1 once divided by this
function shapeNorm(m) {
  let s = 0;
  for (let i = 0; i < 2 * MODES; i++) s += m[i] * m[i];
  return Math.sqrt(1 + 0.5 * s);
}
// distance from a lens centre to its outline in direction ang
export function edge(d, ang) {
  let rho = 1;
  for (let i = 0; i < MODES; i++) { const k = i + 2; rho += d.m[2 * i] * Math.cos(k * ang) + d.m[2 * i + 1] * Math.sin(k * ang); }
  return (radius(d.V) * rho) / shapeNorm(d.m);
}
// add amt * cos(k (theta - ang)) to the outline: positive grows a lobe at ang
function bump(d, k, ang, amt) {
  const i = k - 2;
  d.m[2 * i] += amt * Math.cos(k * ang); d.m[2 * i + 1] += amt * Math.sin(k * ang);
}
// rho must stay above the shader's 0.2 floor: 0.8 total amplitude leaves the thinnest
// neck at 0.2 R, which is as pinched as a plate can get while still one piece
const SHAPE_MAX = 0.8;
function limitShape(d) {
  let s = 0;
  for (let i = 0; i < MODES; i++) s += Math.hypot(d.m[2 * i], d.m[2 * i + 1]);
  if (s > SHAPE_MAX) for (let i = 0; i < 2 * MODES; i++) d.m[i] *= SHAPE_MAX / s;
}
function spinShape(d, dt) {
  d.w = Math.max(-3, Math.min(3, d.w)) * Math.exp(-0.8 * dt);
  for (let i = 0; i < MODES; i++) {
    const a = (i + 2) * d.w * dt, c = Math.cos(a), s = Math.sin(a), x = d.m[2 * i], y = d.m[2 * i + 1];
    d.m[2 * i] = x * c - y * s; d.m[2 * i + 1] = x * s + y * c;
  }
}
function roughen(sim, d, amp) {
  for (let i = 0; i < MODES; i++) {
    d.m[2 * i] += (sim.rand() - 0.5) * 2 * amp / (i + 1);
    d.m[2 * i + 1] += (sim.rand() - 0.5) * 2 * amp / (i + 1);
  }
  limitShape(d);
}
// cutting a lens along a line with normal (nx, ny): each half is flat against the cut
function splitShape(sim, a, b, nx, ny) {
  const ang = Math.atan2(ny, nx), half = a.m.map((v) => v * 0.5);
  for (const d of [a, b]) {
    d.m = half.slice();
    bump(d, 2, ang, -0.16);
    roughen(sim, d, 0.04);
  }
}
export const dropRadius = (d) => radius(d.V);
export function totalVolume(sim) { let s = 0; for (const d of sim.drops) s += d.V; return s; }

export function drip(sim, x, y, r = 0.012) {
  if (sim.drops.length >= CAP) return false;
  const V = vol(r);
  sim.drops.push(mk(sim, x, y, V));
  sim.added += V;
  return true;
}
export function sprinkle(sim, n, x = BOWL.cx, y = BOWL.cy, spread = BOWL.r * 0.9) {
  for (let i = 0; i < n; i++) {
    const a = sim.rand() * 6.2832, d = Math.sqrt(sim.rand()) * spread;
    drip(sim, x + Math.cos(a) * d, y + Math.sin(a) * d, R_MIN + sim.rand() * sim.rand() * 0.018);
  }
}

// The spoon: pulls nearby oil along with it, and a fast pass shears a fat pool in two.
export function stir(sim, x, y, sx, sy, dt) {
  const speed = Math.hypot(sx, sy);
  const born = [];
  for (const d of sim.drops) {
    if (d.busy) continue;
    const dx = d.x - x, dy = d.y - y, r = radius(d.V);
    const w = Math.exp(-(dx * dx + dy * dy) / (2 * 0.06 * 0.06));
    const k = Math.min(1, 14 * w * dt);
    d.vx += (sx * 0.5 - d.vx) * k; d.vy += (sy * 0.5 - d.vy) * k;
    // the spoon stretches a plate along its path and spins it by the offset of the pull
    bump(d, 2, Math.atan2(sy, sx), 0.1 * k * Math.min(speed, 2) * (1 - 0.5 * d.hard));
    d.w -= k * 0.8 * (dx * sy - dy * sx) / 0.06;
    limitShape(d);
    if (speed > 0.9 && w > 0.4 && r > 0.016 && sim.drops.length + born.length < CAP - 1) {
      const rc = radius(d.V / 2), nx = -sy / speed, ny = sx / speed, off = rc * 1.15;
      born.push(mk(sim, d.x - nx * off, d.y - ny * off, d.V / 2, d.hard));
      splitShape(sim, d, born[born.length - 1], nx, ny);
      d.V /= 2; d.x += nx * off; d.y += ny * off;
      d.cool = born[born.length - 1].cool = 0.7;
      born[born.length - 1].vx = d.vx - nx * 0.05; born[born.length - 1].vy = d.vy - ny * 0.05;
      d.vx += nx * 0.05; d.vy += ny * 0.05;
      sim.splits++;
    }
  }
  for (const b of born) sim.drops.push(b);
}

function startMerge(sim, a, b) {
  const [s, L] = a.V < b.V ? [a, b] : [b, a];
  const Vt = s.V + L.V;
  sim.merging.push({
    s, L, t: 0, vs: s.V, vl: L.V,
    sx: s.x, sy: s.y, lx: L.x, ly: L.y,
    cx: (s.x * s.V + L.x * L.V) / Vt, cy: (s.y * s.V + L.y * L.V) / Vt,
    vx: (s.vx * s.V + L.vx * L.V) / Vt, vy: (s.vy * s.V + L.vy * L.V) / Vt,
    T: 0.3 + 7 * radius(s.V),
    hard: (s.hard * s.V + L.hard * L.V) / Vt,
  });
  s.busy = L.busy = true;
  s.with = L.with = null; s.press = L.press = 0;
}

const CELL = 0.12;
const GN = Math.ceil(1 / CELL) + 1;

export function step(sim, dt, heat = 1) {
  sim.t += dt;
  const ds = sim.drops;
  const n = ds.length;
  const grid = new Map();
  const key = (cx, cy) => cx * 64 + cy;
  for (let i = 0; i < n; i++) {
    const k = key(Math.floor(ds[i].x / CELL) + 1, Math.floor(ds[i].y / CELL) + 1);
    const l = grid.get(k);
    if (l) l.push(i); else grid.set(k, [i]);
  }
  const u = [0, 0];
  for (let i = 0; i < n; i++) {
    const a = ds[i];
    if (a.cool > 0) a.cool -= dt;
    if (a.busy) continue;
    const ra = radius(a.V);
    flow(a.x, a.y, sim.t, heat, u);
    // bigger lenses are dragged less by the flow than skin-thin ones
    const g = 2.2 / (1 + ra * 30);
    a.vx += (u[0] - a.vx) * g * dt + sim.gravity[0] * dt;
    a.vy += (u[1] - a.vy) * g * dt + sim.gravity[1] * dt;
    // capillary attraction between floating lenses (the cheerios effect): the bigger
    // neighbour pulls harder, and the pull falls off with distance squared
    const cx = Math.floor(a.x / CELL) + 1, cy = Math.floor(a.y / CELL) + 1;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const l = grid.get(key(cx + ox, cy + oy));
      if (!l) continue;
      for (const j of l) {
        if (j === i) continue;
        const b = ds[j];
        const rb = radius(b.V);
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1e-6;
        if (dist > 7 * (ra + rb)) continue;
        const acc = (1.4 * rb * rb * rb) / (Math.max(dist, ra + rb) ** 2);
        a.vx += (dx / dist) * acc * dt; a.vy += (dy / dist) * acc * dt;
      }
    }
  }
  // a hot fat pool occasionally pinches into two, which keeps the bowl from collapsing to one blob
  const born = [];
  for (const d of ds) {
    if (d.busy || d.cool > 0 || d.V < 3e-5 || ds.length + born.length >= CAP - 1) continue;
    if (sim.rand() < 0.12 * heat * dt * (radius(d.V) / 0.03)) {
      const rc = radius(d.V / 2), a = sim.rand() * 6.2832, nx = Math.cos(a), ny = Math.sin(a), off = rc * 1.15;
      const b = mk(sim, d.x - nx * off, d.y - ny * off, d.V / 2, d.hard);
      splitShape(sim, d, b, nx, ny);
      d.V /= 2; d.x += nx * off; d.y += ny * off;
      d.cool = b.cool = 1.2;
      d.vx += nx * 0.03; d.vy += ny * 0.03; b.vx = d.vx - nx * 0.06; b.vy = d.vy - ny * 0.06;
      born.push(b); sim.splits++;
    }
  }
  for (const b of born) ds.push(b);
  for (const d of ds) {
    if (d.busy) continue;
    d.x += d.vx * dt; d.y += d.vy * dt;
    // the outline relaxes toward round at a rate set by the skin: fluid oil in a second
    // or so, a hard plate over tens of seconds. Heat jostles the fluid ones.
    const soft = 1 - d.hard, rate = 0.012 + 0.9 * soft * soft;
    for (let i = 0; i < MODES; i++) {
      const f = Math.exp(-rate * (1 + 0.3 * i) * dt);
      d.m[2 * i] *= f; d.m[2 * i + 1] *= f;
    }
    if (soft > 0.05) roughen(sim, d, 0.12 * heat * Math.sqrt(dt) * soft * soft);
    spinShape(d, dt);
    // the bowl wall: slide along it and lose most of the speed
    const rx = d.x - BOWL.cx, ry = d.y - BOWL.cy, rr = Math.hypot(rx, ry);
    const lim = BOWL.r - edge(d, Math.atan2(ry, rx)) - 0.005;
    if (rr > lim) {
      const nx = rx / rr, ny = ry / rr;
      d.x = BOWL.cx + nx * lim; d.y = BOWL.cy + ny * lim;
      const vn = d.vx * nx + d.vy * ny;
      if (vn > 0) { d.vx -= vn * nx * 1.3; d.vy -= vn * ny * 1.3; }
    }
  }
  // contact. Fluid oil (hard < 0.12) fuses the moment two edges touch. A skinned pair
  // behaves like plates: they shove each other apart, flatten against the contact,
  // grind past one another (spinning), and only fuse after being pressed together for
  // a time that grows with the harder one's skin.
  for (let i = 0; i < n; i++) {
    const a = ds[i];
    if (a.busy || a.cool > 0) continue;
    const cx = Math.floor(a.x / CELL) + 1, cy = Math.floor(a.y / CELL) + 1;
    let touching = null;
    for (let ox = -1; ox <= 1 && !a.busy; ox++) for (let oy = -1; oy <= 1 && !a.busy; oy++) {
      const l = grid.get(key(cx + ox, cy + oy));
      if (!l) continue;
      for (const j of l) {
        const b = ds[j];
        if (j <= i || b.busy || b.cool > 0 || b.V <= 0) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1e-6;
        const ang = Math.atan2(dy, dx), ra = edge(a, ang), rb = edge(b, ang + Math.PI);
        const ov = ra + rb - dist;
        if (ov <= 0) continue;
        const thr = Math.max(a.hard, b.hard);
        if (thr < 0.12) { startMerge(sim, a, b); break; }
        touching = b;
        const nx = dx / dist, ny = dy / dist, ma = a.V, mb = b.V, mt = ma + mb;
        // shove apart, the lighter plate yielding more
        const push = Math.min(ov, 0.02) * 0.5;
        a.x -= nx * push * mb / mt * 2; a.y -= ny * push * mb / mt * 2;
        b.x += nx * push * ma / mt * 2; b.y += ny * push * ma / mt * 2;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        const vt = -(b.vx - a.vx) * ny + (b.vy - a.vy) * nx;
        if (vn < 0) {
          const jn = (-1.1 * vn) / (1 / ma + 1 / mb);
          a.vx -= nx * jn / ma; a.vy -= ny * jn / ma; b.vx += nx * jn / mb; b.vy += ny * jn / mb;
          // an impact crumples: flatten at the contact, lobes elsewhere
          const hit = Math.min(-vn * 6, 0.4);
          bump(a, 2, ang, -hit * 0.5); bump(b, 2, ang + Math.PI, -hit * 0.5);
          roughen(sim, a, hit * 0.3); roughen(sim, b, hit * 0.3);
        }
        // pressing keeps flattening a plate, up to a limit
        const sq = Math.min(ov / Math.min(ra, rb), 1) * dt * 1.2;
        bump(a, 2, ang, -sq * 0.5); bump(b, 2, ang + Math.PI, -sq * 0.5);
        a.w += 0.35 * vt / ra * dt * 8; b.w += 0.35 * vt / rb * dt * 8;
        limitShape(a); limitShape(b);
        if (a.with === b) a.press += dt * (0.5 + 4 * Math.min(ov / Math.min(ra, rb), 1));
        else { a.with = b; a.press = 0; }
        if (a.press > 2.5 * thr) { startMerge(sim, a, b); touching = null; break; }
      }
    }
    if (!touching && !a.busy) { a.with = null; a.press = 0; }
  }
  for (const m of sim.merging) {
    m.t += dt;
    const k = Math.min(1, m.t / m.T), e = ease(k);
    m.s.V = m.vs * (1 - e); m.L.V = m.vl + m.vs * e;
    m.s.x = m.sx + (m.cx - m.sx) * e; m.s.y = m.sy + (m.cy - m.sy) * e;
    m.L.x = m.lx + (m.cx - m.lx) * e; m.L.y = m.ly + (m.cy - m.ly) * e;
    if (k >= 1) {
      m.s.V = 0; m.L.busy = false;
      m.L.vx = m.vx; m.L.vy = m.vy;
      // the fused pool is stretched along the line the two came in on, and keeps the
      // blended skin; fluid pools round up again, hard ones stay peanut-shaped
      m.L.hard = m.hard;
      bump(m.L, 2, Math.atan2(m.ly - m.sy, m.lx - m.sx), 0.7 * m.vs / (m.vs + m.vl));
      limitShape(m.L);
      sim.merges++; m.done = true;
    }
  }
  if (sim.merging.some((m) => m.done)) {
    sim.merging = sim.merging.filter((m) => !m.done);
    sim.drops = sim.drops.filter((d) => d.V > 0);
  }
}

export function stats(sim) {
  let area = 0, V = 0;
  for (const d of sim.drops) { const r = radius(d.V); area += Math.PI * r * r; V += d.V; }
  return {
    count: sim.drops.length, merges: sim.merges, splits: sim.splits, volume: V,
    expected: sim.initial + sim.added,
    coverage: area / (Math.PI * BOWL.r * BOWL.r),
  };
}

// --- grid for the fragment shader: each cell lists the lenses that overlap it ---
export const GRID = 40;
// 32 ids per cell: lenses are kept from overlapping, so a 1/40 cell (2.5% of the bowl)
// holds well under 32 of them even at the smallest radius. A fuller cell drops the extras.
export const SLOTS = 32;
export const STRIDE = SLOTS + 1;

// 16 floats per lens (4 vec4s): [x, y, R, bounding radius] [c2 s2 c3 s3] [c4 s4 c5 s5] [1/area norm]
export const DROP_FLOATS = 16;
export function packDrops(sim, dropBuf, cellBuf) {
  cellBuf.fill(0);
  const ds = sim.drops;
  const n = Math.min(ds.length, CAP);
  for (let i = 0; i < n; i++) {
    const d = ds[i], r = radius(d.V), nm = shapeNorm(d.m);
    let amp = 0;
    for (let k = 0; k < MODES; k++) amp += Math.hypot(d.m[2 * k], d.m[2 * k + 1]);
    const rmax = (r * (1 + amp)) / nm;
    const o = i * DROP_FLOATS;
    dropBuf[o] = d.x; dropBuf[o + 1] = d.y; dropBuf[o + 2] = r; dropBuf[o + 3] = rmax;
    for (let k = 0; k < 2 * MODES; k++) dropBuf[o + 4 + k] = d.m[k];
    dropBuf[o + 12] = 1 / nm;
    const x0 = Math.max(0, Math.floor((d.x - rmax) * GRID)), x1 = Math.min(GRID - 1, Math.floor((d.x + rmax) * GRID));
    const y0 = Math.max(0, Math.floor((d.y - rmax) * GRID)), y1 = Math.min(GRID - 1, Math.floor((d.y + rmax) * GRID));
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const base = (cy * GRID + cx) * STRIDE, c = cellBuf[base];
      if (c < SLOTS) { cellBuf[base + 1 + c] = i; cellBuf[base] = c + 1; }
    }
  }
  return n;
}

// --- camera: orbit about the bowl centre, tilt measured from straight down ---
// The bowl including its ceramic lip (the shader's table starts at 0.73). zoom 1 puts this
// whole circle in frame, at any tilt and any canvas shape; zoom > 1 closes in from there.
export const BOWL_FRAME_R = 0.74;
const TAN_H = 0.3, FRAME_MARGIN = 0.95;
// Smallest camera distance that keeps the circle inside FRAME_MARGIN of the frame. A rim
// point at offset (x, y, 0) from the bowl centre sits at camera depth dist + y*s, with
// screen position x / depth and (y*c) / depth, so each limit is solved for dist directly.
export function fitDistance(tiltDeg, aspect) {
  const phi = (Math.max(0, Math.min(82, tiltDeg)) * Math.PI) / 180;
  const s = Math.sin(phi), c = Math.cos(phi);
  let dist = 0.05;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * 2 * Math.PI;
    const x = BOWL_FRAME_R * Math.cos(a), y = BOWL_FRAME_R * Math.sin(a);
    const lim = FRAME_MARGIN * TAN_H;
    dist = Math.max(dist, Math.abs(x) / (lim * aspect) - y * s, Math.abs(y * c) / lim - y * s);
  }
  return dist;
}
export function makeCamera(tiltDeg, zoom, aspect) {
  const phi = (Math.max(0, Math.min(82, tiltDeg)) * Math.PI) / 180;
  const s = Math.sin(phi), c = Math.cos(phi);
  const fwd = [0, s, -c], right = [1, 0, 0], up = [0, c, s];
  const dist = fitDistance(tiltDeg, aspect) / zoom;
  const origin = [BOWL.cx - fwd[0] * dist, BOWL.cy - fwd[1] * dist, -fwd[2] * dist];
  return { origin, fwd, right, up, tanH: TAN_H, aspect };
}
// Smallest distance that keeps the bowl circle inside the frame for any camera basis
// (including a rolled one): each rim point P projects to dot(P, axis) / depth, with
// depth = dist + dot(P, fwd), so each frame limit is linear in dist.
export function fitDistanceBasis(fwd, right, up, aspect) {
  const lim = FRAME_MARGIN * TAN_H;
  let dist = 0.05;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * 2 * Math.PI;
    const P = [BOWL_FRAME_R * Math.cos(a), BOWL_FRAME_R * Math.sin(a), 0];
    const dp = (v) => P[0] * v[0] + P[1] * v[1] + P[2] * v[2];
    dist = Math.max(dist, Math.abs(dp(right)) / (lim * aspect) - dp(fwd), Math.abs(dp(up)) / lim - dp(fwd));
  }
  return dist;
}
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// A camera that follows a whole rotation: view direction fwd and screen-up hint up, both in
// plane coordinates (x right, y away, z up). The view is held above the horizon (82 degrees
// from straight down at most, like the tilt slider) and keeps its roll and heading.
export function makeCameraBasis(fwdIn, upIn, zoom, aspect) {
  let fwd = norm3(fwdIn);
  const zmax = -Math.cos((82 * Math.PI) / 180);
  if (fwd[2] > zmax) {
    const h = Math.hypot(fwd[0], fwd[1]);
    const sn = Math.sin((82 * Math.PI) / 180);
    fwd = h < 1e-6 ? [0, sn, zmax] : [(fwd[0] / h) * sn, (fwd[1] / h) * sn, zmax];
  }
  let right = cross3(fwd, upIn);
  if (Math.hypot(...right) < 1e-4) right = cross3(fwd, [0, 0, 1]);
  right = norm3(right);
  const up = cross3(right, fwd);
  const dist = fitDistanceBasis(fwd, right, up, aspect) / zoom;
  const origin = [BOWL.cx - fwd[0] * dist, BOWL.cy - fwd[1] * dist, -fwd[2] * dist];
  return { origin, fwd, right, up, tanH: TAN_H, aspect };
}

// screen position (0..1, y down) to a point on the soup plane, or null above the horizon
export function screenToPlane(cam, nx, ny) {
  const sx = (nx * 2 - 1) * cam.aspect * cam.tanH, sy = (1 - ny * 2) * cam.tanH;
  const d = [0, 1, 2].map((i) => cam.fwd[i] + cam.right[i] * sx + cam.up[i] * sy);
  if (d[2] > -0.02) return null;
  const t = -cam.origin[2] / d[2];
  return { x: cam.origin[0] + d[0] * t, y: cam.origin[1] + d[1] * t };
}

// --- phone attitude -> view tilt and slosh ---
// deviceorientation Euler angles are awkward (beta/gamma swap meaning when the screen
// rotates). The screen normal's angle from vertical needs none of that:
// cos(tilt) = cos(beta)cos(gamma), the same whichever way the phone is held.
export function attitude(beta, gamma) {
  const b = (beta * Math.PI) / 180, g = (gamma * Math.PI) / 180;
  const cb = Math.cos(b), cg = Math.cos(g);
  const tilt = (Math.acos(Math.max(-1, Math.min(1, cb * cg))) * 180) / Math.PI;
  // world-up expressed in device axes (x right, y toward the top of the screen):
  // oil runs the way the phone's low side points
  return { tilt, ux: -Math.sin(g) * cb, uy: Math.sin(b) };
}

// Full device rotation from deviceorientation (alpha about z, beta about x, gamma about y,
// applied Z-X'-Y'' per the spec), then the screen's own rotation about its normal.
// Returns the phone's view through the back of the screen into the plane: the camera looks
// along -(screen normal), its right is the screen's right and its up is the screen's top.
// World axes are x east, y north, z up; with the phone flat and its top pointing north that
// is straight down with +y up the screen, the same as tilt 0.
export function deviceCamera(alpha, beta, gamma, screenDeg = 0) {
  const r = (d) => (d * Math.PI) / 180;
  const ca = Math.cos(r(alpha)), sa = Math.sin(r(alpha));
  const cb = Math.cos(r(beta)), sb = Math.sin(r(beta));
  const cg = Math.cos(r(gamma)), sg = Math.sin(r(gamma));
  // columns of R = Rz(alpha) Rx(beta) Ry(gamma): device x, y, z axes in world coordinates
  const X = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const Y = [-sa * cb, ca * cb, sb];
  const Z = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  const c = Math.cos(r(screenDeg)), s = Math.sin(r(screenDeg));
  // the screen turned by screenDeg: its right/top are mixes of the device x/y
  const right = [0, 1, 2].map((i) => X[i] * c - Y[i] * s);
  const up = [0, 1, 2].map((i) => X[i] * s + Y[i] * c);
  return { fwd: [-Z[0], -Z[1], -Z[2]], right, up };
}
