(() => {
const cv = document.getElementById('c'), g = cv.getContext('2d');
const W = 800, H = 400, LANE_TOP = 250, LANE_BOT = 380;
const $ = id => document.getElementById(id);
const keys = {};
const ATT_KEY = 'jowlbrawl.attempts';
let attempts = +(localStorage.getItem(ATT_KEY) || 0);
let best = 0;

let S; // game state
function reset() {
  S = {
    t: 0, running: false, wave: 0, score: 0, shake: 0, msg: '', msgT: 0,
    p: { x: 120, y: 320, z: 0, vz: 0, hp: 100, face: 1, atk: 0, atkKind: '', cd: 0, hurt: 0, hit: false },
    foes: [], boss: null, fx: [], spawned: 0, bossHits: 0, bossTaken: 0,
  };
}
reset();

const WAVES = [ {n: 4, hp: 3, spd: 0.9}, {n: 6, hp: 4, spd: 1.1}, {n: 8, hp: 5, spd: 1.3} ];
function say(m, t = 120) { S.msg = m; S.msgT = t; }
function spawnFoe() {
  const w = WAVES[S.wave];
  const side = Math.random() < .5 ? -40 : W + 40;
  S.foes.push({ x: side, y: LANE_TOP + Math.random() * (LANE_BOT - LANE_TOP), hp: w.hp, spd: w.spd * (0.8 + Math.random() * .4), atk: 0, cd: 60 + Math.random() * 60, hurt: 0, face: 1, hue: 10 + S.wave * 40 + Math.random() * 20, hit: false });
}

function startBoss() {
  S.boss = { x: W - 150, y: 330, hp: 1000, max: 1000, state: 'enter', st: 0, face: -1, blink: 0, line: '' };
  say('FINAL BOSS: MR. SLUMPJOWL', 150);
}

// --- input
const map = { ArrowLeft: 'L', a: 'L', ArrowRight: 'R', d: 'R', ArrowUp: 'U', w: 'U', ArrowDown: 'D', s: 'D', j: 'P', z: 'P', ' ': 'P', k: 'J', x: 'J' };
addEventListener('keydown', e => { const k = map[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (k) { e.preventDefault(); if (!keys[k]) keys[k + '_p'] = true; keys[k] = true; } });
addEventListener('keyup', e => { const k = map[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (k) keys[k] = false; });
for (const [id, k] of [['bL', 'L'], ['bR', 'R'], ['bU', 'U'], ['bD', 'D'], ['bP', 'P'], ['bJ', 'J']]) {
  const b = $(id);
  const down = e => { e.preventDefault(); if (!keys[k]) keys[k + '_p'] = true; keys[k] = true; b.classList.add('on'); };
  const up = e => { e.preventDefault(); keys[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up);
  b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
}

function dmgPlayer(n, from) {
  const p = S.p;
  if (p.hurt > 0) return;
  p.hp -= n; p.hurt = 30; S.shake = 8; p.atk = 0;
  p.x += from * 30;
}

function update() {
  const p = S.p; S.t++;
  if (S.msgT > 0) S.msgT--;
  if (S.shake > 0) S.shake--;
  if (p.hurt > 0) p.hurt--;
  // movement
  const sp = 2.6;
  if (p.hurt < 20) {
    if (keys.L) { p.x -= sp; p.face = -1; }
    if (keys.R) { p.x += sp; p.face = 1; }
    if (keys.U) p.y -= sp * .7;
    if (keys.D) p.y += sp * .7;
  }
  p.x = Math.max(20, Math.min(W - 20, p.x));
  p.y = Math.max(LANE_TOP, Math.min(LANE_BOT, p.y));
  if (keys.J_p && p.z === 0) p.vz = 9;
  if (p.z > 0 || p.vz > 0) { p.z += p.vz; p.vz -= .6; if (p.z <= 0) { p.z = 0; p.vz = 0; } }
  if (keys.P_p && p.cd <= 0 && p.hurt < 20) {
    p.atk = p.z > 0 ? 24 : 14; p.atkKind = p.z > 0 ? 'kick' : 'punch'; p.cd = p.atk + 4; p.hit = false;
  }
  keys.P_p = keys.J_p = false;
  if (p.cd > 0) p.cd--;
  if (p.atk > 0) p.atk--;
  const reach = p.atkKind === 'kick' ? 64 : 50, dmg = p.atkKind === 'kick' ? 2 : 1;
  const active = p.atk > 0 && !p.hit && p.atk < (p.atkKind === 'kick' ? 20 : 10);

  // waves
  if (!S.boss) {
    const w = WAVES[S.wave];
    if (w) {
      if (S.spawned < w.n && S.foes.length < 3 && S.t % 50 === 0) { spawnFoe(); S.spawned++; }
      if (S.spawned >= w.n && S.foes.length === 0) {
        S.wave++; S.spawned = 0;
        if (S.wave < WAVES.length) say('WAVE ' + (S.wave + 1), 100); else startBoss();
        p.hp = Math.min(100, p.hp + 25);
      }
    }
  }

  for (const f of S.foes) {
    if (f.hurt > 0) { f.hurt--; f.x += f.kx || 0; continue; }
    const dx = p.x - f.x, dy = p.y - f.y;
    f.face = dx < 0 ? -1 : 1;
    if (f.atk > 0) {
      f.atk--;
      if (f.atk === 10 && Math.abs(dx) < 54 && Math.abs(dy) < 18 && p.z < 12) dmgPlayer(8, f.face);
    } else {
      if (Math.abs(dx) > 40) f.x += Math.sign(dx) * f.spd;
      if (Math.abs(dy) > 6) f.y += Math.sign(dy) * f.spd * .6;
      f.cd--;
      if (f.cd <= 0 && Math.abs(dx) < 50 && Math.abs(dy) < 16) { f.atk = 24; f.cd = 70 + Math.random() * 40; }
    }
    if (active && Math.abs(p.x + p.face * reach / 2 - f.x) < reach / 2 + 14 && Math.abs(p.y - f.y) < 22) {
      f.hp -= dmg; f.hurt = 14; f.kx = p.face * 3; f.atk = 0; p.hit = true; S.score += 10; S.shake = 4;
    }
  }
  S.foes = S.foes.filter(f => { if (f.hp <= 0) { S.score += 100; return false; } return true; });

  if (S.boss) updateBoss(active, reach, dmg);

  if (p.hp <= 0) end();
}

// The boss never loses. Whatever you do, the numbers are rigged by design: damage is
// tiny, healing is instant, and his attack always lands.
const BOSS_LINES = ['...', 'oh.', 'hm.', 'that tickled.', 'no.', 'sorry.', 'mm.', 'I did say.'];
function updateBoss(active, reach, dmg) {
  const b = S.boss, p = S.p;
  b.st++;
  if (b.state === 'enter') { if (b.st > 120) { b.state = 'idle'; b.st = 0; } return; }
  b.face = p.x < b.x ? -1 : 1;
  // heal: any damage dealt is repaid within a moment
  if (b.hp < b.max) b.hp = Math.min(b.max, b.hp + 4);
  if (b.hurt > 0) b.hurt--;
  if (active && Math.abs(p.x + p.face * reach / 2 - b.x) < reach / 2 + 24 && Math.abs(p.y - b.y) < 30 && b.state !== 'gone') {
    b.hp -= dmg; b.hurt = 10; p.hit = true; S.bossHits++; S.shake = 3;
    if (S.bossHits % 3 === 1) b.line = BOSS_LINES[(S.bossHits / 3 | 0) % BOSS_LINES.length], b.lineT = 70;
  }
  if (b.lineT > 0) b.lineT--;
  if (b.state === 'idle') {
    // ambles toward you at a leisurely pace
    b.x += Math.sign(p.x - b.x) * .5; b.y += Math.sign(p.y - b.y) * .3;
    if (b.st > 90) { b.state = Math.random() < .5 ? 'vanish' : 'slump'; b.st = 0; }
  } else if (b.state === 'vanish') {
    // leaves, and is already standing right behind you
    if (b.st === 1) b.line = 'hello.', b.lineT = 50;
    if (b.st === 30) { b.x = p.x - p.face * 46; b.y = p.y; b.face = p.face; }
    if (b.st === 50) { b.state = 'slap'; b.st = 0; }
  } else if (b.state === 'slump') {
    // a very slow, very large sigh; the shadow arrives before the hound
    if (b.st === 40) { b.x = p.x; b.y = p.y; }
    if (b.st === 60) { dmgPlayer(14, b.face); S.shake = 12; b.state = 'idle'; b.st = 0; }
  } else if (b.state === 'slap') {
    if (b.st === 8) { dmgPlayer(14, -p.face); b.line = 'sorry.'; b.lineT = 40; }
    if (b.st > 25) { b.state = 'idle'; b.st = 0; }
  }
  S.score += 0;
}

function end() {
  S.running = false;
  attempts++; localStorage.setItem(ATT_KEY, attempts);
  best = Math.max(best, S.score);
  const reachedBoss = !!S.boss;
  $('overTitle').textContent = reachedBoss ? 'Mr. Slumpjowl wins' : 'knocked out in wave ' + (S.wave + 1);
  $('overText').textContent = reachedBoss
    ? 'You landed ' + S.bossHits + ' hit' + (S.bossHits === 1 ? '' : 's') + ' on the final boss. His health bar was full the whole time. Score ' + S.score + '. Attempts: ' + attempts + '.'
    : 'Score ' + S.score + '. The boss is waiting. Attempts: ' + attempts + '.';
  const txt = reachedBoss
    ? 'I reached the final boss of jowlbrawl and hit Mr. Slumpjowl ' + S.bossHits + ' times. He did not notice. Attempt #' + attempts + '.'
    : 'I got to wave ' + (S.wave + 1) + ' of jowlbrawl with ' + S.score + ' points. The final boss cannot be beaten.';
  $('share').href = 'https://bsky.app/intent/compose?text=' + encodeURIComponent(txt + '\nhttps://jowlbrawl.bisks.net/');
  $('over').hidden = false;
}

// --- drawing
function shadow(x, y, r) { g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x, y + 4, r, r / 3, 0, 0, 7); g.fill(); }
function fighter(x, y, z, face, col, opts = {}) {
  shadow(x, y, 20);
  g.save(); g.translate(x, y - z); g.scale(face, 1);
  if (opts.flash) g.globalAlpha = .5;
  g.fillStyle = col; g.fillRect(-12, -52, 24, 34);              // torso
  g.fillStyle = '#2c3350'; g.fillRect(-12, -20, 10, 20); g.fillRect(2, -20, 10, 20); // legs
  g.fillStyle = '#f0c8a0'; g.beginPath(); g.arc(0, -64, 12, 0, 7); g.fill();         // head
  g.fillStyle = '#111'; g.fillRect(4, -67, 3, 3);
  g.fillStyle = opts.hair || '#3a2a20'; g.fillRect(-12, -78, 24, 7);
  // arm
  g.fillStyle = '#f0c8a0';
  if (opts.atk) { const k = opts.kick; if (k) { g.fillRect(8, -20, 44, 8); } else g.fillRect(10, -46, 38, 8); }
  else g.fillRect(8, -42, 8, 18);
  g.restore();
}
function drawBoss(b) {
  const t = S.t;
  let x = b.x, y = b.y, a = 1;
  if (b.state === 'enter') { x = b.x + Math.max(0, 120 - b.st) * 5; }
  if (b.state === 'vanish' && b.st > 0 && b.st < 30) a = 1 - b.st / 30;
  if (b.state === 'vanish' && b.st >= 30) a = (b.st - 30) / 20;
  if (b.state === 'slump' && b.st > 10 && b.st < 40) { // shadow telegraph where he'll appear
    g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.ellipse(S.p.x, S.p.y + 4, 46, 14, 0, 0, 7); g.fill(); a = 0;
  }
  g.save(); g.globalAlpha = a; g.translate(x, y); g.scale(b.face === 0 ? 1 : -b.face, 1);
  shadow(0, 0, 44);
  const bob = Math.sin(t / 25) * 2;
  g.translate(0, bob);
  // body: slumped, slate coat
  g.fillStyle = '#6f7fa8'; g.beginPath(); g.ellipse(0, -52, 40, 50, 0, 0, 7); g.fill();
  g.fillStyle = '#4a5a8a'; g.fillRect(-34, -30, 68, 30);
  // belly patch
  g.fillStyle = '#c5d0e8'; g.beginPath(); g.ellipse(6, -42, 22, 30, 0, 0, 7); g.fill();
  // arms hanging
  g.fillStyle = '#5b6d99'; g.fillRect(-46, -70, 14, 50); g.fillRect(32, -70, 14, 50);
  // head, long face
  g.fillStyle = '#a9bbdb'; g.beginPath(); g.ellipse(0, -112, 30, 38, 0, 0, 7); g.fill();
  // jowls
  g.fillStyle = '#9aaed2'; g.beginPath(); g.ellipse(-16, -92, 16, 14, 0, 0, 7); g.ellipse(16, -92, 16, 14, 0, 0, 7); g.fill();
  // ears
  g.fillStyle = '#34427a'; g.beginPath(); g.ellipse(-34, -108, 10, 32, .1, 0, 7); g.ellipse(34, -108, 10, 32, -.1, 0, 7); g.fill();
  // nose
  g.fillStyle = '#1a1a24'; g.beginPath(); g.ellipse(0, -102, 9, 6, 0, 0, 7); g.fill();
  // eyes: heavy-lidded, blinks slowly
  const blink = (t % 200) < 8;
  g.fillStyle = '#fff'; g.fillRect(-18, -124, 14, blink ? 2 : 10); g.fillRect(4, -124, 14, blink ? 2 : 10);
  g.fillStyle = '#111'; if (!blink) { g.fillRect(-11, -121, 4, 6); g.fillRect(11, -121, 4, 6); }
  g.fillStyle = '#4a5a8a'; g.fillRect(-20, -128, 18, 5); g.fillRect(2, -128, 18, 5); // droopy lids
  // mouth: a flat line
  g.strokeStyle = '#1a1a24'; g.lineWidth = 2; g.beginPath(); g.moveTo(-10, -90); g.lineTo(10, -90); g.stroke();
  g.restore();
  if (b.lineT > 0 && b.line) { g.fillStyle = '#fff'; g.font = '14px monospace'; g.textAlign = 'center'; g.fillText('"' + b.line + '"', x, y - 170); }
}

function draw() {
  g.save();
  if (S.shake > 0) g.translate((Math.random() - .5) * S.shake, (Math.random() - .5) * S.shake);
  // street
  g.fillStyle = '#222c4a'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#2f3a62'; g.fillRect(0, 60, W, 160);
  g.fillStyle = '#ffe9a0';
  for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) if ((i * 7 + j * 3) % 4) g.fillRect(30 + i * 100, 80 + j * 60, 36, 30);
  g.fillStyle = '#3d3d4d'; g.fillRect(0, 230, W, 170);
  g.fillStyle = '#4b4b5e'; g.fillRect(0, 230, W, 8);
  g.fillStyle = '#5a5a70'; for (let i = 0; i < 6; i++) g.fillRect(i * 150 + 20, 320, 70, 4);

  const draws = [];
  for (const f of S.foes) draws.push({ y: f.y, fn: () => fighter(f.x, f.y, 0, f.face, `hsl(${f.hue},55%,45%)`, { atk: f.atk > 0 && f.atk < 16, flash: f.hurt > 0 && f.hurt % 4 < 2, hair: '#222' }) });
  const p = S.p;
  draws.push({ y: p.y, fn: () => fighter(p.x, p.y, p.z, p.face, '#f2b84b', { atk: p.atk > 0 && p.atk < (p.atkKind === 'kick' ? 20 : 10), kick: p.atkKind === 'kick', flash: p.hurt > 0 && p.hurt % 4 < 2, hair: '#7a3b1a' }) });
  if (S.boss) draws.push({ y: S.boss.y, fn: () => drawBoss(S.boss) });
  draws.sort((a, b) => a.y - b.y).forEach(d => d.fn());
  g.restore();

  // HUD
  g.textAlign = 'left'; g.font = 'bold 14px monospace';
  g.fillStyle = '#000a'; g.fillRect(10, 10, 160, 14);
  g.fillStyle = '#e8503c'; g.fillRect(10, 10, 160 * Math.max(0, p.hp) / 100, 14);
  g.strokeStyle = '#fff'; g.strokeRect(10, 10, 160, 14);
  g.fillStyle = '#fff'; g.fillText('P1  ' + S.score, 10, 42);
  g.fillText('best ' + best, 10, 58);
  if (S.boss) {
    // the displayed bar shows the real state: it is always full
    g.fillStyle = '#000a'; g.fillRect(W - 270, 10, 260, 14);
    g.fillStyle = '#7f94c8'; g.fillRect(W - 270, 10, 260 * Math.max(0, S.boss.hp) / S.boss.max, 14);
    g.strokeStyle = '#fff'; g.strokeRect(W - 270, 10, 260, 14);
    g.textAlign = 'right'; g.fillStyle = '#fff'; g.fillText('MR. SLUMPJOWL', W - 10, 42);
  } else {
    g.textAlign = 'right'; g.fillStyle = '#fff'; g.fillText('wave ' + (S.wave + 1) + '/3', W - 10, 24);
  }
  if (S.msgT > 0) { g.textAlign = 'center'; g.font = 'bold 28px monospace'; g.fillStyle = '#f2b84b'; g.fillText(S.msg, W / 2, 130); }
}

let last = 0, acc = 0;
function loop(ts) {
  if (S.running) { acc += Math.min(100, ts - last); while (acc >= 16.67) { update(); acc -= 16.67; } }
  last = ts; draw(); requestAnimationFrame(loop);
}
function begin() { reset(); S.running = true; $('title').hidden = true; $('over').hidden = true; say('WAVE 1', 100); }
$('start').addEventListener('click', begin);
$('again').addEventListener('click', begin);
requestAnimationFrame(loop);
})();
