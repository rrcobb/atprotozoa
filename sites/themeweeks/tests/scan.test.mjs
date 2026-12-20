import test from "node:test";
import assert from "node:assert";
import { findThemes, groupThemes } from "../public/lib/scan.js";

test("finds spaced and hashtag themes, merges them", () => {
  const a = findThemes("Hey everyone. It's catoid week, starting now");
  assert.deepStrictEqual(a.map((x) => x.key), ["catoidweek"]);
  const b = findThemes("#catoidweek #catoid");
  assert.deepStrictEqual(b.map((x) => x.key), ["catoidweek"]);
  assert.strictEqual(b[0].tag, true);
});

test("ignores ordinary speech", () => {
  for (const s of ["this week", "last week was long", "2 weeks off", "a week of work", "third week of >50", "next week"]) {
    assert.deepStrictEqual(findThemes(s), [], s);
  }
});

test("multi-word theme takes the nearest word", () => {
  assert.strictEqual(findThemes("chimera vocal synth week")[0].key, "synthweek");
});

test("groups by first appearance", () => {
  const g = groupThemes([
    { uri: "u2", text: "polyhedra week", at: "2026-11-17", handle: "a" },
    { uri: "u1", text: "catoid week", at: "2026-10-27", handle: "b" },
    { uri: "u3", text: "#polyhedraweek", at: "2026-11-18", handle: "b" },
  ]);
  assert.deepStrictEqual(g.map((x) => x.key), ["catoidweek", "polyhedraweek"]);
  assert.strictEqual(g[1].count, 2);
  assert.strictEqual(g[1].people.size, 2);
});
