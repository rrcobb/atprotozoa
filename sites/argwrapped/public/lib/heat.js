// heat.js — pure scoring for argwrapped. No DOM, no network, so it's testable
// under node (tests/heat.test.mjs). An "argument" is a reply thread (one root
// post) where the account replied at least ARG_MIN_REPLIES times: that's a
// product decision, two replies is just a conversation.

export const ARG_MIN_REPLIES = 3;

// Phrases that mark someone digging in. Each hit is worth HOT_PHRASE points.
const HOT_PHRASES = [
  /\bbad faith\b/i, /\bstraw ?man/i, /\bgoal ?posts?\b/i, /\bnot what i said\b/i,
  /\bread (a book|the (article|thread|post|room))\b/i, /\blearn to read\b/i,
  /\bdid you (even )?read\b/i, /\byou clearly\b/i, /\bhow is that\b/i,
  /\bcope\b/i, /\bclown\b/i, /\bgrow up\b/i, /\btouch grass\b/i, /\bok(ay)? buddy\b/i,
  /\bwow\b/i, /\byikes\b/i, /\bnice try\b/i, /\bwhatever\b/i, /\bblock(ed|ing)?\b/i,
  /\bmuted?\b/i, /\bdisingenuous\b/i, /\bgaslight/i, /\bdunning.kruger\b/i,
  /\bfallacy\b/i, /\bwell,? actually\b/i, /\bciting\b/i, /\bsource\??\b/i,
  /\bnot an argument\b/i, /\bmissing the point\b/i, /\bmiss(ed|ing) the point\b/i,
  /\bmy point\b/i, /\bas i said\b/i, /\bagain,/i, /\bi already (said|told|explained)\b/i,
];
const HOT_PHRASE = 3;

const SWEARS = /\b(fuck\w*|shit\w*|bullshit|idiot|stupid|moron\w*|dumb\w*|asshole|ass|dipshit|pathetic|embarrassing|ridiculous|absurd)\b/gi;

export function lineHeat(text) {
  const t = String(text || "");
  if (!t) return { heat: 0, caps: 0, bangs: 0, swears: 0, phrases: [] };
  const words = t.match(/[A-Za-z']{3,}/g) || [];
  const caps = words.filter((w) => w.length >= 3 && w === w.toUpperCase() && !/^(LOL|LMAO|NYC|USA|CEO|FBI|CIA|NPC|AI|RIP|TBH|IMO|FYI)$/.test(w)).length;
  const bangs = (t.match(/!/g) || []).length + 2 * (t.match(/\?!|!\?/g) || []).length;
  const swears = (t.match(SWEARS) || []).length;
  const phrases = HOT_PHRASES.filter((re) => re.test(t)).map((re) => (t.match(re) || [""])[0].toLowerCase());
  const heat = Math.min(caps, 6) * 1.5 + Math.min(bangs, 6) + swears * 2 + phrases.length * HOT_PHRASE;
  return { heat, caps, bangs, swears, phrases };
}

// replies: [{ uri, text, createdAt, rootUri, parentUri, parentDid }]
// Returns every argument (thread with >= ARG_MIN_REPLIES of the account's
// replies), nothing dropped, sorted hottest first.
export function findArguments(replies, selfDid) {
  const byRoot = new Map();
  for (const r of replies) {
    if (!r.rootUri) continue;
    if (!byRoot.has(r.rootUri)) byRoot.set(r.rootUri, []);
    byRoot.get(r.rootUri).push(r);
  }
  const out = [];
  for (const [rootUri, rs] of byRoot) {
    if (rs.length < ARG_MIN_REPLIES) continue;
    rs.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    let heat = 0;
    const phrases = [];
    const opp = new Map();
    for (const r of rs) {
      const h = lineHeat(r.text);
      r.heat = h.heat;
      heat += h.heat;
      phrases.push(...h.phrases);
      if (r.parentDid && r.parentDid !== selfDid) opp.set(r.parentDid, (opp.get(r.parentDid) || 0) + 1);
    }
    heat += rs.length * 1.5; // every extra round is its own kind of heat
    const opponents = [...opp.entries()].sort((a, b) => b[1] - a[1]);
    const first = Date.parse(rs[0].createdAt), last = Date.parse(rs[rs.length - 1].createdAt);
    out.push({
      rootUri, replies: rs, heat: Math.round(heat * 10) / 10, phrases,
      opponents, spanMs: isFinite(last - first) ? last - first : 0,
      rootDid: rootUri.split("/")[2],
    });
  }
  return out.sort((a, b) => b.heat - a.heat);
}

export function verdict(stats) {
  const { args, hottest, signature, lateNight } = stats;
  if (!args) return { title: "The Peacekeeper", sub: "not one thread went three rounds. suspiciously healthy." };
  if (hottest && hottest.replies.length >= 15) return { title: "The Marathon Debater", sub: "you have gone more than fifteen rounds and you would do it again." };
  if (signature && signature.word === "actually") return { title: "The Well-Actually Guy", sub: "every thread is one correction away from a ten-reply chain." };
  if (lateNight >= 0.4) return { title: "The 2am Litigator", sub: "the best arguments happen when everyone sensible is asleep." };
  if (args >= 20) return { title: "The Reply Guy Supreme", sub: "twenty-plus threads of you insisting. the algorithm knows." };
  if (hottest && hottest.heat >= 40) return { title: "The Flamethrower", sub: "your hottest thread is genuinely upsetting to scroll." };
  return { title: "The Reluctant Combatant", sub: "you only argue when you have to. you have to a lot." };
}
