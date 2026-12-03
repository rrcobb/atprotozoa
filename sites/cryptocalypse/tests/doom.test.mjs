import test from "node:test";
import assert from "node:assert";
import { classify, postWeight, doomIndex, secondsToMidnight, label } from "../public/doom.js";

test("classifies cryptographic doom", () => {
  assert.ok(classify("Q-Day is closer than you think").some((h) => h.cat === "quantum"));
  assert.ok(classify("OpenSSL CVE lets attackers recover keys, another vulnerability").some((h) => h.cat === "broken"));
  assert.ok(classify("EU chat control would end end-to-end encryption").some((h) => h.cat === "politics"));
});

test("ignores coins and small talk", () => {
  assert.equal(classify("crypto is pumping, buy bitcoin").length, 0);
  assert.equal(classify("lunch was great").length, 0);
});

test("weights and clock", () => {
  assert.equal(postWeight([]), 0);
  assert.equal(postWeight([{ w: 3 }, { w: 2 }]), 4);
  assert.equal(doomIndex(10, 100), 0);
  assert.equal(secondsToMidnight(0), 600);
  assert.ok(secondsToMidnight(50) < secondsToMidnight(10));
  assert.equal(secondsToMidnight(1e6), 5);
  assert.equal(label(125), "2 min 05 s");
});
