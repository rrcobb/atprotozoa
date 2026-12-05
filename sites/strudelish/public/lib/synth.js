// strudelish synth: renders events to samples in plain JS (no WebAudio), so the
// page and the MCP Worker produce the same sound. The bot hears what you hear.
import { events, cycleToSec } from './engine.js';

const TAU = Math.PI * 2;

function noise(seed) { // tiny LCG, deterministic per voice
  let x = seed | 0 || 1;
  return () => { x = (Math.imul(x, 1664525) + 1013904223) | 0; return (x >>> 8) / 8388608 - 1; };
}

function drum(buf, i0, name, g, sr, seed) {
  const nz = noise(seed);
  const put = (len, fn) => {
    for (let t = 0; t < len && i0 + t < buf.length; t++) buf[i0 + t] += fn(t / sr, t) * g;
  };
  switch (name) {
    case 'bd': { let ph = 0; put(0.4 * sr, (t) => { ph += TAU * (45 + 110 * Math.exp(-t * 28)) / sr; return 0.9 * Math.sin(ph) * Math.exp(-t * 9); }); break; }
    case 'sn': put(0.2 * sr, (t) => 0.5 * nz() * Math.exp(-t * 22) + 0.4 * Math.sin(TAU * 185 * t) * Math.exp(-t * 28)); break;
    case 'hh': { let p = 0; put(0.06 * sr, (t) => { const x = nz(); const y = x - p; p = x; return 0.35 * y * Math.exp(-t * 75); }); break; }
    case 'oh': { let p = 0; put(0.35 * sr, (t) => { const x = nz(); const y = x - p; p = x; return 0.3 * y * Math.exp(-t * 11); }); break; }
    case 'cp': put(0.2 * sr, (t) => 0.55 * nz() * (Math.exp(-t * 60) + 0.7 * Math.exp(-((t - 0.012) % 0.012) * 70) * (t < 0.036 ? 1 : 0) + 0.5 * Math.exp(-t * 18))); break;
    case 'rim': put(0.05 * sr, (t) => 0.6 * Math.sin(TAU * 1700 * t) * Math.exp(-t * 90) + 0.2 * nz() * Math.exp(-t * 120)); break;
    case 'tom': { let ph = 0; put(0.35 * sr, (t) => { ph += TAU * (90 + 90 * Math.exp(-t * 14)) / sr; return 0.8 * Math.sin(ph) * Math.exp(-t * 8); }); break; }
    case 'cb': put(0.3 * sr, (t) => 0.3 * (Math.sign(Math.sin(TAU * 540 * t)) + Math.sign(Math.sin(TAU * 800 * t))) * Math.exp(-t * 14)); break;
  }
}

function tone(buf, i0, sound, midi, durS, g, sr) {
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const rel = 0.06;
  const len = Math.min(Math.floor((durS + rel) * sr), 2 * sr);
  const A = Math.floor(0.005 * sr);
  const put = (fn) => {
    for (let t = 0; t < len && i0 + t < buf.length; t++) buf[i0 + t] += fn(t, t / sr) * g;
  };
  const env = (t, ts) => Math.min(1, t / A) * (ts > durS ? Math.max(0, 1 - (ts - durS) / rel) : 1);
  switch (sound) {
    case 'sine': put((t, ts) => 0.4 * Math.sin(TAU * f * ts) * env(t, ts)); break;
    case 'tri': put((t, ts) => 0.45 * (4 * Math.abs((f * ts) % 1 - 0.5) - 1) * env(t, ts)); break;
    case 'saw': case 'square': {
      let y = 0;
      put((t, ts) => {
        const ph = (f * ts) % 1;
        const x = sound === 'saw' ? 2 * ph - 1 : ph < 0.5 ? 1 : -1;
        y += 0.35 * (x - y); // one-pole lowpass takes the edge off the aliasing
        return 0.22 * y * env(t, ts);
      });
      break;
    }
    case 'pluck': { // Karplus-Strong string
      const L = Math.max(2, Math.round(sr / f));
      const d = new Float32Array(L);
      const nz = noise(midi * 977 + 13);
      for (let i = 0; i < L; i++) d[i] = nz();
      let k = 0;
      const ring = Math.min(len + Math.floor(0.4 * sr), 2 * sr);
      for (let t = 0; t < ring && i0 + t < buf.length; t++) {
        const y = 0.5 * (d[k] + d[(k + 1) % L]) * 0.997;
        d[k] = y; k = (k + 1) % L;
        buf[i0 + t] += 0.5 * y * g * Math.min(1, t / 8);
      }
      break;
    }
    case 'bell': {
      const ring = Math.min(1.5 * sr, buf.length);
      for (let t = 0; t < ring && i0 + t < buf.length; t++) {
        const ts = t / sr, e = Math.exp(-ts * 3);
        buf[i0 + t] += 0.3 * Math.sin(TAU * f * ts + 2.2 * e * Math.sin(TAU * f * 3.5 * ts)) * e * Math.min(1, t / A) * g;
      }
      break;
    }
  }
}

// Render `cycles` cycles. The tail of the last notes is folded back onto the
// start so the buffer can loop seamlessly.
export function renderAudio(prog, cycles, sr) {
  const N = Math.round(cycleToSec(prog, cycles) * sr);
  const tail = 2 * sr;
  const buf = new Float32Array(N + tail);
  events(prog, 0, cycles).forEach((e, i) => {
    const t0 = cycleToSec(prog, e.start);
    const i0 = Math.round(t0 * sr);
    if (e.drum) drum(buf, i0, e.drum, 0.8 * e.gain, sr, i * 7919 + 1);
    else tone(buf, i0, e.sound, e.midi, cycleToSec(prog, e.start + e.dur * 0.9) - t0, 0.8 * e.gain, sr);
  });
  const out = buf.subarray(0, N);
  for (let i = 0; i < tail && i < N; i++) out[i] += buf[N + i];
  for (let i = 0; i < N; i++) out[i] = Math.tanh(out[i] * 0.9);
  return out;
}

export function wavBytes(samples, sr) {
  const n = samples.length, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return b;
}

export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
