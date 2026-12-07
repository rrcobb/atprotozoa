import { PLANES, rotateAll, sphereMesh, TYPES, partVerts, uncovered, grade, fabric, client } from "./lib/geom.js";

const $ = id => document.getElementById(id);
const cv = $("view"), ctx = cv.getContext("2d");
const mesh = sphereMesh();
const AXN = ["x", "y", "z", "w"];
const DEFAULT_VIEW = { xy: 0, xz: 0.5, yz: -0.3, xw: 0, yw: 0, zw: 0 };
const KEY = "hyperdress.v1";

let save = { n: 0, best: {} };
try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* private mode: play unsaved */ }

const view = { ...DEFAULT_VIEW };
const garment = [1, 1, 1, 1];
let cl = client(save.n);
let mode = "projection", dragW = false, spin = false, dirty = true;
let delivered = false;
const total = () => Object.values(save.best).reduce((a, b) => a + b, 0);

// --- sliders ---------------------------------------------------------------
function slider(parent, label, min, max, step, val, on) {
  const row = document.createElement("div");
  row.className = "row";
  const l = document.createElement("span"); l.textContent = label;
  const inp = document.createElement("input");
  Object.assign(inp, { type: "range", min, max, step, value: val });
  const out = document.createElement("output");
  const upd = () => { out.textContent = (+inp.value).toFixed(2); };
  inp.addEventListener("input", () => { upd(); on(+inp.value); });
  upd();
  row.append(l, inp, out);
  parent.append(row);
  return { inp, upd };
}
const cutSliders = AXN.map((a, k) => slider($("cut"), a, 0.4, 2.2, 0.01, 1, v => { garment[k] = v; delivered = false; refreshHud(); dirty = true; }));
const rotSliders = PLANES.map(p => slider($("rot"), p, -3.1416, 3.1416, 0.01, view[p], v => { view[p] = v; dirty = true; }));
function syncRot() { PLANES.forEach((p, i) => { rotSliders[i].inp.value = view[p]; rotSliders[i].upd(); }); }

// --- game state ------------------------------------------------------------
const ORDERS = {
  hyperpants: "Wants hyperpants. Two legs, each a little hyperball. “Please, nothing that pinches in w.”",
  hypersundress: "Wants a hypersundress. A bodice and a flared skirt. “Something breezy, in every direction.”",
  hypercoat: "Wants a hypercoat. Torso and two sleeves. “I rotate a lot. The coat has to survive that.”",
};
function loadClient() {
  cl = client(save.n);
  garment.fill(1);
  cutSliders.forEach(s => { s.inp.value = 1; s.upd(); });
  delivered = false;
  $("clientno").textContent = `client #${cl.n + 1}` + (save.best[cl.n] ? ` · best ${"★".repeat(save.best[cl.n])}` : "");
  $("clientname").textContent = cl.name;
  $("order").textContent = ORDERS[cl.type];
  $("verdict").textContent = "";
  $("verdict").className = "verdict";
  $("next").hidden = true;
  refreshHud();
  dirty = true;
}
function refreshHud() {
  $("fabric").textContent = fabric(garment).toFixed(2);
  $("total").textContent = total();
  $("stars").textContent = `${Object.keys(save.best).length} fitted ·`;
  const text = `I've dressed ${Object.keys(save.best).length} clients in four dimensions (${total()}★) in hyperdress. Hyperpants imply hypersundress. https://hyperdress.bisks.net/`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

$("deliver").addEventListener("click", () => {
  const g = grade(cl.body, garment);
  const v = $("verdict");
  if (!g.covered) {
    v.className = "verdict badv";
    v.textContent = `${cl.name} comes out the other side. Cloth too short on: ${g.e.map((e, k) => e < 0 ? AXN[k] : "").filter(Boolean).join(", ")}.`;
    return;
  }
  const prev = save.best[cl.n] || 0;
  if (g.stars > prev) save.best[cl.n] = g.stars;
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* unsaved */ }
  v.className = "verdict good";
  const worst = Math.max(...g.e);
  v.textContent = `${"★".repeat(g.stars)}${"☆".repeat(3 - g.stars)} — fits, with ${(worst * 100).toFixed(0)}% ease on the loosest axis.` + (g.stars < 3 ? " Take it in for a third star." : " Bespoke.");
  $("next").hidden = false;
  $("total").textContent = total();
  refreshHud();
});
$("next").addEventListener("click", () => { save.n = cl.n + 1; try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* unsaved */ } loadClient(); });

// --- controls --------------------------------------------------------------
$("mode").addEventListener("click", () => {
  mode = mode === "projection" ? "slice" : "projection";
  $("mode").textContent = "view: " + mode;
  $("slicebox").hidden = mode !== "slice";
  dirty = true;
});
$("slice").addEventListener("input", () => { $("sliceval").textContent = (+$("slice").value).toFixed(2); dirty = true; });
$("drag").addEventListener("click", () => { dragW = !dragW; $("drag").textContent = "drag: " + (dragW ? "4D (w)" : "3D"); });
$("spin").addEventListener("click", () => { spin = !spin; $("spin").textContent = "spin w: " + (spin ? "on" : "off"); });
$("reset").addEventListener("click", () => { Object.assign(view, DEFAULT_VIEW); syncRot(); dirty = true; });

let last = null;
cv.addEventListener("pointerdown", e => { last = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing"; });
cv.addEventListener("pointerup", () => { last = null; cv.style.cursor = "grab"; });
cv.addEventListener("pointermove", e => {
  if (!last) return;
  const dx = (e.clientX - last[0]) * 0.01, dy = (e.clientY - last[1]) * 0.01;
  last = [e.clientX, e.clientY];
  // plain drag turns the body in 3D; 4D drag turns it through w
  const [h, v] = dragW || e.shiftKey ? ["xw", "yw"] : ["xz", "yz"];
  view[h] = wrap(view[h] + dx);
  view[v] = wrap(view[v] - dy);
  syncRot();
  dirty = true;
});
const wrap = a => a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a;

// --- rendering -------------------------------------------------------------
const D = 4, E = 7; // w-camera and z-camera distances
function toScreen(p) {
  const fw = D / (D - p[3]);
  const x = p[0] * fw, y = p[1] * fw, z = p[2] * fw;
  const fz = E / (E - z);
  const s = cv.height * 0.2;
  return [cv.width / 2 + x * fz * s, cv.height / 2 - y * fz * s, fz, p[3]];
}

// Transformed vertices of every part of a body/garment, per part.
function build(type, scale) {
  return TYPES[type].parts.map(part => partVerts(mesh, part, scale).map(p => rotateAll(p, view)));
}

function drawEdges(vs, color) {
  const pts = vs.map(toScreen);
  const bands = [[], [], []];
  for (let i = 0; i < mesh.edges.length; i += 2) {
    const a = pts[mesh.edges[i]], b = pts[mesh.edges[i + 1]];
    const w = (a[3] + b[3]) / 2;
    bands[w < -0.5 ? 0 : w > 0.5 ? 2 : 1].push(a, b);
  }
  // nearer in w (toward the camera) draws brighter, so rotation through w reads
  const alphas = [0.1, 0.22, 0.4];
  bands.forEach((band, bi) => {
    ctx.beginPath();
    for (let i = 0; i < band.length; i += 2) { ctx.moveTo(band[i][0], band[i][1]); ctx.lineTo(band[i + 1][0], band[i + 1][1]); }
    ctx.strokeStyle = color; ctx.globalAlpha = alphas[bi]; ctx.lineWidth = 1; ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

// Points where mesh edges cross the hyperplane w' = w0.
function sliceDots(vs, w0) {
  const out = [];
  for (let i = 0; i < mesh.edges.length; i += 2) {
    const a = vs[mesh.edges[i]], b = vs[mesh.edges[i + 1]];
    const da = a[3] - w0, db = b[3] - w0;
    if (da * db > 0 || da === db) continue;
    const t = da / (da - db);
    out.push([0, 1, 2].map(k => a[k] + (b[k] - a[k]) * t).concat([0]));
  }
  return out;
}

function dot(p, r, color) {
  const fz = 7 / (7 - p[2]);
  const s = cv.height * 0.2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cv.width / 2 + p[0] * fz * s, cv.height / 2 - p[1] * fz * s, r * fz, 0, 6.2832);
  ctx.fill();
}

function drawAxes() {
  ctx.font = "13px system-ui"; ctx.textAlign = "center";
  AXN.forEach((a, k) => {
    for (const sgn of [-1, 1]) {
      const pa = [0, 0, 0, 0], pb = [0, 0, 0, 0];
      pb[k] = 2.4 * sgn;
      const A = toScreen(rotateAll(pa, view)), B = toScreen(rotateAll(pb, view));
      ctx.strokeStyle = a === "w" ? "#ffd166" : "#8880a8"; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
      for (let t = 1; t <= 2; t++) { // unit ticks: read measurements off these
        const pt = [0, 0, 0, 0]; pt[k] = t * sgn;
        const T = toScreen(rotateAll(pt, view));
        ctx.globalAlpha = 0.7; ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath(); ctx.arc(T[0], T[1], 2.2, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 0.8; ctx.fillStyle = a === "w" ? "#ffd166" : "#b5aed0";
      if (sgn > 0) ctx.fillText(a, B[0], B[1] - 6);
    }
  });
  ctx.globalAlpha = 1;
}

function draw() {
  ctx.clearRect(0, 0, cv.width, cv.height);
  drawAxes();
  const body = build(cl.type, cl.body), gar = build(cl.type, garment);
  const bad = uncovered(mesh, cl.type, cl.body, garment);
  if (mode === "projection") {
    gar.forEach(vs => drawEdges(vs, "#ff6fb5"));
    body.forEach(vs => drawEdges(vs, "#4fd1d9"));
    body.forEach((vs, pi) => bad[pi].forEach(i => { const s = toScreen(vs[i]); dotXY(s, 2.8, "#ff3b3b"); }));
  } else {
    const w0 = +$("slice").value;
    gar.forEach(vs => sliceDots(vs, w0).forEach(p => dot(p, 1.6, "#ff6fb5")));
    body.forEach(vs => sliceDots(vs, w0).forEach(p => dot(p, 1.6, "#4fd1d9")));
    // a body vertex is red only when it is near the slice, so the cut stays honest
    body.forEach((vs, pi) => bad[pi].forEach(i => { if (Math.abs(vs[i][3] - w0) < 0.12) dot(vs[i], 3, "#ff3b3b"); }));
  }
}
function dotXY(s, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 6.2832); ctx.fill(); }

function frame() {
  if (spin) { view.xw = wrap(view.xw + 0.012); syncRot(); dirty = true; }
  if (dirty) { dirty = false; draw(); }
  requestAnimationFrame(frame);
}
loadClient();
requestAnimationFrame(frame);
