import test from "node:test";
import assert from "node:assert/strict";
import { activeLabels, select, chunk, fetchLabels, monthName, monthsPresent } from "../public/lib/labels.js";

const L = (uri, val, cts, extra = {}) => ({ uri, val, cts, ...extra });

test("negation after a label removes it; relabel after negation restores it", () => {
  const a = activeLabels([
    L("did:a", "simcluster", "2026-12-01T00:00:00Z"),
    L("did:a", "simcluster", "2026-12-02T00:00:00Z", { neg: true }),
    L("did:b", "simcluster", "2026-12-01T00:00:00Z"),
    L("did:b", "simcluster", "2026-12-02T00:00:00Z", { neg: true }),
    L("did:b", "simcluster", "2026-12-03T00:00:00Z"),
  ]);
  assert.deepEqual([...a.keys()], ["did:b"]);
});

test("expired labels drop out", () => {
  const a = activeLabels([L("did:a", "simcluster", "2026-12-01T00:00:00Z", { exp: "2026-12-05T00:00:00Z" })], Date.parse("2026-12-10"));
  assert.equal(a.size, 0);
});

test("select filters by value and month, oldest first", () => {
  const a = activeLabels([
    L("did:a", "simcluster", "2026-12-05T00:00:00Z"),
    L("did:b", "simcluster", "2026-11-05T00:00:00Z"),
    L("did:c", "simcluster-friends", "2026-12-01T00:00:00Z"),
  ]);
  assert.deepEqual(select(a, new Set(["simcluster"]), "2026-12").map((r) => r.did), ["did:a"]);
  assert.deepEqual(select(a, new Set(["simcluster", "simcluster-friends"]), "2026-12").map((r) => r.did), ["did:c", "did:a"]);
  assert.equal(select(a, new Set(["simcluster"]), "all").length, 2);
  assert.deepEqual(monthsPresent(a, "2026-12"), ["2026-12", "2026-11"]);
});

test("chunk splits into packs", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(chunk(Array(229).fill(0)).length, 2);
});

test("fetchLabels pages until the cursor is empty", async () => {
  const pages = { "0": { cursor: "5", labels: [1] }, "5": { cursor: "", labels: [2] } };
  const f = async (u) => ({ ok: true, json: async () => pages[new URL(u, "http://x").searchParams.get("cursor")] });
  assert.deepEqual(await fetchLabels(null, f), [1, 2]);
});

test("monthName", () => assert.equal(monthName("2026-12"), "December 2026"));
