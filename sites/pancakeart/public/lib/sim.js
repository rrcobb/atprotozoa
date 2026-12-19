// The griddle. Pure simulation, no DOM, so it runs under node --test.
//
// Model, in the order a cook would explain it:
//  - Batter is a height field (`thick`). The part of it that hasn't set yet is
//    `liquid` (<= thick). Liquid flows downhill; a yield threshold stops thin
//    films creeping forever, which is why lines stay lines.
//  - Batter sets (liquid -> solid) faster when the pan is hotter and the batter
//    is thinner.
//  - The side touching the pan browns (`under`, a Maillard-ish cook value:
//    ~0.2 pale, ~0.45 golden, ~0.7 amber, ~1.0 brown, 1.6+ burnt). Whatever hit
//    the pan first has cooked longest, so it ends up darkest. That is the whole
//    trick of pancake art.
//  - The top side (`over`) stays raw until a flip, which mirrors the pancake
//    left-to-right and swaps the two sides.

export const N = 120;

// Cook value gained per second at a given pan temperature in C. 175 C is the
// textbook pancake temperature; ~30 C of change is roughly a factor e in
// browning speed. 150 s at 175 C takes a thin-ish line to deep brown.
export const cookRate = (temp) => Math.exp((temp - 175) / 30) / 150;

// Thin batter browns faster than a thick puddle (less mass to heat through).
export const thicknessFactor = (thick) => 1.25 - 0.4 * Math.min(thick, 1);

// Tallest a puddle of batter can stand on the pan: surface tension limit.
// Batter poured past it runs off the cell rather than piling up forever.
export const MAX_THICK = 3;

const PRESENT = 0.03; // below this a cell reads as bare pan
const YIELD = 0.05; // liquid height difference needed before batter flows
const FLOW_D = 40; // cells^2 per second at full mobility
const FLOW_STEP = 0.02; // seconds per flow substep
const SET_K = 40; // batter-setting speed relative to cookRate
const RUNNY = 0.15; // liquid left above this at flip time runs and smears

export class Griddle {
  constructor(n = N) {
    this.n = n;
    this.reset();
  }

  reset() {
    const c = this.n * this.n;
    this.thick = new Float32Array(c);
    this.liquid = new Float32Array(c);
    this.under = new Float32Array(c);
    this.over = new Float32Array(c);
    this.temp = 175;
    this.t = 0; // sim seconds since the pan went on
    this.t0 = null; // sim time of the first batter
    this.flipT = null;
    this.flips = 0;
    this.flipped = false;
    this.messy = 0; // fraction of the pancake that was still runny when flipped
    this.hasLiquid = false;
  }

  // Add `vol` of batter as a disc of radius r (cells) centred on cx, cy. A
  // squeeze-bottle tip lays a soft-edged dot; a ladle (`flat`) lays an even
  // layer, because poured batter arrives as a wide stream, not a spike.
  deposit(cx, cy, r, vol, flat = false) {
    const { n, thick, liquid } = this;
    if (this.flips > 0) return; // once it's flipped the bottle is put down
    if (this.t0 === null) this.t0 = this.t;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(n - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(n - 1, Math.ceil(cy + r));
    const norm = vol / (Math.PI * r * r * (flat ? 1 : 0.5)); // integral of the profile over the disc
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d2 >= r2) continue;
        const add = flat ? norm : norm * (1 - d2 / r2);
        const i = y * n + x;
        const room = MAX_THICK - thick[i];
        const a = add < room ? add : room;
        if (a <= 0) continue;
        thick[i] += a;
        liquid[i] += a;
      }
    }
    this.hasLiquid = true;
  }

  // Advance `dt` sim seconds.
  advance(dt) {
    if (dt <= 0) return;
    if (this.hasLiquid) {
      let left = dt;
      while (left > 1e-9) {
        const s = Math.min(FLOW_STEP, left);
        this._flow(s);
        left -= s;
      }
      this._set(dt);
    }
    this._cook(dt);
    this.t += dt;
  }

  _flow(dt) {
    const { n, liquid: L, thick: T } = this;
    const D = FLOW_D * dt;
    const pair = (i, j) => {
      const a = L[i], b = L[j];
      const d = a - b;
      const ad = d < 0 ? -d : d;
      if (ad <= YIELD) return;
      const hi = a > b ? a : b;
      const m = hi / 0.25; // thin films creep, tall puddles surge
      let f = D * (m > 1 ? 1 : m) * (ad - YIELD);
      if (f > 0.45 * ad) f = 0.45 * ad;
      const src = d > 0 ? i : j, dst = d > 0 ? j : i;
      if (f > L[src]) f = L[src];
      L[src] -= f; T[src] -= f;
      L[dst] += f; T[dst] += f;
    };
    for (let y = 0; y < n; y++) {
      const row = y * n;
      for (let x = 0; x < n - 1; x++) pair(row + x, row + x + 1);
    }
    for (let y = 0; y < n - 1; y++) {
      const row = y * n;
      for (let x = 0; x < n; x++) pair(row + x, row + n + x);
    }
  }

  _set(dt) {
    const { liquid: L, thick: T } = this;
    const base = (cookRate(this.temp) * SET_K) * dt;
    let any = false;
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      if (l <= 0) continue;
      const w = 0.3 + T[i]; // tall puddles stay runny longer than thin lines
      const nl = l * Math.exp(-base / (w * w));
      if (nl < 0.005) L[i] = 0;
      else { L[i] = nl; any = true; }
    }
    this.hasLiquid = any;
  }

  _cook(dt) {
    const { thick: T, under: U } = this;
    const r = cookRate(this.temp) * dt;
    for (let i = 0; i < T.length; i++) {
      const th = T[i];
      if (th > PRESENT) U[i] += r * thicknessFactor(th);
    }
  }

  // Slide the spatula under and turn it over. Runny batter smears; the
  // result is mirrored left-to-right, and the cooked side comes up on top.
  flip() {
    const { n, thick: T, liquid: L, under: U, over: O } = this;
    let runny = 0, present = 0;
    const mask = new Uint8Array(n * n);
    for (let i = 0; i < T.length; i++) {
      if (T[i] > PRESENT) present++;
      if (L[i] > RUNNY) {
        runny++;
        const x = i % n, y = (i / n) | 0;
        for (let yy = Math.max(0, y - 2); yy <= Math.min(n - 1, y + 2); yy++)
          for (let xx = Math.max(0, x - 2); xx <= Math.min(n - 1, x + 2); xx++) mask[yy * n + xx] = 1;
      }
    }
    this.messy = present ? runny / present : 0;
    if (runny) for (let pass = 0; pass < 4; pass++) {
      const T2 = T.slice(), U2 = U.slice();
      for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
        const i = y * n + x;
        if (!mask[i]) continue;
        let st = 0, su = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * n + dx;
          st += T2[j]; su += U2[j];
        }
        T[i] = st / 9; U[i] = su / 9;
      }
    }
    L.fill(0);
    this.hasLiquid = false;
    for (const a of [T, U, O]) {
      for (let y = 0; y < n; y++) {
        const row = y * n;
        for (let x = 0; x < n >> 1; x++) {
          const t = a[row + x]; a[row + x] = a[row + n - 1 - x]; a[row + n - 1 - x] = t;
        }
      }
    }
    // swap sides: the browned underside is now on top
    this.under = O; this.over = U;
    this.flips++;
    this.flipped = this.flips % 2 === 1;
    if (this.flipT === null) this.flipT = this.t;
  }

  present(i) { return this.thick[i] > PRESENT; }
}

// Cook value -> [r, g, b]. Stops are what a real pancake does: raw batter,
// pale, golden, amber, brown, dark brown, burnt.
const STOPS = [
  [0.0, [250, 232, 176]],
  [0.2, [244, 214, 140]],
  [0.45, [224, 172, 86]],
  [0.7, [192, 126, 52]],
  [1.0, [142, 82, 32]],
  [1.3, [92, 50, 22]],
  [1.8, [34, 22, 16]],
];

export function cookColor(c, out = [0, 0, 0]) {
  if (c <= 0) { out[0] = 250; out[1] = 232; out[2] = 176; return out; }
  for (let k = 1; k < STOPS.length; k++) {
    if (c <= STOPS[k][0]) {
      const [c0, a] = STOPS[k - 1], [c1, b] = STOPS[k];
      const f = (c - c0) / (c1 - c0);
      out[0] = a[0] + (b[0] - a[0]) * f;
      out[1] = a[1] + (b[1] - a[1]) * f;
      out[2] = a[2] + (b[2] - a[2]) * f;
      return out;
    }
  }
  const e = STOPS[STOPS.length - 1][1];
  out[0] = e[0]; out[1] = e[1]; out[2] = e[2];
  return out;
}
