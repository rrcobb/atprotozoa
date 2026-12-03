// stats.js — pure logic: moot dates, durations, reply threads, overlap.

const B32 = "234567abcdefghijklmnopqrstuvwxyz";
const DAY = 86400000;

// A PDS-made record key is a TID: 13 base32-sortable chars of microseconds
// since the epoch. Returns ms, or null if rkey isn't a TID.
export function tidToMs(rkey) {
  if (typeof rkey !== "string" || rkey.length !== 13) return null;
  let v = 0n;
  for (const ch of rkey) {
    const i = B32.indexOf(ch);
    if (i < 0) return null;
    v = (v << 5n) | BigInt(i);
  }
  const ms = Number((v >> 10n) / 1000n);
  if (ms < Date.UTC(2022, 0, 1) || ms > Date.now() + DAY) return null; // Bluesky launched 2022
  return ms;
}

// mine: Map<did, ms I followed them>. theirs: Map<did, ms they followed me>.
// followers: Set<did>. A moot became one on the later of the two follows; if
// their follow date is unknown it falls back to mine and is flagged approx.
export function computeMoots(mine, followers, theirs) {
  const out = [];
  for (const [did, myMs] of mine) {
    if (!followers.has(did)) continue;
    const t = theirs.get(did);
    const known = typeof t === "number";
    out.push({ did, ms: known ? Math.max(myMs, t) : myMs, approx: !known });
  }
  return out;
}

export const daysBetween = (fromMs, toMs) => Math.max(0, Math.floor((toMs - fromMs) / DAY));

// "3y 2mo", "5 months", "12 days" — whole-day counts to a readable span.
export function humanSpan(days) {
  if (days < 1) return "today";
  if (days < 60) return days + (days === 1 ? " day" : " days");
  const months = Math.floor(days / 30.4375);
  if (months < 24) return months + " months";
  const y = Math.floor(days / 365.25);
  const mo = Math.floor((days - y * 365.25) / 30.4375);
  return y + "y" + (mo ? " " + mo + "mo" : "");
}

// moots: [{did, ms, approx}] -> overall numbers + per-year counts.
export function mootSummary(moots, now = Date.now()) {
  if (!moots.length) return { count: 0, perYear: [], byAge: [] };
  const byAge = [...moots].sort((a, b) => a.ms - b.ms).map((m) => ({ ...m, days: daysBetween(m.ms, now) }));
  const ds = byAge.map((m) => m.days);
  const mid = Math.floor(ds.length / 2);
  const median = ds.length % 2 ? ds[mid] : Math.round((ds[mid - 1] + ds[mid]) / 2);
  const mean = Math.round(ds.reduce((s, d) => s + d, 0) / ds.length);
  const years = new Map();
  for (const m of moots) {
    const y = new Date(m.ms).getUTCFullYear();
    years.set(y, (years.get(y) || 0) + 1);
  }
  const perYear = [...years.entries()].sort((a, b) => a[0] - b[0]);
  return { count: moots.length, oldest: byAge[0], newest: byAge[byAge.length - 1], median, mean, perYear, byAge };
}

// posts: [{uri, value}] from the poster's repo. Groups the poster's replies by
// thread root. Returns threads sorted by how many replies the poster wrote in
// them: [{root, rootDid, replies, first, last, partners: Set<did>}].
export function replyThreads(posts) {
  const by = new Map();
  for (const p of posts) {
    const r = p.value && p.value.reply;
    if (!r || !r.root || !r.root.uri) continue;
    const ms = Date.parse(p.value.createdAt);
    let t = by.get(r.root.uri);
    if (!t) {
      t = { root: r.root.uri, rootDid: r.root.uri.split("/")[2], replies: 0, first: Infinity, last: 0, partners: new Set() };
      by.set(r.root.uri, t);
    }
    t.replies++;
    if (Number.isFinite(ms)) { t.first = Math.min(t.first, ms); t.last = Math.max(t.last, ms); }
    if (r.parent && r.parent.uri) t.partners.add(r.parent.uri.split("/")[2]);
  }
  return [...by.values()].sort((a, b) => b.replies - a.replies || b.last - a.last);
}

// a, b: Map<did, {ms}> of each person's moots. Returns dids in both, with the
// date each became a moot with each person, longest-standing (with both) first.
export function commonMoots(a, b) {
  const out = [];
  for (const [did, ma] of a) {
    const mb = b.get(did);
    if (mb) out.push({ did, msA: ma.ms, msB: mb.ms, approx: !!(ma.approx || mb.approx) });
  }
  return out.sort((x, y) => Math.max(x.msA, x.msB) - Math.max(y.msA, y.msB));
}

// "@a.b", "at://…", bsky.app/profile/x URLs -> bare handle or did.
export function cleanHandle(raw) {
  return (raw || "").trim().replace(/^@/, "").replace(/^at:\/\//, "").replace(/^https?:\/\/(bsky\.app\/profile\/)?/, "").split("/")[0].replace(/^@/, "");
}
