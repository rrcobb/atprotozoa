// WGSL for soupsurface. Three programs share one full-screen triangle:
//   BAKE  - paints the bowl's contents (layer 0: broth, noodles, beef, meatballs, onion;
//           layer 1: the garnish that floats just under the surface) into a texture, once per bowl
//   BLIT  - box-filters a texture down one mip level (the mips are what make the depth of field)
//   MAIN  - every frame: ray-casts the soup plane, evaluates the oil height field
//           analytically, shades mirror + refraction + caustics

const VS = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[i], 0.0, 1.0);
}
`;

export const BLIT = VS + /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let sz = vec2f(textureDimensions(src, 0)) * 0.5;
  return textureSampleLevel(src, smp, pos.xy / sz, 0.0);
}
`;

export const BAKE = VS + /* wgsl */ `
// x = bowl seed, y = layer (0 bed, 1 garnish), z = texture size in texels
@group(0) @binding(0) var<uniform> B: vec4f;

fn h21(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}
fn h22(p: vec2f) -> vec2f {
  let a = h21(p);
  return vec2f(a, h21(p + a + 19.19));
}
fn vn(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2f(1.0, 0.0)), u.x),
             mix(h21(i + vec2f(0.0, 1.0)), h21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p: vec2f) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < 4; i++) {
    s += a * vn(q);
    q = q * 2.03 + vec2f(17.1, 9.2);
    a *= 0.5;
  }
  return s;
}
fn rot(a: f32) -> mat2x2f {
  let c = cos(a);
  let s = sin(a);
  return mat2x2f(c, s, -s, c);
}
// premultiplied "over"
fn over(acc: vec4f, c: vec3f, a: f32) -> vec4f {
  return vec4f(acc.rgb * (1.0 - a) + c * a, acc.a * (1.0 - a) + a);
}
fn key(cell: vec2f, salt: f32) -> vec2f {
  return cell + vec2f(B.x * 0.173, B.x * 0.311) + vec2f(salt, salt * 0.5);
}

// ---- bed (layer 0) ----
fn noodles(P: vec2f) -> vec4f {
  var acc = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let fk = f32(k);
    let q = rot(fk * 1.3 + B.x * 0.01) * (P - vec2f(0.5));
    let warp = fbm(q * 2.2 + fk * 5.0);
    let s = q.y * 17.0 + warp * 9.0;
    let f = fract(s);
    let wd = 0.7 + 0.22 * h21(vec2f(floor(s), fk + B.x));
    let band = smoothstep(0.0, 0.07, f) * (1.0 - smoothstep(wd - 0.07, wd, f));
    let cover = smoothstep(0.4, 0.54, fbm(q * 3.0 + fk * 13.0 + 7.0));
    let sh = 0.72 + 0.28 * sin(3.14159 * clamp(f / wd, 0.0, 1.0));
    let col = vec3f(0.95, 0.88, 0.7) * sh * (0.9 + 0.2 * vn(q * 90.0));
    acc = over(acc, col, band * cover * 0.96);
  }
  return acc;
}
fn onion(P: vec2f, cell: vec2f, cs: f32) -> vec4f {
  let k = key(cell, 6.0);
  if (h21(k + 6.6) > 0.5) { return vec4f(0.0); }
  let hh = h22(k);
  let c = (cell + 0.2 + 0.6 * hh) * cs;
  let l = P - c;
  let R = 0.05 + 0.03 * h21(k + 2.2);
  let ang = h21(k + 1.7) * 6.2832;
  let arc = smoothstep(-0.1, 0.3, cos(atan2(l.y, l.x) - ang));
  let a = 0.62 * (1.0 - smoothstep(0.0028, 0.0055, abs(length(l) - R))) * arc;
  return vec4f(vec3f(0.95, 0.92, 0.84), a);
}
fn beef(P: vec2f, cell: vec2f, cs: f32) -> vec4f {
  let k = key(cell, 1.0);
  if (h21(k + 3.1) > 0.55) { return vec4f(0.0); }
  let hh = h22(k);
  let c = (cell + 0.25 + 0.5 * hh) * cs;
  let ang = h21(k + 8.7) * 3.14159;
  let l = rot(-ang) * (P - c);
  let ab = vec2f(0.05 + 0.04 * h21(k + 1.3), 0.028 + 0.02 * h21(k + 2.9));
  let q = l / ab;
  let r = length(q);
  let th = atan2(q.y, q.x);
  let w = 1.0 + 0.12 * sin(th * 3.0 + hh.x * 6.0) + 0.07 * sin(th * 5.0 + hh.y * 6.0);
  let a = 1.0 - smoothstep(w - 0.05, w, r);
  if (a <= 0.0) { return vec4f(0.0); }
  let inner = clamp(r / w, 0.0, 1.0);
  var col = mix(vec3f(0.66, 0.24, 0.21), vec3f(0.5, 0.35, 0.3), smoothstep(0.55, 1.0, inner));
  let marb = smoothstep(0.58, 0.72, fbm(l * vec2f(60.0, 9.0) + hh * 30.0));
  col = mix(col, vec3f(0.93, 0.72, 0.66), marb * 0.6);
  col *= 0.8 + 0.3 * (1.0 - inner * inner);
  return vec4f(col, a);
}
fn ball(P: vec2f, cell: vec2f, cs: f32) -> vec4f {
  let k = key(cell, 2.0);
  if (h21(k + 4.4) > 0.22) { return vec4f(0.0); }
  let hh = h22(k);
  let c = (cell + 0.3 + 0.4 * hh) * cs;
  let l = (P - c) / 0.05;
  let r = length(l);
  let a = 1.0 - smoothstep(0.97, 1.0, r);
  if (a <= 0.0) { return vec4f(0.0); }
  let z = sqrt(max(1.0 - r * r, 0.0));
  let lam = 0.35 + 0.65 * clamp(dot(vec3f(l, z), normalize(vec3f(-0.4, -0.5, 0.8))), 0.0, 1.0);
  return vec4f(vec3f(0.5, 0.3, 0.19) * lam * (0.8 + 0.4 * vn(l * 18.0)), a);
}

// ---- garnish (layer 1) ----
fn scallion(P: vec2f, cell: vec2f, cs: f32) -> vec4f {
  let k = key(cell, 3.0);
  if (h21(k + 5.5) > 0.2) { return vec4f(0.0); }
  let hh = h22(k);
  let c = (cell + 0.2 + 0.6 * hh) * cs;
  let R = 0.014 + 0.006 * h21(k + 9.1);
  let r = length(P - c);
  var a = 1.0 - smoothstep(R - 0.0012, R, r);
  if (r < R * 0.55) { a *= 0.18; }
  let col = mix(vec3f(0.2, 0.55, 0.12), vec3f(0.72, 0.86, 0.45), 1.0 - smoothstep(0.55 * R, 0.85 * R, r));
  return vec4f(col, a);
}
fn leaf(P: vec2f, cell: vec2f, cs: f32) -> vec4f {
  let k = key(cell, 4.0);
  if (h21(k + 7.7) > 0.4) { return vec4f(0.0); }
  let hh = h22(k);
  let c = (cell + 0.25 + 0.5 * hh) * cs;
  let ang = h21(k + 3.3) * 6.2832;
  let l = rot(-ang) * (P - c);
  let r = length(l);
  let th = atan2(l.y, l.x);
  let b = (0.03 + 0.02 * hh.x) * (0.72 + 0.28 * cos(3.0 * th)) * (1.0 + 0.18 * sin(7.0 * th + hh.y * 6.0));
  let a = 1.0 - smoothstep(b - 0.0015, b, r);
  if (a <= 0.0) { return vec4f(0.0); }
  let vein = 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.12, abs(sin(th * 1.5 + 0.8)))) * smoothstep(0.0, 0.01, r);
  return vec4f(vec3f(0.12, 0.42, 0.1) * vein * (0.8 + 0.4 * vn(l * 70.0)), a);
}
fn chili(P: vec2f, cell: vec2f, cs: f32) -> vec4f {
  let k = key(cell, 5.0);
  if (h21(k + 2.5) > 0.22) { return vec4f(0.0); }
  let hh = h22(k);
  let c = (cell + 0.25 + 0.5 * hh) * cs;
  let l = P - c;
  let R = 0.02;
  let r = length(l);
  let a = 1.0 - smoothstep(R - 0.0012, R, r);
  if (a <= 0.0) { return vec4f(0.0); }
  var col = vec3f(0.86, 0.1, 0.05);
  if (r < R * 0.72) {
    col = vec3f(0.96, 0.86, 0.56);
    let cellp = floor(l * 260.0);
    if (h21(cellp + hh) > 0.8) { col = vec3f(0.98, 0.95, 0.75); }
  }
  return vec4f(col, a);
}
fn fleck(P: vec2f, cell: vec2f, cs: f32) -> vec4f {
  let k = key(cell, 7.0);
  if (h21(k + 1.1) > 0.5) { return vec4f(0.0); }
  let c = (cell + 0.2 + 0.6 * h22(k)) * cs;
  let r = length(P - c);
  let R = 0.0018 + 0.0022 * h21(k + 4.1);
  return vec4f(vec3f(0.95, 0.72, 0.2), 0.55 * (1.0 - smoothstep(R - 0.0008, R, r)));
}
// eight-pointed star anise, the one that looks like a certain sparkle logo
fn star(P: vec2f, c: vec2f, R: f32, ang: f32) -> vec4f {
  let l = rot(-ang) * (P - c);
  let r = length(l);
  let th = atan2(l.y, l.x);
  let b = R * (0.42 + 0.58 * pow(abs(cos(4.0 * th)), 2.6));
  let a = 1.0 - smoothstep(b - 0.0018, b, r);
  if (a <= 0.0) { return vec4f(0.0); }
  var col = mix(vec3f(0.88, 0.45, 0.3), vec3f(0.6, 0.27, 0.16), smoothstep(0.1, 0.5, r / R));
  col *= 0.9 + 0.2 * vn(l * 120.0);
  if (r < R * 0.2) { col = vec3f(0.35, 0.16, 0.1); }
  return vec4f(col, a);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let P = pos.xy / B.z;
  let rb = length(P - vec2f(0.5));
  if (B.y < 0.5) {
    var base = vec3f(0.36, 0.15, 0.04) * (0.75 + 0.5 * fbm(P * 5.0 + B.x));
    let nd = noodles(P);
    base = base * (1.0 - nd.a) + nd.rgb;
    let g1 = floor(P / 0.2);
    let g2 = floor(P / 0.16);
    let g3 = floor(P / 0.3);
    for (var dx = -1; dx <= 1; dx++) {
      for (var dy = -1; dy <= 1; dy++) {
        let o = vec2f(f32(dx), f32(dy));
        let on = onion(P, g1 + o, 0.2);
        base = base * (1.0 - on.a) + on.rgb * on.a;
      }
    }
    for (var dx = -1; dx <= 1; dx++) {
      for (var dy = -1; dy <= 1; dy++) {
        let o = vec2f(f32(dx), f32(dy));
        let bf = beef(P, g2 + o, 0.16);
        base = base * (1.0 - bf.a) + bf.rgb * bf.a;
        let bl = ball(P, g3 + o, 0.3);
        base = base * (1.0 - bl.a) + bl.rgb * bl.a;
      }
    }
    return vec4f(pow(base, vec3f(2.2)), 1.0);
  }
  var acc = vec4f(0.0);
  let f1 = floor(P / 0.018);
  let s1 = floor(P / 0.065);
  let s2 = floor(P / 0.2);
  let s3 = floor(P / 0.28);
  for (var dx = -1; dx <= 1; dx++) {
    for (var dy = -1; dy <= 1; dy++) {
      let o = vec2f(f32(dx), f32(dy));
      let fl = fleck(P, f1 + o, 0.018);
      acc = over(acc, fl.rgb, fl.a);
    }
  }
  for (var dx = -1; dx <= 1; dx++) {
    for (var dy = -1; dy <= 1; dy++) {
      let o = vec2f(f32(dx), f32(dy));
      let sc = scallion(P, s1 + o, 0.065);
      acc = over(acc, sc.rgb, sc.a);
      let lf = leaf(P, s2 + o, 0.2);
      acc = over(acc, lf.rgb, lf.a);
      let ch = chili(P, s3 + o, 0.28);
      acc = over(acc, ch.rgb, ch.a);
    }
  }
  for (var i = 0; i < 2; i++) {
    let hh = h22(vec2f(B.x * 0.37 + f32(i) * 7.7, 1.5));
    let c = vec2f(0.5) + (hh - 0.5) * 0.7;
    let st = star(P, c, 0.075 - 0.025 * f32(i), hh.x * 6.2832);
    acc = over(acc, st.rgb, st.a);
  }
  let inBowl = 1.0 - smoothstep(0.55, 0.58, rb);
  let col = pow(acc.rgb / max(acc.a, 0.0001), vec3f(2.2));
  return vec4f(col * acc.a * inBowl, acc.a * inBowl);
}
`;

export const MAIN = VS + /* wgsl */ `
struct Uni { v: array<vec4f, 48> };
// v[0] origin.xyz time | v[1] right.xyz aspect | v[2] up.xyz tanHalfFov | v[3] fwd.xyz theta
// v[4] res.xy dof ripple | v[5] depth kf causticGain nShapes | v[6] rig axis
// v[7] ambient.rgb exposure | v[8..19] rig shape box | v[20..31] rig shape radiance, kind
// v[32..43] caustic weight per shape (rgb) | v[44] sum of weights
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var<storage, read> drops: array<vec4f>;
@group(0) @binding(2) var<storage, read> cells: array<u32>;
@group(0) @binding(3) var texBed: texture_2d<f32>;
@group(0) @binding(4) var texGar: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;

const GRID = 40;
const STRIDE = 33u;
const SOFT = 1500.0;   // smooth-union sharpness: single lenses are exact, overlapping ones form a neck

// ---------- the room: a rig of boxes and discs in gnomonic sky coordinates ----------
fn env(d: vec3f) -> vec3f {
  var col = U.v[7].xyz * (0.4 + 0.6 * clamp(d.z, 0.0, 1.0));
  let a = normalize(U.v[6].xyz);
  let ex = normalize(cross(vec3f(0.0, 0.0, 1.0), a));
  let ey = cross(a, ex);
  let cs = dot(d, a);
  if (cs > 0.1) {
    let g = vec2f(dot(d, ex), dot(d, ey)) / cs;
    let n = i32(U.v[5].w);
    for (var i = 0; i < n; i++) {
      let A = U.v[8 + i];
      let Bv = U.v[20 + i];
      let q = g - A.xy;
      var dd = 0.0;
      if (Bv.w < 0.5) {
        let e = abs(q) - A.zw;
        dd = max(e.x, e.y);
      } else {
        dd = length(q) - A.z;
      }
      col += Bv.xyz * (1.0 - smoothstep(-0.006, 0.006, dd));
    }
  }
  return col;
}

// ---------- the oil: a smooth union of thin lenses, with analytic slope and curvature ----------
struct Field { h: f32, g: vec2f, H: vec3f, cov: f32 };   // H = (hxx, hxy, hyy)

fn field(p: vec2f, fw: f32) -> Field {
  var f: Field;
  let cx = i32(floor(p.x * f32(GRID)));
  let cy = i32(floor(p.y * f32(GRID)));
  if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) { return f; }
  let base = u32(cy * GRID + cx) * STRIDE;
  let n = min(cells[base], 32u);
  let theta = U.v[3].w;
  var S = 1.0;
  var sg = vec2f(0.0);
  var sH = vec3f(0.0);
  var cov = 0.0;
  for (var i = 0u; i < n; i++) {
    let id = cells[base + 1u + i] * 4u;
    let d = drops[id];
    let q = p - d.xy;
    let lq = length(q);
    if (lq >= d.w) { continue; }
    // outline: R times (1 + sum of harmonics 2..5 of the angle), area-normalised on the CPU.
    // cos/sin of the multiple angles by recurrence, no trig per pixel.
    let u = q / max(lq, 1e-6);
    let m1 = drops[id + 1u];
    let m2 = drops[id + 2u];
    let c2 = 2.0 * u.x * u.x - 1.0;
    let s2 = 2.0 * u.x * u.y;
    let c3 = u.x * c2 - u.y * s2;
    let s3 = u.y * c2 + u.x * s2;
    let c4 = u.x * c3 - u.y * s3;
    let s4 = u.y * c3 + u.x * s3;
    let c5 = u.x * c4 - u.y * s4;
    let s5 = u.y * c4 + u.x * s4;
    let rho = (1.0 + m1.x * c2 + m1.y * s2 + m1.z * c3 + m1.w * s3 + m2.x * c4 + m2.y * s4 + m2.z * c5 + m2.w * s5) * drops[id + 3u].x;
    let R = d.z;
    let Re = R * max(rho, 0.2);
    let r2 = lq * lq / (Re * Re);
    if (r2 >= 1.0) { continue; }
    let r = sqrt(r2);
    let t = theta * R * 0.5;
    // the edge slope is a hard kink; fade it over one pixel so the rim antialiases
    let c = clamp((1.0 - r) * Re / fw, 0.0, 1.0);
    let hi = t * (1.0 - r2);
    let gi = -2.0 * t * q / (Re * Re) * c;
    let Hi = -2.0 * t / (Re * Re) * c;
    let e = exp(SOFT * hi);
    S += e - 1.0;
    sg += e * gi;
    sH += e * (vec3f(Hi, 0.0, Hi) + SOFT * vec3f(gi.x * gi.x, gi.x * gi.y, gi.y * gi.y));
    cov = max(cov, c);
  }
  f.h = log(S) / SOFT;
  f.g = sg / S;
  let g = f.g;
  f.H = sH / S - SOFT * vec3f(g.x * g.x, g.x * g.y, g.y * g.y);
  f.cov = cov;
  return f;
}

fn ripple(p: vec2f, t: f32) -> vec2f {
  return 0.004 * (vec2f(0.8, 0.6) * cos(dot(p, vec2f(0.8, 0.6)) * 55.0 + t * 1.7)
    + 0.8 * vec2f(-0.5, 0.87) * cos(dot(p, vec2f(-0.5, 0.87)) * 83.0 - t * 2.3)
    + 0.6 * vec2f(0.97, -0.24) * cos(dot(p, vec2f(0.97, -0.24)) * 131.0 + t * 3.1));
}

fn blurSample(tex: texture_2d<f32>, uv: vec2f, rad: f32) -> vec4f {
  let texels = rad * f32(textureDimensions(tex, 0).x);
  let lod = max(log2(texels * 0.7 + 1.0) - 0.5, 0.0);
  var acc = vec4f(0.0);
  for (var i = 0; i < 9; i++) {
    let fi = f32(i) + 0.5;
    let rr = sqrt(fi / 9.0) * rad;
    let a = fi * 2.39996;
    acc += textureSampleLevel(tex, smp, uv + rr * vec2f(cos(a), sin(a)), lod);
  }
  return acc / 9.0;
}

fn soup(p: vec3f, D: vec3f, fw: f32, time: f32, rb: f32) -> vec3f {
  let F = field(p.xy, fw);
  let gw = ripple(p.xy, time) * U.v[4].w;
  let gt = gw * (1.0 - F.cov) + F.g;
  let n = normalize(vec3f(-gt, 1.0));
  // mirror: water everywhere, oil where there is a lens (its own normal, slightly higher F0)
  var Rv = reflect(D, n);
  Rv = normalize(vec3f(Rv.xy, max(Rv.z, 0.02)));
  let cosi = clamp(dot(-D, n), 0.0, 1.0);
  let F0 = mix(0.02, 0.036, F.cov);
  let fres = F0 + (1.0 - F0) * pow(1.0 - cosi, 5.0);
  let refl = env(Rv) * fres;

  // what the lens lets you see: the view ray bent through the oil's own normal
  let eta = mix(1.333, 1.42, F.cov);
  var T = refract(D, n, 1.0 / eta);
  T = normalize(vec3f(T.xy, min(T.z, -0.1)));
  let slantV = T.xy / -T.z;
  let depth = U.v[5].x;
  let dof = U.v[4].z;
  let radBed = dof * depth * 0.05;
  let bed = blurSample(texBed, p.xy + slantV * depth, radBed);
  let gar = blurSample(texGar, p.xy + slantV * depth * 0.1, radBed * 0.2);

  // light reaching the broth: the rig, focused by the lens under this pixel
  var lightSum = U.v[44].xyz;
  if (F.cov > 0.0) {
    lightSum = vec3f(0.0);
    let a = normalize(U.v[6].xyz);
    let ex = normalize(cross(vec3f(0.0, 0.0, 1.0), a));
    let ey = cross(a, ex);
    let kf = U.v[5].y * depth;
    let gain = U.v[5].z;
    let ns = i32(U.v[5].w);
    for (var i = 0; i < ns; i++) {
      let A = U.v[8 + i];
      let Ld = normalize(a + ex * A.x + ey * A.y);
      let tw = refract(-Ld, vec3f(0.0, 0.0, 1.0), 1.0 / 1.333);
      let slantL = tw.xy / -min(tw.z, -0.05);
      // Each light lands a little differently. The true offset throws the spot well outside
      // the drop, so only 5% of it is applied: the caustic stays under its own lens.
      let pl = p.xy + (slantV - slantL) * 0.05;
      let Fl = field(pl, fw);
      var E = 1.0;
      if (Fl.cov > 0.0) {
        let det = (1.0 + kf * Fl.H.x) * (1.0 + kf * Fl.H.z) - kf * kf * Fl.H.y * Fl.H.y;
        let c = clamp(1.0 / max(abs(det), 0.12), 0.0, 6.0);
        E = max(1.0 + gain * (c - 1.0), 0.0);
        E = mix(1.0, E, Fl.cov);
      }
      lightSum += U.v[32 + i].xyz * E;
    }
  }
  let amb = vec3f(0.07, 0.06, 0.05) + U.v[7].xyz * 2.0;
  let lit = amb + lightSum * 0.5;
  let oilTint = mix(vec3f(1.0), vec3f(1.0, 0.86, 0.5), F.cov * 0.6);
  let below = (bed.rgb * (1.0 - gar.a) + gar.rgb) * lit * oilTint * 0.55;
  let wall = mix(0.45, 1.0, 1.0 - smoothstep(0.5, 0.6, rb));
  return refl + below * (1.0 - fres) * wall;
}

fn rim(p: vec3f, D: vec3f, rb: f32, fw: f32) -> vec3f {
  let rad = normalize(p.xy - vec2f(0.5));
  let u = clamp((rb - 0.6) / 0.13, 0.0, 1.0);
  let n = normalize(vec3f(rad * (u - 0.4) * 0.8, 1.0));
  var Rv = reflect(D, n);
  Rv = normalize(vec3f(Rv.xy, max(Rv.z, 0.02)));
  let cosi = clamp(dot(-D, n), 0.0, 1.0);
  let fres = 0.05 + 0.95 * pow(1.0 - cosi, 5.0);
  let lightTint = U.v[44].xyz * 0.35 + U.v[7].xyz * 3.0 + vec3f(0.03);
  let glaze = vec3f(0.75, 0.36, 0.24) * lightTint * (0.7 + 0.3 * (1.0 - u));
  let ceramic = glaze * (1.0 - fres) + env(Rv) * fres;
  let stripe = 0.5 + 0.5 * sin(p.x * 160.0 + 3.0 * sin(p.y * 23.0));
  let table = (vec3f(0.02, 0.013, 0.009) + 0.012 * stripe) * lightTint * 4.0;
  return mix(ceramic, table, smoothstep(0.73, 0.73 + fw * 1.5, rb));
}

fn finish(c: vec3f, ndc: vec2f) -> vec3f {
  let vg = 1.0 - 0.14 * dot(ndc, ndc);
  let x = c * vg;
  let m = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return pow(clamp(m, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let res = U.v[4].xy;
  let ndc = vec2f(pos.x / res.x * 2.0 - 1.0, 1.0 - pos.y / res.y * 2.0);
  let D = normalize(U.v[3].xyz + U.v[1].xyz * (ndc.x * U.v[1].w * U.v[2].w) + U.v[2].xyz * (ndc.y * U.v[2].w));
  let o = U.v[0].xyz;
  let tt = -o.z / min(D.z, -0.02);
  let p = o + D * tt;
  // derivatives before any branching: they need uniform control flow
  let fw = max(max(length(dpdx(p.xy)), length(dpdy(p.xy))), 0.0003);
  let rb = length(p.xy - vec2f(0.5));
  var col = vec3f(0.0);
  if (D.z > -0.03) {
    col = env(D);
  } else if (rb > 0.6) {
    col = rim(p, D, rb, fw);
  } else {
    col = soup(p, D, fw, U.v[0].w, rb);
  }
  return vec4f(finish(col * U.v[7].w, ndc), 1.0);
}
`;
