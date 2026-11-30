// growth.js — turn follow-record rkeys into a follower-count-over-time curve.
// A follow record's rkey is a TID: 13 base32-sortable chars encoding
// microseconds since the epoch (top bit 0, then 53 bits of time, then a
// 10-bit clock id). So the time someone followed is readable from the record
// reference alone, with no per-follower fetch.
const ALPHABET = "234567abcdefghijklmnopqrstuvwxyz";

// ms since epoch for a TID, or null if the rkey isn't one (custom rkeys exist).
export function tidToMs(rkey) {
  if (typeof rkey !== "string" || rkey.length !== 13) return null;
  let v = 0n;
  for (const ch of rkey) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) return null;
    v = (v << 5n) | BigInt(i);
  }
  if (v >> 63n) return null;
  const ms = Number((v >> 10n) / 1000n);
  // Bluesky didn't exist before 2022; a TID outside a sane window is a custom key.
  if (ms < Date.UTC(2022, 0, 1) || ms > Date.now() + 86400000) return null;
  return ms;
}

// records: [{ rkey }]. Returns sorted follow times plus how many couldn't be dated.
export function followTimes(records) {
  const times = [];
  let undated = 0;
  for (const r of records) {
    const t = tidToMs(r.rkey);
    if (t == null) undated++; else times.push(t);
  }
  times.sort((a, b) => a - b);
  return { times, undated };
}

// Cumulative curve: one point per follow, [ms, count]. `base` is the number of
// undated followers, counted as already present at the start.
export function curve(times, base = 0) {
  return times.map((t, i) => [t, base + i + 1]);
}

// Biggest single days, [{ day: "yyyy-mm-dd", n }] sorted by n desc.
export function bestDays(times, k = 5) {
  const by = new Map();
  for (const t of times) {
    const d = new Date(t).toISOString().slice(0, 10);
    by.set(d, (by.get(d) || 0) + 1);
  }
  return [...by].map(([day, n]) => ({ day, n })).sort((a, b) => b.n - a.n || (a.day < b.day ? -1 : 1)).slice(0, k);
}

// Followers gained in the trailing `days` days ending at `now`.
export function gainedSince(times, days, now = Date.now()) {
  const cut = now - days * 86400000;
  let n = 0;
  for (let i = times.length - 1; i >= 0 && times[i] >= cut; i--) n++;
  return n;
}

// Window the curve to [startMs, endMs]. Counts stay absolute (undated `base`
// included), so the window opens at the count just before startMs. Returns the
// in-window points plus the opening/closing counts and the follows inside.
export function windowCurve(times, base, startMs, endMs) {
  let lo = 0;
  while (lo < times.length && times[lo] < startMs) lo++;
  let hi = lo;
  while (hi < times.length && times[hi] <= endMs) hi++;
  const startCount = base + lo, endCount = base + hi;
  const pts = [[startMs, startCount]];
  for (let i = lo; i < hi; i++) pts.push([times[i], base + i + 1]);
  return { pts, startCount, endCount, gained: hi - lo, inRange: times.slice(lo, hi) };
}
