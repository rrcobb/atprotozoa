import { MISSIONS, buildMission } from "./levels.js";

const W = 320, H = 200, TS = 64;
const canvas = document.getElementById("view");
const ctx = canvas.getContext("2d");
const img = ctx.createImageData(W, H);
const buf = new Uint32Array(img.data.buffer);
const $ = (id) => document.getElementById(id);

// ---------- procedural textures (ABGR uint32) ----------
const px = (r, g, b) => (255 << 24) | (clamp(b) << 16) | (clamp(g) << 8) | clamp(r);
function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v | 0; }
function hash(x, y, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, cell, s) {
  const per = TS / cell, gx = x / cell, gy = y / cell;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
  const a = hash(x0 % per, y0 % per, s), b = hash((x0 + 1) % per, y0 % per, s);
  const c = hash(x0 % per, (y0 + 1) % per, s), d = hash((x0 + 1) % per, (y0 + 1) % per, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function makeTex(fn) {
  const t = new Uint32Array(TS * TS);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) t[y * TS + x] = fn(x, y);
  return t;
}
const TEX = [
  null,
  makeTex((x, y) => { // glacial ice with cracks
    const n = 0.5 * vnoise(x, y, 16, 1) + 0.3 * vnoise(x, y, 8, 2) + 0.2 * hash(x, y, 3);
    let r = 120 + n * 90, g = 175 + n * 70, b = 215 + n * 40;
    const crack = Math.abs(vnoise(x, y, 16, 7) - 0.5);
    if (crack < 0.035) { r *= 0.55; g *= 0.65; b *= 0.85; }
    if (y % 32 === 0 || x % 32 === 0) { r *= 0.8; g *= 0.85; b *= 0.92; }
    return px(r, g, b);
  }),
  makeTex((x, y) => { // brine-stained linea ridge
    const n = 0.5 * vnoise(x, y, 16, 11) + 0.3 * vnoise(x, y, 4, 12) + 0.2 * hash(x, y, 13);
    const stripe = Math.sin((y + vnoise(x, y, 16, 14) * 14) * 0.5) * 0.5 + 0.5;
    return px(110 + n * 70 + stripe * 24, 70 + n * 45 + stripe * 12, 50 + n * 32);
  }),
  makeTex((x, y) => { // exit hatch
    const edge = x < 4 || y < 4 || x > 59 || y > 59;
    if (edge) return px(40, 60, 70);
    const chev = ((x + Math.abs(y - 32)) % 16) < 7;
    return chev ? px(70, 255, 150) : px(10, 40, 30);
  }),
];

// ---------- procedural sprites ----------
function makeSprite(draw) {
  const c = document.createElement("canvas");
  c.width = c.height = TS;
  const g = c.getContext("2d");
  draw(g);
  return new Uint32Array(g.getImageData(0, 0, TS, TS).data.buffer);
}
const SPR = {
  drone: makeSprite((g) => {
    g.fillStyle = "#6e8aa3"; g.beginPath(); g.ellipse(32, 30, 24, 14, 0, 0, 7); g.fill();
    g.fillStyle = "#c9e4f5"; g.beginPath(); g.ellipse(32, 26, 20, 9, 0, 0, 7); g.fill();
    g.fillStyle = "#35506a"; g.fillRect(8, 36, 48, 4);
    g.strokeStyle = "#9fb8cc"; g.lineWidth = 3;
    for (const x of [14, 26, 38, 50]) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x + (x - 32) / 5, 56); g.stroke(); }
    g.fillStyle = "#ff3322"; g.beginPath(); g.arc(32, 28, 6, 0, 7); g.fill();
    g.fillStyle = "#ffd0c0"; g.fillRect(30, 26, 3, 3);
  }),
  crawler: makeSprite((g) => {
    g.strokeStyle = "#1c2f45"; g.lineWidth = 3;
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(32 + s * 8, 44); g.lineTo(32 + s * (18 + i * 4), 34 + i * 4); g.lineTo(32 + s * (24 + i * 5), 60); g.stroke();
    }
    g.fillStyle = "#274a6e"; g.beginPath(); g.ellipse(32, 44, 16, 11, 0, 0, 7); g.fill();
    g.fillStyle = "#3d6f9e"; g.beginPath(); g.ellipse(32, 41, 12, 6, 0, 0, 7); g.fill();
    g.fillStyle = "#ffa11c"; g.fillRect(24, 38, 5, 4); g.fillRect(35, 38, 5, 4);
    g.fillStyle = "#fff"; g.fillRect(25, 47, 3, 4); g.fillRect(31, 47, 3, 4); g.fillRect(37, 47, 3, 4);
  }),
  warden: makeSprite((g) => {
    g.fillStyle = "#2a3d52"; g.fillRect(14, 30, 36, 28); g.fillRect(8, 24, 12, 26); g.fillRect(44, 24, 12, 26);
    g.fillStyle = "#dcefff"; g.fillRect(18, 8, 28, 24);
    g.fillStyle = "#8fb3cc"; g.fillRect(18, 26, 28, 6);
    g.fillStyle = "#ff3322"; g.fillRect(24, 16, 16, 5);
    g.fillStyle = "#ffcc44"; g.beginPath(); g.arc(32, 42, 7, 0, 7); g.fill();
    g.fillStyle = "#5d7a94"; g.fillRect(16, 56, 12, 8); g.fillRect(36, 56, 12, 8);
    g.fillStyle = "#ff6a3d"; g.fillRect(4, 18, 6, 22); g.fillRect(54, 18, 6, 22);
  }),
  medkit: makeSprite((g) => {
    g.fillStyle = "#e8eef2"; g.fillRect(18, 40, 28, 22);
    g.fillStyle = "#d62d2d"; g.fillRect(29, 44, 6, 14); g.fillRect(25, 48, 14, 6);
  }),
  ammo: makeSprite((g) => {
    g.fillStyle = "#44525e"; g.fillRect(24, 38, 16, 24);
    g.fillStyle = "#ffd166"; g.fillRect(26, 42, 12, 14);
    g.fillStyle = "#fff4c0"; g.fillRect(29, 44, 3, 10);
  }),
  wreck: makeSprite((g) => {
    g.fillStyle = "#26323d"; g.beginPath(); g.ellipse(32, 56, 22, 7, 0, 0, 7); g.fill();
    g.fillStyle = "#4a5d6e"; g.fillRect(16, 50, 10, 6); g.fillRect(34, 48, 12, 8);
    g.fillStyle = "#ff8a3c"; g.fillRect(28, 46, 3, 4);
  }),
};

// ---------- audio ----------
let actx = null;
function audio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { actx = null; } }
  return actx;
}
function blip(freq, to, dur, type = "square", vol = 0.06) {
  const a = audio();
  if (!a) return;
  const o = a.createOscillator(), gn = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), a.currentTime + dur);
  gn.gain.setValueAtTime(vol, a.currentTime);
  gn.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(gn).connect(a.destination);
  o.start();
  o.stop(a.currentTime + dur);
}
const sfx = {
  fire: () => blip(900, 120, 0.14, "sawtooth", 0.07),
  hurt: () => blip(160, 50, 0.22, "sawtooth", 0.1),
  foeShot: () => blip(500, 200, 0.16, "square", 0.04),
  die: () => blip(300, 40, 0.35, "triangle", 0.08),
  pick: () => blip(520, 1040, 0.12, "triangle", 0.06),
  win: () => { blip(440, 880, 0.3, "triangle"); setTimeout(() => blip(660, 1320, 0.4, "triangle"), 180); },
};

// ---------- game state ----------
const STATS = {
  drone: { hp: 4, r: 0.35, speed: 1.4, scale: 0.7 },
  crawler: { hp: 3, r: 0.3, speed: 2.5, scale: 0.55 },
  warden: { hp: 45, r: 0.6, speed: 1.1, scale: 1.0 },
};
const SAVE_KEY = "icewar.mission";
let state = "title"; // title | briefing | playing | paused | dead | done | victory
let mi = 0, level = null, grid = null, N = 0;
const player = { x: 1.5, y: 1.5, a: 0, hp: 100, ammo: 40, cool: 0, flash: 0, bob: 0 };
let foes = [], items = [], time = 0, kills = 0, totalFoes = 0, hurtT = 0, msgT = 0, lastNoise = -9, missionTime = 0, locked = false;
const keys = {};

const isWall = (x, y) => { const cx = Math.floor(x), cy = Math.floor(y); return cx < 0 || cy < 0 || cx >= N || cy >= N || grid[cy][cx] !== 0; };
function blocked(x, y, r) { return isWall(x - r, y - r) || isWall(x + r, y - r) || isWall(x - r, y + r) || isWall(x + r, y + r); }
function tryMove(o, dx, dy, r) {
  if (!blocked(o.x + dx, o.y, r)) o.x += dx;
  if (!blocked(o.x, o.y + dy, r)) o.y += dy;
}

// DDA raycast; returns distance along the ray (perpendicular for camera rays)
const rc = { dist: 0, side: 0, tile: 1, frac: 0 };
function cast(ox, oy, dx, dy) {
  if (dx === 0) dx = 1e-9;
  if (dy === 0) dy = 1e-9;
  let mx = Math.floor(ox), my = Math.floor(oy);
  const ddx = Math.abs(1 / dx), ddy = Math.abs(1 / dy);
  const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
  let sdx = dx < 0 ? (ox - mx) * ddx : (mx + 1 - ox) * ddx;
  let sdy = dy < 0 ? (oy - my) * ddy : (my + 1 - oy) * ddy;
  let side = 0;
  for (let i = 0; i < 512; i++) {
    if (sdx < sdy) { sdx += ddx; mx += sx; side = 0; } else { sdy += ddy; my += sy; side = 1; }
    if (mx < 0 || my < 0 || mx >= N || my >= N) { rc.tile = 1; break; }
    const t = grid[my][mx];
    if (t) { rc.tile = t; break; }
  }
  rc.side = side;
  rc.dist = side === 0 ? sdx - ddx : sdy - ddy;
  const hx = side === 0 ? oy + rc.dist * dy : ox + rc.dist * dx;
  rc.frac = hx - Math.floor(hx);
  rc.dx = dx; rc.dy = dy;
  return rc.dist;
}
function hasLOS(ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  return cast(ax, ay, dx / d, dy / d) >= d;
}

// ---------- mission control ----------
function loadMission(i) {
  mi = i;
  level = buildMission(i);
  grid = level.grid; N = level.n;
  player.x = level.start[0]; player.y = level.start[1];
  player.a = 0; player.hp = 100; player.ammo = 40; player.cool = 0; player.flash = 0;
  foes = []; items = [];
  for (const e of level.ents) {
    if (STATS[e.type]) foes.push({ ...e, hp: STATS[e.type].hp, state: 0, cool: 1, flash: 0, dead: false, ph: Math.random() * 6 });
    else items.push({ ...e, taken: false });
  }
  totalFoes = foes.length; kills = 0; missionTime = 0;
  // face along the first open corridor
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    if (!isWall(player.x + Math.cos(a), player.y + Math.sin(a))) { player.a = a; break; }
  }
}
function say(t) { const m = $("msg"); m.textContent = t; m.classList.add("on"); msgT = 2.6; }
const best = () => Math.min(MISSIONS.length - 1, +(localStorage.getItem(SAVE_KEY) || 0) || 0);

function setState(s) { state = s; renderOverlay(); }
function renderOverlay() {
  const ov = $("overlay"), body = $("ovBody");
  ov.hidden = state === "playing";
  if (state === "playing") return;
  const m = MISSIONS[mi];
  const share = (text) => `<a class="btn" target="_blank" rel="noopener" href="https://bsky.app/intent/compose?text=${encodeURIComponent(text + "\nhttps://icewar.bisks.net/")}">post to bluesky</a>`;
  if (state === "title") {
    const b = best();
    body.innerHTML = `<h1>ICE WAR</h1><p>Europa, 2147. The shell is thin, the ocean is below, and something has been waiting under the ice.</p>
      <p class="small">single-player campaign · 5 missions</p>
      <div class="row"><button class="main" data-act="start" data-m="0">new campaign</button>${b > 0 ? `<button data-act="start" data-m="${b}">continue: mission ${b + 1}</button>` : ""}</div>
      <p class="small">WASD move/strafe · ←/→ or mouse turn · click or space fire · esc pause</p>`;
  } else if (state === "briefing") {
    body.innerHTML = `<h2>MISSION ${mi + 1} / ${MISSIONS.length}</h2><h1 style="font-size:clamp(18px,4.5vw,40px);letter-spacing:.15em">${m.name}</h1>
      <p class="small">${m.place}</p><p>${m.brief}</p><p class="small">${m.drones + m.crawlers + m.boss} hostiles · find the green hatch</p>
      <div class="row"><button class="main" data-act="deploy">deploy</button></div>`;
  } else if (state === "paused") {
    body.innerHTML = `<h2>PAUSED</h2><div class="row"><button class="main" data-act="resume">resume</button><button data-act="restart">restart mission</button></div>`;
  } else if (state === "dead") {
    body.innerHTML = `<h1 style="color:#ff6a5c;text-shadow:0 0 20px #a22">K.I.A.</h1><p>The ice keeps what it takes. Mission ${mi + 1}: ${m.name}.</p>
      <div class="row"><button class="main" data-act="restart">retry mission</button>${share(`I died on mission ${mi + 1} of ICE WAR (${m.name}) on Europa.`)}</div>`;
  } else if (state === "done") {
    body.innerHTML = `<h2>MISSION ${mi + 1} COMPLETE</h2><p>${kills}/${totalFoes} hostiles down · ${Math.round(missionTime)}s · ${Math.round(player.hp)}% health</p>
      <div class="row"><button class="main" data-act="next">next mission</button></div>`;
  } else if (state === "victory") {
    body.innerHTML = `<h1>THE OCEAN</h1><p>The Warden is scrap and the hatch is open. Beneath you, Europa's ocean waits, black and enormous. The ice war is over.</p>
      <div class="row"><button class="main" data-act="start" data-m="0">play again</button>${share("I ended the ICE WAR on Europa. All five missions cleared.")}</div>`;
  }
}
$("overlay").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  audio();
  const act = b.dataset.act;
  if (act === "start") { loadMission(+b.dataset.m); setState("briefing"); }
  else if (act === "deploy" || act === "resume") { play(); }
  else if (act === "restart") { loadMission(mi); play(); }
  else if (act === "next") { loadMission(mi + 1); setState("briefing"); }
});
function play() {
  keys.fire = false;
  setState("playing");
  if (!("ontouchstart" in window)) canvas.requestPointerLock?.();
}
function finishMission() {
  sfx.win();
  if (mi + 1 >= MISSIONS.length) { localStorage.setItem(SAVE_KEY, "0"); exitLock(); setState("victory"); return; }
  localStorage.setItem(SAVE_KEY, String(mi + 1));
  exitLock(); setState("done");
}
function exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }

// ---------- input ----------
const KEYMAP = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "strafeL", KeyD: "strafeR", ArrowLeft: "left", ArrowRight: "right", Space: "fire", ControlLeft: "fire" };
addEventListener("keydown", (e) => {
  if (e.code === "Escape" && state === "playing") { exitLock(); setState("paused"); return; }
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; if (state === "playing") e.preventDefault(); }
});
addEventListener("keyup", (e) => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });
addEventListener("blur", () => { for (const k in keys) keys[k] = false; });
document.addEventListener("pointerlockchange", () => {
  locked = document.pointerLockElement === canvas;
  if (!locked && state === "playing" && !("ontouchstart" in window)) setState("paused");
});
document.addEventListener("mousemove", (e) => { if (locked && state === "playing") player.a += e.movementX * 0.0025; });
canvas.addEventListener("mousedown", (e) => {
  if (state !== "playing") return;
  if (!locked && !("ontouchstart" in window)) canvas.requestPointerLock?.();
  keys.fire = true; e.preventDefault();
});
addEventListener("mouseup", () => { keys.fire = false; });
if ("ontouchstart" in window) {
  $("touch").classList.add("on");
  for (const b of $("touch").querySelectorAll("button")) {
    const k = b.dataset.k;
    b.addEventListener("touchstart", (e) => { keys[k] = true; e.preventDefault(); }, { passive: false });
    const up = () => { keys[k] = false; };
    b.addEventListener("touchend", up); b.addEventListener("touchcancel", up);
  }
}

// ---------- simulation ----------
function hurt(d) {
  player.hp -= d; hurtT = 0.35; sfx.hurt();
  if (player.hp <= 0) { player.hp = 0; exitLock(); sfx.die(); setState("dead"); }
}
function fire() {
  if (player.cool > 0) return;
  if (player.ammo <= 0) { say("out of cells"); player.cool = 0.4; return; }
  player.ammo--; player.cool = 0.28; player.flash = 0.1; sfx.fire(); lastNoise = time;
  const dx = Math.cos(player.a), dy = Math.sin(player.a);
  const wall = cast(player.x, player.y, dx, dy);
  let target = null, bestAlong = wall;
  for (const f of foes) {
    if (f.dead) continue;
    const rx = f.x - player.x, ry = f.y - player.y;
    const along = rx * dx + ry * dy;
    if (along < 0.2 || along > bestAlong) continue;
    if (Math.abs(rx * dy - ry * dx) < STATS[f.type].r) { target = f; bestAlong = along; }
  }
  if (target) {
    target.hp -= 2 + (Math.random() < 0.5 ? 1 : 0);
    target.state = 1; target.pain = 0.12;
    if (target.hp <= 0) {
      target.dead = true; kills++; sfx.die();
      if (target.type === "warden") say("the Ice Warden falls — the hatch unseals");
    }
  }
}
function updateFoe(f, dt) {
  const st = STATS[f.type];
  const dx = player.x - f.x, dy = player.y - f.y, d = Math.hypot(dx, dy);
  f.cool -= dt; f.flash -= dt; if (f.pain) f.pain -= dt;
  const sees = d < 16 && hasLOS(f.x, f.y, player.x, player.y);
  if (f.state === 0) {
    if (sees || (time - lastNoise < 0.4 && d < 12)) f.state = 1; else return;
  }
  const ux = dx / d, uy = dy / d;
  let mx = 0, my = 0;
  if (f.type === "crawler") {
    if (d > 0.8) { mx = ux; my = uy; }
    if (d < 1.0 && f.cool <= 0) { f.cool = 0.7; hurt(8 + Math.random() * 5); }
  } else {
    const want = f.type === "warden" ? 4.5 : 5;
    const sw = Math.sin(time * 1.3 + f.ph) * 0.6;
    if (d > want + 1) { mx = ux; my = uy; } else if (d < want - 1.5) { mx = -ux; my = -uy; }
    mx += -uy * sw; my += ux * sw;
    if (sees && f.cool <= 0) {
      f.cool = f.type === "warden" ? 0.55 + Math.random() * 0.3 : 1.1 + Math.random() * 0.8;
      f.flash = 0.18; sfx.foeShot();
      const acc = Math.min(0.8, Math.max(0.25, 0.85 - d * 0.05));
      if (Math.random() < acc) hurt(f.type === "warden" ? 9 + Math.random() * 7 : 5 + Math.random() * 6);
    }
  }
  const l = Math.hypot(mx, my) || 1;
  tryMove(f, (mx / l) * st.speed * dt, (my / l) * st.speed * dt, 0.28);
}
function update(dt) {
  time += dt; missionTime += dt;
  if (msgT > 0 && (msgT -= dt) <= 0) $("msg").classList.remove("on");
  if (hurtT > 0) hurtT -= dt;
  player.cool -= dt; player.flash -= dt;
  const turn = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  player.a += turn * 2.4 * dt;
  const fw = (keys.up ? 1 : 0) - (keys.down ? 1 : 0), sd = (keys.strafeR ? 1 : 0) - (keys.strafeL ? 1 : 0);
  const sp = 3.2 * dt, ca = Math.cos(player.a), sa = Math.sin(player.a);
  let mx = fw * ca - sd * sa, my = fw * sa + sd * ca;
  const l = Math.hypot(mx, my);
  if (l > 0) { tryMove(player, (mx / l) * sp, (my / l) * sp, 0.25); player.bob += dt * 9; }
  if (keys.fire) fire();
  for (const f of foes) if (!f.dead) updateFoe(f, dt);
  for (const it of items) {
    if (it.taken || Math.hypot(it.x - player.x, it.y - player.y) > 0.6) continue;
    if (it.type === "medkit" && player.hp < 100) { it.taken = true; player.hp = Math.min(100, player.hp + 30); say("+30 health"); sfx.pick(); }
    if (it.type === "ammo") { it.taken = true; player.ammo += 15; say("+15 cells"); sfx.pick(); }
  }
  // exit hatch
  const ex = level.exit[0] + 0.5, ey = level.exit[1] + 0.5;
  if (Math.hypot(ex - player.x, ey - player.y) < 1.25) {
    const wardenUp = foes.some((f) => f.type === "warden" && !f.dead);
    if (wardenUp) { if (msgT <= 0) say("the hatch is sealed — the Warden still stands"); }
    else { finishMission(); return; }
  }
  $("hp").textContent = `HP ${Math.ceil(player.hp)}`;
  $("ammo").textContent = `CELLS ${player.ammo}`;
  $("mission").textContent = `M${mi + 1} ${MISSIONS[mi].name.toUpperCase()}`;
  $("foes").textContent = `HOSTILES ${totalFoes - kills}`;
  $("hurt").style.opacity = hurtT > 0 ? Math.min(1, hurtT * 3) : 0;
}

// ---------- rendering ----------
const zbuf = new Float32Array(W);
const FOGD = 14;
function render() {
  // floor / ceiling gradients
  for (let y = 0; y < H; y++) {
    const t = Math.abs(y - H / 2) / (H / 2);
    const c = y < H / 2 ? px(4 + 18 * (1 - t), 8 + 26 * (1 - t), 20 + 40 * (1 - t)) : px(18 + 60 * t, 34 + 80 * t, 52 + 100 * t);
    buf.fill(c, y * W, (y + 1) * W);
  }
  const dirx = Math.cos(player.a), diry = Math.sin(player.a);
  const plx = -diry * 0.66, ply = dirx * 0.66;
  for (let x = 0; x < W; x++) {
    const cx = (2 * x) / W - 1;
    const rdx = dirx + plx * cx, rdy = diry + ply * cx;
    const d = cast(player.x, player.y, rdx, rdy);
    zbuf[x] = d;
    const lh = Math.floor(H / d);
    let y0 = Math.floor(H / 2 - lh / 2), y1 = Math.floor(H / 2 + lh / 2);
    let tx = Math.floor(rc.frac * TS);
    if ((rc.side === 0 && rdx > 0) || (rc.side === 1 && rdy < 0)) tx = TS - 1 - tx;
    const tex = TEX[rc.tile];
    const shade = Math.max(0.12, 1 - d / FOGD) * (rc.side ? 0.78 : 1);
    const step = TS / lh;
    let tp = 0;
    if (y0 < 0) { tp = -y0 * step; y0 = 0; }
    if (y1 > H) y1 = H;
    for (let y = y0; y < y1; y++, tp += step) {
      const c = tex[(Math.min(TS - 1, tp | 0)) * TS + tx];
      buf[y * W + x] = (255 << 24) | ((((c >> 16) & 255) * shade) << 16) | ((((c >> 8) & 255) * shade) << 8) | ((c & 255) * shade) | 0;
    }
  }
  // sprites
  const sprites = [];
  for (const f of foes) sprites.push({ x: f.x, y: f.y, tex: f.dead ? SPR.wreck : SPR[f.type], s: f.dead ? 0.4 : STATS[f.type].scale, bob: f.dead ? 0 : Math.sin(time * 3 + f.ph) * (f.type === "drone" ? 0.06 : 0), hot: !f.dead && (f.flash > 0 || f.pain > 0) });
  for (const it of items) if (!it.taken) sprites.push({ x: it.x, y: it.y, tex: SPR[it.type], s: 0.5, bob: 0 });
  for (const s of sprites) s.d = (s.x - player.x) ** 2 + (s.y - player.y) ** 2;
  sprites.sort((a, b) => b.d - a.d);
  const inv = 1 / (plx * diry - dirx * ply);
  for (const s of sprites) {
    const sx = s.x - player.x, sy = s.y - player.y;
    const tx = inv * (diry * sx - dirx * sy), ty = inv * (-ply * sx + plx * sy);
    if (ty < 0.15) continue;
    const scrX = Math.floor((W / 2) * (1 + tx / ty));
    const full = H / ty, sh = Math.floor(full * s.s), sw = sh;
    const cy = H / 2 + (1 - s.s) * full / 2 - s.bob * full;
    const top = Math.floor(cy - sh / 2), left = Math.floor(scrX - sw / 2);
    const shade = Math.max(0.15, 1 - ty / FOGD);
    for (let x = Math.max(0, left); x < Math.min(W, left + sw); x++) {
      if (ty >= zbuf[x]) continue;
      const u = Math.floor(((x - left) / sw) * TS);
      for (let y = Math.max(0, top); y < Math.min(H, top + sh); y++) {
        const v = Math.floor(((y - top) / sh) * TS);
        const c = s.tex[v * TS + u];
        if ((c >>> 24) < 128) continue;
        let r = (c & 255) * shade, g = ((c >> 8) & 255) * shade, b = ((c >> 16) & 255) * shade;
        if (s.hot) { r = r * 0.5 + 140; g *= 0.7; b *= 0.7; }
        buf[y * W + x] = (255 << 24) | (clamp(b) << 16) | (clamp(g) << 8) | clamp(r);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  // weapon
  const bob = Math.sin(player.bob) * 3, kick = player.flash > 0 ? 6 : 0;
  const wx = W / 2 + 40 + Math.cos(player.bob * 0.5) * 3, wy = H - 34 + Math.abs(bob) + kick;
  ctx.fillStyle = "#1a2530"; ctx.beginPath(); ctx.moveTo(wx - 28, H); ctx.lineTo(wx - 8, wy); ctx.lineTo(wx + 8, wy); ctx.lineTo(wx + 34, H); ctx.fill();
  ctx.fillStyle = "#3a5266"; ctx.fillRect(wx - 7, wy - 10, 14, 12);
  ctx.fillStyle = player.flash > 0 ? "#fff" : "#ff8a3c"; ctx.fillRect(wx - 3, wy - 14, 6, 6);
  if (player.flash > 0) {
    const g = ctx.createRadialGradient(wx, wy - 14, 1, wx, wy - 14, 26);
    g.addColorStop(0, "rgba(255,230,160,.9)"); g.addColorStop(1, "rgba(255,120,40,0)");
    ctx.fillStyle = g; ctx.fillRect(wx - 30, wy - 44, 60, 60);
  }
  // crosshair
  ctx.fillStyle = "rgba(255,255,255,.75)";
  ctx.fillRect(W / 2 - 4, H / 2, 3, 1); ctx.fillRect(W / 2 + 2, H / 2, 3, 1);
  ctx.fillRect(W / 2, H / 2 - 4, 1, 3); ctx.fillRect(W / 2, H / 2 + 2, 1, 3);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === "playing") update(dt);
  if (level) render();
  requestAnimationFrame(frame);
}
renderOverlay();
requestAnimationFrame(frame);
