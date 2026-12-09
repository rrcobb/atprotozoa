// likeview: whole repo via getRepo -> like counts via AppView getPosts ->
// posts over 11 likes, most liked first, each with a bsky.app embed and a box
// for the view count you read off bsky.app.
import { fetchRepoRecordsWithKeys } from "./car.js";
import { resolvePds } from "./identity.js";

const APPVIEW = "https://public.api.bsky.app/xrpc/";
const MIN_LIKES = 11; // product decision from the ask: "more than 11 likes" => likeCount > 11
const GETPOSTS_BATCH = 25; // app.bsky.feed.getPosts accepts at most 25 uris per call
const CONCURRENCY = 6; // parallel getPosts calls; polite to the public AppView

const $ = (id) => document.getElementById(id);
const form = $("form"), statusEl = $("status"), listEl = $("list"), summary = $("summary");

$("secret").addEventListener("click", () => {
  const e = $("handle");
  e.value = "@cee.wtf";
  e.dispatchEvent(new Event("input", { bubbles: true }));
  e.dispatchEvent(new Event("change", { bubbles: true }));
  e.focus();
});
if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));

let did = "", handle = "", posts = [], views = {};
const storeKey = () => "likeview:" + did;

function say(msg) { statusEl.hidden = !msg; statusEl.textContent = msg || ""; }

function normalizeHandle(s) {
  return s.trim().replace(/^@/, "").replace(/^at:\/\//, "").trim().toLowerCase();
}

async function api(method, params) {
  const r = await fetch(APPVIEW + method + "?" + new URLSearchParams(params));
  if (!r.ok) throw new Error(method + ": " + r.status);
  return r.json();
}

async function fetchAllPosts(pds) {
  try {
    const { records } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", say);
    return records.map((r) => r.uri);
  } catch (e) {
    // Fallback when the repo download fails (oversized CAR, non-CORS PDS):
    // page listRecords until the cursor comes back empty.
    say("repo download failed (" + e.message + "), paging records instead…");
    const uris = [];
    let cursor;
    do {
      const p = { repo: did, collection: "app.bsky.feed.post", limit: "100" };
      if (cursor) p.cursor = cursor;
      const r = await fetch(pds.replace(/\/$/, "") + "/xrpc/com.atproto.repo.listRecords?" + new URLSearchParams(p));
      if (!r.ok) throw new Error("listRecords: " + r.status);
      const j = await r.json();
      for (const rec of j.records) uris.push(rec.uri);
      cursor = j.cursor;
      say("paged " + uris.length + " posts…");
    } while (cursor);
    return uris;
  }
}

async function hydrate(uris) {
  const batches = [];
  for (let i = 0; i < uris.length; i += GETPOSTS_BATCH) batches.push(uris.slice(i, i + GETPOSTS_BATCH));
  const out = [];
  let next = 0, done = 0;
  async function worker() {
    while (next < batches.length) {
      const b = batches[next++];
      try {
        const j = await api("app.bsky.feed.getPosts", (() => { const p = new URLSearchParams(); b.forEach((u) => p.append("uris", u)); return p; })());
        for (const p of j.posts) out.push(p);
      } catch (e) { /* a failed batch is skipped; the rest still count */ }
      done += b.length;
      say("reading like counts… " + done + " / " + uris.length);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return out;
}

form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const h = normalizeHandle($("handle").value);
  if (!h) return;
  $("go").disabled = true;
  listEl.innerHTML = ""; summary.hidden = true;
  try {
    say("looking up " + h + "…");
    const prof = await api("app.bsky.actor.getProfile", { actor: h });
    did = prof.did; handle = prof.handle;
    const pds = await resolvePds(did);
    if (!pds) throw new Error("couldn't find that account's PDS");
    const uris = await fetchAllPosts(pds);
    say("found " + uris.length + " posts, reading like counts…");
    const hydrated = await hydrate(uris);
    posts = hydrated.filter((p) => (p.likeCount || 0) > MIN_LIKES)
      .sort((a, b) => b.likeCount - a.likeCount);
    try { views = JSON.parse(localStorage.getItem(storeKey()) || "{}"); } catch { views = {}; }
    say(posts.length ? "" : "no posts over " + MIN_LIKES + " likes (out of " + uris.length + ").");
    render();
  } catch (e) {
    say("couldn't do that: " + e.message);
  } finally {
    $("go").disabled = false;
  }
});

function render() {
  listEl.innerHTML = "";
  let n = 0;
  for (const p of posts) {
    const rkey = p.uri.split("/").pop();
    const li = document.createElement("li");
    const web = `https://bsky.app/profile/${handle}/post/${rkey}`;
    li.innerHTML = `<div class="meta"><span>#${++n} · ♥ ${p.likeCount}</span><a target="_blank" rel="noopener">open on bsky.app</a></div>
      <iframe loading="lazy" title="post ${n}"></iframe>
      <label class="views">views: <input type="number" min="0" inputmode="numeric" placeholder="from bsky.app" /> <span class="r"></span></label>`;
    li.querySelector("a").href = web;
    const ifr = li.querySelector("iframe");
    // embed.bsky.app posts {id, height} messages to the parent when given ?id=
    ifr.src = `https://embed.bsky.app/embed/${did}/app.bsky.feed.post/${rkey}?id=lv${n}`;
    ifr.dataset.id = "lv" + n;
    const inp = li.querySelector("input"), r = li.querySelector(".r");
    const show = () => {
      const v = parseFloat(inp.value);
      r.textContent = v >= 0 && inp.value !== "" ? (v / p.likeCount).toFixed(1) + " views per like" : "";
    };
    if (views[rkey] != null) inp.value = views[rkey];
    show();
    inp.addEventListener("input", () => {
      if (inp.value === "") delete views[rkey]; else views[rkey] = inp.value;
      try { localStorage.setItem(storeKey(), JSON.stringify(views)); } catch {}
      show(); updateSummary();
    });
    listEl.appendChild(li);
  }
  summary.hidden = !posts.length;
  updateSummary();
}

function updateSummary() {
  let v = 0, l = 0, k = 0, sum = 0;
  for (const p of posts) {
    const raw = views[p.uri.split("/").pop()];
    const x = raw == null || raw === "" ? NaN : parseFloat(raw);
    if (x >= 0) { v += x; l += p.likeCount; k++; sum += x / p.likeCount; }
  }
  $("s-count").textContent = posts.length;
  $("s-entered").textContent = k;
  $("s-ratio").textContent = l ? (v / l).toFixed(1) : "–";
  $("s-mean").textContent = k ? (sum / k).toFixed(1) : "–";
  const sh = $("share");
  sh.hidden = !k;
  if (k) {
    const t = `my view-to-like ratio on @${handle} is ${(v / l).toFixed(1)} views per like (across ${k} posts with 12+ likes) — check yours: https://likeview.bisks.net/`;
    sh.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(t);
  }
}

window.addEventListener("message", (e) => {
  if (e.origin !== "https://embed.bsky.app" || !e.data || !e.data.id) return;
  const f = listEl.querySelector(`iframe[data-id="${e.data.id}"]`);
  if (f && e.data.height) f.style.height = e.data.height + "px";
});
