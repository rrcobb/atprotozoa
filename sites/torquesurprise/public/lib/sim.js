// Vehicle + steering-wheel physics for TorqueSurpriseBench. Pure functions, no
// DOM, so tests/sim.test.mjs can drive it with a scripted "human".
//
// Units: metres, seconds, degrees for wheel/heading (radians inside the maths).
// y is lateral offset from lane centre, positive = LEFT (toward oncoming).

export const V = 33.5;          // 75 mph in m/s
export const WHEELBASE = 2.9;   // m
export const RATIO = 16;        // steering ratio: wheel degrees per road-wheel degree
export const WN = 8;            // wheel self-centring natural frequency, rad/s
export const ZETA = 0.7;        // ...and damping ratio
export const TMAX = 4480;       // full torque, deg/s^2 (settles at ~70 deg of wheel)
export const ARM_SLEW = 12;     // how fast a human arm ramps torque, units/s
export const LANE_HALF = 1.85;
export const CAR_HALF = 0.95;
export const SLACK = LANE_HALF - CAR_HALF;   // 0.9 m of play either side
export const CENTRE_CRASH = 1.3;             // car this far left = into oncoming traffic
export const SHOULDER_CRASH = -(LANE_HALF + 2.5 - CAR_HALF + 0.3); // off the paved shoulder
export const SETTLE_HOLD = 0.8;
export const MAX_TIME = 9;
export const KICK_TIME = 0.08;  // s a contact-acquisition pulse lasts (a hand landing on the rim)

const D2R = Math.PI / 180;

// trial n (0-based) gets harder: more heading error and a wheel already turned
// further out. dir = +1 drifting left (toward oncoming), -1 drifting right.
export function makeTrial(n, dir, rnd = Math.random) {
  const k = Math.min(n, 9);
  return {
    t: 0, X: 0, y: 0,
    psi: dir * (0.4 + 0.15 * k + rnd() * 0.2),
    theta: dir * (3 + 2.5 * k + rnd() * 3),
    omega: 0,
    uIn: 0, u: 0,
    dir, n,
    settledFor: 0,
    firstInput: null,
    kick: 0, kickLeft: 0,   // contact-acquisition torque (units of u), see below
    peakY: 0, minY: 0,
    status: "run",     // run | good | crash
    reason: "",
  };
}

// uIn in [-1,1]: wanted torque (+ = steer left). Mutates and returns s.
// Contact-acquisition torque: grabbing a free-spinning wheel jolts it a little.
// Call once on a fresh trial with u in about +-[0.1, 0.3]; the pulse fires on the
// first touch (the same moment firstInput is stamped), in a random direction.
export function armKick(s, rnd = Math.random) {
  s.kick = (rnd() < 0.5 ? -1 : 1) * (0.1 + rnd() * 0.2);
  return s;
}

export function step(s, uIn, dt) {
  if (s.status !== "run") return s;
  s.uIn = Math.max(-1, Math.min(1, uIn));
  if (s.firstInput === null && Math.abs(s.uIn) > 0.05) { s.firstInput = s.t; s.kickLeft = s.kick ? KICK_TIME : 0; }
  const du = s.uIn - s.u, m = ARM_SLEW * dt;
  s.u += Math.abs(du) < m ? du : Math.sign(du) * m;
  let ut = s.u;
  if (s.kickLeft > 0) { ut += s.kick; s.kickLeft -= dt; }
  const acc = TMAX * ut - WN * WN * s.theta - 2 * ZETA * WN * s.omega;
  s.omega += acc * dt;
  s.theta += s.omega * dt;
  const delta = (s.theta / RATIO) * D2R;
  const psiRate = (V / WHEELBASE) * Math.tan(delta);   // rad/s
  s.psi += (psiRate / D2R) * dt;
  s.y += V * Math.sin(s.psi * D2R) * dt;
  s.X += V * Math.cos(s.psi * D2R) * dt;
  s.t += dt;
  s.peakY = Math.max(s.peakY, s.y);
  s.minY = Math.min(s.minY, s.y);

  if (s.y > CENTRE_CRASH) { s.status = "crash"; s.reason = "crossed into oncoming traffic"; return s; }
  if (s.y < SHOULDER_CRASH) { s.status = "crash"; s.reason = "left the road on the right"; return s; }
  const calm = Math.abs(s.y) < SLACK && Math.abs(s.psi) < 0.8 && Math.abs(s.theta) < 8;
  s.settledFor = calm ? s.settledFor + dt : 0;
  if (s.settledFor >= SETTLE_HOLD && s.t > 1) { s.status = "good"; return s; }
  if (s.t > MAX_TIME) { s.status = "crash"; s.reason = "never got the car back under control"; }
  return s;
}

export function run(s, driver, dt = 1 / 120) {
  while (s.status === "run") step(s, driver(s), dt);
  return s;
}
