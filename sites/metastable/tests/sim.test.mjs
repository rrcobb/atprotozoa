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
