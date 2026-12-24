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
  const drops = new Float32Array(S.CAP * S.DROP_FLOATS), cells = new Uint32Array(S.GRID * S.GRID * S.STRIDE);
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

test("zoom 1 keeps the whole bowl in frame at any tilt and window shape", () => {
  for (const aspect of [0.75, 1, 1.6]) for (const tilt of [0, 30, 45, 70, 80]) {
    const cam = S.makeCamera(tilt, 1, aspect);
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * 2 * Math.PI;
      const q = [S.BOWL_FRAME_R * Math.cos(a), S.BOWL_FRAME_R * Math.sin(a), 0];
      const rel = [q[0] + 0.5 - cam.origin[0], q[1] + 0.5 - cam.origin[1], -cam.origin[2]];
      const dot = (v) => rel[0] * v[0] + rel[1] * v[1] + rel[2] * v[2];
      const depth = dot(cam.fwd);
      assert.ok(depth > 0, "behind camera");
      assert.ok(Math.abs(dot(cam.right) / depth) <= cam.tanH * aspect + 1e-9, `x clipped at tilt ${tilt} aspect ${aspect}`);
      assert.ok(Math.abs(dot(cam.up) / depth) <= cam.tanH + 1e-9, `y clipped at tilt ${tilt} aspect ${aspect}`);
    }
  }
});

test("oil shapes: outlines stay non-circular for skinned oil, areas are preserved, volume still conserved", () => {
  const sim = S.createSim(11, 100);
  assert.ok(sim.drops.some((d) => d.hard > 0.3 && Math.abs(S.edge(d, 0) - S.edge(d, 1.3)) > 0.05 * S.dropRadius(d)), "expected some non-round plates");
  const v0 = S.totalVolume(sim);
  for (let i = 0; i < 1800; i++) S.step(sim, 1 / 30, 1.5);
  assert.ok(Math.abs(S.totalVolume(sim) / v0 - 1) < 1e-9);
  for (const d of sim.drops) {
    for (let k = 0; k < 16; k++) assert.ok(S.edge(d, (k / 16) * 6.2832) > 0.3 * S.dropRadius(d), "outline pinched shut");
    assert.ok(Math.hypot(d.x - 0.5, d.y - 0.5) <= S.BOWL.r + 1e-6, "outside bowl");
  }
});

test("a skinned pair presses without fusing at first; fluid oil fuses on touch", () => {
  const mkPair = (hard) => {
    const sim = S.createSim(5, 0);
    S.drip(sim, 0.47, 0.5, 0.03); S.drip(sim, 0.53, 0.5, 0.03);
    for (const d of sim.drops) d.hard = hard;
    return sim;
  };
  const fluid = mkPair(0); S.step(fluid, 1 / 30, 0);
  assert.equal(fluid.merging.length, 1);
  const plates = mkPair(0.9); S.step(plates, 1 / 30, 0);
  assert.equal(plates.merging.length, 0);
  assert.equal(plates.drops.length, 2);
});
