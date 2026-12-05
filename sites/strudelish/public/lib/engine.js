// strudelish engine: a small mini-notation parser + cycle-based pattern renderer.
// Plain ESM with no DOM and no Node APIs, so the same file runs in the page
// (public/app.js) and in the MCP Worker (src/index.ts imports it directly).
//
// Time is in "cycles". render(node, n) returns the events that START in cycle n,
// as {s, d, v}: s = start within the cycle [0,1), d = duration in cycles, v = atom.

export const DRUMS = ['bd', 'sn', 'hh', 'oh', 'cp', 'rim', 'tom', 'cb'];
export const SOUNDS = ['drums', 'sine', 'saw', 'square', 'tri', 'pluck', 'bell'];

// Input-size bounds. These are request-safety numbers for the anonymous MCP
// endpoint (a Worker expands every `*` into events on each call), not musical
// ones: 128 subdivisions per cycle is already far beyond audible onsets.
export const MAX_CODE = 4000;
export const MAX_TRACKS = 16;
export const MAX_FAST = 128;
// Longest loop we will render or draw, in cycles. This is an audio-buffer
// memory / render-time bound: 16 cycles at the default 30 cpm is 32 s of audio.
export const MAX_LOOP = 16;

const mod = (n, m) => ((n % m) + m) % m;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const lcm = (a, b) => (a / gcd(a, b)) * b;

// Deterministic hash in [0,1) for the `?` operator, so a pattern sounds the
// same every time it is rendered (browser and MCP agree).
function rnd(a, b) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const REST = { t: 'rest' };

// k hits spread over n steps. (i*k)%n < k is the Bresenham-style even spread;
// (3,8) gives x..x..x. (the tresillo). `rot` rotates left.
export function euclid(k, n, rot = 0) {
  const bits = [];
  for (let i = 0; i < n; i++) bits.push((i * k) % n < k ? 1 : 0);
  const r = mod(rot, n || 1);
  return bits.slice(r).concat(bits.slice(0, r));
}

class Parser {
  constructor(src) { this.s = src; this.i = 0; }
  err(msg) { throw new Error(`${msg} (col ${this.i + 1} of "${this.s}")`); }
  ws() { while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++; }
  peek() { return this.s[this.i]; }
  expect(c) { if (this.peek() !== c) this.err(`expected "${c}"`); this.i++; }
  num(float) {
    const m = (float ? /^\d+(\.\d+)?/ : /^\d+/).exec(this.s.slice(this.i));
    if (!m) this.err('expected a number');
    this.i += m[0].length;
    return float ? parseFloat(m[0]) : parseInt(m[0], 10);
  }
  stack(close) {
    const layers = [this.seq(close)];
    while (this.peek() === ',') { this.i++; layers.push(this.seq(close)); }
    return layers.length === 1 ? layers[0] : { t: 'stack', layers };
  }
  seq(close) {
    const steps = [];
    for (;;) {
      this.ws();
      const c = this.peek();
      if (c === undefined || c === close || c === ',') break;
      if (c === '_') { // elongate the previous step by one slot
        if (!steps.length) this.err('"_" needs a step before it');
        steps[steps.length - 1].w += 1; this.i++; continue;
      }
      const { node, w, rep } = this.term();
      for (let r = 0; r < rep; r++) steps.push({ node, w });
    }
    return { t: 'seq', steps };
  }
  term() {
    let node;
    const c = this.peek();
    if (c === '[') { this.i++; node = this.stack(']'); this.expect(']'); }
    else if (c === '<') {
      this.i++;
      const inner = this.seq('>');
      this.expect('>');
      const children = inner.steps.map((s) => s.node);
      if (!children.length) this.err('empty <>');
      node = { t: 'alt', children };
    } else {
      const m = /^[A-Za-z0-9#~'-]+/.exec(this.s.slice(this.i));
      if (!m) this.err(`unexpected "${c}"`);
      this.i += m[0].length;
      node = m[0] === '~' ? REST : { t: 'atom', v: m[0] };
    }
    let w = 1, rep = 1;
    for (;;) {
      const p = this.peek();
      if (p === '*') {
        this.i++; const k = this.num(false);
        if (k < 1 || k > MAX_FAST) this.err(`*${k} out of range 1..${MAX_FAST}`);
        node = { t: 'fast', k, node };
      } else if (p === '/') {
        this.i++; const k = this.num(false);
        if (k < 1 || k > MAX_FAST) this.err(`/${k} out of range 1..${MAX_FAST}`);
        node = { t: 'slow', k, node };
      } else if (p === '!') {
        this.i++;
        rep = /\d/.test(this.peek() || '') ? this.num(false) : rep + 1;
        if (rep > MAX_FAST) this.err('too many repeats');
      } else if (p === '@') { this.i++; w = this.num(true); if (w <= 0) this.err('weight must be > 0'); }
      else if (p === '?') { this.i++; node = { t: 'degrade', node }; }
      else if (p === '(') {
        this.i++;
        const k = this.num(false); this.expect(',');
        const n = this.num(false);
        let r = 0;
        if (this.peek() === ',') { this.i++; r = this.num(false); }
        this.expect(')');
        if (n < 1 || n > MAX_FAST) this.err(`euclid steps out of range 1..${MAX_FAST}`);
        node = { t: 'seq', steps: euclid(k, n, r).map((b) => ({ node: b ? node : REST, w: 1 })) };
      } else break;
    }
    return { node, w, rep };
  }
}

export function parseMini(src) {
  const p = new Parser(src);
  const node = p.stack(undefined);
  p.ws();
  if (p.i < src.length) p.err(`unexpected "${src[p.i]}"`);
  return node;
}

export function render(node, n) {
  switch (node.t) {
    case 'atom': return [{ s: 0, d: 1, v: node.v }];
    case 'rest': return [];
    case 'seq': {
      const total = node.steps.reduce((a, s) => a + s.w, 0);
      if (!total) return [];
      const out = [];
      let pos = 0;
      for (const st of node.steps) {
        const a = pos / total, span = st.w / total;
        for (const e of render(st.node, n)) out.push({ s: a + e.s * span, d: e.d * span, v: e.v });
        pos += st.w;
      }
      return out;
    }
    case 'stack': return node.layers.flatMap((l) => render(l, n));
    case 'alt': return render(node.children[mod(n, node.children.length)], Math.floor(n / node.children.length));
    case 'fast': {
      const out = [];
      for (let i = 0; i < node.k; i++) {
        for (const e of render(node.node, n * node.k + i)) out.push({ s: (i + e.s) / node.k, d: e.d / node.k, v: e.v });
      }
      return out;
    }
    case 'slow': {
      const m = Math.floor(n / node.k), lo = (n - m * node.k) / node.k, hi = lo + 1 / node.k;
      return render(node.node, m)
        .filter((e) => e.s >= lo - 1e-9 && e.s < hi - 1e-9)
        .map((e) => ({ s: (e.s - lo) * node.k, d: e.d * node.k, v: e.v }));
    }
    case 'degrade':
      return render(node.node, n).filter((e) => rnd(n, Math.round(e.s * 4096)) >= 0.5);
  }
  return [];
}

// Number of cycles after which the pattern repeats exactly.
export function period(node) {
  switch (node.t) {
    case 'seq': return node.steps.reduce((a, s) => lcm(a, period(s.node)), 1);
    case 'stack': return node.layers.reduce((a, l) => lcm(a, period(l)), 1);
    case 'alt': return node.children.length * node.children.reduce((a, c) => lcm(a, period(c)), 1);
    case 'fast': { const p = period(node.node); return p / gcd(p, node.k); }
    case 'slow': return period(node.node) * node.k;
    case 'degrade': return period(node.node);
  }
  return 1;
}

export function noteToMidi(tok) {
  if (/^-?\d+$/.test(tok)) return parseInt(tok, 10);
  const m = /^([a-g])([#b]?)(-?\d)?$/i.exec(tok);
  if (!m) return null;
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const oct = m[3] === undefined ? 3 : parseInt(m[3], 10);
  return 12 * (oct + 1) + base + acc;
}
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const midiName = (m) => NAMES[mod(m, 12)] + (Math.floor(m / 12) - 1);

function atoms(node, out = []) {
  if (node.t === 'atom') out.push(node.v);
  else if (node.steps) node.steps.forEach((s) => atoms(s.node, out));
  else if (node.layers) node.layers.forEach((l) => atoms(l, out));
  else if (node.children) node.children.forEach((c) => atoms(c, out));
  else if (node.node) atoms(node.node, out);
  return out;
}

const MODS = { gain: [0, 1.5], fast: [1, MAX_FAST], slow: [1, MAX_FAST], oct: [-4, 4] };

// Program text -> { cpm, tracks, loop, errors, warnings }.
//   cpm=30
//   name[sound]: <mini-notation> ; gain=.5 fast=2 oct=-1
export function parseProgram(code) {
  const errors = [], warnings = [];
  let cpm = 30;
  const tracks = [];
  const changes = [];
  if (typeof code !== 'string' || !code.trim()) return { cpm, tracks, loop: 1, errors: ['empty program'], warnings };
  if (code.length > MAX_CODE) return { cpm, tracks, loop: 1, errors: [`program is ${code.length} chars; max ${MAX_CODE}`], warnings };
  code.split('\n').forEach((raw, li) => {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) return;
    const at = `line ${li + 1}`;
    let m = /^cpm(?:\s*@\s*(\d+(?:\.\d+)?)(?:\s*\.\.\s*(\d+(?:\.\d+)?))?)?\s*=\s*(\d+(?:\.\d+)?)$/i.exec(line);
    if (m) {
      const v = parseFloat(m[3]);
      if (v < 1 || v > 400) errors.push(`${at}: cpm must be 1..400`);
      if (m[1] === undefined) { cpm = v; return; }
      const from = parseFloat(m[1]), to = m[2] === undefined ? undefined : parseFloat(m[2]);
      if (to !== undefined && to <= from) { errors.push(`${at}: ramp end cycle must be after its start`); return; }
      changes.push({ at, from, to, cpm: v });
      return;
    }
    m = /^([A-Za-z_][\w-]*)(?:\[([a-z]+)\])?\s*:\s*(.*)$/.exec(line);
    if (!m) { errors.push(`${at}: expected "name[sound]: pattern" or "cpm=NN" or "cpm@CYCLE=NN"`); return; }
    const [, name, sound = 'sine', rest] = m;
    if (!SOUNDS.includes(sound)) { errors.push(`${at}: unknown sound "${sound}" (use ${SOUNDS.join(', ')})`); return; }
    const [pat, mods = ''] = rest.split(';');
    const opt = { gain: 1, fast: 1, slow: 1, oct: 0 };
    for (const kv of mods.trim().split(/\s+/).filter(Boolean)) {
      const mm = /^(\w+)=(-?\d*\.?\d+)$/.exec(kv);
      if (!mm || !(mm[1] in MODS)) { errors.push(`${at}: bad modifier "${kv}" (gain, fast, slow, oct)`); continue; }
      const v = parseFloat(mm[2]);
      const [lo, hi] = MODS[mm[1]];
      if (v < lo || v > hi || ((mm[1] === 'fast' || mm[1] === 'slow') && !Number.isInteger(v))) {
        errors.push(`${at}: ${mm[1]} must be ${lo}..${hi}${mm[1] === 'fast' || mm[1] === 'slow' ? ' (integer)' : ''}`); continue;
      }
      opt[mm[1]] = v;
    }
    let node;
    try { node = parseMini(pat); } catch (e) { errors.push(`${at}: ${e.message}`); return; }
    for (const a of new Set(atoms(node))) {
      if (sound === 'drums' ? !DRUMS.includes(a) : noteToMidi(a) === null) {
        errors.push(`${at}: "${a}" is not a ${sound === 'drums' ? `drum (${DRUMS.join(' ')})` : 'note (c3, eb4, f#2 or a MIDI number)'}`);
      }
    }
    if (opt.fast > 1) node = { t: 'fast', k: opt.fast, node };
    if (opt.slow > 1) node = { t: 'slow', k: opt.slow, node };
    tracks.push({ name, sound, node, gain: opt.gain, oct: opt.oct });
  });
  if (tracks.length > MAX_TRACKS) errors.push(`${tracks.length} tracks; max ${MAX_TRACKS}`);
  if (!tracks.length && !errors.length) errors.push('no tracks');
  let loop = 1;
  for (const t of tracks) loop = lcm(loop, period(t.node));
  if (loop > MAX_LOOP) { warnings.push(`pattern repeats every ${loop} cycles; only the first ${MAX_LOOP} are rendered`); loop = MAX_LOOP; }
  const tempo = tempoMap(cpm, changes, errors);
  if (loop > 1 || tracks.length) {
    for (const c of changes) if (c.from >= loop) warnings.push(`${c.at}: tempo change at cycle ${c.from} is after the ${loop}-cycle loop, never reached`);
  }
  return { cpm, tempo, tracks, loop, errors, warnings };
}

// Tempo map. `cpm=N` is the tempo at cycle 0. `cpm@C=N` jumps to N cycles-per-minute
// at cycle C; `cpm@C..D=N` glides linearly from the tempo in effect at C to N at D.
// Segments are {c0, c1, a, b}: cpm runs linearly a -> b over cycles c0..c1, and the
// last one runs to Infinity.
function tempoMap(cpm0, changes, errors) {
  const segs = [];
  let cur = cpm0, cursor = 0;
  for (const ch of [...changes].sort((x, y) => x.from - y.from)) {
    if (ch.from < cursor) { errors.push(`${ch.at}: tempo change at cycle ${ch.from} overlaps an earlier ramp (ends at ${cursor})`); continue; }
    if (ch.from > cursor) segs.push({ c0: cursor, c1: ch.from, a: cur, b: cur });
    if (ch.to === undefined) { cursor = ch.from; cur = ch.cpm; continue; }
    segs.push({ c0: ch.from, c1: ch.to, a: cur, b: ch.cpm });
    cursor = ch.to; cur = ch.cpm;
  }
  segs.push({ c0: cursor, c1: Infinity, a: cur, b: cur });
  return segs;
}

const segSec = (g, L) => (Math.abs(g.b - g.a) < 1e-9 ? (60 * L) / g.a : (60 * L / (g.b - g.a)) * Math.log(g.b / g.a));

// Seconds from the start of the loop to cycle position c.
export function cycleToSec(prog, c) {
  let t = 0;
  for (const g of prog.tempo) {
    if (c <= g.c0) break;
    if (c <= g.c1) { // partway through this segment: the tempo has only reached cpm(c)
      const x = c - g.c0;
      return t + segSec({ a: g.a, b: g.a + ((g.b - g.a) * x) / (g.c1 - g.c0) }, x);
    }
    t += segSec(g, g.c1 - g.c0);
  }
  return t;
}

// Inverse of cycleToSec: the cycle position playing at second t.
export function secToCycle(prog, t) {
  for (const g of prog.tempo) {
    const L = g.c1 - g.c0;
    const span = L === Infinity ? Infinity : segSec(g, L);
    if (t >= span) { t -= span; continue; }
    if (Math.abs(g.b - g.a) < 1e-9) return g.c0 + (t * g.a) / 60;
    const cpm = g.a * Math.exp((t * (g.b - g.a)) / (60 * L));
    return g.c0 + (L * (cpm - g.a)) / (g.b - g.a);
  }
  return 0;
}

// Most whole cycles (up to `max`) that fit in `sec` seconds, at least 1.
export function cyclesWithin(prog, sec, max) {
  let n = 1;
  while (n < max && cycleToSec(prog, n + 1) <= sec) n++;
  return n;
}

// Human-readable tempo summary, e.g. "14 cpm, ramps to 36 over cycles 2..16".
export function describeTempo(prog) {
  const bits = [`${prog.tempo[0].a} cpm`];
  for (const g of prog.tempo) {
    if (g.a === g.b && g.c0 === 0) continue;
    if (g.a !== g.b) bits.push(`${g.a > g.b ? 'slows' : 'ramps'} to ${g.b} over cycles ${g.c0}..${g.c1}`);
    else if (g.c1 === Infinity && g.c0 > 0) bits.push(`${g.a} from cycle ${g.c0}`);
  }
  return bits.join(', then ');
}

// Events starting in cycles [from, to) with absolute start times.
export function events(prog, from, to) {
  const out = [];
  prog.tracks.forEach((t, ti) => {
    for (let n = from; n < to; n++) {
      for (const e of render(t.node, n)) {
        const ev = { track: ti, name: t.name, sound: t.sound, start: n + e.s, dur: e.d, v: e.v, gain: t.gain };
        if (t.sound === 'drums') ev.drum = e.v;
        else ev.midi = noteToMidi(e.v) + 12 * t.oct;
        out.push(ev);
      }
    }
  });
  return out.sort((a, b) => a.start - b.start);
}
