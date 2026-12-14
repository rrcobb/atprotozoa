import test from "node:test";
import assert from "node:assert";
import { newBall, press, step, zoneOf, height, WELLS } from "../public/lib/sim.js";

function run(ball, secs, pressTimes = []) {
  let t = 0, pi = 0;
  while (t < secs) {
    while (pi < pressTimes.length && pressTimes[pi] <= t) { press(ball); pi++; }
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
test("sustained hammering reaches healthy functioning", () => {
  const b = newBall(); const ts = []; for (let i = 0; i < 40; i++) ts.push(i / 6);
  run(b, 30, ts);
  assert.equal(zoneOf(b.x), 2);
});
