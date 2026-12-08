// Univariate jail-the-riskiest model. Pure functions, no DOM.
// Everything here is an assumption knob, not data.

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(r) {
  const u = Math.max(r(), 1e-12), v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// 20000 simulated people: enough that the curve is smooth, small enough to
// re-sort on every slider tick in the browser.
export const SAMPLE = 20000;

// p: { meanRate (offenses/person/yr), spread (lognormal sigma), accuracy (corr 0..1 between
// risk score and true rate), years (sentence), costPerYear ($), replacement (0..1, share of
// prevented crimes that someone else commits instead) }
export function simulate(p) {
  const r = rng(42);
  const mu = Math.log(p.meanRate) - (p.spread * p.spread) / 2; // so the mean rate is meanRate
  const rho = p.accuracy, resid = Math.sqrt(1 - rho * rho);
  const people = [];
  for (let i = 0; i < SAMPLE; i++) {
    const z = normal(r), e = normal(r);
    const rate = Math.exp(mu + p.spread * z);
    people.push({ score: rho * z + resid * e, rate });
  }
  people.sort((a, b) => b.score - a.score);
  // cumulative along the ranking: jailed count, crimes prevented, people who'd have stayed clean
  const out = [{ frac: 0, jailed: 0, crimes: 0, cost: 0, innocent: 0, wrongShare: 0 }];
  let crimes = 0, clean = 0;
  for (let i = 0; i < people.length; i++) {
    const lam = people[i].rate;
    crimes += lam * p.years * (1 - p.replacement);
    clean += Math.exp(-lam * p.years); // P(zero offenses over the sentence window)
    const n = i + 1;
    out.push({
      frac: n / SAMPLE, jailed: n, crimes, cost: n * p.years * p.costPerYear,
      innocent: clean, wrongShare: clean / n,
    });
  }
  return out;
}

// Scale a per-sample row up to a population of `pop` people.
export function scale(row, pop) {
  const k = pop / SAMPLE;
  return {
    jailed: row.jailed * k, crimes: row.crimes * k, cost: row.cost * k,
    clean: row.innocent * k, wrongShare: row.wrongShare,
    costPerCrime: row.crimes > 0 ? row.cost / row.crimes : Infinity,
  };
}

// Cost of the *next* crime prevented around index i (marginal), over a small window.
export function marginal(curve, i, p) {
  const a = Math.max(0, i - 200), b = Math.min(curve.length - 1, i + 200);
  const dc = curve[b].crimes - curve[a].crimes;
  const dcost = curve[b].cost - curve[a].cost;
  return dc > 0 ? dcost / dc : Infinity;
}
