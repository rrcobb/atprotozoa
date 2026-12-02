import test from "node:test";
import assert from "node:assert";
import { analyze, postFromRecord } from "../public/lib/analyze.js";

const since = new Date("2025-01-01T00:00:00"), until = new Date("2025-12-31T23:59:59");
const p = (iso, text, extra = {}) => ({ createdAt: iso, text, isReply: false, ...extra });

test("empty window", () => {
  assert.equal(analyze([p("2020-01-01T10:00:00", "old")], since, until).total, 0);
});

test("counts, streak, gap, peak hour", () => {
  const posts = [
    p("2025-03-01T03:10:00", "banana banana split lol"),
    p("2025-03-02T03:20:00", "banana sorry?", { isReply: true, replyToDid: "did:plc:a" }),
    p("2025-03-03T03:30:00", "BANANA STAND INCIDENT!", { isReply: true, replyToDid: "did:plc:a" }),
    p("2025-03-10T15:00:00", "idk maybe"),
  ];
  const s = analyze(posts, since, until);
  assert.equal(s.total, 4);
  assert.equal(s.replies, 2);
  assert.equal(s.bestStreak, 3);
  assert.equal(s.bestGap, 6);
  assert.equal(s.peakHour, 3);
  assert.equal(s.topWords[0][0], "banana");
  assert.equal(s.topReplies[0][0], "did:plc:a");
  assert.equal(s.shouts, 1);
  assert.equal(s.apologies, 1);
  assert.ok(s.awards.length > 5);
});

test("postFromRecord reads reply parent and embeds", () => {
  const r = postFromRecord({ createdAt: "2025-01-01T00:00:00Z", text: "x", reply: { parent: { uri: "at://did:plc:zzz/app.bsky.feed.post/1" } }, embed: { $type: "app.bsky.embed.images" } });
  assert.equal(r.replyToDid, "did:plc:zzz");
  assert.ok(r.isReply && r.hasImage);
});

test("topEngaging ranks by total engagement", async () => {
  const { topEngaging } = await import("../public/lib/analyze.js");
  const posts = [{ uri: "a", createdAt: "2025-01-01" }, { uri: "b", createdAt: "2025-01-02" }, { uri: "c", createdAt: "2025-01-03" }];
  const counts = new Map([["a", { likes: 5, reposts: 0, replies: 0, quotes: 0 }], ["b", { likes: 1, reposts: 2, replies: 3, quotes: 1 }], ["c", { likes: 0, reposts: 0, replies: 0, quotes: 0 }]]);
  const r = topEngaging(posts, counts);
  assert.deepEqual(r.map((x) => x.post.uri), ["b", "a"]);
});
