// emoji.js — pure functions: pull emoji out of text, turn a year of posts into an
// emoji wrap-up. No DOM, no network, so tests/emoji.test.mjs can call it directly.
// Input posts: { uri, createdAt, text, isReply }.

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// One emoji = a flag (two regional indicators), a keycap, or a pictograph with an
// optional variation selector / skin tone, ZWJ-joined to more pictographs.
const EMOJI_RE = /\p{Regional_Indicator}{2}|[#*0-9]️?⃣|\p{Extended_Pictographic}[️\u{1F3FB}-\u{1F3FF}]*(?:‍\p{Extended_Pictographic}[️\u{1F3FB}-\u{1F3FF}]*)*/gu;
const TONE_RE = /[\u{1F3FB}-\u{1F3FF}]/gu;
// Extended_Pictographic also covers ©, ™, arrows and the like, which people type as
// plain text; those only count as emoji when forced to emoji style with U+FE0F.
const TEXT_STYLE = /^[©®™‼⁉ℹ↔↕↖↗↘↙↩↪▪▫▶◀☑✔✖✳✴❇❗❓]$/u;
const TONES = { "\u{1F3FB}": "light", "\u{1F3FC}": "medium-light", "\u{1F3FD}": "medium", "\u{1F3FE}": "medium-dark", "\u{1F3FF}": "dark" };

// -> [{ key, tone }] in order of appearance. `key` has skin tone stripped so 👍🏽 and
// 👍 count as the same emoji; the tone is reported separately.
export function extractEmoji(text) {
  const out = [];
  for (const m of String(text || "").match(EMOJI_RE) || []) {
    if (TEXT_STYLE.test(m)) continue;
    const tm = m.match(TONE_RE);
    const key = m.replace(TONE_RE, "");
    // A bare digit/#/* match without a keycap can't happen (the keycap branch needs
    // U+20E3), but a lone ExtPict char without FE0F or presentation is plain text.
    if (key.length === 1 && !/\p{Emoji_Presentation}|\p{Emoji}/u.test(key)) continue;
    out.push({ key, tone: tm ? TONES[tm[0]] : null });
  }
  return out;
}

export function stripEmoji(text) {
  return String(text || "").replace(EMOJI_RE, (m) => (TEXT_STYLE.test(m) ? m : "")).replace(/[️‍]/g, "").trim();
}

// Rough family for the "mood" breakdown, by code point range.
export function category(key) {
  const cp = key.codePointAt(0);
  if (/^\p{Regional_Indicator}/u.test(key)) return "flags";
  if (cp === 0x2764 || (cp >= 0x1F493 && cp <= 0x1F49F) || (cp >= 0x1F90D && cp <= 0x1F90E) || (cp >= 0x1F9E1 && cp <= 0x1F9E1) || cp === 0x1FA75 || cp === 0x1FA76 || cp === 0x1FA77 || cp === 0x1F5A4) return "hearts";
  if ((cp >= 0x1F600 && cp <= 0x1F64F && !(cp >= 0x1F645 && cp <= 0x1F64F)) || (cp >= 0x1F910 && cp <= 0x1F92F) || (cp >= 0x1F970 && cp <= 0x1F97A) || (cp >= 0x1FAE0 && cp <= 0x1FAE8) || cp === 0x263A || cp === 0x2639) return "faces";
  if ((cp >= 0x1F446 && cp <= 0x1F450) || (cp >= 0x1F645 && cp <= 0x1F64F) || (cp >= 0x1F90C && cp <= 0x1F91F) || (cp >= 0x1F44A && cp <= 0x1F44F) || (cp >= 0x1F590 && cp <= 0x1F596) || cp === 0x270B || cp === 0x270C || cp === 0x270D || (cp >= 0x1FAF0 && cp <= 0x1FAF8)) return "hands & gestures";
  if ((cp >= 0x1F400 && cp <= 0x1F43F) || (cp >= 0x1F980 && cp <= 0x1F9AE) || (cp >= 0x1F985 && cp <= 0x1F9A2) || (cp >= 0x1F990 && cp <= 0x1F9AF) || (cp >= 0x1FAB0 && cp <= 0x1FABF)) return "animals";
  if ((cp >= 0x1F330 && cp <= 0x1F344) || (cp >= 0x1F490 && cp <= 0x1F492) || (cp >= 0x1F300 && cp <= 0x1F32C) || (cp >= 0x2600 && cp <= 0x26C8) || cp === 0x1F525 || cp === 0x1F4A7 || (cp >= 0x1F31A && cp <= 0x1F31F)) return "nature & weather";
  if ((cp >= 0x1F345 && cp <= 0x1F37F) || (cp >= 0x1F950 && cp <= 0x1F96F) || (cp >= 0x1F9C0 && cp <= 0x1F9CB) || (cp >= 0x1FAD0 && cp <= 0x1FADB)) return "food & drink";
  if ((cp >= 0x1F3A0 && cp <= 0x1F3FA) || (cp >= 0x26BD && cp <= 0x26BE) || cp === 0x1F389 || cp === 0x1F38A || (cp >= 0x1F947 && cp <= 0x1F94F)) return "party & play";
  if (cp >= 0x1F680 && cp <= 0x1F6FF) return "travel";
  if ((cp >= 0x2190 && cp <= 0x21FF) || (cp >= 0x2B00 && cp <= 0x2BFF) || (cp >= 0x1F7E0 && cp <= 0x1F7EB) || cp === 0x2705 || cp === 0x274C || cp === 0x2757 || cp === 0x2753 || cp === 0x1F4AF || cp === 0x2728) return "symbols";
  return "things";
}

function bump(map, k, by = 1) { map.set(k, (map.get(k) || 0) + by); }
function top(map, n) {
  return [...map.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);
}
function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// since/until are Date objects; posts outside [since, until] are ignored.
export function analyze(posts, since, until) {
  const mine = posts.filter((p) => {
    const t = new Date(p.createdAt);
    return !isNaN(t) && t >= since && t <= until;
  }).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  const total = mine.length;
  if (!total) return { total: 0 };

  const counts = new Map();        // emoji -> uses
  const postsWith = new Map();     // emoji -> posts containing it
  const pairs = new Map();         // "a b" -> posts containing both
  const monthly = Array.from({ length: 12 }, () => new Map());
  const nightly = new Map(), daily = new Map();
  const tones = new Map();
  const cats = new Map();
  const inReplies = new Map(), inOriginals = new Map();
  const emojiDays = new Set();
  let withEmoji = 0, emojiTotal = 0, emojiOnly = 0;
  let richest = null, first = null, last = null;
  let bestRun = { key: null, len: 0, post: null };
  const perPostEmoji = new Map();  // uri/index -> keys, for engagement joins

  mine.forEach((p, idx) => {
    const ems = extractEmoji(p.text);
    if (!ems.length) return;
    withEmoji++;
    emojiTotal += ems.length;
    const d = new Date(p.createdAt);
    emojiDays.add(dayKey(d));
    if (!stripEmoji(p.text)) emojiOnly++;
    if (!first) first = { createdAt: p.createdAt, text: p.text };
    last = { createdAt: p.createdAt, text: p.text };
    if (!richest || ems.length > richest.count) richest = { count: ems.length, text: p.text, createdAt: p.createdAt };
    const night = d.getHours() < 5 || d.getHours() >= 23;
    const keys = ems.map((e) => e.key);
    perPostEmoji.set(p.uri || "#" + idx, new Set(keys));
    let run = 0, prev = null;
    for (const e of ems) {
      bump(counts, e.key);
      bump(monthly[d.getMonth()], e.key);
      bump(night ? nightly : daily, e.key);
      bump(p.isReply ? inReplies : inOriginals, e.key);
      bump(cats, category(e.key));
      if (e.tone) bump(tones, e.tone);
      run = e.key === prev ? run + 1 : 1;
      prev = e.key;
      if (run > bestRun.len) bestRun = { key: e.key, len: run, post: p.text };
    }
    const uniq = [...new Set(keys)].sort();
    for (const k of uniq) bump(postsWith, k);
    for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) bump(pairs, uniq[i] + " " + uniq[j]);
  });

  // Longest run of consecutive calendar days with at least one emoji post.
  let bestStreak = 0, streakEnd = null;
  {
    const days = [...emojiDays].sort();
    let run = 0, prev = null;
    for (const k of days) {
      const [y, m, dd] = k.split("-").map(Number);
      const cur = Date.UTC(y, m - 1, dd);
      run = prev !== null && Math.round((cur - prev) / 86400000) === 1 ? run + 1 : 1;
      if (run > bestStreak) { bestStreak = run; streakEnd = k; }
      prev = cur;
    }
  }

  const topEmoji = top(counts, 10).map(([key, n]) => ({ key, uses: n, posts: postsWith.get(key) }));
  const catTotal = emojiTotal || 1;
  const categories = top(cats, 10).map(([name, n]) => ({ name, n, share: n / catTotal }));
  const stats = {
    total, withEmoji, emojiTotal, emojiOnly,
    share: withEmoji / total,
    unique: counts.size,
    perEmojiPost: withEmoji ? emojiTotal / withEmoji : 0,
    oneHitWonders: [...counts.values()].filter((n) => n === 1).length,
    topEmoji,
    pairs: top(pairs, 3).filter(([, n]) => n >= 2).map(([k, n]) => ({ a: k.split(" ")[0], b: k.split(" ")[1], posts: n })),
    byMonth: monthly.map((m) => { const t = top(m, 1)[0]; return { key: t ? t[0] : null, n: t ? t[1] : 0, total: [...m.values()].reduce((a, b) => a + b, 0) }; }),
    nightTop: top(nightly, 3), dayTop: top(daily, 3),
    replyTop: top(inReplies, 1)[0] || null, originalTop: top(inOriginals, 1)[0] || null,
    tones: top(tones, 5),
    categories,
    richest, first, last, bestRun, bestStreak, streakEnd,
    activeEmojiDays: emojiDays.size,
    perPostEmoji,
  };
  stats.persona = persona(stats);
  return stats;
}

export function persona(s) {
  if (!s.emojiTotal) return { name: "The Emoji Abstainer", blurb: "Not a single emoji all year. Words only. Respect, honestly." };
  const cat = s.categories[0] && s.categories[0].name;
  if (s.share > 0.6) return { name: "The Emoji Maximalist", blurb: "More than half your posts carried an emoji. Punctuation was never going to be enough." };
  if (s.emojiOnly >= 10 && s.emojiOnly / s.withEmoji > 0.15) return { name: "The Hieroglyphist", blurb: "Plenty of your posts were nothing but emoji. Language is a suggestion." };
  if (s.bestRun.len >= 6) return { name: "The Repeater", blurb: `You once typed ${s.bestRun.key} ${s.bestRun.len} times in a row. A feeling that big needs a keyboard of its own.` };
  if (cat === "hearts") return { name: "The Heart on Your Sleeve", blurb: "Hearts are your biggest category. You are a delight and everyone knows it." };
  if (cat === "faces") return { name: "The Face Card", blurb: "Mostly faces. You emote with your whole chest." };
  if (cat === "animals") return { name: "The Menagerie", blurb: "Your biggest emoji category is animals. Zookeeper energy." };
  if (cat === "food & drink") return { name: "The Snack Enthusiast", blurb: "Food and drink led your emoji year. Posting while hungry, as tradition demands." };
  if (cat === "nature & weather") return { name: "The Weather Report", blurb: "Plants, fire, sky: you narrate the elements." };
  if (cat === "hands & gestures") return { name: "The Gesturer", blurb: "Hands first. You'd high-five a screen if it would let you." };
  if (cat === "flags") return { name: "The Flag Planter", blurb: "Flags led your emoji year. Allegiances noted." };
  if (s.share < 0.05) return { name: "The Sparing Sprinkler", blurb: "Emoji are a spice and you ration them. Strategic." };
  return { name: "The Balanced Emoter", blurb: "A bit of everything, no obsessions. Suspiciously well adjusted." };
}

// Emoji in a list of strings (liked posts) -> { total, withEmoji, top: [[key, n]] }.
export function tally(texts, topN = 10) {
  const counts = new Map();
  let withEmoji = 0, total = 0;
  for (const t of texts) {
    const ems = extractEmoji(t);
    if (ems.length) withEmoji++;
    for (const e of ems) { bump(counts, e.key); total++; }
  }
  return { posts: texts.length, withEmoji, total, unique: counts.size, top: top(counts, topN) };
}

// "Lucky" emoji: average engagement (likes + reposts + replies + quotes) of the
// author's posts containing each emoji, vs. their posts with none. `engagement` is
// Map uri -> score; `perPostEmoji` is the Map from analyze().
export function luck(perPostEmoji, engagement, minPosts = 3) {
  const per = new Map();
  let withSum = 0, withN = 0, withoutSum = 0, withoutN = 0;
  for (const [uri, score] of engagement) {
    const set = perPostEmoji.get(uri);
    if (!set) { withoutSum += score; withoutN++; continue; }
    withSum += score; withN++;
    for (const k of set) { const e = per.get(k) || { sum: 0, n: 0 }; e.sum += score; e.n++; per.set(k, e); }
  }
  const ranked = [...per.entries()].filter(([, e]) => e.n >= minPosts)
    .map(([key, e]) => ({ key, avg: e.sum / e.n, posts: e.n }))
    .sort((a, b) => b.avg - a.avg || b.posts - a.posts);
  return {
    best: ranked[0] || null,
    worst: ranked.length > 1 ? ranked[ranked.length - 1] : null,
    withAvg: withN ? withSum / withN : 0, withN,
    withoutAvg: withoutN ? withoutSum / withoutN : 0, withoutN,
  };
}

// Post-record -> analyzer input. `value` is an app.bsky.feed.post record.
export function postFromRecord(value, uri) {
  if (!value || !value.createdAt) return null;
  return { uri: uri || null, createdAt: value.createdAt, text: value.text || "", isReply: !!value.reply };
}

export function monthName(i) { return MONTHS[i]; }
