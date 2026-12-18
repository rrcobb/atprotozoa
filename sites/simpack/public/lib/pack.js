// pack.js — write starter packs to the signed-in user's own PDS. A starter
// pack is three kinds of record: an app.bsky.graph.list (purpose
// #referencelist) holding the members as listitems, and the
// app.bsky.graph.starterpack record that points at that list.
// Each pack costs 3 points for the list, 3 for the starterpack and 3 per member
// against the 5,000-points/hour write budget — 150 members is about 460.

const APPLY_WRITES_CHUNK = 190; // atproto caps applyWrites at 200 writes/request

async function post(session, dpopFetch, base, method, body) {
  const r = await dpopFetch(session, `${base}/xrpc/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const hint = /scope|permission|auth/i.test(out.message || out.error || "")
      ? " (sign out and back in to grant starter pack access)" : "";
    throw new Error((out.message || `${method} failed (${r.status})`) + hint);
  }
  return out;
}

// packs: [{ name, description, dids }]. Returns [{ url, count, name }].
export async function createStarterPacks(session, dpopFetch, packs, onStep) {
  const base = session.pdsUrl.replace(/\/$/, "");
  const results = [];
  for (let i = 0; i < packs.length; i++) {
    const p = packs[i];
    const tag = packs.length > 1 ? ` (${i + 1}/${packs.length})` : "";
    const createdAt = new Date().toISOString();
    onStep(`creating the list${tag}…`);
    const list = await post(session, dpopFetch, base, "com.atproto.repo.createRecord", {
      repo: session.did,
      collection: "app.bsky.graph.list",
      record: { $type: "app.bsky.graph.list", purpose: "app.bsky.graph.defs#referencelist", name: p.name, description: p.description, createdAt },
    });
    const writes = p.dids.map((did) => ({
      $type: "com.atproto.repo.applyWrites#create",
      collection: "app.bsky.graph.listitem",
      value: { $type: "app.bsky.graph.listitem", subject: did, list: list.uri, createdAt },
    }));
    for (let j = 0; j < writes.length; j += APPLY_WRITES_CHUNK) {
      onStep(`adding accounts${tag}… ${j} / ${writes.length}`);
      await post(session, dpopFetch, base, "com.atproto.repo.applyWrites", { repo: session.did, writes: writes.slice(j, j + APPLY_WRITES_CHUNK) });
    }
    onStep(`creating the starter pack${tag}…`);
    const sp = await post(session, dpopFetch, base, "com.atproto.repo.createRecord", {
      repo: session.did,
      collection: "app.bsky.graph.starterpack",
      record: { $type: "app.bsky.graph.starterpack", name: p.name, description: p.description, list: list.uri, createdAt },
    });
    results.push({ name: p.name, count: p.dids.length, url: `https://bsky.app/starter-pack/${session.handle || session.did}/${sp.uri.split("/").pop()}` });
  }
  return results;
}
