// Dao City simulation: pure functions, no DOM, so node can test them.

export const W = 12, H = 12;

// Terrain: ^ mountain (earth), ~ water, . buildable.
export const MAP = [
  "^^^^.^^^^^^^",
  "^^^.......^^",
  ".........^..",
  "............",
  "............",
  "............",
  "............",
  "............",
  "............",
  "..~~~.......",
  "~~~~~~~~~~~~",
  "~~~~~~~~~~~~",
];

export const ELEMENTS = {
  wood:  { name: "wood",  color: "#4fae5f", zh: "木" },
  fire:  { name: "fire",  color: "#ef5b3c", zh: "火" },
  earth: { name: "earth", color: "#c79a4a", zh: "土" },
  metal: { name: "metal", color: "#b9c4d6", zh: "金" },
  water: { name: "water", color: "#4aa3e0", zh: "水" },
};

// Productive cycle: each element feeds the next. Controlling cycle: each
// element overcomes the one two steps along.
const ORDER = ["wood", "fire", "earth", "metal", "water"];
export function relation(a, b) {
  if (a === b) return 0;
  const d = (ORDER.indexOf(b) - ORDER.indexOf(a) + 5) % 5;
  if (d === 1 || d === 4) return 1; // one feeds the other
  return -1; // one overcomes the other
}

export const BUILDINGS = {
  home:   { icon: "🏠", name: "home",       element: "earth", cost: 10, yield: 1.5, pop: 4, note: "houses 4 people. loves a mountain behind and water in front." },
  farm:   { icon: "🌾", name: "farm",       element: "wood",  cost: 8,  yield: 2,   pop: 0, note: "grain. wood feeds fire, so keep it by forges and lanterns." },
  grove:  { icon: "🎋", name: "bamboo",     element: "wood",  cost: 4,  yield: 0.5, pop: 0, note: "cheap wood qi to sprinkle around." },
  forge:  { icon: "🔥", name: "forge",      element: "fire",  cost: 15, yield: 5,   pop: 0, note: "big income, but its sha qi sours adjacent homes." },
  lantern:{ icon: "🏮", name: "lantern",    element: "fire",  cost: 5,  yield: 0.5, pop: 0, note: "gentle fire; warms earth, melts metal." },
  market: { icon: "🏪", name: "market",     element: "metal", cost: 20, yield: 6,   pop: 0, note: "trade. metal is fed by earth, drowned into water." },
  bell:   { icon: "🔔", name: "bell tower", element: "metal", cost: 12, yield: 1,   pop: 0, note: "metal qi; chops wood, so keep it off the farms." },
  pond:   { icon: "🪷", name: "koi pond",   element: "water", cost: 6,  yield: 0.5, pop: 0, note: "water qi. feeds wood, douses fire, floods earth." },
  shrine: { icon: "⛩️", name: "shrine",     element: "earth", cost: 30, yield: 0,   pop: 0, note: "radiates +1 qi to all eight neighbours." },
};

export function terrainAt(x, y) {
  const c = MAP[y][x];
  if (c === "^") return { kind: "mountain", element: "earth" };
  if (c === "~") return { kind: "water", element: "water" };
  return null;
}

export function newState() {
  return { grid: Array(W * H).fill(null), coins: 60, month: 1, best: 0 };
}

const idx = (x, y) => y * W + x;
const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

export function elementAt(state, x, y) {
  const t = terrainAt(x, y);
  if (t) return t.element;
  const b = state.grid[idx(x, y)];
  return b ? BUILDINGS[b].element : null;
}

// Qi of a built tile, with a list of reasons for the tooltip.
export function qiAt(state, x, y) {
  const key = state.grid[idx(x, y)];
  if (!key) return { qi: 0, why: [] };
  const me = BUILDINGS[key];
  let qi = 0;
  const why = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, ny = y + dy;
    if (!inb(nx, ny)) continue;
    const el = elementAt(state, nx, ny);
    if (!el) continue;
    const nb = state.grid[idx(nx, ny)];
    const r = relation(el, me.element);
    const label = nb ? BUILDINGS[nb].name : terrainAt(nx, ny).kind;
    if (r) { qi += r; why.push([r, `${label} (${el}) ${r > 0 ? "nourishes" : "clashes with"} ${me.element}`]); }
    if (nb === "shrine") { qi += 1; why.push([1, "shrine blessing"]); }
    if (nb === "forge" && key === "home") { qi -= 1; why.push([-1, "sha qi from the forge"]); }
  }
  if (key === "home") {
    let mtn = false, wat = false;
    for (let d = 1; d <= 6; d++) {
      if (inb(x, y - d) && terrainAt(x, y - d)?.kind === "mountain") mtn = true;
      if (inb(x, y + d) && terrainAt(x, y + d)?.kind === "water") wat = true;
    }
    if (mtn) { qi += 1; why.push([1, "mountain at its back"]); }
    if (wat) { qi += 1; why.push([1, "water in front"]); }
  }
  return { qi, why };
}

export const multiplier = (qi) => Math.max(0.2, Math.min(2.5, 1 + 0.2 * qi));

export function summarize(state) {
  let income = 0, pop = 0, qiSum = 0, built = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const key = state.grid[idx(x, y)];
    if (!key) continue;
    const { qi } = qiAt(state, x, y);
    const m = multiplier(qi);
    income += BUILDINGS[key].yield * m;
    pop += Math.round(BUILDINGS[key].pop * Math.min(m, 1.5));
    qiSum += qi; built++;
  }
  const avg = built ? qiSum / built : 0;
  const harmony = built ? Math.max(0, Math.min(100, Math.round(50 + 12 * avg))) : 0;
  return { income, pop, harmony, built };
}

export function title(pop, harmony) {
  if (pop >= 150 && harmony >= 85) return "Immortal Metropolis";
  if (pop >= 100 && harmony >= 70) return "Jade Capital";
  if (pop >= 60 && harmony >= 55) return "Thriving Prefecture";
  if (pop >= 24) return "Market Town";
  if (pop >= 8) return "Village";
  return "Campsite";
}

export function build(state, x, y, key) {
  if (!inb(x, y) || terrainAt(x, y)) return "that ground is mountain or river";
  const b = BUILDINGS[key];
  if (!b) return "unknown building";
  const cur = state.grid[idx(x, y)];
  if (cur === key) return "already there";
  const refund = cur ? Math.floor(BUILDINGS[cur].cost / 2) : 0;
  if (state.coins + refund < b.cost) return "not enough coins";
  state.coins += refund - b.cost;
  state.grid[idx(x, y)] = key;
  return null;
}

export function demolish(state, x, y) {
  const cur = state.grid[idx(x, y)];
  if (!cur) return "nothing to clear";
  state.coins += Math.floor(BUILDINGS[cur].cost / 2);
  state.grid[idx(x, y)] = null;
  return null;
}

export function tick(state) {
  const s = summarize(state);
  state.coins = Math.round((state.coins + s.income) * 10) / 10;
  state.month++;
  state.best = Math.max(state.best, s.pop);
  return s;
}
