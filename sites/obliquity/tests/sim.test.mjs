import test from "node:test";
import assert from "node:assert/strict";
import { makeWorld, step, tap, ESCAPE } from "../public/sim.js";

function play(tapPeriod, seconds, jitter = 0) {
  const w = makeWorld(7);
  const dt = 1 / 60;
  let next = 0.5, k = 0;
  while (w.t < seconds && !w.escaped) {
    if (w.t >= next) { tap(w); k++; next += tapPeriod * (1 + (jitter ? Math.sin(k * 7.3) * jitter : 0)); }
    step(w, dt);
  }
  return w;
}

test("doing nothing leaves the planet in orbit", () => {
  const w = play(1e9, 60);
  assert.equal(w.escaped, false);
});

test("a steady beat knocks the planet out", () => {
  const w = play(1.2, 60);
  assert.equal(w.escaped, true, `peak ${w.peak}`);
});

test("a sloppy beat does not", () => {
  const w = play(1.2, 20, 0.45);
  assert.equal(w.escaped, false, `peak ${w.peak} vs ${ESCAPE}`);
});
