// modlist.js — keep ONE app.bsky.graph.list (purpose #modlist) on the signed-in
// user's own PDS in sync with the current scan. The list lives at a fixed rkey,
// so every run rewrites the same list: putRecord refreshes the title/description,
// listitems already present are left alone, new ones are added and ones that no
// longer qualify are deleted, all in applyWrites chunks.
const APPLY_WRITES_CHUNK = 190; // atproto caps applyWrites at 200 writes/request
export const LIST_RKEY = "blockquorum";
// Bluesky PDS write limit per account: 5,000 points/hour, 35,000/day; create = 3,
// update = 2, delete = 1 (https://bsky.network/docs/rate-limits/). That's 1,666
// new list items an hour. Going over gets the account rate-limited, so one run
// spends at most this much and leaves the rest for a run an hour later.
export const HOURLY_POINTS = 5000;
const POINTS = { create: 3, delete: 1 };
const LIST_UPDATE_POINTS = 2; // the putRecord that refreshes the title
export const MAX_CREATES_PER_HOUR = Math.floor((HOURLY_POINTS - LIST_UPDATE_POINTS) / POINTS.create);

async function post(session, dpopFetch, base, method, body) {
  const r = await dpopFetch(session, `${base}/xrpc/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const scopeHint = /scope|permission|auth/i.test(out.message || out.error || "")
      ? " (if this keeps happening, sign out and sign in again to grant update access)" : "";
    throw new Error((out.message || `${method} failed (${r.status})`) + scopeHint);
  }
  return out;
}

// Every listitem in the repo that points at listUri, paged until the cursor is empty.
async function existingItems(base, did, listUri) {
  const items = new Map(); // subject did -> rkey (duplicates go in `dupes`)
  const dupes = [];
  let cursor = "";
  do {
    const u = new URL(`${base}/xrpc/com.atproto.repo.listRecords`);
    u.searchParams.set("repo", did);
    u.searchParams.set("collection", "app.bsky.graph.listitem");
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const r = await fetch(u);
    if (!r.ok) throw new Error(`reading the existing list failed (${r.status})`);
    const j = await r.json();
    for (const rec of j.records || []) {
      if (rec.value.list !== listUri) continue;
      const rkey = rec.uri.split("/").pop();
      if (items.has(rec.value.subject)) dupes.push(rkey); else items.set(rec.value.subject, rkey);
    }
    cursor = j.cursor || "";
  } while (cursor);
  return { items, dupes };
}

export async function syncModList(session, dpopFetch, { name, description, memberDids }, onStep) {
  const base = session.pdsUrl.replace(/\/$/, "");
  const wanted = new Set(memberDids.filter((d) => d !== session.did));
  const listUri = `at://${session.did}/app.bsky.graph.list/${LIST_RKEY}`;

  // Keep the original createdAt if the list already exists.
  let createdAt = new Date().toISOString();
  let existed = false;
  const g = await fetch(`${base}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(session.did)}&collection=app.bsky.graph.list&rkey=${LIST_RKEY}`);
  if (g.ok) { existed = true; createdAt = (await g.json()).value?.createdAt || createdAt; }

  onStep(existed ? "updating the list…" : "creating the list…");
  await post(session, dpopFetch, base, "com.atproto.repo.putRecord", {
    repo: session.did, collection: "app.bsky.graph.list", rkey: LIST_RKEY,
    record: { $type: "app.bsky.graph.list", purpose: "app.bsky.graph.defs#modlist", name, description, createdAt },
  });

  onStep("reading what's already on the list…");
  const { items, dupes } = await existingItems(base, session.did, listUri);
  const now = new Date().toISOString();
  const writes = [];
  for (const did of wanted) {
    if (!items.has(did)) writes.push({
      $type: "com.atproto.repo.applyWrites#create", collection: "app.bsky.graph.listitem",
      value: { $type: "app.bsky.graph.listitem", subject: did, list: listUri, createdAt: now },
    });
  }
  let removed = 0;
  for (const [did, rkey] of items) {
    if (!wanted.has(did)) { removed++; writes.push({ $type: "com.atproto.repo.applyWrites#delete", collection: "app.bsky.graph.listitem", rkey }); }
  }
  for (const rkey of dupes) writes.push({ $type: "com.atproto.repo.applyWrites#delete", collection: "app.bsky.graph.listitem", rkey });
  // Deletes are cheap and go first; then as many creates as the hourly budget allows.
  writes.sort((a, b) => Number(a.$type.endsWith("#create")) - Number(b.$type.endsWith("#create")));
  let spent = LIST_UPDATE_POINTS;
  let allowed = 0;
  for (const w of writes) {
    const cost = w.$type.endsWith("#create") ? POINTS.create : POINTS.delete;
    if (spent + cost > HOURLY_POINTS) break;
    spent += cost; allowed++;
  }
  const deferred = writes.length - allowed;
  const wantedNew = writes.filter((w) => w.$type.endsWith("#create")).length;
  const todo = writes.slice(0, allowed);
  const added = todo.filter((w) => w.$type.endsWith("#create")).length;

  for (let i = 0; i < todo.length; i += APPLY_WRITES_CHUNK) {
    onStep(`syncing accounts… ${i} / ${todo.length}`);
    try {
      await post(session, dpopFetch, base, "com.atproto.repo.applyWrites", { repo: session.did, writes: todo.slice(i, i + APPLY_WRITES_CHUNK) });
    } catch (e) { throw new Error(`list saved, but syncing accounts stopped at ${i} of ${todo.length}: ${e.message}. Wait an hour and run it again; it picks up where it left off.`); }
  }

  return {
    listUri, existed, added, removed: todo.length - added,
    deferred, kept: wanted.size - wantedNew, count: wanted.size - (wantedNew - added),
    url: `https://bsky.app/profile/${session.handle || session.did}/lists/${LIST_RKEY}`,
  };
}
