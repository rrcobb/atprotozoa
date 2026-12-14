import test from "node:test";
import assert from "node:assert";
import { newBall, press, step, zoneOf, height, WELLS, BUTTONS } from "../public/lib/sim.js";

function run(ball, secs, pressTimes = [], buttons = ["pixie"]) {
  let t = 0, pi = 0;
  while (t < secs) {
    while (pi < pressTimes.length && pressTimes[pi] <= t) { press(ball, buttons[pi % buttons.length]); pi++; }
    step(ball, 1 / 60); t += 1 / 60;
  }
}

test("ball rests in the rot well", () => {
  const b = newBall(); run(b, 5);
  assert.ok(Math.abs(b.x - WELLS[0]) < 0.01);
  assert.equal(zoneOf(b.x), 0);
});
test("one press is not enough to escape", () => {
  const b = newBall(); run(b, 6, [0.1]);
  assert.equal(zoneOf(b.x), 0);
});
test("steady pressing reaches the struggle zone and settles there", () => {
  const b = newBall(); run(b, 12, [0, 0.5, 1, 1.5, 2, 2.5]);
  assert.equal(zoneOf(b.x), 1);
});
test("wells get progressively higher", () => {
  assert.ok(height(WELLS[0]) < height(WELLS[1]) && height(WELLS[1]) < height(WELLS[2]));
});
test("pixie alone cannot leave the struggle zone", () => {
  const b = newBall(); const ts = []; for (let i = 0; i < 200; i++) ts.push(i / 6);
  run(b, 34, ts);
  assert.equal(zoneOf(b.x), 1);
});
test("effort + growth without the pixie do nothing", () => {
  const b = newBall(); run(b, 12, [0, 0.5, 1, 1.5, 2, 2.5]);
  const ts = []; for (let i = 0; i < 100; i++) ts.push(i / 4);
  run(b, 25, ts, ["effort", "growth"]);
  assert.equal(zoneOf(b.x), 1);
});
test("all three buttons together reach healthy functioning", () => {
  const b = newBall(); run(b, 12, [0, 0.5, 1, 1.5, 2, 2.5]);
  let n = 0;
  for (let f = 0; f < 60 * 40 && zoneOf(b.x) < 2; f++) { // ~6 taps a second, until it gets there
    if (f % 10 === 0) press(b, BUTTONS[n++ % 3]);
    step(b, 1 / 60);
  }
  assert.equal(zoneOf(b.x), 2);
  run(b, 10); // let go and settle
  assert.equal(zoneOf(b.x), 2);
});

import { pixieFree, sustained, required, PIXIE_FREE } from "../public/lib/sim.js";

function toStruggle() { const b = newBall(); run(b, 12, [0, 0.5, 1, 1.5, 2, 2.5]); return b; }
test("habit builds from landed combos and unlocks pixie-free climbing", () => {
  const b = toStruggle();
  assert.equal(required(b).length, 3);
  for (let i = 0; i < 3; i++) { for (const n of BUTTONS) press(b, n); b.v = 0; b.x = WELLS[1]; }
  assert.ok(b.habit >= PIXIE_FREE);
  assert.ok(pixieFree(b));
  assert.deepEqual(required(b), ["effort", "growth"]);
});
test("with a habit, effort + self-improvement alone cross the barrier", () => {
  const b = toStruggle(); b.habit = 0.6;
  let n = 0;
  for (let f = 0; f < 60 * 40 && zoneOf(b.x) < 2; f++) {
    if (f % 10 === 0) press(b, n++ % 2 ? "growth" : "effort");
    step(b, 1 / 60);
  }
  assert.equal(zoneOf(b.x), 2);
});
test("leaning on the pixie once it isn't needed drains the habit", () => {
  const b = toStruggle(); b.habit = 0.6;
  press(b, "pixie");
  assert.ok(b.habit < 0.6);
});
test("habit fades when neglected, and healthy holds itself up only with a strong one", () => {
  const b = toStruggle(); b.x = WELLS[2]; b.habit = 0.9;
  assert.ok(sustained(b));
  run(b, 30);
  assert.ok(!sustained(b));
});

import { GATE } from "../public/lib/sim.js";
test("without habit the ball can't cross into healthy, however hard it's pushed", () => {
  const b = toStruggle();
  for (let f = 0; f < 60 * 10; f++) { b.v = 3; step(b, 1 / 60); b.habit = 0; }
  assert.equal(zoneOf(b.x), 1);
  assert.ok(GATE > 0);
});
test("healthy doesn't bounce back after a hard shove", () => {
  const b = toStruggle(); b.habit = 0.9; b.x = WELLS[2]; b.v = 0;
  for (let f = 0; f < 60 * 10; f++) { if (f % 6 === 0) { press(b, "effort"); press(b, "growth"); } step(b, 1 / 60); b.habit = 0.9; assert.equal(zoneOf(b.x), 2); }
});

test("doing everything right never drops you back into rot", () => {
  const b = toStruggle();
  let n = 0;
  for (let f = 0; f < 60 * 60; f++) { // mash all three, ignoring the gate at first
    if (f % 8 === 0) press(b, BUTTONS[n++ % 3]);
    step(b, 1 / 60);
    assert.ok(zoneOf(b.x) >= 1);
  }
});
