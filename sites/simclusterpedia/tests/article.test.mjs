import { test } from "node:test";
import assert from "node:assert";
import { analyze, compose, wordsOf } from "../public/lib/article.js";

const mk = (text, iso, extra = {}) => ({ uri: "at://did:x/app.bsky.feed.post/" + iso, value: { text, createdAt: iso, ...extra } });

test("analyze counts replies, hours, tags and associates", () => {
  const posts = [
    mk("Trigrams are great, trigrams forever #trigrams", "2025-01-06T10:00:00Z", {
      facets: [{ features: [{ $type: "app.bsky.richtext.facet#tag", tag: "trigrams" }] }],
    }),
    mk("trigrams again? sure", "2025-01-13T10:30:00Z"),
    mk("trigrams trigrams", "2025-01-20T10:30:00Z", { reply: { parent: { uri: "at://did:y/app.bsky.feed.post/1" } } }),
  ];
  const cluster = new Map([["did:y", { handle: "y.test", displayName: "Y" }]]);
  const a = analyze(posts, cluster, "did:x");
  assert.equal(a.n, 3);
  assert.equal(a.replies, 1);
  assert.equal(a.peakHour, 10);
  assert.equal(a.associates[0].handle, "y.test");
  assert.equal(a.tags[0][0], "trigrams");
  assert.equal(a.keywords[0][0], "trigrams");
  const art = compose({ handle: "x.test", displayName: "X" }, a);
  assert.ok(art.sections[0].paragraphs[0].includes("3 public posts"));
  assert.ok(art.sections.some((s) => s.title === "Associates"));
});

test("empty account yields a stub", () => {
  const art = compose({ handle: "e.test" }, analyze([]));
  assert.ok(art.sections[0].paragraphs[0].includes("stub"));
});

test("wordsOf drops urls, mentions and tags", () => {
  assert.deepEqual(wordsOf("hello https://a.b/c @bob #tag world"), ["hello", "world"]);
});
