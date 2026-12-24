import test from "node:test";
import assert from "node:assert/strict";
import { makeWorld, step, tap, ESCAPE, E0, earthState, elements } from "../public/sim.js";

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

test("unperturbed Earth state gives back its own elements", () => {
  const b = earthState(2.3);
  const el = elements(b.r, b.v);
  assert.ok(Math.abs(el.e - E0) < 1e-9);
  assert.ok(Math.abs(el.a - 1) < 1e-9);
  assert.ok(el.i < 1e-6);
  assert.ok(Math.abs(el.om - 102.94) < 1e-6);
});

test("a hyperbolic state is unbound", () => {
  assert.equal(elements([1, 0, 0], [0, 1.5, 0]).bound, false);
});

test("a sloppy beat scores less max delta-e than a steady one", () => {
  assert.ok(play(1.2, 20, 0.45).maxDe < play(1.2, 60).maxDe);
});
