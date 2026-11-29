// scan.js — read the follow list of a user, then every follow's own public
// app.bsky.graph.block records, and tally how many of those follows block
// each account. Follows come from the public AppView (getFollows, paged to
// exhaustion — there's no bulk equivalent). Block records live in each
// follow's own repo, so they're read with com.atproto.repo.listRecords on that
// follow's PDS (100/page is the lexicon's own max, walked until the cursor
// runs out) rather than downloading whole repos with getRepo, which would drag
// every post and like along just to read one small collection.
import { jget, resolveDidDoc, pooledEach } from "./identity.js";

const PUB = "https://public.api.bsky.app/xrpc";
// Concurrent follows being scanned. Each one is its own PDS round trip chain;
// browsers allow ~6 connections per host and most follows share a handful of
// PDS hosts, so more than this just queues.
const SCAN_CONCURRENCY = 8;

export async function fetchFollows(did, onPage) {
  const out = [];
  let cursor = "";
  do {
    const qs = new URLSearchParams({ actor: did, limit: "100" });
    if (cursor) qs.set("cursor", cursor);
    const d = await jget(`${PUB}/app.bsky.graph.getFollows?${qs}`);
    for (const f of d.follows || []) out.push(f.did);
    cursor = d.cursor || "";
    if (onPage) onPage(out.length);
  } while (cursor);
  return out;
}

async function blocksOf(did) {
  const doc = await resolveDidDoc(did);
  if (!doc.pds) throw new Error(doc.reason || "no PDS");
  const base = doc.pds.replace(/\/$/, "");
  const subjects = new Set();
  let cursor = "";
  do {
    const qs = new URLSearchParams({ repo: did, collection: "app.bsky.graph.block", limit: "100" });
    if (cursor) qs.set("cursor", cursor);
    const d = await jget(`${base}/xrpc/com.atproto.repo.listRecords?${qs}`);
    for (const r of d.records || []) if (r.value && r.value.subject) subjects.add(r.value.subject);
    cursor = d.cursor || "";
  } while (cursor);
  return subjects;
}

/**
 * @param {string[]} follows DIDs to scan
 * @param {(done:number,total:number)=>void} onProgress
 * @returns {Promise<{counts: Map<string, number>, scanned: number, failed: number}>}
 */
export async function scanBlocks(follows, onProgress) {
  const counts = new Map();
  let done = 0, scanned = 0, failed = 0;
  await pooledEach(follows, SCAN_CONCURRENCY, async (did) => {
    try {
      for (const s of await blocksOf(did)) counts.set(s, (counts.get(s) || 0) + 1);
      scanned++;
    } catch {
      failed++; // deactivated account, PDS without CORS, timeout — reported, not fatal
    }
    onProgress(++done, follows.length);
  });
  return { counts, scanned, failed };
}

/** Accounts blocked by >= threshold scanned follows, most-blocked first. */
export function candidates(counts, threshold, exclude) {
  const out = [];
  for (const [did, n] of counts) if (n >= threshold && !exclude.has(did)) out.push({ did, n });
  out.sort((a, b) => b.n - a.n || (a.did < b.did ? -1 : 1));
  return out;
}

/** n -> how many accounts are blocked by exactly n follows (for the histogram). */
export function histogram(counts, exclude) {
  const h = new Map();
  for (const [did, n] of counts) if (!exclude.has(did)) h.set(n, (h.get(n) || 0) + 1);
  return h;
}

/** Title with the current local date and time, so every run gets a fresh one. */
export function listTitle(threshold, now = new Date()) {
  const p = (x) => String(x).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}`;
  return `Blocked by ${threshold}+ of my follows · ${stamp}`;
}
