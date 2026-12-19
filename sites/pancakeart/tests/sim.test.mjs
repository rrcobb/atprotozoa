import test from "node:test";
import assert from "node:assert";
import { Griddle, cookRate, cookColor, N } from "../public/lib/sim.js";
import { TEMPLATES, rasterize, plan } from "../public/lib/templates.js";

const blob = (g, x, y, r = 1.2, vol = 40) => { g.deposit(x, y, r, vol); };

test("hotter pan cooks faster", () => {
  assert.ok(cookRate(200) > cookRate(175) && cookRate(175) > cookRate(150));
});

test("what hits the pan first browns darkest", () => {
  const g = new Griddle();
  blob(g, 20, 20);
  g.advance(60);
  blob(g, 60, 60);
  g.advance(60);
  assert.ok(g.under[20 * N + 20] > g.under[60 * N + 60] * 1.5);
});

test("flip mirrors left to right and puts the cooked side up", () => {
  const g = new Griddle();
  blob(g, 20, 40);
  g.advance(100);
  const cooked = g.under[40 * N + 20];
  g.flip();
  assert.ok(g.thick[40 * N + (N - 1 - 20)] > 0.03);
  assert.equal(g.thick[40 * N + 20] < 0.03, true);
  assert.ok(Math.abs(g.over[40 * N + (N - 1 - 20)] - cooked) < 1e-6);
  assert.ok(g.flipped);
});

test("a ladle pour spreads into a disc", () => {
  const g = new Griddle();
  for (let k = 0; k < 240; k++) { g.deposit(60, 60, 9, 1500 / 60, true); g.advance(1 / 60); }
  g.advance(20);
  let cells = 0;
  for (let i = 0; i < g.thick.length; i++) if (g.thick[i] > 0.03) cells++;
  const radius = Math.sqrt(cells / Math.PI);
  assert.ok(radius > 22 && radius < 45, `radius ${radius}`);
});

test("colours run pale to burnt", () => {
  const lum = (c) => c[0] + c[1] + c[2];
  assert.ok(lum(cookColor(0.1)) > lum(cookColor(0.7)) && lum(cookColor(0.7)) > lum(cookColor(1.7)));
});

test("templates rasterise and plan their stages in order", () => {
  for (const tpl of Object.values(TEMPLATES)) {
    const r = rasterize(tpl, N);
    assert.ok(r.art.some((v) => v === 1), `${tpl.name} has stage-1 art`);
    const p = plan(tpl, cookRate(175), 0.95);
    const first = p.steps.find((s) => s.label === tpl.stages[0].name);
    assert.equal(Math.round(first.at), 0);
    assert.ok(p.steps.find((s) => s.label === "base").at > 0);
  }
});
