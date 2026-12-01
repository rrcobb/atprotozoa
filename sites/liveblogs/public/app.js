import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";
import { buildThreads, parseKeywords, keywordThreads, applyCounts, topPost, filterThreads, normalizeHandle, bskyUrl } from "./lib/threads.js";

const PUB = "https://api.bsky.app/xrpc";
const GETPOSTS_BATCH = 25; // app.bsky.feed.getPosts hard limit per request
const CONCURRENCY = 5; // parallel getPosts requests

const $ = (id) => document.getElementById(id);
const gate = $("gate"), working = $("working"), result = $("result");
let state = { threads: [], handle: "", did: "" };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (iso) => { try { return new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

function show(which) {
  gate.classList.toggle("hidden", which !== "gate");
  working.classList.toggle("hidden", which !== "working");
  result.classList.toggle("hidden", which !== "result");
}
function status(msg, pct) {
  $("statusLine").textContent = msg;
  if (pct != null) $("meterBar").style.width = pct + "%";
}

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function resolveDid(handle) {
  if (handle.startsWith("did:")) return handle;
  const d = await jget(`${PUB}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`);
  if (!d.did) throw new Error(`couldn't resolve "${handle}"`);
  return d.did;
}

// Repo download first (whole history, one request). If the PDS refuses or the
// CAR won't parse, fall back to paging getAuthorFeed until the cursor runs out.
async function loadRecords(did, handle) {
  try {
    const pds = await resolvePds(did);
    if (!pds) throw new Error("no PDS");
    const { records } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", (m) => status(m, 15));
    return records;
  } catch (e) {
    status("repo download failed (" + (e.message || e) + ") — paging the author feed instead…", 15);
    const out = [];
    let cursor = "";
    do {
      const u = `${PUB}/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(did)}&limit=100&filter=posts_with_replies` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
      const d = await jget(u);
      for (const it of d.feed || []) {
        if (it.reason || it.post.author.did !== did) continue;
        out.push({ uri: it.post.uri, value: it.post.record });
      }
      cursor = d.cursor || "";
      status(`paging author feed… ${out.length} posts`, 15);
    } while (cursor);
    return out;
  }
}

async function fetchCounts(uris) {
  const counts = new Map();
  const batches = [];
  for (let i = 0; i < uris.length; i += GETPOSTS_BATCH) batches.push(uris.slice(i, i + GETPOSTS_BATCH));
  let next = 0, done = 0;
  async function worker() {
    while (next < batches.length) {
      const b = batches[next++];
      try {
        const d = await jget(`${PUB}/app.bsky.feed.getPosts?` + b.map((u) => "uris=" + encodeURIComponent(u)).join("&"));
        for (const p of d.posts || []) counts.set(p.uri, { likes: p.likeCount || 0, reposts: p.repostCount || 0, replies: p.replyCount || 0 });
      } catch (_) { /* a failed batch leaves those posts at 0 likes */ }
      done++;
      status(`counting likes… ${done} / ${batches.length}`, 40 + Math.round((done / batches.length) * 58));
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return counts;
}

function postHtml(p, isTop, handle) {
  return `<div class="post${isTop ? " top" : ""}">
    <div class="text">${esc(p.text)}</div>
    <div class="meta">${isTop ? '<span class="badge">★ most liked in thread</span>' : ""}<span>♥ ${p.likes}</span><span>↻ ${p.reposts}</span><span>${esc(fmt(p.createdAt))}</span><a href="${bskyUrl(p.uri, handle)}" target="_blank" rel="noopener">view →</a></div>
  </div>`;
}

function renderCrown() {
  const best = topPost(state.threads);
  const el = $("crown");
  if (!best) { el.classList.add("hidden"); return; }
  el.classList.remove("hidden");
  el.innerHTML = `<h2>★ most-liked post across ${state.threads.length} liveblog${state.threads.length === 1 ? "" : "s"}</h2>` +
    postHtml(best.post, false, state.handle).replace('class="post"', 'class="post top"') +
    `<p class="fine">from the thread starting “${esc(best.thread.posts[0].text.slice(0, 90))}${best.thread.posts[0].text.length > 90 ? "…" : ""}”</p>`;
  const text = `${state.threads.length} liveblog threads by @${state.handle}, and the most-liked post has ${best.post.likes} likes → https://liveblogs.bisks.net/`;
  $("shareLink").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

const SORTS = {
  new: (a, b) => (a.startedAt < b.startedAt ? 1 : -1),
  old: (a, b) => (a.startedAt > b.startedAt ? 1 : -1),
  likes: (a, b) => b.totalLikes - a.totalLikes,
  top: (a, b) => b.top.likes - a.top.likes,
  len: (a, b) => b.posts.length - a.posts.length,
};

function renderList() {
  const rows = filterThreads(state.threads, $("filter").value).slice().sort(SORTS[$("sort").value]);
  $("count").textContent = `${rows.length} of ${state.threads.length} threads`;
  $("list").innerHTML = rows.map((t) => `<details class="thread">
    <summary><div class="t-first">${esc(t.posts[0].text.slice(0, 220))}${t.posts[0].text.length > 220 ? "…" : ""}</div>
    <div class="t-meta">${esc(fmt(t.startedAt))} · ${t.posts.length} posts · ♥ ${t.totalLikes} total · best ♥ ${t.top.likes}</div></summary>
    <div class="posts">${t.posts.map((p) => postHtml(p, p === t.top && t.top.likes > 0, state.handle)).join("")}</div>
  </details>`).join("") || '<p class="fine">no threads match.</p>';
}

async function run(raw) {
  const handle = normalizeHandle(raw);
  if (!handle) throw new Error("enter a handle");
  show("working");
  status(`resolving @${handle}…`, 5);
  const did = await resolveDid(handle);
  const records = await loadRecords(did, handle);
  status(`${records.length.toLocaleString()} posts read — finding threads…`, 35);
  const kws = parseKeywords($("keywords").value);
  const threads = keywordThreads(buildThreads(records, did, Number($("minPosts").value)), kws);
  if (!threads.length) throw new Error(`no liveblog threads found among ${records.length.toLocaleString()} posts` + (kws.length ? " (try different phrases, or clear them)" : " (try a lower minimum)"));
  const uris = threads.flatMap((t) => t.posts.map((p) => p.uri));
  const counts = await fetchCounts(uris);
  applyCounts(threads, counts);
  state = { threads, handle, did };
  renderCrown();
  renderList();
  show("result");
}

$("goForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("goBtn").disabled = true;
  $("goMsg").className = "msg";
  $("goMsg").textContent = "";
  try { await run($("handle").value); }
  catch (err) {
    show("gate");
    $("goMsg").className = "msg err";
    $("goMsg").textContent = err?.message || "something broke — try again?";
  } finally { $("goBtn").disabled = false; }
});
$("filter").addEventListener("input", renderList);
$("sort").addEventListener("change", renderList);

// The page opens on the default account, so the answer is there without a click.
if (typeof document !== "undefined") $("goForm").requestSubmit();
