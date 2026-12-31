import { moots } from "./lib/moots.js";
import { resolvePds } from "./lib/identity.js";
import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { analyze, compose, bskyUrl } from "./lib/article.js";

const $ = (id) => document.getElementById(id);
const PUB = "https://public.api.bsky.app/xrpc";
const state = { people: [], byDid: new Map(), cache: new Map() };

const status = (msg, err) => {
  $("status").textContent = msg;
  $("status").className = err ? "err" : "";
};

if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

// Every post, oldest first. The repo download gets all of them in one request;
// the AppView feed walk (paged until the cursor runs out) is the fallback for a
// PDS that refuses CORS or an oversized repo.
async function allPosts(did, onStep) {
  try {
    const pds = await resolvePds(did);
    if (!pds) throw new Error("no PDS");
    const { records } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", onStep);
    return records;
  } catch (_) {
    onStep("repo download unavailable, paging the feed…");
    const out = [];
    let cursor = "";
    do {
      const d = await jget(`${PUB}/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(did)}&limit=100&filter=posts_with_replies${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`);
      for (const it of d.feed || []) if (it.post.author.did === did) out.push({ uri: it.post.uri, value: it.post.record });
      cursor = d.cursor;
      onStep(`paging the feed… ${out.length} posts`);
    } while (cursor);
    return out;
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function renderRoster() {
  const q = $("filter").value.trim().toLowerCase().replace(/^@/, "");
  const list = state.people.filter((p) => !q || p.handle.toLowerCase().includes(q) || (p.displayName || "").toLowerCase().includes(q));
  $("roster").innerHTML = list
    .map((p) => `<button class="card" data-did="${esc(p.did)}"><img src="${esc(p.avatar || "")}" alt="" loading="lazy"><span style="min-width:0"><b>${esc(p.displayName)}</b><small>@${esc(p.handle)}</small></span></button>`)
    .join("") || `<p>No article matches that.</p>`;
}

async function openArticle(did) {
  const p = state.byDid.get(did);
  if (!p) return;
  $("roster").hidden = true;
  $("filterRow").hidden = true;
  $("article").hidden = false;
  $("article").innerHTML = `<p><a href="#" id="back">← all articles</a></p><h2>${esc(p.displayName)}</h2><p id="artStatus">Gathering evidence…</p>`;
  $("back").onclick = (e) => { e.preventDefault(); showRoster(); };
  window.scrollTo(0, 0);
  try {
    let art = state.cache.get(did);
    if (!art) {
      const [prof, posts] = await Promise.all([
        jget(`${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`).catch(() => ({})),
        allPosts(did, (m) => { const s = $("artStatus"); if (s) s.textContent = m; }),
      ]);
      const cluster = new Map(state.people.map((x) => [x.did, x]));
      const profile = { ...p, ...prof, displayName: prof.displayName || p.displayName };
      art = { profile, ...compose(profile, analyze(posts, cluster, did)) };
      state.cache.set(did, art);
    }
    renderArticle(art);
  } catch (e) {
    const s = $("artStatus");
    if (s) { s.textContent = "Couldn't compile this article: " + e.message; s.className = "err"; }
  }
}

function renderArticle(art) {
  const { profile } = art;
  const info = art.infobox.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("");
  const body = art.sections
    .map((s) => {
      const paras = s.paragraphs.map((t) => `<p>${esc(t)}</p>`).join("");
      const q = s.quote ? `<blockquote>${esc(s.quote.text)}</blockquote><p><a href="${esc(bskyUrl(s.quote.uri))}" target="_blank" rel="noopener">original post</a></p>` : "";
      return (s.title ? `<h3>${esc(s.title)}</h3>` : "") + paras + q;
    })
    .join("");
  $("article").innerHTML = `
    <p><a href="#" id="back">← all articles</a></p>
    <h2>${esc(profile.displayName || profile.handle)}</h2>
    <aside class="infobox">${profile.avatar ? `<img src="${esc(profile.avatar)}" alt="">` : ""}<table>${info}</table></aside>
    ${body}
    <p class="disclaimer">Compiled by rules from public posts and the profile above. It describes posting behaviour, not the person.</p>
    <p><a href="https://bsky.app/profile/${esc(profile.did)}" target="_blank" rel="noopener">View on Bluesky</a></p>`;
  $("back").onclick = (e) => { e.preventDefault(); showRoster(); };
}

function showRoster() {
  $("article").hidden = true;
  $("roster").hidden = false;
  $("filterRow").hidden = false;
}

async function run(raw) {
  const handle = raw.trim().replace(/^@/, "");
  if (!handle) return status("Type a handle first.", true);
  $("go").disabled = true;
  $("article").hidden = true;
  try {
    const r = await moots(handle, { onStep: (m) => status(m) });
    state.people = [r.self, ...r.pool].filter((p, i, a) => a.findIndex((q) => q.did === p.did) === i);
    state.byDid = new Map(state.people.map((p) => [p.did, p]));
    state.cache.clear();
    status(`${state.people.length} articles in the cluster of @${r.handle}. Pick one.`);
    $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(`I looked up my cluster on simclusterpedia: ${state.people.length} people, one wiki article each.\nhttps://simclusterpedia.bisks.net/`);
    renderRoster();
    showRoster();
  } catch (e) {
    status("Couldn't load that cluster: " + e.message, true);
  } finally {
    $("go").disabled = false;
  }
}

$("form").addEventListener("submit", (e) => { e.preventDefault(); run($("handle").value); });
$("filter").addEventListener("input", renderRoster);
$("roster").addEventListener("click", (e) => {
  const c = e.target.closest(".card");
  if (c) openArticle(c.dataset.did);
});
$("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent("simclusterpedia: a wiki article for everyone you follow back https://simclusterpedia.bisks.net/");
