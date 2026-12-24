// TorqueSurpriseBench — canvas game loop, renderer and input. Physics is in sim.js.
import { makeTrial, armKick, step, V, LANE_HALF, CAR_HALF, SLACK } from "./sim.js";

const WIN_AT = 5;        // good interventions that clear the bench (a product decision, not a limit)
const LIVES = 3;
const PAN = 0.5;         // seconds for the camera to come up from the phone
const ONCOMING = 29;     // m/s, ~65 mph
const D2R = Math.PI / 180;
const BEST_KEY = "tsb.best";
const KICK_KEY = "tsb.kick";

const $ = (id) => document.getElementById(id);
const cv = $("cv"), ctx = cv.getContext("2d");
const ov = $("ov"), hud = $("hud");

let W = 0, H = 0, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = cv.clientWidth; H = cv.clientHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);

// ---------- run state ----------
const run = { good: 0, crashes: 0, reactions: [], over: false, won: false };
let phase = "intro";            // intro | phone | drive | result
let sky = randomSky(), trial = null, phoneLeft = 0, traffic = [], clock = 0, shake = 0;

function median(a) {
  if (!a.length) return null;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

// a fresh sky each test: random hue, sometimes washed out (overcast), sometimes deep (dusk-ish)
function randomSky() {
  const h = Math.floor(Math.random() * 360), sat = 25 + Math.random() * 50, lo = 45 + Math.random() * 25;
  return { top: `hsl(${h} ${sat}% ${lo}%)`, bot: `hsl(${(h + 20) % 360} ${sat * 0.6}% ${Math.min(92, lo + 25)}%)` };
}

function startTrial() {
  const dir = Math.random() < 0.5 ? 1 : -1;
  trial = makeTrial(run.good, dir);
  if ($("kick").checked) armKick(trial);
  sky = randomSky();
  // oncoming stream: a car or truck every ~1-2 s, so the centre line is never "free"
  traffic = [];
  let t = 0.9;
  for (let i = 0; i < 12; i++) {
    t += 0.8 + Math.random() * 1.0;
    traffic.push({ x0: (V + ONCOMING) * t, truck: Math.random() < 0.25, hue: Math.floor(Math.random() * 360) });
  }
  phase = "phone"; phoneLeft = 1.4 + Math.random() * 2.2; clock = 0;
  ov.hidden = true; $("intro").hidden = true; updateHud();
}

function updateHud() {
  $("hud-trial").textContent = `intervention ${Math.min(run.good + 1, WIN_AT)}/${WIN_AT}`;
  $("hud-good").textContent = "✔".repeat(run.good) + "·".repeat(Math.max(0, WIN_AT - run.good));
  $("hud-lives").textContent = "♥".repeat(Math.max(0, LIVES - run.crashes)) + "♡".repeat(Math.min(LIVES, run.crashes));
  hud.hidden = phase === "intro";
}

// ---------- input ----------
let ptrDown = false, ptrOrigin = 0, ptrX = 0;
const keys = { l: false, r: false };
cv.addEventListener("pointerdown", (e) => {
  ptrDown = true; ptrOrigin = ptrX = e.clientX;
  try { cv.setPointerCapture(e.pointerId); } catch {}
});
cv.addEventListener("pointermove", (e) => { if (ptrDown) ptrX = e.clientX; });
const up = () => { ptrDown = false; };
cv.addEventListener("pointerup", up);
cv.addEventListener("pointercancel", up);
window.addEventListener("keydown", (e) => {
  if (e.code === "ArrowLeft" || e.code === "KeyA") keys.l = true;
  if (e.code === "ArrowRight" || e.code === "KeyD") keys.r = true;
});
window.addEventListener("keyup", (e) => {
  if (e.code === "ArrowLeft" || e.code === "KeyA") keys.l = false;
  if (e.code === "ArrowRight" || e.code === "KeyD") keys.r = false;
});
// dragging right steers right (u < 0 = right in sim.js)
function wantedTorque() {
  let u = 0;
  if (ptrDown) u = -Math.max(-1, Math.min(1, (ptrX - ptrOrigin) / 60));
  if (keys.l) u += 1;
  if (keys.r) u -= 1;
  return Math.max(-1, Math.min(1, u));
}

// ---------- results ----------
function finish() {
  phase = "result";
  const s = trial;
  const dev = Math.max(s.peakY, -s.minY);
  const rx = s.firstInput === null ? "none" : Math.round(s.firstInput * 1000) + " ms";
  let title, body, btn = "next →";
  if (s.status === "good") {
    run.good++;
    if (s.firstInput !== null) run.reactions.push(s.firstInput * 1000);
    title = "✅ good intervention";
    body = `settled in ${s.t.toFixed(1)} s`;
    if (run.good >= WIN_AT) run.won = true;
  } else {
    run.crashes++;
    title = "💥 " + s.reason;
    body = s.dir > 0 ? "it was drifting toward the oncoming lane." : "it was drifting toward the shoulder.";
    if (run.crashes >= LIVES) run.over = true;
  }
  const best = Math.max(run.good, Number(localStorage.getItem(BEST_KEY) || 0));
  try { localStorage.setItem(BEST_KEY, String(best)); } catch {}
  $("ov-title").textContent = title;
  $("ov-body").textContent = body;
  const kk = s.kick && s.firstInput !== null ? ` · grab jolt ${s.kick > 0 ? "left" : "right"} ${Math.round(Math.abs(s.kick) * 100)}%` : "";
  $("ov-stats").textContent = `first torque ${rx} after the drop${kk} · max drift ${dev.toFixed(2)} m of ${SLACK.toFixed(1)} m lane slack`;
  const share = $("share"), cont = $("go2");
  share.hidden = true; cont.hidden = true;
  if (run.won || run.over) {
    const med = median(run.reactions);
    $("ov-title").textContent = run.won ? "🏁 TSBench passed" : "☠️ TSBench failed";
    $("ov-body").textContent = `${run.good}/${WIN_AT} good interventions` + (med ? `, median reaction ${Math.round(med)} ms.` : ".");
    $("ov-stats").textContent = `best this device: ${best}`;
    const text = `TorqueSurpriseBench: ${run.good}/${WIN_AT} good interventions` +
      (med ? ` (median reaction ${Math.round(med)} ms)` : "") +
      `, hands-off at 75 mph, half a second after dropping my phone. ${run.won ? "Passed." : "Crashed out."}`;
    share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + " https://torquesurprise.bisks.net/");
    share.hidden = false;
    btn = "run it again";
    if (run.won) { cont.hidden = false; }
  }
  $("go").textContent = btn;
  ov.hidden = false;
  updateHud();
}

function resetRun() { run.good = 0; run.crashes = 0; run.reactions = []; run.over = false; run.won = false; }
$("kick").checked = localStorage.getItem(KICK_KEY) === "1";
$("kick").addEventListener("change", () => { try { localStorage.setItem(KICK_KEY, $("kick").checked ? "1" : "0"); } catch {} });
$("go").addEventListener("click", () => {
  if (run.won || run.over) resetRun();
  startTrial();
});
$("go2").addEventListener("click", () => { run.won = false; startTrial(); });   // keep going, harder

// ---------- rendering ----------
const FOCAL = () => W * 0.95;
const HOR = () => H * 0.4;
const CAM_H = 1.2;

function proj(x, y) {
  const s = trial;
  const dx = x - s.X, dy = y - s.y, p = s.psi * D2R;
  const f = dx * Math.cos(p) + dy * Math.sin(p);
  const l = -dx * Math.sin(p) + dy * Math.cos(p);
  return { f, sx: W / 2 - (FOCAL() * l) / f, sy: HOR() + (FOCAL() * CAM_H) / f };
}
function quad(xa, xb, ya, yb, color) {
  const a = proj(xa, ya), b = proj(xa, yb), c = proj(xb, yb), d = proj(xb, ya);
  if (a.f < 0.3 || d.f < 0.3) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.lineTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy);
  ctx.closePath(); ctx.fill();
}

function drawRoad() {
  const s = trial, hy = HOR();
  const skyColors = sky, grad = ctx.createLinearGradient(0, 0, 0, hy);
  grad.addColorStop(0, skyColors.top); grad.addColorStop(1, skyColors.bot);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, hy + 1);
  ctx.fillStyle = "#4d6b3a"; ctx.fillRect(0, hy, W, H - hy);
  // distant tree line
  ctx.fillStyle = "#2f4a2c";
  for (let i = 0; i < 24; i++) {
    const tx = (i / 23) * W, th = 8 + ((i * 37) % 19);
    ctx.fillRect(tx - 14, hy - th, 28, th + 1);
  }
  const first = Math.floor((s.X + 4) / 10), last = first + 40;
  for (let i = first; i <= last; i++) {
    const xa = Math.max(i * 10, s.X + 4), xb = i * 10 + 10;
    if (xb <= xa) continue;
    const odd = i & 1;
    quad(xa, xb, -4.35, -LANE_HALF, odd ? "#6c6c68" : "#727270");        // right shoulder
    quad(xa, xb, -LANE_HALF, LANE_HALF, odd ? "#3a3c42" : "#404249");    // our lane
    quad(xa, xb, LANE_HALF, 5.55, odd ? "#3a3c42" : "#404249");          // oncoming
    quad(xa, xb, 5.55, 8, odd ? "#6c6c68" : "#727270");
    quad(xa, xb, -LANE_HALF - 0.1, -LANE_HALF + 0.1, "#e8e8e8");         // edge line
    quad(xa, xb, 5.45, 5.65, "#e8e8e8");
    quad(xa, xb, 1.75, 1.83, "#e6c229"); quad(xa, xb, 1.9, 1.98, "#e6c229");  // double yellow
    quad(xa, xb, -4.65, -4.4, "#8a8f96");                                // guardrail
  }
  // roadside posts
  for (let px = Math.ceil((s.X + 6) / 25) * 25, n = 0; n < 14; px += 25, n++) {
    for (const py of [-4.52, 8.2]) {
      const g = proj(px, py);
      if (g.f < 1) continue;
      const topY = HOR() + (FOCAL() * (CAM_H - (py < 0 ? 0.8 : 3.5))) / g.f;
      ctx.strokeStyle = py < 0 ? "#b9bec6" : "#5a4630";
      ctx.lineWidth = Math.max(1, 90 / g.f / 4 * (py < 0 ? 1 : 2));
      ctx.beginPath(); ctx.moveTo(g.sx, g.sy); ctx.lineTo(g.sx, topY); ctx.stroke();
    }
  }
  // oncoming traffic, far to near
  const vis = [];
  for (const c of traffic) {
    const x = c.x0 - ONCOMING * s.t;
    const g = proj(x, 3.7);
    if (g.f > 2 && g.f < 330) vis.push({ c, g });
  }
  vis.sort((a, b) => b.g.f - a.g.f);
  for (const { c, g } of vis) {
    const w = (FOCAL() * (c.truck ? 2.5 : 1.9)) / g.f, h = (FOCAL() * (c.truck ? 3.4 : 1.45)) / g.f;
    ctx.fillStyle = c.truck ? "#d7d9dd" : `hsl(${c.hue} 35% 45%)`;
    ctx.fillRect(g.sx - w / 2, g.sy - h, w, h);
    ctx.fillStyle = "#15171c"; ctx.fillRect(g.sx - w * 0.42, g.sy - h * 0.82, w * 0.84, h * 0.34);   // windscreen
    ctx.fillStyle = "#fff6c8";                                                                       // headlights
    const lr = Math.max(1, w * 0.07);
    ctx.fillRect(g.sx - w * 0.44, g.sy - h * 0.24, lr * 2, lr); ctx.fillRect(g.sx + w * 0.44 - lr * 2, g.sy - h * 0.24, lr * 2, lr);
  }
}

function drawPhone(yoff) {
  ctx.save(); ctx.translate(0, yoff);
  ctx.fillStyle = "#14131c"; ctx.fillRect(0, 0, W, H);
  const pw = Math.min(W * 0.8, 340), ph = Math.min(H * 0.62, pw * 1.9);
  const px = (W - pw) / 2, py = H * 0.12;
  ctx.fillStyle = "#06060a"; roundRect(px - 8, py - 8, pw + 16, ph + 16, 28); ctx.fill();
  ctx.fillStyle = "#2a1650"; roundRect(px, py, pw, ph, 22); ctx.fill();
  ctx.fillStyle = "#ffd84a"; ctx.font = `700 ${Math.round(pw * 0.06)}px ui-monospace, monospace`; ctx.textAlign = "center";
  ctx.fillText("CRUNCHY CANDIES", W / 2, py + pw * 0.11);
  ctx.fillStyle = "#c9b8f2"; ctx.font = `${Math.round(pw * 0.045)}px ui-monospace, monospace`;
  ctx.fillText("level 4,311 · moves 7 · score " + (12480 + Math.floor(clock * 900)), W / 2, py + pw * 0.19);
  const cols = 6, rows = 8, gap = pw / (cols + 0.6), gx = px + gap * 0.8, gy = py + pw * 0.3;
  const pal = ["#ff4d6d", "#ffd84a", "#4dd2ff", "#7dff6a", "#ff9a3c", "#c77dff"];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const bob = Math.sin(clock * 3 + r * 0.9 + c * 1.3) * 2;
    ctx.fillStyle = pal[(r * 3 + c * 5 + Math.floor(clock * 1.2 + r)) % pal.length];
    ctx.beginPath(); ctx.arc(gx + c * gap, gy + r * gap + bob, gap * 0.38, 0, 7); ctx.fill();
  }
  ctx.restore();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawWheel(theta, u) {
  const R = Math.min(W * 0.36, H * 0.2), cx = W / 2, cy = H - R * 0.55;
  const dash = ctx.createLinearGradient(0, cy - R * 1.1, 0, H);
  dash.addColorStop(0, "rgba(10,10,14,0)"); dash.addColorStop(0.35, "rgba(10,10,14,0.9)"); dash.addColorStop(1, "#0a0a0e");
  ctx.fillStyle = dash; ctx.fillRect(0, cy - R * 1.1, W, H - (cy - R * 1.1));
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-theta * D2R);
  ctx.strokeStyle = "#1c1d24"; ctx.lineWidth = R * 0.16;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.stroke();
  ctx.strokeStyle = "#2c2e38"; ctx.lineWidth = R * 0.07;
  ctx.beginPath(); ctx.arc(0, 0, R * 1.04, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
  ctx.fillStyle = "#1c1d24";
  ctx.fillRect(-R, -R * 0.07, R * 2, R * 0.14); ctx.fillRect(-R * 0.07, 0, R * 0.14, R);
  ctx.fillStyle = "#ff5a4e"; ctx.fillRect(-R * 0.05, -R * 1.12, R * 0.1, R * 0.24);    // 12 o'clock marker
  ctx.restore();
  // torque meter: where your hand is pushing
  const mw = Math.min(W * 0.5, 220), my = H - 14;
  ctx.fillStyle = "rgba(255,255,255,0.15)"; ctx.fillRect(W / 2 - mw / 2, my, mw, 5);
  ctx.fillStyle = "#43e5c5";
  ctx.fillRect(W / 2, my, -(u * mw) / 2, 5);
}

function drawLaneGauge(s) {
  // a tiny top-down lane strip: where the car sits in its lane
  const gw = 120, gx = W - gw - 12, gy = 56;
  ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(gx, gy, gw, 14);
  ctx.fillStyle = "rgba(230,194,41,0.9)"; ctx.fillRect(gx + gw - 2, gy, 2, 14);
  ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.fillRect(gx, gy, 2, 14);
  const k = gw / (LANE_HALF * 2 + 2.5);
  // y>0 is left, so it moves leftward on screen
  const carX = gx + gw * 0.5 - s.y * k;
  ctx.fillStyle = Math.abs(s.y) > SLACK ? "#ff5a4e" : "#43e5c5";
  ctx.fillRect(carX - CAR_HALF * k, gy + 2, CAR_HALF * 2 * k, 10);
}

function render() {
  ctx.clearRect(0, 0, W, H);
  if (phase === "intro") { ctx.fillStyle = "#14131c"; ctx.fillRect(0, 0, W, H); drawPhone(0); drawWheel(0, 0); return; }
  if (phase === "phone") { drawPhone(0); drawWheel(0, 0); return; }
  const e0 = Math.min(1, trial.t / PAN), e = 1 - Math.pow(1 - e0, 3);
  ctx.save(); ctx.translate(0, -H * (1 - e)); drawRoad(); ctx.restore();
  if (e < 1) drawPhone(H * e);
  drawWheel(trial.theta, trial.u);
  if (e >= 1) drawLaneGauge(trial);
  if (trial.status === "crash") { ctx.fillStyle = "rgba(255,40,30,0.45)"; ctx.fillRect(0, 0, W, H); }
  if (trial.status === "good") { ctx.fillStyle = "rgba(60,255,180,0.15)"; ctx.fillRect(0, 0, W, H); }
}

// ---------- loop ----------
let last = 0, acc = 0, holdTimer = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  clock += dt;
  if (phase === "phone") {
    phoneLeft -= dt;
    if (phoneLeft <= 0) {            // the drop
      phase = "drive";
      if (ptrDown) ptrOrigin = ptrX;   // pressing before the drop doesn't count as torque
    }
  } else if (phase === "drive") {
    acc += dt;
    while (acc >= 1 / 120 && trial.status === "run") { step(trial, wantedTorque(), 1 / 120); acc -= 1 / 120; }
    if (trial.status !== "run") { acc = 0; phase = "settling"; holdTimer = trial.status === "crash" ? 0.9 : 0.5; }
  } else if (phase === "settling") {
    holdTimer -= dt;                   // let the red/green flash land before the card
    if (holdTimer <= 0) finish();
  }
  render();
  requestAnimationFrame(frame);
}

resize();
updateHud();
$("go").textContent = "start";
requestAnimationFrame(frame);
