import test from "node:test";
import assert from "node:assert";
import { createSim, setSections, addBalls, step, R, H } from "../public/sim.js";

function run(sim, secs) { for (let i = 0; i < secs * 240; i++) step(sim, 1 / 240); }

test("balls stay in their own section", () => {
  const sim = createSim(); setSections(sim, 3);
  for (let s = 0; s < 3; s++) addBalls(sim, s, 15);
  run(sim, 4);
  const w = Math.PI * 2 / 3;
  for (const b of sim.balls) {
    let a = Math.atan2(b.p[2], b.p[0]); if (a < 0) a += Math.PI * 2;
    assert.equal(Math.min(2, Math.floor(a / w)), b.sec);
    assert.ok(Math.hypot(b.p[0], b.p[2]) <= R);
  }
  assert.equal(sim.balls.length, 45);
});

test("lid keeps balls in when upside down; no lid pours them out", () => {
  const sim = createSim(); setSections(sim, 2); addBalls(sim, 0, 20); run(sim, 1);
  sim.lid = true; sim.tilt = 180; run(sim, 3);
  assert.equal(sim.balls.length, 20);
  for (const b of sim.balls) assert.ok(b.p[1] <= H);
  sim.lid = false; run(sim, 3);
  assert.equal(sim.balls.length, 0);
  assert.equal(sim.spilled[0], 20);
});
