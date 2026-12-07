// papers.js — finds and reads net.bisks.protoxiv.paper records. No server:
// the relay's listReposByCollection names every repo that holds one, each
// repo's own PDS lists them, and Jetstream keeps the list live. Fan-out shape
// copied from sites/catspace/public/lib/global-index.js.

export const COLLECTION = "net.bisks.protoxiv.paper";
const RELAY = "https://bsky.network";
const PLC = "https://plc.directory";
const JETSTREAM = `wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=${COLLECTION}`;
// How many repos' PDSes we talk to at once: a browser connection-budget limit,
// not a limit on how many repos are read.
const CONCURRENCY = 6;

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const idCache = new Map();
export async function resolveIdentity(did) {
  if (idCache.has(did)) return idCache.get(did);
  const p = (async () => {
    try {
      let doc = null;
      if (did.startsWith("did:plc:")) doc = await getJson(`${PLC}/${did}`);
      else if (did.startsWith("did:web:")) {
        doc = await getJson(`https://${did.slice(8).replace(/:/g, "/")}/.well-known/did.json`);
      }
      const svc = (doc?.service || []).find((s) => s.id === "#atproto_pds" || s.type === "AtprotoPersonalDataServer");
      const aka = (doc?.alsoKnownAs || []).find((a) => typeof a === "string" && a.startsWith("at://"));
      return {
        did,
        pds: typeof svc?.serviceEndpoint === "string" ? svc.serviceEndpoint.replace(/\/$/, "") : null,
        handle: aka ? aka.slice(5) : did,
      };
    } catch (_) {
      return { did, pds: null, handle: did };
    }
  })();
  idCache.set(did, p);
  return p;
}

export function recordUrl(identity, rkey) {
  const q = new URLSearchParams({ repo: identity.did, collection: COLLECTION, rkey });
  return `${identity.pds}/xrpc/com.atproto.repo.getRecord?${q}`;
}

function toPaper(identity, uriOrRkey, value) {
  if (!value || typeof value !== "object" || typeof value.title !== "string") return null;
  const rkey = uriOrRkey.split("/").pop();
  const ms = Date.parse(value.createdAt || "");
  return {
    did: identity.did,
    handle: identity.handle,
    rkey,
    uri: `at://${identity.did}/${COLLECTION}/${rkey}`,
    title: value.title,
    authors: Array.isArray(value.authors) ? value.authors.filter((a) => typeof a === "string") : [],
    abstract: typeof value.abstract === "string" ? value.abstract : "",
    categories: Array.isArray(value.categories) ? value.categories.filter((c) => typeof c === "string") : [],
    typst: typeof value.typst === "string" ? value.typst : "",
    createdAt: Number.isFinite(ms) ? ms : 0,
  };
}

export async function getPaper(did, rkey) {
  const id = await resolveIdentity(did);
  if (!id.pds) throw new Error("could not resolve that author's PDS");
  const data = await getJson(recordUrl(id, rkey));
  const paper = toPaper(id, rkey, data.value);
  if (!paper) throw new Error("that record is not a protoxiv paper");
  return paper;
}

// Every paper in one repo, paged until the PDS returns no cursor.
async function repoPapers(did) {
  const id = await resolveIdentity(did);
  if (!id.pds) return [];
  const out = [];
  let cursor;
  do {
    const q = new URLSearchParams({ repo: did, collection: COLLECTION, limit: "100" });
    if (cursor) q.set("cursor", cursor);
    const data = await getJson(`${id.pds}/xrpc/com.atproto.repo.listRecords?${q}`);
    for (const r of data.records || []) {
      const p = toPaper(id, r.uri, r.value);
      if (p) out.push(p);
    }
    cursor = data.cursor;
  } while (cursor);
  return out;
}

// Starts the backfill and the live stream. `onPaper(paper)` fires for every
// paper found; `onDelete(uri)` when one is withdrawn; `onStatus(text, done)`
// for progress. Returns a stop() function.
export function watchPapers({ onPaper, onDelete, onStatus }) {
  let stopped = false;
  let socket = null;
  let retry = 1000;

  const connect = () => {
    if (stopped) return;
    socket = new WebSocket(JETSTREAM);
    socket.onopen = () => { retry = 1000; };
    socket.onmessage = async (ev) => {
      let e;
      try { e = JSON.parse(ev.data); } catch (_) { return; }
      const c = e.commit;
      if (e.kind !== "commit" || !c || c.collection !== COLLECTION) return;
      const uri = `at://${e.did}/${COLLECTION}/${c.rkey}`;
      if (c.operation === "delete") return onDelete(uri);
      const id = await resolveIdentity(e.did);
      const p = toPaper(id, c.rkey, c.record);
      if (p) onPaper(p);
    };
    socket.onclose = () => {
      if (stopped) return;
      setTimeout(connect, retry);
      retry = Math.min(retry * 2, 30000);
    };
    socket.onerror = () => { try { socket.close(); } catch (_) {} };
  };

  (async () => {
    connect();
    const dids = [];
    let cursor;
    try {
      do {
        const q = new URLSearchParams({ collection: COLLECTION, limit: "1000" });
        if (cursor) q.set("cursor", cursor);
        const data = await getJson(`${RELAY}/xrpc/com.atproto.sync.listReposByCollection?${q}`);
        for (const r of data.repos || []) if (r?.did) dids.push(r.did);
        cursor = data.cursor;
        if (stopped) return;
      } while (cursor);
    } catch (err) {
      onStatus(`couldn't list repos from the relay (${err.message}); showing live submissions only`, true);
      return;
    }
    let done = 0;
    onStatus(`reading ${dids.length} repo${dids.length === 1 ? "" : "s"}…`, false);
    const queue = dids.slice();
    const worker = async () => {
      while (queue.length && !stopped) {
        const did = queue.shift();
        try {
          for (const p of await repoPapers(did)) onPaper(p);
        } catch (_) {
          // one unreachable PDS shouldn't hide everyone else's papers
        }
        done++;
        onStatus(`read ${done} of ${dids.length} repos`, done === dids.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, dids.length) }, worker));
    if (!dids.length) onStatus("", true);
  })();

  return () => {
    stopped = true;
    try { socket?.close(); } catch (_) {}
  };
}

export async function submitPaper(session, dpopFetch, paper) {
  const res = await dpopFetch(session, `${session.pdsUrl.replace(/\/$/, "")}/xrpc/com.atproto.repo.createRecord`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      repo: session.did,
      collection: COLLECTION,
      record: { $type: COLLECTION, ...paper, createdAt: new Date().toISOString() },
    }),
  });
  if (!res.ok) throw new Error(`submit failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return j.uri.split("/").pop();
}

export async function withdrawPaper(session, dpopFetch, rkey) {
  const res = await dpopFetch(session, `${session.pdsUrl.replace(/\/$/, "")}/xrpc/com.atproto.repo.deleteRecord`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repo: session.did, collection: COLLECTION, rkey }),
  });
  if (!res.ok) throw new Error(`withdraw failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}
