import test from "node:test";
import assert from "node:assert/strict";
import { buildModel, norvidity, passages, normalize, calibrate } from "../public/lib/model.js";

const A = ["the heuristic is the claim, and the claim is a heuristic", "claim or heuristic? both. neither. depends on the day",
  "quote tweeting a heuristic as a claim is a grounding issue", "grounding issue again, the heuristic was never a claim",
  "every claim is a heuristic if you squint at the grounding"];
const corpus = [];
for (let i = 0; i < 60; i++) corpus.push(A[i % 5] + (i % 3 ? " lol" : "") + " " + i);

test("normalize strips urls and mentions", () => {
  assert.equal(normalize("Hi @a.b.c see https://x.y/z"), "hi @ see url");
});

test("in-style text beats unrelated text", () => {
  const m = buildModel(corpus);
  const a = norvidity(m, "the heuristic is a claim and the grounding issue persists");
  const b = norvidity(m, "Quarterly revenue exceeded analyst expectations across all regions.");
  assert.ok(a > b, `${a} should beat ${b}`);
  assert.ok(a >= 0 && a <= 100 && b >= 0 && b <= 100);
});

test("calibration is monotone", () => {
  const m = buildModel(corpus);
  assert.ok(calibrate(m, -1) === 0);
  assert.ok(calibrate(m, 2) === 100);
});

test("too few posts throws", () => {
  assert.throws(() => buildModel(["short"]));
});

test("passages merges short fragments", () => {
  const p = passages("This is a fairly long first sentence. Ok. Another long sentence appears here!");
  assert.ok(p.length <= 2);
});
