// Pure spoonerism logic (no DOM) so it can be tested under node.
// Works on sounds, not spelling: hazelnut /HH EY Z AH L . N AH T/ swaps its two
// onsets to /N EY Z AH L . HH AH T/ = "nasal hut".

const VOWEL = /^(AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)/;

export function parseDict(text) {
  const prons = new Map(); // word -> [phoneme[]]
  const rev = new Map(); // "P1 P2 ..." -> [word]
  for (const line of text.split("\n")) {
    if (!line || line.charCodeAt(0) === 59) continue;
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const word = line.slice(0, tab).replace(/\(\d+\)$/, "");
    if (!/^[a-z]+$/.test(word)) continue; // apostrophes/hyphens/digits can't be matched in post text
    const ph = line.slice(tab + 1).trim().split(" ").map((p) => p.replace(/\d/g, ""));
    (prons.get(word) || prons.set(word, []).get(word)).push(ph);
    const key = ph.join(" ");
    const list = rev.get(key) || rev.set(key, []).get(key);
    if (!list.includes(word)) list.push(word);
  }
  return { prons, rev };
}

function split(ph) {
  let i = 0;
  while (i < ph.length && !VOWEL.test(ph[i])) i++;
  return [ph.slice(0, i), ph.slice(i)];
}

// Swap the onsets of two pronunciations; returns [a', b'] phoneme arrays or null.
function swap(pa, pb) {
  const [oa, ra] = split(pa);
  const [ob, rb] = split(pb);
  if (!oa.length || !ob.length || !ra.length || !rb.length) return null;
  if (oa.join(" ") === ob.join(" ")) return null;
  return [ob.concat(ra), oa.concat(rb)];
}

// `common(word)` says whether a word is everyday enough to count as a "real word"
// result (CMUdict is full of surnames and oddities); `rank(word)` orders candidates.
export function spoonerize(dict, a, b, common, rank) {
  if (a === b) return null;
  const pas = dict.prons.get(a), pbs = dict.prons.get(b);
  if (!pas || !pbs) return null;
  for (const pa of pas) for (const pb of pbs) {
    const s = swap(pa, pb);
    if (!s) continue;
    const ca = (dict.rev.get(s[0].join(" ")) || []).filter((w) => w.length >= 3 && w !== a && w !== b && common(w));
    const cb = (dict.rev.get(s[1].join(" ")) || []).filter((w) => w.length >= 3 && w !== a && w !== b && common(w));
    if (!ca.length || !cb.length) continue;
    ca.sort((x, y) => rank(y) - rank(x));
    cb.sort((x, y) => rank(y) - rank(x));
    if (ca[0] === cb[0]) continue;
    return [ca[0], cb[0]];
  }
  return null;
}

// Orthographic split of a compound into two dictionary words whose sounds
// concatenate to the compound's own pronunciation (hazel+nut, not car+pet noise).
export function splitCompound(dict, w) {
  const out = [];
  const own = (dict.prons.get(w) || []).map((p) => p.join(" "));
  if (w.length < 6 || !own.length) return out;
  for (let i = 3; i <= w.length - 3; i++) {
    const a = w.slice(0, i), b = w.slice(i);
    const pas = dict.prons.get(a), pbs = dict.prons.get(b);
    if (!pas || !pbs) continue;
    if (pas.some((pa) => pbs.some((pb) => own.includes(pa.concat(pb).join(" "))))) out.push([a, b]);
  }
  return out;
}

const TOKEN = /[A-Za-z]+(?:'[A-Za-z]+)*/g;

// Find spoonerisms in post text. Returns [{kind, from, to, start, end}].
export function findSpoonerisms(dict, text, common, rank) {
  // links, mentions and hashtags are replaced by a hard break so they never pair up
  const clean = text.replace(/https?:\/\/\S+|[@#][\w.-]+/g, "\n");
  const toks = [];
  for (const m of clean.matchAll(TOKEN)) {
    toks.push({ w: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
  }
  const hits = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!dict.prons.has(t.w)) continue;
    // compound word
    for (const [a, b] of splitCompound(dict, t.w)) {
      if (!common(a) || !common(b)) continue;
      const r = spoonerize(dict, a, b, common, rank);
      if (r) { hits.push({ kind: "compound", from: t.w, parts: [a, b], to: r.join(" "), start: t.start, end: t.end }); break; }
    }
    // neighbouring words, separated only by blanks
    const n = toks[i + 1];
    if (n && /^[ \t]+$/.test(clean.slice(t.end, n.start)) && t.w.length >= 3 && n.w.length >= 3 && common(t.w) && common(n.w)) {
      const r = spoonerize(dict, t.w, n.w, common, rank);
      if (r) hits.push({ kind: "pair", from: t.w + " " + n.w, parts: [t.w, n.w], to: r.join(" "), start: t.start, end: n.end });
    }
  }
  return hits;
}

// Swap the leading consonant letters of two words by spelling alone:
// hazel nut -> nazel hut. A plausible-looking wrong answer for the quiz.
export function letterSwap(a, b) {
  const on = (w) => /^[^aeiouy]*/.exec(w)[0];
  const oa = on(a), ob = on(b);
  if (!oa || !ob || oa === ob || oa.length === a.length || ob.length === b.length) return null;
  return ob + a.slice(oa.length) + " " + oa + b.slice(ob.length);
}

// Four shuffled answers for the quiz: the real spoonerism plus three decoys
// (spelling-only swap, other hits' answers from `pool`, the unswapped words,
// the answer reversed). `rng` is injectable for tests.
export function makeChoices(hit, pool, rng = Math.random) {
  const [a, b] = hit.parts;
  const [x, y] = hit.to.split(" ");
  const others = pool.filter((p) => p !== hit.to);
  const pick = others.length ? [others[Math.floor(rng() * others.length)]] : [];
  const cands = [letterSwap(a, b), ...pick, a + " " + b, y + " " + x, ...others];
  const decoys = [];
  for (const c of cands) {
    if (c && c !== hit.to && !decoys.includes(c)) decoys.push(c);
    if (decoys.length === 3) break;
  }
  const all = [hit.to, ...decoys];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

// Lowercased adjacent word pairs ("nasal hut") in a post, for spotting a
// spoonerism's answer turning up in somebody else's words. Links, mentions and
// hashtags break adjacency; so does any punctuation other than blanks.
export function bigrams(text) {
  const clean = text.replace(/https?:\/\/\S+|[@#][\w.-]+/g, "\n");
  const out = new Set();
  for (const seg of clean.toLowerCase().split(/[^a-z' \t]+/)) {
    const w = seg.split(/[ \t]+/).filter(Boolean);
    for (let i = 0; i + 1 < w.length; i++) out.add(w[i] + " " + w[i + 1]);
  }
  return out;
}
