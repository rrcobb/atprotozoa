// The landscape and the ball. Pure math, no DOM, so it runs under node.
// x = effort (0..1), height = happiness (0..1). Control points are the
// extrema of the curve: wall, rot well, barrier, struggle well, barrier,
// healthy well, wall. Between them the curve is a cosine ease, which has zero
// slope at every control point, so each one is a true minimum or maximum.
export const PTS = [
  [0, 0.62], [0.13, 0.12], [0.31, 0.40], [0.5, 0.30],
  [0.69, 0.72], [0.87, 0.58], [1, 0.98],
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

export const BUTTONS = ["pixie", "effort", "growth"];
// Past the first barrier the pixie alone can't pump the ball any more: a
// button stays lit this long, and the kick only lands when every required
// button is lit.
export const LIT_SECS = 1.6;
export const PARTIAL = 0.12; // a lone press still nudges, just never enough to cross
const COMBO = 1.8; // pooled buttons push harder than the lone pixie did

// Habit is the self-sustaining part: each landed combo builds it, it fades
// slowly when neglected, and once it's high enough effort + self-improvement
// carry the climb without the pixie. Leaning on the pixie after that drains it.
export const PIXIE_FREE = 0.5;   // habit at which the pixie stops being required
export const SUSTAINED = 0.8;    // habit at which healthy functioning holds itself up
const HABIT_GAIN = 0.22;         // per landed combo: three combos make a habit
const HABIT_TEND = 0.05;         // effort / self-improvement pressed while already healthy
const HABIT_LEAN = 0.06;         // lost per pixie press once the pixie isn't needed
const HABIT_DECAY = 0.015;       // per second of neglect

export function newBall() { return { x: WELLS[0], v: 0, t: 0, habit: 0, lit: { pixie: -99, effort: -99, growth: -99 } }; }

export function needsAll(ball) { return zoneOf(ball.x) >= 1; }
export function pixieFree(ball) { return needsAll(ball) && ball.habit >= PIXIE_FREE; }
export function required(ball) { return pixieFree(ball) ? ["effort", "growth"] : BUTTONS; }
export function sustained(ball) { return zoneOf(ball.x) === 2 && ball.habit >= SUSTAINED; }
export function litCount(ball) { return required(ball).filter((b) => ball.t - ball.lit[b] < LIT_SECS).length; }

// Returns "kick" when energy was added, "partial" for a lone press in the
// struggle zone, "lit" when a button joined the sum but the sum isn't full.
export function press(ball, button = "pixie") {
  if (!needsAll(ball)) { if (button === "pixie") ball.v += KICK; return button === "pixie" ? "kick" : "partial"; }
  const free = pixieFree(ball);
  if (button === "pixie" && free) { // a crutch the climb no longer needs
    ball.habit = Math.max(0, ball.habit - HABIT_LEAN);
    ball.v += KICK * PARTIAL;
    return "partial";
  }
  ball.lit[button] = ball.t;
  const req = required(ball);
  if (req.every((b) => ball.t - ball.lit[b] < LIT_SECS)) {
    ball.v = Math.max(ball.v, 0) + KICK * COMBO; // the combined push always shoves forward
    for (const b of BUTTONS) ball.lit[b] = -99; // the sum is spent
    ball.habit = Math.min(1, ball.habit + HABIT_GAIN);
    return "kick";
  }
  if (button === "pixie") ball.v += KICK * PARTIAL;
  else if (zoneOf(ball.x) === 2) ball.habit = Math.min(1, ball.habit + HABIT_TEND);
  return "lit";
}

// Self-sustaining drive is what carries you from struggle into health: below
// this much habit the second barrier is a hard crest the ball rolls back from,
// however hard it's shoved. Same threshold the pixie retires at.
export const GATE = PIXIE_FREE;
const CREST = PTS[4][0];
// Climbing out of rot is a one-way door: the rebound off the gated crest
// carries more energy than the shallow first barrier holds, so without this
// a ball that did everything right rolled straight back into rot.
const DOOR = PTS[2][0];
export function gated(ball) { return zoneOf(ball.x) === 1 && ball.habit < GATE; }

export function step(ball, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.004)); // small substeps keep the stiff wells stable
  const h = dt / n;
  ball.t += dt;
  ball.habit = Math.max(0, ball.habit - HABIT_DECAY * dt);
  for (let k = 0; k < n; k++) {
    ball.v += -G * slope(ball.x) * h;
    ball.v *= Math.exp(-FRICTION * h);
    const wasX = ball.x;
    ball.x += ball.v * h;
    if (wasX <= CREST && ball.x > CREST && ball.habit < GATE) { // no drive yet: can't advance
      ball.x = CREST; ball.v = -Math.abs(ball.v) * 0.3; ball.blocked = ball.t;
    }
    if (ball.out && ball.x < DOOR) { ball.x = DOOR; ball.v = Math.abs(ball.v) * 0.3; }
    else if (zoneOf(ball.x) >= 1) ball.out = true;
    if (ball.x < 0) { ball.x = 0; ball.v = Math.abs(ball.v) * 0.4; }
    // healthy never bounces you back: the far wall soaks up the push
    if (ball.x > 1) { ball.x = 1; ball.v = 0; }
  }
}
