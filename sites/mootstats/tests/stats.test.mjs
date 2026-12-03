import test from "node:test";
import assert from "node:assert";
import { computeMoots, mootSummary, replyThreads, commonMoots, humanSpan, cleanHandle, tidToMs } from "../public/stats.js";

const D = 86400000;

test("moot date is the later follow; unknown flagged approx", () => {
  const out = computeMoots(new Map([["a", 1000], ["b", 5000], ["c", 7000]]), new Set(["a", "b"]), new Map([["a", 3000], ["b", 2000]]));
  assert.deepEqual(out, [{ did: "a", ms: 3000, approx: false }, { did: "b", ms: 5000, approx: false }]);
  assert.equal(computeMoots(new Map([["x", 9]]), new Set(["x"]), new Map())[0].approx, true);
});

test("summary: oldest, median, per-year", () => {
  const now = Date.UTC(2026, 11, 1);
  const m = [
    { did: "a", ms: Date.UTC(2024, 11, 1) },
    { did: "b", ms: Date.UTC(2025, 11, 1) },
    { did: "c", ms: Date.UTC(2025, 5, 1) },
  ];
  const s = mootSummary(m, now);
  assert.equal(s.count, 3);
  assert.equal(s.oldest.did, "a");
  assert.equal(s.newest.did, "b");
  assert.equal(s.median, s.byAge[1].days);
  assert.deepEqual(s.perYear, [[2024, 1], [2025, 2]]);
  assert.equal(mootSummary([]).count, 0);
});

test("replyThreads groups by root and sorts by reply count", () => {
  const mk = (root, parent, t) => ({ uri: "x", value: { createdAt: new Date(t).toISOString(), reply: { root: { uri: root }, parent: { uri: parent } } } });
  const posts = [
    { uri: "p0", value: { createdAt: "2025-01-01T00:00:00Z" } },
    mk("at://did:a/app.bsky.feed.post/1", "at://did:a/app.bsky.feed.post/1", 1000),
    mk("at://did:b/app.bsky.feed.post/2", "at://did:c/app.bsky.feed.post/3", 2000),
    mk("at://did:b/app.bsky.feed.post/2", "at://did:b/app.bsky.feed.post/2", 3000),
  ];
  const t = replyThreads(posts);
  assert.equal(t.length, 2);
  assert.equal(t[0].rootDid, "did:b");
  assert.equal(t[0].replies, 2);
  assert.deepEqual([...t[0].partners].sort(), ["did:b", "did:c"]);
  assert.equal(t[0].first, 2000);
});

test("commonMoots intersects and orders by later date", () => {
  const a = new Map([["x", { ms: 5 }], ["y", { ms: 1 }], ["z", { ms: 2 }]]);
  const b = new Map([["x", { ms: 3 }], ["y", { ms: 2 }]]);
  const c = commonMoots(a, b);
  assert.deepEqual(c.map((r) => r.did), ["y", "x"]);
});

test("humanSpan and cleanHandle", () => {
  assert.equal(humanSpan(0), "today");
  assert.equal(humanSpan(1), "1 day");
  assert.equal(humanSpan(400), "13 months");
  assert.equal(humanSpan(800), "2y 2mo");
  assert.equal(cleanHandle("  @alice.bsky.social "), "alice.bsky.social");
  assert.equal(cleanHandle("https://bsky.app/profile/bob.com"), "bob.com");
  assert.equal(tidToMs("self"), null);
});
