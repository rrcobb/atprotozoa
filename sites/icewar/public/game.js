import { MISSIONS, buildMission } from "./levels.js";
import { QUOTES } from "./quotes.js";
import { AW, AH, drawAtlas, drawGlobe, heightAt, metres, sites, distKm } from "./atlas.js";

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
  armor: makeSprite((g) => {
    g.fillStyle = "#2f6f8f"; g.beginPath(); g.moveTo(18, 40); g.lineTo(46, 40); g.lineTo(42, 62); g.lineTo(22, 62); g.fill();
    g.fillStyle = "#8fe0ff"; g.fillRect(28, 44, 8, 14);
  }),
  shotgun: makeSprite((g) => {
    g.fillStyle = "#44525e"; g.fillRect(10, 52, 44, 6);
    g.fillStyle = "#ff8a3c"; g.fillRect(10, 48, 20, 4); g.fillStyle = "#8a6a3c"; g.fillRect(38, 58, 14, 4);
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
  boom: () => { blip(260, 40, 0.3, "sawtooth", 0.1); blip(90, 30, 0.35, "square", 0.08); },
  empty: () => blip(200, 150, 0.05, "square", 0.04),
  tick: () => blip(1400, 900, 0.03, "square", 0.03),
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
const SAVE_KEY = "icewar.mission", TIME_KEY = "icewar.besttimes", SET_KEY = "icewar.settings";
const DIFFS = { cadet: { dmg: 0.6, label: "cadet" }, trooper: { dmg: 1, label: "trooper" }, veteran: { dmg: 1.5, label: "veteran" } };
const settings = Object.assign({ diff: "trooper", sens: 1 }, (() => { try { return JSON.parse(localStorage.getItem(SET_KEY)) || {}; } catch { return {}; } })());
if (!DIFFS[settings.diff]) settings.diff = "trooper";
settings.sens = Math.min(3, Math.max(0.3, +settings.sens || 1));
const saveSettings = () => localStorage.setItem(SET_KEY, JSON.stringify(settings));
const bestTimes = (() => { try { return JSON.parse(localStorage.getItem(TIME_KEY)) || {}; } catch { return {}; } })();
const WEAPONS = [{ name: "ARC PISTOL", cost: 1, cool: 0.28 }, { name: "BREACHER", cost: 3, cool: 0.85 }];
let state = "title"; // title | atlas | loading | briefing | playing | paused | dead | done | victory
let mi = 0, level = null, grid = null, N = 0;
const player = { x: 1.5, y: 1.5, a: 0, hp: 100, armor: 0, ammo: 40, cool: 0, flash: 0, bob: 0, weapon: 0, hasShotgun: false };
let hitT = 0, hitKill = false, hurtSide = 0, showMap = false, explored = null, lastCell = -1, loadAt = 0, atlasSel = -1;
let foes = [], items = [], time = 0, kills = 0, totalFoes = 0, hurtT = 0, msgT = 0, lastNoise = -9, missionTime = 0, locked = false;
const keys = {};
const TOUCH = "ontouchstart" in window || (matchMedia && matchMedia("(pointer: coarse)").matches);
const joy = { x: 0, y: 0 }; // virtual stick, -1..1 (x right, y forward)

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
  player.a = 0; player.hp = 100; player.armor = 0; player.ammo = 40; player.cool = 0; player.flash = 0;
  player.hasShotgun = i > 1; player.weapon = player.hasShotgun ? 1 : 0; // the breacher is a pickup on mission 2 and carries on from there
  explored = new Uint8Array(N * N); lastCell = -1; showMap = false; hitT = 0;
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

const rankFor = (frac, t, par) => { const pts = frac * 50 + Math.min(1, par / Math.max(1, t)) * 50; return pts >= 92 ? "S" : pts >= 75 ? "A" : pts >= 55 ? "B" : "C"; };
function settingsHTML() {
  return `<div class="row">${Object.keys(DIFFS).map((k) => `<button data-diff="${k}" class="${settings.diff === k ? "main" : ""}">${DIFFS[k].label}</button>`).join("")}</div>
    <p class="small">look sensitivity <input type="range" id="sens" min="0.3" max="3" step="0.1" value="${settings.sens}"></p>`;
}
function setState(s) { state = s; if (s !== "playing") { joy.x = joy.y = 0; keys.fire = keys.sprint = false; } renderOverlay(); }
function renderOverlay() {
  const ov = $("overlay"), body = $("ovBody");
  ov.hidden = state === "playing";
  if (state === "playing") return;
  const m = MISSIONS[mi];
  const share = (text) => `<a class="btn" target="_blank" rel="noopener" href="https://bsky.app/intent/compose?text=${encodeURIComponent(text + "\nhttps://icewar.bisks.net/")}">post to bluesky</a>`;
  if (state === "title") {
    const b = best();
    body.innerHTML = `<h1>ICE WAR</h1><p>Europa, 2147. The shell is thin, the ocean is below, and something has been waiting under the ice.</p>
      <p class="small">single-player campaign · ${MISSIONS.length} missions</p>
      <div class="row"><button class="main" data-act="start" data-m="0">new campaign</button>${b > 0 ? `<button data-act="start" data-m="${b}">continue: mission ${b + 1}</button>` : ""}<button data-act="atlas">europa atlas</button></div>
      ${settingsHTML()}
      <p class="small">${TOUCH ? "left stick move (push past the rim to run) · drag the view to look · FIRE · GUN swaps weapon · MAP" : "WASD move/strafe · shift sprint · ←/→ or mouse turn · click or space fire · 1/2 weapon · tab map · esc pause"}</p>`;
  } else if (state === "atlas") {
    body.innerHTML = `<h2>EUROPA ATLAS</h2>
      <canvas id="atlas" width="${AW}" height="${AH}"></canvas><canvas id="globe" width="300" height="300" hidden></canvas>
      <div class="row tight"><button data-at="view">view: map</button><button data-at="mode">imagery</button><button data-at="grid">grid</button><button data-at="names">names</button><button data-at="ruler">ruler</button></div>
      <p class="small" id="atRead">${TOUCH ? "tap" : "hover the map ·"} a site · globe view: drag to spin</p><p id="atInfo"></p>
      <div class="row"><button data-act="title">back</button></div>`;
    atlasUI();
  } else if (state === "loading") {
    const q = QUOTES[loadQuote];
    body.innerHTML = `<h2>MISSION ${mi + 1} / ${MISSIONS.length}</h2><h1 style="font-size:clamp(18px,4.5vw,40px);letter-spacing:.15em">${m.name}</h1>
      <p class="quote">“${q.t}”</p><p class="small">${q.by}${q.note ? " — " + q.note : ""}</p>
      <div class="bar"><i id="loadBar"></i></div>
      <div class="row"><button data-act="skip">skip</button></div>`;
  } else if (state === "briefing") {
    const lat = Math.abs(m.lat) + (m.lat < 0 ? "°S" : "°N"), lon = m.lon + "°W";
    body.innerHTML = `<h2>MISSION ${mi + 1} / ${MISSIONS.length}</h2><h1 style="font-size:clamp(18px,4.5vw,40px);letter-spacing:.15em">${m.name}</h1>
      <p class="small">${m.place} · ${lat} ${lon} · par ${m.par}s${bestTimes[mi] ? " · best " + bestTimes[mi] + "s" : ""}</p>
      <canvas id="miniAtlas" width="${AW}" height="${AH}"></canvas>
      <p>${m.brief}</p><p class="small">${m.drones + m.crawlers + m.boss} hostiles · find the green hatch</p>
      <div class="row"><button class="main" data-act="deploy">deploy</button></div>`;
    drawAtlas($("miniAtlas"), { mode: "imagery", opacity: 1, current: mi, unlocked: mi, names: false, grid: true });
  } else if (state === "paused") {
    body.innerHTML = `<h2>PAUSED</h2><div class="row"><button class="main" data-act="resume">resume</button><button data-act="restart">restart mission</button></div>${settingsHTML()}`;
  } else if (state === "dead") {
    body.innerHTML = `<h1 style="color:#ff6a5c;text-shadow:0 0 20px #a22">K.I.A.</h1><p>The ice keeps what it takes. Mission ${mi + 1}: ${m.name}.</p>
      <div class="row"><button class="main" data-act="restart">retry mission</button>${share(`I died on mission ${mi + 1} of ICE WAR (${m.name}) on Europa.`)}</div>`;
  } else if (state === "done") {
    const t = Math.round(missionTime), rank = rankFor(kills / Math.max(1, totalFoes), missionTime, m.par);
    body.innerHTML = `<h2>MISSION ${mi + 1} COMPLETE</h2><h1 class="rank">${rank}</h1><p>${kills}/${totalFoes} hostiles down · ${t}s (par ${m.par}s) · ${Math.round(player.hp)}% health</p>
      <div class="row"><button class="main" data-act="next">next mission</button>${share(`ICE WAR mission ${mi + 1} (${m.name}): rank ${rank}, ${t}s.`)}</div>`;
  } else if (state === "victory") {
    body.innerHTML = `<h1>THE OCEAN</h1><p>The Warden is scrap and the hatch is open. Beneath you, Europa's ocean waits, black and enormous. The ice war is over.</p><p class="small">Science Forever.</p>
      <div class="row"><button class="main" data-act="start" data-m="0">play again</button>${share(`I ended the ICE WAR on Europa. All ${MISSIONS.length} missions cleared.`)}</div>`;
  }
}

// ---------- atlas screen (after eu.mino.mobi/map) ----------
const atlas = { mode: "imagery", view: "map", grid: true, names: true, ruler: false, pts: [], lat: 10, lon: 200, spin: true };
const MODES = ["imagery", "elevation", "relief"];
function atlasUI() {
  const map = $("atlas"), globe = $("globe");
  const showSite = (pick) => {
    atlasSel = pick;
    if (pick < 0) { $("atInfo").textContent = ""; return; }
    const m = MISSIONS[pick], open = pick <= best();
    $("atInfo").innerHTML = `<b>${m.name}</b> — ${m.place}<br><span class="small">${open ? m.brief : "locked: clear the earlier missions first"}</span>${open ? `<div class="row"><button class="main" data-act="start" data-m="${pick}">deploy here</button></div>` : ""}`;
  };
  const paint = () => {
    map.hidden = atlas.view !== "map"; globe.hidden = atlas.view !== "globe";
    if (atlas.view === "map") drawAtlas(map, { mode: atlas.mode, opacity: 0.85, current: atlasSel, unlocked: best(), names: atlas.names, grid: atlas.grid, ruler: atlas.pts });
    else globePts = drawGlobe(globe, { lat: atlas.lat, lon: atlas.lon }, { current: atlasSel, unlocked: best(), names: atlas.names });
  };
  let globePts = [];
  const at = (e) => { const r = map.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * AW, y: ((e.clientY - r.top) / r.height) * AH }; };
  const sync = () => {
    for (const b of $("ovBody").querySelectorAll("button[data-at]")) {
      const k = b.dataset.at;
      b.classList.toggle("main", k === "view" ? atlas.view === "globe" : k === "mode" ? false : !!atlas[k]);
      if (k === "mode") b.textContent = atlas.mode;
      if (k === "view") b.textContent = "view: " + atlas.view;
      b.hidden = atlas.view === "globe" && (k === "grid" || k === "ruler" || k === "mode");
    }
  };
  for (const b of $("ovBody").querySelectorAll("button[data-at]")) {
    const k = b.dataset.at;
    b.onclick = () => {
      if (k === "mode") atlas.mode = MODES[(MODES.indexOf(atlas.mode) + 1) % MODES.length];
      else if (k === "view") atlas.view = atlas.view === "map" ? "globe" : "map";
      else atlas[k] = !atlas[k];
      if (k === "ruler") atlas.pts = [];
      sync(); paint();
    };
  }
  map.onpointermove = (e) => {
    const p = at(e), lat = Math.round(90 - p.y), lon = Math.round((360 - p.x) % 360);
    $("atRead").textContent = `${Math.abs(lat)}°${lat < 0 ? "S" : "N"} ${lon}°W · local height ${metres(heightAt(p.x, p.y))} m`;
  };
  map.onclick = (e) => {
    const p = at(e);
    map.onpointermove(e);
    if (atlas.ruler) {
      atlas.pts = atlas.pts.length >= 2 ? [p] : [...atlas.pts, p];
      if (atlas.pts.length === 2) $("atInfo").textContent = `distance ${Math.round(distKm(atlas.pts[0], atlas.pts[1]))} km along the surface`;
      paint(); return;
    }
    let pick = -1, bd = TOUCH ? 16 : 10;
    for (const s of sites()) { const d = Math.hypot(s.x - p.x, s.y - p.y); if (d < bd) { bd = d; pick = s.i; } }
    showSite(pick); paint();
  };
  // globe: drag to spin it, tap a site to select it; it turns on its own until touched
  let drag = null, moved = 0;
  globe.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY }; moved = 0; atlas.spin = false; globe.setPointerCapture?.(e.pointerId); };
  globe.onpointermove = (e) => {
    if (!drag) return;
    const k = 180 / globe.getBoundingClientRect().width;
    atlas.lon = (atlas.lon - (e.clientX - drag.x) * k * 1.15 + 360) % 360;
    atlas.lat = Math.max(-80, Math.min(80, atlas.lat + (e.clientY - drag.y) * k * 1.15));
    moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y); drag = { x: e.clientX, y: e.clientY };
    $("atRead").textContent = `${Math.abs(Math.round(atlas.lat))}°${atlas.lat < 0 ? "S" : "N"} ${Math.round((360 - atlas.lon) % 360)}°W at centre`;
    paint();
  };
  globe.onpointerup = (e) => {
    if (!drag) return; drag = null;
    if (moved > 6) return;
    const r = globe.getBoundingClientRect(), gx = ((e.clientX - r.left) / r.width) * globe.width, gy = ((e.clientY - r.top) / r.height) * globe.height;
    let pick = -1, bd = TOUCH ? 26 : 16;
    for (const s of globePts) { const d = Math.hypot(s.x - gx, s.y - gy); if (d < bd) { bd = d; pick = s.i; } }
    showSite(pick); paint();
  };
  globe.onpointercancel = () => { drag = null; };
  sync(); paint();
  let t0 = performance.now();
  const spin = (now) => {
    if (state !== "atlas" || !globe.isConnected) return;
    if (atlas.view === "globe" && atlas.spin) { atlas.lon = (atlas.lon + (now - t0) * 0.008) % 360; paint(); }
    t0 = now; requestAnimationFrame(spin);
  };
  requestAnimationFrame(spin);
}
let loadQuote = 0;
function beginLoad(i) {
  loadMission(i);
  loadQuote = Math.floor(Math.random() * QUOTES.length);
  loadAt = performance.now();
  setState("loading");
}
$("overlay").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  audio();
  const act = b.dataset.act;
  if (act === "start") { beginLoad(+b.dataset.m); }
  else if (act === "atlas") { atlasSel = -1; atlas.spin = true; setState("atlas"); }
  else if (act === "title") { setState("title"); }
  else if (act === "skip") { setState("briefing"); }
  else if (act === "deploy" || act === "resume") { play(); }
  else if (act === "restart") { loadMission(mi); play(); }
  else if (act === "next") { beginLoad(mi + 1); }
});
$("overlay").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-diff]");
  if (!b) return;
  settings.diff = b.dataset.diff; saveSettings(); renderOverlay();
});
$("overlay").addEventListener("input", (e) => {
  if (e.target.id === "sens") { settings.sens = +e.target.value; saveSettings(); }
});
function play() {
  keys.fire = false;
  setState("playing");
  if (!TOUCH) canvas.requestPointerLock?.();
}
function finishMission() {
  sfx.win();
  const t = Math.round(missionTime);
  if (!bestTimes[mi] || t < bestTimes[mi]) { bestTimes[mi] = t; localStorage.setItem(TIME_KEY, JSON.stringify(bestTimes)); }
  if (mi + 1 >= MISSIONS.length) { localStorage.setItem(SAVE_KEY, "0"); exitLock(); setState("victory"); return; }
  localStorage.setItem(SAVE_KEY, String(mi + 1));
  exitLock(); setState("done");
}
function exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }

// ---------- input ----------
const KEYMAP = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "strafeL", KeyD: "strafeR", ArrowLeft: "left", ArrowRight: "right", Space: "fire", ControlLeft: "fire", ShiftLeft: "sprint", ShiftRight: "sprint" };
addEventListener("keydown", (e) => {
  if (e.code === "Escape" && state === "playing") { exitLock(); setState("paused"); return; }
  if (state === "playing" && !e.repeat) {
    if (e.code === "Tab" || e.code === "KeyM") { showMap = !showMap; e.preventDefault(); sfx.tick(); return; }
    if (e.code === "Digit1") { selectWeapon(0); return; }
    if (e.code === "Digit2") { selectWeapon(1); return; }
    if (e.code === "KeyQ") { selectWeapon(player.weapon ? 0 : 1); return; }
  }
  if (state === "loading" && (e.code === "Space" || e.code === "Enter")) { setState("briefing"); return; }
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; if (state === "playing") e.preventDefault(); }
});
addEventListener("keyup", (e) => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });
addEventListener("blur", () => { for (const k in keys) keys[k] = false; });
document.addEventListener("pointerlockchange", () => {
  locked = document.pointerLockElement === canvas;
  if (!locked && state === "playing" && !TOUCH) setState("paused");
});
document.addEventListener("mousemove", (e) => { if (locked && state === "playing") player.a += e.movementX * 0.0025 * settings.sens; });
canvas.addEventListener("mousedown", (e) => {
  if (state !== "playing") return;
  if (!locked && !TOUCH) canvas.requestPointerLock?.();
  keys.fire = true; e.preventDefault();
});
addEventListener("mouseup", () => { keys.fire = false; });
if (TOUCH) {
  document.body.classList.add("touch");
  $("touch").classList.add("on");
  // buttons: pointer events so several fingers (stick + fire + look) work at once
  for (const b of $("touch").querySelectorAll("button")) {
    const k = b.dataset.k;
    const tap = { map: () => { showMap = !showMap; sfx.tick(); }, swap: () => selectWeapon(player.weapon ? 0 : 1), pause: () => { if (state === "playing") { exitLock(); setState("paused"); } } }[k];
    if (tap) { b.addEventListener("pointerdown", (e) => { e.preventDefault(); if (state === "playing") tap(); }); continue; }
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); keys[k] = true; b.classList.add("down"); });
    const up = () => { keys[k] = false; b.classList.remove("down"); };
    b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("lostpointercapture", up);
  }
  // virtual stick: analog move + strafe; double-reach past the rim means sprint
  const stick = $("stick"), knob = $("knob");
  let sid = null, scx = 0, scy = 0, srad = 1;
  const setStick = (e) => {
    let dx = (e.clientX - scx) / srad, dy = (e.clientY - scy) / srad;
    const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    joy.x = Math.abs(dx) < 0.15 ? 0 : dx; joy.y = Math.abs(dy) < 0.15 ? 0 : -dy;
    keys.sprint = -dy > 0.92 && l > 1.15;
    knob.style.transform = `translate(${dx * srad * 0.6}px, ${dy * srad * 0.6}px)`;
  };
  const endStick = (e) => { if (e.pointerId !== sid) return; sid = null; joy.x = joy.y = 0; keys.sprint = false; knob.style.transform = ""; };
  stick.addEventListener("pointerdown", (e) => {
    e.preventDefault(); if (sid !== null) return; sid = e.pointerId; stick.setPointerCapture?.(sid);
    const r = stick.getBoundingClientRect(); scx = r.left + r.width / 2; scy = r.top + r.height / 2; srad = r.width / 2; setStick(e);
  });
  stick.addEventListener("pointermove", (e) => { if (e.pointerId === sid) setStick(e); });
  stick.addEventListener("pointerup", endStick); stick.addEventListener("pointercancel", endStick); stick.addEventListener("lostpointercapture", endStick);
  // drag anywhere on the view to look around
  let lid = null, lx = 0;
  canvas.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" || state !== "playing" || lid !== null) return; lid = e.pointerId; lx = e.clientX; canvas.setPointerCapture?.(lid); });
  canvas.addEventListener("pointermove", (e) => { if (e.pointerId !== lid) return; player.a += (e.clientX - lx) * 0.0065 * settings.sens; lx = e.clientX; });
  const endLook = (e) => { if (e.pointerId === lid) lid = null; };
  canvas.addEventListener("pointerup", endLook); canvas.addEventListener("pointercancel", endLook);
}
$("fs").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el); screen.orientation?.lock?.("landscape").catch(() => {}); }
});
// a hidden tab or a backgrounded phone shouldn't keep the fight going
document.addEventListener("visibilitychange", () => { if (document.hidden && state === "playing") { exitLock(); setState("paused"); } });

// ---------- simulation ----------
function selectWeapon(w) {
  if (w === 1 && !player.hasShotgun) { say("no breacher yet — find one on mission 2"); return; }
  if (player.weapon !== w) { player.weapon = w; player.cool = 0.2; sfx.tick(); }
}
function hurt(d, src) {
  d *= DIFFS[settings.diff].dmg;
  if (player.armor > 0) { const a = Math.min(player.armor, d * 0.5); player.armor -= a; d -= a; }
  player.hp -= d; hurtT = 0.35; sfx.hurt(); navigator.vibrate?.(40);
  if (src) { let rel = Math.atan2(src.y - player.y, src.x - player.x) - player.a; rel = Math.atan2(Math.sin(rel), Math.cos(rel)); hurtSide = Math.sin(rel); }
  if (player.hp <= 0) { player.hp = 0; exitLock(); sfx.die(); setState("dead"); }
}
// one hitscan ray from the player at angle offset `off`; returns the foe hit (or null)
function shootRay(off, dmg, range) {
  const dx = Math.cos(player.a + off), dy = Math.sin(player.a + off);
  let bestAlong = Math.min(cast(player.x, player.y, dx, dy), range), target = null;
  for (const f of foes) {
    if (f.dead) continue;
    const rx = f.x - player.x, ry = f.y - player.y;
    const along = rx * dx + ry * dy;
    if (along < 0.2 || along > bestAlong) continue;
    if (Math.abs(rx * dy - ry * dx) < STATS[f.type].r) { target = f; bestAlong = along; }
  }
  if (target) {
    target.hp -= dmg; target.state = 1; target.pain = 0.12; hitT = 0.14;
    if (target.hp <= 0 && !target.dead) {
      target.dead = true; kills++; sfx.die(); hitKill = true;
      if (target.type === "warden") say("the Ice Warden falls — the hatch unseals");
    }
  }
  return target;
}
function fire() {
  if (player.cool > 0) return;
  const w = WEAPONS[player.weapon];
  if (player.ammo < w.cost) {
    if (player.weapon === 1 && player.ammo > 0) { say("not enough cells for the breacher"); } else say("out of cells");
    sfx.empty(); player.cool = 0.4; return;
  }
  player.ammo -= w.cost; player.cool = w.cool; player.flash = player.weapon ? 0.16 : 0.1; lastNoise = time;
  hitKill = false;
  if (player.weapon === 0) { sfx.fire(); shootRay(0, 2 + (Math.random() < 0.5 ? 1 : 0), 99); }
  else { sfx.boom(); for (let i = 0; i < 7; i++) shootRay((Math.random() - 0.5) * 0.28, 1, 7); }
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
    if (d < 1.0 && f.cool <= 0) { f.cool = 0.7; hurt(8 + Math.random() * 5, f); }
  } else {
    const want = f.type === "warden" ? 4.5 : 5;
    const sw = Math.sin(time * 1.3 + f.ph) * 0.6;
    if (d > want + 1) { mx = ux; my = uy; } else if (d < want - 1.5) { mx = -ux; my = -uy; }
    mx += -uy * sw; my += ux * sw;
    if (sees && f.cool <= 0) {
      f.cool = f.type === "warden" ? 0.55 + Math.random() * 0.3 : 1.1 + Math.random() * 0.8;
      f.flash = 0.18; sfx.foeShot();
      const acc = Math.min(0.8, Math.max(0.25, 0.85 - d * 0.05));
      if (Math.random() < acc) hurt(f.type === "warden" ? 9 + Math.random() * 7 : 5 + Math.random() * 6, f);
    }
  }
  const l = Math.hypot(mx, my) || 1;
  tryMove(f, (mx / l) * st.speed * dt, (my / l) * st.speed * dt, 0.28);
}
function update(dt) {
  time += dt; missionTime += dt;
  if (msgT > 0 && (msgT -= dt) <= 0) $("msg").classList.remove("on");
  if (hurtT > 0) hurtT -= dt;
  if (hitT > 0) hitT -= dt;
  player.cool -= dt; player.flash -= dt;
  const turn = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  player.a += turn * 2.4 * dt;
  const fw = (keys.up ? 1 : 0) - (keys.down ? 1 : 0) + joy.y, sd = (keys.strafeR ? 1 : 0) - (keys.strafeL ? 1 : 0) + joy.x;
  const sp = (keys.sprint && fw > 0 ? 4.8 : 3.2) * dt, ca = Math.cos(player.a), sa = Math.sin(player.a);
  let mx = fw * ca - sd * sa, my = fw * sa + sd * ca;
  const l = Math.hypot(mx, my);
  if (l > 0) { const f = Math.min(1, l) / l; tryMove(player, mx * f * sp, my * f * sp, 0.25); player.bob += dt * 9 * Math.min(1, l); }
  if (keys.fire) fire();
  for (const f of foes) if (!f.dead) updateFoe(f, dt);
  for (const it of items) {
    if (it.taken || Math.hypot(it.x - player.x, it.y - player.y) > 0.6) continue;
    if (it.type === "medkit" && player.hp < 100) { it.taken = true; player.hp = Math.min(100, player.hp + 30); say("+30 health"); sfx.pick(); }
    if (it.type === "armor" && player.armor < 100) { it.taken = true; player.armor = Math.min(100, player.armor + 40); say("+40 armor"); sfx.pick(); }
    if (it.type === "shotgun") { it.taken = true; player.hasShotgun = true; player.weapon = 1; player.ammo += 8; say("breacher acquired — press 1/2 to switch"); sfx.pick(); }
    if (it.type === "ammo") { it.taken = true; player.ammo += 15; say("+15 cells"); sfx.pick(); }
  }
  // exit hatch
  const ex = level.exit[0] + 0.5, ey = level.exit[1] + 0.5;
  if (Math.hypot(ex - player.x, ey - player.y) < 1.25) {
    const wardenUp = foes.some((f) => f.type === "warden" && !f.dead);
    if (wardenUp) { if (msgT <= 0) say("the hatch is sealed — the Warden still stands"); }
    else { finishMission(); return; }
  }
  $("hp").textContent = `HP ${Math.ceil(player.hp)}${player.armor > 0 ? ` · ARM ${Math.ceil(player.armor)}` : ""}`;
  $("ammo").textContent = `${WEAPONS[player.weapon].name} · CELLS ${player.ammo}`;
  const cell = Math.floor(player.y) * N + Math.floor(player.x);
  if (cell !== lastCell) { lastCell = cell; reveal(); }
  $("mission").textContent = `M${mi + 1} ${MISSIONS[mi].name.toUpperCase()}`;
  $("foes").textContent = `HOSTILES ${totalFoes - kills}`;
  $("hurt").style.opacity = hurtT > 0 ? Math.min(1, hurtT * 3) : 0;
}

// cells within 5 of the player with a clear line to their centre count as seen
function reveal() {
  const px0 = Math.floor(player.x), py0 = Math.floor(player.y);
  for (let y = Math.max(0, py0 - 5); y <= Math.min(N - 1, py0 + 5); y++) for (let x = Math.max(0, px0 - 5); x <= Math.min(N - 1, px0 + 5); x++) {
    if (explored[y * N + x]) continue;
    const dx = x + 0.5 - player.x, dy = y + 0.5 - player.y, d = Math.hypot(dx, dy);
    if (d < 1.2 || (d < 5.5 && cast(player.x, player.y, dx / d, dy / d) >= d - 0.6)) explored[y * N + x] = 1;
  }
}
function drawMap() {
  const cs = Math.max(2, Math.floor(180 / N)), ox = Math.floor((W - N * cs) / 2), oy = Math.floor((H - N * cs) / 2);
  ctx.fillStyle = "rgba(2,10,20,.78)"; ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!explored[y * N + x]) continue;
    const t = grid[y][x];
    ctx.fillStyle = t === 0 ? "#12304a" : t === 3 ? "#37ff9a" : t === 2 ? "#8a5a3c" : "#7fb8d9";
    ctx.fillRect(ox + x * cs, oy + y * cs, cs, cs);
  }
  for (const it of items) if (!it.taken && explored[Math.floor(it.y) * N + Math.floor(it.x)]) { ctx.fillStyle = it.type === "medkit" ? "#ff6a5c" : it.type === "ammo" ? "#ffd166" : "#8fe0ff"; ctx.fillRect(ox + Math.floor(it.x * cs) - 1, oy + Math.floor(it.y * cs) - 1, 3, 3); }
  const px = ox + player.x * cs, py = oy + player.y * cs;
  ctx.fillStyle = "#fff"; ctx.beginPath();
  ctx.moveTo(px + Math.cos(player.a) * 4, py + Math.sin(player.a) * 4);
  ctx.lineTo(px + Math.cos(player.a + 2.5) * 3, py + Math.sin(player.a + 2.5) * 3);
  ctx.lineTo(px + Math.cos(player.a - 2.5) * 3, py + Math.sin(player.a - 2.5) * 3); ctx.fill();
  ctx.fillStyle = "#9fd4f0"; ctx.font = "8px ui-monospace, monospace"; ctx.fillText(`${MISSIONS[mi].place.toUpperCase()}  [TAB] close`, 4, 10);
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
  if (player.weapon === 1) {
    ctx.fillStyle = "#222c36"; ctx.beginPath(); ctx.moveTo(wx - 34, H); ctx.lineTo(wx - 12, wy + 4); ctx.lineTo(wx + 12, wy + 4); ctx.lineTo(wx + 40, H); ctx.fill();
    ctx.fillStyle = "#4a6276"; ctx.fillRect(wx - 11, wy - 12, 9, 16); ctx.fillRect(wx + 2, wy - 12, 9, 16);
    ctx.fillStyle = player.flash > 0 ? "#fff" : "#c9632a"; ctx.fillRect(wx - 10, wy - 16, 7, 5); ctx.fillRect(wx + 3, wy - 16, 7, 5);
  } else {
    ctx.fillStyle = "#1a2530"; ctx.beginPath(); ctx.moveTo(wx - 28, H); ctx.lineTo(wx - 8, wy); ctx.lineTo(wx + 8, wy); ctx.lineTo(wx + 34, H); ctx.fill();
    ctx.fillStyle = "#3a5266"; ctx.fillRect(wx - 7, wy - 10, 14, 12);
    ctx.fillStyle = player.flash > 0 ? "#fff" : "#ff8a3c"; ctx.fillRect(wx - 3, wy - 14, 6, 6);
  }
  if (player.flash > 0) {
    const g = ctx.createRadialGradient(wx, wy - 14, 1, wx, wy - 14, player.weapon ? 40 : 26);
    g.addColorStop(0, "rgba(255,230,160,.9)"); g.addColorStop(1, "rgba(255,120,40,0)");
    ctx.fillStyle = g; ctx.fillRect(wx - 44, wy - 58, 88, 74);
  }
  // damage direction: a red edge on the side the hit came from
  if (hurtT > 0 && Math.abs(hurtSide) > 0.25) {
    const rgt = hurtSide > 0, a = Math.min(1, hurtT * 3) * 0.7;
    const g = ctx.createLinearGradient(rgt ? W : 0, 0, rgt ? W - 40 : 40, 0);
    g.addColorStop(0, `rgba(255,40,30,${a})`); g.addColorStop(1, "rgba(255,40,30,0)");
    ctx.fillStyle = g; ctx.fillRect(rgt ? W - 40 : 0, 0, 40, H);
  }
  if (showMap && explored) drawMap();
  // crosshair
  ctx.fillStyle = "rgba(255,255,255,.75)";
  ctx.fillRect(W / 2 - 4, H / 2, 3, 1); ctx.fillRect(W / 2 + 2, H / 2, 3, 1);
  ctx.fillRect(W / 2, H / 2 - 4, 1, 3); ctx.fillRect(W / 2, H / 2 + 2, 1, 3);
  if (hitT > 0) { // hit marker; red on a kill
    ctx.fillStyle = hitKill ? "#ff4a3a" : "#fff"; const o = hitKill ? 7 : 5;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.fillRect(W / 2 + sx * o - 1, H / 2 + sy * o - 1, 2, 2); ctx.fillRect(W / 2 + sx * (o - 2) - 1, H / 2 + sy * (o - 2) - 1, 2, 2); }
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === "playing") update(dt);
  if (state === "loading") {
    const t = (now - loadAt) / 3400, bar = $("loadBar");
    if (bar) bar.style.width = Math.min(100, t * 100) + "%";
    if (t >= 1) setState("briefing");
  }
  if (level) render();
  requestAnimationFrame(frame);
}
renderOverlay();
requestAnimationFrame(frame);
