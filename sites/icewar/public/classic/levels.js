// Campaign missions. Each mission is a seeded maze + rooms, so the campaign is
// the same for everyone and nothing needs to be shipped as map data.
// Tiles: 0 floor, 1 ice wall, 2 linea (brown ridge) wall, 3 exit hatch.

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// size must be odd (maze cells sit on odd coordinates)
// lat/lon (degrees N, degrees W) are approximate IAU positions, used by the atlas.
// par is the target time in seconds for an S rank.
export const MISSIONS = [
  { name: "Conamara Landing", place: "Conamara Chaos", lat: 9, lon: 274, seed: 11, size: 21, drones: 4, crawlers: 3, boss: 0, medkits: 3, ammo: 4, armor: 1, par: 90,
    brief: "Your lander touched down in the broken ice rafts of Conamara Chaos. Hoarfrost drones are already scanning the blocks. Find the hatch and get under the shell." },
  { name: "Pwyll Rim", place: "Pwyll crater", lat: -25, lon: 271, seed: 19, size: 23, drones: 5, crawlers: 4, boss: 0, medkits: 3, ammo: 5, armor: 1, par: 100,
    brief: "Pwyll's bright ejecta rays stretch across a thousand kilometres. The enemy dug in along the crater rim. Take the breacher from the supply cache and clear it." },
  { name: "Tyre Descent", place: "Tyre impact basin", lat: 34, lon: 146, seed: 29, size: 25, drones: 7, crawlers: 5, boss: 0, medkits: 4, ammo: 5, armor: 2, par: 120,
    brief: "The Tyre basin's concentric rings hide a drone nest. Crawlers hunt by vibration, so keep moving. Cut through to the lower hatch." },
  { name: "Callanish Ring", place: "Callanish", lat: -17, lon: 334, seed: 37, size: 27, drones: 8, crawlers: 7, boss: 0, medkits: 4, ammo: 6, armor: 2, par: 140,
    brief: "Callanish is a multi-ring scar older than the war. Crawlers nest in its trenches. Hold the corners and listen." },
  { name: "Agenor Linea", place: "Agenor Linea", lat: -43, lon: 200, seed: 47, size: 29, drones: 9, crawlers: 8, boss: 0, medkits: 5, ammo: 6, armor: 2, par: 160,
    brief: "A bright ridge of brine-stained ice runs for hundreds of kilometres, and the enemy runs a supply tunnel through it. Burn it out." },
  { name: "Thera Macula", place: "Thera Macula", lat: -47, lon: 180, seed: 83, size: 33, drones: 12, crawlers: 10, boss: 0, medkits: 6, ammo: 7, armor: 3, par: 190,
    brief: "Thera's chaos terrain is thin ice over liquid water. The drones know you're coming. Push through and don't stop to admire the view." },
  { name: "The Warden's Ocean", place: "Subsurface ocean access", lat: 0, lon: 80, seed: 131, size: 37, drones: 14, crawlers: 12, boss: 1, medkits: 8, ammo: 10, armor: 4, par: 260,
    brief: "The last hatch opens above the ocean. The Ice Warden guards it, and the hatch stays sealed while it stands. End the ice war." },
];

export function buildMission(i) {
  const m = MISSIONS[i];
  const r = rng(m.seed);
  const n = m.size;
  const g = Array.from({ length: n }, () => new Array(n).fill(1));

  // depth-first maze on odd cells
  const stack = [[1, 1]];
  g[1][1] = 0;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx > 0 && ny > 0 && nx < n - 1 && ny < n - 1 && g[ny][nx] === 1;
    });
    if (!dirs.length) { stack.pop(); continue; }
    const [dx, dy] = dirs[Math.floor(r() * dirs.length)];
    g[y + dy / 2][x + dx / 2] = 0;
    g[y + dy][x + dx] = 0;
    stack.push([x + dx, y + dy]);
  }

  // rooms: any 3+ wide block contains a maze cell, so rooms stay connected
  const rooms = Math.floor(n / 5);
  for (let k = 0; k < rooms; k++) {
    const rw = 3 + 2 * Math.floor(r() * 2), rh = 3 + 2 * Math.floor(r() * 2);
    const x0 = 1 + Math.floor(r() * (n - 2 - rw)), y0 = 1 + Math.floor(r() * (n - 2 - rh));
    for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) g[y][x] = 0;
  }
  // loops: knock out walls that sit between two floor cells
  for (let t = 0; t < n * 2; t++) {
    const x = 1 + Math.floor(r() * (n - 2)), y = 1 + Math.floor(r() * (n - 2));
    if (g[y][x] !== 1) continue;
    if ((g[y][x - 1] === 0 && g[y][x + 1] === 0) || (g[y - 1][x] === 0 && g[y + 1][x] === 0)) g[y][x] = 0;
  }

  // BFS distances from the start
  const dist = Array.from({ length: n }, () => new Array(n).fill(-1));
  dist[1][1] = 0;
  const q = [[1, 1]];
  for (let h = 0; h < q.length; h++) {
    const [x, y] = q[h];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (g[ny][nx] === 0 && dist[ny][nx] < 0) { dist[ny][nx] = dist[y][x] + 1; q.push([nx, ny]); }
    }
  }

  // exit hatch: a wall next to the farthest floor cell
  let exit = null, exitFloor = null;
  for (let h = q.length - 1; h >= 0 && !exit; h--) {
    const [x, y] = q[h];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (g[y + dy][x + dx] === 1) { exit = [x + dx, y + dy]; exitFloor = [x, y]; break; }
    }
  }

  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (g[y][x] === 1 && r() < 0.25) g[y][x] = 2;
  g[exit[1]][exit[0]] = 3;

  // entities on floor cells far enough from the start
  const far = q.filter(([x, y]) => dist[y][x] >= 7 && !(x === exitFloor[0] && y === exitFloor[1]));
  const near = q.filter(([x, y]) => dist[y][x] >= 3);
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const ents = [];
  if (m.boss) ents.push({ type: "warden", x: exitFloor[0] + 0.5, y: exitFloor[1] + 0.5 });
  const spots = shuffle(far);
  for (let i = 0; i < m.drones; i++) { const [x, y] = spots[i % spots.length]; ents.push({ type: "drone", x: x + 0.5, y: y + 0.5 }); }
  for (let i = 0; i < m.crawlers; i++) { const [x, y] = spots[(m.drones + i) % spots.length]; ents.push({ type: "crawler", x: x + 0.5, y: y + 0.5 }); }
  const picks = shuffle(near);
  for (let i = 0; i < m.medkits; i++) { const [x, y] = picks[i % picks.length]; ents.push({ type: "medkit", x: x + 0.5, y: y + 0.5 }); }
  for (let i = 0; i < m.ammo; i++) { const [x, y] = picks[(m.medkits + i) % picks.length]; ents.push({ type: "ammo", x: x + 0.5, y: y + 0.5 }); }

  for (let i = 0; i < m.armor; i++) { const [x, y] = picks[(m.medkits + m.ammo + i) % picks.length]; ents.push({ type: "armor", x: x + 0.5, y: y + 0.5 }); }
  if (i === 1) { const [x, y] = picks[(m.medkits + m.ammo + m.armor) % picks.length]; ents.push({ type: "shotgun", x: x + 0.5, y: y + 0.5 }); }

  return { grid: g, n, start: [1.5, 1.5], exit, exitFloor, ents, dist };
}
