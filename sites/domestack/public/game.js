// domestack: rock-stacking on a giant dome. Pieces are convex polygons dropped
// straight down; a landed piece is stable if the centre of mass of it plus
// everything stacked on it sits over its support span (the x-range of its contact
// points). That's a statics check, not a full rigid-body sim, so it is fast,
// deterministic and never jitters.
const W = 800, H = 640;
const HEAD_CX = 400, HEAD_BASE = 640, HEAD_RX = 212, HEAD_RY = 236;
const EGG_TAPER = 0.2;      // dome narrows toward the crown by this fraction: wide at the brow, egg-pointed on top
const CONTACT_EPS = 2.5;   // px: how close to the lowest point counts as touching
const TOL = 3;             // px: slack on each side of the support span
const MAX_SLOPE = 0.85;    // tan(~40deg): steeper support surface and a rock slides
const PX_PER_CM = 8;
const STRIKES_MAX = 3;
const EGG_EVERY = 6;

const $ = id => document.getElementById(id);
const cv = $("c"), ctx = cv.getContext("2d");

let bodies, debris, hover, state, cam, camTarget, strikes, pieceNo, nextPiece, best, msgTimer, gameOver, landing, eggsUp;

// ---------- geometry ----------
function hull(pts) {
  pts = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  const up = [];
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  a /= 2;
  return { x: cx / (6 * a), y: cy / (6 * a), area: Math.abs(a) };
}
const rand = (a, b) => a + Math.random() * (b - a);

function makePiece(egg) {
  let pts;
  if (egg) {
    pts = [];
    const n = 16, rx = 24, ry = 31;
    for (let i = 0; i < n; i++) {
      const t = i / n * Math.PI * 2, s = Math.sin(t);
      // egg: fatter at the bottom half
      pts.push({ x: Math.cos(t) * rx * (1 - 0.12 * -s), y: s * ry });
    }
  } else {
    const rx = rand(26, 58), ry = rand(14, 30), n = 9, raw = [];
    for (let i = 0; i < n; i++) {
      const t = rand(0, Math.PI * 2), k = rand(0.8, 1.05);
      raw.push({ x: Math.cos(t) * rx * k, y: Math.sin(t) * ry * k });
    }
    pts = hull(raw);
    if (pts.length < 4) return makePiece(false);
  }
  const c = centroid(pts);
  const local = pts.map(p => ({ x: p.x - c.x, y: p.y - c.y }));
  const tone = egg ? null : Math.floor(rand(0, 5));
  return { egg, local, area: c.area, tone };
}
const ROCK_COLORS = ["#8a8f98", "#7b7468", "#9a8f80", "#6f7a80", "#85796f"];

function worldPoly(piece, x, y, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return piece.local.map(p => ({ x: x + p.x * c - p.y * s, y: y + p.x * s + p.y * c }));
}

function headPoly() {
  const pts = [];
  for (let i = 0; i <= 80; i++) {
    const t = Math.PI + (i / 80) * Math.PI;
    const up = -Math.sin(t); // 0 at the brow line, 1 at the crown
    pts.push({ x: HEAD_CX + Math.cos(t) * HEAD_RX * (1 - EGG_TAPER * up), y: HEAD_BASE + Math.sin(t) * HEAD_RY });
  }
  return pts; // open dome arc, left to right; closed by the final edge below
}

// y of the top surface of a polygon at x (smallest y), or null
function topY(poly, x) {
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (a.x === b.x) continue;
    const lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
    if (x < lo || x > hi) continue;
    const y = a.y + (x - a.x) / (b.x - a.x) * (b.y - a.y);
    if (best === null || y < best) best = y;
  }
  return best;
}
function yAt(a, b, x) { return a.y + (x - a.x) / (b.x - a.x) * (b.y - a.y); }

// Where does `poly` come to rest if dropped straight down onto `bodies`?
function resolveDrop(poly, bodies) {
  const recs = [];
  for (const B of bodies) {
    const bp = B.poly;
    for (const v of poly) {
      for (let i = 0; i < bp.length; i++) {
        const a = bp[i], b = bp[(i + 1) % bp.length];
        if (a.x === b.x || v.x < Math.min(a.x, b.x) || v.x > Math.max(a.x, b.x)) continue;
        const g = yAt(a, b, v.x) - v.y;
        if (g >= -0.5) recs.push({ g, x: v.x, B });
      }
    }
    for (const u of bp) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if (a.x === b.x || u.x < Math.min(a.x, b.x) || u.x > Math.max(a.x, b.x)) continue;
        const g = u.y - yAt(a, b, u.x);
        if (g >= -0.5) recs.push({ g, x: u.x, B });
      }
    }
  }
  if (!recs.length) return null;
  let d = Infinity;
  for (const r of recs) if (r.g < d) d = r.g;
  const contacts = recs.filter(r => r.g <= d + CONTACT_EPS);
  return { d, contacts };
}

// ---------- game state ----------
function reset() {
  const head = { id: 0, head: true, poly: headPoly(), mass: 1e9, cx: HEAD_CX, parent: null, children: [] };
  bodies = [head];
  debris = [];
  hover = { x: HEAD_CX, ang: 0 };
  state = "hover";
  cam = 0; camTarget = 0;
  strikes = 0; pieceNo = 0; eggsUp = 0; gameOver = false; landing = null;
  nextPiece = makePiece(false);
  current = null;
  spawn();
  $("over").hidden = true;
  say("");
  updateHud();
}
let current = null;
function spawn() {
  current = nextPiece;
  pieceNo++;
  nextPiece = makePiece(pieceNo % EGG_EVERY === EGG_EVERY - 1);
  hover.ang = 0;
  $("next").textContent = nextPiece.egg ? "egg 🥚" : "rock";
}

function stackTop() {
  let t = HEAD_BASE - HEAD_RY;
  for (const b of bodies) for (const p of b.poly) if (p.y < t) t = p.y;
  return t;
}
function heightCm() { return Math.max(0, Math.round((HEAD_BASE - HEAD_RY - stackTop()) / PX_PER_CM)); }

function subtree(b) {
  let m = b.mass, mx = b.mass * b.cx;
  for (const c of b.children) { const s = subtree(c); m += s.m; mx += s.mx; }
  return { m, mx };
}
function descendants(b, out = []) { out.push(b); for (const c of b.children) descendants(c, out); return out; }

function checkStack(b) {
  // returns the lowest unstable body in b's ancestor chain, or null
  let bad = null;
  for (let n = b; n && !n.head; n = n.parent) {
    const s = subtree(n), com = s.mx / s.m;
    const half = (n.xr - n.xl) / 2 + TOL, mid = (n.xl + n.xr) / 2;
    n.margin = Math.max(0, 1 - Math.abs(com - mid) / half);
    n.comOff = com - mid;
    if (Math.abs(com - mid) > half) bad = n; // keep walking: the lowest failing body wins
  }
  return bad;
}

function startDrop() {
  if (state !== "hover" || gameOver) return;
  const poly = worldPoly(current, hover.x, 0, hover.ang);
  const top = stackTop();
  const lowest = Math.max(...poly.map(p => p.y));
  const startY = Math.min(cam + 70, top - 140 - lowest + 0);
  const placed = poly.map(p => ({ x: p.x, y: p.y + startY }));
  const res = resolveDrop(placed, bodies);
  landing = { piece: current, x: hover.x, ang: hover.ang, y0: startY, res, t: 0 };
  landing.dist = res ? res.d : (cam + H + 200) - startY;
  landing.dur = Math.sqrt(2 * Math.max(landing.dist, 1) / 1800);
  state = "drop";
}

function land() {
  const L = landing, piece = L.piece;
  if (!L.res) { // missed everything
    shedPiece(piece, L.x, L.y0 + L.dist, L.ang, 0);
    say("missed the dome entirely.");
    next();
    return;
  }
  const y = L.y0 + L.res.d;
  const poly = worldPoly(piece, L.x, y, L.ang);
  const cs = L.res.contacts;
  let xl = Infinity, xr = -Infinity;
  for (const c of cs) { xl = Math.min(xl, c.x); xr = Math.max(xr, c.x); }
  // parent: the supporting body whose contact is nearest the piece's centre
  let par = cs[0];
  for (const c of cs) if (Math.abs(c.x - L.x) < Math.abs(par.x - L.x)) par = c;
  const parent = par.B;
  const body = { id: pieceNo + Math.random(), piece, poly, cx: L.x, cy: y, ang: L.ang, mass: piece.area, parent, children: [], xl, xr, margin: 1, comOff: 0, phase: Math.random() * 6 };
  // slope the contact sits on
  const mid = (xl + xr) / 2;
  const y1 = topY(parent.poly, mid - 6), y2 = topY(parent.poly, mid + 6);
  const slope = y1 === null || y2 === null ? 9 : (y2 - y1) / 12;
  bodies.push(body);
  parent.children.push(body);
  if (Math.abs(slope) > MAX_SLOPE) {
    topple([body], slope > 0 ? 1 : -1);
    say("too steep, it slid right off.");
    return next();
  }
  const bad = checkStack(body);
  if (bad) {
    const grp = descendants(bad);
    const dir = bad.comOff >= 0 ? 1 : -1;
    topple(grp, dir);
    say(grp.length > 1 ? `the whole stack came down (${grp.length} pieces).` : "it toppled.");
  } else if (piece.egg) {
    say("egg is up. don't breathe.");
  }
  next();
}

function topple(group, dir) {
  const set = new Set(group);
  for (const b of group) {
    if (b.parent) b.parent.children = b.parent.children.filter(c => !set.has(c));
    bodies.splice(bodies.indexOf(b), 1);
    debris.push({ poly: b.poly, piece: b.piece, vx: dir * rand(60, 160), vy: rand(-80, 0), w: dir * rand(1, 4), cx: b.cx, cy: b.cy, cleanup: false });
  }
  strikes++;
  if (strikes >= STRIKES_MAX) endGame();
}
function shedPiece(piece, x, y, ang, dir) {
  debris.push({ poly: worldPoly(piece, x, y, ang), piece, vx: dir * 40, vy: 0, w: 1, cx: x, cy: y });
}

function next() {
  updateHud();
  if (gameOver) { state = "over"; return; }
  spawn();
  state = "hover";
}

function endGame() {
  gameOver = true;
  const h = heightCm();
  $("overtxt").textContent = `three strikes. you left it ${h} cm tall with ${eggsUp} egg${eggsUp === 1 ? "" : "s"} standing.`;
  const text = `I stacked rocks ${h} cm high on a very large forehead${eggsUp ? " (" + eggsUp + " egg" + (eggsUp === 1 ? "" : "s") + " up)" : ""} 🪨🥚 https://domestack.bisks.net/`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
  $("over").hidden = false;
}

function updateHud() {
  const h = heightCm();
  eggsUp = bodies.filter(b => b.piece && b.piece.egg).length;
  if (h > best) { best = h; try { localStorage.setItem("domestack.best", String(best)); } catch {} }
  $("height").textContent = h;
  $("best").textContent = best;
  $("strikes").textContent = strikes;
  $("eggs").textContent = eggsUp;
}
function say(t) { $("msg").textContent = t; }

// ---------- input ----------
function toWorldX(e) {
  const r = cv.getBoundingClientRect();
  return (e.clientX - r.left) / r.width * W;
}
const clampX = x => Math.max(50, Math.min(W - 50, x));
cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); hover.x = clampX(toWorldX(e)); });
cv.addEventListener("pointermove", e => { hover.x = clampX(toWorldX(e)); });
cv.addEventListener("pointerup", e => { hover.x = clampX(toWorldX(e)); startDrop(); });
cv.addEventListener("wheel", e => { e.preventDefault(); rotate(e.deltaY > 0 ? 1 : -1); }, { passive: false });
function rotate(d) { hover.ang += d * Math.PI / 12; }
$("rotL").addEventListener("click", () => rotate(-1));
$("rotR").addEventListener("click", () => rotate(1));
$("drop").addEventListener("click", startDrop);
$("restart").addEventListener("click", reset);
addEventListener("keydown", e => {
  if (e.key === "q" || e.key === "Q") rotate(-1);
  else if (e.key === "e" || e.key === "E") rotate(1);
  else if (e.key === "ArrowLeft") { hover.x = clampX(hover.x - 10); e.preventDefault(); }
  else if (e.key === "ArrowRight") { hover.x = clampX(hover.x + 10); e.preventDefault(); }
  else if (e.key === " " || e.key === "Enter" || e.key === "ArrowDown") { if (document.activeElement && document.activeElement.tagName === "BUTTON") return; e.preventDefault(); startDrop(); }
});

// ---------- drawing ----------
function pathPoly(poly) {
  ctx.beginPath();
  poly.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath();
}
function drawPiece(piece, poly, cx, cy, alpha = 1, wob = 0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  if (wob) { ctx.translate(cx, cy + piece.local.reduce((m, p) => Math.max(m, p.y), 0)); ctx.rotate(wob); ctx.translate(-cx, -(cy + piece.local.reduce((m, p) => Math.max(m, p.y), 0))); }
  pathPoly(poly);
  ctx.fillStyle = piece.egg ? "#f6ead2" : ROCK_COLORS[piece.tone];
  ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = piece.egg ? "#c9b48a" : "#3b3f45"; ctx.stroke();
  // highlight facet
  ctx.save(); pathPoly(poly); ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,.22)";
  ctx.beginPath(); ctx.ellipse(cx - 8, cy - 8, 18, 10, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#6fb6e0"); g.addColorStop(1, "#cfe9f2");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff6c9"; ctx.beginPath(); ctx.arc(660, 110 - cam * 0.05, 36, 0, Math.PI * 2); ctx.fill();
  const sy = 470 - cam * 0.2;
  ctx.fillStyle = "#3f8fb5"; ctx.fillRect(0, sy, W, H);
  ctx.fillStyle = "#e9d9a6"; ctx.fillRect(0, sy + 110 - cam * 0.1, W, H);
}

function drawHead() {
  const top = HEAD_BASE - HEAD_RY;
  ctx.save();
  // ears
  ctx.fillStyle = "#e8b48f";
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(HEAD_CX + sx * (HEAD_RX - 2), HEAD_BASE - 30, 20, 38, 0, 0, Math.PI * 2); ctx.fill(); }
  // dome
  const g = ctx.createRadialGradient(HEAD_CX - 60, top + 40, 10, HEAD_CX, HEAD_BASE, HEAD_RX);
  g.addColorStop(0, "#ffe3c9"); g.addColorStop(0.5, "#f2bf9a"); g.addColorStop(1, "#d99a74");
  ctx.fillStyle = g;
  ctx.beginPath(); pathPoly(headPoly()); ctx.fill();
  // gleam
  ctx.fillStyle = "rgba(255,255,255,.55)";
  ctx.beginPath(); ctx.ellipse(HEAD_CX - 70, top + 55, 46, 16, -0.5, 0, Math.PI * 2); ctx.fill();
  // forehead creases
  ctx.strokeStyle = "rgba(150,90,60,.35)"; ctx.lineWidth = 3; ctx.lineCap = "round";
  for (const y of [HEAD_BASE - 95, HEAD_BASE - 75]) { ctx.beginPath(); ctx.moveTo(HEAD_CX - 90, y); ctx.quadraticCurveTo(HEAD_CX, y - 12, HEAD_CX + 90, y); ctx.stroke(); }
  // brows and eyes
  ctx.strokeStyle = "#5a3b2a"; ctx.lineWidth = 7;
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(HEAD_CX + sx * 30, HEAD_BASE - 40); ctx.lineTo(HEAD_CX + sx * 110, HEAD_BASE - 46); ctx.stroke(); }
  ctx.fillStyle = "#fff";
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(HEAD_CX + sx * 70, HEAD_BASE - 6, 24, 15, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = "#2a2018";
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(HEAD_CX + sx * 70, HEAD_BASE - 6, 8, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

function draw(t) {
  drawBackground();
  ctx.save();
  ctx.translate(0, -cam);
  drawHead();
  for (const b of bodies) {
    if (b.head) continue;
    const wob = Math.sin(t / 220 + b.phase) * 0.05 * Math.pow(1 - b.margin, 2) * (b.children.length ? 1 : 0.6);
    drawPiece(b.piece, b.poly, b.cx, b.cy, 1, wob);
  }
  for (const d of debris) drawPiece(d.piece, d.poly, d.cx, d.cy, 1);
  if (state === "hover" && current) {
    const hy = Math.min(cam + 70, stackTop() - 140);
    const poly = worldPoly(current, hover.x, hy, hover.ang);
    const lowest = Math.max(...poly.map(p => p.y));
    const res = resolveDrop(poly, bodies);
    if (res) { // ghost at the landing spot
      const gp = poly.map(p => ({ x: p.x, y: p.y + res.d }));
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = "rgba(20,30,40,.55)"; ctx.lineWidth = 2; pathPoly(gp); ctx.stroke(); ctx.restore();
    }
    drawPiece(current, poly, hover.x, hy, 1);
  } else if (state === "drop" && landing) {
    const t2 = Math.min(landing.t, landing.dur), y = landing.y0 + 0.5 * 1800 * t2 * t2;
    drawPiece(landing.piece, worldPoly(landing.piece, landing.x, y, landing.ang), landing.x, y, 1);
  }
  ctx.restore();
  if (gameOver) {
    ctx.fillStyle = "rgba(10,20,30,.45)"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff"; ctx.font = "bold 54px system-ui,sans-serif"; ctx.textAlign = "center";
    ctx.fillText("game over", W / 2, H / 2);
  }
}

// ---------- loop ----------
let last = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  if (state === "drop" && landing) {
    landing.t += dt;
    if (landing.t >= landing.dur) { const l = landing; state = "settle"; land(); if (state === "settle") state = "hover"; void l; }
  }
  for (const d of debris) {
    d.vy += 900 * dt;
    const dx = d.vx * dt, dy = d.vy * dt, a = d.w * dt, c = Math.cos(a), s = Math.sin(a);
    for (const p of d.poly) {
      const rx = p.x - d.cx, ry = p.y - d.cy;
      p.x = d.cx + dx + rx * c - ry * s;
      p.y = d.cy + dy + rx * s + ry * c;
    }
    d.cx += dx; d.cy += dy;
  }
  debris = debris.filter(d => d.cy < cam + H + 300 + 2000 && d.cy < HEAD_BASE + 400);
  camTarget = Math.min(0, stackTop() - 300);
  cam += (camTarget - cam) * Math.min(1, dt * 4);
  draw(now);
  requestAnimationFrame(frame);
}

try { best = Number(localStorage.getItem("domestack.best")) || 0; } catch { best = 0; }
reset();
requestAnimationFrame(frame);
