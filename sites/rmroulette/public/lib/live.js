// live.js — live mode: the decoy "files" are real records in the player's own
// PDS, in the sandbox collection net.bisks.rmrf.file. Seeding creates them,
// a shot deletes one for real. Nothing outside that collection is touched
// (the OAuth scope wouldn't allow it).

import { FILES, COLLECTION, rkeyFor, recordFor, TIMEOUT_S } from "./game.js";

const base = (s) => s.pdsUrl.replace(/\/$/, "");

async function xrpcPost(session, dpopFetch, nsid, body, signal) {
  const res = await dpopFetch(session, `${base(session)}/xrpc/${nsid}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`${nsid}: ${res.status} ${t.slice(0, 200)}`);
  }
  return res.json().catch(() => ({}));
}

// All decoys currently in the repo. listRecords is public, so no auth needed.
// Paged to exhaustion (the collection only ever holds FILES.length records,
// but the cursor loop doesn't rely on that).
export async function listFiles(session) {
  const out = [];
  let cursor = "";
  do {
    const u = new URL(`${base(session)}/xrpc/com.atproto.repo.listRecords`);
    u.searchParams.set("repo", session.did);
    u.searchParams.set("collection", COLLECTION);
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const res = await fetch(u);
    if (!res.ok) throw new Error(`listRecords: ${res.status}`);
    const j = await res.json();
    for (const r of j.records || []) out.push({ rkey: r.uri.split("/").pop(), value: r.value });
    cursor = j.cursor || "";
  } while (cursor);
  return out;
}

// Create whichever decoys are missing. Returns how many were written.
export async function restock(session, dpopFetch) {
  const have = new Set((await listFiles(session)).map((r) => r.rkey));
  const now = new Date().toISOString();
  const writes = [];
  FILES.forEach((f, i) => {
    const rkey = rkeyFor(i);
    if (!have.has(rkey)) writes.push({ $type: "com.atproto.repo.applyWrites#create", collection: COLLECTION, rkey, value: recordFor(f, now) });
  });
  if (writes.length) await xrpcPost(session, dpopFetch, "com.atproto.repo.applyWrites", { repo: session.did, writes });
  return writes.length;
}

// `timeout 30 rm -rf`: the delete request is abandoned after TIMEOUT_S.
export async function rmrf(session, dpopFetch, rkey) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_S * 1000);
  try {
    await xrpcPost(session, dpopFetch, "com.atproto.repo.deleteRecord", { repo: session.did, collection: COLLECTION, rkey }, ac.signal);
  } finally {
    clearTimeout(timer);
  }
}
