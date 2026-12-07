// 4D geometry for hyperdress: rotations, S3 wireframe meshes, coverage tests.
// Pure functions, no DOM, so tests can import it under node.

export const PLANES = ["xy", "xz", "yz", "xw", "yw", "zw"];
const AX = { x: 0, y: 1, z: 2, w: 3 };

// Rotate a 4-vector by `a` radians in the plane named by two axis letters.
export function rotate(p, plane, a) {
  const i = AX[plane[0]], j = AX[plane[1]];
  const c = Math.cos(a), s = Math.sin(a);
  const q = p.slice();
  q[i] = c * p[i] - s * p[j];
  q[j] = s * p[i] + c * p[j];
  return q;
}

// Apply all six plane angles ({xy: rad, ...}) in a fixed order.
export function rotateAll(p, angles) {
  let q = p;
  for (const pl of PLANES) if (angles[pl]) q = rotate(q, pl, angles[pl]);
  return q;
}

// Wireframe of the unit 3-sphere on a Clifford-torus grid:
// (cos a cos u, cos a sin u, sin a cos v, sin a sin v).
// Returns { verts: [[x,y,z,w]...], edges: [i,j,...] flat }.
export function sphereMesh(na = 5, nu = 12, nv = 12) {
  const verts = [], edges = [];
  const idx = (ia, iu, iv) => (ia * nu + iu) * nv + iv;
  for (let ia = 0; ia < na; ia++) {
    const a = ((ia + 0.5) / na) * (Math.PI / 2);
    for (let iu = 0; iu < nu; iu++) {
      const u = (iu / nu) * Math.PI * 2;
      for (let iv = 0; iv < nv; iv++) {
        const v = (iv / nv) * Math.PI * 2;
        verts.push([Math.cos(a) * Math.cos(u), Math.cos(a) * Math.sin(u), Math.sin(a) * Math.cos(v), Math.sin(a) * Math.sin(v)]);
        edges.push(idx(ia, iu, iv), idx(ia, (iu + 1) % nu, iv));
        edges.push(idx(ia, iu, iv), idx(ia, iu, (iv + 1) % nv));
        if (ia + 1 < na) edges.push(idx(ia, iu, iv), idx(ia + 1, iu, iv));
      }
    }
  }
  return { verts, edges };
}

// Garment types: parts are ellipsoids {c: centre, r: template radii}.
export const TYPES = {
  hyperpants: {
    label: "hyperpants",
    parts: [
      { c: [-0.55, -0.2, 0, 0], r: [0.4, 1.1, 0.4, 0.4] },
      { c: [0.55, -0.2, 0, 0], r: [0.4, 1.1, 0.4, 0.4] },
    ],
  },
  hypersundress: {
    label: "hypersundress",
    parts: [
      { c: [0, 0.5, 0, 0], r: [0.55, 0.5, 0.4, 0.5] },
      { c: [0, -0.5, 0, 0], r: [0.95, 0.7, 0.7, 0.95] },
    ],
  },
  hypercoat: {
    label: "hypercoat",
    parts: [
      { c: [0, 0, 0, 0], r: [0.7, 1.1, 0.5, 0.6] },
      { c: [-1.25, 0.1, 0, 0], r: [0.3, 0.9, 0.3, 0.3] },
      { c: [1.25, 0.1, 0, 0], r: [0.3, 0.9, 0.3, 0.3] },
    ],
  },
};
export const TYPE_ORDER = ["hyperpants", "hypersundress", "hypercoat"];

// Build one part's vertices: centre + template radii * per-axis scale * unit sphere.
export function partVerts(mesh, part, scale) {
  return mesh.verts.map(p => p.map((x, k) => part.c[k] + x * part.r[k] * scale[k]));
}

// Is point p inside the ellipsoid (centre c, radii r)?
export function inside(p, c, r) {
  let s = 0;
  for (let k = 0; k < 4; k++) { const d = (p[k] - c[k]) / r[k]; s += d * d; }
  return s <= 1;
}

// Which body vertices (per part) fall outside every garment ellipsoid of that part?
// body/garment scales are per-axis multipliers on the template radii.
export function uncovered(mesh, type, bodyScale, garmentScale) {
  const out = [];
  for (const part of TYPES[type].parts) {
    const gr = part.r.map((r, k) => r * garmentScale[k]);
    const bad = [];
    partVerts(mesh, part, bodyScale).forEach((p, i) => { if (!inside(p, part.c, gr)) bad.push(i); });
    out.push(bad);
  }
  return out;
}

// Ease per axis: garment/body - 1. Negative means tight.
export function ease(bodyScale, garmentScale) {
  return bodyScale.map((b, k) => garmentScale[k] / b - 1);
}

// Stars: 0 if any body vertex is outside; else by mean ease (waste of fabric).
// The covered test is exact on the sampled vertices; ease >= 0 on every axis
// is the analytic guarantee the whole ellipsoid is covered.
export function grade(bodyScale, garmentScale) {
  const e = ease(bodyScale, garmentScale);
  if (e.some(x => x < -1e-9)) return { stars: 0, mean: Math.max(...e), covered: false, e };
  const mean = e.reduce((a, b) => a + b, 0) / 4;
  const worst = Math.max(...e);
  const stars = worst <= 0.15 ? 3 : worst <= 0.4 ? 2 : 1;
  return { stars, mean, covered: true, e };
}

// Fabric used: hypervolume of the garment relative to template.
export function fabric(garmentScale) {
  return garmentScale.reduce((a, b) => a * b, 1);
}

// Deterministic PRNG (mulberry32).
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Mobi", "Tess", "Klein", "Cliff", "Penta", "Hedra", "Simplex", "Moebi", "Tori", "Quasi", "Ana", "Kata", "Orth", "Hexa"];
const LAST = ["von Schläfli", "Coxeter-Smith", "O'Hypercube", "Duocylinder", "Hopf", "Riemann-Jones", "Sphere", "Polytope", "Manifold", "Fibre"];

// Client number n (0-based): type, hidden body scale per axis, name. The first
// few are gentle; later ones get more lopsided in w.
export function client(n) {
  const r = rng(1000 + n * 7919);
  const type = TYPE_ORDER[n % 3];
  const spread = Math.min(0.2 + n * 0.08, 0.6);
  const sc = () => +(1 + (r() * 2 - 1) * spread).toFixed(2);
  const body = n === 0 ? [1, 1, 1, +(0.7 + r() * 0.1).toFixed(2)] : [sc(), sc(), sc(), +(1 + (r() * 2 - 1) * Math.min(spread + 0.15, 0.7)).toFixed(2)];
  const name = FIRST[Math.floor(r() * FIRST.length)] + " " + LAST[Math.floor(r() * LAST.length)];
  return { n, type, body, name };
}
