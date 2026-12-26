import test from "node:test";
import assert from "node:assert/strict";
import { draw, tidToMs, parsePostRef, cleanHandle } from "../public/lib/draw.js";

test("everyone gives once, receives once, never self", () => {
  for (const n of [2, 3, 7, 50]) {
    const dids = Array.from({ length: n }, (_, i) => `did:plc:${i}`);
    const m = draw(dids, "seed" + n);
    assert.equal(m.size, n);
    assert.equal(new Set(m.values()).size, n);
    for (const [g, r] of m) assert.notEqual(g, r);
  }
});
test("deterministic and order-independent", () => {
  const a = draw(["c", "a", "b", "d"], "x");
  const b = draw(["d", "b", "a", "c"], "x");
  assert.deepEqual([...a.entries()].sort(), [...b.entries()].sort());
});
test("tiny pools", () => { assert.equal(draw(["a"], "x").size, 0); });
test("tid decode", () => {
  const ms = tidToMs("3kqg2zzzzzzzz");
  assert.ok(ms > 1.6e12 && ms < 1.9e12);
  assert.equal(tidToMs("nope"), null);
});
test("parse", () => {
  assert.deepEqual(parsePostRef("https://bsky.app/profile/a.b/post/3abc"), { actor: "a.b", rkey: "3abc" });
  assert.deepEqual(parsePostRef("at://did:plc:x/app.bsky.feed.post/3abc"), { actor: "did:plc:x", rkey: "3abc" });
  assert.equal(parsePostRef("hello"), null);
  assert.equal(cleanHandle(" @Alice.bsky.social "), "alice.bsky.social");
});
