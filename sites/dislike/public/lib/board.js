// board.js — most-disliked posts, network-wide, with no server:
//   com.atproto.sync.listReposByCollection  -> every repo holding net.bisks.dislike
//   slingshot resolveMiniDoc                -> that repo's PDS
//   com.atproto.repo.listRecords            -> its dislikes (paged to exhaustion)
//   constellation (microcosm.js)            -> backlink count per disliked post
// then sort by count. Only accounts that wrote a dislike record appear.

import { backlinkCount } from "./microcosm.js";
import { COLLECTION } from "./dislikes.js";

const RELAYS = ["https://lightrail.microcosm.blue", "https://bsky.network"];
const SLINGSHOT = "https://slingshot.microcosm.blue/xrpc";
const APPVIEW = "https://public.api.bsky.app";
const SOURCE = `${COLLECTION}:subject.uri`;
const POOL = 8; // concurrent fetches: polite to PDSes / Constellation, nothing more

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
}

async function pool(items, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(POOL, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      try { await fn(item); } catch {}
    }
  }));
}

async function listDislikerDids() {
  let lastErr;
  for (const host of RELAYS) {
    try {
      const dids = [];
      let cursor = "";
      do {
        const u = new URL(`${host}/xrpc/com.atproto.sync.listReposByCollection`);
        u.searchParams.set("collection", COLLECTION);
        u.searchParams.set("limit", "1000");
        if (cursor) u.searchParams.set("cursor", cursor);
        const d = await jget(u);
        for (const r of d.repos || []) dids.push(r.did);
        cursor = d.cursor || "";
      } while (cursor);
      return dids;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function recordsOf(did) {
  const doc = await jget(`${SLINGSHOT}/com.bad-example.identity.resolveMiniDoc?identifier=${encodeURIComponent(did)}`);
  const pds = doc.pds.replace(/\/$/, "");
  const out = [];
  let cursor = "";
  do {
    const u = new URL(`${pds}/xrpc/com.atproto.repo.listRecords`);
    u.searchParams.set("repo", did);
    u.searchParams.set("collection", COLLECTION);
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const d = await jget(u);
    for (const rec of d.records || []) if (rec.value?.subject?.uri) out.push(rec.value.subject.uri);
    cursor = d.cursor || "";
  } while (cursor);
  return out;
}

// Returns [{ uri, count, post }] sorted most-disliked first. onStatus(msg) for progress.
export async function loadBoard(onStatus = () => {}) {
  onStatus("finding everyone who has disliked something…");
  const dids = await listDislikerDids();
  const seen = new Map(); // uri -> dislikes seen directly in repos (a lower bound)
  let done = 0;
  await pool(dids, async (did) => {
    try {
      for (const uri of await recordsOf(did)) seen.set(uri, (seen.get(uri) || 0) + 1);
    } finally {
      onStatus(`reading dislikes… ${++done}/${dids.length} accounts, ${seen.size} posts`);
    }
  });

  const rows = [...seen].map(([uri, local]) => ({ uri, count: local, post: null }));
  done = 0;
  await pool(rows, async (row) => {
    try {
      // Constellation sees the whole network's dislikes; our own walk is the
      // floor in case its index hasn't caught up with a brand-new record.
      row.count = Math.max(row.count, await backlinkCount(row.uri, SOURCE));
    } finally {
      onStatus(`counting… ${++done}/${rows.length} posts`);
    }
  });
  rows.sort((a, b) => b.count - a.count);

  // getPosts takes 25 uris per call (AppView limit)
  for (let i = 0; i < rows.length; i += 25) {
    const chunk = rows.slice(i, i + 25);
    try {
      const q = chunk.map((r) => "uris=" + encodeURIComponent(r.uri)).join("&");
      const posts = new Map(((await jget(`${APPVIEW}/xrpc/app.bsky.feed.getPosts?${q}`)).posts || []).map((p) => [p.uri, p]));
      for (const r of chunk) r.post = posts.get(r.uri) || null;
    } catch {}
  }
  return rows;
}
