import test from "node:test";
import assert from "node:assert";
import { FILES, shoot, shuffled, fmtGb, rkeyFor } from "../public/lib/game.js";

test("safe paths never hurt", () => {
  for (const f of FILES.filter((x) => x.kind === "safe")) assert.equal(shoot(f, 0.2).outcome, "clean");
});
test("/boot dies at any speed (0.3GB in 30s)", () => {
  const f = FILES.find((x) => x.p === "/boot");
  assert.equal(shoot(f, 0.2).outcome, "dead");
});
test("/ survives only if rm is slow", () => {
  const f = FILES.find((x) => x.p === "/");
  assert.equal(shoot(f, 0.2).outcome, "dead"); // 6GB of 5TB = 0.12% >= 0.01%
  assert.equal(shoot({ ...f, bite: 0.5 }, 0.2).outcome, "lucky");
});
test("fraction is capped and elapsed <= timeout", () => {
  const r = shoot({ gb: 0.001, kind: "safe" }, 3);
  assert.equal(r.fraction, 1);
  assert.ok(r.elapsed < 30 && !r.timedOut);
});
test("shuffle keeps every file", () => {
  assert.equal(shuffled(FILES).length, FILES.length);
  assert.equal(new Set(shuffled(FILES).map((f) => f.p)).size, FILES.length);
});
test("fmtGb + rkeys", () => {
  assert.equal(fmtGb(5000), "5.0 TB");
  assert.equal(fmtGb(0.3), "300 MB");
  assert.equal(rkeyFor(3), "f03");
  assert.equal(new Set(FILES.map((_, i) => rkeyFor(i))).size, FILES.length);
});
