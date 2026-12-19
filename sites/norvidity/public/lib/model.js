// model.js — the norvidity score. Pure functions, no DOM, no network, so the
// same code runs in the page and under `node --test`.
//
// What "norvidity" means here: how much a piece of text reads like the posts
// in @norvid-studies.bsky.social's own repo. The model is a nearest-centroid
// text-similarity model, built from his posts at page load:
//   - two bag-of-features spaces: character 3-grams (catches spelling,
//     punctuation, casing habits, rhythm) and word unigrams+bigrams (catches
//     vocabulary and stock phrases)
//   - each space is TF-IDF weighted (sublinear tf, idf from his own posts as
//     the documents) and averaged into one L2-normalised centroid
//   - raw score = mean of the two cosine similarities to the centroids
// The raw cosine isn't a meaningful number by itself, so it's calibrated: 20%
// of his posts are held out of training, scored, and kept sorted. A text's
// norvidity % is the share of those held-out real norvid posts that score at
// or below it. 50% = scores like a median real norvid post; 100% = scores
// like his most norvid-sounding posts.

export const MIN_CHARS = 25; // below this a post has too few n-grams to score stably (a 6-char reply is mostly padding)
const HOLDOUT_EVERY = 5;     // every 5th post is held out for calibration — a plain 80/20 split

// Links and @-mentions carry no style; collapse them to placeholders so a
// post that is mostly a URL isn't scored on the URL's characters.
export function normalize(text) {
  return String(text || "")
    .replace(/https?:\/\/\S+/g, " URL ")
    .replace(/@[\w.-]+/g, " @ ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Casing is kept as a separate signal: lowercasing everything would throw away
// the biggest tell for an all-lowercase poster. One sentinel token records
// whether the post starts upper or lower case.
function caseToken(raw) {
  const m = /[A-Za-z]/.exec(raw);
  if (!m) return "~nocase";
  return m[0] === m[0].toUpperCase() ? "~upper" : "~lower";
}

export function charGrams(norm) {
  const s = "\u0002" + norm + "\u0003";
  const out = [];
  for (let i = 0; i + 3 <= s.length; i++) out.push(s.slice(i, i + 3));
  return out;
}

export function wordGrams(norm, raw) {
  const words = norm.match(/[\p{L}\p{N}']+|[^\s\p{L}\p{N}']/gu) || [];
  const out = [caseToken(raw || norm)];
  for (let i = 0; i < words.length; i++) {
    out.push(words[i]);
    if (i + 1 < words.length) out.push(words[i] + " " + words[i + 1]);
  }
  return out;
}

function counts(grams) {
  const m = new Map();
  for (const g of grams) m.set(g, (m.get(g) || 0) + 1);
  return m;
}

function vectorize(cnt, idf) {
  const v = new Map();
  let sq = 0;
  for (const [g, c] of cnt) {
    const w = idf.get(g);
    if (w === undefined) continue; // unseen in training: contributes nothing to similarity, only to the norm below
    const x = (1 + Math.log(c)) * w;
    v.set(g, x);
  }
  // norm over everything the text contains, seen or not, so a text full of
  // words norvid never uses is penalised rather than ignored
  for (const [g, c] of cnt) {
    const w = idf.get(g) ?? Math.log(1e4);
    const x = (1 + Math.log(c)) * w;
    sq += x * x;
  }
  const n = Math.sqrt(sq) || 1;
  for (const [g, x] of v) v.set(g, x / n);
  return v;
}

function space(featureLists) {
  const df = new Map();
  for (const f of featureLists) for (const g of new Set(f)) df.set(g, (df.get(g) || 0) + 1);
  const N = featureLists.length;
  const idf = new Map();
  for (const [g, d] of df) idf.set(g, Math.log((1 + N) / (1 + d)) + 1);
  const centroid = new Map();
  for (const f of featureLists) {
    for (const [g, x] of vectorize(counts(f), idf)) centroid.set(g, (centroid.get(g) || 0) + x);
  }
  let sq = 0;
  for (const x of centroid.values()) sq += x * x;
  const n = Math.sqrt(sq) || 1;
  for (const [g, x] of centroid) centroid.set(g, x / n);
  return { idf, centroid };
}

function cosine(v, centroid) {
  let dot = 0;
  for (const [g, x] of v) {
    const c = centroid.get(g);
    if (c !== undefined) dot += x * c;
  }
  return dot;
}

// Splits `posts` (strings) into train/holdout, builds the model, and
// calibrates it on the holdout. Needs at least a handful of usable posts.
export function buildModel(posts) {
  const usable = posts.filter((p) => normalize(p).length >= MIN_CHARS);
  if (usable.length < 20) throw new Error("not enough posts to learn from (" + usable.length + ")");
  const train = [], held = [];
  usable.forEach((p, i) => (i % HOLDOUT_EVERY === HOLDOUT_EVERY - 1 ? held : train).push(p));
  const feats = (p) => {
    const norm = normalize(p);
    return { c: charGrams(norm), w: wordGrams(norm, p) };
  };
  const trainF = train.map(feats);
  const chars = space(trainF.map((f) => f.c));
  const words = space(trainF.map((f) => f.w));
  const model = { chars, words, calibration: [], trainCount: train.length, heldCount: held.length };
  model.calibration = held.map((p) => rawScore(model, p)).sort((a, b) => a - b);
  model.heldOut = new Set(held);
  return model;
}

export function rawScore(model, text) {
  const norm = normalize(text);
  const c = vectorize(counts(charGrams(norm)), model.chars.idf);
  const w = vectorize(counts(wordGrams(norm, text)), model.words.idf);
  return (cosine(c, model.chars.centroid) + cosine(w, model.words.centroid)) / 2;
}

// share of held-out real posts scoring <= raw, as 0..100
export function calibrate(model, raw) {
  const a = model.calibration;
  if (!a.length) return 0;
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] <= raw) lo = mid + 1; else hi = mid;
  }
  return (lo / a.length) * 100;
}

export function norvidity(model, text) {
  return calibrate(model, rawScore(model, text));
}

// Sentence-ish passages for the highlighted breakdown. A passage too short
// to score (< MIN_CHARS) is merged into the previous one rather than dropped.
export function passages(text) {
  const parts = String(text).split(/(?<=[.!?\n])\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (out.length && (normalize(p).length < MIN_CHARS || normalize(out[out.length - 1]).length < MIN_CHARS)) {
      out[out.length - 1] += " " + p;
    } else out.push(p);
  }
  return out;
}
