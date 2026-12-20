// scan.js — pull "<word> week" phrases and #<word>week hashtags out of post
// text. Pure functions, no DOM, so tests/scan.test.mjs can call them directly.

// Words that precede "week" in ordinary speech ("this week", "last week",
// "second week") and so never name a theme.
const GENERIC = new Set((
  "a an the this that these those last next every each per one two three four five six seven eight nine ten " +
  "first second third fourth fifth final whole entire past coming previous following same another other any all " +
  "my your our his her their its whats what which that's half rest of in on for at by with within during over " +
  "work working short long good bad great big busy quiet slow rough hard crazy wild weird whole entire full mid " +
  "next-to couple few many several some no today tomorrow yesterday monday tuesday wednesday thursday friday " +
  "saturday sunday week weeks and or but so if when until till since than then about after before this-past " +
  "i it is was be been are were has have had do did not just only even still also really very too much more less " +
  "most least like as from to up out off into per-week ive im its ill id weekly"
).split(/\s+/));

const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$/;

function isTheme(word) {
  const w = word.toLowerCase();
  if (GENERIC.has(w)) return false;
  if (/^\d+$/.test(w) || /^\d+(st|nd|rd|th)$/.test(w)) return false; // "2 week", "3rd week"
  if (MONTHS.test(w)) return false;
  if (w.length < 3) return false;
  return true;
}

// Returns [{ key, label, tag }] for each themed-week phrase in `text`.
// key is the lowercase word with no spaces ("catoidweek") so "#catoidweek"
// and "catoid week" merge into one theme.
export function findThemes(text) {
  const out = [];
  const seen = new Set();
  const add = (word, tag) => {
    if (!isTheme(word)) return;
    const key = word.toLowerCase().replace(/[’']/g, "") + "week";
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, label: word + " week", tag });
  };
  for (const m of text.matchAll(/#([\p{L}\p{N}_]+?)week\b/giu)) add(m[1], true);
  for (const m of text.matchAll(/(?<![#\w])([\p{L}\p{N}][\p{L}\p{N}'’-]*)\s+week\b(?!s)/giu)) add(m[1], false);
  return out;
}

// Groups themes across posts: { key, label, count, tagged, first, last,
// people: Set, posts: [{uri, text, at}] }, ordered by first appearance.
// `posts` is [{ uri, text, at, handle }].
export function groupThemes(posts) {
  const by = new Map();
  for (const p of posts) {
    for (const t of findThemes(p.text)) {
      let g = by.get(t.key);
      if (!g) {
        g = { key: t.key, label: t.label, count: 0, tagged: 0, first: p.at, last: p.at, people: new Set(), posts: [] };
        by.set(t.key, g);
      }
      g.count++;
      if (t.tag) g.tagged++;
      if (p.at < g.first) g.first = p.at;
      if (p.at > g.last) g.last = p.at;
      g.people.add(p.handle);
      g.posts.push(p);
    }
  }
  for (const g of by.values()) g.posts.sort((a, b) => (a.at < b.at ? -1 : 1));
  return [...by.values()].sort((a, b) => (a.first < b.first ? -1 : 1));
}
