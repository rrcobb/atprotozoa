import { parseProgram, events, midiName, DRUMS, cycleToSec, secToCycle, describeTempo } from './lib/engine.js';
import { renderAudio } from './lib/synth.js';

const $ = (id) => document.getElementById(id);
const codeEl = $('code'), msgEl = $('msg'), rollEl = $('roll'), scopeEl = $('scope');

const EXAMPLES = {
  'four on the floor': `cpm=32
drums[drums]: bd*2 [~ sn] bd [sn cp]
hats[drums]: hh*8 ; gain=.5
bass[saw]: <c2 c2 eb2 g1>*2 ; gain=.6
lead[pluck]: c4 [e4 g4] <b3 d4>(3,8)`,
  'euclid garden': `cpm=40
k[drums]: bd(3,8)
s[drums]: sn(2,8,3)
h[drums]: hh(7,8) ; gain=.4
arp[bell]: <c4 e4 g4 b4>*4 ; oct=1 gain=.5
pad[sine]: [c3,g3,e4] [a2,e3,c4] ; slow=2 gain=.7`,
  'slow bells': `cpm=18
bell[bell]: <e4 g4 a4 b4> ~ <d5 b4> ~ a4 ~ ~ ~
low[tri]: <e2 a1 g1 d2> ; gain=.8
tick[drums]: ~ rim ~ ~ ; gain=.4`,
  'hall of the mountain king': `// Grieg, 8 notes a bar, one bar per cycle. Starts hushed and creeps,
// then the cpm ramp pulls the whole band faster, bar by bar.
cpm=12
cpm@1..16=34
lead[pluck]: <[b2 c#3 d3 e3 f#3 d3 f#3 ~] [f3 c3 f3 ~ e3 c#3 e3 ~] [b2 c#3 d3 e3 f#3 d3 f#3 ~] [b3 f#3 d3 f#3 b3 ~ ~ ~]> ; oct=1
low[tri]: <b1!8 e2!4 b1!4> ; gain=.8
tick[drums]: <~!8 [~ rim]*4!8> ; gain=.5
echo[bell]: <~!8 [f#4 ~ d4 ~ f#4 ~ b4 ~]!8> ; gain=.4`,
  'chaos': `cpm=60
d[drums]: bd? sn? hh*4? oh?
n[square]: c3*8? ; gain=.4
p[pluck]: <c4 d4 e4>*4? ; oct=1`,
};
for (const k of Object.keys(EXAMPLES)) $('examples').add(new Option(k, k));
$('examples').add(new Option('examples…', ''), 0);
$('examples').value = '';

const PAL = ['#ffb347', '#7be0ff', '#ff7bb0', '#9dff7b', '#c39bff', '#ffe27b', '#7bffd9', '#ff9b7b'];

let ctx, analyser, src, prog, loopSec, t0, loopStart = 0, playing = false;

const b64u = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const shareUrl = () => `https://strudelish.bisks.net/#c=${b64u(codeEl.value)}`;

function setMsg(text, err) { msgEl.textContent = text; msgEl.className = err ? 'err' : ''; }

// Rows for the roll: one per drum / pitch per track.
function layout(p) {
  const evs = events(p, 0, p.loop);
  const rows = [];
  p.tracks.forEach((t, ti) => {
    const mine = evs.filter((e) => e.track === ti);
    const keys = t.sound === 'drums'
      ? DRUMS.filter((d) => mine.some((e) => e.drum === d))
      : [...new Set(mine.map((e) => e.midi))].sort((a, b) => b - a);
    keys.forEach((k) => rows.push({ ti, key: k, label: `${t.name} ${typeof k === 'string' ? k : midiName(k)}` }));
  });
  return { evs, rows };
}

function evaluate() {
  const p = parseProgram(codeEl.value);
  if (p.errors.length) { setMsg(p.errors.join('\n'), true); return null; }
  const L = layout(p);
  setMsg(`${L.evs.length} events over ${p.loop} cycle${p.loop === 1 ? '' : 's'} · ${cycleToSec(p, p.loop).toFixed(1)} s loop · ${describeTempo(p)}` + (p.warnings.length ? ' · ' + p.warnings.join('; ') : ''));
  prog = p; prog.L = L;
  history.replaceState(null, '', '#c=' + b64u(codeEl.value));
  return p;
}

async function play() {
  const p = evaluate();
  if (!p) return;
  if (!ctx) {
    ctx = new AudioContext();
    analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
    analyser.connect(ctx.destination);
  }
  await ctx.resume();
  const samples = renderAudio(p, p.loop, ctx.sampleRate);
  const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
  buf.copyToChannel(samples, 0);
  loopSec = buf.duration;
  // Keep the loop phase when re-evaluating a running pattern.
  const phase = playing ? ((ctx.currentTime - loopStart) % loopSec + loopSec) % loopSec : 0;
  if (src) { src.onended = null; src.stop(); }
  src = ctx.createBufferSource();
  src.buffer = buf; src.loop = true;
  src.connect(analyser);
  src.start(0, phase);
  loopStart = ctx.currentTime - phase;
  playing = true;
}

function stop() {
  if (src) { src.stop(); src = null; }
  playing = false;
}

function fit(c) {
  const r = c.getBoundingClientRect(), d = devicePixelRatio || 1;
  if (c.width !== Math.round(r.width * d)) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); }
  const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
  return [g, r.width, r.height];
}

function draw() {
  requestAnimationFrame(draw);
  // piano roll
  const [g, W, H] = fit(rollEl);
  g.clearRect(0, 0, W, H);
  if (prog) {
    const { evs, rows } = prog.L, LBL = 96, n = Math.max(1, rows.length), rh = Math.min(26, (H - 4) / n), top = 2;
    const cw = (W - LBL - 4) / prog.loop;
    const pos = playing ? secToCycle(prog, (((ctx.currentTime - loopStart) % loopSec) + loopSec) % loopSec) : -1;
    g.font = '11px ui-monospace,monospace'; g.textBaseline = 'middle';
    rows.forEach((r, i) => {
      const y = top + i * rh;
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.02)' : 'rgba(255,255,255,.05)'; g.fillRect(LBL, y, W - LBL - 4, rh);
      g.fillStyle = PAL[r.ti % PAL.length]; g.fillText(r.label.slice(0, 14), 6, y + rh / 2);
    });
    for (let c = 0; c <= prog.loop; c++) { g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(LBL + c * cw, top, 1, n * rh); }
    const idx = new Map(rows.map((r, i) => [r.ti + ':' + r.key, i]));
    for (const e of evs) {
      const i = idx.get(e.track + ':' + (e.drum ?? e.midi));
      if (i === undefined) continue;
      const x = LBL + e.start * cw, w = Math.max(4, e.dur * (e.drum ? 0.2 : 0.9) * cw - 1);
      const live = pos >= 0 && pos >= e.start && pos < e.start + Math.max(e.dur * 0.9, 0.04);
      g.fillStyle = PAL[e.track % PAL.length]; g.globalAlpha = live ? 1 : 0.7;
      g.fillRect(x, top + i * rh + 2, w, rh - 4);
      if (live) { g.strokeStyle = '#fff'; g.strokeRect(x, top + i * rh + 2, w, rh - 4); }
      g.globalAlpha = 1;
    }
    if (pos >= 0) { g.fillStyle = '#fff'; g.fillRect(LBL + pos * cw, top, 2, n * rh); }
  }
  // scope
  const [s, SW, SH] = fit(scopeEl);
  s.clearRect(0, 0, SW, SH);
  if (analyser && playing) {
    const d = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(d);
    s.strokeStyle = '#7be0ff'; s.beginPath();
    for (let i = 0; i < d.length; i++) { const x = i / d.length * SW, y = SH / 2 - d[i] * SH * 0.45; i ? s.lineTo(x, y) : s.moveTo(x, y); }
    s.stroke();
  }
}

$('play').onclick = play;
$('stop').onclick = stop;
$('examples').onchange = (e) => { if (e.target.value) { codeEl.value = EXAMPLES[e.target.value]; e.target.value = ''; if (playing) play(); else evaluate(); } };
codeEl.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); play(); } });
codeEl.addEventListener('input', () => { const p = parseProgram(codeEl.value); if (p.errors.length) setMsg(p.errors.join('\n'), true); else setMsg('ctrl/cmd+enter to (re)play'); });
$('copy').onclick = async () => { await navigator.clipboard?.writeText(shareUrl()); setMsg('link copied'); };
$('share').onclick = () => {
  const text = `a little pattern I wrote in strudelish — hear it, see it, or hand it to a bot over MCP:\n${shareUrl()}`;
  window.open('https://bsky.app/intent/compose?text=' + encodeURIComponent(text), '_blank', 'noopener');
};

const m = /[#&]c=([\w-]+)/.exec(location.hash);
try { codeEl.value = m ? unb64u(m[1]) : EXAMPLES['four on the floor']; } catch { codeEl.value = EXAMPLES['four on the floor']; }
evaluate();
draw();
