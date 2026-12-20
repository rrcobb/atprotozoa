// ice war: europa royale. A battle royale on Conamara Chaos.
// The ground, sky and shadows are drawn by the Europa Atlas surface engine
// (./europa/, vendored from https://eu.mino.mobi/surface/ by @minormobius,
// Galileo/Voyager data CC BY 4.0). This file is the game on top of it:
// input, bots, loot, the zone, and a 2D overlay for everything that is not
// terrain (figures, beacons, the zone wall, tracers, HUD).
import { createRenderer } from "./europa/render.mjs";
import { rad, R, frame, sample, terrain, clamp, mod } from "./europa/world.mjs";
import { QUOTES } from "./quotes.js";
import {
  WEAPONS, WEAPON_IDS, GRAVITY, EYE, DIFFICULTY, rng, makeZonePlan, zoneAt, inZone, applyDamage,
  rayVsBot, hasLOS, terrainHit, makeBot, stepBot, BOT_NAMES,
  NADE, blastDamage, planDrops, DROP_FALL, addToStats,
} from "./logic.mjs";

const $ = (id) => document.getElementById(id);
const scene = $("scene"), fx = $("fx"), fxc = fx.getContext("2d");
const touchDevice = matchMedia("(pointer:coarse)").matches || "ontouchstart" in window;

// ---- loading screen quotes --------------------------------------------------
function showQuote(el) {
  const q = QUOTES[Math.floor(Math.random() * QUOTES.length)];
  el.innerHTML = "";
  el.append(document.createTextNode("“" + q.t + "”"));
  const s = document.createElement("small");
  s.textContent = "— " + q.by;
  el.append(s);
}
showQuote($("loadquote"));

// ---- world ------------------------------------------------------------------
const LAT = 8.945, LON = 85.788; // middle of the 30 m Conamara survey
const ORIGIN = [Math.round(LAT * 2) / 2, mod(Math.round(LON * 2) / 2)];
const FRAME = frame(...ORIGIN);
const [CX, CZ] = FRAME.local(LAT, LON);
const ZONE_R0 = 1750;
const state = {
  heading: 0, pitch: -35, fov: 68, sunEl: 13, sunAz: 214, height: 650, seed: 1, style: "broken",
  frame: FRAME, uvOffset: [ORIGIN[0] * 0.539, ORIGIN[1] * 0.391], sky: frame(LAT, LON),
};
let model, site, renderer, worker, obstacles = [], meshCx = 0, meshCz = 0, building = false, meshReady = false;
const G = (x, z) => model.ground(x, z);

const load = async (u, kind = "json") => {
  const r = await fetch(u);
  if (!r.ok) throw Error("could not load " + u);
  return kind === "json" ? r.json() : r.arrayBuffer();
};

function orbital(box, url) {
  const [[south, west], [north, east]] = box;
  const [x, z] = [CX, CZ];
  const la = LAT, lo = LON;
  const sx = 1 / (R * rad * Math.max(0.002, Math.cos(la * rad)) * (east - west)),
    sz = 1 / (R * rad * (north - south));
  return { url, uv: [(lo - west) / (east - west) - x * sx, (north - la) / (north - south) - z * sz, sx, sz] };
}

function startWorker() {
  worker = new Worker(new URL("./europa/mesh.mjs", import.meta.url), { type: "module" });
  worker.onerror = (e) => fail(Error(e.message || "could not build the terrain"));
}
function requestMesh(first, x, z) {
  building = true;
  worker.postMessage(first ? { origin: ORIGIN, site, seed: state.seed, style: state.style, x, z } : { x, z });
}
function applyMesh(data) {
  meshCx = data.cx; meshCz = data.cz; obstacles = data.obstacles; building = false;
  renderer.update(data, model.ground(meshCx, meshCz));
}

function fail(e) {
  console.error(e);
  $("loadmsg").textContent = (e && e.message) || "the surface could not load";
  $("loading").hidden = false;
  $("title").hidden = true;
}

// ---- match state ------------------------------------------------------------
let mode = "loading"; // loading | title | drop | play | dead | over
let paused = false;
let diffKey = "veteran", diff = DIFFICULTY.veteran;
let nades = [], blasts = [], drops = [];
let t = 0, plan, bots = [], crates = [], tracers = [], feed = [], dmgDirs = [], rand = Math.random;
let me, zone;
const keys = new Set();
const joy = { x: 0, y: 0 };
let fireHeld = false, fireEdge = false, aimHeld = false, aimToggle = false;
let recoilKick = 0, hitTimer = 0, flashT = 0, shake = 0;

function newMatch() {
  const seed = (Math.random() * 1e9) | 0;
  rand = rng(seed);
  plan = makeZonePlan(seed, CX, CZ, ZONE_R0);
  zone = zoneAt(plan, 0);
  t = 0; tracers = []; feed = []; dmgDirs = []; $("feed").innerHTML = "";
  const a = rand() * 6.283, d = Math.sqrt(rand()) * ZONE_R0 * 0.55;
  me = {
    isPlayer: true, name: "you", x: CX + Math.cos(a) * d, z: CZ + Math.sin(a) * d, hp: 100, armor: 0, alive: true,
    landed: false, moving: false, gy: 0, vy: 0, jump: 0, cells: 36, medkits: 1, kills: 0,
    owned: { pistol: true }, mag: { pistol: WEAPONS.pistol.mag }, cur: "pistol", cool: 0, reload: 0, healing: 0, bloom: 0,
    vel: 0, fall: 0, nades: 2,
  };
  state.height = 650; state.pitch = -38; state.heading = mod(Math.atan2(CX - me.x, -(CZ - me.z)) / rad);
  state.fov = 72;
  bots = [];
  for (let i = 0; i < 15; i++) {
    let x, z;
    for (let tries = 0; tries < 20; tries++) {
      const aa = rand() * 6.283, dd = Math.sqrt(rand()) * ZONE_R0 * 0.92;
      x = CX + Math.cos(aa) * dd; z = CZ + Math.sin(aa) * dd;
      if (Math.hypot(x - me.x, z - me.z) > 160) break;
    }
    bots.push(makeBot(i, rand, x, z, diff));
    bots[i].gy = G(x, z);
  }
  crates = [];
  const wts = [["cells", 0.24], ["medkit", 0.17], ["nade", 0.1], ["armor", 0.14], ["rifle", 0.16], ["shotgun", 0.12], ["sniper", 0.08]];
  for (let i = 0; i < 80; i++) {
    const aa = rand() * 6.283, dd = Math.sqrt(rand()) * ZONE_R0 * 0.97;
    const x = CX + Math.cos(aa) * dd, z = CZ + Math.sin(aa) * dd;
    let r = rand(), kind = wts[0][0];
    for (const [k, w] of wts) { if (r < w) { kind = k; break; } r -= w; }
    crates.push({ x, z, kind, gy: G(x, z), taken: false });
  }
  for (const k of ["rifle", "shotgun"]) { // a gun always within a short run of the landing zone
    const aa = rand() * 6.283;
    crates.push({ x: me.x + Math.cos(aa) * 90, z: me.z + Math.sin(aa) * 90, kind: k, gy: 0, taken: false });
    crates[crates.length - 1].gy = G(crates[crates.length - 1].x, crates[crates.length - 1].z);
  }
  nades = []; blasts = [];
  drops = planDrops(plan, rand, zoneAt);
  for (const d of drops) crates.push({ x: d.x, z: d.z, kind: "airdrop", gy: G(d.x, d.z), taken: false, call: d.call, land: d.land });
  updateSky();
  mode = "drop";
  lastFlag = {};
}

const aliveCount = () => 1 + bots.filter((b) => b.alive).length;
function feedLine(text, mine) {
  const d = document.createElement("div");
  d.textContent = text;
  if (mine) d.className = "me";
  $("feed").prepend(d);
  setTimeout(() => d.remove(), 6000);
  while ($("feed").children.length > 5) $("feed").lastChild.remove();
}
let toastTimer = 0;
function toast(text, ms = 1800) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), ms);
}

function updateSky() {
  const [la, lo] = FRAME.coords(me.x, me.z);
  state.sky = frame(la, lo);
}

// ---- audio ------------------------------------------------------------------
let ac, noiseBuf, windGain;
function audioInit() {
  if (ac) { if (ac.state === "suspended") ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const lp = ac.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 700;
    windGain = ac.createGain(); windGain.gain.value = 0;
    src.connect(lp).connect(windGain).connect(ac.destination);
    src.start();
  } catch { ac = null; }
}
function sfx(kind, vol = 1, pitch = 300) {
  if (!ac || vol <= 0.01) return;
  const now = ac.currentTime, g = ac.createGain();
  g.connect(ac.destination);
  const tone = (type, f0, f1, dur, v) => {
    const o = ac.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    const gg = ac.createGain();
    gg.gain.setValueAtTime(v * vol, now); gg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.connect(gg).connect(ac.destination); o.start(now); o.stop(now + dur + 0.02);
  };
  if (kind === "shot") {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = "lowpass"; f.frequency.setValueAtTime(pitch * 10, now); f.frequency.exponentialRampToValueAtTime(pitch, now + 0.18);
    g.gain.setValueAtTime(0.55 * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    s.connect(f).connect(g); s.start(now, Math.random()); s.stop(now + 0.25);
    tone("sine", pitch * 0.5, 40, 0.14, 0.7);
  } else if (kind === "hit") tone("square", 1500, 1100, 0.05, 0.12);
  else if (kind === "head") { tone("square", 2200, 1800, 0.07, 0.16); tone("sine", 900, 500, 0.12, 0.2); }
  else if (kind === "hurt") tone("sine", 140, 50, 0.2, 0.8);
  else if (kind === "pick") { tone("triangle", 660, 660, 0.08, 0.2); setTimeout(() => ac && tone("triangle", 990, 990, 0.1, 0.2), 70); }
  else if (kind === "click") tone("square", 900, 400, 0.03, 0.1);
  else if (kind === "reload") { tone("square", 500, 300, 0.04, 0.15); setTimeout(() => ac && tone("square", 700, 400, 0.05, 0.15), 380); }
  else if (kind === "zone") { tone("sawtooth", 220, 220, 0.3, 0.12); setTimeout(() => ac && tone("sawtooth", 220, 220, 0.3, 0.12), 380); }
  else if (kind === "thud") tone("sine", 100, 35, 0.3, 0.9);
}

// ---- camera maths shared with the overlay ----------------------------------
function basis(az, el) {
  const a = az * rad, b = el * rad, s = Math.sin(a), c = Math.cos(a), u = Math.sin(b), v = Math.cos(b);
  return { r: [c, 0, s], u: [-s * u, v, c * u], f: [s * v, u, -c * v] };
}
// Same projection as the renderer's, so overlay objects line up with terrain.
function lens(ratio, fov) {
  const tt = Math.tan((rad * fov) / 2);
  return [tt * Math.max(1, ratio / 1.55), tt / Math.min(1.55, ratio)];
}
let cam = null;
function setCamera(eye, W, H) {
  const b = basis(state.heading, state.pitch), l = lens(scene.clientWidth / scene.clientHeight, state.fov);
  cam = { b, l, eye, W, H, k: H / 2 / l[1] };
}
function project(x, y, z) {
  const dx = x - cam.eye[0], dy = y - cam.eye[1], dz = z - cam.eye[2];
  const f = dx * cam.b.f[0] + dy * cam.b.f[1] + dz * cam.b.f[2];
  if (f < 0.4) return null;
  const rx = dx * cam.b.r[0] + dy * cam.b.r[1] + dz * cam.b.r[2];
  const ry = dx * cam.b.u[0] + dy * cam.b.u[1] + dz * cam.b.u[2];
  return { x: (rx / f / cam.l[0] + 1) * 0.5 * cam.W, y: (1 - ry / f / cam.l[1]) * 0.5 * cam.H, f };
}
function lookDir(heading, pitch) {
  const b = basis(heading, pitch);
  return b.f;
}

// ---- eye --------------------------------------------------------------------
function eye() {
  let floor = G(me.x, me.z);
  for (let i = 0; i < obstacles.length; i += 4) {
    const dist = Math.hypot(me.x - obstacles[i], me.z - obstacles[i + 1]);
    const r = obstacles[i + 2];
    const u = clamp((r * 1.72 - dist) / (0.64 * r));
    floor += Math.max(0, obstacles[i + 3] - floor) * u * u * (3 - 2 * u);
  }
  return [me.x, floor + state.height, me.z];
}

// ---- weapons ----------------------------------------------------------------
const W = () => WEAPONS[me.cur];
function setWeapon(id) {
  if (!me.owned[id] || id === me.cur || me.reload > 0) return;
  me.cur = id; me.cool = 0.3; aimToggle = false;
  sfx("click", 0.6);
}
function swapNext() {
  const have = WEAPON_IDS.filter((id) => me.owned[id]);
  setWeapon(have[(have.indexOf(me.cur) + 1) % have.length]);
}
function startReload() {
  const w = W();
  if (me.reload > 0 || me.healing > 0 || me.mag[me.cur] >= w.mag || me.cells <= 0 || mode !== "play") return;
  me.reload = w.reload;
  sfx("reload", 0.7);
}
function startHeal() {
  if (me.healing > 0 || me.medkits <= 0 || me.hp >= 100 || mode !== "play") return;
  me.healing = 2.4; me.medkits--;
  toast("using medkit…", 1500);
}

function fire() {
  if (mode !== "play" || me.reload > 0 || me.healing > 0 || me.cool > 0) return;
  const w = W();
  if (me.mag[me.cur] <= 0) { sfx("click", 0.8); me.cool = 0.25; if (me.cells > 0) startReload(); return; }
  me.mag[me.cur]--;
  me.cool = 1 / w.rate;
  const e = eye();
  const ads = adsAmount() > 0.5;
  const spread = (w.spread * (ads ? 0.45 : 1) * (me.moving ? 1.7 : 1) * (me.jump > 0 ? 2.2 : 1)) + me.bloom;
  me.bloom = Math.min(2.5, me.bloom + w.kick * 0.06);
  let bestHit = null;
  let hitAny = false, headAny = false, dmgTotal = 0;
  const hitBots = new Map();
  for (let p = 0; p < w.pellets; p++) {
    const a = rand() * 6.283, s = Math.sqrt(rand()) * spread;
    const d = lookDir(state.heading + Math.cos(a) * s / Math.max(0.2, Math.cos(state.pitch * rad)), state.pitch + Math.sin(a) * s);
    const wall = terrainHit(G, e[0], e[1], e[2], d[0], d[1], d[2], w.range * 1.05);
    let best = null;
    for (const b of bots) {
      if (!b.alive || t < b.landT) continue;
      const h = rayVsBot(e[0], e[1], e[2], d[0], d[1], d[2], b.x, b.gy, b.z, Math.min(wall, w.range));
      if (h && (!best || h.t < best.h.t)) best = { b, h };
    }
    const end = best ? best.h.t : wall;
    if (p === 0 || w.pellets === 1 || p % 3 === 0) tracers.push({ x0: e[0], y0: e[1] - 0.25, z0: e[2], x1: e[0] + d[0] * Math.min(end, 400), y1: e[1] + d[1] * Math.min(end, 400), z1: e[2] + d[2] * Math.min(end, 400), life: 0.12, max: 0.12, mine: true });
    if (best) {
      const fall = best.h.t > w.range * 0.55 ? 1 - 0.5 * clamp((best.h.t - w.range * 0.55) / (w.range * 0.45)) : 1;
      const dmg = w.dmg * (best.h.head ? 2.1 : 1) * fall;
      hitBots.set(best.b, (hitBots.get(best.b) || 0) + dmg);
      hitAny = true; if (best.h.head) headAny = true;
    }
    bestHit = best || bestHit;
  }
  for (const [b, dmg] of hitBots) {
    applyDamage(b, dmg);
    dmgTotal += dmg;
    b.target = me; b.aim = 0; // shot at: it knows where we are
    if (!b.alive) onKill(me, b, headAny);
  }
  state.pitch = clamp(state.pitch + w.kick * (ads ? 0.45 : 0.8) * (0.6 + rand() * 0.8) * 0.42, -87, 87);
  state.heading += (rand() - 0.5) * w.kick * 0.25;
  shake = Math.min(1, shake + w.kick * 0.1);
  flashT = 0.07;
  sfx("shot", 0.9, w.snd);
  if (hitAny) {
    const el = $("hit");
    el.className = "on" + (headAny ? " head" : "");
    hitTimer = 0.18;
    sfx(headAny ? "head" : "hit", 0.9);
  }
  if (me.mag[me.cur] <= 0 && me.cells > 0) startReload();
}

function throwNade() {
  if (mode !== "play" || me.nades <= 0 || me.healing > 0) return;
  me.nades--;
  const e = eye(), d = lookDir(state.heading, Math.min(state.pitch + 14, 80));
  nades.push({ x: e[0], y: e[1] - 0.3, z: e[2], vx: d[0] * NADE.speed, vy: d[1] * NADE.speed, vz: d[2] * NADE.speed, life: NADE.fuse });
  sfx("click", 0.8);
}
function stepNades(dt) {
  for (const n of nades) {
    n.life -= dt;
    n.vy -= GRAVITY * dt;
    const nx = n.x + n.vx * dt, nz = n.z + n.vz * dt, ny = n.y + n.vy * dt, g = G(nx, nz) + 0.15;
    if (ny < g) { // skid along the ice
      n.vy = Math.abs(n.vy) * 0.35; n.vx *= 0.6; n.vz *= 0.6; n.y = g;
      n.x = nx; n.z = nz;
    } else { n.x = nx; n.y = ny; n.z = nz; }
    if (n.life <= 0) detonate(n);
  }
  nades = nades.filter((n) => n.life > 0);
  for (const b of blasts) b.life -= dt;
  blasts = blasts.filter((b) => b.life > 0);
}
function detonate(n) {
  blasts.push({ x: n.x, y: n.y, z: n.z, life: 0.7, max: 0.7 });
  const dm = Math.hypot(n.x - me.x, n.z - me.z);
  sfx("shot", clamp(1 - dm / 500), 90);
  for (const b of bots) {
    if (!b.alive || t < b.landT) continue;
    const dmg = blastDamage(Math.hypot(b.x - n.x, b.gy + 1 - n.y, b.z - n.z));
    if (dmg <= 0) continue;
    applyDamage(b, dmg); b.target = me; b.aim = 0;
    if (!b.alive) onKill(me, b, false);
  }
  if (me.alive && mode === "play") {
    const e = eye(), dmg = Math.round(blastDamage(Math.hypot(e[0] - n.x, e[1] - 1 - n.y, e[2] - n.z)) * 0.6);
    if (dmg > 0) { shake = 1; hurtMe(dmg, null, Math.atan2(n.x - me.x, -(n.z - me.z)) / rad); }
  }
}

function onKill(killer, victim, head) {
  const mine = killer === me;
  if (killer && killer !== me && killer.kills != null) killer.kills++;
  if (mine) {
    me.kills++;
    toast((head ? "headshot! " : "") + "eliminated " + victim.name, 1500);
  }
  feedLine((killer ? killer.name : "the zone") + (killer ? " eliminated " : " took ") + victim.name + (head ? " ⌖" : ""), mine);
  // their gear is left in a crate
  if (victim.isBot) crates.push({ x: victim.x, z: victim.z, kind: victim.weapon, gy: victim.gy, taken: false, drop: true });
  checkEnd();
}

function checkEnd() {
  if (mode !== "play") return;
  if (me.alive && aliveCount() === 1) endMatch(true);
}

function hurtMe(dmg, from, bearing) {
  if (!me.alive) return;
  applyDamage(me, dmg);
  hurtFlash = 0.5;
  if (bearing != null) dmgDirs.push({ ang: bearing, life: 1.4 });
  sfx("hurt", 0.8);
  if (navigator.vibrate) navigator.vibrate(me.alive ? 40 : [80, 40, 120]);
  if (me.healing > 0) { me.healing = 0; me.medkits++; toast("medkit interrupted"); }
  if (!me.alive) {
    feedLine((from ? from.name : "the zone") + (from ? " eliminated " : " took ") + "you");
    endMatch(false, from);
  }
}
let hurtFlash = 0;

// ---- bots hooks -------------------------------------------------------------
function botShoot(shooter, target, hit, dmg, dist) {
  const e = shooter.gy + 1.4;
  const tY = (target.isPlayer ? eye()[1] : target.gy + 1.2);
  const miss = hit ? 0 : (rand() - 0.5) * 2.5;
  const tr = { x0: shooter.x, y0: e, z0: shooter.z, x1: target.x + miss, y1: tY + miss * 0.4, z1: target.z + miss, life: 0.14, max: 0.14 };
  tracers.push(tr);
  const dm = Math.hypot(shooter.x - me.x, shooter.z - me.z);
  sfx("shot", clamp(1 - dm / 450) * 0.8, WEAPONS[shooter.weapon].snd);
  if (!hit) return;
  if (target.isPlayer) {
    const bearing = Math.atan2(shooter.x - me.x, -(shooter.z - me.z)) / rad;
    hurtMe(dmg, shooter, bearing);
  } else {
    applyDamage(target, dmg);
    if (!target.alive) onKill(shooter, target, false);
  }
}

// ---- end --------------------------------------------------------------------
let endTimer = 0;
function endMatch(won, killer) {
  if (mode === "over" || mode === "dead") return;
  mode = "dead";
  fireHeld = false; aimHeld = false;
  endTimer = won ? 1.2 : 1.6;
  me.placement = won ? 1 : bots.filter((b) => b.alive).length + 1;
  me.killedBy = killer;
  me.won = won;
}
const STATS_KEY = "icewar-stats";
function readStats() { try { return JSON.parse(localStorage.getItem(STATS_KEY)) || null; } catch { return null; } }
function showStats() {
  const s = readStats(), txt = s ? `career: ${s.games} drop${s.games === 1 ? "" : "s"} · ${s.wins} win${s.wins === 1 ? "" : "s"} · ${s.kills} kills · best #${s.best}` : "";
  $("career").textContent = txt; $("careerEnd").textContent = txt;
}
function showEnd() {
  mode = "over";
  try { localStorage.setItem(STATS_KEY, JSON.stringify(addToStats(readStats(), { won: me.won, placement: me.placement, kills: me.kills }))); } catch {}
  showStats();
  if (document.pointerLockElement) document.exitPointerLock();
  const won = me.won;
  $("endkick").textContent = won ? "WINNER WINNER" : "ELIMINATED";
  $("endtitle").textContent = won ? "ice dinner" : "#" + me.placement + " of 16";
  const mins = Math.floor(t / 60), secs = String(Math.floor(t % 60)).padStart(2, "0");
  $("endstats").textContent = (won ? "last one standing on europa. " : me.killedBy ? "taken out by " + me.killedBy.name + ". " : "the ice took you. ") +
    me.kills + " kill" + (me.kills === 1 ? "" : "s") + " · " + mins + ":" + secs + " · " + diff.label;
  showQuote($("endquote"));
  const text = won
    ? "won ice war: europa royale — last one standing on Jupiter's moon (" + me.kills + " kills, " + diff.label + ")"
    : "#" + me.placement + " of 16 on Europa with " + me.kills + " kill" + (me.kills === 1 ? "" : "s") + " (" + diff.label + ")";
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + "\nhttps://icewar.bisks.net/");
  $("end").hidden = false;
  $("hud").hidden = true; $("touch").hidden = true; $("topbtns").hidden = true;
  document.body.classList.remove("playing");
}

// ---- input ------------------------------------------------------------------
const look = (dx, dy, k = 1) => {
  const s = (state.fov / 68) * k;
  state.heading = mod(state.heading + dx * s);
  state.pitch = clamp(state.pitch - dy * s, -87, 87);
};
const adsAmount = () => (aimHeld || aimToggle ? 1 : 0);
addEventListener("keydown", (e) => {
  if (e.repeat && e.code !== "KeyW") { if (e.code === "Space") e.preventDefault(); return; }
  keys.add(e.code);
  if (mode === "play" || mode === "drop") {
    if (e.code === "KeyR") startReload();
    else if (e.code === "KeyF") startHeal();
    else if (e.code === "KeyQ") swapNext();
    else if (e.code === "KeyG") throwNade();
    else if (e.code === "KeyM") toggleMap();
    else if (e.code === "Space") { e.preventDefault(); jump(); }
    else if (e.code.startsWith("Digit")) setWeapon(WEAPON_IDS[+e.code.slice(5) - 1]);
    else if (e.code === "Escape" && !document.pointerLockElement) setPaused(true);
  }
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => { keys.clear(); fireHeld = false; aimHeld = false; });
addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("visibilitychange", () => { if (document.hidden && (mode === "play" || mode === "drop")) setPaused(true); });
addEventListener("mousemove", (e) => {
  if (document.pointerLockElement && (mode === "play" || mode === "drop")) look(e.movementX * 0.1, e.movementY * 0.1);
});
scene.addEventListener("mousedown", (e) => {
  if (mode !== "play" && mode !== "drop") return;
  if (!touchDevice && !document.pointerLockElement && !paused) { scene.requestPointerLock?.(); return; }
  if (e.button === 0) { fireHeld = true; fireEdge = true; }
  if (e.button === 2) aimHeld = true;
});
addEventListener("mouseup", (e) => { if (e.button === 0) fireHeld = false; if (e.button === 2) aimHeld = false; });
addEventListener("wheel", (e) => { if (mode === "play") swapNext(); }, { passive: true });
document.addEventListener("pointerlockchange", () => {
  if (!document.pointerLockElement && (mode === "play" || mode === "drop") && !paused && !touchDevice) setPaused(true);
});

function jump() {
  if (mode === "play" && me.jump <= 0 && me.vy === 0) me.vy = 2.1;
}

// touch: floating stick on the left, drag-to-look on the right, buttons that also look
const stick = $("stick"), knob = $("knob");
let stickId = null, stickO = null, lookId = null, lookPrev = null;
$("stickzone").addEventListener("pointerdown", (e) => {
  if (stickId !== null) return;
  stickId = e.pointerId; stickO = { x: e.clientX, y: e.clientY };
  e.currentTarget.setPointerCapture(e.pointerId);
  stick.style.left = e.clientX - 64 + "px"; stick.style.top = e.clientY - 64 + "px"; stick.style.bottom = "auto";
});
$("stickzone").addEventListener("pointermove", (e) => {
  if (e.pointerId !== stickId) return;
  let dx = e.clientX - stickO.x, dy = e.clientY - stickO.y;
  const m = Math.hypot(dx, dy), max = 56;
  if (m > max) { dx = (dx / m) * max; dy = (dy / m) * max; }
  joy.x = dx / max; joy.y = -dy / max;
  knob.style.transform = `translate(${dx}px,${dy}px)`;
});
const stickEnd = (e) => {
  if (e.pointerId !== stickId) return;
  stickId = null; joy.x = joy.y = 0;
  knob.style.transform = "";
  stick.style.left = ""; stick.style.top = ""; stick.style.bottom = "";
};
$("stickzone").addEventListener("pointerup", stickEnd);
$("stickzone").addEventListener("pointercancel", stickEnd);

function lookHandlers(el, onDownExtra, onUpExtra) {
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    if (lookId === null) { lookId = e.pointerId; lookPrev = { x: e.clientX, y: e.clientY }; }
    onDownExtra?.(e);
  });
  el.addEventListener("pointermove", (e) => {
    if (e.pointerId !== lookId) return;
    look((e.clientX - lookPrev.x) * 0.22, (e.clientY - lookPrev.y) * 0.22);
    lookPrev = { x: e.clientX, y: e.clientY };
  });
  const up = (e) => {
    if (e.pointerId === lookId) lookId = null;
    onUpExtra?.(e);
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}
lookHandlers($("lookzone"));
lookHandlers($("bFire"), () => { fireHeld = true; fireEdge = true; $("bFire").classList.add("on"); }, () => { fireHeld = false; $("bFire").classList.remove("on"); });
const press = (id, fn) => $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); fn(); });
press("bJump", jump);
press("bReload", startReload);
press("bSwap", swapNext);
press("bHeal", startHeal);
press("bNade", throwNade);
press("bAim", () => { aimToggle = !aimToggle; $("bAim").classList.toggle("on", aimToggle); });
$("bFull").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); screen.orientation?.lock?.("landscape").catch(() => {}); }
  } catch { toast("fullscreen is unavailable here"); }
};
if (!document.fullscreenEnabled) $("bFull").hidden = true;
$("bPause").onclick = () => setPaused(true);
$("bMap").onclick = toggleMap;
$("mini").addEventListener("pointerdown", (e) => { e.preventDefault(); toggleMap(); });
$("mapbig").addEventListener("pointerdown", toggleMap);
function toggleMap() { $("mapbig").hidden = !$("mapbig").hidden; }

function setPaused(p) {
  if (mode !== "play" && mode !== "drop") return;
  paused = p;
  $("pause").hidden = !p;
  if (p) { fireHeld = false; if (document.pointerLockElement) document.exitPointerLock(); }
  else if (!touchDevice) scene.requestPointerLock?.();
}
$("resume").onclick = () => setPaused(false);
$("quit").onclick = () => { showStats(); paused = false; $("pause").hidden = true; mode = "title"; $("hud").hidden = true; $("touch").hidden = true; $("topbtns").hidden = true; $("title").hidden = false; document.body.classList.remove("playing"); };

for (const b of document.querySelectorAll(".diff button")) {
  b.onclick = () => {
    diffKey = b.dataset.d; diff = DIFFICULTY[diffKey];
    document.querySelectorAll(".diff button").forEach((x) => x.classList.toggle("on", x === b));
  };
}
function startMatch() {
  audioInit();
  newMatch();
  $("title").hidden = true; $("end").hidden = true; $("pause").hidden = true; $("mapbig").hidden = true;
  $("hud").hidden = false;
  $("touch").hidden = !touchDevice; $("topbtns").hidden = false;
  document.body.classList.add("playing");
  paused = false;
  if (touchDevice) { if (document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).then(() => screen.orientation?.lock?.("landscape").catch(() => {})).catch(() => {}); }
  else scene.requestPointerLock?.();
  toast("you are in freefall — steer to your landing spot", 3200);
  requestMesh(false, me.x, me.z);
}
$("go").onclick = startMatch;
$("again").onclick = startMatch;

// ---- simulation -------------------------------------------------------------
let lastFlag = {};
function stepPlayer(dt) {
  const fwdIn = Number(keys.has("KeyW") || keys.has("ArrowUp")) - Number(keys.has("KeyS") || keys.has("ArrowDown")) + joy.y;
  const rightIn = Number(keys.has("KeyD")) - Number(keys.has("KeyA")) + joy.x;
  if (touchDevice === false) {
    state.heading = mod(state.heading + dt * 90 * (Number(keys.has("ArrowRight")) - Number(keys.has("ArrowLeft"))));
  }
  const mag = Math.hypot(fwdIn, rightIn);
  const sprint = (keys.has("ShiftLeft") || keys.has("ShiftRight") || Math.hypot(joy.x, joy.y) > 0.96) && fwdIn > 0.3 && !adsAmount() && me.reload <= 0;
  me.moving = mag > 0.1;
  let speed;
  if (mode === "drop") {
    const chute = state.height < 130;
    speed = chute ? 11 : 24;
    const fall = chute ? 7.5 : 42;
    me.fall += (fall - me.fall) * Math.min(1, dt * 1.6);
    state.height -= me.fall * dt;
    if (windGain) windGain.gain.value = clamp(me.fall / 50) * 0.35;
    if (state.height <= EYE) {
      state.height = EYE; me.landed = true; me.vy = 0; me.jump = 0; me.fall = 0;
      mode = "play"; sfx("thud", 1); if (windGain) windGain.gain.value = 0;
      toast("touchdown — find a gun", 2600);
      state.fov = 68;
    }
  } else {
    speed = sprint ? 8.2 : adsAmount() ? 2.6 : 5;
    // low gravity: a jump hangs for a few seconds
    if (me.vy !== 0 || me.jump > 0) {
      me.vy -= GRAVITY * dt; me.jump += me.vy * dt;
      if (me.jump <= 0) { me.jump = 0; me.vy = 0; sfx("thud", 0.4); }
      state.height = EYE + me.jump;
    }
  }
  if (mag > 0.05) {
    const s = Math.sin(state.heading * rad), c = Math.cos(state.heading * rad);
    const k = (speed * dt) / Math.max(1, mag);
    const dx = (rightIn * c + fwdIn * s) * k, dz = (-fwdIn * c + rightIn * s) * k;
    const nx = me.x + dx, nz = me.z + dz;
    const gate = mode === "play" && building && Math.hypot(nx - meshCx, nz - meshCz) >= 24; // wait for the half-metre ring
    const steep = mode === "play" && me.jump <= 0 && G(nx, nz) - G(me.x, me.z) > Math.hypot(dx, dz) * 1.25 + 0.04;
    if (!gate && !steep) { me.x = nx; me.z = nz; }
    else if (!gate) { // slide along whichever axis is passable
      if (G(me.x + dx, me.z) - G(me.x, me.z) < Math.abs(dx) * 1.25) me.x += dx;
      else if (G(me.x, me.z + dz) - G(me.x, me.z) < Math.abs(dz) * 1.25) me.z += dz;
    }
    me.vel = speed;
  } else me.vel = 0;
  me.gy = G(me.x, me.z);
  if (!building && Math.hypot(me.x - meshCx, me.z - meshCz) > 8) requestMesh(false, me.x, me.z);
}

function crateName(c) {
  return c.kind === "airdrop" ? "supply drop" : c.kind === "nade" ? "cryo grenades" : c.kind === "cells" ? "cells" : c.kind === "medkit" ? "medkit" : c.kind === "armor" ? "armor plate" : WEAPONS[c.kind].name;
}
function pickups() {
  let near = null, nd = 1e9;
  for (const c of crates) {
    if (c.taken || (c.kind === "airdrop" && t < c.land)) continue;
    const d = Math.hypot(c.x - me.x, c.z - me.z);
    if (d < nd) { nd = d; near = c; }
  }
  const el = $("interact");
  if (!near || nd > 25 || mode !== "play") { el.classList.remove("on"); return; }
  if (nd > 2.6) { el.textContent = "▲ " + crateName(near) + " · " + Math.round(nd) + " m"; el.classList.add("on"); return; }
  el.classList.remove("on");
  const c = near;
  let msg;
  if (WEAPONS[c.kind]) {
    if (me.owned[c.kind]) { me.cells += 24; msg = WEAPONS[c.kind].name + " (already own) +24 cells"; }
    else {
      me.owned[c.kind] = true; me.mag[c.kind] = WEAPONS[c.kind].mag; me.cells += 18; msg = "picked up " + WEAPONS[c.kind].name;
      if (me.cur === "pistol" || c.kind === "rifle" || c.kind === "sniper") { me.cur = c.kind; me.reload = 0; me.cool = 0.35; aimToggle = false; }
    }
    if (c.drop) { me.cells += 12; msg += " +12 cells"; }
  } else if (c.kind === "airdrop") {
    me.armor = 100; me.medkits++; me.cells += 60; me.nades += 2;
    if (!me.owned.sniper) { me.owned.sniper = true; me.mag.sniper = WEAPONS.sniper.mag; }
    me.cur = "sniper"; me.reload = 0; me.cool = 0.35; aimToggle = false;
    msg = "supply drop: Clipper DMR, full armor, medkit, grenades";
  }
  else if (c.kind === "nade") { me.nades += 2; msg = "+2 cryo grenades"; }
  else if (c.kind === "cells") { me.cells += 36; msg = "+36 cells"; }
  else if (c.kind === "medkit") { me.medkits++; msg = "medkit (" + me.medkits + ")"; }
  else if (c.kind === "armor") { me.armor = Math.min(100, me.armor + 60); msg = "armor plate → " + Math.round(me.armor); }
  c.taken = true;
  toast(msg, 1300);
  sfx("pick", 0.8);
}

function stepSim(dt) {
  t += dt;
  const prevPhase = zone.phase + (zone.shrinking ? 0.5 : 0);
  zone = zoneAt(plan, t);
  if (zone.phase + (zone.shrinking ? 0.5 : 0) !== prevPhase && zone.shrinking && t > 1) { sfx("zone", 0.7); toast("the zone is closing", 2000); }

  stepPlayer(dt);
  stepNades(dt);
  for (const d of drops) if (!d.said && t >= d.call) { d.said = true; sfx("zone", 0.7); toast("a supply drop is inbound — check the map", 3200); feedLine("supply drop inbound"); }
  if (((t * 4) | 0) !== (((t - dt) * 4) | 0)) updateSky();

  if (mode === "play") {
    me.cool -= dt; me.bloom = Math.max(0, me.bloom - dt * 1.8);
    if (me.reload > 0) {
      me.reload -= dt;
      if (me.reload <= 0) {
        me.reload = 0;
        const need = W().mag - me.mag[me.cur], take = Math.min(need, me.cells);
        me.mag[me.cur] += take; me.cells -= take;
      }
    }
    if (me.healing > 0) {
      me.healing -= dt;
      me.hp = Math.min(100, me.hp + (60 / 2.4) * dt);
      if (me.healing <= 0) { me.healing = 0; toast("healed", 900); }
    }
    // semi-auto guns fire once per press; automatics while held
    if (fireHeld && (W().auto || fireEdge)) { fire(); fireEdge = false; }
    pickups();
  }

  // zone damage (does not care about armor)
  const outside = !inZone(zone, me.x, me.z);
  if (mode === "play" && me.alive && outside) {
    me.zoneAcc = (me.zoneAcc || 0) + zone.dps * dt;
    if (me.zoneAcc >= 1) { const d = Math.floor(me.zoneAcc); me.zoneAcc -= d; me.hp -= d; hurtFlash = 0.3; if (me.hp <= 0) { me.hp = 0; me.alive = false; feedLine("the zone took you"); endMatch(false, null); } }
  }

  if (mode === "play") checkEnd();
  if (mode === "play" || mode === "drop") {
    const ctx = { t, zone, units: [me, ...bots], ground: G, rand, diff, shoot: botShoot };
    me.gy = G(me.x, me.z);
    for (const b of bots) {
      if (!b.alive) continue;
      stepBot(b, ctx, dt);
      if (t >= b.landT && !inZone(zone, b.x, b.z)) {
        b.zoneAcc = (b.zoneAcc || 0) + zone.dps * dt;
        if (b.zoneAcc >= 1) { const d = Math.floor(b.zoneAcc); b.zoneAcc -= d; b.hp -= d; if (b.hp <= 0) { b.hp = 0; b.alive = false; onKill(null, b, false); } }
      }
    }
  }
  for (const tr of tracers) tr.life -= dt;
  tracers = tracers.filter((x) => x.life > 0);
  for (const d of dmgDirs) d.life -= dt;
  dmgDirs = dmgDirs.filter((x) => x.life > 0);
  hurtFlash = Math.max(0, hurtFlash - dt);
  flashT = Math.max(0, flashT - dt);
  shake = Math.max(0, shake - dt * 5);
  if (hitTimer > 0) { hitTimer -= dt; if (hitTimer <= 0) $("hit").className = ""; }
  // ads zoom
  const target = adsAmount() ? W().zoom : mode === "drop" ? 72 : 68;
  state.fov += (target - state.fov) * Math.min(1, dt * 12);
}

// ---- overlay drawing --------------------------------------------------------
let fxW = 0, fxH = 0;
function sizeFx() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (fx.width !== w || fx.height !== h) { fx.width = w; fx.height = h; }
  fxW = w; fxH = h;
}

function drawSoldier(c, x, foot, h, b, visible) {
  const w = h * 0.34, step = Math.sin(b.step * 1.6) * (b.moving ? 1 : 0);
  const sunSide = Math.sin((state.sunAz - state.heading) * rad) > 0 ? 1 : -1;
  c.save();
  c.translate(x, foot);
  const lw = h * 0.085;
  // legs
  c.fillStyle = "#2b3440";
  c.fillRect(-w * 0.34 + step * h * 0.03 - lw / 2, -h * 0.47, lw, h * 0.47);
  c.fillRect(w * 0.34 - step * h * 0.03 - lw / 2, -h * 0.47, lw, h * 0.47);
  c.fillStyle = "#14181f";
  c.fillRect(-w * 0.34 + step * h * 0.03 - lw * 0.7, -h * 0.05, lw * 1.4, h * 0.05);
  c.fillRect(w * 0.34 - step * h * 0.03 - lw * 0.7, -h * 0.05, lw * 1.4, h * 0.05);
  // torso + armor plate
  const g = c.createLinearGradient(-w / 2 * sunSide, 0, w / 2 * sunSide, 0);
  g.addColorStop(0, "#e4edf3"); g.addColorStop(1, "#7f93a3");
  c.fillStyle = g;
  c.beginPath(); c.roundRect(-w / 2, -h * 0.82, w, h * 0.4, h * 0.05); c.fill();
  c.fillStyle = b.armor > 0 ? "#3a4f66" : "#556678";
  c.fillRect(-w * 0.3, -h * 0.75, w * 0.6, h * 0.2);
  c.fillStyle = "#ff7a3c";
  c.fillRect(-w * 0.1, -h * 0.5, w * 0.2, h * 0.025);
  // arms + gun
  c.strokeStyle = "#cfdbe4"; c.lineWidth = lw * 0.9; c.lineCap = "round";
  c.beginPath(); c.moveTo(-w / 2, -h * 0.78); c.lineTo(-w * 0.1, -h * 0.58); c.moveTo(w / 2, -h * 0.78); c.lineTo(w * 0.15, -h * 0.6); c.stroke();
  c.strokeStyle = "#0e1217"; c.lineWidth = lw * 0.8;
  c.beginPath(); c.moveTo(-w * 0.35, -h * 0.58); c.lineTo(w * 0.62, -h * 0.62); c.stroke();
  if (b.flash > 0) {
    c.fillStyle = "#ffd27a"; c.beginPath(); c.arc(w * 0.66, -h * 0.62, h * 0.07, 0, 6.283); c.fill();
  }
  // helmet + visor
  const hr = h * 0.115;
  c.fillStyle = "#dfe9ef"; c.beginPath(); c.arc(0, -h * 0.9, hr, 0, 6.283); c.fill();
  const vg = c.createLinearGradient(0, -h * 0.95, 0, -h * 0.85);
  vg.addColorStop(0, "#ffb27a"); vg.addColorStop(0.5, "#5a3a57"); vg.addColorStop(1, "#10182a");
  c.fillStyle = vg; c.beginPath(); c.ellipse(0, -h * 0.9, hr * 0.78, hr * 0.55, 0, 0, 6.283); c.fill();
  c.fillStyle = "#fff8"; c.beginPath(); c.ellipse(-hr * 0.3, -h * 0.925, hr * 0.28, hr * 0.14, -0.4, 0, 6.283); c.fill();
  // backpack nub
  c.fillStyle = "#8da0ae"; c.fillRect(-w * 0.52 * sunSide - w * 0.12, -h * 0.78, w * 0.12, h * 0.28);
  c.restore();
}

function drawBeacon(c, cr, d) {
  const colors = { cells: "#6fe3ff", medkit: "#6dff8b", armor: "#7fa4ff", nade: "#c6b3ff", airdrop: "#ff4d4d" };
  const col = colors[cr.kind] || "#ffb347";
  if (cr.kind === "airdrop" && t < cr.land) { // still under canopy: a crate swinging from a chute
    const alt = clamp((cr.land - t) / DROP_FALL) * 600;
    const p = project(cr.x, cr.gy + alt, cr.z);
    if (p) {
      const s = clamp(cam.k * 4 / p.f, 5, 60);
      c.fillStyle = "#ff4d4dcc"; c.beginPath(); c.arc(p.x, p.y - s * 1.6, s * 1.4, Math.PI, 0); c.fill();
      c.strokeStyle = "#ffffffaa"; c.lineWidth = 1; c.beginPath(); c.moveTo(p.x - s * 1.4, p.y - s * 1.6); c.lineTo(p.x, p.y); c.lineTo(p.x + s * 1.4, p.y - s * 1.6); c.stroke();
      c.fillStyle = "#ffcf6b"; c.fillRect(p.x - s * 0.4, p.y, s * 0.8, s * 0.8);
    }
    return;
  }
  const base = project(cr.x, cr.gy, cr.z), top = project(cr.x, cr.gy + 45, cr.z);
  if (!base) return;
  const wpx = Math.max(1.5, cam.k * (cr.kind === "airdrop" ? 1.4 : 0.5) / base.f);
  const g = c.createLinearGradient(0, base.y, 0, top ? top.y : base.y - 200);
  g.addColorStop(0, col + "cc"); g.addColorStop(1, col + "00");
  c.fillStyle = g;
  const ty = top ? top.y : base.y - 400;
  c.fillRect(base.x - wpx / 2, Math.min(ty, base.y), wpx, Math.abs(base.y - ty));
  const s = clamp(cam.k * 0.7 / base.f, 4, 22);
  c.fillStyle = col; c.strokeStyle = "#000a"; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(base.x, base.y - s * 1.2); c.lineTo(base.x + s * 0.7, base.y - s * 0.5); c.lineTo(base.x, base.y + s * 0.1); c.lineTo(base.x - s * 0.7, base.y - s * 0.5); c.closePath(); c.fill(); c.stroke();
  if (d < 70) {
    c.fillStyle = "#fff"; c.font = `${Math.round(11 * fxW / innerWidth)}px system-ui,sans-serif`; c.textAlign = "center";
    c.fillText(crateName(cr) + " " + Math.round(d) + "m", base.x, base.y - s * 1.5);
  }
}

function drawZoneWall(c, e) {
  const n = 120;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 6.283185;
    const x = zone.cx + Math.cos(a) * zone.r, z = zone.cz + Math.sin(a) * zone.r;
    pts.push([x, z, Math.hypot(x - e[0], z - e[2])]);
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[i + 1];
    const d = Math.min(p[2], q[2]);
    if (d > 2600) continue;
    const g0 = G(p[0], p[1]), g1 = G(q[0], q[1]);
    const a = project(p[0], g0 - 4, p[1]), b = project(q[0], g1 - 4, q[1]);
    const a2 = project(p[0], g0 + 260, p[1]), b2 = project(q[0], g1 + 260, q[1]);
    if (!a || !b || !a2 || !b2) continue;
    const alpha = clamp(1.2 - d / 2200) * 0.3;
    c.fillStyle = `rgba(70,120,255,${alpha})`;
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(b2.x, b2.y); c.lineTo(a2.x, a2.y); c.closePath(); c.fill();
    if (i % 2 === 0) { c.strokeStyle = `rgba(150,190,255,${alpha * 1.8})`; c.lineWidth = 1; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(a2.x, a2.y); c.stroke(); }
  }
}

function drawFx(e, dt) {
  const c = fxc;
  sizeFx();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, fxW, fxH);
  if (!me || mode === "title") return;
  setCamera(e, fxW, fxH);
  const px = fxW / innerWidth;
  if (shake > 0) c.translate((Math.random() - 0.5) * shake * 8 * px, (Math.random() - 0.5) * shake * 8 * px);

  drawZoneWall(c, e);
  // beacons (far to near)
  const near = crates.filter((x) => !x.taken && (x.kind !== "airdrop" || x.call <= t)).map((cr) => [cr, Math.hypot(cr.x - e[0], cr.z - e[2])]).filter((p) => (p[1] < 700 && (mode !== "drop" || p[1] < 450)) || (p[0].kind === "airdrop" && p[0].call <= t)).sort((a, b) => b[1] - a[1]);
  for (const [cr, d] of near) drawBeacon(c, cr, d);

  // bots, far to near
  const vis = [];
  for (const b of bots) {
    if (!b.alive) continue;
    if (t < b.landT) { // still under canopy
      const alt = clamp((b.landT - t) / b.landT) * 640;
      const p = project(b.x, b.gy + alt, b.z);
      if (p && p.f < 1500) {
        const s = clamp(cam.k * 3 / p.f, 3, 40);
        c.fillStyle = "#e9eef2cc"; c.beginPath(); c.arc(p.x, p.y, s, Math.PI, 0); c.fill();
        c.strokeStyle = "#e9eef288"; c.lineWidth = 1; c.beginPath(); c.moveTo(p.x - s, p.y); c.lineTo(p.x, p.y + s * 2); c.lineTo(p.x + s, p.y); c.stroke();
      }
      continue;
    }
    const d = Math.hypot(b.x - e[0], b.z - e[2]);
    if (d > 1000) continue;
    // line of sight, re-checked a few times a second
    b._v = b._v ?? false; b._vt = (b._vt || 0) - dt;
    if (b._vt <= 0) { b._vt = 0.1; b._v = hasLOS(G, e[0], e[2], e[1], b.x, b.z, b.gy + 1.5); }
    if (!b._v) continue;
    vis.push([b, d]);
  }
  vis.sort((a, b) => b[1] - a[1]);
  for (const [b, d] of vis) {
    const foot = project(b.x, b.gy, b.z), head = project(b.x, b.gy + 1.85, b.z);
    if (!foot || !head) continue;
    const h = Math.max(3, foot.y - head.y);
    if (h < 7) { c.fillStyle = "#e8eef2"; c.fillRect(foot.x - h * 0.15, foot.y - h, h * 0.3 + 1, h); continue; }
    // ground contact shadow
    c.fillStyle = "rgba(0,0,0,.28)"; c.beginPath(); c.ellipse(foot.x, foot.y, h * 0.24, h * 0.05, 0, 0, 6.283); c.fill();
    drawSoldier(c, foot.x, foot.y, h, b);
    if (b.hp < 100 || b.armor > 0) { // a hit-confirmed health tick
      const bw = h * 0.45;
      c.fillStyle = "#0009"; c.fillRect(foot.x - bw / 2, head.y - h * 0.18, bw, 3 * px);
      c.fillStyle = "#e5483b"; c.fillRect(foot.x - bw / 2, head.y - h * 0.18, bw * clamp(b.hp / 100), 3 * px);
    }
  }

  // grenades and blasts
  for (const n of nades) {
    const p = project(n.x, n.y, n.z);
    if (!p) continue;
    const r = clamp(cam.k * 0.14 / p.f, 2.5, 14);
    c.fillStyle = "#bff3ff"; c.strokeStyle = "#0a2230"; c.lineWidth = 1.5;
    c.beginPath(); c.arc(p.x, p.y, r, 0, 6.283); c.fill(); c.stroke();
    if (n.life < 0.8 && ((n.life * 10) | 0) % 2) { c.fillStyle = "#ff5a3c"; c.beginPath(); c.arc(p.x, p.y, r * 0.55, 0, 6.283); c.fill(); }
  }
  for (const b of blasts) {
    const p = project(b.x, b.y, b.z);
    if (!p) continue;
    const u = 1 - b.life / b.max, r = clamp(cam.k * NADE.radius * (0.35 + u * 0.65) / p.f, 6, fxH);
    const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, `rgba(235,250,255,${0.9 * (1 - u)})`); g.addColorStop(0.55, `rgba(120,200,255,${0.45 * (1 - u)})`); g.addColorStop(1, "rgba(120,200,255,0)");
    c.fillStyle = g; c.fillRect(p.x - r, p.y - r, r * 2, r * 2);
  }
  // tracers
  c.lineCap = "round";
  for (const tr of tracers) {
    const a = project(tr.x0, tr.y0, tr.z0), b = project(tr.x1, tr.y1, tr.z1);
    if (!b) continue;
    const u = tr.life / tr.max;
    const ax = a ? a.x : tr.mine ? fxW * 0.62 : b.x, ay = a ? a.y : tr.mine ? fxH * 0.92 : b.y;
    const sx = tr.mine ? fxW * 0.58 + (a ? 0 : 0) : ax, sy = tr.mine ? fxH * 0.88 : ay;
    c.strokeStyle = tr.mine ? `rgba(255,214,140,${u})` : `rgba(255,120,90,${u})`;
    c.lineWidth = (tr.mine ? 2 : 2.5) * px;
    c.beginPath(); c.moveTo(sx, sy); c.lineTo(b.x, b.y); c.stroke();
  }
  // muzzle flash
  if (flashT > 0) {
    const r = 70 * px * (flashT / 0.07);
    const g = c.createRadialGradient(fxW * 0.6, fxH * 0.9, 0, fxW * 0.6, fxH * 0.9, r);
    g.addColorStop(0, "rgba(255,230,160,.9)"); g.addColorStop(1, "rgba(255,150,60,0)");
    c.fillStyle = g; c.fillRect(fxW * 0.6 - r, fxH * 0.9 - r, r * 2, r * 2);
  }
  // viewmodel: a simple gun silhouette bottom-right unless aiming
  if (mode === "play" && me.alive && !(adsAmount() && W().zoom < 30)) drawViewModel(c, px);
  // damage direction wedges
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (const d of dmgDirs) {
    const rel = (d.ang - state.heading) * rad - Math.PI / 2;
    c.strokeStyle = `rgba(255,60,50,${clamp(d.life)})`; c.lineWidth = 10 * px;
    c.beginPath(); c.arc(fxW / 2, fxH / 2, Math.min(fxW, fxH) * 0.22, rel - 0.25, rel + 0.25); c.stroke();
  }
  // overlay on scope
  if (adsAmount() && W().zoom < 30 && mode === "play") {
    c.fillStyle = "#000"; const r = Math.min(fxW, fxH) * 0.42;
    c.beginPath(); c.rect(0, 0, fxW, fxH); c.arc(fxW / 2, fxH / 2, r, 0, 6.283, true); c.fill("evenodd");
    c.strokeStyle = "#000c"; c.lineWidth = 1 * px; c.beginPath(); c.moveTo(fxW / 2 - r, fxH / 2); c.lineTo(fxW / 2 + r, fxH / 2); c.moveTo(fxW / 2, fxH / 2 - r); c.lineTo(fxW / 2, fxH / 2 + r); c.stroke();
  }
}

let swayT = 0;
function drawViewModel(c, px) {
  const w = W(), ads = adsAmount();
  swayT += me.vel > 0 ? 0.2 : 0.03;
  const sway = Math.sin(swayT) * (me.vel > 0 ? 6 : 1.5) * px;
  const recoil = clamp(me.cool * w.rate - 0.7, 0, 1) * 16 * px;
  const x = fxW * (ads ? 0.5 : 0.7) + sway, y = fxH * (ads ? 1.02 : 1.0) + Math.abs(sway) * 0.6 + recoil;
  const s = Math.min(fxW, fxH) / 900 * (w === WEAPONS.sniper ? 1.35 : 1) * 1.6;
  c.save(); c.translate(x, y); c.scale(s, s);
  const body = c.createLinearGradient(0, -230, 0, 0);
  body.addColorStop(0, "#38424d"); body.addColorStop(1, "#0d1116");
  c.fillStyle = body;
  const id = me.cur;
  c.beginPath();
  if (id === "pistol") { c.roundRect(-40, -210, 90, 40, 6); c.roundRect(-10, -180, 40, 120, 8); }
  else if (id === "shotgun") { c.roundRect(-30, -200, 70, 220, 6); c.roundRect(-70, -150, 40, 60, 8); }
  else if (id === "sniper") { c.roundRect(-22, -330, 44, 340, 5); c.roundRect(-34, -250, 68, 26, 5); }
  else { c.roundRect(-34, -270, 68, 290, 8); c.roundRect(-26, -150, 30, 80, 6); }
  c.fill();
  c.fillStyle = "#ff7a3c"; c.fillRect(-4, id === "sniper" ? -320 : id === "pistol" ? -208 : -266, 8, 10);
  c.restore();
}

// ---- minimap ----------------------------------------------------------------
let terrainMap = null;
const MAP_N = 112, MAP_SPAN = ZONE_R0 * 2.2;
function buildTerrainMap() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = MAP_N;
  const c = cv.getContext("2d"), img = c.createImageData(MAP_N, MAP_N);
  const h = new Float32Array(MAP_N * MAP_N), step = MAP_SPAN / MAP_N;
  let lo = 1e9, hi = -1e9;
  for (let j = 0; j < MAP_N; j++) for (let i = 0; i < MAP_N; i++) {
    const v = G(CX - MAP_SPAN / 2 + (i + 0.5) * step, CZ - MAP_SPAN / 2 + (j + 0.5) * step);
    h[j * MAP_N + i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  for (let j = 0; j < MAP_N; j++) for (let i = 0; i < MAP_N; i++) {
    const k = j * MAP_N + i;
    const dx = (h[j * MAP_N + Math.min(MAP_N - 1, i + 1)] - h[j * MAP_N + Math.max(0, i - 1)]) / (2 * step);
    const dz = (h[Math.min(MAP_N - 1, j + 1) * MAP_N + i] - h[Math.max(0, j - 1) * MAP_N + i]) / (2 * step);
    const shade = clamp(0.62 + (dx * 0.7 + dz * 0.7) * 2.4, 0.2, 1);
    const e = (h[k] - lo) / (hi - lo + 1e-6);
    const r = (150 + e * 70) * shade, gg = (175 + e * 55) * shade, b = (195 + e * 45) * shade;
    img.data[k * 4] = r; img.data[k * 4 + 1] = gg; img.data[k * 4 + 2] = b; img.data[k * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  terrainMap = cv;
}

function drawMap(cv, radius, rot) {
  const c = cv.getContext("2d"), S = cv.width;
  c.clearRect(0, 0, S, S);
  c.save();
  c.beginPath(); if (rot) c.arc(S / 2, S / 2, S / 2, 0, 6.283); else c.rect(0, 0, S, S); c.clip();
  const k = S / (radius * 2); // px per metre
  const cx = rot ? me.x : CX, cz = rot ? me.z : CZ;
  const rr = rot ? 0 : 0;
  c.fillStyle = "#0a1520"; c.fillRect(0, 0, S, S);
  c.translate(S / 2, S / 2);
  if (rot) c.rotate(-state.heading * rad);
  c.imageSmoothingEnabled = true;
  if (terrainMap) c.drawImage(terrainMap, (CX - MAP_SPAN / 2 - cx) * k, (CZ - MAP_SPAN / 2 - cz) * k, MAP_SPAN * k, MAP_SPAN * k);
  // zone: outside is tinted
  c.fillStyle = "rgba(40,80,220,.38)";
  c.beginPath(); c.rect(-S * 4, -S * 4, S * 8, S * 8); c.arc((zone.cx - cx) * k, (zone.cz - cz) * k, zone.r * k, 0, 6.283, true); c.fill("evenodd");
  c.strokeStyle = "#fff"; c.lineWidth = 2;
  c.beginPath(); c.arc((zone.cx - cx) * k, (zone.cz - cz) * k, zone.r * k, 0, 6.283); c.stroke();
  const nx = zone.next || zone;
  if (zone.shrinking || zone.until < 1e8) {
    c.strokeStyle = "#7ab4ff"; c.lineWidth = 1.5; c.setLineDash([5, 4]);
    c.beginPath(); c.arc((nx.cx - cx) * k, (nx.cz - cz) * k, nx.r * k, 0, 6.283); c.stroke(); c.setLineDash([]);
  }
  // crates
  for (const cr of crates) {
    if (cr.taken || (cr.kind === "airdrop" && cr.call > t)) continue;
    const d = Math.hypot(cr.x - me.x, cr.z - me.z);
    if (cr.kind === "airdrop") { c.fillStyle = "#ff4d4d"; c.strokeStyle = "#fff"; c.lineWidth = 1.5; c.fillRect((cr.x - cx) * k - 4, (cr.z - cz) * k - 4, 8, 8); c.strokeRect((cr.x - cx) * k - 4, (cr.z - cz) * k - 4, 8, 8); continue; }
    if (rot && d > radius) continue;
    c.fillStyle = WEAPONS[cr.kind] ? "#ffb347" : "#7ee0ff";
    c.fillRect((cr.x - cx) * k - 1.5, (cr.z - cz) * k - 1.5, 3, 3);
  }
  c.restore();
  // player arrow
  c.save(); c.translate(S / 2 + (rot ? 0 : (me.x - cx) * k), S / 2 + (rot ? 0 : (me.z - cz) * k));
  if (!rot) c.rotate(state.heading * rad);
  c.fillStyle = "#ff7a3c"; c.strokeStyle = "#000"; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(0, -S * 0.045); c.lineTo(S * 0.032, S * 0.035); c.lineTo(0, S * 0.018); c.lineTo(-S * 0.032, S * 0.035); c.closePath(); c.fill(); c.stroke();
  c.restore();
}

// ---- HUD --------------------------------------------------------------------
const ticks = [];
for (let i = 0; i < 36; i++) { const s = document.createElement("span"); $("ticks").append(s); ticks.push(s); }
const cache = {};
const setText = (id, v) => { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } };
function hud() {
  const h = state.heading;
  for (let i = 0; i < 36; i++) {
    const ang = Math.round(h / 10) * 10 + (i - 18) * 10, d = mod(ang), s = ticks[i];
    const left = 50 + (ang - h) * 0.9;
    s.style.left = left + "%";
    const major = d % 45 === 0;
    s.className = major ? "major" : "";
    s.textContent = major ? ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][d / 45] : d % 15 === 0 ? "·" : "";
  }
  setText("alive", String(aliveCount()));
  setText("kills", String(me.kills));
  const zb = $("zonebar"), out = !inZone(zone, me.x, me.z);
  const sec = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  let zt;
  if (mode === "drop") zt = "drop in progress · land inside the circle";
  else if (zone.until === Infinity) zt = "final circle";
  else zt = (zone.shrinking ? "zone closing " : "zone closes in ") + sec(zone.until) + (zone.shrinking ? "" : " · " + Math.round(zone.r) + " m");
  if (out && mode === "play") zt = "OUTSIDE THE ZONE · " + Math.round(zone.dps) + " dmg/s · " + Math.round(Math.hypot(me.x - zone.cx, me.z - zone.cz) - zone.r) + " m to safety";
  setText("zonetxt", zt);
  zb.className = out && mode === "play" ? "hurt" : zone.shrinking ? "warn" : "";
  $("zonetint").style.opacity = out && mode === "play" ? 1 : 0;
  $("vignette").style.opacity = hurtFlash > 0 ? clamp(hurtFlash * 2) : me.hp < 30 ? 0.35 : 0;
  $("hpbar").style.width = me.hp + "%";
  $("armorbar").style.width = me.armor + "%";
  setText("hptxt", Math.ceil(me.hp) + (me.healing > 0 ? "  +" : "") + (me.medkits ? "   ✚" + me.medkits : ""));
  setText("armortxt", me.armor > 0 ? "armor " + Math.ceil(me.armor) : "no armor");
  const w = W();
  setText("gunname", w.name + (me.reload > 0 ? " · reloading" : ""));
  $("ammo").innerHTML = me.mag[me.cur] + " <small>/ " + me.cells + " · ❄" + me.nades + "</small>";
  const slots = WEAPON_IDS.map((id) => `<i class="${me.owned[id] ? "has" : ""} ${id === me.cur ? "cur" : ""}"></i>`).join("");
  if (cache.slots !== slots) { cache.slots = slots; $("slots").innerHTML = slots; }
  $("cross").className = adsAmount() ? "ads" : "";
  $("cross").style.opacity = adsAmount() && w.zoom < 30 ? 0 : 1;
  const alt = mode === "drop" ? "altitude " + Math.round(state.height) + " m · " + (state.height < 130 ? "chute open" : "chute opens at 130 m") : "";
  setText("alt", alt);
  $("bAim").classList.toggle("on", aimToggle);
}

// ---- main loop --------------------------------------------------------------
let last = 0, frameN = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (!renderer || !meshReady) return;
  const dt = clamp((now - last) / 1000, 0.001, 0.08);
  last = now;
  if (!me || mode === "title") { // title backdrop: slow flyover of the drop zone
    const a = now / 24000;
    state.heading = mod(a * 57.3); state.pitch = -14; state.height = 160; state.fov = 66;
    const e = [CX + Math.cos(a) * 260, G(CX + Math.cos(a) * 260, CZ + Math.sin(a) * 260) + 0 + 70, CZ + Math.sin(a) * 260];
    state.heading = mod(Math.atan2(CX - e[0], -(CZ - e[2])) / rad);
    renderer.render(state, e, true, dt);
    return;
  }
  let moving = false;
  if (!paused && (mode === "play" || mode === "drop")) {
    stepSim(dt);
    moving = true;
  } else if (mode === "dead") {
    t += 0; // frozen world, camera stays
    for (const tr of tracers) tr.life -= dt;
    endTimer -= dt;
    if (endTimer <= 0) showEnd();
  }
  const e = eye();
  renderer.render(state, e, moving || mode === "drop" || fireHeld, dt);
  drawFx(e, dt);
  if (!$("hud").hidden) {
    hud();
    if (frameN++ % 3 === 0) {
      drawMap($("mini"), 520, true);
      if (!$("mapbig").hidden) drawMap($("bigmap"), ZONE_R0 * 1.1, false);
    }
  }
}

// ---- boot -------------------------------------------------------------------
async function main() {
  $("loadmsg").textContent = "reading the Galileo elevation grid…";
  const sites = await load("europa/data/sites.json");
  site = sites.find((s) => s.id === "inset");
  site.data = new Float32Array(await load("europa/data/inset.bin", "bin"));
  if (site.data.length !== site.w * site.h) throw Error("incomplete survey grid");
  model = terrain(ORIGIN, site, state.seed, state.style);
  state.uvOffset = state.uvOffset.map((x) => x % 1000);
  $("loadmsg").textContent = "building terrain & uploading textures…";
  startWorker();
  const first = new Promise((resolve) => (worker.onmessage = ({ data }) => resolve(data)));
  requestMesh(true, CX, CZ);
  const orbit = orbital([[5.1516276997359824, 79.55640176254563], [19.41059722579093, 95.56324497243958]], "data/E6ESDRKLIN01.webp");
  const [initial, engine] = await Promise.all([first, createRenderer(scene, orbit)]);
  renderer = engine;
  worker.onmessage = ({ data }) => applyMesh(data);
  applyMesh(initial);
  buildTerrainMap();
  meshReady = true;
  $("loading").hidden = true;
  $("title").hidden = false;
  showStats();
  mode = "title";
  scene.addEventListener("webglcontextlost", () => fail(Error("the graphics context was lost — reload to continue")));
}
requestAnimationFrame(loop);
main().catch(fail);

// exposed for tests and curiosity
window.__icewar = { get me() { return me; }, get bots() { return bots; }, get zone() { return zone; }, state, startMatch };
