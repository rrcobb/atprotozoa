import { test } from "node:test";
import assert from "node:assert";
import * as K from "../public/lib/ks-crypto.js";

async function setup() {
  const a = await K.newIdentity("alice"), b = await K.newIdentity("bob");
  const aInfo = K.parseKeyCode("https://x/#add=" + K.keyCode(a));
  const bInfo = K.parseKeyCode(K.keyCode(b));
  const cb = K.newContact(bInfo, await K.pair(a, bInfo.pub)); // alice's view of bob
  const ca = K.newContact(aInfo, await K.pair(b, aInfo.pub)); // bob's view of alice
  return { a, b, cb, ca };
}

test("round trip, both directions, same safety number", async () => {
  const { a, b, cb, ca } = await setup();
  assert.equal(cb.safety, ca.safety);
  assert.equal(ca.name, "alice");
  const m1 = await K.encrypt(a, cb, "hello ✨");
  assert.equal(await K.decrypt(b, ca, K.parseMessage(m1)), "hello ✨");
  const m2 = await K.encrypt(b, ca, "hi back");
  assert.equal(await K.decrypt(a, cb, K.parseMessage(m2)), "hi back");
  const found = await K.findSender({ x: ca }, K.parseMessage(m1));
  assert.equal(found.id, "x");
});

test("out of order works, replay and tamper fail without burning state", async () => {
  const { a, b, cb, ca } = await setup();
  const ms = [];
  for (const t of ["one", "two", "three"]) ms.push(await K.encrypt(a, cb, t));
  assert.equal(await K.decrypt(b, ca, K.parseMessage(ms[2])), "three");
  assert.equal(await K.decrypt(b, ca, K.parseMessage(ms[0])), "one");
  await assert.rejects(K.decrypt(b, ca, K.parseMessage(ms[0])), /already read/);
  const bad = K.parseMessage(ms[1]); bad.ct[0] ^= 1;
  await assert.rejects(K.decrypt(b, ca, bad), /authenticate/);
  assert.equal(await K.decrypt(b, ca, K.parseMessage(ms[1])), "two");
});

test("a third party can't read it", async () => {
  const { a, cb } = await setup();
  const eve = await K.newIdentity("eve");
  const m = K.parseMessage(await K.encrypt(a, cb, "secret"));
  await assert.rejects(K.decrypt(eve, cb, m), /someone else/);
});
