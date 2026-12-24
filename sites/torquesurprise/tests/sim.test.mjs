import test from "node:test";
import assert from "node:assert";
import { makeTrial, run, step, SLACK } from "../public/lib/sim.js";

// A delayed PD "human": after `delay` seconds steers back toward the lane centre.
function human(delay, gain = 1) {
  return (s) => {
    if (s.t < delay) return 0;
    const wantPsi = Math.max(-2.5, Math.min(2.5, -1.5 * s.y));
    const wantTheta = Math.max(-40, Math.min(40, gain * 8 * (wantPsi - s.psi)));
    return Math.max(-1, Math.min(1, (wantTheta - s.theta) / 30));
  };
}

test("hands-off drift leaves the lane (the premise)", () => {
  for (const dir of [1, -1]) {
    const s = run(makeTrial(2, dir, () => 0.5), () => 0);
    assert.notEqual(s.status, "good");
  }
});

test("a prompt, competent driver recovers every level, both directions", () => {
  for (let n = 0; n < 5; n++) for (const dir of [1, -1]) {
    const s = run(makeTrial(n, dir, () => 0.5), human(0.6));
    assert.equal(s.status, "good", `n=${n} dir=${dir}: ${s.reason} peak=${s.peakY.toFixed(2)}`);
  }
});

test("a slow reaction crashes late levels", () => {
  const s = run(makeTrial(4, 1, () => 0.5), human(2.0));
  assert.equal(s.status, "crash");
});

test("an over-eager yank overshoots into the other side", () => {
  const s = run(makeTrial(1, -1, () => 0.5), (s) => (s.t < 0.4 ? 0 : s.t < 1.4 ? 1 : 0));
  assert.equal(s.status, "crash");
});

test("slack is the lane minus the car", () => assert.ok(Math.abs(SLACK - 0.9) < 1e-9));

test("contact-acquisition kick fires only on first touch and is small", async () => {
  const { armKick } = await import("../public/lib/sim.js");
  const a = armKick(makeTrial(0, 1, () => 0.5), () => 0.9);
  assert.ok(Math.abs(a.kick) >= 0.1 && Math.abs(a.kick) <= 0.3);
  for (let i = 0; i < 60; i++) step(a, 0, 1 / 120);
  assert.equal(a.kickLeft, 0);                       // untouched: no pulse yet
  const b = armKick(makeTrial(0, 1, () => 0.5), () => 0.9);
  const c = makeTrial(0, 1, () => 0.5);
  step(b, 0.5, 1 / 120); step(c, 0.5, 1 / 120);
  assert.ok(b.omega !== c.omega);                    // pulse changed the wheel
});
