import test from "node:test";
import assert from "node:assert";
import { createGame, step, train, order, popCount, POP_CAP } from "../public/sim.js";

// A plain-play bot: drones early, then warriors and spitters; hold at the nest until phase 3, then push the core.
function play(li, maxT = 900) {
  const g = createGame(li);
  let n = 0;
  while (!g.over && g.t < maxT) {
    step(g, 0.05);
    if (++n % 10) continue;
    const drones = g.ents.filter((e) => e.team === 0 && e.kind === "drone").length;
    if (drones < 6) train(g, "drone");
    else train(g, g.ents.filter((e) => e.kind === "warrior").length > g.ents.filter((e) => e.kind === "spitter").length * 1.5 ? "spitter" : "warrior");
    if (g.phase === 3 && n % 40 === 0) {
      const army = g.ents.filter((e) => e.team === 0 && (e.kind === "warrior" || e.kind === "spitter")).map((e) => e.id);
      if (army.length >= 14) order(g, army, { type: "attack", target: g.organ.id });
    }
  }
  return g;
}

test("starts with three harvesting drones and a nest", () => {
  const g = createGame(0);
  assert.equal(g.ents.filter((e) => e.kind === "drone").length, 3);
  assert.equal(g.nest.hp, 500);
  assert.ok(g.organ.invuln);
});

test("training spends biomass and respects the supply cap", () => {
  const g = createGame(0);
  assert.equal(train(g, "warrior"), "ok");
  assert.equal(g.res, 35);
  g.res = 99999;
  let last;
  for (let i = 0; i < 100; i++) last = train(g, "drone");
  assert.ok(last === "queue" || last === "pop");
  assert.ok(popCount(g) <= POP_CAP);
});

test("drones harvest and phase 1 hands over to phase 2", () => {
  const g = createGame(0);
  for (let i = 0; i < 20 * 120 && g.phase === 1; i++) step(g, 0.05);
  assert.equal(g.phase, 2);
});

test("a plain-play bot clears the first level", () => {
  assert.equal(play(0).over, "win");
});

test("an unattended nest falls", () => {
  const g = createGame(0);
  for (let i = 0; i < 20 * 400 && !g.over; i++) step(g, 0.05);
  assert.equal(g.over, "lose");
});
