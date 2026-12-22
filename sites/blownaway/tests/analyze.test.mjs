import { test } from "node:test";
import assert from "node:assert/strict";
import { findThreads, bucketize } from "../public/lib/analyze.js";

const A = "at://did:x/app.bsky.feed.post/";
const post = (k, text, at, root) => ({
  uri: A + k,
  value: { text, createdAt: at, ...(root ? { reply: { root: { uri: A + root }, parent: { uri: A + root } } } : {}) },
});

test("starters and within-thread posts", () => {
  const recs = [
    post("a", '"Blown  Away by Modern Computing" late-2026 thread', "2026-01-05T10:00:00Z"),
    post("b", "x", "2026-01-06T10:00:00Z", "a"),
    post("c", "y", "2026-01-13T10:00:00Z", "a"),
    post("d", "unrelated", "2026-01-07T10:00:00Z"),
    post("e", "reply elsewhere", "2026-01-07T10:00:00Z", "d"),
  ];
  const t = findThreads(recs);
  assert.equal(t.length, 1);
  assert.equal(t[0].posts.length, 2);
  const w = bucketize(t, "week", Date.parse("2026-01-20T00:00:00Z"));
  assert.deepEqual(w.map((r) => [r.started, r.within]), [[1, 1], [0, 1], [0, 0]]);
});
