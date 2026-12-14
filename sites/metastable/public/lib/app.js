import { height, newBall, press, step, zoneOf, needsAll, pixieFree, required, sustained, gated, BUTTONS, LIT_SECS, WELLS, PTS } from "./sim.js";

const $ = (id) => document.getElementById(id);
const canvas = $("stage"), ctx = canvas.getContext("2d");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- per-zone look -------------------------------------------------------
const COPY = [
  { name: "rot",
    text: "The flat, cozy low. Everything is grey-green, quiet and slow; spores drift down, nothing is on fire, and nothing is growing either. Comfortable. Slowly composting.",
    chips: ["low energy", "muted", "no sparks", "stagnant"],
    toast: "settled into rot… 🍄" },
  { name: "struggle zone",
    text: "Loud, hot and glitchy: embers, static, warning lights, a ball that can't sit still. It looks like a step backwards from rot, but it's the toll booth, not the destination. The pixie alone can't pump you up from here: it takes pixie + work + self-improvement, all three, together. Every landed combo builds a habit; with enough habit, work + self-improvement carry you and the pixie can retire.",
    chips: ["sparks", "jitter", "unstable", "necessary"],
    toast: "struggle zone! it's supposed to feel like this 🔥" },
  { name: "healthy functioning",
    text: "Warm light, steady ground, confetti on tap. The highest well: calm enough to rest in, energetic enough to build things. Still a well, so keep tending it: work and self-improvement are what make the happiness your own, and the pixie is only a guest.",
    chips: ["sunny", "steady", "growing", "sustainable"],
    toast: "healthy functioning!! ✨" },
];
const PAL = [
  { sky1: [43, 47, 44], sky2: [61, 66, 56], ground: [26, 29, 25], line: [125, 138, 106], ball: [138, 143, 128], text: [232, 236, 223], accent: [154, 163, 132] },
  { sky1: [34, 10, 28], sky2: [140, 42, 30], ground: [36, 12, 16], line: [255, 112, 67], ball: [255, 179, 71], text: [255, 236, 224], accent: [255, 112, 67] },
  { sky1: [128, 222, 255], sky2: [255, 244, 176], ground: [92, 205, 140], line: [24, 150, 104], ball: [255, 255, 255], text: [28, 58, 66], accent: [232, 71, 160] },
];
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (key, zb) => {
  const i = Math.min(1, Math.floor(zb)), t = zb - i, a = PAL[i][key], b = PAL[i + 1][key];
  return a.map((v, k) => lerp(v, b[k], t));
};
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// ---- state ---------------------------------------------------------------
const ball = newBall();
let zb = 0;            // smoothed zone, 0..2, drives every theme blend
let wasFree = false, wasSustained = false;
let zone = 0, presses = 0, time = 0, flash = 0, shake = 0;
let W = 0, H = 0, dpr = 1;
const parts = [];
// Render budget, not a data limit: past this many live particles a phone's 2D
// canvas drops frames, so new ones are skipped until old ones fade.
const MAX_PARTS = 700;

function resize() {
  dpr = Math.min(2, devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener("resize", resize); resize();

// landscape -> screen
const box = () => {
  const top = Math.min(H * 0.42, 300), bot = H - Math.min(190, H * 0.3);
  return { x0: W * 0.05, x1: W * 0.95, yTop: top, yBot: bot };
};
const sx = (x) => { const b = box(); return lerp(b.x0, b.x1, x); };
const sy = (h) => { const b = box(); return lerp(b.yBot, b.yTop, h); };

function spawn(p) { if (parts.length < MAX_PARTS) parts.push(p); }
const rnd = (a, b) => a + Math.random() * (b - a);

function bx() { return sx(ball.x); }
function by() { return sy(height(ball.x)) - 16; }

function burst(kind, n) {
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), s = rnd(40, 220);
    spawn({ t: kind, x: bx(), y: by(), vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: rnd(0.6, 1.4), age: 0, r: rnd(2, 5), hue: rnd(0, 360), rot: rnd(0, 6) });
  }
}

// ---- pixie sprite --------------------------------------------------------
const BODY = [
  "................", "....yyyyyyyy....", ".....hhhhhh.....", ".....hkppkh.....", ".....ppmmpp.....",
  "......wwww......", ".....wwwwww.....", ".....wwwwww.....", "....wwwwwwww....", "....wwwwwwww....",
  "...wwwwwwwwww...", ".....pp..pp.....",
];
const WINGS = [
  { 2: "W..............W", 3: "WW............WW", 4: "WWW..........WWW", 5: "WWWWWW....WWWWWW", 6: ".WWWW......WWWW.", 7: "..WWW......WWW.." },
  { 6: ".WWWW......WWWW.", 7: "WWWWW......WWWWW", 8: "WWWW........WWWW", 9: ".WWW........WWW." },
];
const SPAL = { y: "#ffe066", h: "#8a5a2b", p: "#ffd7b5", k: "#222", m: "#e0707a", w: "#ffffff", W: "#cfe8ff" };
const sctx = $("sprite").getContext("2d");
function drawSprite(frame) {
  sctx.clearRect(0, 0, 16, 12);
  BODY.forEach((row, y) => {
    const wing = WINGS[frame][y] || "";
    for (let x = 0; x < 16; x++) {
      const c = row[x] !== "." ? row[x] : wing[x] === "W" ? "W" : ".";
      if (c === ".") continue;
      sctx.fillStyle = SPAL[c]; sctx.fillRect(x, y, 1, 1);
    }
  });
}

// ---- interaction ---------------------------------------------------------
const btn = $("pixie");
const HINTS = ["", "one button isn't enough here. light all three: pixie + work + self-improvement", ""];
const GATE_HINT = "the crest holds until you have drive: land combos to build habit before you can advance";
const FREE_HINT = "habit is strong enough: work + self-improvement carry you now. the pixie can rest";
function hit(name) {
  if (name !== "pixie" && !needsAll(ball)) return; // effort and self-improvement wake up at the struggle zone
  const r = press(ball, name); presses++;
  $("presses").textContent = presses;
  const el = $(name);
  el.classList.add("zap"); setTimeout(() => el.classList.remove("zap"), 90);
  if (r === "kick") { burst("dust", name === "pixie" && !needsAll(ball) ? 14 : 40); shake = Math.max(shake, 0.6); if (needsAll(ball)) flash = Math.max(flash, 0.4); }
  else { burst("dust", 6); shake = Math.max(shake, 0.2); }
}
for (const n of BUTTONS) $(n).addEventListener("click", () => hit(n));

function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.classList.add("on");
  clearTimeout(setZone.t); setZone.t = setTimeout(() => t.classList.remove("on"), 2200);
}
function setZone(z) {
  zone = z;
  const c = COPY[z];
  $("zone-name").textContent = c.name;
  $("zone-text").textContent = c.text;
  $("chips").replaceChildren(...c.chips.map((t) => Object.assign(document.createElement("span"), { className: "chip", textContent: t })));
  const toast = $("toast");
  toast.textContent = c.toast; toast.classList.add("on");
  clearTimeout(setZone.t); setZone.t = setTimeout(() => toast.classList.remove("on"), 1800);
  burst(z === 0 ? "spore" : z === 1 ? "ember" : "confetti", 60);
  if (z === 1) { flash = 1; shake = 1; }
  if (z === 2) flash = 0.7;
}
$("share").addEventListener("click", (e) => {
  e.preventDefault();
  const t = `I'm in the "${COPY[zone].name}" on metastable after ${presses} presses (habit ${Math.round(ball.habit * 100)}%${sustained(ball) ? ", self-sustaining" : ""}) https://metastable.bisks.net/`;
  open("https://bsky.app/intent/compose?text=" + encodeURIComponent(t), "_blank", "noopener");
});

// ---- ambient emitters ----------------------------------------------------
function emit(dt, w) {
  const R = (rate, wt) => Math.random() < rate * wt * dt;
  // rot: spores falling through fog
  if (R(14, w[0])) spawn({ t: "spore", x: rnd(0, W), y: -10, vx: rnd(-8, 8), vy: rnd(14, 34), life: 14, age: 0, r: rnd(1.5, 4), hue: 0, rot: 0 });
  // struggle: embers pouring off the ball, ash drifting, glitch bars
  if (R(60, w[1])) spawn({ t: "ember", x: bx() + rnd(-10, 10), y: by(), vx: rnd(-90, 90), vy: rnd(-220, -60), life: rnd(0.5, 1.2), age: 0, r: rnd(1.5, 4), hue: 0, rot: 0 });
  if (R(10, w[1])) spawn({ t: "warn", x: rnd(W * 0.1, W * 0.9), y: H, vx: 0, vy: rnd(-90, -40), life: 3, age: 0, r: rnd(12, 22), hue: 0, rot: 0 });
  if (R(0.5, w[1])) { flash = 0.6; shake = Math.max(shake, 0.5); }
  // healthy: confetti, sparkles, hearts
  if (R(30, w[2])) spawn({ t: "confetti", x: rnd(0, W), y: -10, vx: rnd(-20, 20), vy: rnd(40, 90), life: 12, age: 0, r: rnd(3, 6), hue: rnd(0, 360), rot: rnd(0, 6) });
  if (R(14, w[2])) spawn({ t: "sparkle", x: rnd(0, W), y: rnd(0, H * 0.7), vx: 0, vy: 0, life: rnd(0.8, 1.6), age: 0, r: rnd(4, 9), hue: 0, rot: 0 });
  if (R(3, w[2])) spawn({ t: "heart", x: rnd(0, W), y: H, vx: rnd(-10, 10), vy: rnd(-80, -40), life: 9, age: 0, r: rnd(8, 16), hue: 0, rot: 0 });
}

function drawPart(p, accent) {
  const k = 1 - p.age / p.life, a = Math.max(0, Math.min(1, k * 2));
  ctx.save(); ctx.translate(p.x, p.y);
  switch (p.t) {
    case "spore": ctx.fillStyle = `rgba(170,185,140,${0.5 * a})`; ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 7); ctx.fill(); break;
    case "ember": ctx.fillStyle = `hsla(${rnd(10, 45)},100%,60%,${a})`; ctx.beginPath(); ctx.arc(0, 0, p.r * (0.4 + k), 0, 7); ctx.fill(); break;
    case "warn": ctx.globalAlpha = 0.5; ctx.font = `${p.r * 2}px sans-serif`; ctx.textAlign = "center"; ctx.fillText("⚠️", 0, 0); break;
    case "confetti": ctx.rotate(p.rot + p.age * 3); ctx.fillStyle = `hsl(${p.hue},90%,60%)`; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); break;
    case "sparkle": {
      const s = p.r * Math.sin(Math.PI * (1 - k)); ctx.fillStyle = "#fff"; ctx.shadowColor = "#fff6a0"; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.25, -s * 0.25); ctx.lineTo(s, 0); ctx.lineTo(s * 0.25, s * 0.25); ctx.lineTo(0, s); ctx.lineTo(-s * 0.25, s * 0.25); ctx.lineTo(-s, 0); ctx.lineTo(-s * 0.25, -s * 0.25); ctx.closePath(); ctx.fill(); break;
    }
    case "heart": ctx.globalAlpha = 0.8; ctx.font = `${p.r * 1.6}px sans-serif`; ctx.textAlign = "center"; ctx.fillText("💖", 0, 0); break;
    case "dust": ctx.fillStyle = `hsla(${50 + p.hue * 0.05},100%,${70 + 20 * k}%,${a})`; ctx.shadowColor = "#ffe066"; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(0, 0, p.r * k + 1, 0, 7); ctx.fill(); break;
  }
  ctx.restore();
}

function lightning(w1) {
  if (w1 < 0.3 || flash < 0.4 || Math.random() > 0.5) return;
  ctx.strokeStyle = `rgba(255,240,220,${flash})`; ctx.lineWidth = 2.5; ctx.beginPath();
  let x = rnd(W * 0.15, W * 0.85), y = 0; ctx.moveTo(x, y);
  while (y < H * 0.4) { x += rnd(-30, 30); y += rnd(18, 40); ctx.lineTo(x, y); }
  ctx.stroke();
}

// ---- main loop -----------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  step(ball, dt);
  const z = zoneOf(ball.x);
  if (z !== zone) setZone(z);
  zb += (z - zb) * Math.min(1, dt * 2.5);
  const w = [0, 1, 2].map((i) => Math.max(0, 1 - Math.abs(zb - i)));
  flash = Math.max(0, flash - dt * 1.6);
  shake = Math.max(0, shake - dt * 2);

  // theme: CSS vars follow the same blend as the canvas
  const st = document.documentElement.style;
  const sky1 = mix("sky1", zb), sky2 = mix("sky2", zb), accent = mix("accent", zb);
  st.setProperty("--sky1", rgb(sky1)); st.setProperty("--sky2", rgb(sky2));
  st.setProperty("--text", rgb(mix("text", zb))); st.setProperty("--accent", rgb(accent));
  st.setProperty("--card", zb > 1.5 ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.28)");

  const hp = height(ball.x), pct = Math.round(hp * 100);
  $("hval").textContent = pct; $("fill").style.width = pct + "%";

  const all = needsAll(ball);
  let nlit = 0;
  for (const n of BUTTONS) {
    const on = all && ball.t - ball.lit[n] < LIT_SECS; if (on) nlit++;
    $(n).classList.toggle("lit", on);
    if (n !== "pixie") $(n).classList.toggle("locked", !all);
  }
  const free = pixieFree(ball), need = required(ball).length;
  $("pixie").classList.toggle("retired", free);
  $("hint").textContent = all ? (nlit ? `${nlit}/${need} lit — hit the rest before they fade` : free ? FREE_HINT : ball.t - (ball.blocked ?? -99) < 3 && gated(ball) ? GATE_HINT : HINTS[1]) : "";
  const hab = Math.round(ball.habit * 100);
  $("hab").textContent = hab; $("habfill").style.width = hab + "%";
  $("habit").classList.toggle("on", all);
  $("habit").classList.toggle("free", free);
  if (free && !wasFree) toast("a habit is forming. the pixie can step back 🌱");
  wasFree = free;
  const sus = sustained(ball);
  if (sus && !wasSustained) { toast("self-sustaining! this one is yours 🌻"); flash = 1; burst("confetti", 80); }
  wasSustained = sus;

  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (!reduced && shake > 0) ctx.translate(rnd(-1, 1) * shake * 5 * w[1], rnd(-1, 1) * shake * 5 * w[1]);

  // rays (healthy) and fog (rot)
  if (w[2] > 0.02) {
    ctx.save(); ctx.translate(W * 0.85, -20); ctx.rotate(time * 0.08);
    for (let i = 0; i < 9; i++) { ctx.rotate(Math.PI * 2 / 9); ctx.fillStyle = `rgba(255,246,170,${0.18 * w[2]})`; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-60, H * 1.4); ctx.lineTo(60, H * 1.4); ctx.fill(); }
    ctx.restore();
  }
  if (w[0] > 0.02) for (let i = 0; i < 4; i++) {
    const fx = ((time * (6 + i * 3) + i * 330) % (W + 500)) - 250;
    ctx.fillStyle = `rgba(150,165,130,${0.11 * w[0]})`; ctx.beginPath(); ctx.ellipse(fx, H * (0.3 + i * 0.12), 260, 38, 0, 0, 7); ctx.fill();
  }

  // terrain
  const b = box(), N = 160;
  ctx.beginPath(); ctx.moveTo(b.x0, H);
  for (let i = 0; i <= N; i++) { const x = i / N; ctx.lineTo(sx(x), sy(height(x))); }
  ctx.lineTo(b.x1, H); ctx.closePath();
  const gr = ctx.createLinearGradient(0, b.yTop, 0, H);
  gr.addColorStop(0, rgb(mix("ground", zb), 0.95)); gr.addColorStop(1, rgb(mix("ground", zb), 0.5));
  ctx.fillStyle = gr; ctx.fill();
  ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.strokeStyle = rgb(mix("line", zb));
  if (w[1] > 0.3) { ctx.shadowColor = "#ff5a36"; ctx.shadowBlur = 14 * w[1]; }
  ctx.stroke(); ctx.shadowBlur = 0;

  // well labels
  ctx.textAlign = "center"; ctx.font = "700 13px ui-rounded,system-ui,sans-serif";
  ["rot", "struggle zone", "healthy functioning"].forEach((t, i) => {
    ctx.fillStyle = rgb(mix("accent", zb), i === zone ? 1 : 0.6);
    ctx.fillText(t, sx(WELLS[i]), sy(height(WELLS[i])) + 26);
  });
  // barrier ticks
  ctx.fillStyle = rgb(mix("text", zb), 0.45); ctx.font = "11px system-ui,sans-serif";
  ctx.fillText("barrier", sx(PTS[2][0]), sy(PTS[2][1]) - 10);
  ctx.fillText("barrier", sx(PTS[4][0]), sy(PTS[4][1]) - 10);

  // ambient particles + sim
  emit(dt, w);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.age += dt;
    if (p.age > p.life || p.y > H + 40 || p.y < -40) { parts.splice(i, 1); continue; }
    if (p.t === "dust" || p.t === "ember") p.vy += (p.t === "dust" ? 260 : -40) * dt;
    if (p.t === "confetti") p.x += Math.sin(p.age * 3 + p.rot) * 0.6;
    p.x += p.vx * dt; p.y += p.vy * dt;
    drawPart(p);
  }

  // ball
  const jx = w[1] > 0.1 && !reduced ? rnd(-3, 3) * w[1] : 0, jy = w[1] > 0.1 && !reduced ? rnd(-3, 3) * w[1] : 0;
  const x = bx() + jx, y = by() + jy + w[0] * 3, r = 16 - w[0] * 2;
  ctx.save();
  if (sus) { ctx.strokeStyle = `rgba(255,214,90,${0.5 + 0.3 * Math.sin(time * 4)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r + 8 + 2 * Math.sin(time * 4), 0, 7); ctx.stroke(); }
  if (w[2] > 0.1) { const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 3.2); g.addColorStop(0, `rgba(255,240,150,${0.8 * w[2]})`); g.addColorStop(1, "rgba(255,240,150,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, 7); ctx.fill(); }
  if (w[1] > 0.1) { ctx.shadowColor = "#ff5a36"; ctx.shadowBlur = 24 * w[1]; }
  ctx.fillStyle = rgb(mix("ball", zb)); ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
  // face: flat / worried / happy
  ctx.strokeStyle = "#222"; ctx.fillStyle = "#222"; ctx.lineWidth = 2; ctx.lineCap = "round";
  if (zone === 0) { ctx.beginPath(); ctx.moveTo(x - 8, y - 2); ctx.lineTo(x - 3, y - 2); ctx.moveTo(x + 3, y - 2); ctx.lineTo(x + 8, y - 2); ctx.moveTo(x - 4, y + 7); ctx.lineTo(x + 4, y + 7); ctx.stroke(); }
  else if (zone === 1) { ctx.beginPath(); ctx.arc(x - 5, y - 2, 2.6, 0, 7); ctx.arc(x + 5, y - 2, 2.6, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(x - 5, y + 8); ctx.quadraticCurveTo(x, y + 4, x + 5, y + 8); ctx.stroke(); ctx.fillStyle = "#6cf"; ctx.beginPath(); ctx.arc(x + r * 0.8, y - r * 0.6 + ((time * 20) % 8), 2.2, 0, 7); ctx.fill(); }
  else { ctx.beginPath(); ctx.arc(x - 5, y - 1, 3, Math.PI, 0); ctx.moveTo(x + 8, y - 1); ctx.arc(x + 5, y - 1, 3, Math.PI, 0); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y + 2, 6, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke(); }
  ctx.restore();

  ctx.restore();
  lightning(w[1]);
  if (flash > 0) { ctx.fillStyle = `rgba(${zone === 2 ? "255,255,220" : "255,200,170"},${flash * 0.25})`; ctx.fillRect(0, 0, W, H); }

  drawSprite(Math.floor(time * 4) % 2);
  requestAnimationFrame(frame);
}
setZone(0); $("toast").classList.remove("on");
requestAnimationFrame(frame);
