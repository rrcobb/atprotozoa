// Loads every app.bsky.feed.post record of one account. Primary path: the
// whole repo in one getRepo request (lib/car.js). Fallback if that fails
// (non-CORS PDS, malformed CAR): page com.atproto.repo.listRecords on the
// PDS until the cursor comes back empty — no page cap.
import { fetchRepoRecordsWithKeys } from "./car.js";
import { resolvePds } from "./identity.js";

const PUB = "https://public.api.bsky.app/xrpc";

export async function resolveDid(input) {
  const a = String(input || "").trim().replace(/^@/, "").replace(/^at:\/\//, "").split("/")[0];
  if (!a) throw new Error("enter a handle");
  if (a.startsWith("did:")) return a;
  const r = await fetch(`${PUB}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(a)}`);
  if (!r.ok) throw new Error(`couldn't resolve "${a}"`);
  const d = await r.json();
  if (!d.did) throw new Error(`couldn't resolve "${a}"`);
  return d.did;
}

export async function loadPosts(did, onProgress) {
  const pds = await resolvePds(did);
  if (!pds) throw new Error("couldn't find that account's PDS");
  try {
    const { records, bytes } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", onProgress);
    return { records, via: `whole repo, ${(bytes / 1048576).toFixed(1)} MB` };
  } catch (e) {
    onProgress(`repo download failed (${e.message}); paging listRecords instead...`);
  }
  const records = [];
  let cursor = "";
  for (;;) {
    const u = new URL(pds.replace(/\/$/, "") + "/xrpc/com.atproto.repo.listRecords");
    u.searchParams.set("repo", did);
    u.searchParams.set("collection", "app.bsky.feed.post");
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const r = await fetch(u);
    if (!r.ok) throw new Error("listRecords failed: " + r.status);
    const d = await r.json();
    for (const x of d.records || []) records.push({ uri: x.uri, value: x.value });
    onProgress(`paging records... ${records.length}`);
    if (!d.cursor || !(d.records || []).length) break;
    cursor = d.cursor;
  }
  return { records, via: "paged listRecords" };
}
