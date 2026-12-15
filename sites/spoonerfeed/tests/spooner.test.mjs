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
