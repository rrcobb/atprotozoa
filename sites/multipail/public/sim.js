// Tiny ball-in-a-divided-bucket physics, run in the bucket's own frame.
// Axis is local +y; dividers are radial planes through the axis.
export const R = 1, H = 1.4, BALL = 0.09, WALL = 0.015;
// O(n^2) ball-ball collisions: 240 balls is ~29k pair checks per substep, the most
// a phone handles at 60fps. A performance limit, not a data limit.
export const MAX_BALLS = 240;

export function createSim() {
  return { n: 3, lid: false, tilt: 0, balls: [], spilled: [] };
}
const TAU = Math.PI * 2;
export function sectorOf(n, x, z) {
  if (n <= 1) return 0;
  let a = Math.atan2(z, x); if (a < 0) a += TAU;
  return Math.min(n - 1, Math.floor(a / (TAU / n)));
}
export function setSections(sim, n) {
  sim.n = n;
  sim.spilled = Array(n).fill(0);
  for (const b of sim.balls) b.sec = sectorOf(n, b.p[0], b.p[2]);
}
export function addBalls(sim, sec, count) {
  const n = sim.n, w = TAU / n;
  let added = 0;
  for (let i = 0; i < count && sim.balls.length < MAX_BALLS; i++) {
    const a = n <= 1 ? Math.random() * TAU : sec * w + w * (0.15 + 0.7 * Math.random());
    const rho = (0.25 + 0.55 * Math.random()) * R;
    sim.balls.push({ p: [rho * Math.cos(a), 0.3 + Math.random() * 0.9, rho * Math.sin(a)], v: [0, 0, 0], sec, gone: false });
    added++;
  }
  return added;
}
export function shake(sim) {
  for (const b of sim.balls) { b.v[0] += (Math.random() - .5) * 6; b.v[1] += Math.random() * 5; b.v[2] += (Math.random() - .5) * 6; }
}
function planePush(b, nx, nz, ux, uz) {
  const s = b.p[0] * ux + b.p[2] * uz;
  if (s < -BALL) return;
  const d = b.p[0] * nx + b.p[2] * nz, min = BALL + WALL;
  if (d < min) {
    b.p[0] += (min - d) * nx; b.p[2] += (min - d) * nz;
    const vn = b.v[0] * nx + b.v[2] * nz;
    if (vn < 0) { b.v[0] -= 1.3 * vn * nx; b.v[2] -= 1.3 * vn * nz; }
  }
}
export function step(sim, dt) {
  const g = 9.8, th = sim.tilt * Math.PI / 180;
  const gy = -g * Math.cos(th), gz = g * Math.sin(th);
  const n = sim.n, w = TAU / n, balls = sim.balls;
  for (const b of balls) {
    b.v[1] += gy * dt; b.v[2] += gz * dt;
    for (let k = 0; k < 3; k++) { b.v[k] *= 0.9985; b.p[k] += b.v[k] * dt; }
    if (b.p[1] < BALL) { b.p[1] = BALL; if (b.v[1] < 0) b.v[1] *= -0.35; b.v[0] *= .98; b.v[2] *= .98; }
    if (sim.lid && b.p[1] > H - BALL) { b.p[1] = H - BALL; if (b.v[1] > 0) b.v[1] *= -0.35; }
    const rho = Math.hypot(b.p[0], b.p[2]), max = R - BALL;
    if (rho > max) {
      const nx = b.p[0] / rho, nz = b.p[2] / rho;
      b.p[0] = nx * max; b.p[2] = nz * max;
      const vn = b.v[0] * nx + b.v[2] * nz;
      if (vn > 0) { b.v[0] -= 1.35 * vn * nx; b.v[2] -= 1.35 * vn * nz; }
    }
    if (n > 1) {
      const a0 = b.sec * w, a1 = (b.sec + 1) * w;
      planePush(b, -Math.sin(a0), Math.cos(a0), Math.cos(a0), Math.sin(a0));
      planePush(b, Math.sin(a1), -Math.cos(a1), Math.cos(a1), Math.sin(a1));
    }
  }
  for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
    const a = balls[i], c = balls[j];
    if (a.sec !== c.sec) continue; // different sections can't touch through the divider
    const dx = c.p[0] - a.p[0], dy = c.p[1] - a.p[1], dz = c.p[2] - a.p[2];
    const d2 = dx * dx + dy * dy + dz * dz, m = 2 * BALL;
    if (d2 >= m * m || d2 === 0) continue;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, o = (m - d) / 2;
    a.p[0] -= nx * o; a.p[1] -= ny * o; a.p[2] -= nz * o;
    c.p[0] += nx * o; c.p[1] += ny * o; c.p[2] += nz * o;
    const vn = (c.v[0] - a.v[0]) * nx + (c.v[1] - a.v[1]) * ny + (c.v[2] - a.v[2]) * nz;
    if (vn < 0) { const j2 = -1.3 * vn / 2; a.v[0] -= j2 * nx; a.v[1] -= j2 * ny; a.v[2] -= j2 * nz; c.v[0] += j2 * nx; c.v[1] += j2 * ny; c.v[2] += j2 * nz; }
  }
  // Open top: anything above the rim has been poured out.
  if (!sim.lid) {
    const out = [];
    for (const b of balls) if (b.p[1] > H + BALL) { sim.spilled[b.sec]++; out.push(b); }
    if (out.length) sim.balls = balls.filter(b => !out.includes(b));
    return out;
  }
  return [];
}
