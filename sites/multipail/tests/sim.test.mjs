import test from "node:test";
import assert from "node:assert";
import { createSim, addBalls, step, gallons, MAX_BALLS, R, H } from "../public/sim.js";

function run(sim, secs) { for (let i = 0; i < secs * 240; i++) step(sim, 1 / 240); }

test("balls settle inside the bucket", () => {
  const sim = createSim(); addBalls(sim, 0, 60); run(sim, 3);
  assert.equal(sim.balls.length, 60);
  for (const b of sim.balls) assert.ok(Math.hypot(b.p[0], b.p[2]) <= R + 1e-6 && b.p[1] <= H);
});

test("lid keeps balls in when upside down; no lid pours them out the spout side", () => {
  const sim = createSim(); addBalls(sim, 1, 20); run(sim, 1);
  sim.lid = true; sim.tilt = 180; run(sim, 3);
  assert.equal(sim.balls.length, 20);
  sim.lid = false; run(sim, 3);
  assert.equal(sim.balls.length, 0);
  assert.equal(sim.byColor[1], 20);
});

test("a gentle tilt pours through the spout, not over the sides", () => {
  const sim = createSim(); addBalls(sim, 0, 80); run(sim, 2);
  sim.tilt = 105; run(sim, 4);
  assert.ok(sim.poured > 0, "something poured");
  assert.ok(sim.poured > sim.slopped * 2, `poured ${sim.poured} slopped ${sim.slopped}`);
});

test("gallons reads out of 5 and the bucket holds MAX_BALLS", () => {
  const sim = createSim(); addBalls(sim, 0, 1000);
  assert.equal(sim.balls.length, MAX_BALLS);
  assert.equal(gallons(sim), 5);
});
