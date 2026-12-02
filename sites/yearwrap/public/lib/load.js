// load.js — get every post record for a handle. Primary path: one
// com.atproto.sync.getRepo download from the account's own PDS (lib/car.js, no
// page limit). Fallback if that fails (non-CORS PDS, oversized repo, bad CAR):
// com.atproto.repo.listRecords walked until the cursor comes back empty.

import { fetchRepoRecordsWithKeys } from "./car.js";
import { resolvePds } from "./identity.js";

const PUB = "https://public.api.bsky.app/xrpc";

export function normalizeHandle(s) {
  return String(s || "").trim().replace(/^@+/, "").replace(/^at:\/\//, "").toLowerCase();
}

export async function resolveProfile(input) {
  const h = normalizeHandle(input);
  if (!h) throw new Error("type a handle first");
  const r = await fetch(`${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(h)}`);
  if (!r.ok) throw new Error(r.status === 400 ? `couldn't find "${h}"` : `profile lookup failed (HTTP ${r.status})`);
  return r.json();
}

async function listAll(pds, did, onProgress) {
  const out = [];
  let cursor;
  // Walk to exhaustion: stop only when the server returns no cursor.
  do {
    const u = `${pds.replace(/\/$/, "")}/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(did)}&collection=app.bsky.feed.post&limit=100${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`;
    const r = await fetch(u);
    if (!r.ok) throw new Error(`listRecords HTTP ${r.status}`);
    const j = await r.json();
    for (const rec of j.records || []) out.push({ uri: rec.uri, value: rec.value });
    cursor = j.cursor;
    if (onProgress) onProgress(`paging records... ${out.length} so far`);
  } while (cursor);
  return out;
}

export async function loadPostRecords(did, onProgress) {
  const pds = await resolvePds(did);
  if (!pds) throw new Error("couldn't find this account's PDS");
  try {
    const { records } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", onProgress);
    return records.map((r) => ({ uri: r.uri, value: r.value }));
  } catch (e) {
    if (onProgress) onProgress("repo download failed, paging instead...");
    return listAll(pds, did, onProgress);
  }
}

// at:// uri -> { likes, reposts, replies, quotes } from the AppView, 25 posts per
// getPosts call, every call run (4 at a time, a politeness limit) until all uris are
// covered. Posts the AppView no longer serves (deleted, blocked) are just absent.
export async function engagementFor(uris, onProgress) {
  const out = new Map();
  const batches = [];
  for (let i = 0; i < uris.length; i += 25) batches.push(uris.slice(i, i + 25));
  let next = 0, done = 0;
  async function worker() {
    while (next < batches.length) {
      const b = batches[next++];
      try {
        const r = await fetch(`${PUB}/app.bsky.feed.getPosts?${b.map((u) => "uris=" + encodeURIComponent(u)).join("&")}`);
        if (r.ok) for (const p of (await r.json()).posts || []) {
          out.set(p.uri, { likes: p.likeCount || 0, reposts: p.repostCount || 0, replies: p.replyCount || 0, quotes: p.quoteCount || 0 });
        }
      } catch (_) {}
      done++;
      if (onProgress && done % 5 === 0) onProgress(`counting likes... ${Math.min(done * 25, uris.length).toLocaleString()} / ${uris.length.toLocaleString()} posts`);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}

// DID -> profile for up to N dids (getProfiles takes 25 at a time).
export async function profilesFor(dids) {
  const out = new Map();
  for (let i = 0; i < dids.length; i += 25) {
    try {
      const q = dids.slice(i, i + 25).map((d) => "actors=" + encodeURIComponent(d)).join("&");
      const r = await fetch(`${PUB}/app.bsky.actor.getProfiles?${q}`);
      if (!r.ok) continue;
      for (const p of (await r.json()).profiles || []) out.set(p.did, p);
    } catch (_) {}
  }
  return out;
}
