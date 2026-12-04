// scan.js — read who a user follows (public AppView getFollows, paged to
// exhaustion; there's no bulk equivalent), then each follow's own public
// app.bsky.graph.block records straight from their PDS (listRecords at the
// lexicon's 100/page max, walked until the cursor runs out; getRepo would drag
// every post along just to read one small collection). For each follow we keep
// only the blocked accounts that are ALSO among the user's follows.
import { jget, resolveDidDoc, pooledEach } from "./identity.js";

const PUB = "https://public.api.bsky.app/xrpc";
// Concurrent follows being scanned. Browsers allow ~6 connections per host and
// most follows share a handful of PDS hosts, so more than this just queues.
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
  const subjects = [];
  let total = 0;
  let cursor = "";
  do {
    const qs = new URLSearchParams({ repo: did, collection: "app.bsky.graph.block", limit: "100" });
    if (cursor) qs.set("cursor", cursor);
    const d = await jget(`${base}/xrpc/com.atproto.repo.listRecords?${qs}`);
    for (const r of d.records || []) {
      total++;
      if (r.value && r.value.subject) subjects.push(r.value.subject);
    }
    cursor = d.cursor || "";
  } while (cursor);
  return { subjects, total };
}

/**
 * @param {string[]} follows DIDs to scan
 * @returns {Promise<{rows: Map<string,{blocked:string[], total:number}>, failed: number}>}
 *   rows: blocker DID -> the other follows they block, and their total block count
 */
export async function scanBlocks(follows, onProgress) {
  const followSet = new Set(follows);
  const rows = new Map();
  let done = 0, failed = 0;
  await pooledEach(follows, SCAN_CONCURRENCY, async (did) => {
    try {
      const { subjects, total } = await blocksOf(did);
      const blocked = [...new Set(subjects)].filter((s) => followSet.has(s) && s !== did);
      rows.set(did, { blocked, total });
    } catch {
      failed++; // deactivated account, PDS without CORS, timeout — reported, not fatal
    }
    onProgress(++done, follows.length);
  });
  return { rows, failed };
}

/** Blockers ranked by how many of the user's follows they block (ties: total blocks, then DID). */
export function rank(rows) {
  const out = [];
  for (const [did, r] of rows) out.push({ did, n: r.blocked.length, total: r.total, blocked: r.blocked });
  out.sort((a, b) => b.n - a.n || b.total - a.total || (a.did < b.did ? -1 : 1));
  return out;
}

/** The reverse view: follows ranked by how many of the user's other follows block them (ties: DID). */
export function rankBlocked(rows) {
  const by = new Map();
  for (const [did, r] of rows) for (const t of r.blocked) {
    if (!by.has(t)) by.set(t, []);
    by.get(t).push(did);
  }
  const out = [];
  for (const [did, blockers] of by) out.push({ did, n: blockers.length, blockers });
  out.sort((a, b) => b.n - a.n || (a.did < b.did ? -1 : 1));
  return out;
}
