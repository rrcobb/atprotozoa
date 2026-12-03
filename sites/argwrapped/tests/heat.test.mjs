import test from "node:test";
import assert from "node:assert/strict";
import { lineHeat, findArguments, verdict, ARG_MIN_REPLIES } from "../public/lib/heat.js";

test("calm line is cold, angry line is hot", () => {
  assert.equal(lineHeat("nice weather today").heat, 0);
  const h = lineHeat("You are ACTING in BAD FAITH!! Read the article, that's a strawman?!");
  assert.ok(h.heat > 10);
  assert.ok(h.phrases.includes("bad faith"));
});

test("findArguments groups by root and respects the minimum", () => {
  const mk = (i, root, text) => ({ uri: "u" + i, text, createdAt: `2026-01-0${i}T00:00:00Z`, rootUri: root, parentUri: "p", parentDid: "did:other" });
  const rs = [mk(1, "A", "no"), mk(2, "A", "that's a strawman"), mk(3, "A", "again, read the article"), mk(4, "B", "hi"), mk(5, "B", "yo")];
  const args = findArguments(rs, "did:me");
  assert.equal(ARG_MIN_REPLIES, 3);
  assert.equal(args.length, 1);
  assert.equal(args[0].rootUri, "A");
  assert.deepEqual(args[0].opponents, [["did:other", 3]]);
});

test("verdict handles zero arguments", () => {
  assert.equal(verdict({ args: 0 }).title, "The Peacekeeper");
});
