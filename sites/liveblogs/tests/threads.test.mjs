import test from "node:test";
import assert from "node:assert/strict";
import { buildThreads, applyCounts, topPost, filterThreads, normalizeHandle, parseKeywords, keywordThreads } from "../public/lib/threads.js";

const did = "did:plc:abc";
const u = (k) => `at://${did}/app.bsky.feed.post/${k}`;
const rec = (k, text, t, parent, root) => ({
  uri: u(k),
  value: { text, createdAt: t, ...(parent ? { reply: { parent: { uri: u(parent) }, root: { uri: u(root) } } } : {}) },
});

const records = [
  rec("a1", "root", "2026-01-01T00:00:00Z"),
  rec("a2", "public comment two", "2026-01-01T00:01:00Z", "a1", "a1"),
  rec("a3", "three", "2026-01-01T00:02:00Z", "a2", "a1"),
  rec("b1", "lonely", "2026-02-01T00:00:00Z"),
  { uri: `at://did:plc:other/app.bsky.feed.post/x`, value: { text: "x", createdAt: "2026-01-01T00:00:00Z" } },
  // reply into someone else's thread: root isn't ours
  { uri: u("c1"), value: { text: "r", createdAt: "2026-03-01T00:00:00Z", reply: { parent: { uri: "at://did:plc:z/app.bsky.feed.post/q" }, root: { uri: "at://did:plc:z/app.bsky.feed.post/q" } } } },
];

test("groups self-reply chains, drops short and foreign threads", () => {
  const t = buildThreads(records, did, 3);
  assert.equal(t.length, 1);
  assert.deepEqual(t[0].posts.map((p) => p.text), ["root", "public comment two", "three"]);
  assert.equal(buildThreads(records, did, 1).length, 2);
});

test("counts, top post, filter", () => {
  const t = buildThreads(records, did, 3);
  applyCounts(t, new Map([[u("a2"), { likes: 9, reposts: 1, replies: 0 }], [u("a3"), { likes: 4, reposts: 0, replies: 0 }]]));
  assert.equal(t[0].top.uri, u("a2"));
  assert.equal(topPost(t).post.likes, 9);
  assert.equal(filterThreads(t, "PUBLIC COMMENT").length, 1);
  assert.equal(filterThreads(t, "zzz").length, 0);
});

test("handle normalisation", () => {
  assert.equal(normalizeHandle("  @cafedujord.bsky.social "), "cafedujord.bsky.social");
});

test("keyword gate keeps only threads mentioning a phrase", () => {
  const t = buildThreads(records, did, 1);
  assert.equal(keywordThreads(t, parseKeywords("Public Comment, zzz")).length, 1);
  assert.equal(keywordThreads(t, parseKeywords("")).length, t.length);
  assert.equal(keywordThreads(t, parseKeywords("nothing")).length, 0);
});
