// article.js — turn one account's posts into a wiki article. Pure functions, no
// DOM/network, so it runs under node (tests/article.test.mjs) and in the page.
//
// No language model is involved anywhere: every sentence is a template filled
// from counts and quotes taken out of the posts themselves. Only posting
// behaviour is described (when, how often, about what, with whom) — nothing
// about who someone "is" beyond what their own profile says.

const STOP = new Set(("a an and are as at be been but by can did do does for from had has have he her his i i'm im if in into is it it's its just me my no not of on or our she so than that the their them then there they this to too up us was we were what when which who will with would you your yours about all also am any because been being before could get got how like more most much now one only other out over really some still such than too very want way well why yes yeah see go going think know make good new people time say said said them these those through while should even back there's don't it's i'd i've i'll that's what's can't didn't doesn't isn't").split(/\s+/));

const DAY = 86400000;

export function wordsOf(text) {
  return (text.toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[@#]\S+/g, " ").match(/[a-z][a-z'’-]{2,}/g) || [])
    .map((w) => w.replace(/’/g, "'"));
}

// posts: [{ uri, value }] from getRepo. cluster: Map did -> {handle, displayName}.
export function analyze(posts, cluster = new Map(), selfDid = "") {
  const rows = posts
    .map((p) => ({ uri: p.uri, text: p.value.text || "", at: Date.parse(p.value.createdAt) || 0, v: p.value }))
    .filter((r) => r.at > 0)
    .sort((a, b) => a.at - b.at);
  const n = rows.length;
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  const months = new Map();
  const tags = new Map();
  const words = new Map();
  const mentions = new Map();
  let replies = 0, quotes = 0, images = 0, links = 0, questions = 0, shouting = 0, totalChars = 0, withAlt = 0, withMedia = 0;
  let longest = null;

  for (const r of rows) {
    const d = new Date(r.at);
    hours[d.getUTCHours()]++;
    weekdays[d.getUTCDay()]++;
    const mk = d.toISOString().slice(0, 7);
    months.set(mk, (months.get(mk) || 0) + 1);
    const v = r.v;
    if (v.reply) replies++;
    const emb = v.embed || {};
    const t = emb.$type || "";
    if (t.startsWith("app.bsky.embed.record")) quotes++;
    if (t === "app.bsky.embed.images") {
      images++;
      for (const im of emb.images || []) { withMedia++; if (im.alt) withAlt++; }
    }
    if (t === "app.bsky.embed.external") links++;
    for (const f of v.facets || []) {
      for (const ft of f.features || []) {
        if (ft.$type === "app.bsky.richtext.facet#tag") {
          const k = ft.tag.toLowerCase();
          tags.set(k, (tags.get(k) || 0) + 1);
        } else if (ft.$type === "app.bsky.richtext.facet#mention" && ft.did && ft.did !== selfDid) {
          mentions.set(ft.did, (mentions.get(ft.did) || 0) + 1);
        } else if (ft.$type === "app.bsky.richtext.facet#link") links++;
      }
    }
    if (v.reply && v.reply.parent && v.reply.parent.uri) {
      const m = /^at:\/\/(did:[^/]+)\//.exec(v.reply.parent.uri);
      if (m && m[1] !== selfDid) mentions.set(m[1], (mentions.get(m[1]) || 0) + 1);
    }
    if (r.text.includes("?")) questions++;
    const letters = r.text.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 12 && letters === letters.toUpperCase()) shouting++;
    totalChars += r.text.length;
    if (!v.reply && r.text.length >= 40 && (!longest || r.text.length > longest.text.length)) longest = r;
    for (const w of new Set(wordsOf(r.text))) if (!STOP.has(w)) words.set(w, (words.get(w) || 0) + 1);
  }

  const top = (m, k, min = 1) => [...m.entries()].filter((e) => e[1] >= min).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, k);
  const busiestMonth = top(months, 1)[0] || null;
  const peakHour = n ? hours.indexOf(Math.max(...hours)) : null;
  const peakDay = n ? weekdays.indexOf(Math.max(...weekdays)) : null;
  const first = rows[0] || null;
  const last = rows[n - 1] || null;
  const spanDays = n ? Math.max(1, Math.round((last.at - first.at) / DAY)) : 0;

  // "Associates": cluster members they reply to or mention most.
  const associates = top(mentions, 12)
    .filter(([did]) => cluster.has(did))
    .slice(0, 5)
    .map(([did, count]) => ({ did, count, ...cluster.get(did) }));

  // the three highest-volume words that appear in at least 3 posts
  const keywords = top(words, 8, 3);

  return {
    n, first, last, spanDays, hours, peakHour, peakDay, busiestMonth,
    replies, quotes, images, links, questions, shouting, withMedia, withAlt,
    avgChars: n ? Math.round(totalChars / n) : 0,
    perWeek: n ? Math.round((n / (spanDays / 7)) * 10) / 10 : 0,
    tags: top(tags, 6), keywords, associates, longest,
    months: [...months.entries()].sort(),
  };
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const date = (t) => new Date(t).toISOString().slice(0, 10);
const hh = (h) => String(h).padStart(2, "0") + ":00";
const list = (xs) => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);

function dayPart(h) {
  if (h < 5) return "the small hours";
  if (h < 12) return "the morning";
  if (h < 17) return "the afternoon";
  if (h < 22) return "the evening";
  return "late at night";
}

// Returns { infobox: [[label, value]], sections: [{ title, paragraphs: [string], quote?: {text, uri} }] }
// Strings are plain text; the page escapes them.
export function compose(profile, a) {
  const name = profile.displayName || profile.handle;
  const out = { infobox: [], sections: [] };
  const joined = profile.createdAt ? date(Date.parse(profile.createdAt)) : null;
  out.infobox.push(["Handle", "@" + profile.handle]);
  if (joined) out.infobox.push(["Account created", joined]);
  if (profile.followersCount != null) out.infobox.push(["Followers", String(profile.followersCount)]);
  if (profile.followsCount != null) out.infobox.push(["Following", String(profile.followsCount)]);
  if (a.n) {
    out.infobox.push(["Posts on record", String(a.n)]);
    out.infobox.push(["First post", date(a.first.at)]);
    out.infobox.push(["Typical hour (UTC)", hh(a.peakHour)]);
  }

  const lead = [];
  if (!a.n) {
    lead.push(`${name} (@${profile.handle}) is a Bluesky account with no public posts on record. This article is a stub.`);
    out.sections.push({ title: "", paragraphs: lead });
    return out;
  }
  lead.push(`${name} (@${profile.handle}) is a Bluesky poster with ${a.n} public posts on record, the earliest dated ${date(a.first.at)} and the latest ${date(a.last.at)}.`);
  if (profile.description) lead.push(`Their profile describes them in their own words as: “${profile.description.replace(/\s+/g, " ").trim()}”`);
  out.sections.push({ title: "", paragraphs: lead });

  const rhythm = [];
  rhythm.push(`Over ${a.spanDays} days the account averages ${a.perWeek} posts a week. Activity peaks in ${dayPart(a.peakHour)} (most often around ${hh(a.peakHour)} UTC) and most often on ${DAYS[a.peakDay]}s.`);
  if (a.busiestMonth) rhythm.push(`The busiest month on record is ${a.busiestMonth[0]}, with ${a.busiestMonth[1]} posts.`);
  out.sections.push({ title: "Posting pattern", paragraphs: rhythm });

  const style = [];
  const rp = pct(a.replies, a.n);
  const kind = rp >= 60 ? "primarily a replier" : rp >= 30 ? "an even mix of original posts and replies" : "mostly original posts rather than replies";
  style.push(`${rp}% of posts are replies, making the account ${kind}. Posts run ${a.avgChars} characters on average.`);
  const bits = [];
  if (a.images) bits.push(`${pct(a.images, a.n)}% carry images`);
  if (a.links) bits.push(`${pct(a.links, a.n)}% share a link`);
  if (a.quotes) bits.push(`${pct(a.quotes, a.n)}% quote another post`);
  if (a.questions) bits.push(`${pct(a.questions, a.n)}% ask a question`);
  if (bits.length) style.push(`By format, ${list(bits)}.`);
  if (a.withMedia) style.push(`Alt text is attached to ${pct(a.withAlt, a.withMedia)}% of images.`);
  if (a.shouting >= 3) style.push(`${a.shouting} posts are written entirely in capitals.`);
  out.sections.push({ title: "Style", paragraphs: style });

  if (a.keywords.length || a.tags.length) {
    const t = [];
    if (a.keywords.length) t.push(`Words that recur across posts include ${list(a.keywords.map(([w]) => w))}.`);
    if (a.tags.length) t.push(`Hashtags used: ${list(a.tags.map(([w, c]) => `#${w}${c > 1 ? ` (×${c})` : ""}`))}.`);
    out.sections.push({ title: "Recurring topics", paragraphs: t });
  }

  if (a.associates.length) {
    out.sections.push({
      title: "Associates",
      paragraphs: [`Within this cluster, ${name} most often replies to or mentions ${list(a.associates.map((x) => `@${x.handle} (${x.count})`))}.`],
    });
  }

  if (a.longest) {
    out.sections.push({
      title: "Notable post",
      paragraphs: [`The longest original post on record, dated ${date(a.longest.at)}:`],
      quote: { text: a.longest.text, uri: a.longest.uri },
    });
  }
  return out;
}

export function bskyUrl(uri) {
  const m = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(uri);
  return m ? `https://bsky.app/profile/${m[1]}/post/${m[2]}` : "";
}
