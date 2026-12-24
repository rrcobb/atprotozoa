// soupsurface — pure simulation + software renderer. No DOM: the browser (app.js)
// and the OG-image generator (og-gen.mjs) both import this file.
//
// Scene: a camera looks straight down at a bowl of pho broth. Under the water sit
// noodles, beef, herbs. On top of the water sit oil droplets: convex spherical
// caps that mirror a configurable light pattern hung above the bowl.

export let W = 800;
export let H = 560;
export function setSize(w, h) { W = w; H = h; }

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- lights ----
export const LIGHTS = [
  { id: "softbox", name: "softbox" },
  { id: "window", name: "window" },
  { id: "ring", name: "ring light" },
  { id: "strips", name: "strip lights" },
  { id: "led", name: "led matrix" },
  { id: "sunset", name: "sunset" },
];

let ER = 0, EG = 0, EB = 0;
function hsv(h, s, v) {
  const i = Math.floor(h * 6) % 6, f = h * 6 - Math.floor(h * 6);
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const c = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i];
  ER = c[0]; EG = c[1]; EB = c[2];
}

// env(): radiance of the light rig at world point (x,y), units of canvas height,
// origin at the centre. Writes ER/EG/EB (may exceed 1 for bright lights).
export function env(id, x, y) {
  ER = 0.05; EG = 0.045; EB = 0.04;
  switch (id) {
    case "softbox": {
      const m = sm(0.012, -0.012, Math.max(Math.abs(x) - 0.55, Math.abs(y) - 0.34));
      const g = 1.15 - 0.25 * Math.abs(y) / 0.34;
      ER += m * g * 1.05; EG += m * g * 1.0; EB += m * g * 0.9;
      break;
    }
    case "window": {
      const inside = Math.max(Math.abs(x) - 0.62, Math.abs(y) - 0.42);
      let m = sm(0.012, -0.012, inside);
      const bar = Math.abs(x) < 0.015 || Math.abs(Math.abs(x) - 0.41) < 0.015 || Math.abs(y) < 0.015 || Math.abs(Math.abs(x) - 0.62) < 0.03 || Math.abs(Math.abs(y) - 0.42) < 0.03;
      if (bar) m = 0;
      const sky = 0.85 + 0.35 * sm(-0.4, 0.4, -y);
      ER += m * sky * 0.85; EG += m * sky * 0.98; EB += m * sky * 1.2;
      break;
    }
    case "ring": {
      const d = Math.hypot(x, y);
      const m = sm(0.02, 0.0, Math.abs(d - 0.55) - 0.045);
      ER += m * 1.25; EG += m * 1.18; EB += m * 1.05;
      break;
    }
    case "strips": {
      if (Math.abs(y) < 0.4 && Math.abs(x) < 0.95) {
        const f = ((y / 0.2) % 1 + 1) % 1;
        const m = sm(0.0, 0.05, f) * sm(0.5, 0.45, f);
        ER += m * 0.95; EG += m * 1.05; EB += m * 1.2;
      }
      break;
    }
    case "led": {
      if (Math.abs(y) < 0.62 && Math.abs(x) < 0.95) {
        const P = 0.085;
        const cx = (Math.round(x / P)) * P, cy = (Math.round(y / P)) * P;
        const d = Math.hypot(x - cx, y - cy);
        const m = sm(0.03, 0.018, d);
        hsv(((cx * 0.6 + cy * 0.4 + 1.5) % 1 + 1) % 1, 0.75, 1.1 * m);
        ER += 0.05; EG += 0.045; EB += 0.04;
      }
      break;
    }
    case "sunset": {
      if (y < 0.12) {
        const t = sm(-0.7, 0.12, y);
        ER += 0.35 + 0.9 * t; EG += 0.1 + 0.45 * t; EB += 0.25 + 0.2 * (1 - t);
      } else {
        const b = 0.5 + 0.5 * Math.sin((y - 0.12) * 90);
        ER += 0.12 * b; EG += 0.05 * b; EB += 0.1 * b;
      }
      const sd = Math.hypot(x - 0.12, y - 0.0);
      const sun = sm(0.14, 0.12, sd);
      ER += sun * 1.4; EG += sun * 1.05; EB += sun * 0.6;
      break;
    }
  }
}

// --------------------------------------------------------- bowl underlay ----
// A tiny software rasteriser so the same code runs in node and the browser.
function paint(buf, x0, y0, x1, y1, sdf, col, alpha, soft) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(W - 1, Math.ceil(x1)); y1 = Math.min(H - 1, Math.ceil(y1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = sdf(x + 0.5, y + 0.5);
      if (d >= soft) continue;
      const a = clamp(0.5 - 0.5 * d / soft, 0, 1) * alpha;
      if (a <= 0) continue;
      const c = typeof col === "function" ? col(x, y, d) : col;
      const i = (y * W + x) * 4;
      buf[i] += (c[0] - buf[i]) * a;
      buf[i + 1] += (c[1] - buf[i + 1]) * a;
      buf[i + 2] += (c[2] - buf[i + 2]) * a;
    }
  }
}
const BROTH = [140, 78, 28];
const haze = (c, k = 0.22) => [c[0] + (BROTH[0] - c[0]) * k, c[1] + (BROTH[1] - c[1]) * k, c[2] + (BROTH[2] - c[2]) * k];
const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
const ring = (cx, cy, r, w) => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - w;
function ellipse(cx, cy, a, b, ang) {
  const ca = Math.cos(ang), sa = Math.sin(ang), m = Math.min(a, b);
  return (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * ca + dy * sa) / a, v = (-dx * sa + dy * ca) / b;
    return (Math.hypot(u, v) - 1) * m;
  };
}
function capsule(ax, ay, bx, by, r) {
  const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey || 1;
  return (x, y) => {
    const t = clamp(((x - ax) * ex + (y - ay) * ey) / l2, 0, 1);
    return Math.hypot(x - ax - ex * t, y - ay - ey * t) - r;
  };
}
function shaded(c, cx, cy, r) { // cheap "lit from the upper left" dome shading
  return (x, y) => {
    const s = 1 + 0.25 * ((cx - x) + (cy - y)) / (r * 2);
    return [c[0] * s, c[1] * s, c[2] * s];
  };
}

export function renderUnder(seed) {
  const rnd = mulberry32(seed >>> 0);
  const R = (a, b) => a + (b - a) * rnd();
  const buf = new Float32Array(W * H * 4);
  const ph = [R(0, 6), R(0, 6), R(0, 6), R(0, 6)];
  // broth: amber, mottled by a few slow sine fields, vignetted
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = 0.5 + 0.25 * Math.sin(x * 0.011 + ph[0] + Math.sin(y * 0.008 + ph[1]) * 2)
      + 0.25 * Math.sin(y * 0.017 + ph[2] - x * 0.006 + Math.sin(x * 0.02 + ph[3]));
    const v = 1 - 0.38 * Math.pow(Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2)), 2.2);
    const i = (y * W + x) * 4;
    buf[i] = (118 + 50 * n) * v; buf[i + 1] = (60 + 44 * n) * v; buf[i + 2] = (20 + 22 * n) * v; buf[i + 3] = 255;
  }
  const S = H / 560; // keep ingredient scale tied to canvas height
  // rice noodles: long wandering strands, stamped as overlapping discs
  for (let s = 0; s < 16; s++) {
    let x = R(0, W), y = R(0, H), a = R(0, Math.PI * 2), rad = R(2.6, 3.8) * S;
    const len = R(500, 1500) * S, tint = R(0.9, 1.05), wob = R(0.01, 0.03), wf = R(0.02, 0.05);
    for (let d = 0; d < len; d += 1.6 * S) {
      a += Math.sin(d * wf + s) * wob * 1.6 + (rnd() - 0.5) * 0.03;
      x += Math.cos(a) * 1.6 * S; y += Math.sin(a) * 1.6 * S;
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) break;
      const c = haze([232 * tint, 214 * tint, 170 * tint], 0.28);
      paint(buf, x - rad - 1, y - rad - 1, x + rad + 1, y + rad + 1, disc(x, y, rad),
        (px, py, dd) => { const k = 0.82 + 0.18 * clamp(-dd / rad, 0, 1); return [c[0] * k, c[1] * k, c[2] * k]; }, 0.85, 1);
    }
  }
  const shadow = (sdf, bb) => paint(buf, bb[0] + 3, bb[1] + 4, bb[2] + 3, bb[3] + 4, (x, y) => sdf(x - 3, y - 4), [40, 18, 6], 0.35, 4);
  // beef slices: pink-brown ovals with a pale fat rim and marbling
  for (let i = 0; i < 7; i++) {
    const cx = R(0, W), cy = R(0, H), a = R(40, 80) * S, b = R(22, 40) * S, ang = R(0, 3.14);
    const sdf = ellipse(cx, cy, a, b, ang), bb = [cx - a, cy - a, cx + a, cy + a];
    const ph2 = R(0, 6);
    shadow(sdf, bb);
    paint(buf, ...bb, sdf, (x, y, d) => {
      const rim = d > -4 * S ? 0.7 : 0;
      const m = 0.5 + 0.5 * Math.sin(x * 0.12 + Math.sin(y * 0.1 + ph2) * 2.5);
      const c = haze([176 + 30 * m + 40 * rim, 104 + 22 * m + 70 * rim, 90 + 16 * m + 60 * rim], 0.2);
      return c;
    }, 1, 1.2);
  }
  // bean sprouts: pale curved capsules with a yellow head
  for (let i = 0; i < 12; i++) {
    const x = R(0, W), y = R(0, H), a = R(0, 6.28), l = R(36, 60) * S;
    const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
    const sdf = capsule(x, y, ex, ey, 2.6 * S);
    shadow(sdf, [Math.min(x, ex) - 4, Math.min(y, ey) - 4, Math.max(x, ex) + 4, Math.max(y, ey) + 4]);
    paint(buf, Math.min(x, ex) - 4, Math.min(y, ey) - 4, Math.max(x, ex) + 4, Math.max(y, ey) + 4, sdf, haze([236, 230, 196], 0.2), 1, 1);
    paint(buf, ex - 6, ey - 6, ex + 6, ey + 6, disc(ex, ey, 4 * S), haze([226, 200, 90], 0.15), 1, 1);
  }
  // star anise: eight-pointed, with a seed in each pod
  for (let i = 0; i < 4; i++) {
    const cx = R(40, W - 40), cy = R(40, H - 40), r0 = R(22, 30) * S, rot = R(0, 6.28);
    const sdf = (x, y) => {
      const dx = x - cx, dy = y - cy, th = Math.atan2(dy, dx) - rot;
      const rr = r0 * (0.5 + 0.5 * Math.pow(Math.abs(Math.cos(th * 4)), 1.4));
      return Math.hypot(dx, dy) - rr;
    };
    const bb = [cx - r0, cy - r0, cx + r0, cy + r0];
    shadow(sdf, bb);
    paint(buf, ...bb, sdf, shaded(haze([112, 56, 28], 0.15), cx, cy, r0), 1, 1);
    for (let k = 0; k < 8; k++) {
      const th = rot + k * Math.PI / 4 + Math.PI / 8;
      paint(buf, cx - r0, cy - r0, cx + r0, cy + r0, ellipse(cx + Math.cos(th) * r0 * 0.5, cy + Math.sin(th) * r0 * 0.5, 4.5 * S, 2.6 * S, th), [150, 98, 56], 0.9, 1);
    }
    paint(buf, cx - 6, cy - 6, cx + 6, cy + 6, disc(cx, cy, 3.5 * S), [60, 30, 14], 1, 1);
  }
  // cilantro: three-lobed leaves
  for (let i = 0; i < 18; i++) {
    const cx = R(0, W), cy = R(0, H), r0 = R(11, 18) * S, rot = R(0, 6.28);
    const g = R(0.8, 1.15);
    for (let k = -1; k <= 1; k++) {
      const th = rot + k * 0.85, lx = cx + Math.cos(th) * r0 * 0.6, ly = cy + Math.sin(th) * r0 * 0.6;
      const sdf = ellipse(lx, ly, r0 * 0.7, r0 * 0.42, th);
      paint(buf, lx - r0, ly - r0, lx + r0, ly + r0, sdf, shaded(haze([54 * g, 130 * g, 52 * g], 0.12), lx, ly, r0), 1, 1);
      paint(buf, lx - r0, ly - r0, lx + r0, ly + r0, capsule(cx, cy, lx + Math.cos(th) * r0 * 0.5, ly + Math.sin(th) * r0 * 0.5, 0.7), [30, 90, 36], 0.7, 0.8);
    }
  }
  // chili slices: red rings with seeds
  for (let i = 0; i < 9; i++) {
    const cx = R(0, W), cy = R(0, H), r0 = R(9, 14) * S;
    shadow(ring(cx, cy, r0, 2.4 * S), [cx - r0 - 4, cy - r0 - 4, cx + r0 + 4, cy + r0 + 4]);
    paint(buf, cx - r0 - 4, cy - r0 - 4, cx + r0 + 4, cy + r0 + 4, disc(cx, cy, r0), haze([226, 120, 70], 0.2), 1, 1);
    paint(buf, cx - r0 - 4, cy - r0 - 4, cx + r0 + 4, cy + r0 + 4, ring(cx, cy, r0 - 1, 2.2 * S), [196, 36, 24], 1, 1);
    for (let k = 0; k < 7; k++) {
      const th = R(0, 6.28), rr = R(0, r0 * 0.6);
      paint(buf, cx - r0, cy - r0, cx + r0, cy + r0, disc(cx + Math.cos(th) * rr, cy + Math.sin(th) * rr, 1.4 * S), [244, 214, 120], 1, 0.8);
    }
  }
  // scallion rings
  for (let i = 0; i < 46; i++) {
    const cx = R(0, W), cy = R(0, H), r0 = R(5, 9) * S;
    const bb = [cx - r0 - 3, cy - r0 - 3, cx + r0 + 3, cy + r0 + 3];
    shadow(disc(cx, cy, r0), bb);
    paint(buf, ...bb, disc(cx, cy, r0), haze([196, 220, 150], 0.2), 1, 1);
    paint(buf, ...bb, ring(cx, cy, r0 - 0.5, 1.5 * S), haze([60, 150, 56], 0.1), 1, 1);
    paint(buf, ...bb, ring(cx, cy, r0 * 0.45, 0.9 * S), [150, 190, 110], 0.8, 1);
  }
  // claude-orange asterisk garnish: twelve spokes. The "claude" in claudephō.
  for (let i = 0; i < 3; i++) {
    const cx = R(60, W - 60), cy = R(60, H - 60), r0 = R(26, 38) * S, rot = R(0, 6.28);
    const n = 12;
    const bb = [cx - r0 - 3, cy - r0 - 3, cx + r0 + 3, cy + r0 + 3];
    for (let k = 0; k < n; k++) {
      const th = rot + (k * Math.PI * 2) / n, l = r0 * (0.62 + 0.38 * ((k * 5) % 3) / 2);
      const sdf = capsule(cx, cy, cx + Math.cos(th) * l, cy + Math.sin(th) * l, 2.6 * S);
      if (k === 0) shadow(sdf, bb);
      paint(buf, ...bb, sdf, haze([217, 119, 87], 0.12), 1, 1);
    }
    paint(buf, ...bb, disc(cx, cy, 4 * S), haze([217, 119, 87], 0.12), 1, 1);
  }
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < out.length; i++) out[i] = buf[i];
  return out;
}

// ---------------------------------------------------- camera / constants ----
const CAM = 3.0;   // camera height above water, in canvas-heights
const RIG = 1.5;   // light rig height above water
const F0_OIL = 0.036, F0_WATER = 0.02;
const fres = (f0, c) => { const k = 1 - c; return f0 + (1 - f0) * k * k * k * k * k; };

// water surface: flat mirror, so the rig appears as a scaled copy of itself.
export function renderWater(under, light, gloss) {
  const out = new Uint8ClampedArray(under);
  const sc = 1 + RIG / CAM, g = gloss * 0.7;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wx = (x - W / 2) / H, wy = (y - H / 2) / H;
    const L = Math.hypot(wx, wy, CAM);
    const f = clamp(fres(F0_WATER, CAM / L) * g, 0, 0.9);
    env(light, wx * sc, wy * sc);
    const i = (y * W + x) * 4;
    out[i] = under[i] * (1 - f) + ER * 255 * f;
    out[i + 1] = under[i + 1] * (1 - f) + EG * 255 * f;
    out[i + 2] = under[i + 2] * (1 - f) + EB * 255 * f;
  }
  return out;
}

// -------------------------------------------------------------- droplets ----
export function createSim(seed, count) {
  const rnd = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const sim = { rnd, drops: [], t: 0, merges: 0, splits: 0 };
  sprinkle(sim, count);
  return sim;
}

function mk(sim, x, y, r) {
  return { x, y, r, tr: r, vx: 0, vy: 0, dying: false, wob: 0, pull: 0, ex: x, ey: y, ph: sim.rnd() * 6.28 };
}

// radii follow u^3 so there are lots of fine beads and a few fat pools; all
// scaled with canvas height like the ingredients.
export function sprinkle(sim, n, ax, ay, spread) {
  const S = H / 560;
  for (let i = 0; i < n; i++) {
    const r = (2.5 + 26 * Math.pow(sim.rnd(), 3)) * S;
    const x = ax === undefined ? sim.rnd() * W : ax + (sim.rnd() - 0.5) * spread;
    const y = ay === undefined ? sim.rnd() * H : ay + (sim.rnd() - 0.5) * spread;
    sim.drops.push(mk(sim, clamp(x, r, W - r), clamp(y, r, H - r), r));
  }
}

export function drip(sim, x, y, r) { sim.drops.push(mk(sim, x, y, r)); }

export function stir(sim, x, y, vx, vy, dt) {
  const reach = 46 * (H / 560);
  const sp = Math.hypot(vx, vy);
  const add = [];
  for (const d of sim.drops) {
    if (d.dying) continue;
    const dist = Math.hypot(d.x - x, d.y - y);
    if (dist > reach + d.r) continue;
    const f = 1 - dist / (reach + d.r);
    d.vx += vx * 0.5 * f; d.vy += vy * 0.5 * f;
    const v = Math.hypot(d.vx, d.vy);
    if (v > 260) { d.vx *= 260 / v; d.vy *= 260 / v; }
    // a fast spoon shears fat pools into two beads of equal total area
    if (d.r > 12 * (H / 560) && sp > 400 && sim.rnd() < dt * 6) {
      const r2 = d.tr / Math.SQRT2, a = sim.rnd() * 6.28;
      const nb = mk(sim, d.x + Math.cos(a) * r2, d.y + Math.sin(a) * r2, r2);
      nb.vx = -Math.cos(a) * 40 + d.vx; nb.vy = -Math.sin(a) * 40 + d.vy; nb.wob = 1;
      d.r = d.tr = r2; d.x -= Math.cos(a) * r2; d.y -= Math.sin(a) * r2; d.wob = 1;
      add.push(nb); sim.splits++;
    }
  }
  for (const d of add) sim.drops.push(d);
}

export function step(sim, dt, heat) {
  const S = H / 560;
  sim.t += dt;
  const t = sim.t, ds = sim.drops;
  // convection + brownian jitter + capillary attraction toward bigger neighbours
  for (const d of ds) {
    if (d.dying) continue;
    const fx = Math.sin(d.y * 0.011 + t * 0.31 + 1.7) + 0.6 * Math.sin(d.x * 0.017 - t * 0.23);
    const fy = Math.cos(d.x * 0.009 + t * 0.27) + 0.6 * Math.cos(d.y * 0.015 + t * 0.19);
    const inertia = 1 / (1 + d.r / (22 * S));
    const k = Math.min(1, dt * 1.5);
    d.vx += (fx * 9 * heat * inertia - d.vx) * k + (sim.rnd() - 0.5) * heat * 14 * dt / Math.sqrt(d.r + 1) * 6;
    d.vy += (fy * 9 * heat * inertia - d.vy) * k + (sim.rnd() - 0.5) * heat * 14 * dt / Math.sqrt(d.r + 1) * 6;
  }
  for (let i = 0; i < ds.length; i++) {
    const a = ds[i]; if (a.dying) continue;
    for (let j = i + 1; j < ds.length; j++) {
      const b = ds[j]; if (b.dying) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
      const reach = (a.r + b.r) * 5 + 30 * S;
      if (d2 > reach * reach) continue;
      const d = Math.sqrt(d2) || 0.001;
      // touching: coalesce. The bigger one absorbs the smaller; area is conserved.
      if (d < (a.r + b.r) * 0.82) {
        const [big, small] = a.tr >= b.tr ? [a, b] : [b, a];
        const A = big.tr * big.tr, B = small.tr * small.tr;
        const cx = (big.x * A + small.x * B) / (A + B), cy = (big.y * A + small.y * B) / (A + B);
        big.tr = Math.sqrt(A + B); big.ex = cx; big.ey = cy; big.pull = 0.5; big.wob = 1;
        big.vx = (big.vx * A + small.vx * B) / (A + B); big.vy = (big.vy * A + small.vy * B) / (A + B);
        small.dying = true; small.ex = cx; small.ey = cy; small.tr = 0;
        sim.merges++;
        if (small === a) break;
        continue;
      }
      const ux = dx / d, uy = dy / d, c = 55 * S;
      const fa = c * b.r * b.r / ((d + b.r) * (d + b.r)), fb = c * a.r * a.r / ((d + a.r) * (d + a.r));
      a.vx += ux * fa * dt; a.vy += uy * fa * dt;
      b.vx -= ux * fb * dt; b.vy -= uy * fb * dt;
    }
  }
  const damp = Math.exp(-1.2 * dt);
  for (const d of ds) {
    if (d.dying) {
      const k = Math.min(1, dt * 7);
      d.x += (d.ex - d.x) * k; d.y += (d.ey - d.y) * k; d.r += (0 - d.r) * k * 0.9;
      continue;
    }
    d.vx *= damp; d.vy *= damp;
    const v = Math.hypot(d.vx, d.vy);
    if (v > 260) { d.vx *= 260 / v; d.vy *= 260 / v; }
    d.x += d.vx * dt; d.y += d.vy * dt;
    if (d.pull > 0) { const k = Math.min(1, dt * 6); d.x += (d.ex - d.x) * k; d.y += (d.ey - d.y) * k; d.pull -= dt; }
    d.r += (d.tr - d.r) * Math.min(1, dt * 5);
    d.wob *= Math.exp(-3 * dt);
    if (d.x < d.r) { d.x = d.r; d.vx = Math.abs(d.vx); }
    if (d.x > W - d.r) { d.x = W - d.r; d.vx = -Math.abs(d.vx); }
    if (d.y < d.r) { d.y = d.r; d.vy = Math.abs(d.vy); }
    if (d.y > H - d.r) { d.y = H - d.r; d.vy = -Math.abs(d.vy); }
  }
  sim.drops = ds.filter((d) => !d.dying || d.r > 0.6);
}

const TINT = [1.3, 1.12, 0.78];
const FLAT = 0.5; // cap height / radius: how flat the lens sits on the water

export function renderDrops(sim, frame, base, light, gloss) {
  frame.set(base);
  const order = sim.drops.slice().sort((a, b) => a.r - b.r);
  for (const d of order) {
    const R0 = d.r * (1 + 0.07 * d.wob * Math.sin(sim.t * 18 + d.ph));
    if (R0 < 0.8) continue;
    const x0 = Math.max(0, Math.floor(d.x - R0 - 1)), x1 = Math.min(W - 1, Math.ceil(d.x + R0 + 1));
    const y0 = Math.max(0, Math.floor(d.y - R0 - 1)), y1 = Math.min(H - 1, Math.ceil(d.y + R0 + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - d.x, dy = y + 0.5 - d.y, dist = Math.hypot(dx, dy);
      const a = clamp(R0 - dist + 0.5, 0, 1);
      if (a <= 0) continue;
      const q = Math.min(dist / R0, 0.999);
      const s = Math.max(Math.sqrt(1 - q * q), 0.04);
      const slope = FLAT * q / s;
      const inv = 1 / Math.sqrt(1 + slope * slope);
      const ux = dist > 0 ? dx / dist : 0, uy = dist > 0 ? dy / dist : 0;
      const nx = slope * ux * inv, ny = slope * uy * inv, nz = inv;
      // view ray from the camera to this surface point
      const wx = (x + 0.5 - W / 2) / H, wy = (y + 0.5 - H / 2) / H;
      const L = Math.hypot(wx, wy, CAM);
      const vx = wx / L, vy = wy / L, vz = -CAM / L;
      const vn = vx * nx + vy * ny + vz * nz;
      const rx = vx - 2 * vn * nx, ry = vy - 2 * vn * ny, rz = vz - 2 * vn * nz;
      const f = clamp(fres(F0_OIL, -vn) * gloss, 0, 1);
      if (rz > 0.06) env(light, wx + (rx / rz) * RIG, wy + (ry / rz) * RIG);
      else { ER = 0.05; EG = 0.045; EB = 0.04; }
      // the lens bends what lies underneath outward from its centre
      const bx = clamp(Math.round(x + nx * R0 * 0.45), 0, W - 1), by = clamp(Math.round(y + ny * R0 * 0.45), 0, H - 1);
      const bi = (by * W + bx) * 4;
      const rim = q > 0.9 ? 1 - 0.3 * sm(0.9, 1, q) : 1;
      const ur = base[bi] * TINT[0] * rim + 24, ug = base[bi + 1] * TINT[1] * rim + 16, ub = base[bi + 2] * TINT[2] * rim;
      const i = (y * W + x) * 4;
      const or = ur * (1 - f) + ER * 255 * f, og = ug * (1 - f) + EG * 255 * f, ob = ub * (1 - f) + EB * 255 * f;
      frame[i] += (or - frame[i]) * a;
      frame[i + 1] += (og - frame[i + 1]) * a;
      frame[i + 2] += (ob - frame[i + 2]) * a;
    }
  }
}

export function stats(sim) {
  let big = 0, area = 0;
  for (const d of sim.drops) { if (d.r > big) big = d.r; area += Math.PI * d.r * d.r; }
  return { count: sim.drops.length, biggest: big, coverage: area / (W * H), merges: sim.merges, splits: sim.splits };
}
