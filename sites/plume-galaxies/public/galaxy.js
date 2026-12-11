// Galaxy generation, rendering, and compatibility. Pure functions + a canvas painter.

export function rng(seed) {
  // mulberry32 over a string hash
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return f;
}

// Morphological classes from the Hubble-de Vaucouleurs scheme and friends.
// gas: typical gas fraction, sfr: star formation (0..1 scale), arms, bar, ell: ellipticity range
export const TYPES = [
  { id: "E0", name: "Elliptical (E0)", kind: "elliptical", ell: [0, 0.1], gas: 0.02, sfr: 0.03, age: 0.95, mass: 0.85, blurb: "round, old, red and dead. has not formed a star since the Cretaceous of the universe." },
  { id: "E5", name: "Elliptical (E5)", kind: "elliptical", ell: [0.45, 0.6], gas: 0.02, sfr: 0.03, age: 0.95, mass: 0.8, blurb: "a flattened football of ancient stars. very 'I peaked at z=2'." },
  { id: "cD", name: "cD giant", kind: "elliptical", ell: [0.1, 0.3], gas: 0.01, sfr: 0.02, age: 0.97, mass: 1, blurb: "lives at the center of a cluster and has eaten most of the neighbors. big dating-pool energy." },
  { id: "S0", name: "Lenticular (S0)", kind: "lenticular", ell: [0.3, 0.6], gas: 0.05, sfr: 0.08, age: 0.85, mass: 0.6, blurb: "a spiral that lost its arms in a breakup. smooth, mysterious, a bit stripped." },
  { id: "Sa", name: "Spiral (Sa)", kind: "spiral", arms: 2, tight: 0.22, bulge: 0.6, bar: false, gas: 0.08, sfr: 0.25, age: 0.7, mass: 0.7, blurb: "big bulge, tight arms. reserved, but the arms are doing a lot of work." },
  { id: "Sb", name: "Spiral (Sb)", kind: "spiral", arms: 2, tight: 0.3, bulge: 0.4, bar: false, gas: 0.12, sfr: 0.45, age: 0.6, mass: 0.7, blurb: "balanced bulge and arms, like the Milky Way's cooler cousin." },
  { id: "Sc", name: "Spiral (Sc)", kind: "spiral", arms: 3, tight: 0.42, bulge: 0.2, bar: false, gas: 0.2, sfr: 0.7, age: 0.4, mass: 0.5, blurb: "loose arms, lots of HII regions. here for a good time and a long time." },
  { id: "SBb", name: "Barred spiral (SBb)", kind: "spiral", arms: 2, tight: 0.3, bulge: 0.35, bar: true, gas: 0.12, sfr: 0.5, age: 0.6, mass: 0.7, blurb: "has a bar. funnels gas inward. emotionally available, structurally direct." },
  { id: "SBc", name: "Barred spiral (SBc)", kind: "spiral", arms: 2, tight: 0.45, bulge: 0.15, bar: true, gas: 0.22, sfr: 0.75, age: 0.4, mass: 0.5, blurb: "open arms, strong bar. a lot to unpack, mostly hydrogen." },
  { id: "SAB", name: "Flocculent spiral", kind: "spiral", arms: 6, tight: 0.35, bulge: 0.25, bar: false, gas: 0.15, sfr: 0.5, age: 0.5, mass: 0.45, blurb: "patchy, fluffy arms with no commitment to a pattern. like NGC 2841's chaotic sibling." },
  { id: "Ring", name: "Ring galaxy", kind: "ring", ell: [0, 0.15], gas: 0.1, sfr: 0.6, age: 0.5, mass: 0.5, blurb: "a bullseye left behind by a smaller galaxy punching straight through. has history." },
  { id: "Irr", name: "Irregular (Irr I)", kind: "irregular", gas: 0.4, sfr: 0.6, age: 0.3, mass: 0.15, blurb: "no particular shape, mostly gas, frankly delightful." },
  { id: "dSph", name: "Dwarf spheroidal", kind: "dwarf", gas: 0.01, sfr: 0.01, age: 0.95, mass: 0.03, blurb: "faint, tiny, orbiting someone bigger. very 'I'm just here for the dark matter.'" },
  { id: "BCD", name: "Blue compact dwarf", kind: "irregular", gas: 0.5, sfr: 0.95, age: 0.15, mass: 0.05, blurb: "small but forming stars like it's the last night of its life." },
  { id: "UDG", name: "Ultra-diffuse galaxy", kind: "dwarf", gas: 0.2, sfr: 0.05, age: 0.7, mass: 0.1, blurb: "Milky Way sized, 1/100th the stars. all aura, no substance." },
  { id: "LSB", name: "Low-surface-brightness disk", kind: "spiral", arms: 2, tight: 0.5, bulge: 0.05, bar: false, gas: 0.35, sfr: 0.1, age: 0.5, mass: 0.3, blurb: "dim and quiet, mostly dark matter. hard to find, worth it." },
  { id: "Sy", name: "Seyfert spiral (active nucleus)", kind: "spiral", arms: 2, tight: 0.28, bulge: 0.5, bar: false, agn: true, gas: 0.1, sfr: 0.5, age: 0.6, mass: 0.7, blurb: "the central black hole is eating and it shows. will outshine you at dinner." },
  { id: "Quasar", name: "Quasar host", kind: "elliptical", ell: [0.1, 0.35], agn: true, gas: 0.15, sfr: 0.4, age: 0.5, mass: 0.9, blurb: "a black hole so hungry the whole galaxy is a flashlight. not subtle." },
  { id: "Pec", name: "Peculiar / interacting", kind: "irregular", gas: 0.3, sfr: 0.85, age: 0.35, mass: 0.5, blurb: "tidal tails everywhere. already seeing someone, in a gravitational sense." },
];

const MOODS = ["cosmic-microwave-background chill", "recently merged", "protocluster romantic", "filament enjoyer", "void-dweller", "ISM-curious", "dark-matter-halo-heavy", "just left the Local Group", "hierarchical-assembly survivor", "gas-rich and honest"];
const NAMES_A = ["NGC", "IC", "UGC", "Arp", "M", "PGC", "Mrk", "Abell", "HCG", "ESO", "Hoag-", "Kiso", "Zwicky", "Coma-"];
const SYLL = ["Vel", "Oru", "Tha", "Ke", "Mira", "Zo", "Anu", "Phi", "Lo", "Qua", "Syn", "Eri", "Dra", "Cet", "Nim", "Bel"];
const LIKES = ["slow dances in a group potential", "bar-driven gas inflow", "ram-pressure-free evenings", "long redshifts", "dark matter walks", "AGN feedback chats", "stellar streams", "gravitational lensing selfies", "tidal tails", "cluster gossip", "quiet voids"];
const DEALBREAKERS = ["minor mergers on a first date", "ram-pressure stripping", "being called 'just a dwarf'", "an X-ray halo that's 'a lot'", "cosmic variance", "unresolved issues with the Hubble tension", "tight-winding arms jokes"];

export function makeGalaxy(seed) {
  const r = rng(String(seed));
  const t = TYPES[Math.floor(r() * TYPES.length)];
  const jit = (v, s = 0.15) => Math.max(0.005, Math.min(1, v + (r() - 0.5) * 2 * s));
  const logM = 6.5 + t.mass * 6 + (r() - 0.5) * 1.2; // log10 stellar mass in solar masses
  const mass = Math.max(6.2, Math.min(12.4, logM));
  const sfr = jit(t.sfr, 0.12);
  const gas = jit(t.gas, 0.04);
  const age = jit(t.age, 0.1);
  const metal = Math.min(1, 0.2 + (mass - 6) / 7 + (r() - 0.5) * 0.2); // mass-metallicity relation
  const bhExp = Math.max(4.5, Math.min(10.3, mass - 2.7 + (r() - 0.5) * 1.2)); // M_BH ~ 1/500 of stellar mass-ish
  const redshift = +(r() * 2.5).toFixed(2);
  const ell = t.ell ? t.ell[0] + r() * (t.ell[1] - t.ell[0]) : 0;
  const name = r() < 0.5
    ? NAMES_A[Math.floor(r() * NAMES_A.length)] + " " + Math.floor(r() * 9000 + 100)
    : SYLL[Math.floor(r() * SYLL.length)] + SYLL[Math.floor(r() * SYLL.length)].toLowerCase() + "-" + Math.floor(r() * 90 + 10);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const likes = [pick(LIKES), pick(LIKES)];
  if (likes[0] === likes[1]) likes[1] = LIKES[(LIKES.indexOf(likes[0]) + 3) % LIKES.length];
  return {
    seed: String(seed), name, type: t, mass, sfr, gas, age, metal, bh: bhExp, z: redshift,
    ell, tilt: r() * Math.PI, mood: pick(MOODS), likes, dealbreaker: pick(DEALBREAKERS),
    agn: !!t.agn || (t.kind === "spiral" && r() < 0.1),
    arms: t.arms ? Math.max(2, t.arms + (r() < 0.2 ? 1 : 0)) : 0,
    hue: Math.floor(r() * 360), rot: r() * Math.PI * 2,
  };
}

// "galactic-complexity dating algorithm": shape complementarity, mass match,
// gas-for-fuel, and a bonus for stellar-age contrast. Returns { score 0..100, notes }.
export function compat(a, b) {
  const dm = Math.abs(a.mass - b.mass); // dex
  const massScore = dm < 0.5 ? 1 : dm < 1.3 ? 1 - (dm - 0.5) / 0.8 * 0.6 : 0.2; // major merger vs. one eats the other
  const fuel = Math.min(1, (a.gas + b.gas) * 1.6); // gas to make new stars when you collide
  const ageContrast = Math.min(1, Math.abs(a.age - b.age) * 1.6); // opposites attract (old and young)
  const complexity = (t) => (t.kind === "spiral" ? 0.9 : t.kind === "ring" ? 1 : t.kind === "irregular" ? 0.7 : t.kind === "lenticular" ? 0.5 : 0.3) + (t.bar ? 0.1 : 0);
  const cx = 1 - Math.abs(complexity(a.type) - complexity(b.type)) * 0.5;
  const bh = a.agn && b.agn ? 0.4 : 1; // two flashlights in one room
  let s = (massScore * 0.3 + fuel * 0.25 + ageContrast * 0.2 + cx * 0.25) * bh;
  s = Math.max(0, Math.min(1, s));
  const notes = [];
  notes.push(dm < 0.5 ? "evenly matched masses: a proper major merger" : dm < 1.3 ? "a mass gap, but gravity says it's workable" : "big mass gap: one of you is going to be eaten");
  notes.push(fuel > 0.55 ? "plenty of cold gas between you: starburst potential" : "not much gas between you: it'd be a quiet, red-and-dead sort of romance");
  if (ageContrast > 0.6) notes.push("old stars meet young stars");
  if (a.agn && b.agn) notes.push("two active nuclei competing for the spotlight");
  return { score: Math.round(s * 100), notes };
}

// Paint a galaxy onto a canvas 2D context in a w x h box.
export function paint(ctx, g, w, h, opts = {}) {
  const r = rng(g.seed + "|paint");
  ctx.save();
  ctx.fillStyle = "#05060f";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { // background stars
    ctx.fillStyle = `rgba(255,255,255,${0.1 + r() * 0.4})`;
    ctx.fillRect(r() * w, r() * h, 1, 1);
  }
  ctx.translate(w / 2, h / 2);
  ctx.rotate(g.rot);
  const R = Math.min(w, h) * 0.42;
  const y = 1 - g.ell; // squash minor axis
  const t = g.type;
  const old = (a) => `rgba(255,${190 + Math.floor(r() * 40)},${120 + Math.floor(r() * 60)},${a})`;
  const young = (a) => `rgba(${130 + Math.floor(r() * 50)},${170 + Math.floor(r() * 50)},255,${a})`;
  const dot = (x, yy, c, s) => { ctx.fillStyle = c; ctx.fillRect(x - s / 2, yy - s / 2, s, s); };
  const glow = (rad, col) => {
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
    gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(0, 0, rad, rad * y, 0, 0, 7); ctx.fill();
  };
  const gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += r(); return (s - 2) / 0.58; };
  const N = opts.stars || 2600;
  const tilt = (x, yy) => [x, yy * y];
  if (t.kind === "elliptical" || t.kind === "dwarf") {
    const rad = t.kind === "dwarf" ? R * 0.55 : R * 0.8;
    glow(rad, "rgba(255,190,120,0.25)");
    for (let i = 0; i < N; i++) {
      const [x, yy] = tilt(gauss() * rad * 0.45, gauss() * rad * 0.45);
      dot(x, yy, old(0.35 + r() * 0.5), r() < 0.9 ? 1 : 2);
    }
  } else if (t.kind === "lenticular") {
    glow(R * 0.9, "rgba(255,200,140,0.2)");
    for (let i = 0; i < N; i++) {
      const rr = Math.abs(gauss()) * R * 0.4, a = r() * 6.283;
      const [x, yy] = tilt(Math.cos(a) * rr, Math.sin(a) * rr);
      dot(x, yy, old(0.3 + r() * 0.5), 1);
    }
  } else if (t.kind === "ring") {
    glow(R * 0.25, "rgba(255,190,120,0.5)");
    for (let i = 0; i < N; i++) {
      const rr = R * (0.65 + gauss() * 0.07), a = r() * 6.283;
      const [x, yy] = tilt(Math.cos(a) * rr, Math.sin(a) * rr);
      dot(x, yy, young(0.5 + r() * 0.5), r() < 0.9 ? 1 : 2);
    }
    for (let i = 0; i < N / 5; i++) { const [x, yy] = tilt(gauss() * R * 0.1, gauss() * R * 0.1); dot(x, yy, old(0.9), 1); }
  } else if (t.kind === "irregular") {
    const clumps = Array.from({ length: 5 + Math.floor(r() * 5) }, () => ({ x: gauss() * R * 0.35, y: gauss() * R * 0.35, s: R * (0.08 + r() * 0.15) }));
    for (let i = 0; i < N; i++) {
      const c = clumps[Math.floor(r() * clumps.length)];
      dot(c.x + gauss() * c.s, c.y + gauss() * c.s, r() < g.sfr ? young(0.7) : old(0.5), r() < 0.9 ? 1 : 2);
    }
  } else { // spiral
    const bulgeR = R * (0.1 + (t.bulge || 0.2) * 0.4);
    glow(bulgeR * 2.2, "rgba(255,200,130,0.45)");
    const k = g.arms, tight = t.tight;
    for (let i = 0; i < N; i++) {
      const u = Math.pow(r(), 0.7), rad = u * R;
      let a;
      if (t.bar && rad < R * 0.35) { // straight bar through the center
        const side = r() < 0.5 ? 1 : -1;
        const xx = side * rad * (0.9 + r() * 0.2), yy = gauss() * R * 0.02;
        const [x, y2] = tilt(xx, yy);
        dot(x, y2, old(0.6), 1);
        continue;
      }
      const armIdx = Math.floor(r() * k);
      const base = (armIdx / k) * 6.283 + (t.bar ? 0 : 0);
      a = base + Math.log(1 + rad / (R * 0.08)) / tight + gauss() * 0.22 * (1 - u * 0.4);
      const x0 = Math.cos(a) * rad, y0 = Math.sin(a) * rad;
      const [x, yy] = tilt(x0, y0);
      const yg = r() < g.sfr * (0.4 + u * 0.8);
      dot(x, yy, yg ? young(0.45 + r() * 0.5) : old(0.25 + r() * 0.35), yg && r() < 0.1 ? 2 : 1);
    }
    for (let i = 0; i < N / 3; i++) { const [x, yy] = tilt(gauss() * bulgeR * 0.6, gauss() * bulgeR * 0.6); dot(x, yy, old(0.8), 1); }
  }
  if (g.agn) {
    glow(R * 0.35, "rgba(190,230,255,0.6)");
    ctx.fillStyle = "rgba(220,245,255,0.8)";
    ctx.fillRect(-0.5, -R * 0.7, 1, R * 1.4); // jet
  }
  ctx.restore();
}
