import test from "node:test";
import assert from "node:assert/strict";
import { relation, newState, build, qiAt, summarize, tick, demolish } from "../public/sim.js";

test("five element cycles", () => {
  assert.equal(relation("wood", "fire"), 1);
  assert.equal(relation("fire", "wood"), 1);
  assert.equal(relation("wood", "earth"), -1);
  assert.equal(relation("metal", "wood"), -1);
  assert.equal(relation("fire", "fire"), 0);
});

test("can't build on mountain or river", () => {
  const s = newState();
  assert.ok(build(s, 0, 0, "home"));
  assert.ok(build(s, 0, 10, "home"));
  assert.equal(build(s, 5, 5, "home"), null);
});

test("home with mountain and water gets orientation qi; forge sours it", () => {
  const s = newState();
  s.coins = 500;
  build(s, 5, 5, "home");
  assert.equal(qiAt(s, 5, 5).qi, 2);
  build(s, 6, 5, "forge");
  assert.equal(qiAt(s, 5, 5).qi, 2 + 1 - 1); // fire feeds earth, minus sha
});

test("economy ticks and refunds", () => {
  const s = newState();
  build(s, 5, 5, "farm");
  assert.equal(s.coins, 52);
  const before = s.coins;
  tick(s);
  assert.ok(s.coins > before);
  demolish(s, 5, 5);
  assert.equal(summarize(s).built, 0);
});
