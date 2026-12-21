// likedrought — sign in, download your own repo once (com.atproto.sync.getRepo),
// pull every follow and every like out of it, and list the accounts you follow
// ordered by how long since you last liked a post of theirs (longest first;
// accounts you've never liked come first of all). Each row has an unfollow button
// that deletes the follow record from your repo.
import {
  getSession, clearSession, login, completeLoginIfCallback, dpopFetch,
} from "./oauth.js";
import { fetchRepoRecordsWithKeys } from "./car.js";

const PUBLIC_API = "https://public.api.bsky.app";
const $ = (id) => document.getElementById(id);
const cleanHandle = (s) => s.trim().replace(/^@+/, "").toLowerCase();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let session = null;
let rows = []; // { did, followUri, rkey, lastLike (ms | null), likeCount, profile, state }

function setMsg(id, text, err) {
  const el = $(id);
  el.textContent = text || "";
  el.className = "msg" + (err ? " err" : "");
}

// --- reading the repo --------------------------------------------------------

// Fallback when getRepo fails (CORS-hostile PDS, oversize, malformed CAR):
// page listRecords until the cursor comes back empty — no page cap.
async function listAll(pds, did, collection, onProgress) {
  const out = [];
  let cursor = null;
  do {
    const u = new URL(pds.replace(/\/$/, "") + "/xrpc/com.atproto.repo.listRecords");
    u.searchParams.set("repo", did);
    u.searchParams.set("collection", collection);
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const r = await fetch(u);
    if (!r.ok) throw new Error(`listRecords ${collection} failed (${r.status})`);
    const j = await r.json();
    for (const rec of j.records || []) out.push({ uri: rec.uri, value: rec.value });
    cursor = j.cursor || null;
    onProgress(`reading ${collection.split(".").pop()}s… ${out.length}`);
  } while (cursor);
  return out;
}

async function loadRecords(onProgress) {
  const types = ["app.bsky.graph.follow", "app.bsky.feed.like"];
  try {
    const { records } = await fetchRepoRecordsWithKeys(session.pdsUrl, session.did, types, onProgress);
    return {
      follows: records.filter((r) => r.value.$type === types[0]),
      likes: records.filter((r) => r.value.$type === types[1]),
    };
  } catch (e) {
    onProgress(`repo download failed (${e.message}); paging records instead…`);
    return {
      follows: await listAll(session.pdsUrl, session.did, types[0], onProgress),
      likes: await listAll(session.pdsUrl, session.did, types[1], onProgress),
    };
  }
}

function didOfUri(uri) {
  const m = /^at:\/\/(did:[^/]+)\//.exec(uri || "");
  return m ? m[1] : null;
}

function buildRows(follows, likes) {
  const last = new Map(), count = new Map();
  for (const l of likes) {
    const did = didOfUri(l.value?.subject?.uri);
    if (!did) continue;
    const t = Date.parse(l.value.createdAt);
    count.set(did, (count.get(did) || 0) + 1);
    if (!Number.isNaN(t) && t > (last.get(did) || 0)) last.set(did, t);
  }
  const out = [];
  const seen = new Set();
  for (const f of follows) {
    const did = f.value?.subject;
    if (!did || seen.has(did)) continue;
    seen.add(did);
    out.push({
      did, followUri: f.uri, rkey: f.uri.split("/").pop(),
      lastLike: last.get(did) || null, likeCount: count.get(did) || 0,
      profile: null, state: "",
    });
  }
  // Never-liked first, then oldest last-like first.
  out.sort((a, b) => (a.lastLike ?? -1) - (b.lastLike ?? -1));
  return out;
}

async function loadProfiles(list) {
  for (let i = 0; i < list.length; i += 25) {
    const chunk = list.slice(i, i + 25);
    try {
      const u = new URL(PUBLIC_API + "/xrpc/app.bsky.actor.getProfiles");
      for (const r of chunk) u.searchParams.append("actors", r.did);
      const res = await fetch(u);
      if (!res.ok) continue;
      const byDid = new Map(((await res.json()).profiles || []).map((p) => [p.did, p]));
      for (const r of chunk) r.profile = byDid.get(r.did) || null;
    } catch {}
    render();
  }
}

// --- rendering ---------------------------------------------------------------

function ago(ms) {
  const days = Math.floor((Date.now() - ms) / 86400000);
  if (days < 1) return "today";
  if (days < 60) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${(days / 365).toFixed(1)} years ago`;
}

function render() {
  const ul = $("results");
  ul.innerHTML = "";
  for (const r of rows) {
    const li = document.createElement("li");
    const handle = r.profile?.handle || r.did;
    const name = r.profile?.displayName || handle;
    const when = r.lastLike
      ? `last liked ${ago(r.lastLike)} · ${r.likeCount} like${r.likeCount === 1 ? "" : "s"} total`
      : "never liked";
    li.innerHTML =
      `<div class="who"><a class="name" href="https://bsky.app/profile/${esc(r.did)}" target="_blank" rel="noopener">${esc(name)}</a>` +
      `<span class="coll">@${esc(handle)}</span></div>` +
      `<span class="when ${r.lastLike ? "dim" : "bad"}">${esc(when)}</span>`;
    const btn = document.createElement("button");
    btn.className = "unfollow";
    btn.textContent = r.state === "done" ? "unfollowed" : r.state === "busy" ? "…" : "Unfollow";
    btn.disabled = r.state === "busy" || r.state === "done";
    btn.addEventListener("click", () => unfollow(r));
    li.appendChild(btn);
    if (r.state === "err") {
      const e = document.createElement("div");
      e.className = "msg err";
      e.textContent = r.err;
      li.appendChild(e);
    }
    if (r.state === "done") li.classList.add("gone");
    ul.appendChild(li);
  }
}

async function unfollow(r) {
  r.state = "busy"; render();
  try {
    const res = await dpopFetch(session, `${session.pdsUrl.replace(/\/$/, "")}/xrpc/com.atproto.repo.deleteRecord`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo: session.did, collection: "app.bsky.graph.follow", rkey: r.rkey }),
    });
    if (!res.ok) throw new Error(`deleteRecord failed (${res.status}) ${(await res.text().catch(() => "")).slice(0, 160)}`);
    r.state = "done";
  } catch (e) {
    r.state = "err"; r.err = e.message;
  }
  render();
  const left = rows.filter((x) => x.state !== "done").length;
  setMsg("listMsg", `following ${left} account${left === 1 ? "" : "s"}`);
}

// --- flow --------------------------------------------------------------------

async function loadList() {
  $("results").innerHTML = "";
  setMsg("listMsg", "reading your repo…");
  try {
    const { follows, likes } = await loadRecords((t) => setMsg("listMsg", t));
    rows = buildRows(follows, likes);
    setMsg("listMsg", `following ${rows.length} account${rows.length === 1 ? "" : "s"} · ${likes.length} likes read`);
    render();
    loadProfiles(rows);
  } catch (e) {
    setMsg("listMsg", e.message, true);
  }
}

function showSignedIn() {
  $("signedOut").hidden = true;
  $("signedIn").hidden = false;
  $("meName").textContent = "@" + session.handle;
  $("listBox").hidden = false;
}

async function startLogin() {
  const h = cleanHandle($("myHandle").value);
  if (!h) return setMsg("signinMsg", "enter your handle", true);
  setMsg("signinMsg", "redirecting to your PDS…");
  try { await login(h); } catch (e) { setMsg("signinMsg", e.message, true); }
}

async function init() {
  $("signinBtn").addEventListener("click", startLogin);
  $("myHandle").addEventListener("keydown", (e) => { if (e.key === "Enter") startLogin(); });
  $("signoutBtn").addEventListener("click", async () => { await clearSession(); location.reload(); });
  $("reloadBtn").addEventListener("click", loadList);
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    setMsg("signinMsg", e.message, true);
  }
  if (session) { showSignedIn(); loadList(); }
}
init();
