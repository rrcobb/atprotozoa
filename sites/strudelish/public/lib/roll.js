// Text piano roll: how a bot "sees" a pattern. One row per drum / pitch per
// track, 'X' drum hit, '#' note onset, '=' note held, '.' silence, '|' cycle line.
import { events, midiName, DRUMS } from './engine.js';

export function gridFor(evs) {
  for (const res of [4, 8, 12, 16, 24, 32, 48, 64, 96]) {
    if (evs.every((e) => Math.abs(e.start * res - Math.round(e.start * res)) < 1e-6)) return res;
  }
  return 96;
}

export function roll(prog, cycles) {
  const evs = events(prog, 0, cycles);
  const res = gridFor(evs);
  const lines = [];
  prog.tracks.forEach((t, ti) => {
    const mine = evs.filter((e) => e.track === ti);
    const keys = t.sound === 'drums'
      ? DRUMS.filter((d) => mine.some((e) => e.drum === d))
      : [...new Set(mine.map((e) => e.midi))].sort((a, b) => b - a);
    for (const k of keys) {
      const row = new Array(cycles * res).fill('.');
      for (const e of mine.filter((e) => (e.drum ?? e.midi) === k)) {
        const c0 = Math.round(e.start * res);
        if (c0 >= row.length) continue;
        if (e.drum) { row[c0] = 'X'; continue; }
        const c1 = Math.min(row.length, Math.max(c0 + 1, Math.round((e.start + e.dur * 0.9) * res)));
        for (let c = c0 + 1; c < c1; c++) if (row[c] === '.') row[c] = '=';
        row[c0] = '#';
      }
      let s = '';
      for (let c = 0; c < cycles; c++) s += '|' + row.slice(c * res, (c + 1) * res).join('');
      lines.push(`${t.name.padEnd(8).slice(0, 8)} ${(typeof k === 'string' ? k : midiName(k)).padEnd(4)} ${s}|`);
    }
    if (!keys.length) lines.push(`${t.name.padEnd(8).slice(0, 8)} (silent in these cycles)`);
  });
  return { text: lines.join('\n'), res, count: evs.length };
}
