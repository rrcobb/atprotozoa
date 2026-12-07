import test from "node:test";
import assert from "node:assert";
import { rotate, sphereMesh, uncovered, grade, client } from "../public/lib/geom.js";

test("xw rotation by 90deg swaps x into w", () => {
  const q = rotate([1, 0, 0, 0], "xw", Math.PI / 2);
  assert.ok(Math.abs(q[3] - 1) < 1e-9 && Math.abs(q[0]) < 1e-9);
});

test("mesh vertices lie on the unit 3-sphere", () => {
  for (const p of sphereMesh().verts) assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-9);
});

test("garment smaller in w than body leaves vertices uncovered", () => {
  const m = sphereMesh();
  const bad = uncovered(m, "hyperpants", [1, 1, 1, 1], [1.2, 1.2, 1.2, 0.8]);
  assert.ok(bad.every(b => b.length > 0));
  const ok = uncovered(m, "hyperpants", [1, 1, 1, 1], [1.2, 1.2, 1.2, 1.2]);
  assert.ok(ok.every(b => b.length === 0));
});

test("grading", () => {
  assert.equal(grade([1, 1, 1, 1], [1.1, 1.1, 1.1, 1.1]).stars, 3);
  assert.equal(grade([1, 1, 1, 1], [1.3, 1, 1.1, 1.1]).stars, 2);
  assert.equal(grade([1, 1, 1, 1], [1.1, 1.1, 1.1, 0.9]).stars, 0);
});

test("clients are deterministic", () => {
  assert.deepEqual(client(4), client(4));
});
