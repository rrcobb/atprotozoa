import test from "node:test";
import assert from "node:assert/strict";
import { extractEmoji, analyze, tally, luck, stripEmoji } from "../public/lib/emoji.js";

test("extracts flags, zwj, tones, keycaps; skips plain text symbols", () => {
  const keys = extractEmoji("hi 👍🏽 and 👍 ❤️ 🇯🇵 👩‍💻 1️⃣ © ™ → text").map((e) => e.key);
  assert.deepEqual(keys, ["👍", "👍", "❤️", "🇯🇵", "👩‍💻", "1️⃣"]);
  assert.equal(extractEmoji("👍🏽")[0].tone, "medium");
});

test("stripEmoji empties emoji-only posts", () => {
  assert.equal(stripEmoji("😂😂 🔥"), "");
  assert.equal(stripEmoji("lol 😂"), "lol");
});

test("analyze counts, pairs, runs and months", () => {
  const mk = (d, text, extra = {}) => ({ uri: "at://x/p/" + d + text.length, createdAt: d, text, isReply: false, ...extra });
  const posts = [
    mk("2026-03-01T12:00:00Z", "😂😂😂 ok"), mk("2026-03-02T12:00:00Z", "😂🔥"),
    mk("2026-03-03T12:00:00Z", "😂🔥 yes"), mk("2026-03-04T12:00:00Z", "plain"),
  ];
  const s = analyze(posts, new Date("2026-01-01"), new Date("2026-12-31"));
  assert.equal(s.total, 4); assert.equal(s.withEmoji, 3); assert.equal(s.emojiTotal, 7);
  assert.equal(s.topEmoji[0].key, "😂"); assert.equal(s.topEmoji[0].uses, 5); assert.equal(s.topEmoji[0].posts, 3);
  assert.equal(s.pairs[0].posts, 2); assert.equal(s.bestRun.len, 3);
  assert.equal(s.byMonth[2].key, "😂"); assert.ok(s.persona.name);
});

test("tally and luck", () => {
  assert.equal(tally(["🔥 a", "b", "🔥🔥"]).top[0][1], 3);
  const per = new Map([["a", new Set(["🔥"])], ["b", new Set(["🔥"])], ["c", new Set(["🔥"])]]);
  const l = luck(per, new Map([["a", 10], ["b", 20], ["c", 30], ["d", 0]]));
  assert.equal(l.best.avg, 20); assert.equal(l.withoutAvg, 0);
});
