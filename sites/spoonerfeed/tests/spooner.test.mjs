import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseDict, findSpoonerisms } from "../public/spooner.js";

const dict = parseDict(gunzipSync(readFileSync(new URL("../public/data/cmudict.txt.gz", import.meta.url))).toString());
const common = () => true;
const rank = (w) => -w.length;

test("hazelnut -> nasal hut", () => {
  const h = findSpoonerisms(dict, "I ate a hazelnut today", common, rank);
  const c = h.find((x) => x.kind === "compound");
  assert.ok(c, JSON.stringify(h));
  assert.match(c.to, /^(nasal|nazel) hut$/);
});

test("pair: well oiled -> no hit crash, punctuation blocks pairing", () => {
  const h = findSpoonerisms(dict, "bad. luck", common, rank);
  assert.equal(h.filter((x) => x.kind === "pair").length, 0);
});

test("swapping onsets of a pair", () => {
  const h = findSpoonerisms(dict, "a crushing blow", common, rank);
  assert.ok(Array.isArray(h));
});

import { letterSwap, makeChoices, bigrams } from "../public/spooner.js";

test("letterSwap swaps leading consonants by spelling", () => {
  assert.equal(letterSwap("hazel", "nut"), "nazel hut");
  assert.equal(letterSwap("apple", "nut"), null);
});

test("makeChoices: four distinct choices including the answer", () => {
  const hit = { kind: "compound", from: "hazelnut", parts: ["hazel", "nut"], to: "nasal hut" };
  for (const pool of [[], ["dot hog", "nasal hut"]]) {
    const c = makeChoices(hit, pool, () => 0.3);
    assert.equal(c.length, 4);
    assert.equal(new Set(c).size, 4);
    assert.ok(c.includes("nasal hut"));
  }
});

test("bigrams: adjacency only within a run of words", () => {
  const b = bigrams("I saw a nasal hut. nice #tag now http://x.y/z ok");
  assert.ok(b.has("nasal hut"));
  assert.ok(!b.has("hut nice"));
  assert.ok(!b.has("nice now"));
});
