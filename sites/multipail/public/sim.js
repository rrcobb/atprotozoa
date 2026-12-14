// Tiny ball-in-a-bucket physics, run in the bucket's own frame.
// Axis is local +y; the molded-in tray/spout wedge sits on the +z side, which
// is the side that points down when the bucket tilts (rotation about x).
// The balls are stand-in "paint": one pool, any colour, mixing freely.
export const R = 1, H = 1.4, BALL = 0.14;
export const GALLONS = 5;
// O(n^2) ball-ball collisions: 240 balls is ~29k pair checks per substep, the most
// a phone handles at 60fps. A performance limit, not a data limit. At this ball
// size 240 balls is about a full 5-gallon pail, so it is also the bucket's capacity.
export const MAX_BALLS = 240;
export const BALLS_PER_GALLON = MAX_BALLS / GALLONS;

export function createSim() {
  return { lid: false, tilt: 0, balls: [], poured: 0, slopped: 0, byColor: [] };
}
export function addBalls(sim, color, count) {
  let added = 0;
  for (let i = 0; i < count && sim.balls.length < MAX_BALLS; i++) {
    const a = Math.random() * Math.PI * 2, rho = Math.random() * 0.8 * R;
    sim.balls.push({ p: [rho * Math.cos(a), H * 0.4 + Math.random() * H * 0.6, rho * Math.sin(a)], v: [0, 0, 0], color });
    added++;
  }
  return added;
}
export function gallons(sim) { return sim.balls.length / BALLS_PER_GALLON; }
export function clear(sim) { sim.balls = []; sim.poured = 0; sim.slopped = 0; sim.byColor = []; }
export function shake(sim) {
  for (const b of sim.balls) { b.v[0] += (Math.random() - .5) * 6; b.v[1] += Math.random() * 5; b.v[2] += (Math.random() - .5) * 6; }
}
// Did a ball leaving over the rim go out through the spout wedge?
export function viaSpout(p) { return p[2] > 0.5 * R && Math.abs(p[0]) < 0.8 * R; }

export function step(sim, dt) {
  const g = 9.8, th = sim.tilt * Math.PI / 180;
  const gy = -g * Math.cos(th), gz = g * Math.sin(th);
  const balls = sim.balls;
  for (const b of balls) {
    b.v[1] += gy * dt; b.v[2] += gz * dt;
    for (let k = 0; k < 3; k++) { b.v[k] *= 0.9985; b.p[k] += b.v[k] * dt; }
    if (b.p[1] < BALL) { b.p[1] = BALL; if (b.v[1] < 0) b.v[1] *= -0.35; b.v[0] *= .98; b.v[2] *= .98; }
    if (sim.lid && b.p[1] > H - BALL) { b.p[1] = H - BALL; if (b.v[1] > 0) b.v[1] *= -0.35; }
    const rho = Math.hypot(b.p[0], b.p[2]), max = R - BALL;
    // Below the rim the wall is a cylinder; above it only the spout wedge confines a ball.
    if (rho > max && (b.p[1] < H || sim.lid)) {
      const nx = b.p[0] / rho, nz = b.p[2] / rho;
      b.p[0] = nx * max; b.p[2] = nz * max;
      const vn = b.v[0] * nx + b.v[2] * nz;
      if (vn > 0) { b.v[0] -= 1.35 * vn * nx; b.v[2] -= 1.35 * vn * nz; }
    }
  }
  for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
    const a = balls[i], c = balls[j];
    const dx = c.p[0] - a.p[0], dy = c.p[1] - a.p[1], dz = c.p[2] - a.p[2];
    const d2 = dx * dx + dy * dy + dz * dz, m = 2 * BALL;
    if (d2 >= m * m || d2 === 0) continue;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, o = (m - d) / 2;
    a.p[0] -= nx * o; a.p[1] -= ny * o; a.p[2] -= nz * o;
    c.p[0] += nx * o; c.p[1] += ny * o; c.p[2] += nz * o;
    const vn = (c.v[0] - a.v[0]) * nx + (c.v[1] - a.v[1]) * ny + (c.v[2] - a.v[2]) * nz;
    if (vn < 0) { const j2 = -1.3 * vn / 2; a.v[0] -= j2 * nx; a.v[1] -= j2 * ny; a.v[2] -= j2 * nz; c.v[0] += j2 * nx; c.v[1] += j2 * ny; c.v[2] += j2 * nz; }
  }
  // Open top: anything well past the rim has been poured out.
  if (!sim.lid) {
    const out = [];
    for (const b of balls) if (b.p[1] > H + BALL) {
      out.push(b);
      sim.byColor[b.color] = (sim.byColor[b.color] || 0) + 1;
      if (viaSpout(b.p)) sim.poured++; else sim.slopped++;
    }
    if (out.length) sim.balls = balls.filter(b => !out.includes(b));
    return out;
  }
  return [];
}
