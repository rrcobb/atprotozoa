import { test } from "node:test";
import assert from "node:assert";
import { MISSIONS, buildMission } from "../public/classic/levels.js";

for (let i = 0; i < MISSIONS.length; i++) {
  test(`mission ${i + 1} is sound`, () => {
    const m = buildMission(i), n = m.n;
    assert.equal(n % 2, 1);
    for (let k = 0; k < n; k++) {
      assert.ok(m.grid[0][k] && m.grid[n - 1][k] && m.grid[k][0] && m.grid[k][n - 1], "closed border");
    }
    assert.equal(m.grid[1][1], 0);
    assert.equal(m.grid[m.exit[1]][m.exit[0]], 3);
    assert.ok(m.dist[m.exitFloor[1]][m.exitFloor[0]] > 5, "exit reachable and far");
    for (const e of m.ents) {
      const x = Math.floor(e.x), y = Math.floor(e.y);
      assert.equal(m.grid[y][x], 0, `${e.type} on floor`);
      assert.ok(m.dist[y][x] >= 0, `${e.type} reachable`);
    }
    const c = (t) => m.ents.filter((e) => e.type === t).length;
    assert.equal(c("drone"), MISSIONS[i].drones);
    assert.equal(c("warden"), MISSIONS[i].boss);
  });
}
