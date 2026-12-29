// Modal synthesis for brick impacts. A struck brick is a handful of damped
// sinusoids (its vibration modes) excited by a short noise transient, plus a
// low, quickly damped "hollow body" resonance. Pitch falls with brick length,
// loudness follows impact speed.

// Mode frequency ratios and relative gains per material. ABS uses free-plate
// style ratios, metal a free-bar series, wood is dull and nearly harmonic.
const MATERIALS = {
  abs:   { f: 1.0,  decay: 0.045, ratios: [1, 1.59, 2.14, 2.65, 3.6, 5.1], gains: [1, .7, .5, .35, .2, .1] },
  wood:  { f: 0.32, decay: 0.03,  ratios: [1, 2.2, 3.7, 5.3],              gains: [1, .5, .25, .1] },
  metal: { f: 0.8,  decay: 0.5,   ratios: [1, 2.76, 5.4, 8.93, 13.3],      gains: [1, .7, .5, .35, .2] },
  glass: { f: 1.1,  decay: 0.25,  ratios: [1, 2.32, 4.25, 6.63],           gains: [1, .6, .4, .2] },
};

// Base pitch (Hz) by stud count: longer bricks ring lower.
export function brickPitch(studs) { return 4600 / Math.pow(studs, 0.42); }

export class BrickSynth {
  constructor() { this.ctx = null; this.volume = 0.7; this.hollow = 0.5; this.material = "abs"; this.active = 0; }

  start() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp); comp.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.1);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    return true;
  }

  // One brick ringing. amp 0..1.
  ring(studs, amp, when = 0) {
    const ctx = this.ctx; if (!ctx || amp < 0.005 || this.active > 24) return;
    const m = MATERIALS[this.material];
    const t0 = ctx.currentTime + when;
    const base = brickPitch(studs) * m.f * (1 + (Math.random() - .5) * 0.03);
    const out = ctx.createGain();
    out.gain.value = amp * this.volume * 0.35;
    out.connect(this.master);
    let end = t0;
    m.ratios.forEach((r, i) => {
      const f = base * r; if (f > 18000) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      // Higher modes die faster; heavier (longer) bricks ring a bit longer.
      const t60 = m.decay * (1 + Math.log2(studs) * 0.15) / (1 + i * 0.6);
      const a = m.gains[i];
      g.gain.setValueAtTime(a, t0);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + t60 * 3);
      o.connect(g); g.connect(out);
      o.start(t0); o.stop(t0 + t60 * 3 + 0.02);
      end = Math.max(end, t0 + t60 * 3 + 0.02);
    });
    // Hollow body: low thump, pitch drops with length. Fades out with the hollowness knob.
    if (this.hollow > 0.01) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 520 / Math.pow(studs, 0.5) * m.f ** 0.3;
      g.gain.setValueAtTime(this.hollow * 1.4, t0);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.05);
      o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + 0.06);
    }
    // Contact transient: a few ms of band-passed noise.
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = base * 1.8; bp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(1.2, t0); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.012);
    n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t0); n.stop(t0 + 0.02);
    this.active++;
    setTimeout(() => { this.active--; out.disconnect(); }, (end - ctx.currentTime) * 1000 + 50);
  }

  // Two bricks colliding at a given impact speed (px/s).
  hit(studsA, studsB, speed) {
    if (!this.ctx) return;
    const amp = Math.min(1, speed / 900) ** 0.8;
    this.ring(studsA, amp);
    this.ring(studsB, amp * 0.9);
  }

  // Floor impact: only the brick rings, plus a table thud.
  floor(studs, speed) {
    if (!this.ctx) return;
    const amp = Math.min(1, speed / 900) ** 0.8;
    this.ring(studs, amp * 0.8);
    this.thud(amp);
  }

  thud(amp) {
    const ctx = this.ctx, t0 = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t0); o.frequency.exponentialRampToValueAtTime(60, t0 + 0.05);
    g.gain.setValueAtTime(amp * this.volume * 0.5, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.07);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.08);
  }

  // Studs pressing home: sharp click, a brief downward chirp, then both bricks ring.
  snap(studsA, studsB, speed) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const amp = 0.45 + 0.55 * Math.min(1, speed / 500);
    this.ring(studsA, amp * 0.8); this.ring(studsB, amp * 0.8, 0.002);
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 3500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp * this.volume * 0.9, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.006);
    n.connect(hp); hp.connect(g); g.connect(this.master); n.start(t0); n.stop(t0 + 0.02);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(2600, t0 + 0.003); o.frequency.exponentialRampToValueAtTime(900, t0 + 0.03);
    og.gain.setValueAtTime(amp * this.volume * 0.18, t0 + 0.003); og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.035);
    o.connect(og); og.connect(this.master); o.start(t0 + 0.003); o.stop(t0 + 0.04);
  }

  // Pulling a snapped brick off: softer, with a little squeak.
  pop(studs) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    this.ring(studs, 0.3);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(900, t0); o.frequency.exponentialRampToValueAtTime(2200, t0 + 0.025);
    g.gain.setValueAtTime(this.volume * 0.12, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.03);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.04);
  }
}
