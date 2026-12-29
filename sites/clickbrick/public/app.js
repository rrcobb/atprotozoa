import { BrickSynth } from "./synth.js";

const U = 32;            // one stud, in CSS px
const BH = U * 1.2;      // brick body height
const NUB = 5;           // stud nub height
const G = 2200;          // gravity, px/s^2
const COLORS = ["#e3000b", "#0055bf", "#f2cd37", "#237841", "#fe8a18", "#a0a5a9", "#c91a9e", "#00a3da"];

const $ = (id) => document.getElementById(id);
const cv = $("c"), ctx2 = cv.getContext("2d");
const synth = new BrickSynth();
const bricks = [];
let W = 600, H = 400, dpr = 1, held = null, status = "";

function say(t) { $("status").textContent = t; }
const label = (b) => `1×${b.studs}`;

function resize() {
  const r = cv.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  W = r.width; H = r.height;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  for (const b of bricks) { b.x = Math.min(Math.max(0, b.x), W - b.w); b.y = Math.min(b.y, H - 8 - b.h); }
}
new ResizeObserver(resize).observe(cv);

let colorIdx = 0;
function spawn(studs, x, y, vx = 0, vy = 0) {
  const b = { studs, w: studs * U, h: BH, x, y, vx, vy, color: COLORS[colorIdx++ % COLORS.length], on: null };
  bricks.push(b); return b;
}
function spawnRandom() {
  const studs = +$("size").value;
  spawn(studs, 20 + Math.random() * Math.max(10, W - studs * U - 40), 10, (Math.random() - .5) * 300, 0);
}

// ---- physics --------------------------------------------------------------

function impactSound(a, b, speed, vertical, bottomOf) {
  if (speed < 60) return false;
  if (b === "floor") { synth.floor(a.studs, speed); return true; }
  if (b === "wall") { synth.floor(a.studs, speed * 0.6); return true; }
  // Snap: A landed on top of B with the stud lattice lined up.
  if (vertical && bottomOf === a) {
    const off = (a.x - b.x) / U, snapped = Math.abs(off - Math.round(off)) < 0.3;
    const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    if (snapped && overlap >= U * 0.9) {
      a.x = b.x + Math.round(off) * U; a.on = b;
      synth.snap(a.studs, b.studs, speed);
      say(`snap! ${label(a)} onto ${label(b)}`);
      return true;
    }
  }
  synth.hit(a.studs, b.studs, speed);
  say(`clack: ${label(a)} hit ${label(b)}`);
  return true;
}

function step(dt) {
  for (const b of bricks) {
    if (b === held) continue;
    b.vy += G * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.on && (b.on === held || !bricks.includes(b.on) || Math.abs(b.y + b.h - b.on.y) > 3)) b.on = null;
    // floor
    const fy = H - 8 - b.h;
    if (b.y > fy) {
      const s = b.vy; b.y = fy;
      if (s > 60) { impactSound(b, "floor", s); b.vy = -s * 0.22; } else b.vy = 0;
      b.vx *= 0.9; if (Math.abs(b.vx) < 5) b.vx = 0;
      b.on = null;
    }
    // walls
    if (b.x < 0) { if (b.vx < -60) impactSound(b, "wall", -b.vx); b.x = 0; b.vx = Math.abs(b.vx) * 0.3; }
    if (b.x + b.w > W) { if (b.vx > 60) impactSound(b, "wall", b.vx); b.x = W - b.w; b.vx = -Math.abs(b.vx) * 0.3; }
  }
  for (let it = 0; it < 4; it++) {
    for (let i = 0; i < bricks.length; i++) for (let j = i + 1; j < bricks.length; j++) {
      const a = bricks[i], b = bricks[j];
      if (a === held || b === held) continue;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox <= 0 || oy <= 0) continue;
      const ma = a.studs, mb = b.studs, tot = ma + mb;
      if (oy < ox) {
        // vertical contact; upper brick is the one with smaller y
        const [up, lo] = a.y < b.y ? [a, b] : [b, a];
        const mu = up.studs, ml = lo.studs;
        up.y -= oy * ml / (mu + ml); lo.y += oy * mu / (mu + ml);
        const rel = up.vy - lo.vy;
        if (rel > 0) {
          const e = rel > 120 ? 0.2 : 0;
          const jn = (1 + e) * rel / (1 / mu + 1 / ml);
          up.vy -= jn / mu; lo.vy += jn / ml;
          if (rel > 60) impactSound(up, lo, rel, true, up);
          // friction between contacting faces
          const rv = up.vx - lo.vx; up.vx -= rv * 0.2 * ml / (mu + ml); lo.vx += rv * 0.2 * mu / (mu + ml);
        }
      } else {
        const [l, r] = a.x < b.x ? [a, b] : [b, a];
        const ml = l.studs, mr = r.studs;
        l.x -= ox * mr / tot; r.x += ox * ml / tot;
        const rel = l.vx - r.vx;
        if (rel > 0) {
          const jn = 1.2 * rel / (1 / ml + 1 / mr);
          l.vx -= jn / ml; r.vx += jn / mr;
          if (rel > 60) impactSound(l, r, rel, false);
        }
        l.on = r.on = null;
      }
    }
  }
  // snapped bricks carry their sideways motion with the brick underneath
  for (const b of bricks) if (b.on && b !== held) { b.vx = b.on.vx; }
}

// ---- input ----------------------------------------------------------------

const ptr = { x: 0, y: 0, ox: 0, oy: 0, vx: 0, vy: 0, lt: 0 };
function pos(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

cv.addEventListener("pointerdown", (e) => {
  synth.start();
  const [x, y] = pos(e);
  for (let i = bricks.length - 1; i >= 0; i--) {
    const b = bricks[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y - NUB && y <= b.y + b.h) {
      held = b; ptr.ox = x - b.x; ptr.oy = y - b.y; ptr.x = x; ptr.y = y; ptr.vx = ptr.vy = 0; ptr.lt = performance.now();
      if (b.on) { synth.pop(b.studs); say(`pop: pulled ${label(b)} off`); b.on = null; }
      bricks.splice(i, 1); bricks.push(b);
      cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing";
      return;
    }
  }
});
cv.addEventListener("pointermove", (e) => {
  if (!held) return;
  const [x, y] = pos(e), now = performance.now(), dt = Math.max(1, now - ptr.lt) / 1000;
  ptr.vx = ptr.vx * 0.6 + ((x - ptr.x) / dt) * 0.4; ptr.vy = ptr.vy * 0.6 + ((y - ptr.y) / dt) * 0.4;
  ptr.x = x; ptr.y = y; ptr.lt = now;
  held.x = Math.min(Math.max(0, x - ptr.ox), W - held.w);
  held.y = Math.min(y - ptr.oy, H - 8 - held.h);
});
function release() {
  if (!held) return;
  // a pause before release means the pointer stopped, not threw
  const stale = performance.now() - ptr.lt > 80;
  const cap = (v) => Math.max(-2500, Math.min(2500, v));
  held.vx = stale ? 0 : cap(ptr.vx); held.vy = stale ? 0 : cap(ptr.vy);
  held = null; cv.style.cursor = "grab";
}
cv.addEventListener("pointerup", release);
cv.addEventListener("pointercancel", release);

// ---- ui -------------------------------------------------------------------

$("spawn").addEventListener("click", () => { synth.start(); spawnRandom(); say("brick dropped"); });
$("clear").addEventListener("click", () => { bricks.length = 0; held = null; say("cleared"); });
$("shake").addEventListener("click", () => {
  synth.start();
  for (const b of bricks) { b.on = null; b.vy = -500 - Math.random() * 500; b.vx = (Math.random() - .5) * 700; }
  say("shaken");
});
$("material").addEventListener("change", (e) => { synth.material = e.target.value; synth.start(); synth.ring(2, 0.7); });
$("vol").addEventListener("input", (e) => { synth.volume = +e.target.value; });
$("hollow").addEventListener("input", (e) => { synth.hollow = +e.target.value; });
$("share").addEventListener("click", () => {
  const text = "I've been snapping synthesized plastic bricks together. Every click is modeled live, no samples.\nhttps://clickbrick.bisks.net/";
  window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank", "noopener");
});

// ---- render ---------------------------------------------------------------

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
function draw() {
  const c = ctx2; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  c.fillStyle = "#262b38"; c.fillRect(0, H - 8, W, 8);
  for (const b of bricks) {
    c.fillStyle = shade(b.color, 0.75);
    for (let i = 0; i < b.studs; i++) c.fillRect(b.x + i * U + 8, b.y - NUB, U - 16, NUB + 1);
    c.fillStyle = b.color; c.fillRect(b.x, b.y, b.w, b.h);
    c.fillStyle = "rgba(255,255,255,.22)"; c.fillRect(b.x, b.y, b.w, 3);
    c.fillStyle = "rgba(0,0,0,.25)"; c.fillRect(b.x, b.y + b.h - 3, b.w, 3);
    if (b === held) { c.strokeStyle = "#fff"; c.lineWidth = 2; c.strokeRect(b.x, b.y, b.w, b.h); }
  }
}

let last = performance.now(), acc = 0;
function frame(now) {
  acc += Math.min(0.05, (now - last) / 1000); last = now;
  const DT = 1 / 120;
  while (acc >= DT) { step(DT); acc -= DT; }
  draw(); requestAnimationFrame(frame);
}
resize();
// a few bricks to start with
spawn(4, W * 0.3, H - 60, 0, 0); spawn(2, W * 0.55, H - 60, 0, 0); spawn(1, W * 0.7, H - 60, 0, 0);
requestAnimationFrame(frame);
