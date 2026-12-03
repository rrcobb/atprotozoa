import test from "node:test";
import assert from "node:assert";
import { isTakedown, extractTargets, collectTrophies, tier } from "../public/lib/parse.js";

test("takedown detection", () => {
  assert.ok(isTakedown("We reviewed your report on @spam.example.com and the account has been taken down."));
  assert.ok(!isTakedown("We found no violation, so the account was not taken down."));
  assert.ok(!isTakedown("Thanks for your report."));
});
test("targets from text, facets, urls", () => {
  const t = extractTargets({
    text: "Your report of @Bad.Example.com (https://bsky.app/profile/other.bsky.social) was actioned. @me.bsky.social",
    facets: [{ features: [{ $type: "app.bsky.richtext.facet#mention", did: "did:plc:abcdefghijklmnopqrstuvwx" }] }],
  }, ["me.bsky.social"]);
  assert.deepEqual(t.map((x) => x.did || x.handle).sort(), ["bad.example.com", "did:plc:abcdefghijklmnopqrstuvwx", "other.bsky.social"]);
});
test("dedupe and score", () => {
  const m = (id, text) => ({ id, text, sentAt: "2026-01-0" + id });
  const { trophies } = collectTrophies([
    m(1, "@a.example.com was taken down."), m(2, "@a.example.com was taken down."),
    m(3, "@b.example.com suspended."), m(4, "no action on @c.example.com"),
  ]);
  assert.equal(trophies.length, 2);
  assert.equal(tier(0), "unblooded");
  assert.equal(tier(12), "pest control");
});
