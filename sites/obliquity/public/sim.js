// Pure simulation for obliquity: a crowd of phase oscillators (people) that
// the player entrains by tapping a beat, and a planet on a spring (its orbit)
// that gets shoved by however many people are airborne together.

export const N = 600;              // dots standing in for 8.1 billion people
export const POP = 8.1e9;
export const AIR = 0.7;            // rad of each cycle spent airborne
export const SPRING_K = 22;        // orbit restoring force; period ~1.34 s
export const DAMP = 0.9;
export const PUSH = 32;           // acceleration at 100% airborne
export const ESCAPE = 1;           // displacement (orbit radii/10) that breaks free
const TAU = Math.PI * 2;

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
  if (!w.escaped && w.x >= ESCAPE) { w.escaped = true; w.escapedAt = w.t; }
  return w;
}
