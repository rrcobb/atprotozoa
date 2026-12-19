// labels.js — read the simcluster labels off the mods.ver.ooo labeler (through
// this site's /api/labels relay) and reduce the raw label stream to "who
// carries which label right now". Pure functions are exported separately so
// tests/labels.test.mjs can exercise them without a browser.

export const LABEL_MEMBER = "simcluster";
export const LABEL_FRIEND = "simcluster-friends";

// Bluesky's starter pack builder holds at most 150 accounts, so bigger sets
// are split across several packs of this size.
export const PACK_SIZE = 150;

// Walk the relay to exhaustion: the cursor comes back empty on the last page.
// The extra guard only stops a cursor that fails to advance from looping forever.
export async function fetchLabels(onPage, fetchFn = fetch) {
  const all = [];
  let cursor = "0";
  let pages = 0;
  for (;;) {
    const r = await fetchFn(`/api/labels?cursor=${encodeURIComponent(cursor)}`);
    if (!r.ok) throw new Error(`label relay failed (${r.status})`);
    const j = await r.json();
    all.push(...(j.labels || []));
    pages++;
    if (onPage) onPage(pages, all.length);
    if (!j.cursor || j.cursor === cursor) break;
    cursor = j.cursor;
  }
  return all;
}

// Latest event per (account, label value) wins; a negation or an expired label
// removes it. Returns Map<did, { did, vals: Set, since: {val: iso} }>.
export function activeLabels(labels, now = Date.now()) {
  const latest = new Map(); // "did|val" -> label
  const first = new Map(); // "did|val" -> earliest non-neg cts
  for (const l of labels) {
    const k = `${l.uri}|${l.val}`;
    const cur = latest.get(k);
    if (!cur || l.cts >= cur.cts) latest.set(k, l);
    if (!l.neg && (!first.has(k) || l.cts < first.get(k))) first.set(k, l.cts);
  }
  const out = new Map();
  for (const [k, l] of latest) {
    if (l.neg) continue;
    if (l.exp && Date.parse(l.exp) <= now) continue;
    let e = out.get(l.uri);
    if (!e) out.set(l.uri, (e = { did: l.uri, vals: new Set(), since: {} }));
    e.vals.add(l.val);
    e.since[l.val] = first.get(k) || l.cts;
  }
  return out;
}

export const monthKey = (iso) => iso.slice(0, 7); // "2026-12"
export function monthName(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" }) + " " + y;
}

// Accounts for a pack: carrying one of `vals`, and (unless month is "all")
// first labeled in that month. Oldest label first.
export function select(active, vals, month) {
  const rows = [];
  for (const e of active.values()) {
    const hits = [...vals].filter((v) => e.vals.has(v));
    if (!hits.length) continue;
    const since = hits.map((v) => e.since[v]).sort()[0];
    if (month !== "all" && monthKey(since) !== month) continue;
    rows.push({ did: e.did, since, member: e.vals.has(LABEL_MEMBER) });
  }
  return rows.sort((a, b) => a.since.localeCompare(b.since));
}

export function chunk(items, size = PACK_SIZE) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Months that appear in the data, newest first, always including `current`.
export function monthsPresent(active, current) {
  const s = new Set([current]);
  for (const e of active.values()) for (const v of Object.values(e.since)) s.add(monthKey(v));
  return [...s].sort().reverse();
}

// A, B, … Z, AA, AB, … for pack suffixes.
export function blockLetter(i) {
  let s = "";
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

// Packs for `rows` (from select()). Not split: one run of packs for everyone.
// Split: accounts carrying the simcluster label go in "Cell Block A, B, …" and
// accounts carrying only simcluster-friends go in "Visiting Hours A, B, …".
// `title` is the month phrase, e.g. "December 2026" or "all time".
export function planPacks(rows, { split, title, month, includeFriends }) {
  const when = month === "all" ? "any time" : "in " + title;
  const dids = (rs) => rs.map((r) => r.did);
  if (!split) {
    const parts = chunk(dids(rows));
    return parts.map((d, i) => ({
      name: `simcluster · ${title}` + (parts.length > 1 ? ` · ${i + 1}/${parts.length}` : ""),
      description: `Accounts the mods.ver.ooo labeler marks as simcluster${includeFriends ? " or simcluster friends" : ""}, first labeled ${when}. Made with simpack.bisks.net.`,
      dids: d,
    }));
  }
  const groups = [
    { rs: rows.filter((r) => r.member), base: "Cell Block", what: "simcluster" },
    { rs: rows.filter((r) => !r.member), base: "Visiting Hours", what: "simcluster friends" },
  ];
  const out = [];
  for (const g of groups) {
    chunk(dids(g.rs)).forEach((d, i) => out.push({
      name: `${g.base} ${blockLetter(i)} · ${title}`,
      description: `Accounts the mods.ver.ooo labeler marks as ${g.what}, first labeled ${when}. Made with simpack.bisks.net.`,
      dids: d,
    }));
  }
  return out;
}
