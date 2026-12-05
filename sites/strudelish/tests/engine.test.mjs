import { test } from 'node:test';
import assert from 'node:assert';
import { parseMini, render, period, parseProgram, events, noteToMidi, euclid, cycleToSec, secToCycle } from '../public/lib/engine.js';
import { roll } from '../public/lib/roll.js';
import { renderAudio, wavBytes } from '../public/lib/synth.js';

const vs = (src, n = 0) => render(parseMini(src), n).map((e) => [e.v, +e.s.toFixed(4), +e.d.toFixed(4)]);

test('sequence divides the cycle', () => {
  assert.deepStrictEqual(vs('a b c d').map((e) => e[1]), [0, 0.25, 0.5, 0.75]);
});
test('rests, subgroups, repeat', () => {
  assert.deepStrictEqual(vs('a [b c] ~ d*2'), [['a', 0, 0.25], ['b', 0.25, 0.125], ['c', 0.375, 0.125], ['d', 0.75, 0.125], ['d', 0.875, 0.125]]);
  assert.strictEqual(vs('a!3 b').length, 4);
});
test('alternation and slow follow the cycle number', () => {
  assert.deepStrictEqual([0, 1, 2, 3].map((n) => vs('<a b c>', n)[0][0]), ['a', 'b', 'c', 'a']);
  assert.deepStrictEqual([0, 1].map((n) => vs('[a b]/2', n).map((e) => e[0])), [['a'], ['b']]);
});
test('euclid, weights, stacks', () => {
  assert.deepStrictEqual(euclid(3, 8), [1, 0, 0, 1, 0, 0, 1, 0]);
  assert.strictEqual(vs('a(3,8)').length, 3);
  assert.deepStrictEqual(vs('a@3 b').map((e) => e[1]), [0, 0.75]);
  assert.strictEqual(vs('[a,b,c]').length, 3);
  assert.deepStrictEqual(vs('a _ b').map((e) => e[1]), [0, 0.6667]);
});
test('degrade is deterministic', () => {
  assert.deepStrictEqual(vs('a*16?'), vs('a*16?'));
});
test('period', () => {
  assert.strictEqual(period(parseMini('<a b c>')), 3);
  assert.strictEqual(period(parseMini('<a b c>*2')), 3);
  assert.strictEqual(period(parseMini('[a b]/2')), 2);
  assert.strictEqual(period(parseMini('<a b> <c d e>')), 6);
});
test('notes', () => {
  assert.strictEqual(noteToMidi('c3'), 48);
  assert.strictEqual(noteToMidi('a4'), 69);
  assert.strictEqual(noteToMidi('eb4'), 63);
  assert.strictEqual(noteToMidi('f#2'), 42);
  assert.strictEqual(noteToMidi('bd'), null);
});
test('parse errors are reported, not thrown', () => {
  assert.ok(parseProgram('d: bd [sn').errors.length);
  assert.ok(parseProgram('d[drums]: c3').errors.length);
  assert.ok(parseProgram('x[saw]: bd').errors.length);
  assert.ok(parseProgram('x[nope]: c3').errors.length);
  assert.ok(parseProgram('').errors.length);
});
test('program -> events, roll, audio', () => {
  const p = parseProgram('cpm=60\nd[drums]: bd sn\nb[saw]: c2 e2 ; gain=.5 oct=1');
  assert.deepStrictEqual(p.errors, []);
  const evs = events(p, 0, 2);
  assert.strictEqual(evs.length, 8);
  assert.strictEqual(evs.find((e) => e.sound === 'saw').midi, 48);
  const r = roll(p, 1);
  assert.match(r.text, /bd\s+\|X\.*\|/);
  const a = renderAudio(p, 2, 8000);
  assert.strictEqual(a.length, 2 * 8000);
  assert.ok(a.some((x) => Math.abs(x) > 0.05));
  assert.strictEqual(wavBytes(a, 8000).length, 44 + a.length * 2);
});

test('tempo: steps and ramps', () => {
  const p = parseProgram('cpm=60\ncpm@2=120\nd[drums]: bd');
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(cycleToSec(p, 2), 2);
  assert.strictEqual(cycleToSec(p, 4), 3);
  const r = parseProgram('cpm=30\ncpm@0..8=120\nd[drums]: bd');
  assert.deepStrictEqual(r.errors, []);
  const t8 = cycleToSec(r, 8);
  assert.ok(Math.abs(t8 - (60 * 8 / 90) * Math.log(4)) < 1e-9);
  assert.ok(Math.abs(secToCycle(r, cycleToSec(r, 5.3)) - 5.3) < 1e-9);
  assert.ok(Math.abs(secToCycle(r, cycleToSec(r, 12)) - 12) < 1e-9);
  assert.ok(parseProgram('cpm@4..2=50\nd[drums]: bd').errors.length);
  assert.ok(parseProgram('cpm@0..8=50\ncpm@4=90\nd[drums]: bd').errors.length);
  const a = renderAudio(parseProgram('cpm=60\ncpm@1=120\nd[drums]: bd'), 2, 8000);
  assert.strictEqual(a.length, 1.5 * 8000);
});
