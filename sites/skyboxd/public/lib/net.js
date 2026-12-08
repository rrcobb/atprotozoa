// net.js — everything skyboxd fetches. Constellation finds the logs, Slingshot
// serves them, Wikipedia/Wikidata supply the films, the AppView supplies faces.
import { backlinkRecords, backlinkCount, SOURCES } from "./microcosm.js";
import { COLLECTION, LOG_SOURCE, filmUri, isFilmDescription, yearFromDescription, normHandle } from "./logic.js";
import { dpopFetch } from "./oauth.js";

const SLINGSHOT = "https://slingshot.microcosm.blue/xrpc";
const APPVIEW = "https://public.api.bsky.app/xrpc";
const WIKI = "https://en.wikipedia.org/w/api.php";
const WIKIDATA = "https://www.wikidata.org/w/api.php";
const JETSTREAM = "wss://jetstream2.us-east.bsky.network/subscribe";

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

// Run fn over items with at most n in flight; results keep input order.
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// --- identity -----------------------------------------------------------------

const idCache = new Map();
export async function resolveIdentity(input) {
  const id = input.startsWith("did:") ? input : normHandle(input);
  if (idCache.has(id)) return idCache.get(id);
  let doc = null;
  for (const nsid of ["blue.microcosm.identity.resolveMiniDoc", "com.bad-example.identity.resolveMiniDoc"]) {
    try { doc = await jget(`${SLINGSHOT}/${nsid}?identifier=${encodeURIComponent(id)}`); break; } catch {}
  }
  if (!doc) {
    // Fallback: AppView for the DID, plc.directory for the PDS.
    const did = id.startsWith("did:") ? id : (await jget(`${APPVIEW}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(id)}`)).did;
    const d = await jget(did.startsWith("did:web:") ? `https://${did.slice(8)}/.well-known/did.json` : `https://plc.directory/${did}`);
    const pds = (d.service || []).find((s) => s.id === "#atproto_pds")?.serviceEndpoint;
    const handle = (d.alsoKnownAs || []).find((a) => a.startsWith("at://"))?.slice(5) || did;
    doc = { did, handle, pds };
  }
  if (!doc.pds) throw new Error("couldn't find that account's PDS");
  idCache.set(id, doc);
  idCache.set(doc.did, doc);
  return doc;
}

const profCache = new Map();
export async function getProfiles(dids) {
  const need = [...new Set(dids)].filter((d) => !profCache.has(d));
  const chunks = [];
  for (let i = 0; i < need.length; i += 25) chunks.push(need.slice(i, i + 25));
  await pool(chunks, 4, async (c) => {
    try {
      const q = c.map((d) => `actors=${encodeURIComponent(d)}`).join("&");
      const d = await jget(`${APPVIEW}/app.bsky.actor.getProfiles?${q}`);
      for (const p of d.profiles || []) profCache.set(p.did, p);
    } catch {}
  });
  return profCache;
}

// Everyone `did` follows, to exhaustion (getFollows has no bulk equivalent).
export async function getFollows(did) {
  const out = new Set();
  let cursor = "";
  for (let page = 0; page < 400; page++) { // runaway backstop: 400 x 100 = 40,000 follows
    const d = await jget(`${APPVIEW}/app.bsky.graph.getFollows?actor=${encodeURIComponent(did)}&limit=100${cursor ? `&cursor=${cursor}` : ""}`);
    for (const f of d.follows || []) out.add(f.did);
    cursor = d.cursor;
    if (!cursor || !(d.follows || []).length) break;
  }
  return out;
}

// --- films --------------------------------------------------------------------

export async function searchFilms(q) {
  const u = new URL(WIKI);
  const p = {
    action: "query", format: "json", origin: "*", generator: "search",
    gsrsearch: `${q} film`, gsrlimit: "20",
    prop: "pageimages|pageprops|description", piprop: "thumbnail", pilicense: "any", pithumbsize: "200", ppprop: "wikibase_item",
  };
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  const d = await jget(u);
  const pages = Object.values(d.query?.pages || {}).sort((a, b) => a.index - b.index);
  return pages
    .filter((pg) => pg.pageprops?.wikibase_item && isFilmDescription(pg.description))
    .map((pg) => ({
      qid: pg.pageprops.wikibase_item,
      uri: filmUri(pg.pageprops.wikibase_item),
      title: pg.title.replace(/\s*\((\d{4} )?film\)$/i, ""),
      year: yearFromDescription(pg.description),
      description: pg.description,
      poster: pg.thumbnail?.source || "",
    }));
}

export async function loadFilm(qid) {
  const u = new URL(WIKIDATA);
  for (const [k, v] of Object.entries({ action: "wbgetentities", ids: qid, props: "labels|descriptions|sitelinks", sitefilter: "enwiki", languages: "en", format: "json", origin: "*" })) u.searchParams.set(k, v);
  const ent = (await jget(u)).entities?.[qid];
  if (!ent || ent.missing !== undefined) throw new Error("no such film");
  const wikiTitle = ent.sitelinks?.enwiki?.title;
  const film = {
    qid, uri: filmUri(qid),
    title: (wikiTitle || ent.labels?.en?.value || qid).replace(/\s*\((\d{4} )?film\)$/i, ""),
    description: ent.descriptions?.en?.value || "",
    year: yearFromDescription(ent.descriptions?.en?.value),
    poster: "", extract: "", wikiUrl: wikiTitle ? `https://en.wikipedia.org/wiki/${encodeURIComponent(wikiTitle.replace(/ /g, "_"))}` : "",
  };
  if (wikiTitle) {
    try {
      const w = new URL(WIKI);
      for (const [k, v] of Object.entries({ action: "query", format: "json", origin: "*", titles: wikiTitle, prop: "pageimages|extracts", piprop: "thumbnail", pilicense: "any", pithumbsize: "300", exintro: "1", explaintext: "1" })) w.searchParams.set(k, v);
      const pg = Object.values((await jget(w)).query?.pages || {})[0];
      film.poster = pg?.thumbnail?.source || "";
      film.extract = (pg?.extract || "").split("\n")[0];
    } catch {}
  }
  return film;
}

// --- logs ---------------------------------------------------------------------

async function getRecord(did, collection, rkey, pds) {
  try {
    return await jget(`${SLINGSHOT}/com.atproto.repo.getRecord?repo=${did}&collection=${collection}&rkey=${rkey}`);
  } catch {
    if (!pds) throw new Error("record unavailable");
    return jget(`${pds}/xrpc/com.atproto.repo.getRecord?repo=${did}&collection=${collection}&rkey=${rkey}`);
  }
}

const asLog = (did, rkey, r) => ({ ...r.value, uri: r.uri || `at://${did}/${COLLECTION}/${rkey}`, cid: r.cid, did, rkey });

// Every log of one film, network-wide: Constellation lists the log records that
// link to the film URI, Slingshot hands each one back.
export async function fetchFilmLogs(uri, onStep) {
  const refs = await backlinkRecords(uri, LOG_SOURCE, { onStep });
  const got = await pool(refs, 8, async (ref) => {
    try { return asLog(ref.did, ref.rkey, await getRecord(ref.did, ref.collection, ref.rkey)); } catch { return null; }
  });
  return got.filter((l) => l && l.film?.uri === uri);
}

// One account's whole diary, straight from their PDS, page to exhaustion.
export async function fetchDiary(ident) {
  const out = [];
  let cursor = "";
  for (;;) {
    const u = new URL(`${ident.pds.replace(/\/$/, "")}/xrpc/com.atproto.repo.listRecords`);
    u.searchParams.set("repo", ident.did);
    u.searchParams.set("collection", COLLECTION);
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const d = await jget(u);
    for (const r of d.records || []) {
      if (r.value?.film?.uri) out.push(asLog(ident.did, r.uri.split("/").pop(), r));
    }
    cursor = d.cursor;
    if (!cursor || !(d.records || []).length) break;
  }
  return out;
}

// Pages can show hundreds of logs, each wanting a count. Constellation gets at
// most 6 of these in flight at once so the browser's connection pool isn't the
// thing that's slow.
let inflight = 0;
const waiting = [];
export async function likeCount(uri) {
  if (inflight >= 6) await new Promise((r) => waiting.push(r));
  inflight++;
  try { return await backlinkCount(uri, SOURCES.likers); } catch { return 0; }
  finally { inflight--; waiting.shift()?.(); }
}

// The like record by `did` on `uri`, if any (Constellation gives its rkey).
export async function findMyLike(did, uri) {
  const recs = await backlinkRecords(uri, SOURCES.likers);
  return recs.find((r) => r.did === did) || null;
}

// --- writes -------------------------------------------------------------------

async function xrpcWrite(session, method, body) {
  const r = await dpopFetch(session, `${session.pdsUrl.replace(/\/$/, "")}/xrpc/com.atproto.repo.${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} failed (${r.status}): ${(await r.text().catch(() => "")).slice(0, 200)}`);
  return r.json();
}

export async function createLog(session, record) {
  const res = await xrpcWrite(session, "createRecord", { repo: session.did, collection: COLLECTION, record });
  return { ...record, uri: res.uri, cid: res.cid, did: session.did, rkey: res.uri.split("/").pop() };
}
export const deleteLog = (session, rkey) =>
  xrpcWrite(session, "deleteRecord", { repo: session.did, collection: COLLECTION, rkey });
export const createLike = (session, log) =>
  xrpcWrite(session, "createRecord", {
    repo: session.did, collection: "app.bsky.feed.like",
    record: { $type: "app.bsky.feed.like", subject: { uri: log.uri, cid: log.cid }, createdAt: new Date().toISOString() },
  });
export const deleteLike = (session, rkey) =>
  xrpcWrite(session, "deleteRecord", { repo: session.did, collection: "app.bsky.feed.like", rkey });

// --- live feed ----------------------------------------------------------------

// New logs from anywhere, via Jetstream. Replays the last few hours on connect
// so the feed isn't empty. Returns a close function.
export function watchLogs(onLog, replayHours = 12) {
  let ws, closed = false;
  const open = () => {
    const u = new URL(JETSTREAM);
    u.searchParams.set("wantedCollections", COLLECTION);
    u.searchParams.set("cursor", String((Date.now() - replayHours * 3600e3) * 1000));
    ws = new WebSocket(u);
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data);
        if (m.kind === "commit" && m.commit?.operation === "create" && m.commit.record?.film?.uri) {
          onLog(asLog(m.did, m.commit.rkey, { value: m.commit.record, cid: m.commit.cid }));
        }
      } catch {}
    };
    ws.onclose = () => { if (!closed) setTimeout(open, 3000); };
  };
  open();
  return () => { closed = true; try { ws.close(); } catch {} };
}
