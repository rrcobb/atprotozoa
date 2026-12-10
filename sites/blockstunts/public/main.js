import { buildWorld, groundAt, N, SEA } from "./world.js";
import { makeRenderer, renderWorld, drawCar, W, H } from "./render.js";

const LAPS = 3;
const GRAV = 46;          // cells/s^2
const MAX_SPEED = 78;     // cells/s on asphalt, undamaged
const HOP = 0.6;          // ground dropping further than this below the car means airborne
const STEP_UP = 2.2;      // a rise bigger than this in one move is a wall

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const R = makeRenderer(canvas);

// ---- seed / track ----
const params = new URLSearchParams(location.search);
let seed = parseInt(params.get("seed"), 10);
if (!Number.isFinite(seed)) seed = 1991;
$("seed").textContent = seed;
const world = buildWorld(seed);
const P = world.path;
const M = P.M;

// ---- input ----
const keys = new Set();
const touch = { left: false, right: false, gas: false, brake: false };
addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === "r" && state === "race") resetToRoad(3);
  if (e.key.toLowerCase() === "m") toggleMute();
  if (e.key === "Enter" && (state === "done" || state === "title")) startRace();
  ensureAudio();
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear());
for (const b of document.querySelectorAll("[data-touch]")) {
  const k = b.dataset.touch;
  const on = (e) => { e.preventDefault(); touch[k] = true; ensureAudio(); };
  const off = (e) => { e.preventDefault(); touch[k] = false; };
  b.addEventListener("pointerdown", on);
  b.addEventListener("pointerup", off);
  b.addEventListener("pointercancel", off);
  b.addEventListener("pointerleave", off);
}
const inp = () => ({
  steer: (keys.has("arrowleft") || keys.has("a") || touch.left ? 1 : 0) - (keys.has("arrowright") || keys.has("d") || touch.right ? 1 : 0),
  gas: keys.has("arrowup") || keys.has("w") || touch.gas,
  brake: keys.has("arrowdown") || keys.has("s") || touch.brake,
  hand: keys.has(" "),
});

// ---- audio: one sawtooth for the engine, off until the first input ----
let actx = null, osc = null, gainNode = null, muted = false;
function ensureAudio() {
  if (actx || muted) return;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    osc = actx.createOscillator();
    const lp = actx.createBiquadFilter();
    gainNode = actx.createGain();
    osc.type = "sawtooth";
    lp.type = "lowpass"; lp.frequency.value = 700;
    gainNode.gain.value = 0;
    osc.connect(lp); lp.connect(gainNode); gainNode.connect(actx.destination);
    osc.start();
  } catch (e) { actx = null; }
}
function toggleMute() {
  muted = !muted;
  $("mute").textContent = muted ? "sound: off (M)" : "sound: on (M)";
  if (gainNode) gainNode.gain.value = 0;
  if (!muted) ensureAudio();
}
$("mute").addEventListener("click", toggleMute);

// ---- cars ----
const mk = (idx, lat) => {
  const i = ((idx % M) + M) % M;
  const x = P.px[i] - P.ty[i] * lat, y = P.py[i] + P.tx[i] * lat;
  return { x, y, z: groundAt(world, x, y), vx: 0, vy: 0, vz: 0, yaw: Math.atan2(P.ty[i], P.tx[i]), pitch: 0, air: false, dmg: 0, steerV: 0 };
};

let player, rival, state = "title", t0 = 0, raceTime = 0, penalty = 0;
let prog, lastIdx, lap, lapStart, bestLap = Infinity, wreckT = 0, countdown = 0;
let rivalProg = 0, rivalSpeed = 0;
const stored = Number(localStorage.getItem("blockstunts:best:" + seed));
let bestRace = stored > 0 ? stored : Infinity;

function placeCars() {
  player = mk(-12, 2.2);
  rival = { ...mk(-12, -2.2), idx: M - 12 };
  rivalProg = -12; rivalSpeed = 0;
  prog = -12; lastIdx = M - 12; lap = 0; lapStart = 0; raceTime = 0; penalty = 0; bestLap = Infinity;
  cam.yaw = player.yaw;
}

const cam = { x: 0, y: 0, h: 0, yaw: 0, horizon: H * 0.42 };

function nearestIdx(x, y, around) {
  let best = 1e18, bi = around;
  for (let k = -40; k <= 40; k++) {
    const i = (around + k + M) % M;
    const d = (P.px[i] - x) ** 2 + (P.py[i] - y) ** 2;
    if (d < best) { best = d; bi = i; }
  }
  return bi;
}

function surfaceAt(x, y) {
  const c = ((y | 0) & (N - 1)) * N + ((x | 0) & (N - 1));
  if (world.raw[c] < SEA) return "water";
  if (world.road[c]) return "road";
  if (world.raw[c] <= SEA + 1) return "sand";
  return "grass";
}

function resetToRoad(pen) {
  const i = lastIdx;
  const c = mk(i, 0);
  Object.assign(player, c, { dmg: 0 });
  player.vx = P.tx[i] * 8; player.vy = P.ty[i] * 8;
  penalty += pen;
  banner("back on the road  +" + pen + "s", 1200);
}

function startRace() {
  placeCars();
  state = "count";
  countdown = 3.2;
  $("done").hidden = true;
  $("title").hidden = true;
}

// ---- physics ----
function stepPlayer(dt, c) {
  const p = player;
  const fx = Math.cos(p.yaw), fy = Math.sin(p.yaw);
  let fwd = p.vx * fx + p.vy * fy;
  let lat = -p.vx * Math.sin(p.yaw) + p.vy * Math.cos(p.yaw);
  const surf = surfaceAt(p.x, p.y);
  const grip = surf === "road" ? 1 : surf === "water" ? 0.5 : 0.7;
  const cap = MAX_SPEED * (1 - p.dmg / 260) * (surf === "road" ? 1 : surf === "sand" ? 0.55 : surf === "water" ? 0.3 : 0.62);

  if (!p.air && state === "race") {
    if (c.gas) fwd += 44 * Math.max(0.05, 1 - Math.max(0, fwd) / cap) * dt;
    if (c.brake) fwd -= (fwd > 0 ? 80 : 30) * dt;
    if (!c.gas && !c.brake) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 7 * dt);
    if (fwd > cap) fwd -= (fwd - cap) * Math.min(1, 2.5 * dt);
    if (fwd < -22) fwd = -22;
    lat *= Math.exp(-(c.hand ? 2.2 : 9 * grip) * dt);
    const sp = Math.abs(fwd);
    const turn = (c.steer * 2.1 * Math.min(1, sp / 12)) / (1 + sp / 85) * (c.hand ? 1.5 : 1) * Math.sign(fwd || 1);
    p.yaw += turn * dt;
  } else if (!p.air) {
    fwd *= Math.exp(-2 * dt);
    lat *= Math.exp(-9 * dt);
  }
  if (surf === "water" && !p.air) { fwd *= Math.exp(-1.2 * dt); }
  const nfx = Math.cos(p.yaw), nfy = Math.sin(p.yaw);
  // keep the carried velocity pointed along the new heading (lat stays lateral)
  p.vx = nfx * fwd - Math.sin(p.yaw) * lat;
  p.vy = nfy * fwd + Math.cos(p.yaw) * lat;

  // horizontal move with wall check
  const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
  const gN = groundAt(world, nx, ny);
  if (gN - p.z > STEP_UP) {
    const impact = Math.hypot(p.vx, p.vy);
    if (impact > 14) { p.dmg += (impact - 14) * 0.45; thud(impact); }
    p.vx *= -0.25; p.vy *= -0.25;
  } else {
    p.x = nx; p.y = ny;
  }
  p.x = Math.max(4, Math.min(N - 4, p.x));
  p.y = Math.max(4, Math.min(N - 4, p.y));

  // vertical: stay glued to the ground until it drops away by more than
  // HOP (a ramp lip, a cliff), then fly on the ground's last upward speed
  const g = groundAt(world, p.x, p.y);
  if (!p.air) {
    if (g >= p.z - HOP) {
      p.vz = Math.min(26, (g - p.z) / dt); // cap: a lip at full speed should be a hop, not a launch
      p.z = g;
    } else {
      p.air = true;
    }
  }
  if (p.air) {
    const vzBefore = p.vz;
    p.z += p.vz * dt;
    p.vz -= GRAV * dt;
    if (p.z <= g) {
      if (-vzBefore > 22) {
        p.dmg += (-vzBefore - 22) * 0.9;
        p.vx *= 0.8; p.vy *= 0.8;
        thud(-vzBefore * 2);
      }
      p.air = false;
      p.z = g;
      p.vz = 0;
    }
  }
  p.groundZ = g;

  // pitch follows the ground ahead/behind, or the flight path
  let want = 0;
  if (p.air) want = Math.atan2(p.vz, Math.max(10, Math.hypot(p.vx, p.vy))) * 0.8;
  else want = Math.atan2(groundAt(world, p.x + nfx * 3, p.y + nfy * 3) - groundAt(world, p.x - nfx * 3, p.y - nfy * 3), 6);
  p.pitch += (want - p.pitch) * Math.min(1, 10 * dt);

  // progress around the lap
  const ni = nearestIdx(p.x, p.y, lastIdx);
  let d = ni - lastIdx;
  if (d > M / 2) d -= M;
  if (d < -M / 2) d += M;
  prog += d;
  lastIdx = ni;
  p.offRoad = surf !== "road";
  p.speed = Math.hypot(p.vx, p.vy);

  if (p.dmg >= 100 && state === "race") wreck();
}

function wreck() {
  state = "wreck";
  wreckT = 2.2;
  banner("WRECKED", 2200);
}

function stepRival(dt) {
  const i = ((rivalProg % M) + M) % M;
  const i0 = Math.floor(i);
  // corner speed from the sharpest bend in the next ~24 cells (lateral accel ~50 cells/s^2)
  let k = 0;
  for (let a = 0; a <= 24; a += 4) k = Math.max(k, P.curv[(i0 + a) % M]);
  const want = Math.min(56, Math.sqrt(50 / Math.max(1e-4, k)));
  rivalSpeed += (want - rivalSpeed) * Math.min(1, 1.6 * dt);
  rivalProg += rivalSpeed * dt;
  const j = ((Math.floor(rivalProg) % M) + M) % M;
  const lat = -2.2;
  const r = rival;
  r.x = P.px[j] - P.ty[j] * lat; r.y = P.py[j] + P.tx[j] * lat;
  const g = groundAt(world, r.x, r.y);
  r.z = g; r.groundZ = g;
  const j2 = (j + 6) % M;
  r.yaw = Math.atan2(P.py[j2] - P.py[j], P.px[j2] - P.px[j]);
  r.pitch = Math.atan2(groundAt(world, P.px[j2], P.py[j2]) - groundAt(world, P.px[(j - 6 + M) % M], P.py[(j - 6 + M) % M]), 12);
}

// ---- hud ----
let bannerUntil = 0;
function banner(text, ms) {
  $("banner").textContent = text;
  $("banner").hidden = false;
  bannerUntil = performance.now() + ms;
}
const fmt = (s) => {
  if (!Number.isFinite(s)) return "--:--.--";
  const m = Math.floor(s / 60);
  return String(m).padStart(2, "0") + ":" + (s - m * 60).toFixed(2).padStart(5, "0");
};

function hud() {
  const p = player;
  $("speed").textContent = Math.round((p.speed || 0) * 2.4) + " km/h";
  $("dmgbar").style.width = Math.min(100, p.dmg) + "%";
  $("lap").textContent = "lap " + Math.min(LAPS, Math.max(0, lap) + 1) + "/" + LAPS;
  $("time").textContent = fmt(raceTime + penalty);
  $("best").textContent = "best lap " + fmt(bestLap);
  const mine = prog, theirs = rivalProg;
  $("pos").textContent = mine >= theirs ? "1st" : "2nd";
  if (bannerUntil && performance.now() > bannerUntil) { $("banner").hidden = true; bannerUntil = 0; }
  $("offroad").hidden = !(state === "race" && p.offRoad && !p.air);
}

function finish() {
  state = "done";
  const total = raceTime + penalty;
  const win = prog >= rivalProg;
  const newBest = total < bestRace;
  if (newBest) { bestRace = total; localStorage.setItem("blockstunts:best:" + seed, String(total)); }
  $("done-title").textContent = win ? "you won" : "second place";
  $("done-time").textContent = "race " + fmt(total) + (penalty ? " (incl. +" + penalty + "s penalties)" : "") + " · best lap " + fmt(bestLap) + (newBest ? " · new record!" : "");
  const text = `${win ? "Won" : "Finished"} a ${LAPS}-lap race on track #${seed} in ${fmt(total)} in blockstunts: STUNTS (1991) on a 4x-res voxel world, in the browser.`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + "\n\nhttps://blockstunts.bisks.net/?seed=" + seed);
  $("done").hidden = false;
}

function thud(power) {
  if (!actx || muted) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = "square"; o.frequency.value = 60 + Math.min(60, power);
  g.gain.value = Math.min(0.15, power / 400);
  o.connect(g); g.connect(actx.destination);
  o.start(); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.25); o.stop(actx.currentTime + 0.27);
}

// ---- main loop ----
let last = performance.now();
function frame(now) {
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const c = inp();

  if (state === "count") {
    countdown -= dt;
    const n = Math.ceil(countdown - 0.2);
    if (countdown > 0.2) { $("banner").textContent = String(Math.max(1, n)); $("banner").hidden = false; bannerUntil = 0; }
    if (countdown <= 0.2) { state = "race"; banner("GO!", 700); }
  }
  // two physics steps per frame keeps jumps and walls stable at low fps
  const sub = 2;
  for (let s = 0; s < sub; s++) {
    if (state === "race" || state === "count" || state === "wreck" || state === "done" || state === "title") {
      stepPlayer(dt / sub, state === "race" ? c : { steer: 0, gas: false, brake: state !== "title", hand: false });
    }
  }
  if (state === "race") {
    raceTime += dt;
    stepRival(dt);
    if (prog >= (lap + 1) * M) {
      const lt = raceTime - lapStart;
      if (lt < bestLap) bestLap = lt;
      lapStart = raceTime;
      lap++;
      if (lap >= LAPS) finish();
      else banner("lap " + (lap + 1) + "  ·  " + fmt(lt), 1800);
    }
  } else if (state === "wreck") {
    wreckT -= dt;
    if (wreckT <= 0) { state = "race"; resetToRoad(5); }
  } else if (state === "title") {
    // idle drift along the road for the attract screen
    const i = (Math.floor(performance.now() / 40)) % M;
    Object.assign(player, mk(i, 0));
    player.speed = 0;
    lastIdx = i;
  } else if (state === "count") {
    stepRival(0);
  } else if (state === "done") {
    stepRival(dt);
  }

  // camera: follows the heading with some lag, rides above the car
  const p = player;
  let dyaw = p.yaw - cam.yaw;
  while (dyaw > Math.PI) dyaw -= Math.PI * 2;
  while (dyaw < -Math.PI) dyaw += Math.PI * 2;
  cam.yaw += dyaw * Math.min(1, 5 * dt);
  const back = 13 + (p.speed || 0) * 0.04;
  cam.x = p.x - Math.cos(cam.yaw) * back;
  cam.y = p.y - Math.sin(cam.yaw) * back;
  const gc = groundAt(world, cam.x, cam.y);
  const targetH = Math.max(p.z + 6.5, gc + 4);
  cam.h += (targetH - cam.h) * Math.min(1, 8 * dt);
  if (cam.h < gc + 3) cam.h = gc + 3;
  const wantHz = H * 0.4 + Math.max(-14, Math.min(14, (cam.h - p.z - 6.5) * -1.5));
  cam.horizon += (wantHz - cam.horizon) * Math.min(1, 6 * dt);

  renderWorld(R, world, cam);
  if (state !== "title") drawCar(R, cam, rival, [60, 120, 235], { occlude: true });
  if (!(state === "wreck" && Math.floor(wreckT * 8) % 2)) drawCar(R, cam, player, [232, 56, 44], {});

  if (actx && gainNode && !muted) {
    const sp = p.speed || 0;
    const on = state === "race" || state === "count";
    osc.frequency.value = 55 + sp * 2.6 + (c.gas ? 18 : 0);
    gainNode.gain.value = on ? 0.05 + (c.gas ? 0.02 : 0) : 0;
  }
  hud();
  requestAnimationFrame(frame);
}

placeCars();
cam.x = player.x; cam.y = player.y; cam.h = player.z + 6.5;
$("start").addEventListener("click", startRace);
$("again").addEventListener("click", startRace);
$("newtrack").addEventListener("click", () => { location.search = "?seed=" + ((Math.random() * 99999) | 0); });
$("newtrack2").addEventListener("click", () => { location.search = "?seed=" + ((Math.random() * 99999) | 0); });
requestAnimationFrame(frame);

// read-only handle for poking at the game from the console
window.blockstunts = { world, get player() { return player; }, get state() { return state; }, get lap() { return lap; } };
