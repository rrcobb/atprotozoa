import test from "node:test";
import assert from "node:assert";
import { tidToMs, followTimes, curve, bestDays, gainedSince } from "../public/lib/growth.js";

// 3lzaf2g7ijk2s-style TIDs: build one from a known time to round-trip.
const ALPHA = "234567abcdefghijklmnopqrstuvwxyz";
function mk(ms) {
  let v = BigInt(ms) * 1000n << 10n;
  let s = "";
  for (let i = 0; i < 13; i++) { s = ALPHA[Number(v & 31n)] + s; v >>= 5n; }
  return s;
}

test("tid round trip", () => {
  const ms = Date.UTC(2024, 5, 1, 12);
  assert.strictEqual(tidToMs(mk(ms)), ms);
});
test("non-tids are rejected", () => {
  assert.strictEqual(tidToMs("self"), null);
  assert.strictEqual(tidToMs("0000000000000"), null);
  assert.strictEqual(tidToMs(undefined), null);
});
test("followTimes sorts and counts undated", () => {
  const a = Date.UTC(2024, 0, 2), b = Date.UTC(2023, 0, 2);
  const r = followTimes([{ rkey: mk(a) }, { rkey: "custom" }, { rkey: mk(b) }]);
  assert.deepStrictEqual(r.times, [b, a]);
  assert.strictEqual(r.undated, 1);
});
test("curve counts up from base", () => {
  assert.deepStrictEqual(curve([5, 9], 2), [[5, 3], [9, 4]]);
});
test("bestDays and gainedSince", () => {
  const d = Date.UTC(2024, 0, 2);
  const t = [d, d + 1000, d + 2000, d + 86400000];
  assert.deepStrictEqual(bestDays(t, 1), [{ day: "2024-01-02", n: 3 }]);
  assert.strictEqual(gainedSince(t, 1, d + 86400000), 4);
  assert.strictEqual(gainedSince(t, 0.5, d + 86400000 + 1), 1);
});

import { windowCurve } from "../public/lib/growth.js";
test("windowCurve opens at the count before start", async () => {
  const w = windowCurve([10, 20, 30, 40], 2, 25, 40);
  assert.equal(w.startCount, 4);
  assert.equal(w.endCount, 6);
  assert.equal(w.gained, 2);
  assert.deepEqual(w.pts, [[25, 4], [30, 5], [40, 6]]);
});
