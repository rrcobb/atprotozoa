// Right handed local frame: +x east, +y up, +z south. Positions in metres.
// Construct the surface in body-fixed coordinates so it continues over 0°
// longitude and the poles. Keep the large planet radius out of GPU floats.
export const R = 1560800,
  rad = Math.PI / 180;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(v, b));
export const mod = (x) => ((x % 360) + 360) % 360;
const mix = (a, b, f) => a + (b - a) * f;
const smooth = (t) => t * t * (3 - 2 * t);
export const delta = (x) => mod(x + 180) - 180;
export function frame(lat, lon) {
  const l = lon * rad,
    p = lat * rad,
    cp = Math.cos(p),
    sp = Math.sin(p),
    cl = Math.cos(l),
    sl = Math.sin(l);
  // Components along the prime meridian, 90°E and the polar axis.
  function point(x, z) {
    const d = Math.sqrt(R * R - x * x - z * z),
      h = cp * d + sp * z;
    return [cl * h - sl * x, sl * h + cl * x, sp * d - cp * z];
  }
  function coords(x, z) {
    const [a, b, c] = point(x, z);
    return [Math.asin(clamp(c / R, -1, 1)) / rad, mod(Math.atan2(b, a) / rad)];
  }
  function local(la, lo) {
    const a = la * rad,
      b = (lo - lon) * rad;
    return [R * Math.cos(a) * Math.sin(b), R * (sp * Math.cos(a) * Math.cos(b) - cp * Math.sin(a))];
  }
  return { point, coords, local, up: [0, 1, 0], axis: [0, sp, -cp], jupiter: [-sl, cp * cl, -sp * cl] };
}

function hash(i) {
  i = Math.imul(i ^ (i >>> 16), 0x7feb352d);
  i = Math.imul(i ^ (i >>> 15), 0x846ca68b);
  return ((i ^ (i >>> 16)) >>> 0) / 4294967296;
}
export const random = (x, z, n) =>
  hash(Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(n, 83492791));
// Lattice noise in 3-D, evaluated on the sphere. The coordinates themselves
// are never reduced to a 32-bit float, even at the sub-metre octave.
function noise(x, y, z, s, seed) {
  x /= s;
  y /= s;
  z /= s;
  const a = Math.floor(x),
    b = Math.floor(y),
    c = Math.floor(z);
  const f = smooth(x - a),
    g = smooth(y - b),
    h = smooth(z - c);
  const j = 19349663,
    k = 83492791;
  const n = (Math.imul(a, 73856093) + Math.imul(b, j) + Math.imul(c, k) + seed) | 0;
  const m = n + 73856093;
  return (
    2 *
      mix(
        mix(mix(hash(n), hash(m), f), mix(hash(n + j), hash(m + j), f), g),
        mix(mix(hash(n + k), hash(m + k), f), mix(hash(n + j + k), hash(m + j + k), f), g),
        h,
      ) -
    1
  );
}
function crest(t) {
  // Paired pressure ridges separated by a narrow trough.
  const u = Math.max(0, 1 - Math.abs(Math.abs(t) - 0.42) * 1.85);
  return u * u * (2 - u) - 0.38 * Math.max(0, 1 - Math.abs(t) * 6);
}
export function synthetic(x, y, z, seed) {
  const n = (s, o = 0) => noise(x, y, z, s, seed + o);
  const drift = n(1050, 73),
    fold = n(294, 602),
    disorder = n(68, 912);
  const regional = 155 * n(5300, 912) + 70 * drift + 36 * fold;
  const belt = x * 0.35 - y * 0.61 + z * 0.715 + 168 * drift + 20 * disorder;
  const ridge = crest(Math.sin(belt * 0.0039) * 2.8);
  const fault = crest(Math.sin((z * 0.43 - x * 0.73 + y * 0.53 + fold * 49) * 0.013) * 3.4);
  const small = crest(n(21, 94) * 4.8 + 0.44 * n(5.2, 471));
  const chaos = smooth(clamp(0.48 + 0.85 * n(490, 74)));
  const breaks =
    1.4 * Math.abs(n(7.3, 379)) +
    0.6 * Math.abs(n(3.1, 425)) +
    0.28 * Math.abs(n(1.5, 33)) +
    0.14 * n(0.75, 14);
  const hummocks = 5.4 * disorder + 2.45 * n(29, 8) + 1.14 * n(11.8, 54) + 0.42 * n(4.2, 5);
  return (
    regional +
    ridge * (66 + 18 * fold) +
    fault * (15 + 6 * disorder) +
    (hummocks + breaks + small * 1.12) * (0.55 + 1.5 * chaos + 0.7 * ridge)
  );
}
export function contains(s, lat, lon) {
  const [[south, west], [north, east]] = s.box;
  return lat > south && lat <= north && lon >= west && lon < east;
}
export function cell(s, lat, lon) {
  const [[south, west], [north, east]] = s.box;
  return [((lon - west) * s.w) / (east - west) - 0.5, ((north - lat) * s.h) / (north - south) - 0.5];
}
export function sample(s, lat, lon) {
  if (!s || !contains(s, lat, lon)) return null;
  const [x, y] = cell(s, lat, lon);
  const v = s.data[Math.round(y) * s.w + Math.round(x)];
  return v === -32768 || !Number.isFinite(v) ? null : v;
}
const pad = 9;
function cubic(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
// At a valid post the correction is exactly measured minus generated.
// Extrapolate only the correction into gaps. It tapers to zero after eight
// cells. The mask in s.data is deliberately never filled or changed.
function correction(s, seed, strength, linear) {
  const w = s.w + 2 * pad,
    h = s.h + 2 * pad,
    n = w * h;
  const grid = new Float64Array(n),
    age = new Uint8Array(n);
  const [[south, west], [north, east]] = s.box;
  const dx = (east - west) / s.w,
    dy = (north - south) / s.h;
  for (let j = 0; j < s.h; j++) {
    const lat = (north - (j + 0.5) * dy) * rad;
    const h0 = Math.cos(lat) * R,
      z = Math.sin(lat) * R;
    for (let i = 0; i < s.w; i++) {
      const value = s.data[j * s.w + i];
      if (value === -32768) continue;
      const id = (j + pad) * w + i + pad,
        lon = (west + (i + 0.5) * dx) * rad;
      grid[id] =
        value - (strength ? strength * synthetic(h0 * Math.cos(lon), h0 * Math.sin(lon), z, seed) : 0);
      age[id] = 1;
    }
  }
  // Taper around a representative vertical offset, not the published
  // model's arbitrary zero, to avoid artificial cliffs at the edges.
  let sum = 0,
    count = 0;
  for (let i = 0; i < n; i++)
    if (age[i]) {
      sum += grid[i];
      count++;
    }
  const offset = sum / count;
  for (let pass = 1; pass < pad; pass++) {
    for (let j = 1; j < h - 1; j++)
      for (let i = j * w + 1; i < (j + 1) * w - 1; i++) {
        if (age[i]) continue;
        let v = 0,
          c = 0;
        for (let p = i - w; p <= i + w; p += w)
          for (let k = p - 1; k <= p + 1; k++) {
            if (age[k] && age[k] <= pass) {
              v += grid[k];
              c++;
            }
          }
        if (c) {
          grid[i] = v / c;
          age[i] = pass + 1;
        }
      }
  }
  for (let i = 0; i < n; i++)
    grid[i] = age[i] ? mix(grid[i], offset, smooth((age[i] - 1) / (pad - 1))) : offset;
  function line(i, t) {
    return cubic(grid[i - 1], grid[i], grid[i + 1], grid[i + 2], t);
  }
  return (lat, lon) => {
    const x = (lon - west) / dx + pad - 0.5,
      y = (north - lat) / dy + pad - 0.5;
    if (x < 1 || y < 1 || x >= w - 2 || y >= h - 2) return offset;
    const a = Math.floor(x),
      b = Math.floor(y),
      i = b * w + a,
      u = x - a,
      v = y - b;
    if (linear) return mix(mix(grid[i], grid[i + 1], u), mix(grid[i + w], grid[i + w + 1], u), v);
    return cubic(line(i - w, u), line(i, u), line(i + w, u), line(i + 2 * w, u), v);
  };
}
export function terrain(origin, site, seed = 1, style = 'broken') {
  const s = Math.imul(seed, 13371337),
    strength = style === 'smooth' ? 0 : style === 'quiet' ? 0.28 : style === 'chaos' ? 1.65 : 1;
  const fit = site ? correction(site, s, strength, style === 'linear') : null;
  const frame0 = frame(...origin);
  function height(x, z) {
    const [a, b, c] = frame0.point(x, z);
    const base = strength ? strength * synthetic(a, b, c, s) : 0;
    return fit ? base + fit(Math.asin(c / R) / rad, mod(Math.atan2(b, a) / rad)) : base;
  }
  // Drop the horizon away relative to a fixed tangent plane.
  function ground(x, z) {
    return height(x, z) + Math.sqrt(R * R - x * x - z * z) - R;
  }
  return { height, ground, frame: frame0, strength };
}
