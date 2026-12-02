// analyze.js — pure functions: turn a year of post records into a wrap-up.
// No DOM, no network, so tests/analyze.test.mjs can call it directly.
// Input posts: { createdAt, text, isReply, replyToDid, hasImage, hasLink, hasQuote }.

const STOP = new Set(("the a an and or but if so of to in on at for with from by as is are was were be been being it its it's i i'm im i've ive i'll my me we our you your they them their he she his her this that these those there here not no yes do does did done have has had will would can could should just like get got going gonna don't dont can't cant also than then too very really more some any what when who how why all out up about into over one now still even much only because though yet as am".split(/\s+/)));

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu;

export function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function top(map, n = 1) {
  return [...map.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);
}
function bump(map, k, by = 1) { map.set(k, (map.get(k) || 0) + by); }

export function hourLabel(h) {
  const ap = h < 12 ? "am" : "pm";
  return `${h % 12 === 0 ? 12 : h % 12}${ap}`;
}

export function chronotype(h) {
  if (h >= 0 && h < 5) return "Goblin Hours";
  if (h < 8) return "Dawn Patrol";
  if (h < 12) return "Morning Menace";
  if (h < 17) return "Lunch-Break Lurker";
  if (h < 21) return "Prime-Time Poster";
  return "Late-Night Philosopher";
}

// since/until are Date objects; posts outside [since, until] are ignored.
export function analyze(posts, since, until) {
  const mine = posts.filter((p) => {
    const t = new Date(p.createdAt);
    return !isNaN(t) && t >= since && t <= until;
  });
  const total = mine.length;
  if (!total) return { total: 0 };

  const byHour = new Array(24).fill(0);
  const byDow = new Array(7).fill(0);
  const byMonth = new Array(12).fill(0); // calendar month index
  const dayCounts = new Map();
  const words = new Map();
  const emoji = new Map();
  const replyTargets = new Map();
  let replies = 0, images = 0, links = 0, quotes = 0, chars = 0, questions = 0, exclaims = 0,
    shouts = 0, lowerOnly = 0, apologies = 0, laughs = 0, swears = 0, hedges = 0, withText = 0;
  let longest = null, shortest = null;
  let oneWord = 0;

  for (const p of mine) {
    const d = new Date(p.createdAt);
    byHour[d.getHours()]++;
    byDow[d.getDay()]++;
    byMonth[d.getMonth()]++;
    bump(dayCounts, dayKey(d));
    if (p.isReply) { replies++; if (p.replyToDid) bump(replyTargets, p.replyToDid); }
    if (p.hasImage) images++;
    if (p.hasLink) links++;
    if (p.hasQuote) quotes++;
    const text = p.text || "";
    chars += text.length;
    if (!text.trim()) continue;
    withText++;
    if (!longest || text.length > longest.text.length) longest = p;
    if (!shortest || text.trim().length < shortest.text.trim().length) shortest = p;
    if (text.includes("?")) questions++;
    if (text.includes("!")) exclaims++;
    const letters = text.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 8 && letters === letters.toUpperCase()) shouts++;
    if (letters.length >= 4 && letters === letters.toLowerCase()) lowerOnly++;
    const lower = text.toLowerCase();
    if (/\b(sorry|apolog\w*|my bad)\b/.test(lower)) apologies++;
    if (/\b(lol|lmao|lmfao|haha\w*|rofl)\b/.test(lower)) laughs++;
    if (/\b(fuck\w*|shit\w*|damn|hell|ass|bullshit)\b/.test(lower)) swears++;
    if (/\b(maybe|perhaps|i think|i guess|kinda|sorta|probably|idk)\b/.test(lower)) hedges++;
    for (const m of text.match(EMOJI_RE) || []) bump(emoji, m);
    const toks = lower.replace(/https?:\/\/\S+/g, " ").replace(/[@#]\S+/g, " ").match(/[a-z][a-z'’]{2,}/g) || [];
    if (toks.length === 1) oneWord++;
    for (const w of toks) {
      const c = w.replace(/’/g, "'");
      if (!STOP.has(c)) bump(words, c);
    }
  }

  // Streaks, in local calendar days.
  const days = [...dayCounts.keys()].sort();
  let bestStreak = 0, run = 0, bestEnd = null, prev = null;
  let bestGap = 0, gapFrom = null, gapTo = null;
  for (const k of days) {
    const [y, m, dd] = k.split("-").map(Number);
    const cur = Date.UTC(y, m - 1, dd);
    if (prev !== null) {
      const diff = Math.round((cur - prev) / 86400000);
      if (diff === 1) run++;
      else {
        run = 1;
        if (diff - 1 > bestGap) { bestGap = diff - 1; gapTo = k; gapFrom = new Date(prev).toISOString().slice(0, 10); }
      }
    } else run = 1;
    if (run > bestStreak) { bestStreak = run; bestEnd = k; }
    prev = cur;
  }
  const busiestDay = top(dayCounts)[0];
  const peakHour = byHour.indexOf(Math.max(...byHour));
  const peakDow = byDow.indexOf(Math.max(...byDow));
  const quietDow = byDow.indexOf(Math.min(...byDow));
  const peakMonth = byMonth.indexOf(Math.max(...byMonth));
  const nightShare = (byHour.slice(0, 5).reduce((a, b) => a + b, 0)) / total;
  const replyShare = replies / total;
  const topWords = top(words, 5);
  const topEmoji = top(emoji, 3);
  const topReplies = top(replyTargets, 3);
  const posters = new Set(replyTargets.keys()).size;

  const stats = {
    total, replies, originals: total - replies, replyShare, images, links, quotes,
    avgLen: withText ? Math.round(chars / withText) : 0,
    questions, exclaims, shouts, lowerOnly, lowerShare: withText ? lowerOnly / withText : 0,
    apologies, laughs, swears, hedges, oneWord, withText,
    byHour, byDow, byMonth, peakHour, peakDow, quietDow, peakMonth, nightShare,
    busiestDay: busiestDay ? { day: busiestDay[0], count: busiestDay[1] } : null,
    activeDays: dayCounts.size, bestStreak, bestStreakEnd: bestEnd,
    bestGap, gapFrom, gapTo,
    perDay: total / Math.max(1, Math.round((until - since) / 86400000)),
    topWords, topEmoji, topReplies, replyPeople: posters,
    longest: longest && { text: longest.text, createdAt: longest.createdAt },
    shortest: shortest && { text: shortest.text, createdAt: shortest.createdAt },
  };
  stats.chronotype = chronotype(peakHour);
  stats.archetype = archetype(stats);
  stats.awards = awards(stats);
  return stats;
}

export function archetype(s) {
  if (s.replyShare > 0.75) return { name: "The Reply Guy (affectionate)", blurb: "Three of every four things you posted were a response to somebody. The timeline is a conversation and you are in all of it." };
  if (s.nightShare > 0.25) return { name: "The Nocturnal Menace", blurb: "A quarter of your year happened between midnight and 5am. Nobody is sure when you sleep, including you." };
  if (s.perDay >= 15) return { name: "The Firehose", blurb: "More than fifteen posts a day on average. The scroll bar on your profile has filed a complaint." };
  if (s.images / s.total > 0.3) return { name: "The Visual Essayist", blurb: "Nearly a third of your posts came with pictures. You show, you do not tell." };
  if (s.links / s.total > 0.3) return { name: "The Link Librarian", blurb: "You read the internet so everyone else can pretend they did." };
  if (s.questions / Math.max(1, s.withText) > 0.25) return { name: "The Interrogator", blurb: "A quarter of your posts asked a question. The answers, we assume, were mostly rude." };
  if (s.lowerShare > 0.6) return { name: "The Lowercase Mystic", blurb: "Capital letters are for people with more energy than you. The vibe is correct." };
  if (s.perDay < 0.5) return { name: "The Rare Sighting", blurb: "You post like a comet: seldom, and everybody looks up." };
  if (s.replyShare < 0.15) return { name: "The Town Crier", blurb: "You announce; you do not discuss. Replies are for other people." };
  return { name: "The Well-Rounded Poster", blurb: "No single flaw defines you. Suspiciously balanced. Check again next year." };
}

function pct(n) { return Math.round(n * 100) + "%"; }

export function awards(s) {
  const out = [];
  out.push({ icon: "🕰️", title: s.chronotype, line: `Your peak hour is ${hourLabel(s.peakHour)}. ${s.nightShare > 0.1 ? `${pct(s.nightShare)} of your posts land between midnight and 5am.` : "Mostly a daylight creature."}` });
  out.push({ icon: "💬", title: "Reply Guy Index", line: `${pct(s.replyShare)} of your posts were replies (${s.replies.toLocaleString()} of ${s.total.toLocaleString()}).` });
  out.push({ icon: "📅", title: `${DAYS[s.peakDow]} Person`, line: `${DAYS[s.peakDow]} was your day; ${DAYS[s.quietDow]} you mostly kept to yourself.` });
  if (s.busiestDay) out.push({ icon: "🌋", title: "Worst Day", line: `${s.busiestDay.day}: ${s.busiestDay.count} posts. Someone was wrong on the internet.` });
  out.push({ icon: "🔥", title: "Longest Streak", line: `${s.bestStreak} day${s.bestStreak === 1 ? "" : "s"} in a row${s.bestStreak > 1 ? `, ending ${s.bestStreakEnd}` : ""}.` });
  if (s.bestGap > 0) out.push({ icon: "🌵", title: "The Silence", line: `${s.bestGap} day${s.bestGap === 1 ? "" : "s"} of nothing (${s.gapFrom} → ${s.gapTo}). We assumed touching grass.` });
  if (s.topWords.length) out.push({ icon: "🔤", title: "Signature Word", line: `"${s.topWords[0][0]}", ${s.topWords[0][1].toLocaleString()} times.${s.topWords[1] ? ` Runners up: ${s.topWords.slice(1, 4).map((w) => w[0]).join(", ")}.` : ""}` });
  if (s.topEmoji.length) out.push({ icon: s.topEmoji[0][0], title: "Emoji of the Year", line: `${s.topEmoji.map((e) => `${e[0]} ×${e[1]}`).join("  ")}` });
  if (s.questions) out.push({ icon: "❓", title: "Question Mark Count", line: `${s.questions.toLocaleString()} posts asked something. ${s.exclaims.toLocaleString()} shouted with an exclamation mark.` });
  if (s.shouts) out.push({ icon: "📢", title: "Caps Lock Incidents", line: `${s.shouts} posts were ALL CAPS. The neighbours heard.` });
  if (s.laughs) out.push({ icon: "😂", title: "Laugh Track", line: `${s.laughs} posts contained lol / lmao / haha. Comedian or nervous, unclear.` });
  if (s.apologies) out.push({ icon: "🙇", title: "Apology Tour", line: `You said sorry in ${s.apologies} post${s.apologies === 1 ? "" : "s"}.` });
  if (s.swears) out.push({ icon: "🤬", title: "Potty Mouth", line: `${s.swears} posts needed a content warning of their own.` });
  if (s.hedges) out.push({ icon: "🤷", title: "Hedge Fund", line: `${s.hedges} posts hedged with "maybe", "I think", "idk" and friends.` });
  out.push({ icon: "📏", title: "Average Post", line: `${s.avgLen} characters. ${s.avgLen > 200 ? "A novelist." : s.avgLen < 60 ? "Brevity is your brand." : "Perfectly mid."}` });
  if (s.images) out.push({ icon: "🖼️", title: "Photo Dump", line: `${s.images.toLocaleString()} posts with pictures (${pct(s.images / s.total)}).` });
  if (s.links) out.push({ icon: "🔗", title: "Link Dealer", line: `${s.links.toLocaleString()} posts carried a link.` });
  return out;
}

// Post-record -> analyzer input. `value` is an app.bsky.feed.post record.
export function postFromRecord(value, uri) {
  if (!value || !value.createdAt) return null;
  const e = value.embed || {};
  const media = e.$type === "app.bsky.embed.recordWithMedia" ? e.media || {} : e;
  const replyUri = value.reply && value.reply.parent && value.reply.parent.uri;
  const m = replyUri && /^at:\/\/(did:[^/]+)\//.exec(replyUri);
  const linkFacet = (value.facets || []).some((f) => (f.features || []).some((x) => x.$type === "app.bsky.richtext.facet#link"));
  return {
    uri: uri || null,
    createdAt: value.createdAt,
    text: value.text || "",
    isReply: !!value.reply,
    replyToDid: m ? m[1] : null,
    hasImage: media.$type === "app.bsky.embed.images" || media.$type === "app.bsky.embed.video",
    hasLink: media.$type === "app.bsky.embed.external" || linkFacet,
    hasQuote: e.$type === "app.bsky.embed.record" || e.$type === "app.bsky.embed.recordWithMedia",
  };
}

export const monthName = (i) => MONTHS[i];

// Most engaging posts: engagement = likes + reposts + replies + quotes.
// `counts` is a Map uri -> {likes, reposts, replies, quotes}; posts without counts are skipped.
export function topEngaging(posts, counts, n = 3) {
  const score = (c) => c.likes + c.reposts + c.replies + c.quotes;
  return posts
    .filter((p) => p.uri && counts.has(p.uri))
    .map((p) => ({ post: p, counts: counts.get(p.uri), score: score(counts.get(p.uri)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.post.createdAt < b.post.createdAt ? 1 : -1))
    .slice(0, n);
}
