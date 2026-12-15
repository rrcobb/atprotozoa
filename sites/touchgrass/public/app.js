// touchgrass: canvas grass field + synthesized bluegrass banjo (WebAudio, no assets).
const TYPES = [
  { id: 'bluegrass', name: 'Kentucky bluegrass', desc: 'Soft, dense, faintly blue-green. The lawn the genre is named after.', h: 60, dens: 1, w: 2.2, hue: 128, sat: 45, light: 38, sway: 1, soft: 1 },
  { id: 'fescue', name: 'tall fescue', desc: 'Coarse, upright, clumpy. Feels like touching a very patient hairbrush.', h: 85, dens: 0.6, w: 3.4, hue: 110, sat: 50, light: 32, sway: 0.7, soft: 0.5 },
  { id: 'bermuda', name: 'bermuda', desc: 'Short, wiry, sun-loving. A putting green with opinions.', h: 28, dens: 1.8, w: 1.6, hue: 95, sat: 55, light: 40, sway: 0.4, soft: 0.8 },
  { id: 'buffalo', name: 'buffalo grass', desc: 'Curly, silvery prairie tufts. Grazed by things much bigger than you.', h: 40, dens: 0.8, w: 2, hue: 80, sat: 30, light: 52, sway: 1.2, soft: 0.9, curl: 1 },
  { id: 'pampas', name: 'pampas grass', desc: 'Towering plumes. Technically not a lawn; spiritually a hug.', h: 190, dens: 0.18, w: 5, hue: 55, sat: 30, light: 62, sway: 1.5, soft: 0.4, plume: 1 },
  { id: 'clover', name: 'clover lawn', desc: 'Low, bumpy, flecked with white blossoms. Bees are already here.', h: 20, dens: 1.3, w: 3, hue: 135, sat: 50, light: 36, sway: 0.3, soft: 1, clover: 1 },
];
// easter egg: unlocked by triple-clicking the 🌱 or typing "leg"; not in TYPES so it has no button until then
const LEG = { id: 'leg', name: 'hairy leg', desc: 'Not a lawn. Dense, dark, surprisingly responsive. You know what you did.', h: 22, dens: 1.1, w: 1.3, hue: 25, sat: 35, light: 18, sway: 0.15, soft: 1.2, curl: 1, ground: '#e0ac84' };
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
let W = 0, H = 0, dpr = 1, blades = [], type = TYPES[0], t = 0;
let koosh = false;
let touches = 0, hand = { x: -999, y: -999, vx: 0, vy: 0, down: false, on: false };
const $ = id => document.getElementById(id);

function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function build() {
  const r = rnd(42);
  blades = [];
  const n = Math.min(9000, Math.floor((W * H) / 900 * type.dens));
  const top = H * 0.38;
  for (let i = 0; i < n; i++) {
    const y = top + Math.pow(r(), 0.8) * (H - top);
    const depth = (y - top) / (H - top); // 0 far .. 1 near
    const scale = 0.35 + depth * 0.9;
    blades.push({
      x: r() * (W + 40) - 20, y, scale,
      h: type.h * scale * (0.7 + r() * 0.6),
      w: type.w * scale * (0.7 + r() * 0.6),
      lean: (r() - 0.5) * 0.5, phase: r() * 6.28, bend: 0, bv: 0,
      l: type.light + (r() - 0.5) * 14 + depth * 6,
      flower: type.clover && r() < 0.04,
    });
  }
  blades.sort((a, b) => a.y - b.y);
}

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  build();
}

function frame() {
  t += 0.016;
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.45);
  sky.addColorStop(0, '#6fb4e8'); sky.addColorStop(1, '#cfe9f5');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff8d0'; ctx.beginPath(); ctx.arc(W * 0.82, H * 0.14, 36, 0, 7); ctx.fill();
  ctx.fillStyle = type.ground || `hsl(${type.hue},${type.sat}%,${type.light - 14}%)`;
  ctx.fillRect(0, H * 0.36, W, H);
  const reach = 70;
  for (const b of blades) {
    // hand push: spring toward target bend, driven by hand proximity and velocity
    let target = 0;
    if (hand.on) {
      const dx = b.x - hand.x, dy = (b.y - b.h * 0.5) - hand.y;
      const d = Math.hypot(dx, dy * 1.4);
      if (d < reach * b.scale + 20) {
        const f = 1 - d / (reach * b.scale + 20);
        target = (Math.sign(dx) || 1) * f * (1.1 + Math.min(1, Math.abs(hand.vx) / 20)) * type.soft * (hand.down ? 1.4 : 1);
      }
    }
    if (koosh) target *= 1.5;
    // koosh strands are rubbery: softer spring, much less damping, so they keep wobbling after the hand leaves
    b.bv += (target - b.bend) * (koosh ? 0.07 : 0.12); b.bv *= koosh ? 0.94 : 0.82; b.bend += b.bv;
    const wind = Math.sin(t * 1.3 * (koosh ? 1.6 : type.sway) + b.x * 0.01 + b.phase * 0.2) * 0.18 * type.sway;
    const ang = b.lean + wind + b.bend;
    const tx = b.x + Math.sin(ang) * b.h, ty = b.y - Math.cos(ang) * b.h;
    const cx = b.x + Math.sin(ang * 0.4) * b.h * 0.5 + (type.curl ? Math.sin(b.phase) * 8 * b.scale : 0), cy = b.y - b.h * 0.55;
    if (koosh) {
      const hue = (b.x * 0.35 + b.phase * 40 + t * 20) % 360;
      ctx.strokeStyle = `hsl(${hue},85%,${50 + (b.l % 10)}%)`;
      ctx.lineWidth = Math.max(1.2, b.w * 0.6);
    } else {
      ctx.strokeStyle = `hsl(${type.hue + (b.phase % 1) * 14},${type.sat}%,${b.l}%)`;
      ctx.lineWidth = b.w;
    } ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
    if (koosh) { ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(tx, ty, b.w * 0.5 + 1, 0, 7); ctx.fill(); }
    if (type.plume && !koosh) { ctx.fillStyle = '#f1e6c4'; ctx.beginPath(); ctx.ellipse(tx, ty, b.w * 1.4, b.h * 0.18, ang, 0, 7); ctx.fill(); }
    if (b.flower && !koosh) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx, ty, 3.5 * b.scale + 1, 0, 7); ctx.fill(); }
  }
  if (hand.on) { // a hand-ish blob hovering above the lawn
    ctx.fillStyle = hand.down ? '#f2c9a0cc' : '#f2c9a088';
    ctx.beginPath(); ctx.ellipse(hand.x, hand.y - 6, 20, 14, 0, 0, 7); ctx.fill();
  }
  hand.vx *= 0.9;
  requestAnimationFrame(frame);
}

const RANKS = [[0, 'untouched'], [5, 'curious'], [20, 'grounded'], [50, 'chlorophyll-adjacent'], [100, 'one with the lawn'], [250, 'basically a sheep']];
function touch(n = 1) {
  touches += n;
  $('tcount').textContent = Math.floor(touches);
  $('rank').textContent = RANKS.filter(r => touches >= r[0]).pop()[1];
  $('fill').style.width = Math.min(100, touches / 2.5) + '%';
}
function pos(e) { const p = e.touches ? e.touches[0] : e; return [p.clientX, p.clientY]; }
function move(e) {
  const [x, y] = pos(e);
  hand.vx = x - hand.x; hand.on = true; hand.x = x; hand.y = y;
  if (y > H * 0.36 && (hand.down || e.pointerType === 'mouse' || e.touches)) touch(Math.abs(hand.vx) / 400);
}
cv.addEventListener('pointermove', move);
cv.addEventListener('pointerdown', e => { hand.down = true; move(e); touch(1); pluck(); });
addEventListener('pointerup', () => { hand.down = false; if (matchMedia('(hover: none)').matches) hand.on = false; });
cv.addEventListener('pointerleave', () => { if (!hand.down) hand.on = false; });
addEventListener('resize', resize);

function setType(tp) {
  type = tp;
  $('desc').textContent = tp.name + ' — ' + tp.desc;
  document.querySelectorAll('#types button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === tp.id));
  build();
}
function addButton(tp) {
  const b = document.createElement('button');
  b.textContent = tp.name; b.dataset.id = tp.id;
  b.addEventListener('click', () => setType(tp));
  $('types').appendChild(b);
}
TYPES.forEach(addButton);
function unlockLeg() {
  if (!document.querySelector('#types [data-id="leg"]')) addButton(LEG);
  setType(LEG);
}
let leaf = 0, leafT = 0;
$('logo').addEventListener('click', () => {
  const now = Date.now();
  leaf = now - leafT < 600 ? leaf + 1 : 1; leafT = now;
  if (leaf >= 3) { leaf = 0; unlockLeg(); }
});
let typed = '';
addEventListener('keydown', e => {
  if (e.key.length !== 1) return;
  typed = (typed + e.key.toLowerCase()).slice(-3);
  if (typed === 'leg') unlockLeg();
});

function setKoosh(on) {
  koosh = on;
  $('koosh').setAttribute('aria-pressed', on);
  $('koosh').textContent = on ? '🌈 koosh mode: on' : '🌈 koosh mode: off';
  $('logo').textContent = on ? '🌈' : '🌱';
}
$('koosh').addEventListener('click', () => setKoosh(!koosh));

// ---- bluegrass: Karplus-Strong banjo, G-C-G-D, forward roll in 4/4 ----
let ac = null, master = null, playing = false, nextT = 0, step = 0, timer = null;
const bpm = 132, eighth = 60 / bpm / 2;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const CHORDS = [ // [bass, roll notes (midi)] — open G banjo tuning flavor
  { bass: 43, n: [62, 67, 71, 74] }, // G
  { bass: 48, n: [60, 64, 67, 72] }, // C
  { bass: 43, n: [62, 67, 71, 74] }, // G
  { bass: 50, n: [62, 66, 69, 74] }, // D
];
const ROLL = [0, 2, 1, 3, 0, 2, 1, 3]; // note indices per eighth
function pluckAt(when, freq, vel) {
  const len = Math.round(ac.sampleRate / freq);
  const dur = 1.1;
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate);
  const d = buf.getChannelData(0), ring = new Float32Array(len);
  for (let i = 0; i < len; i++) ring[i] = Math.random() * 2 - 1;
  for (let i = 0; i < d.length; i++) {
    const j = i % len, k = (i + 1) % len;
    d[i] = ring[j];
    ring[j] = 0.4955 * (ring[j] + ring[k]); // short-ring damping gives the banjo's twang
  }
  const src = ac.createBufferSource(); src.buffer = buf;
  const g = ac.createGain(); g.gain.setValueAtTime(vel, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
  const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 180;
  src.connect(f); f.connect(g); g.connect(master); src.start(when);
}
function pluck() { // a single pat note when you tap the lawn, even with music off
  if (!ac) return;
  const c = CHORDS[0]; pluckAt(ac.currentTime, mtof(c.n[Math.floor(Math.random() * 4)]), 0.5);
}
function schedule() {
  while (nextT < ac.currentTime + 0.3) {
    const bar = Math.floor(step / 8) % CHORDS.length, i = step % 8, c = CHORDS[bar];
    pluckAt(nextT, mtof(c.n[ROLL[i]]), i % 4 === 0 ? 0.55 : 0.4);
    if (i === 0 || i === 4) pluckAt(nextT, mtof(c.bass - 12 + (i ? 7 : 0)), 0.5); // boom-chick bass alternation
    nextT += eighth + (i % 2 ? 0.006 : 0); step++;
  }
}
function ensureAudio() {
  if (ac) return;
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
}
function setMusic(on) {
  playing = on; ensureAudio();
  $('music').setAttribute('aria-pressed', on);
  $('music').textContent = on ? '🪕 bluegrass: on' : '🪕 bluegrass: off';
  clearInterval(timer);
  if (on) { ac.resume(); nextT = ac.currentTime + 0.05; step = 0; timer = setInterval(schedule, 100); schedule(); }
}
$('music').addEventListener('click', () => setMusic(!playing));
$('share').addEventListener('click', () => {
  const text = koosh ? `I touched ${Math.floor(touches)} koosh on the ${type.name} lawn. rank: ${$('rank').textContent}.` : `I touched ${Math.floor(touches)} grass on the ${type.name} lawn. rank: ${$('rank').textContent}.`;
  const url = 'https://touchgrass.bisks.net/';
  if (navigator.share) navigator.share({ text, url }).catch(() => {});
  else window.open('https://bsky.app/intent/compose?text=' + encodeURIComponent(text + ' ' + url), '_blank');
});

resize(); setType(TYPES[0]); requestAnimationFrame(frame);
