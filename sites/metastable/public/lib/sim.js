// The landscape and the ball. Pure math, no DOM, so it runs under node.
// x = effort (0..1), height = happiness (0..1). Control points are the
// extrema of the curve: wall, rot well, barrier, struggle well, barrier,
// healthy well, wall. Between them the curve is a cosine ease, which has zero
// slope at every control point, so each one is a true minimum or maximum.
export const PTS = [
  [0, 0.62], [0.13, 0.12], [0.31, 0.40], [0.5, 0.30],
  [0.69, 0.62], [0.87, 0.56], [1, 0.98],
];
export const WELLS = [0.13, 0.5, 0.87];
export const ZONES = ["rot", "struggle", "healthy"];

const G = 3;        // how hard the landscape pulls the ball downhill
const FRICTION = 1.5; // per second; the ball settles instead of ringing forever
export const KICK = 1.1; // one press of the angel

function seg(x) {
  let i = 0;
  while (i < PTS.length - 2 && x > PTS[i + 1][0]) i++;
  return i;
}
export function height(x) {
  const i = seg(x), [x0, h0] = PTS[i], [x1, h1] = PTS[i + 1];
  const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  return h0 + (h1 - h0) * (1 - Math.cos(Math.PI * t)) / 2;
}
export function slope(x) {
  const i = seg(x), [x0, h0] = PTS[i], [x1, h1] = PTS[i + 1];
  const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  return (h1 - h0) * (Math.PI / 2) * Math.sin(Math.PI * t) / (x1 - x0);
}

// Which basin the ball is in, by the barrier tops.
export function zoneOf(x) {
  return x < PTS[2][0] ? 0 : x < PTS[4][0] ? 1 : 2;
}

export function newBall() { return { x: WELLS[0], v: 0 }; }

export function press(ball) { ball.v += KICK; }

export function step(ball, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.004)); // small substeps keep the stiff wells stable
  const h = dt / n;
  for (let k = 0; k < n; k++) {
    ball.v += -G * slope(ball.x) * h;
    ball.v *= Math.exp(-FRICTION * h);
    ball.x += ball.v * h;
    if (ball.x < 0) { ball.x = 0; ball.v = Math.abs(ball.v) * 0.4; }
    if (ball.x > 1) { ball.x = 1; ball.v = -Math.abs(ball.v) * 0.4; }
  }
}
