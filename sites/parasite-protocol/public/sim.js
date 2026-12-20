// Pure game logic for parasite protocol: no DOM, so tests/sim.test.mjs can drive it under node.
// World is the x/z plane, half-extent HALF. The player's nest sits in one corner, the host's
// core in the opposite one; y is only a rendering concern.

export const HALF = 60;
// Supply cap is a design decision: the renderer is a 2D canvas that sorts and shades every
// entity each frame, and ~36 swarm units is where that stays smooth on a phone.
export const POP_CAP = 36;
// The build queue is a design decision too: a longer one stops being readable in the HUD.
export const QUEUE_MAX = 8;

export const UNITS = {
  drone:   { name: "Drone",   cost: 12, hp: 30, speed: 9,   dmg: 2, range: 2.5, cd: 1.0, r: 1.2, carryMax: 10, build: 2 },
  warrior: { name: "Warrior", cost: 25, hp: 70, speed: 8,   dmg: 7, range: 2.8, cd: 0.9, r: 1.7, build: 3.5 },
  spitter: { name: "Spitter", cost: 40, hp: 36, speed: 7.5, dmg: 6, range: 16,  cd: 1.3, r: 1.4, build: 5 },
};
export const ENEMIES = {
  neutrophil: { name: "Neutrophil", hp: 30, speed: 10, dmg: 3, range: 2.5, cd: 0.8, r: 1.3 },
  macrophage: { name: "Macrophage", hp: 90, speed: 6,  dmg: 9, range: 3,   cd: 1.2, r: 2.1 },
};

export const GOAL_BIOMASS = 300;   // phase 1: harvest this much
export const SURVIVE_SECONDS = 70; // phase 2: hold the nest this long
const ORGAN_HP = 520;

export const NEST_POS = { x: -42, z: -42 };
export const ORGAN_POS = { x: 42, z: 42 };
const LYMPH = [{ x: 20, z: 44 }, { x: 44, z: 20 }];

const statsOf = (e) => UNITS[e.kind] || ENEMIES[e.kind];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function add(g, e) {
  e.id = g.nextId++;
  e.hp = e.maxhp = e.hp;
  e.cd = 0;
  e.order = e.order || { type: "idle" };
  e.carry = 0;
  g.ents.push(e);
  return e;
}

export function createGame(li) {
  const g = {
    li, t: 0, res: 60, harvested: 0, phase: 1, phaseT: 0,
    waveN: 0, nextWave: 5, huntT: 20, nextId: 1,
    ents: [], nodes: [], fx: [], events: [], over: null,
    hpMul: 1 + 0.25 * li, dmgMul: 1 + 0.12 * li,
  };
  g.nest = add(g, { team: 0, kind: "nest", x: NEST_POS.x, z: NEST_POS.z, hp: 500, r: 6, isStatic: true, queue: [] });
  g.organ = add(g, { team: 1, kind: "organ", x: ORGAN_POS.x, z: ORGAN_POS.z, hp: ORGAN_HP * g.hpMul, r: 7, isStatic: true, invuln: true });
  g.lymph = LYMPH.map((p) => add(g, { team: 1, kind: "lymph", x: p.x, z: p.z, hp: 160 * g.hpMul, r: 4, isStatic: true, spawnT: 6 }));
  // Nutrient clusters: a rich ring near the nest, a couple of contested ones mid-map.
  const spots = [[-30, -44], [-44, -30], [-32, -32], [-52, -48], [-48, -52], [-20, -52], [-52, -20], [-10, -10], [10, -20], [-20, 10]];
  spots.forEach(([x, z], i) => g.nodes.push({ id: 1000 + i, x, z, amt: 180, r: 2.6 }));
  for (let i = 0; i < 3; i++) spawnUnit(g, "drone");
  return g;
}

export function popCount(g) {
  return g.ents.filter((e) => e.team === 0 && !e.isStatic).length + g.nest.queue.length;
}

function spawnUnit(g, kind) {
  const S = UNITS[kind];
  const a = Math.PI / 4 + (g.nextId % 7) * 0.35;
  const u = add(g, {
    team: 0, kind, hp: S.hp, r: S.r,
    x: g.nest.x + Math.cos(a) * (g.nest.r + 2.5), z: g.nest.z + Math.sin(a) * (g.nest.r + 2.5),
  });
  if (kind === "drone") u.order = { type: "harvest", node: nearestNode(g, u)?.id, back: false };
  return u;
}

function spawnEnemy(g, kind, x, z, mode) {
  const S = ENEMIES[kind];
  return add(g, {
    team: 1, kind, mode, hp: S.hp * g.hpMul, r: S.r,
    x: x + (Math.random() - 0.5) * 6, z: z + (Math.random() - 0.5) * 6, homeX: x, homeZ: z,
  });
}

export function train(g, kind) {
  const S = UNITS[kind];
  if (g.over || !S) return "no";
  if (g.res < S.cost) return "biomass";
  if (popCount(g) >= POP_CAP) return "pop";
  if (g.nest.queue.length >= QUEUE_MAX) return "queue";
  g.res -= S.cost;
  g.nest.queue.push({ kind, left: S.build });
  return "ok";
}

function nearestNode(g, from) {
  let best = null, bd = Infinity;
  for (const n of g.nodes) {
    if (n.amt <= 0) continue;
    const d = dist(from, n);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

export function byId(g, id) { return g.ents.find((e) => e.id === id && e.hp > 0); }

// Orders: { type: "move", x, z } | { type: "attack", target } | { type: "harvest", node }
export function order(g, ids, o) {
  for (const id of ids) {
    const u = g.ents.find((e) => e.id === id && e.team === 0 && !e.isStatic && e.hp > 0);
    if (!u) continue;
    if (o.type === "harvest" && u.kind !== "drone") u.order = { type: "move", x: o.x, z: o.z };
    else if (o.type === "harvest") u.order = { type: "harvest", node: o.node, back: u.carry >= UNITS.drone.carryMax };
    else u.order = { ...o };
  }
}

function moveToward(u, x, z, speed, dt, stop) {
  const dx = x - u.x, dz = z - u.z, d = Math.hypot(dx, dz);
  if (d <= stop) return true;
  const s = Math.min(speed * dt, d - stop);
  u.x += (dx / d) * s; u.z += (dz / d) * s;
  u.face = Math.atan2(dz, dx);
  return d - s <= stop;
}

function damage(g, from, tg, amount) {
  if (tg.invuln) return;
  tg.hp -= amount * (from.team === 1 ? g.dmgMul : 1);
}

function engage(g, u, tg, S, dt) {
  const d = dist(u, tg) - tg.r;
  if (d <= S.range) {
    u.face = Math.atan2(tg.z - u.z, tg.x - u.x);
    if (u.cd <= 0) {
      u.cd = S.cd;
      damage(g, u, tg, S.dmg);
      if (S.range > 5) g.fx.push({ x: u.x, z: u.z, tx: tg.x, tz: tg.z, t: 0, life: 0.25, team: u.team });
      u.hitT = 0.15;
    }
  } else moveToward(u, tg.x, tg.z, S.speed, dt, tg.r + S.range * 0.8);
}

function nearestFoe(g, u, range, includeStatic) {
  let best = null, bd = range;
  for (const e of g.ents) {
    if (e.team === u.team || e.hp <= 0) continue;
    if (e.isStatic && !includeStatic) continue;
    const d = dist(u, e) - e.r;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function harvest(g, u, S, dt) {
  const o = u.order;
  if (u.carry >= S.carryMax) o.back = true;
  if (o.back) {
    if (dist(u, g.nest) <= g.nest.r + 1.8) {
      g.res += u.carry; g.harvested += u.carry; u.carry = 0; o.back = false;
    } else moveToward(u, g.nest.x, g.nest.z, S.speed, dt, g.nest.r + 1);
    return;
  }
  let n = g.nodes.find((x) => x.id === o.node && x.amt > 0);
  if (!n) {
    n = nearestNode(g, u);
    if (!n) { if (u.carry > 0) o.back = true; else u.order = { type: "idle" }; return; }
    o.node = n.id;
  }
  if (dist(u, n) <= n.r + 1.5) {
    const take = Math.min(dt * 3, n.amt, S.carryMax - u.carry);
    n.amt -= take; u.carry += take;
  } else moveToward(u, n.x, n.z, S.speed, dt, n.r + 1);
}

function updatePlayerUnit(g, u, dt) {
  const S = UNITS[u.kind], o = u.order;
  if (o.type === "harvest") return harvest(g, u, S, dt);
  if (o.type === "move") {
    if (moveToward(u, o.x, o.z, S.speed, dt, 0.4)) u.order = { type: "idle" };
    return;
  }
  if (o.type === "attack") {
    const tg = byId(g, o.target);
    if (tg && !(tg.invuln && tg.isStatic)) return engage(g, u, tg, S, dt);
    u.order = { type: "idle" };
  }
  // idle: drones only fight what is practically on them, the rest pick fights at a distance.
  const foe = nearestFoe(g, u, u.kind === "drone" ? 6 : 16, false);
  if (foe) engage(g, u, foe, S, dt);
}

function updateEnemy(g, u, dt) {
  const S = ENEMIES[u.kind];
  const hunt = u.mode === "hunt";
  let tg = nearestFoe(g, u, 18, hunt);
  // Guards only chase while the fight stays near home; hunters head for the nest.
  if (tg && !hunt && Math.hypot(tg.x - u.homeX, tg.z - u.homeZ) > 30) tg = null;
  if (!tg && hunt) tg = g.nest;
  if (tg) engage(g, u, tg, S, dt);
  else if (Math.hypot(u.x - u.homeX, u.z - u.homeZ) > 3) moveToward(u, u.homeX, u.homeZ, S.speed, dt, 1);
}

function wave(g, size) {
  const src = g.lymph.filter((l) => l.hp > 0);
  const from = src.length ? src : [g.organ];
  for (let i = 0; i < size; i++) {
    const p = from[i % from.length];
    spawnEnemy(g, (i % 3 === 2 || g.waveN > 4 && i % 2) ? "macrophage" : "neutrophil", p.x, p.z, "hunt");
  }
  g.waveN++;
}

function advance(g, to) {
  g.events.push({ type: "phase", from: g.phase, to });
  g.phase = to; g.phaseT = 0;
  if (to === 3) g.organ.invuln = false;
}

export function step(g, dt) {
  if (g.over) return;
  dt = Math.min(dt, 0.05);
  g.t += dt; g.phaseT += dt;

  // Phase progression.
  if (g.phase === 1 && g.harvested >= GOAL_BIOMASS) advance(g, 2);
  else if (g.phase === 2 && g.phaseT >= SURVIVE_SECONDS) advance(g, 3);

  // Immune response: waves in phase 2, guards respawning and the odd raid in phase 3.
  if (g.phase === 2 && g.phaseT >= g.nextWave) {
    g.nextWave += 13;
    wave(g, 2 + g.waveN + g.li);
  }
  if (g.phase >= 2) {
    for (const l of g.lymph) {
      if (l.hp <= 0) continue;
      l.spawnT -= dt;
      if (l.spawnT <= 0) {
        l.spawnT = 10;
        const guards = g.ents.filter((e) => e.team === 1 && e.mode === "guard" && e.homeX === l.x && e.hp > 0).length;
        if (guards < 4 + (g.phase === 3 ? 3 : 0)) spawnEnemy(g, guards % 2 ? "macrophage" : "neutrophil", l.x, l.z, "guard");
      }
    }
  }
  if (g.phase === 3) {
    g.huntT -= dt;
    if (g.huntT <= 0) { g.huntT = 28; wave(g, 3 + Math.floor(g.li / 2)); }
  }

  // Training.
  // The nest builds two things at once (the first two queue slots).
  for (const q of g.nest.queue.slice(0, 2)) q.left -= dt;
  while (g.nest.queue.slice(0, 2).some((q) => q.left <= 0)) {
    const i = g.nest.queue.slice(0, 2).findIndex((q) => q.left <= 0);
    spawnUnit(g, g.nest.queue.splice(i, 1)[0].kind);
  }

  for (const e of g.ents) {
    e.cd = Math.max(0, e.cd - dt);
    if (e.hitT) e.hitT = Math.max(0, e.hitT - dt);
    if (e.isStatic || e.hp <= 0) continue;
    if (e.team === 0) updatePlayerUnit(g, e, dt);
    else updateEnemy(g, e, dt);
  }

  // Soft separation so the swarm doesn't collapse into one pixel.
  const mob = g.ents.filter((e) => !e.isStatic && e.hp > 0);
  for (let i = 0; i < mob.length; i++) {
    for (let j = i + 1; j < mob.length; j++) {
      const a = mob[i], b = mob[j];
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
      if (d > 0 && d < m) {
        const push = (m - d) * 0.5 * Math.min(1, dt * 12);
        a.x -= (dx / d) * push; a.z -= (dz / d) * push;
        b.x += (dx / d) * push; b.z += (dz / d) * push;
      }
    }
  }
  for (const e of mob) {
    e.x = Math.max(-HALF, Math.min(HALF, e.x));
    e.z = Math.max(-HALF, Math.min(HALF, e.z));
  }

  for (const f of g.fx) f.t += dt;
  g.fx = g.fx.filter((f) => f.t < f.life);
  g.ents = g.ents.filter((e) => e.hp > 0);

  if (g.nest.hp <= 0) g.over = "lose";
  else if (g.organ.hp <= 0) g.over = "win";
  else if (!g.ents.some((e) => e.team === 0 && e.kind === "drone") && g.res < UNITS.drone.cost && g.nest.queue.length === 0) g.over = "lose";
}
