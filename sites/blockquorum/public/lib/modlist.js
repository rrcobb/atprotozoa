// modlist.js — write a real app.bsky.graph.list (purpose #modlist) to the
// signed-in user's own PDS, then its listitems in applyWrites chunks. Copied
// from sites/listenheimer's public/lib/modlist.js, with progress reporting.
const APPLY_WRITES_CHUNK = 190; // atproto caps applyWrites at 200 writes/request

export async function createModList(session, dpopFetch, { name, description, memberDids }, onStep) {
  const base = session.pdsUrl.replace(/\/$/, "");
  const members = memberDids.filter((d) => d !== session.did);
  if (!members.length) throw new Error("nobody to add — nothing to list");
  const createdAt = new Date().toISOString();

  onStep("creating the list…");
  const res = await dpopFetch(session, `${base}/xrpc/com.atproto.repo.createRecord`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      repo: session.did,
      collection: "app.bsky.graph.list",
      record: { $type: "app.bsky.graph.list", purpose: "app.bsky.graph.defs#modlist", name, description, createdAt },
    }),
  });
  const list = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(list.message || `creating the list failed (${res.status})`);

  for (let i = 0; i < members.length; i += APPLY_WRITES_CHUNK) {
    onStep(`adding accounts… ${i} / ${members.length}`);
    const writes = members.slice(i, i + APPLY_WRITES_CHUNK).map((did) => ({
      $type: "com.atproto.repo.applyWrites#create",
      collection: "app.bsky.graph.listitem",
      value: { $type: "app.bsky.graph.listitem", subject: did, list: list.uri, createdAt },
    }));
    const r = await dpopFetch(session, `${base}/xrpc/com.atproto.repo.applyWrites`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repo: session.did, writes }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`list created, but adding accounts stopped at ${i}: ${body.message || r.status}`);
  }

  const rkey = list.uri.split("/").pop();
  return { listUri: list.uri, url: `https://bsky.app/profile/${session.handle || session.did}/lists/${rkey}`, count: members.length };
}
