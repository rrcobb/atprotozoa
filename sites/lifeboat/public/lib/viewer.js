// viewer.js — turns the records pulled out of a backup into one self-contained
// .html file (data, css and js all inline) that browses the account offline,
// the way X's archive viewer does.
//
// What a repo does and doesn't hold: your likes, reposts, follows and quote
// posts are all records in the repo, but a like is only a *pointer* to someone
// else's post (an at:// uri), not its text. hydratePosts() asks the public
// AppView for the text of those pointers so the viewer can show them. Posts
// that were deleted, or whose author blocked/deactivated, come back missing and
// the viewer shows the bare link instead.
const APPVIEW = "https://public.api.bsky.app";
const BATCH = 25; // app.bsky.feed.getPosts / actor.getProfiles accept at most 25 per call
const CONCURRENCY = 4; // polite to the public AppView

async function getJsonRetry(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
      if (res.status !== 429 && res.status < 500) return null; // a 400 for this batch: nothing to retry
    } catch (_) { /* network blip: retry */ }
    if (attempt >= 4) return null;
    await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
  }
}

async function pool(batches, fn, onDone) {
  let next = 0, done = 0;
  async function worker() {
    while (next < batches.length) {
      const b = batches[next++];
      await fn(b);
      onDone(++done, batches.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker));
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

function thumbs(embed) {
  if (!embed) return [];
  if (embed.images) return embed.images.map((i) => i.thumb).filter(Boolean);
  if (embed.thumbnail) return [embed.thumbnail];
  if (embed.external && embed.external.thumb) return [embed.external.thumb];
  if (embed.media) return thumbs(embed.media);
  return [];
}

// The subject uri a post quotes, if any (plain quote or quote + media).
export function quotedUri(embed) {
  if (!embed) return null;
  if (embed.$type === "app.bsky.embed.record" && embed.record) return embed.record.uri || null;
  if (embed.$type === "app.bsky.embed.recordWithMedia" && embed.record && embed.record.record) return embed.record.record.uri || null;
  return null;
}

// Everything the viewer wants text for: subjects of likes/reposts, posts
// that were quoted, and what own posts reply to / quote.
export function wantedUris(did, records) {
  const set = new Set();
  const ownPrefix = "at://" + did + "/";
  for (const r of records) {
    const v = r.value || {};
    if ((r.collection === "app.bsky.feed.like" || r.collection === "app.bsky.feed.repost") && v.subject && v.subject.uri) set.add(v.subject.uri);
    if (r.collection === "app.bsky.feed.post") {
      const q = quotedUri(v.embed);
      if (q) set.add(q);
      if (v.reply && v.reply.parent && v.reply.parent.uri) set.add(v.reply.parent.uri);
      // own posts with attachments need a lookup to recover image urls (blob refs in records are raw bytes)
      const t = v.embed && v.embed.$type;
      if (t === "app.bsky.embed.images" || t === "app.bsky.embed.video" || t === "app.bsky.embed.recordWithMedia") set.add(ownPrefix + "app.bsky.feed.post/" + r.rkey);
    }
  }
  return [...set].filter((u) => u.includes("/app.bsky.feed.post/"));
}

// -> Map uri -> { a: handle, n: displayName, d: did, x: text, t: createdAt, i: [thumb urls] }
export async function hydratePosts(uris, onProgress) {
  const map = new Map();
  await pool(chunk(uris, BATCH), async (batch) => {
    const j = await getJsonRetry(`${APPVIEW}/xrpc/app.bsky.feed.getPosts?` + batch.map((u) => "uris=" + encodeURIComponent(u)).join("&"));
    for (const p of (j && j.posts) || []) {
      map.set(p.uri, {
        a: p.author.handle, n: p.author.displayName || "", d: p.author.did,
        x: (p.record && p.record.text) || "", t: (p.record && p.record.createdAt) || p.indexedAt || "",
        i: thumbs(p.embed),
      });
    }
  }, (done, total) => onProgress && onProgress(done, total));
  return map;
}

// -> Map did -> { h: handle, n: displayName }
export async function hydrateProfiles(dids, onProgress) {
  const map = new Map();
  await pool(chunk(dids, BATCH), async (batch) => {
    const j = await getJsonRetry(`${APPVIEW}/xrpc/app.bsky.actor.getProfiles?` + batch.map((d) => "actors=" + encodeURIComponent(d)).join("&"));
    for (const p of (j && j.profiles) || []) map.set(p.did, { h: p.handle, n: p.displayName || "" });
  }, (done, total) => onProgress && onProgress(done, total));
  return map;
}

// Shapes records + hydration into the compact payload the viewer script reads.
export function buildPayload({ did, handle, rev, records, posts, profiles }) {
  const own = "at://" + did + "/app.bsky.feed.post/";
  const out = { did, handle, rev, exportedAt: new Date().toISOString(), posts: [], likes: [], reposts: [], follows: [], refs: {} };
  const ref = (uri) => {
    if (!uri || out.refs[uri] !== undefined) return;
    const p = posts && posts.get(uri);
    out.refs[uri] = p || 0; // 0 = couldn't be fetched (deleted, blocked, offline)
  };
  for (const r of records) {
    const v = r.value || {};
    if (r.collection === "app.bsky.feed.post") {
      const uri = own + r.rkey;
      const q = quotedUri(v.embed);
      const mine = posts && posts.get(uri);
      const reply = v.reply && v.reply.parent && v.reply.parent.uri;
      ref(q); ref(reply);
      out.posts.push({ u: uri, t: v.createdAt || "", x: v.text || "", r: reply || "", q: q || "", i: mine ? mine.i : [] });
    } else if (r.collection === "app.bsky.feed.like" && v.subject) {
      ref(v.subject.uri); out.likes.push({ t: v.createdAt || "", s: v.subject.uri });
    } else if (r.collection === "app.bsky.feed.repost" && v.subject) {
      ref(v.subject.uri); out.reposts.push({ t: v.createdAt || "", s: v.subject.uri });
    } else if (r.collection === "app.bsky.graph.follow" && v.subject) {
      const p = profiles && profiles.get(v.subject);
      out.follows.push({ t: v.createdAt || "", d: v.subject, h: p ? p.h : "", n: p ? p.n : "" });
    }
  }
  return out;
}

// ---- the viewer itself -------------------------------------------------------
// viewerMain runs *inside the downloaded file*. It's an ordinary function here
// (so a syntax error is caught by smoke-site and it can be read normally) and
// is serialized with .toString() into the page.
function viewerMain(D) {
  var $ = function (id) { return document.getElementById(id); };
  var TABS = [
    ["posts", "posts"], ["replies", "replies"], ["quotes", "quotes"], ["likes", "likes"], ["reposts", "reposts"], ["follows", "following"],
  ];
  var lists = { posts: [], replies: [], quotes: [], likes: D.likes, reposts: D.reposts, follows: D.follows };
  D.posts.forEach(function (p) { (p.r ? lists.replies : p.q ? lists.quotes : lists.posts).push(p); });
  // a quote that's also a reply lives under replies; show quotes that reply there too
  D.posts.forEach(function (p) { if (p.r && p.q) lists.quotes.push(p); });
  var state = { tab: "posts", q: "", sort: "new", year: "", shown: 100 };
  var STEP = 100;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function link(text) { return esc(text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'); }
  function web(uri) {
    var m = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/(.+)$/.exec(uri || "");
    return m ? "https://bsky.app/profile/" + m[1] + "/post/" + m[2] : "";
  }
  function when(t) {
    if (!t) return "";
    var d = new Date(t);
    return isNaN(d) ? t : d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function imgs(list) {
    return list && list.length ? '<div class="imgs">' + list.map(function (u) { return '<a href="' + esc(u.replace("feed_thumbnail", "feed_fullsize")) + '" target="_blank" rel="noopener"><img loading="lazy" src="' + esc(u) + '" alt=""></a>'; }).join("") + "</div>" : "";
  }
  function refCard(uri, label) {
    if (!uri) return "";
    var p = D.refs[uri];
    if (!p) return '<div class="ref gone">' + esc(label) + ' · unavailable (deleted, blocked, or not fetched) · <a href="' + esc(web(uri)) + '" target="_blank" rel="noopener">open on bsky</a></div>';
    return '<div class="ref"><b>' + esc(p.n || p.a) + '</b> <span class="dim">@' + esc(p.a) + " · " + esc(when(p.t)) + "</span><div class=\"txt\">" + link(p.x) + "</div>" + imgs(p.i) + "</div>";
  }
  function timeOf(it) { return it.t || ""; }

  function card(it, tab) {
    if (tab === "follows") {
      return '<article><b>' + esc(it.n || it.h || it.d) + '</b> ' + (it.h ? '<span class="dim">@' + esc(it.h) + "</span> " : "") +
        '<span class="dim">· followed ' + esc(when(it.t)) + '</span> <a href="https://bsky.app/profile/' + esc(it.h || it.d) + '" target="_blank" rel="noopener">profile</a></article>';
    }
    if (tab === "likes" || tab === "reposts") {
      var p = D.refs[it.s];
      var head = '<div class="dim">' + (tab === "likes" ? "♥ liked " : "↻ reposted ") + esc(when(it.t)) + "</div>";
      if (!p) return "<article>" + head + refCard(it.s, "post") + "</article>";
      return "<article>" + head + '<b>' + esc(p.n || p.a) + '</b> <span class="dim">@' + esc(p.a) + " · " + esc(when(p.t)) + '</span> <a class="open" href="' + esc(web(it.s)) + '" target="_blank" rel="noopener">open</a><div class="txt">' + link(p.x) + "</div>" + imgs(p.i) + "</article>";
    }
    var h = '<div class="dim">' + esc(when(it.t)) + ' · <a href="' + esc(web(it.u)) + '" target="_blank" rel="noopener">open</a></div>';
    return "<article>" + h + (it.r ? refCard(it.r, "replying to") : "") + '<div class="txt">' + link(it.x) + "</div>" + imgs(it.i) + (it.q ? refCard(it.q, "quoting") : "") + "</article>";
  }

  function haystack(it, tab) {
    if (tab === "follows") return ((it.n || "") + " " + (it.h || "") + " " + it.d).toLowerCase();
    if (tab === "likes" || tab === "reposts") { var p = D.refs[it.s]; return p ? (p.n + " " + p.a + " " + p.x).toLowerCase() : it.s.toLowerCase(); }
    var q = it.q && D.refs[it.q], r = it.r && D.refs[it.r];
    return (it.x + " " + (q ? q.x + " " + q.a : "") + " " + (r ? r.x + " " + r.a : "")).toLowerCase();
  }

  function filtered() {
    var tab = state.tab, term = state.q.trim().toLowerCase();
    var arr = lists[tab].filter(function (it) {
      if (state.year && timeOf(it).slice(0, 4) !== state.year) return false;
      return !term || haystack(it, tab).indexOf(term) !== -1;
    });
    arr = arr.slice().sort(function (a, b) { return timeOf(a) < timeOf(b) ? -1 : timeOf(a) > timeOf(b) ? 1 : 0; });
    if (state.sort === "new") arr.reverse();
    return arr;
  }

  function render() {
    var arr = filtered();
    var out = arr.slice(0, state.shown).map(function (it) { return card(it, state.tab); }).join("");
    $("list").innerHTML = out || '<p class="dim empty">nothing here' + (state.q || state.year ? " matches that filter" : "") + ".</p>";
    $("count").textContent = arr.length.toLocaleString() + " " + state.tab;
    $("more").hidden = arr.length <= state.shown;
    $("more").textContent = "show more (" + Math.min(STEP, arr.length - state.shown).toLocaleString() + " of " + (arr.length - state.shown).toLocaleString() + " left)";
  }

  function renderTabs() {
    $("tabs").innerHTML = TABS.map(function (t) {
      return '<button type="button" class="tab' + (t[0] === state.tab ? " on" : "") + '" data-tab="' + t[0] + '">' + t[1] + " <span>" + lists[t[0]].length.toLocaleString() + "</span></button>";
    }).join("");
  }

  function renderYears() {
    var ys = {};
    lists[state.tab].forEach(function (it) { var y = timeOf(it).slice(0, 4); if (y) ys[y] = 1; });
    $("year").innerHTML = '<option value="">all years</option>' + Object.keys(ys).sort().reverse().map(function (y) { return '<option value="' + y + '"' + (y === state.year ? " selected" : "") + ">" + y + "</option>"; }).join("");
  }

  $("tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-tab]");
    if (!b) return;
    state.tab = b.getAttribute("data-tab"); state.shown = STEP; state.year = "";
    renderTabs(); renderYears(); render();
  });
  $("q").addEventListener("input", function () { state.q = $("q").value; state.shown = STEP; render(); });
  $("sort").addEventListener("change", function () { state.sort = $("sort").value; state.shown = STEP; render(); });
  $("year").addEventListener("change", function () { state.year = $("year").value; state.shown = STEP; render(); });
  $("more").addEventListener("click", function () { state.shown += STEP; render(); });

  $("who").textContent = "@" + D.handle;
  $("meta").textContent = "backup of " + D.did + " · exported " + when(D.exportedAt) + " · repo rev " + D.rev;
  document.title = "@" + D.handle + " — account archive";
  renderTabs(); renderYears(); render();
}

const VIEWER_CSS = `
:root{color-scheme:light dark;--bg:#f5f8fa;--card:#fff;--line:#d9e2e8;--fg:#14232c;--dim:#6a7f8a;--acc:#d9622b}
@media(prefers-color-scheme:dark){:root{--bg:#0e1a22;--card:#13242e;--line:#25404f;--fg:#e4f1f6;--dim:#8aa9b6;--acc:#ff8a4c}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}
main{max-width:680px;margin:0 auto;padding:0 12px 60px}
header{padding:22px 0 8px}h1{margin:0;font-size:22px}.dim{color:var(--dim);font-size:12.5px}
a{color:var(--acc)}
#tabs{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0 10px;position:sticky;top:0;background:var(--bg);padding:8px 0;z-index:2}
.tab{font:inherit;font-size:13px;padding:6px 12px;border:1px solid var(--line);border-radius:99px;background:var(--card);color:var(--fg);cursor:pointer}
.tab span{color:var(--dim)}.tab.on{background:var(--acc);border-color:var(--acc);color:#fff}.tab.on span{color:#ffe}
.bar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.bar input,.bar select{font:inherit;font-size:14px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--fg)}
.bar input{flex:1;min-width:140px}
article{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:10px;overflow-wrap:anywhere}
.txt{white-space:pre-wrap;margin:4px 0}
.ref{border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin:8px 0;font-size:14px}.ref.gone{color:var(--dim);font-size:12.5px}
.imgs{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.imgs img{max-height:220px;max-width:100%;border-radius:8px;display:block}
.open{font-size:12px}#more{display:block;margin:14px auto;font:inherit;padding:9px 18px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--fg);cursor:pointer}
.empty{text-align:center;padding:30px 0}footer{margin-top:24px;text-align:center}
`;

function safeJson(o) {
  // Keeps the data inert inside a <script>: no early </script>, no <!-- surprises, no line-separator breakage.
  return JSON.stringify(o).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function buildViewerHtml(payload) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>account archive</title><style>${VIEWER_CSS}</style></head>
<body><main>
<header><h1 id="who"></h1><div class="dim" id="meta"></div></header>
<div id="tabs"></div>
<div class="bar"><input id="q" type="search" placeholder="search this tab"><select id="year"></select>
<select id="sort"><option value="new">newest first</option><option value="old">oldest first</option></select></div>
<div class="dim" id="count"></div>
<div id="list"></div>
<button id="more" type="button" hidden></button>
<footer class="dim">made with lifeboat.bisks.net · everything here is inside this one file; photos load from Bluesky's image CDN when you're online</footer>
</main>
<script id="data" type="application/json">${safeJson(payload)}</script>
<script>(${viewerMain.toString()})(JSON.parse(document.getElementById("data").textContent));</script>
</body></html>`;
  return new Blob([html], { type: "text/html" });
}
