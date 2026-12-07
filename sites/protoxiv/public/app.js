// app.js — protoxiv: hash-routed views (#/ list, #/p/<did>/<rkey> paper,
// #/submit, #/machines) over lib/papers.js (finding papers) and lib/typst.js
// (rendering them). Everything runs in the page; the papers live in their
// authors' PDSes.

import { login, getSession, clearSession, completeLoginIfCallback, dpopFetch } from "./lib/oauth.js";
import { COLLECTION, watchPapers, resolveHandle, getPaper, submitPaper, withdrawPaper, resolveIdentity, recordUrl, rememberRepo } from "./lib/papers.js";
import { typstToHtml, extractMeta } from "./lib/typst.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtDate = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : "undated");
// Same PDS-side ceiling as the lexicon's typst maxLength (a record has to fit
// in a PDS request body).
const MAX_TYPST = 400000;

let session = null;
const papers = new Map(); // uri -> paper
const state = { query: "", category: "", status: "", loaded: false };

// --- auth bar ----------------------------------------------------------------

function renderAuthBar() {
  const bar = $("authBar");
  if (session) {
    bar.innerHTML = `signed in as <b>@${esc(session.handle)}</b> · <a class="linklike" id="signOut">sign out</a>`;
    $("signOut").onclick = async () => {
      await clearSession();
      session = null;
      renderAuthBar();
      route();
    };
    return;
  }
  bar.innerHTML = `sign in to submit —
    <input id="signinHandle" placeholder="you.bsky.social" autocomplete="username" />
    <button class="ghost" id="signInBtn" type="button">sign in with bluesky</button>
    <span id="authErr" class="status err"></span>`;
  const input = $("signinHandle");
  if (window.attachHandleTypeahead) window.attachHandleTypeahead(input);
  const go = async () => {
    const h = input.value.trim().replace(/^@/, "");
    if (!h) return;
    $("authErr").textContent = "";
    sessionStorage.setItem("protoxiv:after", location.hash || "#/");
    try { await login(h); } catch (e) { $("authErr").textContent = e.message || String(e); }
  };
  $("signInBtn").onclick = go;
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
}

$("ceeHook").addEventListener("click", () => {
  const input = $("signinHandle");
  if (!input) return;
  input.value = "@cee.wtf";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.focus();
});

// --- views -------------------------------------------------------------------

function sortedPapers() {
  return [...papers.values()].sort((a, b) => b.createdAt - a.createdAt);
}

function cardHtml(p) {
  const abs = p.abstract.length > 280 ? p.abstract.slice(0, 280).trimEnd() + "…" : p.abstract;
  return `<div class="card">
    <h3><a href="#/p/${esc(p.did)}/${esc(p.rkey)}">${esc(p.title)}</a></h3>
    <div class="meta">${esc(p.authors.join(", ") || "anonymous")} · submitted by @${esc(p.handle)} · ${fmtDate(p.createdAt)}
      ${p.categories.map((c) => `<span class="chip">${esc(c)}</span>`).join(" ")}</div>
    ${abs ? `<p>${esc(abs)}</p>` : ""}
  </div>`;
}

function listHtml() {
  const q = state.query.trim().toLowerCase();
  const all = sortedPapers();
  const cats = [...new Set(all.flatMap((p) => p.categories))].sort();
  const shown = all.filter(
    (p) =>
      (!state.category || p.categories.includes(state.category)) &&
      (!q || [p.title, p.abstract, p.authors.join(" "), p.handle, p.categories.join(" ")].join(" ").toLowerCase().includes(q))
  );
  return { cats, shown, total: all.length };
}

function renderList() {
  const view = $("view");
  view.innerHTML = `
    <div class="filters"><input id="q" type="search" placeholder="search titles, abstracts, authors…" value="${esc(state.query)}" /></div>
    <div class="chips" id="chips"></div>
    <div class="status" id="status"></div>
    <div id="cards"></div>
    <form class="filters" id="repoForm"><input id="repoIn" placeholder="don't see a paper? add an author's handle" />
      <button class="ghost" type="submit">look up</button> <span class="status" id="repoStatus"></span></form>`;
  $("repoForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const st = $("repoStatus");
    st.textContent = "looking…";
    const did = await resolveHandle($("repoIn").value);
    if (!did) { st.textContent = "couldn't resolve that handle"; return; }
    const before = papers.size;
    await loadRepo(did);
    st.textContent = papers.size > before ? `found ${papers.size - before}` : "no protoxiv papers in that repo";
    paintList();
  });
  $("q").addEventListener("input", (e) => { state.query = e.target.value; paintList(); });
  paintList();
}

function paintList() {
  if (!$("cards")) return;
  const { cats, shown, total } = listHtml();
  $("chips").innerHTML = cats
    .map((c) => `<span class="chip${c === state.category ? " on" : ""}" data-cat="${esc(c)}">${esc(c)}</span>`)
    .join("");
  $("chips").querySelectorAll(".chip").forEach((el) => {
    el.onclick = () => { state.category = state.category === el.dataset.cat ? "" : el.dataset.cat; paintList(); };
  });
  $("status").textContent = `${total} paper${total === 1 ? "" : "s"}${state.status ? " · " + state.status : ""}`;
  $("cards").innerHTML = shown.length
    ? shown.map(cardHtml).join("")
    : `<div class="empty">${state.loaded ? 'no papers found yet — <a href="#/submit">submit the first one</a>, or add an author below if you know one exists.' : "looking for papers…"}</div>`;
}

async function renderPaper(did, rkey) {
  const view = $("view");
  view.innerHTML = `<div class="status">loading paper…</div>`;
  let p = papers.get(`at://${did}/${COLLECTION}/${rkey}`);
  try {
    if (!p) p = await getPaper(did, rkey);
  } catch (e) {
    view.innerHTML = `<div class="status err">${esc(e.message || e)}</div><p><a href="#/">← all papers</a></p>`;
    return;
  }
  const { html, notes } = typstToHtml(p.typst);
  const id = await resolveIdentity(did);
  const rawUrl = id.pds ? recordUrl(id, rkey) : "";
  const pageUrl = `${location.origin}/#/p/${did}/${rkey}`;
  const compose = `https://bsky.app/intent/compose?text=${encodeURIComponent(`${p.title} — ${p.authors.join(", ")}\n${pageUrl}`)}`;
  const mine = session && session.did === did;
  view.innerHTML = `
    <p><a href="#/">← all papers</a></p>
    <div class="actions">
      <a href="${esc(compose)}" target="_blank" rel="noopener">share on bluesky</a>
      <button id="dlTyp" type="button">download .typ</button>
      ${rawUrl ? `<a href="${esc(rawUrl)}" target="_blank" rel="noopener">raw record (json)</a>` : ""}
      <button id="cpUri" type="button">copy at:// uri</button>
      ${mine ? `<button id="withdraw" type="button">withdraw</button>` : ""}
    </div>
    <article class="paper">
      <h1 class="title">${esc(p.title)}</h1>
      <div class="byline">${esc(p.authors.join(", ") || "anonymous")}</div>
      <div class="byline-meta">submitted by <a href="https://bsky.app/profile/${esc(did)}">@${esc(p.handle)}</a> · ${fmtDate(p.createdAt)}
        ${p.categories.map((c) => `<span class="chip">${esc(c)}</span>`).join(" ")}</div>
      ${p.abstract ? `<div class="abstract"><b>Abstract.</b> ${esc(p.abstract)}</div>` : ""}
      <div class="body">${html}</div>
      <div class="notice">rendered from the record's typst source in your browser. ${
        notes.length ? `Not drawn here: ${esc(notes.join(", "))} — see the .typ for the full document.` : ""
      } <code>${esc(p.uri)}</code></div>
    </article>`;
  document.title = `${p.title} — protoxiv`;
  $("dlTyp").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([p.typst], { type: "text/plain" }));
    a.download = `${rkey}.typ`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("cpUri").onclick = async () => {
    try { await navigator.clipboard.writeText(p.uri); $("cpUri").textContent = "copied"; } catch (_) { $("cpUri").textContent = p.uri; }
  };
  if (mine) {
    $("withdraw").onclick = async () => {
      if (!confirm("Withdraw this paper? It is deleted from your PDS.")) return;
      try {
        await withdrawPaper(session, dpopFetch, rkey);
        papers.delete(p.uri);
        location.hash = "#/";
      } catch (e) { alert(e.message || e); }
    };
  }
}

function renderSubmit() {
  const view = $("view");
  if (!session) {
    view.innerHTML = `<p class="prose">Sign in with your Bluesky handle above to submit. The paper is written to <b>your</b> PDS as a <code>${COLLECTION}</code> record.</p>`;
    return;
  }
  view.innerHTML = `
    <form class="submit" id="form">
      <label>Typst source <span class="hint">paste, or load a .typ file — one file, no images or .bib</span></label>
      <input type="file" id="file" accept=".typ,text/plain" />
      <textarea class="src" id="typst" spellcheck="false" placeholder="= Introduction&#10;..." required></textarea>
      <label>Title</label><input type="text" id="title" maxlength="300" required />
      <label>Authors <span class="hint">comma-separated, byline order</span></label>
      <input type="text" id="authors" value="${esc(session.handle)}" />
      <label>Categories <span class="hint">comma-separated tags, e.g. cs.LG, atproto</span></label>
      <input type="text" id="cats" />
      <label>Abstract</label><textarea id="abstract" maxlength="5000" required></textarea>
      <div class="row">
        <button type="submit" id="go">submit paper</button>
        <button type="button" class="ghost" id="previewBtn">preview</button>
        <span class="status" id="formStatus"></span>
      </div>
    </form>
    <div id="preview"></div>`;
  const status = (t, err) => { $("formStatus").textContent = t; $("formStatus").className = "status" + (err ? " err" : ""); };
  const fill = (id, v) => { if (v && !$(id).value.trim()) $(id).value = v; };
  const autofill = () => {
    const m = extractMeta($("typst").value);
    fill("title", m.title);
    fill("abstract", m.abstract);
    if (m.authors.length && $("authors").value.trim() === session.handle) $("authors").value = m.authors.join(", ");
  };
  $("file").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $("typst").value = await f.text();
    autofill();
  });
  $("typst").addEventListener("blur", autofill);
  $("previewBtn").onclick = () => {
    const { html, notes } = typstToHtml($("typst").value);
    $("preview").innerHTML = `<article class="paper"><h1 class="title">${esc($("title").value || "untitled")}</h1>${html}${
      notes.length ? `<div class="notice">Not drawn here: ${esc(notes.join(", "))}</div>` : ""
    }</article>`;
  };
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const typst = $("typst").value;
    if (typst.length > MAX_TYPST) return status(`source is ${typst.length} characters; the limit is ${MAX_TYPST}`, true);
    const split = (s) => s.split(",").map((x) => x.trim().replace(/^@/, "")).filter(Boolean);
    $("go").disabled = true;
    status("writing to your PDS…");
    try {
      const rkey = await submitPaper(session, dpopFetch, {
        title: $("title").value.trim(),
        authors: split($("authors").value),
        abstract: $("abstract").value.trim(),
        categories: split($("cats").value),
        typst,
      });
      location.hash = `#/p/${session.did}/${rkey}`;
    } catch (err) {
      status(err.message || String(err), true);
      $("go").disabled = false;
    }
  });
}

function renderMachines() {
  const ex = `at://did:plc:example/${COLLECTION}/3k…`;
  $("view").innerHTML = `<div class="prose">
    <h2>for machines</h2>
    <p>There is no protoxiv server and no protoxiv API. A paper is one record in its author's repo, and every step of reading them uses standard atproto endpoints:</p>
    <pre class="block">
# 1. every repo that has submitted a paper
curl 'https://bsky.network/xrpc/com.atproto.sync.listReposByCollection?collection=${COLLECTION}&amp;limit=1000'

# 2. that repo's papers (resolve the DID to its PDS first)
curl 'https://&lt;pds&gt;/xrpc/com.atproto.repo.listRecords?repo=&lt;did&gt;&amp;collection=${COLLECTION}&amp;limit=100'

# 3. live: Jetstream, filtered to the collection
wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=${COLLECTION}</pre>
    <p>Each record is <code>{ title, authors[], abstract, categories[], typst, createdAt }</code>. <code>typst</code> is the article's source text exactly as written, so there is nothing to scrape: no PDF extraction, no HTML cleanup. Cite a paper by its AT-URI, e.g. <code>${esc(ex)}</code>, which stays valid as long as the author keeps the record.</p>
    <h2>the format</h2>
    <p>Submit a single-file <a href="https://typst.app/docs/">Typst</a> document. Headings, paragraphs, emphasis, lists, code, math, links, footnotes and figure captions render as HTML on the paper page. Template and layout rules (<code>#set</code>, <code>#show</code>, <code>#import</code>), images and bibliography files are skipped in the HTML view and noted at the bottom of the paper; the source is still stored whole. Math is shown as typeset text, with the raw Typst on each formula's <code>data-typst</code> attribute.</p>
    <p>The record type is <code>net.bisks.protoxiv.paper</code> (key: TID). Anyone can write the same record from any client and it will show up here.</p>
  </div>`;
}

// --- router ------------------------------------------------------------------

function route() {
  const h = location.hash || "#/";
  document.title = "protoxiv — a machine-friendly preprint server on atproto";
  document.querySelectorAll("nav a").forEach((a) => a.classList.remove("on"));
  const on = (k) => document.querySelector(`nav a[data-nav="${k}"]`)?.classList.add("on");
  let m;
  if ((m = /^#\/p\/([^/]+)\/([^/]+)$/.exec(h))) return renderPaper(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
  if (h === "#/submit") { on("submit"); return renderSubmit(); }
  if (h === "#/machines") { on("machines"); return renderMachines(); }
  on("list");
  renderList();
}
window.addEventListener("hashchange", route);

// One repo on demand, for authors the relay hasn't listed.
async function loadRepo(did) {
  const id = await resolveIdentity(did);
  if (!id.pds) return;
  const q = new URLSearchParams({ repo: did, collection: COLLECTION, limit: "100" });
  let cursor;
  do {
    if (cursor) q.set("cursor", cursor);
    const res = await fetch(`${id.pds}/xrpc/com.atproto.repo.listRecords?${q}`);
    if (!res.ok) return;
    const data = await res.json();
    for (const r of data.records || []) {
      const p = await getPaper(did, r.uri.split("/").pop()).catch(() => null);
      if (p) papers.set(p.uri, p);
    }
    cursor = data.cursor;
  } while (cursor);
  if (papers.size) rememberRepo(did);
}

// --- boot --------------------------------------------------------------------

async function boot() {
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    session = await getSession();
  }
  const after = sessionStorage.getItem("protoxiv:after");
  if (session && after) {
    sessionStorage.removeItem("protoxiv:after");
    location.hash = after;
  }
  renderAuthBar();
  route();
  let repaint = null;
  const schedule = () => {
    if (repaint) return;
    repaint = setTimeout(() => { repaint = null; paintList(); }, 150);
  };
  watchPapers({
    extraDids: session ? [session.did] : [],
    onPaper: (p) => { papers.set(p.uri, p); schedule(); },
    onDelete: (uri) => { papers.delete(uri); schedule(); },
    onStatus: (text, done) => { state.status = text; state.loaded = done || state.loaded; schedule(); },
  });
}
boot();
