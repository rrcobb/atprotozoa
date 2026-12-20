// Pure match logic for the icewar battle royale: weapons, the shrinking zone,
// hit tests and the bot brain. No DOM, no WebGL, so tests/logic.test.mjs can
// run it under node. Positions are local metres in the terrain frame
// (x east, z south, y up) used by the vendored Europa Atlas renderer.

export const rad = Math.PI / 180;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(v, b));

// mulberry32: tiny seeded rng so a match (loot, zone, bot spawns) is repeatable.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// dmg is per pellet; rate is shots per second; spread is degrees of cone.
export const WEAPONS = {
  pistol: { name: "Cell Pistol", dmg: 22, rate: 3.6, mag: 12, reload: 1.3, spread: 1.1, range: 140, pellets: 1, auto: false, zoom: 52, kick: 1.6, snd: 520, want: 28 },
  rifle: { name: "Rift Rifle", dmg: 21, rate: 8.5, mag: 30, reload: 2.1, spread: 0.9, range: 320, pellets: 1, auto: true, zoom: 46, kick: 0.9, snd: 300, want: 60 },
  shotgun: { name: "Breacher", dmg: 11, rate: 1.1, mag: 6, reload: 2.7, spread: 4.6, range: 60, pellets: 9, auto: false, zoom: 55, kick: 4.5, snd: 180, want: 14 },
  sniper: { name: "Clipper DMR", dmg: 88, rate: 0.9, mag: 5, reload: 3.0, spread: 0.12, range: 1100, pellets: 1, auto: false, zoom: 16, kick: 4.0, snd: 220, want: 170 },
};
export const WEAPON_IDS = Object.keys(WEAPONS);

export const GRAVITY = 1.315; // Europa surface gravity, m/s^2
export const EYE = 1.8;

// ---- the zone --------------------------------------------------------------
// Each phase waits, then the circle shrinks to the next one. The next circle
// always lies inside the current one, as in the games this is named after.
const PHASES = [
  { wait: 105, shrink: 70, r: 1050, dps: 1 },
  { wait: 60, shrink: 55, r: 650, dps: 2 },
  { wait: 45, shrink: 45, r: 360, dps: 4 },
  { wait: 35, shrink: 35, r: 170, dps: 7 },
  { wait: 25, shrink: 28, r: 60, dps: 11 },
  { wait: 18, shrink: 22, r: 8, dps: 16 },
];

export function makeZonePlan(seed, cx, cz, r0) {
  const r = rng(seed ^ 0x2f0e);
  const plan = [{ cx, cz, r: r0, wait: 0, shrink: 0, dps: 0.5 }];
  for (const p of PHASES) {
    const prev = plan[plan.length - 1];
    const room = Math.max(0, prev.r - p.r);
    const a = r() * Math.PI * 2,
      d = Math.sqrt(r()) * room * 0.92;
    plan.push({ ...p, cx: prev.cx + Math.cos(a) * d, cz: prev.cz + Math.sin(a) * d });
  }
  return plan;
}

export function zoneAt(plan, t) {
  let start = 0;
  for (let i = 1; i < plan.length; i++) {
    const prev = plan[i - 1],
      p = plan[i];
    if (t < start + p.wait)
      return { cx: prev.cx, cz: prev.cz, r: prev.r, shrinking: false, phase: i, until: start + p.wait - t, next: p, dps: prev.dps };
    start += p.wait;
    if (t < start + p.shrink) {
      const u = (t - start) / p.shrink;
      return {
        cx: prev.cx + (p.cx - prev.cx) * u,
        cz: prev.cz + (p.cz - prev.cz) * u,
        r: prev.r + (p.r - prev.r) * u,
        shrinking: true, phase: i, until: start + p.shrink - t, next: p, dps: p.dps,
      };
    }
    start += p.shrink;
  }
  const last = plan[plan.length - 1];
  return { cx: last.cx, cz: last.cz, r: last.r, shrinking: false, phase: plan.length, until: Infinity, next: last, dps: last.dps };
}

export const inZone = (z, x, zz, margin = 0) => Math.hypot(x - z.cx, zz - z.cz) <= z.r - margin;

// ---- damage and hits -------------------------------------------------------
// Armor soaks 60% of each hit until it is used up.
export function applyDamage(u, dmg) {
  const soak = Math.min(u.armor, dmg * 0.6);
  u.armor -= soak;
  u.hp -= dmg - soak;
  if (u.hp <= 0) {
    u.hp = 0;
    u.alive = false;
  }
}

// Closest approach of a ray to a standing figure (a vertical segment from the
// ground to head height). Returns the distance along the ray and whether it
// struck the head, or null for a miss.
export function rayVsBot(ox, oy, oz, dx, dy, dz, bx, by, bz, maxT = Infinity) {
  const len = Math.hypot(dx, dy, dz);
  dx /= len; dy /= len; dz /= len;
  const HEIGHT = 1.75, RADIUS = 0.42;
  // segment P(s) = (bx, by + s, bz), s in [0, HEIGHT]; ray Q(t) = o + t d
  const wx = ox - bx, wy = oy - by, wz = oz - bz;
  const dw = dx * wx + dy * wy + dz * wz;
  const den = 1 - dy * dy;
  let s = den < 1e-9 ? 0 : (wy - dy * dw) / den;
  s = clamp(s, 0, HEIGHT);
  // with s fixed, the nearest ray point is the projection of P(s) onto the ray
  const t = dx * (bx - ox) + dy * (by + s - oy) + dz * (bz - oz);
  if (t < 0 || t > maxT) return null;
  const qx = ox + dx * t, qy = oy + dy * t, qz = oz + dz * t;
  if (Math.hypot(qx - bx, qy - (by + s), qz - bz) > RADIUS) return null;
  return { t, head: clamp(qy - by, 0, HEIGHT) > 1.42 };
}

// Walk a ray over the terrain: is the straight line between two eyes clear?
export function hasLOS(ground, x0, z0, y0, x1, z1, y1) {
  const d = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.ceil(d / Math.max(2.5, d * 0.03)));
  for (let i = 1; i < n; i++) {
    const u = i / n;
    if (ground(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u) > y0 + (y1 - y0) * u - 0.25) return false;
  }
  return true;
}

// First terrain hit along a ray, as a distance, or maxT if it is clear.
export function terrainHit(ground, ox, oy, oz, dx, dy, dz, maxT) {
  for (let t = 1; t < maxT; t += Math.max(0.8, t * 0.02)) {
    if (ground(ox + dx * t, oz + dz * t) >= oy + dy * t) return t;
  }
  return maxT;
}

// ---- bots ------------------------------------------------------------------
export const BOT_NAMES = [
  "WarForever", "ScienceForever", "Trench7", "Clipper_9", "Conamara_Kid", "Thera_Thug", "Lolt64", "Hatch_Opener",
  "Brine_Baron", "Linea_Lurker", "Tyre_Twin", "Ice_Warden", "Cell_Count", "Jovian_Joe", "Agenor_Ant", "Pwyll_Pilot",
  "Ocean_Under", "Frost_Fang", "Tidal_Heat", "Rift_Rat",
];

export const DIFFICULTY = {
  recruit: { acc: 0.55, react: 1.1, hp: 90, label: "recruit" },
  veteran: { acc: 0.95, react: 0.7, hp: 100, label: "veteran" },
  warden: { acc: 1.4, react: 0.4, hp: 110, label: "warden" },
};

export function makeBot(i, rand, x, z, diff) {
  const wid = rand() < 0.12 ? "sniper" : rand() < 0.3 ? "shotgun" : rand() < 0.45 ? "pistol" : "rifle";
  return {
    id: i, name: BOT_NAMES[i % BOT_NAMES.length], isBot: true,
    x, z, hp: diff.hp, armor: rand() < 0.5 ? 30 + Math.floor(rand() * 50) : 0, alive: true,
    weapon: wid, kills: 0, landT: 22 + rand() * 14, heading: rand() * 360, speed: 0,
    target: null, think: rand(), cool: 0, aim: 0, burst: 0, rest: 0, goal: null, strafe: rand() < 0.5 ? 1 : -1,
    strafeT: 1 + rand() * 2, gy: 0, moving: false, flash: 0, step: rand() * 6,
  };
}

// One tick for one bot. ctx = { t, zone, units (player + bots), ground(x,z),
// rand, diff, shoot(shooter, target, hit, dmg, dist) }.
export function stepBot(b, ctx, dt) {
  if (!b.alive || ctx.t < b.landT) return;
  const { zone, ground, rand, diff } = ctx;
  b.cool -= dt; b.think -= dt; b.strafeT -= dt; b.rest -= dt; b.flash -= dt;
  b.gy = ground(b.x, b.z);
  const w = WEAPONS[b.weapon];

  if (b.think <= 0) {
    b.think = 0.35 + rand() * 0.3;
    let best = null, bd = Infinity;
    for (const u of ctx.units) {
      if (u === b || !u.alive || (u.isBot && ctx.t < u.landT) || (u.isPlayer && !u.landed)) continue;
      const d = Math.hypot(u.x - b.x, u.z - b.z);
      if (d < bd && d < Math.min(260, w.range * 1.1) && hasLOS(ground, b.x, b.z, b.gy + 1.6, u.x, u.z, (u.gy ?? ground(u.x, u.z)) + 1.6)) {
        best = u; bd = d;
      }
    }
    if (best !== b.target) b.aim = 0;
    b.target = best;
    // The goal is the zone we will be inside soon: the next circle once a
    // shrink is near, otherwise the current one.
    const soon = zone.shrinking || zone.until < 30 ? zone.next : zone;
    const tr = soon === zone ? zone.r : soon.r;
    const tcx = soon.cx, tcz = soon.cz;
    const outside = Math.hypot(b.x - tcx, b.z - tcz) > tr * 0.82;
    if (outside) b.goal = { x: tcx + (rand() - 0.5) * tr * 0.5, z: tcz + (rand() - 0.5) * tr * 0.5, run: true };
    else if (!b.goal || Math.hypot(b.goal.x - b.x, b.goal.z - b.z) < 6 || rand() < 0.08) {
      const a = rand() * 6.283, d = Math.sqrt(rand()) * tr * 0.8;
      b.goal = { x: tcx + Math.cos(a) * d, z: tcz + Math.sin(a) * d, run: false };
    }
  }

  let mx = 0, mz = 0, spd = 0;
  const tg = b.target && b.target.alive ? b.target : null;
  if (tg) {
    const dx = tg.x - b.x, dz = tg.z - b.z, d = Math.hypot(dx, dz) || 1;
    b.heading = (Math.atan2(dx, -dz) / rad + 360) % 360;
    const want = w.want;
    if (b.strafeT <= 0) { b.strafe = -b.strafe; b.strafeT = 0.8 + rand() * 2; }
    if (d > want * 1.25) { mx = dx / d; mz = dz / d; spd = 4.6; }
    else if (d < want * 0.5) { mx = -dx / d; mz = -dz / d; spd = 3.2; }
    else { mx = (-dz / d) * b.strafe; mz = (dx / d) * b.strafe; spd = 2.6; }
  } else if (b.goal) {
    const dx = b.goal.x - b.x, dz = b.goal.z - b.z, d = Math.hypot(dx, dz) || 1;
    mx = dx / d; mz = dz / d; spd = b.goal.run ? 6.4 : 3.6;
    b.heading = (Math.atan2(dx, -dz) / rad + 360) % 360;
  }
  b.moving = spd > 0;
  if (spd) {
    const nx = b.x + mx * spd * dt, nz = b.z + mz * spd * dt;
    const ng = ground(nx, nz);
    // Slopes steeper than ~50 degrees stop a walker.
    if (ng - b.gy < spd * dt * 1.2 + 0.05) { b.x = nx; b.z = nz; b.gy = ng; b.step += spd * dt; }
    else b.strafe = -b.strafe;
  }

  if (tg) {
    const d = Math.hypot(tg.x - b.x, tg.z - b.z);
    b.aim += dt;
    if (b.aim >= diff.react && b.cool <= 0 && b.rest <= 0 && d <= w.range) {
      b.cool = 1 / w.rate * (0.9 + rand() * 0.4);
      const still = tg.moving ? 0.7 : 1;
      const chance = clamp((1 - d / w.range) * 0.85 + 0.05, 0.03, 0.8) * diff.acc * still;
      const hit = rand() < chance;
      const dmg = w.pellets > 1 ? w.dmg * Math.ceil(w.pellets * clamp(1 - d / w.range, 0.2, 0.7)) : w.dmg;
      b.flash = 0.08;
      ctx.shoot(b, tg, hit, dmg, d);
      b.burst++;
      if (!w.auto || b.burst > 4 + rand() * 5) { b.burst = 0; b.rest = w.auto ? 0.7 + rand() : 0.15 + rand() * 0.5; }
    }
  } else b.aim = 0;
}

// ---- grenades and supply drops ---------------------------------------------
export const NADE = { fuse: 2.4, radius: 11, dmg: 85, speed: 17 };

// Blast damage falls off linearly from the centre to the radius.
export function blastDamage(dist, radius = NADE.radius, max = NADE.dmg) {
  if (dist >= radius) return 0;
  return Math.round(max * (1 - dist / radius));
}

// Where and when each supply drop lands: a spot inside the circle that will be
// current when it touches down, so the loot is always worth walking to.
export const DROP_CALLS = [70, 190, 310]; // seconds into the match the plane calls it
export const DROP_FALL = 32; // seconds under canopy
export function planDrops(plan, rand, zoneAtFn) {
  return DROP_CALLS.map((call) => {
    const z = zoneAtFn(plan, call + DROP_FALL);
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * z.r * 0.7;
    return { call, land: call + DROP_FALL, x: z.cx + Math.cos(a) * d, z: z.cz + Math.sin(a) * d };
  });
}

// Career stats kept in localStorage; pure so the merge can be tested.
export function addToStats(prev, { won, placement, kills }) {
  const s = { games: 0, wins: 0, kills: 0, best: 16, ...(prev || {}) };
  s.games++; s.kills += kills;
  if (won) s.wins++;
  s.best = Math.min(s.best, placement);
  return s;
}
