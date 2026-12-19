import test from "node:test";
import assert from "node:assert";
import { tally, score, LABELS } from "../public/lib/scale.js";

test("all atproto posts land at 0", () => {
  const s = score(tally(["new pds up", "jetstream is neat", "my did doc"]));
  assert.equal(s.value, 0);
  assert.equal(LABELS[s.value], "pure atproto");
});
test("all ai posts land at 6", () => {
  assert.equal(score(tally(["claude wrote it", "my llm prompt", "chatgpt again"])).value, 6);
});
test("even mix lands at 3", () => {
  assert.equal(score(tally(["claude is good", "atproto is good"])).value, 3);
});
test("a repetitive post counts once", () => {
  const t = tally(["ai ai llm gpt claude prompt", "pds"]);
  assert.equal(t.ai, 1);
  assert.equal(score(t).value, 3);
});
test("no topical posts gives null", () => {
  assert.equal(score(tally(["lunch was good"])), null);
});
