// app.js — pfpswap. The list is the set of net.bisks.pfpswap.entry (roster
// spot + your color) and net.bisks.pfpswap.dot (one per person you drew)
// records in everyone's own repo. No backend: reads find repos via the relay's
// listReposByCollection, then read each repo's records from its own PDS.

import { login, getSession, clearSession, completeLoginIfCallback, dpopFetch } from "./lib/oauth.js";

const ENTRY = "net.bisks.pfpswap.entry";
const DOT = "net.bisks.pfpswap.dot";
const RELAY = "https://bsky.network";
const PLC = "https://plc.directory";
const APPVIEW = "https://public.api.bsky.app/xrpc";
const COLORS = ["#ff5d73", "#ff9f43", "#ffd93d", "#6bcb77", "#38d6c4", "#4d96ff", "#9b6bff", "#ff6bd6", "#f2f2f2"];
const CONCURRENCY = 6; // parallel PDS reads at once; each is a tiny listRecords, this just keeps the browser's connection pool sane

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let session = null;
let color = COLORS[0];
let sortMode = "fewest"; // fewest | name | joined
// did -> { did, color, note, createdAt, dots: Map(artistDid -> createdAt) }
let people = new Map();
let profiles = new Map(); // did -> { handle, displayName, avatar }
const pdsCache = new Map();

function setStatus(msg, err) {
  const el = $("status");
  el.textContent = msg || "";
  el.classList.toggle("err", !!err);
}

// --- reading -------------------------------------------------------------

async function getJson(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

async function resolvePds(did) {
  if (pdsCache.has(did)) return pdsCache.get(did);
  let doc = null;
  try {
    if (did.startsWith("did:plc:")) doc = await getJson(`${PLC}/${did}`);
    else if (did.startsWith("did:web:")) doc = await getJson(`https://${did.slice(8).replace(/:/g, "/")}/.well-known/did.json`);
  } catch (_) {}
  const svc = (doc?.service || []).find((s) => s.id === "#atproto_pds" || s.type === "AtprotoPersonalDataServer");
  const pds = svc?.serviceEndpoint || null;
  pdsCache.set(did, pds);
  return pds;
}

async function listRepos(collection) {
  const dids = [];
  let cursor = "";
  do { // pages of repos until the cursor runs out; there is no bulk alternative
    const q = new URLSearchParams({ collection, limit: "1000" });
    if (cursor) q.set("cursor", cursor);
    const d = await getJson(`${RELAY}/xrpc/com.atproto.sync.listReposByCollection?${q}`);
    for (const r of d.repos || []) dids.push(r.did);
    cursor = d.cursor || "";
  } while (cursor);
  return dids;
}

// Every record of one collection in one repo, paged until the cursor is empty.
async function listAll(pds, did, collection) {
  const out = [];
  let cursor = "";
  do {
    const q = new URLSearchParams({ repo: did, collection, limit: "100" });
    if (cursor) q.set("cursor", cursor);
    const d = await getJson(`${pds}/xrpc/com.atproto.repo.listRecords?${q}`);
    out.push(...(d.records || []));
    cursor = d.cursor || "";
  } while (cursor);
  return out;
}

const validColor = (c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);
const validDid = (d) => typeof d === "string" && /^did:(plc|web):[A-Za-z0-9._:%-]+$/.test(d);

async function readRepo(did) {
  const pds = await resolvePds(did);
  if (!pds) return null;
  const [entries, dots] = await Promise.all([listAll(pds, did, ENTRY), listAll(pds, did, DOT)]);
  const e = entries.find((r) => r.uri.endsWith("/self"));
  return { did, entry: e?.value || null, dots: dots.map((r) => r.value).filter((v) => validDid(v?.subject)) };
}

async function pool(items, fn) {
  const results = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      try { results.push(await fn(item)); } catch (_) { results.push(null); }
    }
  }));
  return results;
}

async function loadProfiles(dids) {
  const need = dids.filter((d) => !profiles.has(d));
  for (let i = 0; i < need.length; i += 25) { // getProfiles takes at most 25 actors
    const q = need.slice(i, i + 25).map((d) => `actors=${encodeURIComponent(d)}`).join("&");
    try {
      const d = await getJson(`${APPVIEW}/app.bsky.actor.getProfiles?${q}`);
      for (const p of d.profiles || []) profiles.set(p.did, p);
    } catch (_) {}
  }
}

async function loadAll() {
  $("listStatus").textContent = "loading the list…";
  try {
    const dids = await listRepos(ENTRY);
    // dots are only read from repos that are on the roster or that we just wrote from
    if (session && !dids.includes(session.did)) dids.push(session.did);
    const repos = (await pool(dids, readRepo)).filter(Boolean);
    const next = new Map();
    for (const r of repos) {
      if (!r.entry || !validColor(r.entry.color)) continue;
      next.set(r.did, {
        did: r.did, color: r.entry.color, note: String(r.entry.note || "").slice(0, 140),
        createdAt: r.entry.createdAt || "", dots: new Map(),
      });
    }
    for (const r of repos) {
      for (const d of r.dots) {
        const target = next.get(d.subject);
        if (target && next.has(r.did) && r.did !== d.subject) target.dots.set(r.did, d.createdAt || "");
      }
    }
    people = next;
    await loadProfiles([...people.keys()]);
    $("listStatus").textContent = people.size ? "" : "nobody's on the list yet — be the first.";
  } catch (e) {
    $("listStatus").textContent = `couldn't load the list: ${e.message}`;
  }
  render();
}

// --- rendering -----------------------------------------------------------

function nameOf(did) {
  const p = profiles.get(did);
  return { handle: p?.handle || did, display: p?.displayName || p?.handle || did, avatar: p?.avatar || "" };
}

function render() {
  const q = $("filter").value.trim().toLowerCase().replace(/^@/, "");
  let list = [...people.values()].filter((p) => {
    if (!q) return true;
    const n = nameOf(p.did);
    return n.handle.toLowerCase().includes(q) || n.display.toLowerCase().includes(q);
  });
  list.sort((a, b) => {
    if (sortMode === "fewest") return a.dots.size - b.dots.size || nameOf(a.did).handle.localeCompare(nameOf(b.did).handle);
    if (sortMode === "name") return nameOf(a.did).handle.localeCompare(nameOf(b.did).handle);
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });
  $("sort").textContent = { fewest: "sort: fewest dots first", name: "sort: by name", joined: "sort: by join date" }[sortMode];
  $("count").textContent = people.size ? `${people.size} on the list` : "";

  const meJoined = !!(session && people.has(session.did));
  $("grid").innerHTML = list.map((p) => {
    const n = nameOf(p.did);
    const isMe = session && p.did === session.did;
    const mine = session && p.dots.has(session.did);
    const dots = [...p.dots.keys()].map((artist) => {
      const a = people.get(artist);
      const an = nameOf(artist);
      const c = a ? a.color : "#888";
      const label = `@${an.handle} drew ${n.handle}`;
      if (session && artist === session.did) {
        return `<button class="dot" style="--c:${c}" data-toggle="${esc(p.did)}" title="${esc(label)} (click to remove)" aria-label="${esc(label)}, click to remove"></button>`;
      }
      return `<a class="dot" style="--c:${c}" href="https://bsky.app/profile/${esc(artist)}" target="_blank" rel="noopener" title="${esc(label)}" aria-label="${esc(label)}"></a>`;
    }).join("");
    const canDot = meJoined && !isMe && !mine;
    return `<div class="person${isMe ? " me" : ""}">
      <div class="who">
        ${n.avatar ? `<img src="${esc(n.avatar)}" alt="" loading="lazy">` : `<img alt="">`}
        <div class="nm"><a href="https://bsky.app/profile/${esc(p.did)}" target="_blank" rel="noopener"><b>${esc(n.display)}</b><span>@${esc(n.handle)}</span></a></div>
        <span class="dot" style="--c:${p.color};margin-left:auto;flex:none" title="their color"></span>
      </div>
      ${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}
      <div class="dots">${dots || `<span class="none">no art yet</span>`}</div>
      ${canDot ? `<button class="act" data-toggle="${esc(p.did)}">＋ I drew them</button>` : ""}
    </div>`;
  }).join("");

  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(
    "pfp art swap list: add your name, pick a color, drop a dot under people whose pfp you've drawn. https://pfpswap.bisks.net/");

  // own controls
  $("signedOut").hidden = !!session;
  $("signedIn").hidden = !session;
  if (session) {
    $("me").textContent = "@" + session.handle;
    $("join").textContent = meJoined ? "update my color & note" : "add me";
    $("joinTitle").textContent = meJoined ? "you're on the list" : "join the list";
    $("leave").hidden = !meJoined;
    if (!meJoined) $("leave").hidden = true;
  }
  document.querySelectorAll(".sw").forEach((b) => b.classList.toggle("on", b.dataset.c.toLowerCase() === color.toLowerCase()));
}

// --- writing -------------------------------------------------------------

async function xrpcWrite(method, body) {
  const r = await dpopFetch(session, `${session.pdsUrl}/xrpc/com.atproto.repo.${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo: session.did, ...body }),
  });
  if (!r.ok) throw new Error(`${method} failed (${r.status}) ${(await r.text().catch(() => "")).slice(0, 120)}`);
}

async function join() {
  setStatus("saving…");
  try {
    const record = { $type: ENTRY, color, note: $("note").value.trim().slice(0, 140), createdAt: new Date().toISOString() };
    const existing = people.get(session.did);
    if (existing?.createdAt) record.createdAt = existing.createdAt; // keep the original join date on update
    await xrpcWrite("putRecord", { collection: ENTRY, rkey: "self", record });
    const dots = existing ? existing.dots : new Map();
    people.set(session.did, { did: session.did, color, note: record.note, createdAt: record.createdAt, dots });
    await loadProfiles([session.did]);
    setStatus("you're on the list.");
    render();
  } catch (e) { setStatus(e.message, true); }
}

async function leave() {
  if (!confirm("Take yourself off the list? Your dots on other people's names go with you.")) return;
  setStatus("removing…");
  try {
    await xrpcWrite("deleteRecord", { collection: ENTRY, rkey: "self" });
    people.delete(session.did);
    for (const p of people.values()) p.dots.delete(session.did);
    setStatus("you're off the list. (Your dot records are still in your repo, but hidden while you're off.)");
    render();
  } catch (e) { setStatus(e.message, true); }
}

async function toggleDot(subject) {
  const target = people.get(subject);
  if (!target || subject === session.did) return;
  const has = target.dots.has(session.did);
  setStatus(has ? "removing dot…" : "adding dot…");
  try {
    if (has) {
      await xrpcWrite("deleteRecord", { collection: DOT, rkey: subject });
      target.dots.delete(session.did);
    } else {
      const createdAt = new Date().toISOString();
      await xrpcWrite("putRecord", { collection: DOT, rkey: subject, record: { $type: DOT, subject, createdAt } });
      target.dots.set(session.did, createdAt);
    }
    setStatus(has ? "dot removed." : `dot added under @${nameOf(subject).handle}.`);
    render();
  } catch (e) { setStatus(e.message, true); }
}

// --- wiring --------------------------------------------------------------

function buildSwatches() {
  $("swatches").innerHTML = COLORS.map((c) => `<button type="button" class="sw" data-c="${c}" style="background:${c}" aria-label="color ${c}"></button>`).join("")
    + `<input type="color" id="customColor" value="${color}" aria-label="custom color">`;
  $("swatches").addEventListener("click", (ev) => {
    const b = ev.target.closest(".sw");
    if (!b) return;
    color = b.dataset.c;
    $("customColor").value = color;
    render();
  });
  $("customColor").addEventListener("input", (ev) => { color = ev.target.value; render(); });
}

async function doLogin() {
  const h = $("handle").value.trim().replace(/^@/, "");
  if (!h) { setStatus("type your handle first.", true); return; }
  setStatus("redirecting to your PDS…");
  try { await login(h); } catch (e) { setStatus(e.message, true); }
}

async function init() {
  buildSwatches();
  $("secret").style.cursor = "pointer";
  $("secret").addEventListener("click", () => {
    const i = $("handle");
    i.value = "@cee.wtf";
    i.dispatchEvent(new Event("input", { bubbles: true }));
    i.dispatchEvent(new Event("change", { bubbles: true }));
    i.focus();
  });
  if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));
  $("signin").addEventListener("click", doLogin);
  $("handle").addEventListener("keydown", (e) => { if (e.key === "Enter") doLogin(); });
  $("signout").addEventListener("click", async () => { await clearSession(); session = null; setStatus(""); render(); });
  $("join").addEventListener("click", join);
  $("leave").addEventListener("click", leave);
  $("filter").addEventListener("input", render);
  $("refresh").addEventListener("click", loadAll);
  $("sort").addEventListener("click", () => {
    sortMode = { fewest: "name", name: "joined", joined: "fewest" }[sortMode];
    render();
  });
  $("grid").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-toggle]");
    if (b && session) toggleDot(b.dataset.toggle);
  });

  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) { setStatus(e.message, true); }
  render();
  await loadAll();
  if (session) {
    const mine = people.get(session.did);
    if (mine) { color = mine.color; $("note").value = mine.note; render(); }
  }
}

init();
