// app.js — phantomzone.bisks.net client logic. Read-only throughout.
//
// Sources of the feed:
//   - blocked accounts: app.bsky.graph.block records are public, so they're
//     listed from the signed-in user's own PDS without auth.
//   - muted accounts: app.bsky.graph.getMutes (DPoP, proxied to the AppView).
//   - muted words: app.bsky.actor.getPreferences (DPoP, straight to the PDS).
//     Each word becomes an app.bsky.feed.searchPosts query (DPoP, proxied).
// - moderation lists: app.bsky.graph.getListMutes / getListBlocks (DPoP, proxied)
//   give the lists the user subscribes to; app.bsky.graph.getList (public)
//   gives each list's members, who join the feed as account sources.
// Posts by blocked/muted accounts come from the public AppView's
// getAuthorFeed (a post's text is public, no session needed).
//
// The feed is a k-way merge by time: every source keeps its fetched posts in
// order and only drained sources fetch another page, so scrolling further
// back never re-fetches the whole list.

import { login, completeLoginIfCallback, getSession, clearSession, dpopFetch } from "/lib/oauth.js";

const PUBLIC_API = "https://public.api.bsky.app";
const APPVIEW_PROXY = "did:web:api.bsky.app#bsky_appview";
// Posts revealed per "show more" click: a page-length product decision, not a
// data cap — every click reveals the next-newest posts until sources run dry.
const BATCH = 30;
// Parallel requests at once, to stay polite to the AppView with a long block list.
const CONCURRENCY = 6;

let session = null;
let accounts = new Map(); // did -> { did, handle, name, avatar, blocked, muted, lists:Set<name> }
let words = []; // [{ value, targets }]
let sources = []; // [{ id, kind, label, posts:[], pos, cursor, done, ... }]
let reasons = new Map(); // post uri -> Set of reason strings
let filter = "all";

const $ = (id) => document.getElementById(id);
const els = {
  authBar: $("authBar"),
  authMsg: $("authMsg"),
  zone: $("zone"),
  summary: $("summary"),
  filters: $("filters"),
  feed: $("feed"),
  feedMsg: $("feedMsg"),
  moreBtn: $("moreBtn"),
  shareBar: $("shareBar"),
  shareLink: $("shareLink"),
};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function escRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Run fn over items with at most CONCURRENCY in flight.
async function pool(items, fn) {
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

const base = (sess) => sess.pdsUrl.replace(/\/$/, "");

// Only a token the server calls invalid/expired means "sign in again". Any
// other 400/401/403 (e.g. a scope the PDS refuses for one method) is reported
// with the server's own message so it isn't mislabelled as an expired session.
async function deadIfAuth(res, what) {
  let msg = "";
  try {
    const j = await res.clone().json();
    msg = [j.error, j.message].filter(Boolean).join(": ");
  } catch {}
  const err = new Error(`${what} failed (${res.status}${msg ? " — " + msg : ""})`);
  if (res.status === 401 && /invalid_?token|expired/i.test(msg)) err.sessionDead = true;
  return err;
}

// --- loading the lists ---------------------------------------------------

async function fetchMutedWords(sess) {
  const res = await dpopFetch(sess, `${base(sess)}/xrpc/app.bsky.actor.getPreferences`, { headers: { accept: "application/json" } });
  if (!res.ok) throw await deadIfAuth(res, "getPreferences");
  const data = await res.json();
  const now = Date.now();
  const out = [];
  for (const pref of data.preferences || []) {
    if (pref.$type !== "app.bsky.actor.defs#mutedWordsPref") continue;
    for (const item of pref.items || []) {
      if (!item.value) continue;
      if (item.expiresAt && Date.parse(item.expiresAt) < now) continue; // expired, no longer live
      out.push({ value: item.value, targets: item.targets && item.targets.length ? item.targets : ["content"] });
    }
  }
  return out;
}

async function fetchMutes(sess) {
  const out = [];
  let cursor;
  do {
    const url = new URL(`${base(sess)}/xrpc/app.bsky.graph.getMutes`);
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await dpopFetch(sess, url.toString(), { headers: { accept: "application/json", "atproto-proxy": APPVIEW_PROXY } });
    if (!res.ok) throw await deadIfAuth(res, "getMutes");
    const data = await res.json();
    const page = data.mutes || [];
    out.push(...page);
    cursor = page.length ? data.cursor : undefined;
  } while (cursor);
  return out;
}

// Blocks are public repo records, so no auth: page the collection until the cursor runs out.
async function fetchBlockDids(sess) {
  const out = [];
  let cursor;
  do {
    const url = new URL(`${base(sess)}/xrpc/com.atproto.repo.listRecords`);
    url.searchParams.set("repo", sess.did);
    url.searchParams.set("collection", "app.bsky.graph.block");
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`couldn't list your blocks (${res.status})`);
    const data = await res.json();
    const page = data.records || [];
    for (const r of page) if (r.value?.subject) out.push(r.value.subject);
    cursor = page.length ? data.cursor : undefined;
  } while (cursor);
  return out;
}

// Moderation lists the user subscribes to (mute lists and block lists), each
// { uri, name }. Paged until the cursor runs out.
async function fetchSubscribedLists(sess, method) {
  const out = [];
  let cursor;
  do {
    const url = new URL(`${base(sess)}/xrpc/app.bsky.graph.${method}`);
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await dpopFetch(sess, url.toString(), { headers: { accept: "application/json", "atproto-proxy": APPVIEW_PROXY } });
    if (!res.ok) throw await deadIfAuth(res, method);
    const data = await res.json();
    const page = data.lists || [];
    for (const l of page) out.push({ uri: l.uri, name: l.name || l.uri.split("/").pop() });
    cursor = page.length ? data.cursor : undefined;
  } while (cursor);
  return out;
}

// Every member of one list, via the public AppView, paged to exhaustion.
async function fetchListMembers(list) {
  const out = [];
  let cursor;
  do {
    const url = new URL(`${PUBLIC_API}/xrpc/app.bsky.graph.getList`);
    url.searchParams.set("list", list.uri);
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`getList failed (${res.status})`);
    const data = await res.json();
    const page = data.items || [];
    for (const i of page) if (i.subject?.did) out.push(i.subject);
    cursor = page.length ? data.cursor : undefined;
  } while (cursor);
  return out;
}

async function loadZone() {
  let mutesError = "";
  setAuthMsg("opening the Phantom Zone…");
  try {
    const [w, mutes, blockDids] = await Promise.all([fetchMutedWords(session), fetchMutes(session).catch((e) => {
      if (e.sessionDead) throw e;
      mutesError = e.message;
      return [];
    }), fetchBlockDids(session)]);
    words = w;
    accounts = new Map();
    for (const m of mutes) {
      const a = getAccount(m.did);
      a.muted = true;
    }
    for (const did of blockDids) getAccount(did).blocked = true;
    setAuthMsg(mutesError ? "couldn't read your muted accounts (" + mutesError + ")" : "", !!mutesError);
    buildSources();
    renderSummary();
    els.zone.hidden = false;
    // Posts stream in while the sources are still being scanned; the moderation
    // lists load in the background and add their members as they arrive.
    showMore(true);
    loadLists();
  } catch (e) {
    if (e.sessionDead) {
      await clearSession();
      session = null;
      renderAuthBar();
      setAuthMsg("your session expired — please sign in again", true);
      return;
    }
    setAuthMsg("couldn't open the zone: " + (e.message || e), true);
  }
}

function getAccount(did) {
  if (!accounts.has(did)) accounts.set(did, { did, blocked: false, muted: false, lists: new Set() });
  return accounts.get(did);
}

// Lists degrade on their own: a refused scope (e.g. a session from before the
// list scopes were added) leaves the other tabs working.
async function loadLists() {
  const mine = session;
  let lists = [];
  try {
    const [lm, lb] = await Promise.all([fetchSubscribedLists(mine, "getListMutes"), fetchSubscribedLists(mine, "getListBlocks")]);
    const seen = new Set();
    lists = [...lm, ...lb].filter((l) => !seen.has(l.uri) && seen.add(l.uri));
  } catch (e) {
    if (e.sessionDead) {
      await clearSession();
      session = null;
      renderAuthBar();
      setAuthMsg("your session expired — please sign in again", true);
      return;
    }
    setAuthMsg("couldn't read your moderation lists (" + e.message + ") — sign out and in again to grant list access", true);
    return;
  }
  await pool(lists, async (l) => {
    const members = await fetchListMembers(l);
    if (session !== mine) return;
    for (const m of members) {
      const a = getAccount(m.did);
      a.lists.add(l.name);
      const src = sources.find((s) => s.id === "a:" + a.did);
      if (!src) {
        sources.push({ id: "a:" + a.did, kind: "lists", account: a, posts: [], pos: 0, cursor: undefined, started: false, done: false });
      } else {
        for (const p of src.posts) addReason(p.uri, "list: " + l.name);
      }
    }
    renderSummary();
    pump();
  });
}

// --- sources -------------------------------------------------------------

function buildSources() {
  sources = [];
  reasons = new Map();
  for (const a of accounts.values()) {
    sources.push({ id: "a:" + a.did, kind: a.blocked ? "blocked" : a.muted ? "muted" : "lists", account: a, posts: [], pos: 0, cursor: undefined, started: false, done: false });
  }
  for (const w of words) {
    sources.push({ id: "w:" + w.value, kind: "words", word: w, posts: [], pos: 0, cursor: undefined, started: false, done: false });
  }
}

function addReason(uri, reason) {
  if (!reasons.has(uri)) reasons.set(uri, new Set());
  reasons.get(uri).add(reason);
}

// Case-insensitive; word-boundary matched when the muted phrase starts/ends
// with a word character (so "ai" doesn't fire on "said"), plain substring
// otherwise. Approximates Bluesky's own matching, not a byte-exact copy.
function findMatch(haystack, needle) {
  if (!haystack) return false;
  const pattern = escRegExp(needle);
  const b = `${/^\w/.test(needle) ? "\\b" : ""}${pattern}${/\w$/.test(needle) ? "\\b" : ""}`;
  try {
    return new RegExp(b, "iu").test(haystack);
  } catch {
    return haystack.toLowerCase().includes(needle.toLowerCase());
  }
}

function postTags(post) {
  const tags = new Set(post.record?.tags || []);
  for (const f of post.record?.facets || []) for (const ft of f.features || []) if (ft.$type === "app.bsky.richtext.facet#tag" && ft.tag) tags.add(ft.tag);
  return [...tags];
}

function postAlts(post) {
  const embed = post.embed;
  const imgs = embed?.images || embed?.media?.images || [];
  return imgs.map((i) => i.alt).filter(Boolean);
}

function wordHits(post, w) {
  const text = post.record?.text || "";
  const content = w.targets.includes("content");
  const tag = w.targets.includes("tag");
  return (content && (findMatch(text, w.value) || postAlts(post).some((a) => findMatch(a, w.value)))) || (tag && postTags(post).some((t) => findMatch(t, w.value.replace(/^#/, ""))));
}

// Fetch the next page for one source into its posts list.
async function fetchPage(src) {
  src.started = true;
  if (src.kind === "words") {
    const w = src.word;
    const tagOnly = !w.targets.includes("content");
    const url = new URL(`${base(session)}/xrpc/app.bsky.feed.searchPosts`);
    if (tagOnly) url.searchParams.set("q", "#" + w.value.replace(/^#/, ""));
    else url.searchParams.set("q", w.value);
    if (tagOnly) url.searchParams.append("tag", w.value.replace(/^#/, ""));
    url.searchParams.set("sort", "latest");
    url.searchParams.set("limit", "100");
    if (src.cursor) url.searchParams.set("cursor", src.cursor);
    const res = await dpopFetch(session, url.toString(), { headers: { accept: "application/json", "atproto-proxy": APPVIEW_PROXY } });
    if (!res.ok) {
      src.done = true;
      return;
    }
    const data = await res.json();
    const page = data.posts || [];
    // Search is fuzzy; keep only posts that really trip the muted word.
    for (const p of page) {
      if (!wordHits(p, w)) continue;
      src.posts.push(p);
      addReason(p.uri, "word: " + w.value);
    }
    src.cursor = page.length ? data.cursor : undefined;
    if (!src.cursor) src.done = true;
    return;
  }
  const url = new URL(`${PUBLIC_API}/xrpc/app.bsky.feed.getAuthorFeed`);
  url.searchParams.set("actor", src.account.did);
  url.searchParams.set("filter", "posts_with_replies");
  url.searchParams.set("limit", "50");
  if (src.cursor) url.searchParams.set("cursor", src.cursor);
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) {
    // deactivated, taken down, or blocking the public view: nothing to show from them
    src.done = true;
    return;
  }
  const data = await res.json();
  const page = data.feed || [];
  for (const item of page) {
    if (item.reason) continue; // a repost, not their own post
    src.posts.push(item.post);
    if (src.account.blocked) addReason(item.post.uri, "blocked");
    if (src.account.muted) addReason(item.post.uri, "muted");
    for (const n of src.account.lists) addReason(item.post.uri, "list: " + n);
  }
  src.cursor = page.length ? data.cursor : undefined;
  if (!src.cursor) src.done = true;
}

// The lists tab takes every account on a subscribed list, even one that is also blocked or muted.
const inFilter = (s) => filter === "all" || (filter === "lists" ? s.account?.lists.size > 0 : s.kind === filter);
const active = () => sources.filter(inFilter);
const postTime = (p) => Date.parse(p.record?.createdAt || p.indexedAt) || 0;

// The feed is every fetched post of the active sources, newest first, cut at
// `limit`. Sources keep fetching in the background (pump) and the feed is
// redrawn as pages land, so posts show up progressively instead of after the
// whole moderation list has been scanned.
function collect() {
  const seen = new Set();
  const all = [];
  for (const s of active()) {
    for (const p of s.posts) {
      if (seen.has(p.uri)) continue; // same post from an account source and a word source
      seen.add(p.uri);
      all.push(p);
    }
  }
  all.sort((x, y) => postTime(y) - postTime(x));
  return all;
}

// A source needs another page while it could still hold a post that belongs
// in the visible window (its oldest fetched post is no older than the cutoff).
function needy(cutoff) {
  return active().filter((s) => !s.done && (!s.started || !s.posts.length || postTime(s.posts[s.posts.length - 1]) >= cutoff));
}

let pumping = false;
let gen = 0;
let renderTimer = 0;

function scheduleRender() {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = 0;
    renderFeed();
  }, 350);
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const all = collect();
      const cutoff = all.length >= limit ? postTime(all[limit - 1]) : -Infinity;
      const todo = needy(cutoff);
      if (!todo.length) break;
      const g = gen;
      await pool(todo, async (s) => {
        if (g !== gen || s.done) return;
        try {
          await fetchPage(s);
        } catch {
          s.done = true;
        }
        scheduleRender();
      });
    }
  } finally {
    pumping = false;
    renderFeed();
  }
}

function renderFeed() {
  const all = collect().slice(0, limit);
  els.feed.innerHTML = all.map(renderPost).join("");
  const src = active();
  const pending = src.filter((s) => !s.done).length;
  const more = collect().length > limit || (!pumping && pending > 0);
  els.moreBtn.hidden = !(collect().length > limit);
  if (pumping) setFeedMsg(`scanning ${src.length - pending} of ${src.length} sources…`);
  else setFeedMsg(!all.length ? emptyMessage() : more ? "" : "that's everything in the zone.");
}

let limit = BATCH;
function showMore(reset) {
  if (reset) {
    limit = BATCH;
    gen++;
    els.feed.innerHTML = "";
  } else {
    limit += BATCH;
  }
  renderFeed();
  pump();
}

function emptyMessage() {
  if (!sources.length) return "nothing is blocked or muted on this account. the zone is empty.";
  return "nothing to show for this filter.";
}

// --- rendering -----------------------------------------------------------

function ago(iso) {
  const t = Date.parse(iso);
  if (!t) return "";
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 3600) return Math.round(s / 60) + "m";
  if (s < 86400) return Math.round(s / 3600) + "h";
  if (s < 86400 * 365) return Math.round(s / 86400) + "d";
  return (s / 86400 / 365).toFixed(1) + "y";
}

function renderPost(post) {
  const a = post.author || {};
  const rkey = post.uri.split("/").pop();
  const href = `https://bsky.app/profile/${encodeURIComponent(a.handle || a.did)}/post/${rkey}`;
  const text = esc(post.record?.text || "").replace(/\n/g, "<br>");
  const imgs = (post.embed?.images || post.embed?.media?.images || [])
    .slice(0, 4)
    .map((i) => `<img src="${esc(i.thumb)}" alt="${esc(i.alt || "")}" loading="lazy" />`)
    .join("");
  const badges = [...(reasons.get(post.uri) || [])]
    .map((r) => `<span class="badge ${r.startsWith("word") ? "word" : r.startsWith("list") ? "list" : r}">${esc(r)}</span>`)
    .join("");
  return `<article class="post">
    <div class="post-head">
      ${a.avatar ? `<img class="av" src="${esc(a.avatar)}" alt="" loading="lazy" />` : `<span class="av"></span>`}
      <span class="who"><b>${esc(a.displayName || a.handle)}</b> <span class="dim">@${esc(a.handle)}</span></span>
      <a class="when" href="${esc(href)}" target="_blank" rel="noopener">${esc(ago(post.record?.createdAt || post.indexedAt))}</a>
    </div>
    <div class="post-text">${text}</div>
    ${imgs ? `<div class="imgs">${imgs}</div>` : ""}
    <div class="badges">${badges}</div>
  </article>`;
}

function renderSummary() {
  const blocked = [...accounts.values()].filter((a) => a.blocked).length;
  const muted = [...accounts.values()].filter((a) => a.muted && !a.blocked).length;
  const listed = [...accounts.values()].filter((a) => a.lists.size).length;
  const plural = (n, s) => `${n} ${s}${n === 1 ? "" : "s"}`;
  els.summary.textContent = `${plural(blocked, "blocked account")} · ${plural(muted, "muted account")} · ${plural(words.length, "muted word")} · ${plural(listed, "account")} on your lists`;
  els.shareLink.href = `https://bsky.app/intent/compose?text=${encodeURIComponent(`my Phantom Zone: ${plural(blocked, "blocked account")}, ${plural(muted, "muted account")} and ${plural(words.length, "muted word")}, all in one feed 👻\n\nphantomzone.bisks.net`)}`;
  els.shareBar.hidden = false;
  for (const b of els.filters.querySelectorAll("button")) b.classList.toggle("on", b.dataset.f === filter);
}

// --- auth bar --------------------------------------------------------------

function renderAuthBar() {
  if (session) {
    els.authBar.innerHTML = `signed in as <b>@${esc(session.handle)}</b> · <a id="signOutLink">sign out</a>`;
    $("signOutLink").onclick = async () => {
      await clearSession();
      session = null;
      sources = [];
      els.feed.innerHTML = "";
      els.zone.hidden = true;
      els.shareBar.hidden = true;
      renderAuthBar();
    };
  } else {
    els.authBar.innerHTML = `
      <input id="signinHandle" placeholder="you.bsky.social" autocomplete="username" />
      <button id="signInBtn" class="btn primary">sign in to enter the zone</button>
    `;
    const handleInput = $("signinHandle");
    const go = async () => {
      const h = handleInput.value.trim().replace(/^@+/, "");
      if (!h) return;
      setAuthMsg("redirecting to your PDS…");
      try {
        await login(h);
      } catch (e) {
        setAuthMsg(e.message || String(e), true);
      }
    };
    $("signInBtn").onclick = go;
    handleInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") go();
    });
    if (window.attachHandleTypeahead) window.attachHandleTypeahead(handleInput);
  }
}

function setAuthMsg(text, isErr) {
  els.authMsg.textContent = text || "";
  els.authMsg.style.color = isErr ? "var(--bad)" : "var(--dim)";
}
function setFeedMsg(text, isErr) {
  els.feedMsg.textContent = text || "";
  els.feedMsg.style.color = isErr ? "var(--bad)" : "var(--dim)";
}

// --- boot --------------------------------------------------------------

async function boot() {
  $("ceeHook")?.addEventListener("click", () => {
    const input = $("signinHandle");
    if (!input) return;
    input.value = "@cee.wtf";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.focus();
  });

  els.moreBtn.addEventListener("click", () => showMore(false));
  els.filters.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-f]");
    if (!b || !sources.length) return;
    filter = b.dataset.f;
    for (const x of els.filters.querySelectorAll("button")) x.classList.toggle("on", x === b);
    showMore(true);
  });

  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    setAuthMsg(e.message || String(e), true);
    session = await getSession();
  }

  renderAuthBar();
  if (session) await loadZone();
}

boot();
