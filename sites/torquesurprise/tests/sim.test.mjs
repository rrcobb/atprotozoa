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
