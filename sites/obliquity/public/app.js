import { makeWorld, step, tap, N, POP, AIR, E0 } from "./sim.js";

const $ = (id) => document.getElementById(id);
const cv = $("c"), ctx = cv.getContext("2d");
const W = cv.width, H = cv.height;
const TAU = Math.PI * 2;

let w = makeWorld((Math.random() * 1e9) | 0);
let ended = false, last = performance.now();

// each person's fixed spot on the planet's disc
const spots = Array.from({ length: N }, () => {
  const a = Math.random() * TAU, r = Math.sqrt(Math.random());
  return [Math.cos(a) * r, Math.sin(a) * r];
});
const stars = Array.from({ length: 90 }, () => [Math.random() * W, Math.random() * H, Math.random() * 1.4 + 0.3]);

function doTap() {
  if (ended) return;
  tap(w);
  $("jump").blur();
}
$("jump").addEventListener("click", doTap);
cv.addEventListener("pointerdown", (e) => { e.preventDefault(); doTap(); });
addEventListener("keydown", (e) => {
  if (e.code === "Space" && !e.repeat) { e.preventDefault(); doTap(); }
});
$("again").addEventListener("click", reset);
$("stop").addEventListener("click", () => { if (!ended) finish(); });

function reset() {
  w = makeWorld((Math.random() * 1e9) | 0);
  ended = false;
  $("end").hidden = true;
}

function fmt(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  return Math.round(n).toLocaleString();
}

function draw() {
  ctx.fillStyle = "#05060b";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff";
  for (const [x, y, s] of stars) { ctx.globalAlpha = 0.5; ctx.fillRect(x, y, s, s); }
  ctx.globalAlpha = 1;
  const cx = W / 2, cy = H / 2;
  // sun
  const g = ctx.createRadialGradient(cx, cy, 5, cx, cy, 70);
  g.addColorStop(0, "#fff3b0"); g.addColorStop(1, "rgba(255,180,40,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 70, 0, TAU); ctx.fill();
  // orbit ring
  const R = 250;
  ctx.strokeStyle = "#2a3050"; ctx.setLineDash([6, 8]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  // planet sits at the right of the ring, pushed outward by x, orbiting slowly
  const ang = w.t * 0.12;
  const pr = R + w.x * 70;
  const px = cx + Math.cos(ang) * pr, py = cy + Math.sin(ang) * pr;
  const PR = 34;
  const body = ctx.createRadialGradient(px - 10, py - 10, 4, px, py, PR);
  body.addColorStop(0, "#6fb7ff"); body.addColorStop(1, "#1b3f7a");
  ctx.fillStyle = body; ctx.beginPath(); ctx.arc(px, py, PR, 0, TAU); ctx.fill();
  // people: dots hop outward while airborne
  for (let i = 0; i < N; i++) {
    const th = w.theta[i];
    const hop = th < AIR ? Math.sin((th / AIR) * Math.PI) : 0;
    const [sx, sy] = spots[i];
    const rad = (PR - 3) * 0.95;
    ctx.fillStyle = hop > 0.05 ? "#ffcf5a" : "#cfe4ff";
    ctx.fillRect(px + sx * rad - 0.8, py + sy * rad - 0.8 - hop * 7, 1.8, 1.8);
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // fixed substeps keep the sim identical regardless of frame rate
  let left = dt;
  while (left > 1e-6) { const h = Math.min(left, 1 / 120); if (!ended) step(w, h); else coast(h); left -= h; }
  draw();
  hud();
  if (w.escaped && !ended) finish();
  requestAnimationFrame(frame);
}

// once free, the planet just keeps drifting outward
function coast(h) { w.t += h; w.x += 1.2 * h; for (let i = 0; i < N; i++) w.theta[i] = 6; }

function hud() {
  $("airborne").textContent = fmt(w.air * POP);
  $("sync").textContent = Math.round(w.r * 100) + "%";
  $("streak").textContent = w.streak;
  if (!ended) $("time").textContent = w.t.toFixed(1) + "s";
  const el = w.el;
  if (el) {
    $("maxde").textContent = w.maxDe.toFixed(4);
    $("de").textContent = Math.abs(el.e - E0).toFixed(4);
    $("el-e").textContent = el.e.toFixed(4);
    $("el-a").textContent = Number.isFinite(el.a) ? el.a.toFixed(4) + " AU" : "∞";
    $("el-i").textContent = el.i.toFixed(2) + "°";
    $("el-om").textContent = el.Om.toFixed(1) + "°";
    $("el-w").textContent = el.om.toFixed(1) + "°";
    $("el-q").textContent = el.peri.toFixed(3) + " AU";
    $("el-p").textContent = Number.isFinite(el.period) ? el.period.toFixed(3) + " yr" : "∞";
  }
  $("push").style.width = Math.min(100, Math.max(0, (el ? el.e : E0) * 100)) + "%";
}

function finish() {
  ended = true;
  const t = w.escapedAt;
  const pe = w.peakEl || w.el;
  const rows = pe ? [
    ["max Δe", w.maxDe.toFixed(4)],
    ["e", pe.e.toFixed(4)],
    ["a", Number.isFinite(pe.a) ? pe.a.toFixed(4) + " AU" : "unbound"],
    ["i", pe.i.toFixed(2) + "°"],
    ["Ω", pe.Om.toFixed(1) + "°"],
    ["ω", pe.om.toFixed(1) + "°"],
  ] : [];
  $("endEls").innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
  let text;
  if (t !== null) {
    $("endTitle").textContent = "the planet is gone";
    $("endText").textContent = `${t.toFixed(1)} seconds of coordinated jumping, and e hit 1. nobody on the surface noticed until it was over. elements at the peak:`;
    text = `I got all 8.1 billion people on Earth to jump in step and knocked it out of orbit in ${t.toFixed(1)}s (max Δe ${w.maxDe.toFixed(3)}, i ${pe.i.toFixed(1)}°). Obliquity: https://obliquity.bisks.net/`;
  } else {
    $("time").textContent = w.t.toFixed(1) + "s";
    $("endTitle").textContent = `max Δe ${w.maxDe.toFixed(4)}`;
    $("endText").textContent = "still in orbit. the largest eccentricity error the crowd managed, with the elements at that moment:";
    text = `8.1 billion people jumped and bent Earth's orbit by Δe = ${w.maxDe.toFixed(4)} (i ${pe.i.toFixed(1)}°). Obliquity: https://obliquity.bisks.net/`;
  }
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
  $("end").hidden = false;
}

requestAnimationFrame(frame);
