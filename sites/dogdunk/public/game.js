// dogdunk: a side-view defense game. The dog's tuning is a pure function of the
// possession number, so every possession is a little harder than the last.
const W = 800, H = 400, FLOOR = 340, HOOP_X = 725, RIM_Y = 180, DOG_START = 40;
const LIVES = 5; // product decision: five dunks conceded ends the run

const G = 1700, JUMP_V = 620, PLAYER_SPEED = 260;

const TIERS = ["a puppy", "a good boy", "a problem", "a menace", "a hazard", "an airborne rumor", "a weather event", "inevitable", "a deity", "UNSTOPPABLE"];
const TAUNTS = ["bork.", "woof (derogatory)", "*tail wag*", "good dunk. good boy.", "he's not even sweating", "who let him cook", "he has your number", "ruff day", "he did it again", "that's a lot of dunk", "the rim is his now", "arf (rhetorical)"];
const DENIED = ["DENIED!", "NOT IN MY HOUSE", "STUFFED", "SWATTED", "THE DOG IS MORTAL?!", "REJECTED"];

// Pure tuning for possession n (0-based), with a seeded rng for variety.
export function dogFor(n, rnd) {
  const flightTime = Math.max(0.26, 0.72 - 0.026 * n);
  return {
    speed: 150 + 24 * n + rnd() * 30,
    takeoff: 140 + 26 * n + rnd() * 60,        // distance from hoop where he leaves the ground
    peak: 125 + 15 * n + rnd() * 20,           // height of his feet at the rim; past ~200 he clears your reach
    flightTime: flightTime + rnd() * 0.08,
    fakes: n >= 2 ? Math.floor(rnd() * Math.min(3, 1 + n / 4)) : 0,
  };
}

function mulberry(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const cv = document.getElementById("c");
const ctx = cv.getContext("2d");
const $ = id => document.getElementById(id);

const keys = { left: false, right: false, jump: false };
let S; // game state

function newGame() {
  S = {
    poss: 0, stops: 0, dunks: 0, streak: 0, best: 0,
    seed: (Math.random() * 2 ** 32) >>> 0,
    phase: "run", t: 0, shake: 0, flash: "", flashT: 0, taunt: "",
    player: { x: 560, y: FLOOR, vy: 0, stun: 0, face: -1 },
    dog: null, particles: [],
  };
  startPossession();
}

function startPossession() {
  const rnd = mulberry(S.seed + S.poss * 977);
  const p = dogFor(S.poss, rnd);
  S.dog = { ...p, x: DOG_START, y: FLOOR, h: 0, u: 0, tx: 0, state: "run", fakeT: 0, fakesLeft: p.fakes, spin: 0, run: 0, rnd };
  S.player.x = 380 + rnd() * 260; S.player.y = FLOOR; S.player.vy = 0; S.player.stun = 0;
  S.phase = "run"; S.t = 0;
}

function tierName() { return TIERS[Math.min(TIERS.length - 1, Math.floor(S.poss / 2))]; }

function finishPossession(kind) {
  S.phase = kind; S.t = 0;
  if (kind === "dunk") {
    S.dunks++; S.streak = 0; S.shake = 0.5;
    S.taunt = TAUNTS[Math.floor(S.dog.rnd() * TAUNTS.length)];
    S.flash = "DUNK #" + S.dunks; S.flashT = 1.2;
  } else {
    S.stops++; S.streak++; S.best = Math.max(S.best, S.streak); S.shake = 0.25;
    S.flash = DENIED[Math.floor(S.dog.rnd() * DENIED.length)]; S.flashT = 1.2;
    S.dog.state = "tumble"; S.dog.vx = -220; S.dog.vy = -260;
    burst(S.dog.x, FLOOR - S.dog.h - 30, 18, "#ffd36a");
  }
}

function burst(x, y, n, col) {
  for (let i = 0; i < n; i++) S.particles.push({ x, y, vx: (Math.random() - .5) * 400, vy: -Math.random() * 300, life: 0.6 + Math.random() * 0.4, col });
}

function update(dt) {
  const P = S.player, D = S.dog;
  S.t += dt;
  S.shake = Math.max(0, S.shake - dt);
  S.flashT = Math.max(0, S.flashT - dt);
  for (const q of S.particles) { q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 900 * dt; q.life -= dt; }
  S.particles = S.particles.filter(q => q.life > 0);

  // player
  const live = (S.phase === "run");
  if (P.stun > 0) P.stun -= dt;
  else if (live || S.phase !== "over") {
    const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    P.x += dir * PLAYER_SPEED * dt;
    if (dir) P.face = dir;
    P.x = Math.max(60, Math.min(HOOP_X - 50, P.x));
    if (keys.jump && P.y >= FLOOR && live) P.vy = -JUMP_V;
  }
  if (P.y < FLOOR || P.vy < 0) {
    P.vy += G * dt; P.y += P.vy * dt;
    if (P.y >= FLOOR) { P.y = FLOOR; P.vy = 0; }
  }

  if (S.phase === "run") updateDog(dt);
  else if (S.phase === "dunk" || S.phase === "denied") {
    if (D.state === "tumble") {
      D.x += D.vx * dt; D.vy += G * dt; D.h -= D.vy * dt;
      if (D.h <= 0) { D.h = 0; D.vy = 0; D.vx = 0; D.state = "sit"; }
    } else if (D.state === "hang") {
      if (S.t > 0.5) { D.h = Math.max(0, D.h - 500 * dt); }
    }
    if (S.t > 1.5) {
      if (S.dunks >= LIVES) { endGame(); return; }
      S.poss++; startPossession();
    }
  }
}

function updateDog(dt) {
  const D = S.dog, P = S.player;
  D.run += dt * (6 + D.speed / 40);
  if (D.state === "run") {
    D.x += D.speed * dt;
    // bowled-over rule: standing in his way on the ground just gets you flattened
    if (P.stun <= 0 && P.y >= FLOOR - 25 && Math.abs(D.x - P.x) < 34 && D.x < P.x + 10) {
      P.stun = 0.8; P.x = Math.min(HOOP_X - 50, P.x + 70);
      burst(P.x, FLOOR - 30, 10, "#fff");
    }
    if (HOOP_X - D.x <= D.takeoff) {
      if (D.fakesLeft > 0) { D.fakesLeft--; D.state = "fake"; D.fakeT = 0.28 + D.rnd() * 0.2; }
      else { D.state = "fly"; D.u = 0; D.tx = D.x; }
    }
  } else if (D.state === "fake") {
    // plant, hop a little, then go; a jump spent here lands too early
    D.fakeT -= dt;
    D.h = 18 * Math.sin(Math.max(0, D.fakeT) * 12);
    if (D.fakeT <= 0) { D.h = 0; D.takeoff -= 40; D.state = "run"; }
  } else if (D.state === "fly") {
    D.u = Math.min(1, D.u + dt / D.flightTime);
    D.x = D.tx + (HOOP_X - D.tx) * D.u;
    D.h = D.peak * (1 - (1 - D.u) * (1 - D.u));
    // block: any overlap between his body and your reach
    const reach = P.y < FLOOR ? 84 : 62;
    const pTop = FLOOR - (FLOOR - P.y) - reach, pBot = P.y;
    const dTop = FLOOR - D.h - 44, dBot = FLOOR - D.h;
    if (P.stun <= 0 && Math.abs(D.x - P.x) < 40 && dBot > pTop && dTop < pBot) { finishPossession("denied"); return; }
    if (D.u >= 1) { D.state = "hang"; burst(HOOP_X, RIM_Y, 20, "#e8742c"); finishPossession("dunk"); }
  }
}

function endGame() {
  S.phase = "over";
  $("over").hidden = false;
  $("overTitle").textContent = S.stops >= 10 ? "you held the dog off" : "the dog wins";
  $("overText").textContent = `You stopped ${S.stops} of ${S.poss + 1} possessions (best streak ${S.best}). By the end he was ${tierName()}.`;
  const text = `I stopped ${S.stops} dunk${S.stops === 1 ? "" : "s"} before a dog dunked on me five times. By the end he was ${tierName()}. 🐕🏀`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + "\nhttps://dogdunk.bisks.net/");
}

// ---------- drawing ----------
function draw() {
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - .5) * S.shake * 18, (Math.random() - .5) * S.shake * 18);
  // court
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#2a1c47"); g.addColorStop(1, "#3a2766");
  ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
  ctx.fillStyle = "#b9763a"; ctx.fillRect(-20, FLOOR, W + 40, H - FLOOR + 20);
  ctx.strokeStyle = "#f4e9ff55"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-20, FLOOR); ctx.lineTo(W + 20, FLOOR); ctx.stroke();
  ctx.beginPath(); ctx.arc(HOOP_X - 150, FLOOR + 30, 90, Math.PI, 0); ctx.stroke();
  // hoop
  ctx.fillStyle = "#e9e1f5"; ctx.fillRect(HOOP_X + 28, RIM_Y - 70, 8, 90);
  ctx.fillStyle = "#6b5a8e"; ctx.fillRect(HOOP_X + 33, RIM_Y + 20, 6, FLOOR - RIM_Y - 20);
  ctx.strokeStyle = "#ff5a3c"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(HOOP_X - 20, RIM_Y); ctx.lineTo(HOOP_X + 28, RIM_Y); ctx.stroke();
  ctx.strokeStyle = "#ffffffaa"; ctx.lineWidth = 1.5;
  for (let i = 0; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(HOOP_X - 20 + i * 12, RIM_Y); ctx.lineTo(HOOP_X - 10 + i * 8, RIM_Y + 38); ctx.stroke(); }

  drawPlayer();
  drawDog();
  for (const q of S.particles) { ctx.globalAlpha = Math.max(0, q.life); ctx.fillStyle = q.col; ctx.fillRect(q.x, q.y, 5, 5); }
  ctx.globalAlpha = 1;
  ctx.restore();

  // hud
  ctx.fillStyle = "#f4e9ff"; ctx.font = "bold 16px ui-monospace,monospace"; ctx.textAlign = "left";
  ctx.fillText(`stops ${S.stops}   streak ${S.streak}`, 14, 26);
  ctx.textAlign = "right";
  ctx.fillText("dignity " + "♥".repeat(Math.max(0, LIVES - S.dunks)) + "♡".repeat(Math.min(LIVES, S.dunks)), W - 14, 26);
  ctx.textAlign = "center"; ctx.font = "13px ui-monospace,monospace"; ctx.globalAlpha = .75;
  ctx.fillText(`possession ${S.poss + 1} · the dog is ${tierName()}`, W / 2, 26); ctx.globalAlpha = 1;
  if (S.flashT > 0) {
    ctx.globalAlpha = Math.min(1, S.flashT * 2);
    ctx.font = "bold 44px ui-monospace,monospace"; ctx.fillStyle = S.phase === "dunk" ? "#ff5a3c" : "#7dffb0";
    ctx.fillText(S.flash, W / 2, 120);
    if (S.phase === "dunk" && S.taunt) { ctx.font = "16px ui-monospace,monospace"; ctx.fillStyle = "#f4e9ff"; ctx.fillText(S.taunt, W / 2, 148); }
    ctx.globalAlpha = 1;
  }
}

function drawPlayer() {
  const P = S.player, x = P.x, y = P.y;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "#00000033"; ctx.beginPath(); ctx.ellipse(0, FLOOR - y + 2, 18, 5, 0, 0, 7); ctx.fill();
  if (P.stun > 0) { // flattened
    ctx.rotate(-Math.PI / 2 * 0.95); ctx.translate(0, -8);
  }
  ctx.strokeStyle = "#7dd3ff"; ctx.lineWidth = 6; ctx.lineCap = "round";
  const air = y < FLOOR;
  ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(air ? -9 : -7, 0); ctx.moveTo(0, -22); ctx.lineTo(air ? 11 : 7, air ? -4 : 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(0, -46); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -42); ctx.lineTo(-9, air ? -70 : -28); ctx.moveTo(0, -42); ctx.lineTo(9, air ? -72 : -28); ctx.stroke();
  ctx.fillStyle = "#ffd9b0"; ctx.beginPath(); ctx.arc(0, -54, 9, 0, 7); ctx.fill();
  ctx.fillStyle = "#1b1230"; ctx.fillRect(P.face > 0 ? 2 : -6, -57, 4, 4);
  if (P.stun > 0) { ctx.fillStyle = "#ffd36a"; ctx.font = "16px sans-serif"; ctx.fillText("✦", -8, -70); }
  ctx.restore();
}

function drawDog() {
  const D = S.dog; if (!D) return;
  const x = D.x, y = FLOOR - D.h;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "#00000033"; ctx.beginPath(); ctx.ellipse(0, D.h + 2, 28 - D.h * .06, 5, 0, 0, 7); ctx.fill();
  const air = D.h > 4 || D.state === "fly" || D.state === "hang";
  if (D.state === "tumble") ctx.rotate(S.t * 9);
  const sit = D.state === "sit";
  const run = Math.sin(D.run) * (air ? 0 : 8);
  const brown = "#b8793e", dark = "#7a4a22";
  // tail
  ctx.strokeStyle = brown; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-26, -30); ctx.quadraticCurveTo(-40, -44 + Math.sin(S.t * 18) * 6, -38, -52); ctx.stroke();
  // legs
  ctx.strokeStyle = dark; ctx.lineWidth = 6;
  const reach = air ? 14 : 0;
  ctx.beginPath(); ctx.moveTo(-18, -18); ctx.lineTo(-18 + run - reach, 0 - (air ? 4 : 0)); ctx.moveTo(-8, -18); ctx.lineTo(-8 - run - reach, 0);
  ctx.moveTo(14, -18); ctx.lineTo(14 + run + reach, air ? -6 : 0); ctx.moveTo(24, -18); ctx.lineTo(24 - run + reach, air ? -10 : 0); ctx.stroke();
  // body + head
  ctx.fillStyle = brown; ctx.beginPath(); ctx.ellipse(0, -28, 30, 15, air ? -0.18 : 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(30, -40, 13, 0, 7); ctx.fill();
  ctx.fillStyle = "#e0b98a"; ctx.beginPath(); ctx.ellipse(41, -36, 9, 6, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "#1b1230"; ctx.beginPath(); ctx.arc(47, -39, 3, 0, 7); ctx.arc(33, -45, 2.4, 0, 7); ctx.fill();
  ctx.fillStyle = dark; ctx.beginPath(); ctx.ellipse(24, -48, 5, 10, 0.5 + (air ? 0.7 : 0), 0, 7); ctx.fill();
  // ball
  if (D.state !== "tumble" && D.state !== "sit") {
    const by = air ? -52 : -6 - Math.abs(Math.sin(D.run * 1.2)) * 26;
    ctx.fillStyle = "#e8742c"; ctx.beginPath(); ctx.arc(air ? 38 : 50, by, 9, 0, 7); ctx.fill();
    ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(air ? 38 : 50, by, 9, 0, 7); ctx.moveTo(air ? 29 : 41, by); ctx.lineTo(air ? 47 : 59, by); ctx.stroke();
  }
  ctx.restore();
}

// ---------- loop & input ----------
let last = 0, running = false;
function frame(ts) {
  const dt = Math.min(0.033, (ts - last) / 1000 || 0); last = ts;
  if (S && running) update(dt);
  if (S) draw();
  requestAnimationFrame(frame);
}

function start() {
  $("title").hidden = true; $("over").hidden = true;
  newGame(); running = true;
}

const keyMap = { ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", ArrowUp: "jump", w: "jump", W: "jump", " ": "jump" };
addEventListener("keydown", e => {
  const k = keyMap[e.key]; if (!k) return;
  e.preventDefault(); keys[k] = true;
  if (!running && !$("title").hidden && k === "jump") start();
});
addEventListener("keyup", e => { const k = keyMap[e.key]; if (k) keys[k] = false; });
for (const [id, k] of [["bL", "left"], ["bR", "right"], ["bJ", "jump"]]) {
  const b = $(id);
  const set = v => e => { e.preventDefault(); keys[k] = v; b.classList.toggle("on", v); };
  b.addEventListener("pointerdown", set(true));
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, set(false));
}
$("start").addEventListener("click", start);
$("again").addEventListener("click", start);

// idle title backdrop: show a possession playing out behind the overlay
newGame(); S.phase = "title"; S.dog.state = "sit";
requestAnimationFrame(frame);
