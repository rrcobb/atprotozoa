import { test } from "node:test";
import assert from "node:assert";
import { makeZonePlan, zoneAt, inZone, rayVsBot, applyDamage, hasLOS, rng, makeBot, stepBot, DIFFICULTY, WEAPONS } from "../public/logic.mjs";

test("zone shrinks monotonically and each circle sits inside the last", () => {
  const plan = makeZonePlan(7, 100, -50, 1750);
  for (let i = 1; i < plan.length; i++) {
    const d = Math.hypot(plan[i].cx - plan[i - 1].cx, plan[i].cz - plan[i - 1].cz);
    assert.ok(d + plan[i].r <= plan[i - 1].r + 1e-6, `phase ${i} escapes phase ${i - 1}`);
  }
  let last = Infinity;
  for (let t = 0; t < 700; t += 5) {
    const z = zoneAt(plan, t);
    assert.ok(z.r <= last + 1e-9);
    last = z.r;
  }
  assert.equal(zoneAt(plan, 0).r, 1750);
  assert.ok(zoneAt(plan, 9999).r < 10);
  assert.ok(inZone(zoneAt(plan, 0), 100, -50));
});

test("ray hits a standing figure, head vs body, and misses off to the side", () => {
  const body = rayVsBot(0, 1.0, 0, 0, 0, -1, 0, 0, -20);
  assert.ok(body && !body.head);
  assert.ok(Math.abs(body.t - 20) < 1e-6);
  const head = rayVsBot(0, 1.6, 0, 0, 0, -1, 0, 0, -20);
  assert.ok(head && head.head);
  assert.equal(rayVsBot(3, 1.0, 0, 0, 0, -1, 0, 0, -20), null);
  assert.equal(rayVsBot(0, 1.0, 0, 0, 0, 1, 0, 0, -20), null, "behind the shooter");
  assert.equal(rayVsBot(0, 1.0, 0, 0, 0, -1, 0, 0, -20, 10), null, "beyond maxT");
  // shooting down at a figure from a height
  assert.ok(rayVsBot(0, 40, 0, 0, -0.9, -0.1, 0, 0, -4));
});

test("armor soaks 60% then hp takes the rest, and zero hp kills", () => {
  const u = { hp: 100, armor: 50, alive: true };
  applyDamage(u, 30);
  assert.equal(u.armor, 32);
  assert.equal(u.hp, 88);
  applyDamage(u, 500);
  assert.equal(u.hp, 0);
  assert.equal(u.alive, false);
});

test("line of sight is blocked by a ridge", () => {
  const flat = () => 0, ridge = (x) => (Math.abs(x - 50) < 5 ? 20 : 0);
  assert.ok(hasLOS(flat, 0, 0, 1.6, 100, 0, 1.6));
  assert.ok(!hasLOS(ridge, 0, 0, 1.6, 100, 0, 1.6));
});

test("two bots in the open fight and one dies; the zone herds a stray bot inside", () => {
  const rand = rng(3), diff = DIFFICULTY.warden, ground = () => 0;
  const plan = makeZonePlan(3, 0, 0, 400);
  const a = makeBot(0, rand, -20, 0, diff), b = makeBot(1, rand, 20, 0, diff);
  a.weapon = b.weapon = "rifle"; a.landT = b.landT = 0; a.hp = b.hp = 100; a.armor = b.armor = 0;
  const units = [a, b];
  const ctx = { t: 0, zone: zoneAt(plan, 0), units, ground, rand, diff, shoot(s, t, hit, dmg) { if (hit) applyDamage(t, dmg); } };
  for (let i = 0; i < 60 * 40 && a.alive && b.alive; i++) { ctx.t = i / 60; stepBot(a, ctx, 1 / 60); stepBot(b, ctx, 1 / 60); }
  assert.ok(!(a.alive && b.alive), "somebody should have lost");

  const c = makeBot(2, rand, 380, 0, diff); c.landT = 0;
  const ctx2 = { ...ctx, units: [c], zone: { cx: 0, cz: 0, r: 100, shrinking: false, until: 50, next: { cx: 0, cz: 0, r: 100 } } };
  for (let i = 0; i < 60 * 60; i++) { ctx2.t = i / 60; stepBot(c, ctx2, 1 / 60); }
  assert.ok(Math.hypot(c.x, c.z) < 100, "bot should have walked into the circle, at " + Math.hypot(c.x, c.z));
});

test("every weapon has sane numbers", () => {
  for (const [id, w] of Object.entries(WEAPONS)) {
    assert.ok(w.dmg > 0 && w.rate > 0 && w.mag > 0 && w.range > 0 && w.pellets >= 1, id);
  }
});

import { blastDamage, NADE, planDrops, DROP_CALLS, addToStats } from "../public/logic.mjs";

test("blast damage falls off with distance and stops at the radius", () => {
  assert.equal(blastDamage(0), NADE.dmg);
  assert.ok(blastDamage(NADE.radius / 2) < NADE.dmg && blastDamage(NADE.radius / 2) > 0);
  assert.equal(blastDamage(NADE.radius), 0);
  assert.equal(blastDamage(500), 0);
});

test("supply drops land inside the circle that is current at touchdown", () => {
  const plan = makeZonePlan(3, 0, 0, 1750);
  const drops = planDrops(plan, rng(3), zoneAt);
  assert.equal(drops.length, DROP_CALLS.length);
  for (const d of drops) assert.ok(inZone(zoneAt(plan, d.land), d.x, d.z), "drop outside its zone");
});

test("stats accumulate and keep the best placement", () => {
  let s = addToStats(null, { won: false, placement: 9, kills: 2 });
  s = addToStats(s, { won: true, placement: 1, kills: 5 });
  s = addToStats(s, { won: false, placement: 4, kills: 0 });
  assert.deepEqual(s, { games: 3, wins: 1, kills: 7, best: 1 });
});
