// Pure simulation for obliquity: a crowd of phase oscillators (people) that
// the player entrains by tapping a beat, and a planet on a spring (its orbit)
// that gets shoved by however many people are airborne together.

export const N = 600;              // dots standing in for 8.1 billion people
export const POP = 8.1e9;
export const AIR = 0.7;            // rad of each cycle spent airborne
export const SPRING_K = 22;        // orbit restoring force; period ~1.34 s
export const DAMP = 0.9;
export const PUSH = 32;           // acceleration at 100% airborne
export const ESCAPE = 1;           // displacement (orbit radii/10) of the old spring model; kept for the meter
const TAU = Math.PI * 2;

// --- real orbital mechanics -------------------------------------------------
// Earth's heliocentric orbit in canonical units (AU, mu = 1, circular speed
// at 1 AU = 1 = 29.78 km/s). The crowd's spring displacement x and velocity v
// are an offset added to Earth's true state vector; the osculating classical
// elements are recomputed from the resulting (r, v) every step.
export const E0 = 0.01671;          // Earth's eccentricity
export const OMEGA_P0 = 102.94 * Math.PI / 180; // longitude of perihelion
export const TILT = 23.44 * Math.PI / 180;      // axial obliquity: jumps push along "up", which leans out of the ecliptic by this much
export const POS_SCALE = 0.05;      // AU of position offset per unit x
export const VEL_SCALE = 0.2;       // v_circ of velocity offset per unit v. Tuned so a full-strength resonant crowd reaches escape speed (e >= 1)
export const VC_KMS = 29.78;
export const AU_KM = 149597870.7;
const DEG = 180 / Math.PI;

// Earth on its Keplerian ellipse at mean anomaly M (i = 0, so it lies in the xy plane)
export function earthState(M) {
  let E = M;
  for (let k = 0; k < 8; k++) E -= (E - E0 * Math.sin(E) - M) / (1 - E0 * Math.cos(E));
  const s = Math.sqrt(1 - E0 * E0), r = 1 - E0 * Math.cos(E);
  const px = Math.cos(E) - E0, py = s * Math.sin(E);
  const vx = -Math.sin(E) / r, vy = s * Math.cos(E) / r;
  const c = Math.cos(OMEGA_P0), n = Math.sin(OMEGA_P0);
  return {
    r: [px * c - py * n, px * n + py * c, 0],
    v: [vx * c - vy * n, vx * n + vy * c, 0],
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);

// Osculating classical orbital elements about the Sun from a state vector (mu = 1)
export function elements(r, v) {
  const rn = norm(r), v2 = dot(v, v), rv = dot(r, v);
  const h = cross(r, v), hn = norm(h);
  const ev = [0, 1, 2].map((k) => ((v2 - 1 / rn) * r[k] - rv * v[k]));
  const e = norm(ev);
  const en = v2 / 2 - 1 / rn;                       // specific energy
  const a = en < 0 ? -1 / (2 * en) : Infinity;
  const i = Math.acos(Math.max(-1, Math.min(1, h[2] / hn)));
  const nv = [-h[1], h[0], 0], nn = norm(nv);
  let Om, om;
  if (nn < 1e-9) {                                   // equatorial: node undefined, use longitude of periapsis
    Om = 0; om = Math.atan2(ev[1], ev[0]);
  } else {
    Om = Math.atan2(nv[1], nv[0]);
    om = Math.acos(Math.max(-1, Math.min(1, dot(nv, ev) / (nn * e || 1))));
    if (ev[2] < 0) om = TAU - om;
  }
  Om = (Om + TAU) % TAU; om = (om + TAU) % TAU;
  return {
    a, e, i: i * DEG, Om: Om * DEG, om: om * DEG,
    peri: a * (1 - e), apo: a * (1 + e), period: Math.pow(a, 1.5),
    bound: en < 0,
  };
}

// The planet's actual state: Earth's true orbit plus the crowd's displacement.
// A jump pushes along local "up", which is tilted TILT out of the ecliptic.
export function planetState(w) {
  const M = w.t * 0.12;
  const b = earthState(M);
  const rn = norm(b.r);
  const rh = [b.r[0] / rn, b.r[1] / rn, 0];
  const d = [rh[0] * Math.cos(TILT), rh[1] * Math.cos(TILT), Math.sin(TILT)];
  return {
    r: [0, 1, 2].map((k) => b.r[k] + d[k] * w.x * POS_SCALE),
    v: [0, 1, 2].map((k) => b.v[k] + d[k] * w.v * VEL_SCALE),
  };
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeWorld(seed = 1) {
  const rnd = mulberry(seed);
  const theta = new Float64Array(N);
  const omega = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    theta[i] = rnd() * TAU;
    // natural jump rate: one hop every ~0.9-1.8 s
    omega[i] = TAU / (0.9 + rnd() * 0.9);
  }
  return {
    theta, omega,
    x: 0, v: 0, t: 0,
    beatPhase: 0, period: 1.3, lastTap: null, streak: 0, grip: 0,
    r: 0, air: 0, escaped: false, escapedAt: null, peak: 0,
    el: null, base: elements(...Object.values(earthState(0))), maxDe: 0, peakEl: null,
  };
}

// Register a tap. Regular taps build a streak; the streak is what makes
// people listen.
export function tap(w) {
  if (w.lastTap !== null) {
    const dt = w.t - w.lastTap;
    if (dt > 0.25 && dt < 2.5) {
      const rel = Math.abs(dt - w.period) / w.period;
      w.streak = rel < 0.18 ? w.streak + 1 : 0;
      w.period = w.streak > 0 ? w.period * 0.6 + dt * 0.4 : dt;
    } else {
      w.streak = 0;
    }
  }
  w.lastTap = w.t;
  w.beatPhase = 0;
  // one-shot nudge toward the beat, stronger once the beat is steady
  const s = 0.15 + Math.min(1, w.streak / 6) * 0.5;
  for (let i = 0; i < N; i++) w.theta[i] += s * Math.sin(-w.theta[i]);
  w.grip = Math.min(1, 0.15 + w.streak / 6);
}

export function step(w, dt) {
  w.t += dt;
  const wRef = TAU / w.period;
  w.beatPhase += wRef * dt;
  if (w.lastTap !== null && w.t - w.lastTap > w.period * 2.2) {
    w.streak = 0;
    w.grip = Math.max(0, w.grip - dt * 0.5);
  }
  // mean field (people copy each other a little) + the beat (people copy you)
  let cx = 0, sx = 0;
  for (let i = 0; i < N; i++) { cx += Math.cos(w.theta[i]); sx += Math.sin(w.theta[i]); }
  cx /= N; sx /= N;
  const r = Math.hypot(cx, sx), psi = Math.atan2(sx, cx);
  const kBeat = 5 * w.grip, kMean = 0.4;
  let air = 0;
  for (let i = 0; i < N; i++) {
    const th = w.theta[i];
    // phase 0 is the moment of the beat; airborne right after it
    const dth = w.omega[i] + kBeat * Math.sin(w.beatPhase - th) + kMean * r * Math.sin(psi - th);
    // people drift toward the beat's tempo while they're listening
    w.omega[i] += (wRef - w.omega[i]) * 0.4 * w.grip * dt;
    let n = th + dth * dt;
    n = ((n % TAU) + TAU) % TAU;
    w.theta[i] = n;
    if (n < AIR) air++;
  }
  w.r = r;
  w.air = air / N;
  // coherent push: quadratic in how many are airborne together
  const f = w.air * w.air * PUSH;
  const a = f - SPRING_K * w.x - DAMP * w.v;
  w.v += a * dt;
  w.x += w.v * dt;
  if (w.x > w.peak) w.peak = w.x;
  const ps = planetState(w);
  w.el = elements(ps.r, ps.v);
  // score: the largest eccentricity error (delta e, vs Earth's real e) the crowd has caused
  const de = Math.abs(w.el.e - E0);
  if (de > w.maxDe) { w.maxDe = de; w.peakEl = w.el; }
  // out of orbit means unbound: e >= 1
  if (!w.escaped && w.el.e >= 1) { w.escaped = true; w.escapedAt = w.t; }
  return w;
}
