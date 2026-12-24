import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../public/lib/sim.js";

test("oil volume is conserved through merges and splits", () => {
  const sim = S.createSim(7, 120);
  const v0 = S.totalVolume(sim);
  for (let i = 0; i < 2400; i++) S.step(sim, 1 / 30, 1.5);
  const st = S.stats(sim);
  assert.ok(st.merges > 10, "expected some merges");
  assert.ok(Math.abs(st.volume / v0 - 1) < 1e-9, `volume drifted: ${st.volume / v0}`);
});

test("drops stay inside the bowl", () => {
  const sim = S.createSim(3, 80);
  for (let i = 0; i < 1200; i++) S.step(sim, 1 / 30, 3);
  for (const d of sim.drops) assert.ok(Math.hypot(d.x - 0.5, d.y - 0.5) <= S.BOWL.r, "outside bowl");
});

test("the spoon splits a fat pool without losing oil", () => {
  const sim = S.createSim(1, 0);
  S.drip(sim, 0.5, 0.5, 0.04);
  const v0 = S.totalVolume(sim);
  S.stir(sim, 0.5, 0.5, 2, 0, 0.02);
  assert.equal(sim.drops.length, 2);
  assert.ok(Math.abs(S.totalVolume(sim) - v0) < 1e-15);
});

test("phone attitude: flat is straight down, upright is 90 degrees, landscape agrees", () => {
  assert.ok(S.attitude(0, 0).tilt < 1e-6);
  assert.ok(Math.abs(S.attitude(90, 0).tilt - 90) < 1e-6);
  assert.ok(Math.abs(S.attitude(0, 90).tilt - 90) < 1e-6);
  assert.ok(Math.abs(S.attitude(45, 0).tilt - 45) < 1e-6);
});

test("grid lists every cell a lens overlaps", () => {
  const sim = S.createSim(1, 0);
  S.drip(sim, 0.5, 0.5, 0.05);
  const drops = new Float32Array(S.CAP * 4), cells = new Uint32Array(S.GRID * S.GRID * S.STRIDE);
  assert.equal(S.packDrops(sim, drops, cells), 1);
  const at = (x, y) => cells[(Math.floor(y * S.GRID) * S.GRID + Math.floor(x * S.GRID)) * S.STRIDE];
  assert.equal(at(0.5, 0.5), 1);
  assert.equal(at(0.54, 0.5), 1);
  assert.equal(at(0.7, 0.5), 0);
});

test("screenToPlane inverts the camera at the bowl centre", () => {
  const cam = S.makeCamera(45, 1.3, 1.6);
  const p = S.screenToPlane(cam, 0.5, 0.5);
  assert.ok(Math.abs(p.x - 0.5) < 1e-9 && Math.abs(p.y - 0.5) < 1e-9);
});
