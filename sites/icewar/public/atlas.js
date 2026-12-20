// Europa atlas screen, after eu.mino.mobi/map: an imagery/elevation toggle over
// a mosaic, a lat/lon grid, named terrain sites, a local-height readout and a
// distance ruler. The mosaic is procedural (no NASA imagery shipped); the site
// positions are approximate IAU coordinates.
import { MISSIONS } from "./levels.js";

export const AW = 360, AH = 180;
const R = 1561; // Europa radius, km

function h2(x, y, s) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vn(x, y, cell, s) {
  const gx = x / cell, gy = y / cell, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
  const w = Math.ceil(AW / cell);
  const a = h2(x0 % w, y0, s), b = h2((x0 + 1) % w, y0, s), c = h2(x0 % w, y0 + 1, s), d = h2((x0 + 1) % w, y0 + 1, s);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

// height 0..1 and a "ridge" mask (linea) per pixel, computed once
let heights = null, ridge = null;
function build() {
  heights = new Float32Array(AW * AH); ridge = new Float32Array(AW * AH);
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    const hgt = 0.5 * vn(x, y, 40, 1) + 0.3 * vn(x, y, 14, 2) + 0.2 * vn(x, y, 5, 3);
    // lineae: thin bands where a low-frequency field crosses a level
    const l1 = Math.abs(vn(x + 17 * vn(x, y, 30, 8), y, 60, 5) - 0.5);
    const l2 = Math.abs(vn(x, y + 14 * vn(x, y, 30, 9), 45, 6) - 0.5);
    const lin = Math.max(0, 1 - Math.min(l1, l2) / 0.018);
    // chaos blotches: rough bright patches
    const chaos = vn(x, y, 22, 7) > 0.66 ? vn(x, y, 3, 4) : 0;
    heights[y * AW + x] = hgt - lin * 0.12 + chaos * 0.12;
    ridge[y * AW + x] = lin;
  }
}
export function heightAt(x, y) {
  if (!heights) build();
  x = Math.max(0, Math.min(AW - 1, x | 0)); y = Math.max(0, Math.min(AH - 1, y | 0));
  return heights[y * AW + x];
}
// local height in metres relative to the mean sphere, -1200..+1200
export const metres = (h) => Math.round((h - 0.5) * 2400);

export const lonlat = (lat, lonW) => ({ x: (360 - lonW) % 360, y: 90 - lat }); // x counts degrees east of 0°W, so west-positive longitudes run right-to-left
export function site(i) { const m = MISSIONS[i]; const p = lonlat(m.lat, m.lon); return { i, name: m.name, place: m.place, lat: m.lat, lon: m.lon, x: p.x, y: p.y }; }
export const sites = () => MISSIONS.map((_, i) => site(i));

// great-circle distance in km between two canvas points
export function distKm(a, b) {
  const rad = Math.PI / 180;
  const la = (90 - a.y) * rad, lb = (90 - b.y) * rad, dl = (a.x - b.x) * rad;
  const c = Math.sin(la) * Math.sin(lb) + Math.cos(la) * Math.cos(lb) * Math.cos(dl);
  return R * Math.acos(Math.max(-1, Math.min(1, c)));
}

let imgCache = {};
function base(mode) {
  if (imgCache[mode]) return imgCache[mode];
  if (!heights) build();
  const c = document.createElement("canvas"); c.width = AW; c.height = AH;
  const g = c.getContext("2d"), im = g.createImageData(AW, AH);
  for (let i = 0; i < AW * AH; i++) {
    const h = heights[i], r = ridge[i];
    let R_, G, B;
    if (mode === "relief") { // hillshaded imagery: light from the north-west, lineae darkened
      const x = i % AW, y = (i / AW) | 0;
      const gx = heights[y * AW + Math.min(AW - 1, x + 1)] - heights[y * AW + Math.max(0, x - 1)];
      const gy = heights[Math.min(AH - 1, y + 1) * AW + x] - heights[Math.max(0, y - 1) * AW + x];
      const lit = Math.max(0.35, Math.min(1.7, 1 + (-gx - gy) * 7));
      const t = (140 + h * 70) * lit;
      R_ = t * (1 - r * 0.3); G = t * 0.97 * (1 - r * 0.45); B = t * 1.05 * (1 - r * 0.6);
    } else if (mode === "elevation") { // blue (low) → white (high)
      const t = Math.max(0, Math.min(1, h * 1.3 - 0.1));
      R_ = 20 + t * 235; G = 50 + t * 190; B = 110 + t * 130;
    } else {
      const t = 150 + h * 90;
      R_ = t * (1 - r * 0.35) + r * 40; G = t * 0.96 * (1 - r * 0.5) + r * 10; B = t * 1.03 * (1 - r * 0.7);
    }
    im.data[i * 4] = R_; im.data[i * 4 + 1] = G; im.data[i * 4 + 2] = B; im.data[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return (imgCache[mode] = c);
}

// opts: mode, opacity 0..1, current (mission index or -1), unlocked (count), grid, ruler: [p0, p1?], cursor
export function drawAtlas(canvas, o) {
  const g = canvas.getContext("2d");
  g.imageSmoothingEnabled = true;
  g.fillStyle = "#05101c"; g.fillRect(0, 0, AW, AH);
  g.globalAlpha = 1; g.drawImage(base(o.mode === "relief" ? "relief" : "imagery"), 0, 0);
  if (o.mode === "elevation") { g.globalAlpha = o.opacity; g.drawImage(base("elevation"), 0, 0); g.globalAlpha = 1; }
  if (o.grid) {
    g.strokeStyle = "rgba(150,210,255,.28)"; g.lineWidth = 0.5; g.beginPath();
    for (let x = 0; x <= AW; x += 30) { g.moveTo(x, 0); g.lineTo(x, AH); }
    for (let y = 0; y <= AH; y += 30) { g.moveTo(0, y); g.lineTo(AW, y); }
    g.stroke();
  }
  g.font = "7px ui-monospace, monospace";
  for (const s of sites()) {
    const locked = s.i > o.unlocked, cur = s.i === o.current;
    g.fillStyle = locked ? "#5a6b78" : cur ? "#ffd166" : "#7ff0b0";
    g.strokeStyle = "#04101a"; g.lineWidth = 1.5;
    g.beginPath(); g.arc(s.x, s.y, cur ? 4 : 3, 0, 7); g.stroke(); g.fill();
    if (o.names) { g.fillStyle = "#04101a"; g.fillText(s.place, s.x + 6, s.y + 3.5); g.fillStyle = locked ? "#9fb3c2" : "#fff"; g.fillText(s.place, s.x + 5.5, s.y + 3); }
  }
  if (o.ruler && o.ruler.length) {
    g.strokeStyle = "#ffd166"; g.lineWidth = 1; g.setLineDash([3, 2]); g.beginPath();
    g.moveTo(o.ruler[0].x, o.ruler[0].y);
    if (o.ruler[1]) g.lineTo(o.ruler[1].x, o.ruler[1].y);
    g.stroke(); g.setLineDash([]);
    for (const p of o.ruler) { g.fillStyle = "#ffd166"; g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); }
  }
}

// ---------- globe: an orthographic, hillshaded view of the same surface ----------
// view = { lat, lon } is the point at the centre (degrees; lon east-positive, i.e. canvas x).
// Per-pixel inverse projection, so the cost is one pass over the canvas; sites are projected forward.
const D2R = Math.PI / 180;
let gimg = null;
export function drawGlobe(canvas, view, o) {
  if (!heights) build();
  const S = canvas.width, g = canvas.getContext("2d");
  if (!gimg || gimg.width !== S) gimg = g.createImageData(S, S);
  const d = gimg.data, la0 = view.lat * D2R, lo0 = view.lon * D2R, sl0 = Math.sin(la0), cl0 = Math.cos(la0);
  const half = S / 2 - 1;
  const lx = -0.55, ly = 0.6, lz = 0.58; // light from the upper left, towards the viewer
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const u = (px - S / 2 + 0.5) / half, v = (S / 2 - py - 0.5) / half, rho2 = u * u + v * v, i = (py * S + px) * 4;
    if (rho2 > 1) { d[i + 3] = 0; continue; }
    const rho = Math.sqrt(rho2), c = Math.asin(rho), sc = Math.sin(c), cc = Math.cos(c);
    const lat = Math.asin(cc * sl0 + (rho ? (v * sc * cl0) / rho : 0));
    const lon = lo0 + Math.atan2(u * sc, rho * cl0 * cc - v * sl0 * sc);
    const tx = (((lon / D2R) % 360) + 360) % 360, ty = Math.max(0, Math.min(AH - 1, 90 - lat / D2R));
    const x = Math.min(AW - 1, tx | 0), y = ty | 0, k = y * AW + x;
    const h = heights[k], r = ridge[k];
    const gx = heights[y * AW + (x + 1) % AW] - heights[y * AW + (x + AW - 1) % AW];
    const gy = heights[Math.min(AH - 1, y + 1) * AW + x] - heights[Math.max(0, y - 1) * AW + x];
    // sphere normal (u, v, z) tilted by the height gradient: east is +u, north is +v
    let nx = u - gx * 4, ny = v + gy * 4, nz = cc;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const lam = Math.max(0.06, (nx * lx + ny * ly + nz * lz) / nl);
    const t = (150 + h * 90) * lam * 1.25 * (0.55 + 0.45 * cc);
    d[i] = t * (1 - r * 0.3); d[i + 1] = t * 0.97 * (1 - r * 0.45); d[i + 2] = t * 1.06 * (1 - r * 0.6); d[i + 3] = 255;
  }
  g.clearRect(0, 0, S, S);
  g.putImageData(gimg, 0, 0);
  const pts = [];
  for (const s of sites()) {
    const la = s.lat * D2R, dl = s.x * D2R - lo0, cosc = sl0 * Math.sin(la) + cl0 * Math.cos(la) * Math.cos(dl);
    if (cosc <= 0.02) continue;
    const sx = S / 2 + Math.cos(la) * Math.sin(dl) * half, sy = S / 2 - (cl0 * Math.sin(la) - sl0 * Math.cos(la) * Math.cos(dl)) * half;
    const locked = s.i > o.unlocked, cur = s.i === o.current;
    g.fillStyle = locked ? "#5a6b78" : cur ? "#ffd166" : "#7ff0b0"; g.strokeStyle = "#04101a"; g.lineWidth = 1.5;
    g.beginPath(); g.arc(sx, sy, cur ? 5 : 3.5, 0, 7); g.stroke(); g.fill();
    if (o.names) { g.font = "10px ui-monospace, monospace"; g.fillStyle = "#04101a"; g.fillText(s.place, sx + 8, sy + 4); g.fillStyle = "#fff"; g.fillText(s.place, sx + 7.5, sy + 3.5); }
    pts.push({ i: s.i, x: sx, y: sy });
  }
  g.strokeStyle = "rgba(150,210,255,.35)"; g.lineWidth = 1; g.beginPath(); g.arc(S / 2, S / 2, half, 0, 7); g.stroke();
  return pts; // screen positions of the visible sites, for hit-testing
}
