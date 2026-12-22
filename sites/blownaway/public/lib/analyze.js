// Pure logic for blownaway: find the thread starters and the author's posts
// inside them, then bucket both series by day/week/month. No DOM, so it's
// testable under node (tests/analyze.test.mjs).

export const PHRASE = "blown away by modern computing";

const norm = (s) => String(s || "").replace(/\s+/g, " ").toLowerCase();

// records: [{ uri, value }] of app.bsky.feed.post by one author.
// A starter is a top-level post (no `reply`) whose text contains the phrase.
// A "within" post is any other post by the author whose reply.root is a starter.
export function findThreads(records, phrase = PHRASE) {
  const needle = norm(phrase);
  const threads = new Map();
  for (const r of records) {
    const v = r.value;
    if (!v || v.reply) continue;
    if (norm(v.text).includes(needle)) {
      threads.set(r.uri, { uri: r.uri, text: v.text || "", at: v.createdAt, posts: [] });
    }
  }
  for (const r of records) {
    const v = r.value;
    const root = v && v.reply && v.reply.root && v.reply.root.uri;
    const t = root && threads.get(root);
    if (t) t.posts.push({ uri: r.uri, at: v.createdAt, text: v.text || "" });
  }
  const list = [...threads.values()].sort((a, b) => ts(a.at) - ts(b.at));
  for (const t of list) t.posts.sort((a, b) => ts(a.at) - ts(b.at));
  return list;
}

export const ts = (iso) => {
  const n = Date.parse(iso);
  return Number.isFinite(n) ? n : 0;
};

const DAY = 86400000;

// start-of-bucket (UTC ms) for a timestamp
export function bucketStart(ms, unit) {
  const d = new Date(ms);
  if (unit === "month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (unit === "week") return day - ((d.getUTCDay() + 6) % 7) * DAY; // Monday
  return day;
}

function nextBucket(ms, unit) {
  if (unit === "month") {
    const d = new Date(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  return ms + (unit === "week" ? 7 : 1) * DAY;
}

// Zero-filled series from the first event through `nowMs`, so quiet stretches
// show as gaps rather than disappearing.
export function bucketize(threads, unit, nowMs = Date.now()) {
  const starts = threads.map((t) => ts(t.at)).filter(Boolean);
  const inside = threads.flatMap((t) => t.posts.map((p) => ts(p.at))).filter(Boolean);
  const all = starts.concat(inside);
  if (!all.length) return [];
  const first = bucketStart(Math.min(...all), unit);
  const last = bucketStart(Math.max(nowMs, ...all), unit);
  const rows = [];
  const index = new Map();
  for (let b = first; b <= last; b = nextBucket(b, unit)) {
    const row = { t: b, started: 0, within: 0 };
    index.set(b, row);
    rows.push(row);
  }
  for (const ms of starts) index.get(bucketStart(ms, unit)).started++;
  for (const ms of inside) index.get(bucketStart(ms, unit)).within++;
  return rows;
}
