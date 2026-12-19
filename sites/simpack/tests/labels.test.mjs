import test from "node:test";
import assert from "node:assert/strict";
import { activeLabels, select, chunk, fetchLabels, monthName, monthsPresent, planPacks, blockLetter } from "../public/lib/labels.js";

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

test("split plans name cell blocks and visiting hours", () => {
  const mk = (n, member) => Array.from({ length: n }, (_, i) => ({ did: `d${member}${i}`, since: "2026-12-01", member }));
  const rows = [...mk(151, true), ...mk(2, false)];
  const p = planPacks(rows, { split: true, title: "December 2026", month: "2026-12", includeFriends: true });
  assert.deepEqual(p.map((x) => [x.name, x.dids.length]), [
    ["Cell Block A · December 2026", 150], ["Cell Block B · December 2026", 1], ["Visiting Hours A · December 2026", 2]]);
  assert.equal(planPacks(rows, { split: false, title: "t", month: "all", includeFriends: true }).length, 2);
  assert.equal(blockLetter(26), "AA");
});
