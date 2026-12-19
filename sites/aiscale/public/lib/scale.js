// scale.js — score a pile of post texts on a 0-6 scale: 0 = atproto-first,
// 6 = ai-first. Pure functions, no DOM, so tests/scale.test.mjs can call them.
// It counts topic vocabulary in public posts, nothing else.

// Word-boundary patterns, lowercase. Deliberately short and legible — this is a
// joke instrument, and anyone can read exactly what it counts.
export const AI_TERMS = [
  /\bai\b/, /\bllms?\b/, /\bchatgpt\b/, /\bgpt-?\d*\b/, /\bclaude\b/, /\bopenai\b/,
  /\banthropic\b/, /\bgemini\b/, /\bmidjourney\b/, /\bcopilot\b/, /\bprompts?\b/,
  /\bprompting\b/, /\bfoom\b/, /\bagi\b/, /\bagents?\b/, /\bneural\b/, /\bmachine learning\b/,
  /\bdiffusion\b/, /\bgenerative\b/, /\bfine-?tun\w*/, /\bhallucinat\w*/, /\bslop\b/,
  /\balignment\b/, /\bmodels?\b/, /\btokens?\b/, /\binference\b/, /\bvibe ?cod\w*/,
];
export const ATPROTO_TERMS = [
  /\batproto\b/, /\bat protocol\b/, /\bat:\/\//, /\bpds\b/, /\bdids?\b/, /\bplc\b/,
  /\bjetstream\b/, /\bfirehose\b/, /\blexicons?\b/, /\bappview\b/, /\brelays?\b/,
  /\bfeed ?gen\w*/, /\blabelers?\b/, /\bbluesky\b/, /\bbsky\b/, /\bfediverse\b/,
  /\bactivitypub\b/, /\bmoots?\b/, /\bhandles?\b/, /\bxrpc\b/, /\bcar files?\b/,
  /\bmst\b/, /\bconstellation\b/, /\bmicrocosm\b/, /\bcustom feeds?\b/, /\bself-?host\w*/,
];

export const LABELS = [
  "pure atproto",
  "atproto, mostly",
  "atproto-leaning",
  "dead centre, both",
  "ai-leaning",
  "ai, mostly",
  "pure ai",
];

function countHits(text, terms) {
  let n = 0;
  for (const re of terms) if (re.test(text)) n++;
  return n;
}

// Tallies per-post: a post counts once per side it touches, no matter how many
// terms it repeats, so one prompt-heavy rant can't swamp a whole history.
export function tally(texts) {
  let ai = 0, atp = 0, both = 0, scored = 0;
  const aiWords = new Map(), atpWords = new Map();
  for (const raw of texts) {
    const t = String(raw || "").toLowerCase();
    if (!t) continue;
    let a = false, p = false;
    for (const re of AI_TERMS) if (re.test(t)) { a = true; const k = re.source; aiWords.set(k, (aiWords.get(k) || 0) + 1); }
    for (const re of ATPROTO_TERMS) if (re.test(t)) { p = true; const k = re.source; atpWords.set(k, (atpWords.get(k) || 0) + 1); }
    if (a) ai++;
    if (p) atp++;
    if (a && p) both++;
    if (a || p) scored++;
  }
  return { ai, atp, both, scored, total: texts.length, aiWords, atpWords };
}

// 0..6 from the share of topical posts that are ai-side. With no topical posts
// at all there's nothing to place, so returns null.
export function score({ ai, atp }) {
  if (ai + atp === 0) return null;
  const share = ai / (ai + atp);
  return { share, value: Math.round(share * 6) };
}

// Turns a regex source back into something readable for the "what it counted" list.
export function prettyTerm(src) {
  return src.replace(/\\b/g, "").replace(/\\w\*/g, "…").replace(/\\\//g, "/").replace(/[?()]/g, "").replace(/\\s/g, " ");
}

export function topTerms(map, n = 6) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [prettyTerm(k), v]);
}
