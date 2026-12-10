// store.js — the wardrobe lives in the signed-in person's own repo, as records in
// five collections:
//   net.bisks.wardrobe.item    one per garment (name, slot, color, default style, wash-after)
//   net.bisks.wardrobe.rule    one per rule (requires / avoid / requiresSlot / avoidSlot / rest / notOn / style ...)
//   net.bisks.wardrobe.wear    one per garment worn on a date (+ the styling used)
//   net.bisks.wardrobe.wash    one per garment washed on a date
//   net.bisks.wardrobe.config  one record, rkey "self": rotation/calendar settings
// Reading is public (listRecords, no grant). Writing goes through applyWrites,
// covered by the repo: grants in oauth.js. Signed out, the same API runs against
// an in-memory sample closet so the page is usable before anyone logs in.

import { dpopFetch } from "./oauth.js";

const NS = "net.bisks.wardrobe";
export const COLL = { item: `${NS}.item`, rule: `${NS}.rule`, wear: `${NS}.wear`, wash: `${NS}.wash`, config: `${NS}.config` };

// applyWrites accepts at most 200 writes per call on a stock PDS; stay well under.
const WRITES_PER_CALL = 100;

const B32 = "234567abcdefghijklmnopqrstuvwxyz";
let lastTid = 0;
export function tid() {
  let t = Math.max(Date.now() * 1000, lastTid + 1);
  lastTid = t;
  let s = "";
  for (let i = 0; i < 11; i++) { s = B32[t % 32] + s; t = Math.floor(t / 32); }
  const clock = Math.floor(Math.random() * 1024);
  return s + B32[Math.floor(clock / 32)] + B32[clock % 32];
}

export const DEFAULT_CONFIG = {
  mode: "indefinite", horizon: 28, rotationDays: 7, repeats: 12,
  slots: ["top", "bottom", "shoes"], laundryDays: [0],
};

const xrpc = (pds, m) => `${pds.replace(/\/$/, "")}/xrpc/${m}`;

async function listAll(session, collection) {
  const rows = [];
  let cursor;
  do { // pages until the PDS returns no cursor: all of the collection, however long
    const q = new URLSearchParams({ repo: session.did, collection, limit: "100" });
    if (cursor) q.set("cursor", cursor);
    const res = await fetch(`${xrpc(session.pdsUrl, "com.atproto.repo.listRecords")}?${q}`);
    if (!res.ok) throw new Error(`could not read ${collection} (${res.status})`);
    const j = await res.json();
    for (const r of j.records) rows.push({ id: r.uri.split("/").pop(), ...r.value });
    cursor = j.cursor;
  } while (cursor);
  return rows;
}

const byCreated = (a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || ""));

export async function load(session) {
  const [items, rules, wears, washes, configs] = await Promise.all(
    ["item", "rule", "wear", "wash", "config"].map((k) => listAll(session, COLL[k])));
  const cfg = configs.find((c) => c.id === "self") || {};
  return {
    items: items.sort(byCreated),
    rules: rules.sort(byCreated),
    wears, washes,
    config: { ...DEFAULT_CONFIG, ...strip(cfg) },
    hasConfig: configs.some((c) => c.id === "self"),
  };
}

const strip = ({ id, $type, ...rest }) => rest;

async function applyWrites(session, writes) {
  for (let i = 0; i < writes.length; i += WRITES_PER_CALL) {
    const res = await dpopFetch(session, xrpc(session.pdsUrl, "com.atproto.repo.applyWrites"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repo: session.did, validate: false, writes: writes.slice(i, i + WRITES_PER_CALL) }),
    });
    if (!res.ok) throw new Error(`could not save to your PDS (${res.status}): ${(await res.text()).slice(0, 160)}`);
  }
}

const T = "com.atproto.repo.applyWrites";
export const op = {
  create: (k, id, value) => ({ $type: `${T}#create`, collection: COLL[k], rkey: id, value: { $type: COLL[k], ...value } }),
  update: (k, id, value) => ({ $type: `${T}#update`, collection: COLL[k], rkey: id, value: { $type: COLL[k], ...value } }),
  remove: (k, id) => ({ $type: `${T}#delete`, collection: COLL[k], rkey: id }),
};

// Persist a batch of ops. `session` null = guest: nothing to persist.
export async function commit(session, ops) {
  if (!session || !ops.length) return;
  await applyWrites(session, ops);
}

// --- a sample closet for signed-out visitors ----------------------------------

export function sample() {
  const now = new Date().toISOString();
  const mk = (name, slot, color, style, washAfter) => ({ id: tid(), name, slot, color, style: style || "", washAfter, active: true, createdAt: now });
  const items = [
    mk("white oxford", "top", "white", "tucked"), mk("navy tee", "top", "navy", "french tuck"),
    mk("grey henley", "top", "grey", "untucked"), mk("striped breton", "top", "navy", "untucked"),
    mk("olive overshirt", "top", "olive", "untucked"), mk("black tee", "top", "black", "french tuck"),
    mk("rust knit", "top", "rust", "untucked"), mk("linen shirt", "top", "cream", "untucked"),
    mk("indigo jeans", "bottom", "indigo", "", 5), mk("khaki chinos", "bottom", "khaki", "", 4),
    mk("black trousers", "bottom", "black", "", 4),
    mk("white sneakers", "shoes", "white"), mk("brown loafers", "shoes", "brown"),
    mk("tan field jacket", "outer", "tan"),
  ];
  const id = (n) => items.find((i) => i.name === n).id;
  const mkr = (r) => ({ id: tid(), createdAt: now, ...r });
  const rules = [
    mkr({ kind: "avoid", a: id("black tee"), b: id("khaki chinos") }),
    mkr({ kind: "requires", a: id("black trousers"), b: id("brown loafers") }),
    mkr({ kind: "rest", a: id("white sneakers"), n: 1 }),
    mkr({ kind: "style", a: id("navy tee"), style: "untucked", b: id("khaki chinos") }),
    mkr({ kind: "notOn", a: id("white oxford"), days: [0, 6] }),
    mkr({ kind: "requiresSlot", a: id("rust knit"), slot: "outer" }),
    mkr({ kind: "avoidColor", colorA: "navy", colorB: "black" }),
  ];
  return { items, rules, wears: [], washes: [], config: { ...DEFAULT_CONFIG } };
}
