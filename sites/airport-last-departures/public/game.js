// Airport of Last Departures: the painting is the level. Coordinates are in
// source-painting pixels (896x1344); the displayed file is a 2x resample.
const W = 896, H = 1344;
const MASK_W = 224, MASK_H = 336;      // darkness mask at 1/4 scale
const DARK = 30;                        // luminance under this is smoke/chasm
const START = { x: 705, y: 1285 };
const CHECKPOINTS = [1285, 1010, 760, 520, 330];  // ledges: respawn at the highest one reached
const GOAL = { x: 600, y: 140 };        // the planes along the summit, right side

const cv = document.getElementById('stage');
const ctx = cv.getContext('2d');
const $ = (id) => document.getElementById(id);

const img = new Image();
let mask = null;
let ready = false;

const st = {
  mode: 'intro',       // intro | play | look | won
  x: START.x, y: START.y,
  grip: 100, falls: 0, hits: 0, best: START.y, cp: 0,
  t: 0, started: 0,
  camX: START.x, camY: START.y - 60, zoom: 3,
  items: [], spawn: 0, shake: 0,
  keys: new Set(), ptr: null, drag: null,
};

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(innerWidth * dpr);
  cv.height = Math.round(innerHeight * dpr);
  st.dpr = dpr;
  st.baseZoom = Math.max(cv.width / 300, 2);     // ~300 painting px across in play
  st.minZoom = Math.max(cv.width / W, cv.height / H); // fits the whole painting in look mode
  if (!st.zoom || st.mode !== 'look') st.zoom = st.baseZoom;
}
addEventListener('resize', resize);

img.onload = () => {
  const c = document.createElement('canvas');
  c.width = MASK_W; c.height = MASK_H;
  const m = c.getContext('2d', { willReadFrequently: true });
  m.drawImage(img, 0, 0, MASK_W, MASK_H);
  const d = m.getImageData(0, 0, MASK_W, MASK_H).data;
  mask = new Uint8Array(MASK_W * MASK_H);
  for (let i = 0; i < mask.length; i++) {
    const lum = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    mask[i] = lum < DARK ? 1 : 0;
  }
  buildGreebles();
  ready = true;
};
img.src = 'painting.jpg';

function isDark(x, y) {
  if (!mask) return false;
  const mx = Math.floor(x / 4), my = Math.floor(y / 4);
  if (mx < 0 || my < 0 || mx >= MASK_W || my >= MASK_H) return true;
  return mask[my * MASK_W + mx] === 1;
}
// the player's body covers a few mask cells: need two of three samples dark to fall
function inVoid(x, y) {
  return (isDark(x, y) + isDark(x - 3, y + 2) + isDark(x + 3, y + 2)) >= 2;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.opacity = 1;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.style.opacity = 0), 1800);
}
function flash(a = 0.5) {
  const f = $('flash');
  f.style.transition = 'none'; f.style.opacity = a;
  requestAnimationFrame(() => { f.style.transition = 'opacity .4s'; f.style.opacity = 0; });
}

function reset(full) {
  st.x = START.x; st.y = START.y; st.grip = 100; st.items = [];
  if (full) { st.falls = 0; st.hits = 0; st.best = START.y; st.cp = 0; st.t = 0; }
  else { st.x = 705; st.y = CHECKPOINTS[st.cp]; }
  if (!full && st.cp > 0) st.x = checkpointX(st.cp);
  st.camX = st.x; st.camY = st.y - 60;
}
// x of the ledge to respawn on, taken from the nearest solid column left of x=780
function checkpointX(i) {
  const y = CHECKPOINTS[i];
  for (let x = 780; x > 0; x -= 4) if (!isDark(x, y) && !isDark(x - 8, y) && !isDark(x + 6, y)) return x;
  return START.x;
}

function die(why) {
  st.falls++; flash(0.7); st.shake = 0.4;
  toast(why);
  reset(false);
}

function setMode(m) {
  st.mode = m;
  $('intro').hidden = m !== 'intro';
  $('win').hidden = m !== 'won';
  if (m !== 'look') showSpot(null);
  $('modeBtn').textContent = m === 'look' ? '🧗 back to climbing' : '🔍 look closer';
  if (m === 'look') { st.zoom = Math.max(st.minZoom, st.baseZoom * 0.6); }
  if (m === 'play') { st.zoom = st.baseZoom; st.camX = st.x; st.camY = st.y - 60; if (!st.started) st.started = performance.now(); }
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  st.keys.add(k);
  if (k === 'l') toggleLook();
});
addEventListener('keyup', (e) => st.keys.delete(e.key.toLowerCase()));

function ptrPos(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * st.dpr, y: (e.clientY - r.top) * st.dpr };
}
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  const p = ptrPos(e);
  if (st.mode === 'look') st.drag = { px: p.x, py: p.y };
  else if (st.mode === 'play') st.ptr = p;
});
cv.addEventListener('pointermove', (e) => {
  const p = ptrPos(e);
  if (st.mode === 'look' && st.drag) {
    st.camX -= (p.x - st.drag.px) / st.zoom;
    st.camY -= (p.y - st.drag.py) / st.zoom;
    st.drag = { px: p.x, py: p.y };
  } else if (st.ptr) st.ptr = p;
});
const endPtr = () => { st.ptr = null; st.drag = null; };
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', (e) => {
  if (st.mode !== 'look') return;
  e.preventDefault();
  const p = ptrPos(e);
  const wx = st.camX + (p.x - cv.width / 2) / st.zoom;
  const wy = st.camY + (p.y - cv.height / 2) / st.zoom;
  st.zoom = Math.min(14, Math.max(st.minZoom, st.zoom * Math.exp(-e.deltaY * 0.0015)));
  st.camX = wx - (p.x - cv.width / 2) / st.zoom;
  st.camY = wy - (p.y - cv.height / 2) / st.zoom;
}, { passive: false });
// two-finger pinch in look mode
const touches = new Map();
cv.addEventListener('pointerdown', (e) => touches.set(e.pointerId, ptrPos(e)));
cv.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId)) return;
  const before = [...touches.values()];
  touches.set(e.pointerId, ptrPos(e));
  if (touches.size === 2 && st.mode === 'look') {
    const after = [...touches.values()];
    const d0 = Math.hypot(before[0].x - before[1].x, before[0].y - before[1].y);
    const d1 = Math.hypot(after[0].x - after[1].x, after[0].y - after[1].y);
    if (d0 > 0) st.zoom = Math.min(14, Math.max(st.minZoom, st.zoom * d1 / d0));
  }
});
const dropTouch = (e) => touches.delete(e.pointerId);
cv.addEventListener('pointerup', dropTouch);
cv.addEventListener('pointercancel', dropTouch);



// ---------- greebles ----------
// Invented detail, drawn as vectors over the painting so it stays sharp at any
// zoom: tiny imps, bird-headed clerks, eyes that follow you, vents, bags, signs
// and crawlers. Placement is seeded (same airport every visit) and only lands on
// painted solid ground, using the same darkness mask the climb uses.
const GREEBLE_COUNT = 1100;           // a density choice: ~1 per 1100 painting px, enough to read as texture without hiding the painting
const KINDS = ['imp', 'imp', 'imp', 'bird', 'eye', 'eye', 'bag', 'vent', 'sign', 'crawler', 'crawler'];
const SIGNS = ['UP', '?', 'EXIT', '9B', 'GATE 0', 'SORRY', '↑', 'LOST', '404', 'WAIT'];
let greebles = [];
let greebleOn = true;
function rng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function solidAround(x, y) {
  return !isDark(x, y) && !isDark(x - 6, y) && !isDark(x + 6, y) && !isDark(x, y - 6) && !isDark(x, y + 6);
}
function buildGreebles() {
  const r = rng(1566);                // Bosch died in 1516; this is a nearby number
  greebles = [];
  for (let tries = 0; greebles.length < GREEBLE_COUNT && tries < GREEBLE_COUNT * 40; tries++) {
    const x = r() * W, y = r() * H;
    if (!solidAround(x, y)) continue;
    greebles.push({
      x, y, kind: KINDS[Math.floor(r() * KINDS.length)],
      s: 0.8 + r() * 0.9, ph: r() * 6.28, hue: Math.floor(r() * 360),
      flip: r() < 0.5 ? -1 : 1, txt: SIGNS[Math.floor(r() * SIGNS.length)],
    });
  }
}
function drawGreeble(g, now, lookX, lookY) {
  const t = now / 1000 + g.ph;
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(g.s * g.flip, g.s);
  ctx.lineWidth = 0.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = '#120a05';
  if (g.kind === 'imp') {
    const w = Math.sin(t * 4) * 1.2;
    ctx.fillStyle = `hsl(${g.hue % 60 + 10} 45% 55%)`;
    ctx.beginPath(); ctx.ellipse(0, -2, 1.4, 2, 0, 0, 7); ctx.fill(); ctx.stroke();            // body
    ctx.beginPath(); ctx.arc(0, -4.8, 1.2, 0, 7); ctx.fill(); ctx.stroke();                    // head
    ctx.beginPath(); ctx.moveTo(-1.2, -2.5); ctx.lineTo(-2.6, -4.5 + w); ctx.moveTo(1.2, -2.5); ctx.lineTo(2.6, -4.5 - w);
    ctx.moveTo(-0.6, -0.2); ctx.lineTo(-1.2, 1.4); ctx.moveTo(0.6, -0.2); ctx.lineTo(1.2, 1.4); ctx.stroke(); // arms waving, legs
  } else if (g.kind === 'bird') {
    const nod = Math.sin(t * 2.2) * 0.25;
    ctx.fillStyle = '#4b3a2a';
    ctx.beginPath(); ctx.moveTo(-1.6, 1.5); ctx.lineTo(-1, -3); ctx.lineTo(1, -3); ctx.lineTo(1.6, 1.5); ctx.closePath(); ctx.fill(); ctx.stroke(); // robe
    ctx.save(); ctx.translate(0, -4); ctx.rotate(nod);
    ctx.fillStyle = '#ddd0b0';
    ctx.beginPath(); ctx.arc(0, 0, 1.3, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d99a2b';
    ctx.beginPath(); ctx.moveTo(1, -0.3); ctx.lineTo(3.6, 0.4); ctx.lineTo(1, 0.9); ctx.closePath(); ctx.fill(); ctx.stroke(); // beak
    ctx.fillStyle = '#120a05'; ctx.beginPath(); ctx.arc(0.3, -0.3, 0.25, 0, 7); ctx.fill();
    ctx.restore();
  } else if (g.kind === 'eye') {
    const dx = lookX - g.x, dy = lookY - g.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 40) * 0.9;
    const blink = Math.sin(t * 0.7) > 0.96 ? 0.15 : 1;
    ctx.fillStyle = '#efe4c8';
    ctx.beginPath(); ctx.ellipse(0, 0, 2.8, 1.8 * blink, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = `hsl(${g.hue} 55% 35%)`;
    ctx.beginPath(); ctx.arc(dx / d * k, dy / d * k * blink, 0.9, 0, 7); ctx.fill();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(dx / d * k, dy / d * k * blink, 0.4, 0, 7); ctx.fill();
  } else if (g.kind === 'bag') {
    ctx.fillStyle = `hsl(${[28, 12, 48, 200][g.hue % 4]} 55% 36%)`;
    ctx.fillRect(-2.2, -3, 4.4, 3); ctx.strokeRect(-2.2, -3, 4.4, 3);
    ctx.strokeStyle = '#d8c28a'; ctx.beginPath(); ctx.moveTo(-0.8, -3); ctx.lineTo(-0.8, -4); ctx.lineTo(0.8, -4); ctx.lineTo(0.8, -3); ctx.stroke();
  } else if (g.kind === 'vent') {
    ctx.fillStyle = '#5b5348';
    ctx.fillRect(-2, -3, 4, 3); ctx.strokeRect(-2, -3, 4, 3);
    ctx.strokeStyle = '#2a241d'; ctx.beginPath(); ctx.moveTo(-1.2, -2.2); ctx.lineTo(1.2, -2.2); ctx.moveTo(-1.2, -1.2); ctx.lineTo(1.2, -1.2); ctx.stroke();
    const rise = (t * 0.6) % 1;                                                               // a puff of exhaust drifts up and fades
    ctx.fillStyle = `rgba(60,45,30,${0.6 * (1 - rise)})`;
    ctx.beginPath(); ctx.arc(Math.sin(t * 2) * 0.8, -3.5 - rise * 6, 0.8 + rise * 1.4, 0, 7); ctx.fill();
  } else if (g.kind === 'sign') {
    ctx.strokeStyle = '#2a1d12'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -4); ctx.stroke();
    ctx.fillStyle = '#e9d9a0'; ctx.strokeStyle = '#120a05';
    ctx.fillRect(-3, -7, 6, 3); ctx.strokeRect(-3, -7, 6, 3);
    ctx.fillStyle = '#3a1d0d'; ctx.font = '2.2px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.scale(g.flip, 1); ctx.fillText(g.txt, 0, -5.4);
  } else { // crawler: a tiny six-legged thing
    const c = Math.sin(t * 8);
    ctx.strokeStyle = '#1a120a';
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) { ctx.moveTo(i, -1); ctx.lineTo(i + c * 0.7, 0.8); ctx.moveTo(i, -1); ctx.lineTo(i - c * 0.7, -2.8); }
    ctx.stroke();
    ctx.fillStyle = `hsl(${g.hue} 40% 30%)`;
    ctx.beginPath(); ctx.ellipse(0, -1.2, 2, 1, 0, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}
function drawGreebles(now, vx0, vy0, vx1, vy1) {
  // eyes look toward the player while climbing, or toward the view centre in look mode
  const lx = st.mode === 'play' ? st.x : st.camX, ly = st.mode === 'play' ? st.y : st.camY;
  for (const g of greebles) {
    if (g.x < vx0 || g.x > vx1 || g.y < vy0 || g.y > vy1) continue;
    drawGreeble(g, now, lx, ly);
  }
}

// ---------- invented detail ----------
// The painting has no more pixels to give, so the extra detail is made up:
// annotations pinned to places in the picture, shown in look mode. Coordinates
// are painting pixels (896x1344).
const SPOTS = [
  { x: 585, y: 74, t: 'Gate Agent Ibis-7', b: 'Stamps boarding passes with a beak that has not stopped moving since 1974. Every pass is valid. Every flight is "boarding shortly." Has a pension plan; it is also on fire.' },
  { x: 390, y: 81, t: 'Flight 0 to Elsewhere', b: 'The only plane with its tail toward the sky patch. Last call was announced in March. Ground crew insist it is "very nearly" ready.' },
  { x: 202, y: 67, t: 'The Patch of Daylight', b: 'Rumored to be Terminal 1. Nobody who has reached it has filed a review. The lack of complaints is considered encouraging.' },
  { x: 363, y: 437, t: 'The White Bird', b: 'Circles the smoke lazily, unbothered. Passengers believe it is an omen. It is a gull, and it is lost too.' },
  { x: 699, y: 390, t: 'Control Tower (leaning)', b: 'Cleared 4,000 departures this year on paper. The radar screen shows only a single blip, which is the tower itself, falling slowly.' },
  { x: 672, y: 672, t: 'Escalator 9B: UP', b: 'Out of service since the incline. Marked "UP" in four languages and "SORRY" in a fifth. Fastest route to the top if you do not look down.' },
  { x: 403, y: 706, t: 'The Arrivals Fall', b: 'Baggage reclaim, but for the people. Please keep your carry-on with you at all times, and your hands where we can see them clawing.' },
  { x: 228, y: 692, t: 'Duty Free (burning)', b: 'Everything is 40% off. The perfume is helping the fire. Receipts are not accepted, only prayers, and they too are 40% off.' },
  { x: 128, y: 806, t: 'The Security Scanner', b: 'A pile of grey bins abandoned mid-queue. Shoes off, belts off, hope off. The machine beeps for everyone. Nobody has ever been waved through, but nobody has stopped trying.' },
  { x: 222, y: 1109, t: 'Escalator 4A: UP (crowded)', b: 'Passengers walk up the down-moving steps, which is the only direction left. Standing on the right is a hanging offence.' },
  { x: 349, y: 941, t: 'The Carousel', b: 'It coils round the abyss and delivers one bag per hour: always yours, always at the wrong airport.' },
  { x: 665, y: 1190, t: 'The Departures Board', b: 'Reads: DELAYED, DELAYED, DELAYED, CANCELLED, DELAYED, "ON TIME" (flickering, a clear lie), DELAYED. The board has been dark since the incline; the passengers read it anyway.' },
];
let spotsOn = true, openSpot = null;
function spotScreen(s) {
  return { x: cv.width / 2 + (s.x - st.camX) * st.zoom, y: cv.height / 2 + (s.y - st.camY) * st.zoom };
}
function showSpot(s) {
  openSpot = s;
  $('noteT').textContent = s ? s.t : '';
  $('noteB').textContent = s ? s.b : '';
  $('note').hidden = !s;
}
function drawSpots(now) {
  const r = 11 * st.dpr;
  ctx.font = `${12 * st.dpr}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  SPOTS.forEach((s, i) => {
    const p = spotScreen(s);
    if (p.x < -r || p.y < -r || p.x > cv.width + r || p.y > cv.height + r) return;
    const pulse = 0.5 + 0.5 * Math.sin(now / 500 + i);
    ctx.beginPath(); ctx.arc(p.x, p.y, r + pulse * 3 * st.dpr, 0, 7);
    ctx.fillStyle = `rgba(233,196,106,${0.12 + pulse * 0.12})`; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7);
    ctx.fillStyle = s === openSpot ? '#e9c46a' : '#1d140de0'; ctx.fill();
    ctx.lineWidth = 1.5 * st.dpr; ctx.strokeStyle = '#e9c46a'; ctx.stroke();
    ctx.fillStyle = s === openSpot ? '#1d140d' : '#e9c46a';
    ctx.fillText(String(i + 1), p.x, p.y + 1);
  });
}
// a click (not a drag) in look mode opens the pin under the pointer
function spotAt(p) {
  const r = 14 * st.dpr;
  let best = null, bd = r;
  for (const s of SPOTS) { const q = spotScreen(s), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = s; } }
  return best;
}
let downAt = null;
cv.addEventListener('pointerdown', (e) => { downAt = ptrPos(e); });
cv.addEventListener('pointerup', (e) => {
  if (st.mode !== 'look' || !downAt) return;
  const p = ptrPos(e);
  if (Math.hypot(p.x - downAt.x, p.y - downAt.y) < 6 * st.dpr) showSpot(spotAt(p));
  downAt = null;
});
$('greebleBtn').onclick = () => {
  greebleOn = !greebleOn;
  $('greebleBtn').textContent = greebleOn ? '✨ greebles: on' : '✨ greebles: off';
  toast(greebleOn ? `${greebles.length} greebles released` : 'the greebles go still');
};
$('noteX').onclick = () => showSpot(null);

function toggleLook() {
  if (st.mode === 'look') setMode('play');
  else if (st.mode === 'play') setMode('look');
}
$('modeBtn').onclick = () => { if (st.mode === 'intro' || st.mode === 'won') return; toggleLook(); };
$('startBtn').onclick = () => { reset(true); st.started = 0; setMode('play'); };
$('lookBtn').onclick = () => { setMode('look'); };
$('lookBtn2').onclick = () => { setMode('look'); };
$('againBtn').onclick = () => { reset(true); st.started = 0; setMode('play'); };

// ---------- simulation ----------
function inputVec() {
  let ix = 0, iy = 0;
  const k = st.keys;
  if (k.has('arrowleft') || k.has('a')) ix -= 1;
  if (k.has('arrowright') || k.has('d')) ix += 1;
  if (k.has('arrowup') || k.has('w')) iy -= 1;
  if (k.has('arrowdown') || k.has('s')) iy += 1;
  if (st.ptr) {
    const dx = st.ptr.x - cv.width / 2, dy = st.ptr.y - cv.height / 2;
    const L = Math.hypot(dx, dy);
    if (L > 12) { ix = dx / L; iy = dy / L; }
  }
  const L = Math.hypot(ix, iy);
  return L > 1 ? [ix / L, iy / L] : [ix, iy];
}

function step(dt) {
  const [ix, iy] = inputVec();
  const moving = ix !== 0 || iy !== 0;
  const fog = Math.min(1, Math.max(0, (START.y - st.y) / (START.y - GOAL.y)));

  // clawing uphill costs grip; resting recovers it; with no grip you only slide
  const climbing = moving && iy < 0.2 && st.grip > 0;
  let vx = 0, vy = 0;
  if (moving && st.grip > 0) { vx = ix * 62; vy = iy * 62; if (iy < 0) vy *= 1.15; }
  vy += 22 + 14 * fog;                       // the slope slides everyone down, harder as the smoke thickens
  st.grip += (climbing ? -11 - 5 * fog : 9) * dt;
  st.grip = Math.min(100, Math.max(0, st.grip));
  st.x = Math.min(W - 4, Math.max(4, st.x + vx * dt));
  st.y = Math.min(H - 4, Math.max(4, st.y + vy * dt));
  st.best = Math.min(st.best, st.y);
  while (st.cp + 1 < CHECKPOINTS.length && st.best < CHECKPOINTS[st.cp + 1]) {
    st.cp++; toast('ledge reached — you respawn here');
  }

  // falling luggage, more of it the higher you are
  st.spawn -= dt;
  if (st.spawn <= 0) {
    st.spawn = 0.9 - 0.55 * fog + Math.random() * 0.3;
    const vw = cv.width / st.zoom, vh = cv.height / st.zoom;
    st.items.push({
      x: st.camX + (Math.random() - 0.5) * vw * 1.2,
      y: st.camY - vh / 2 - 12,
      vx: (Math.random() - 0.5) * 30, vy: 110 + Math.random() * 110 + 60 * fog,
      r: Math.random() * 6, spin: (Math.random() - 0.5) * 6,
      hue: [28, 12, 48, 200][Math.floor(Math.random() * 4)], hit: false,
    });
  }
  for (const it of st.items) {
    it.x += it.vx * dt; it.y += it.vy * dt; it.r += it.spin * dt;
    if (!it.hit && Math.hypot(it.x - st.x, it.y - st.y) < 9) {
      it.hit = true; st.hits++;
      st.grip = Math.max(0, st.grip - 40);
      st.y = Math.min(H - 4, st.y + 30);
      st.shake = 0.25; flash(0.25);
    }
  }
  st.items = st.items.filter((it) => it.y < st.camY + cv.height / st.zoom / 2 + 40);

  if (inVoid(st.x, st.y)) die(isDark(st.x, st.y + 6) && st.y > 700 ? 'into the chasm' : 'lost in the smoke');
  else if (st.x > GOAL.x && st.y < GOAL.y) win();

  // camera follows, looking a little uphill
  const k = 1 - Math.pow(0.001, dt);
  st.camX += (st.x - st.camX) * k;
  st.camY += (st.y - 50 - st.camY) * k;
  st.t = (performance.now() - st.started) / 1000;
}

function win() {
  st.mode = 'won';
  const secs = Math.round(st.t);
  const m = Math.floor(secs / 60), s = String(secs % 60).padStart(2, '0');
  $('winText').textContent = `You made it to the planes in ${m}:${s}, falling ${st.falls} time${st.falls === 1 ? '' : 's'} and getting hit by ${st.hits} bag${st.hits === 1 ? '' : 's'}. The flight is, of course, delayed.`;
  const text = `I climbed out of the Airport of Last Departures in ${m}:${s} (${st.falls} falls, ${st.hits} luggage hits).`;
  $('shareBtn').href = 'https://bsky.app/intent/compose?text=' + encodeURIComponent(text + '\nhttps://airport-last-departures.bisks.net/');
  $('win').hidden = false;
}

// ---------- drawing ----------
function drawFigure(x, y, t) {
  ctx.save();
  ctx.translate(x, y);
  const pulse = 0.5 + 0.5 * Math.sin(t * 6);
  ctx.beginPath(); ctx.arc(0, -4, 8 + pulse * 2, 0, 7);
  ctx.fillStyle = `rgba(80,230,255,${0.18 + pulse * 0.12})`; ctx.fill();
  ctx.lineWidth = 1.6; ctx.strokeStyle = '#04141a'; ctx.fillStyle = '#4fe3ff';
  ctx.beginPath(); ctx.arc(0, -8, 2.4, 0, 7); ctx.fill(); ctx.stroke();      // head
  ctx.beginPath(); ctx.moveTo(0, -5.5); ctx.lineTo(0, 1); ctx.moveTo(-3.5, -3); ctx.lineTo(0, -4.5); ctx.lineTo(3.5, -6.5);
  ctx.moveTo(0, 1); ctx.lineTo(-2.5, 4); ctx.moveTo(0, 1); ctx.lineTo(2.5, 3);
  ctx.strokeStyle = '#04141a'; ctx.lineWidth = 3.4; ctx.stroke();
  ctx.strokeStyle = '#4fe3ff'; ctx.lineWidth = 1.6; ctx.stroke();            // limbs
  ctx.restore();
}
function drawBag(it) {
  ctx.save();
  ctx.translate(it.x, it.y); ctx.rotate(it.r);
  ctx.fillStyle = `hsl(${it.hue} 60% 38%)`; ctx.strokeStyle = '#120a05'; ctx.lineWidth = 1;
  ctx.fillRect(-5, -3.5, 10, 7); ctx.strokeRect(-5, -3.5, 10, 7);
  ctx.strokeStyle = '#d8c28a'; ctx.beginPath(); ctx.moveTo(-1.5, -3.5); ctx.lineTo(-1.5, -5.5); ctx.lineTo(1.5, -5.5); ctx.lineTo(1.5, -3.5); ctx.stroke();
  ctx.restore();
}

function draw(now) {
  const w = cv.width, h = cv.height;
  ctx.fillStyle = '#0b0806'; ctx.fillRect(0, 0, w, h);
  if (!ready) return;
  const z = st.zoom;
  // keep the camera inside the painting (look mode may still show margins when zoomed out)
  const halfW = w / z / 2, halfH = h / z / 2;
  if (halfW * 2 < W) st.camX = Math.min(W - halfW, Math.max(halfW, st.camX)); else st.camX = W / 2;
  if (halfH * 2 < H) st.camY = Math.min(H - halfH, Math.max(halfH, st.camY)); else st.camY = H / 2;
  let sx = 0, sy = 0;
  if (st.shake > 0) { sx = (Math.random() - 0.5) * 8 * st.shake; sy = (Math.random() - 0.5) * 8 * st.shake; }
  ctx.save();
  ctx.translate(w / 2 + sx, h / 2 + sy);
  ctx.scale(z, z);
  ctx.translate(-st.camX, -st.camY);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, W, H);
  if (greebleOn && st.mode !== 'intro') {
    // cull to the visible rectangle; fade in as the view zooms past the point where they'd be specks
    const zScreen = z / (cv.width / W);
    ctx.globalAlpha = Math.min(1, Math.max(0, (zScreen - 1.2) / 1.5));
    if (ctx.globalAlpha > 0) drawGreebles(now, st.camX - halfW - 8, st.camY - halfH - 8, st.camX + halfW + 8, st.camY + halfH + 8);
    ctx.globalAlpha = 1;
  }
  if (st.mode !== 'look') {
    for (const it of st.items) drawBag(it);
    drawFigure(st.x, st.y, now / 1000);
  }
  ctx.restore();

  if (st.mode === 'play') {
    // the exhaust thickens: dark haze that closes in on the player as they climb
    const fog = Math.min(1, Math.max(0, (START.y - st.y) / (START.y - GOAL.y)));
    if (fog > 0) {
      const cx = w / 2 + sx, cy = h / 2 + (st.y - st.camY) * z + sy;
      const r = Math.max(w, h) * (0.85 - 0.45 * fog);
      const g = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r);
      g.addColorStop(0, 'rgba(20,12,6,0)');
      g.addColorStop(1, `rgba(20,12,6,${0.15 + 0.7 * fog})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    // hint arrow toward the planes when the player is far from them
    const grip = $('grip'); grip.style.transform = `scaleX(${st.grip / 100})`;
    grip.style.background = st.grip < 25 ? '#c0392b' : '#c9a13b';
    $('alt').textContent = `${Math.max(0, Math.round((START.y - st.y) / (START.y - GOAL.y) * 100))}% up · ${st.t.toFixed(0)}s`;
    $('falls').textContent = st.falls ? `☠ ${st.falls}` : '';
  } else if (st.mode === 'look') {
    if (spotsOn) drawSpots(now);
    $('alt').textContent = `${(z / (cv.width / W)).toFixed(1)}× · drag, scroll or pinch · tap a numbered pin`;
    $('falls').textContent = '';
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (st.shake > 0) st.shake = Math.max(0, st.shake - dt);
  if (st.mode === 'play' && ready) step(dt);
  else if (st.mode === 'intro') {
    // slow idle drift down the painting behind the intro card
    st.camX = W / 2 + Math.sin(now / 7000) * 140;
    st.camY = H / 2 + Math.sin(now / 11000) * 450;
  }
  draw(now);
  requestAnimationFrame(frame);
}
resize();
st.zoom = st.baseZoom;
requestAnimationFrame(frame);
