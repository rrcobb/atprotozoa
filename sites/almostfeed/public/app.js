import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";
import { login, completeLoginIfCallback, getSession, clearSession } from "./lib/oauth.js";

const AV = "https://public.api.bsky.app/xrpc/";
const HIDE_KEY = "almostfeed.hidden.v1";
// getPosts accepts at most 25 uris per call (AppView limit).
const HYDRATE_BATCH = 25;
// Likes hydrated per "look further back" press: a UI pacing choice (each press
// is 4 AppView calls), not a limit on how far back it can go.
const PAGE_LIKES = 100;
// Followed accounts fetched per press in "people you follow" mode: also a pacing
// choice (one getAuthorFeed call each), run FEED_PARALLEL at a time.
const PAGE_FOLLOWS = 15;
const FEED_PARALLEL = 5;
// Posts read per followed account (getAuthorFeed's own maximum is 100).
const FEED_LIMIT = 30;

// Everything downloaded for a handle+mode (parsed repo, hydrated posts, queues)
// is kept in IndexedDB so a refresh restores the page instead of re-downloading.
// IndexedDB structured-clones Sets and Maps, so the state object is stored as is.
const LAST_KEY = "almostfeed.last.v1";
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open("almostfeed", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("runs");
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function cacheGet(key) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => { const q = db.transaction("runs").objectStore("runs").get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  } catch { return null; }
}
async function cachePut(key, val) {
  try {
    const db = await idb();
    await new Promise((res, rej) => { const t = db.transaction("runs", "readwrite"); t.objectStore("runs").put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch {}
}
const cacheKey = (h, mode) => h + "|" + mode;
function saveState() {
  if (!state) return;
  state.savedAt = Date.now();
  localStorage.setItem(LAST_KEY, JSON.stringify({ handle: state.handle, mode: state.mode }));
  cachePut(cacheKey(state.handle, state.mode), state);
}

const $ = (id) => document.getElementById(id);
let hidden = new Set(JSON.parse(localStorage.getItem(HIDE_KEY) || "[]"));
let state = null; // { did, handle, queue, found, repliedTo, repliedRoots, scanned }

$("secret").onclick = () => { const i = $("handle"); i.value = "@cee.wtf"; i.dispatchEvent(new Event("input")); i.dispatchEvent(new Event("change")); i.focus(); };
if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));

const cleanHandle = (s) => s.trim().replace(/^@/, "").toLowerCase();
const status = (msg, err) => { $("status").textContent = msg; $("status").className = err ? "err" : ""; };

function ago(iso) {
  const s = Math.max(1, (Date.now() - new Date(iso)) / 1000 | 0);
  if (s < 3600) return (s / 60 | 0 || 1) + "m";
  if (s < 86400) return (s / 3600 | 0) + "h";
  if (s < 86400 * 365) return (s / 86400 | 0) + "d";
  return (s / 86400 / 365 | 0) + "y";
}
const didOf = (uri) => uri.split("/")[2];
// Where post/profile links open. A page can't tell which apps are installed, so this is a
// remembered choice. parfait.social serves universal/app links (assetlinks + apple-app-site-association),
// so with its app installed, a parfait.social link opens in the app; otherwise it opens its web client.
const CLIENT_KEY = "almostfeed:client";
const CLIENTS = { bsky: "https://bsky.app", parfait: "https://parfait.social" };
let client = localStorage.getItem(CLIENT_KEY) in CLIENTS ? localStorage.getItem(CLIENT_KEY) : "bsky";
const profileUrl = (who) => client === "parfait" ? `${CLIENTS.parfait}/${who}` : `${CLIENTS.bsky}/profile/${who}`;
const postPath = (handle, uri) => client === "parfait" ? `${CLIENTS.parfait}/${handle}/post/${uri.split("/").pop()}` : `${CLIENTS.bsky}/profile/${handle}/post/${uri.split("/").pop()}`;
const webUrl = (p) => postPath(p.author.handle, p.uri);

async function resolve(h) {
  if (h.startsWith("did:")) return h;
  const r = await fetch(AV + "com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(h));
  if (!r.ok) throw new Error("couldn't resolve " + h);
  return (await r.json()).did;
}

async function start(raw, fresh) {
  const h = cleanHandle(raw);
  if (!h) return;
  $("go").disabled = true;
  $("list").innerHTML = ""; $("bar").hidden = true; $("more").hidden = true;
  try {
    const cached = fresh ? null : await cacheGet(cacheKey(h, $("mode").value));
    if (cached && cached.found) {
      state = cached;
      const run = state;
      render();
      $("more").hidden = pending() === 0;
      status(`restored from this browser's cache (saved ${ago(new Date(state.savedAt || Date.now()).toISOString())} ago). Press "re-download" for fresh data.`);
      if (!run.magicDone) loadMagic(run).then(() => { if (run === state) { render(); saveState(); } }).catch(() => {});
      return;
    }
    status("resolving " + h + "…");
    const did = await resolve(h);
    const pds = await resolvePds(did);
    if (!pds) throw new Error("couldn't find that account's PDS");
    const { records } = await fetchRepoRecordsWithKeys(pds, did, ["app.bsky.feed.like", "app.bsky.feed.post", "app.bsky.graph.follow"], status);
    const repliedTo = new Set(), repliedRoots = new Set();
    const likes = [], follows = [];
    const affinity = new Map(); // author did -> how often I liked or answered them
    const bump = (d, n) => { if (d) affinity.set(d, (affinity.get(d) || 0) + n); };
    for (const { uri, value: v } of records) {
      if (v.$type === "app.bsky.feed.post" && v.reply) {
        repliedTo.add(v.reply.parent?.uri);
        repliedRoots.add(v.reply.root?.uri);
        bump(v.reply.parent?.uri && didOf(v.reply.parent.uri), 3);
      } else if (v.$type === "app.bsky.graph.follow" && v.subject) {
        follows.push(v.subject);
      } else if (v.$type === "app.bsky.feed.like" && v.subject?.uri?.includes("/app.bsky.feed.post/")) {
        likes.push({ uri: v.subject.uri, likedAt: v.createdAt });
        bump(didOf(v.subject.uri), 1);
      }
    }
    // Newest like first; skip my own posts and anything I've already replied to directly.
    likes.sort((a, b) => (a.likedAt < b.likedAt ? 1 : -1));
    const queue = likes.filter((l) => didOf(l.uri) !== did && !repliedTo.has(l.uri));
    // Followed accounts I engage with most come first.
    const followQueue = follows.filter((d) => d !== did).sort((a, b) => (affinity.get(b) || 0) - (affinity.get(a) || 0));
    const likedAt = new Map(likes.map((l) => [l.uri, l.likedAt]));
    state = { magic: [], did, handle: h, queue, followQueue, totalFollows: followQueue.length, found: [], seen: new Set(), likedAt, affinity, repliedTo, repliedRoots, totalLikes: likes.length, mode: $("mode").value };
    const run = state;
    await more();
    loadMagic(run).then(() => { if (run === state) { render(); saveState(); } }).catch(() => {});
  } catch (e) {
    status(e.message, true);
  } finally {
    $("go").disabled = false;
  }
}

const pending = () => (state.mode === "follows" ? state.followQueue : state.queue).length;

async function more() {
  $("more").disabled = true;
  try {
    if (state.mode === "follows") await moreFollows(); else await moreLikes();
  } finally {
    $("more").hidden = pending() === 0;
    $("more").disabled = false;
    saveState();
  }
}

async function moreFollows() {
  const batch = state.followQueue.splice(0, PAGE_FOLLOWS);
  for (let i = 0; i < batch.length; i += FEED_PARALLEL) {
    status(`reading posts from people you follow… ${state.totalFollows - state.followQueue.length - batch.length + i} of ${state.totalFollows}`);
    await Promise.all(batch.slice(i, i + FEED_PARALLEL).map(async (actor) => {
      try {
        const r = await fetch(AV + `app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&filter=posts_no_replies&limit=${FEED_LIMIT}`);
        if (!r.ok) throw new Error("AppView " + r.status);
        for (const { post, reason } of (await r.json()).feed) {
          if (reason || post.author.did !== actor || state.seen.has(post.uri)) continue; // skip reposts
          state.seen.add(post.uri);
          if (state.repliedTo.has(post.uri)) continue;
          const item = classify(post, state.likedAt.get(post.uri));
          if (item) state.found.push(item);
        }
      } catch (e) {
        status("some feeds couldn't be fetched: " + e.message, true);
      }
    }));
    render();
  }
  status(`${state.totalFollows - state.followQueue.length} of ${state.totalFollows} accounts you follow checked.`);
}

async function moreLikes() {
  const batch = state.queue.splice(0, PAGE_LIKES);
  for (let i = 0; i < batch.length; i += HYDRATE_BATCH) {
    const chunk = batch.slice(i, i + HYDRATE_BATCH);
    let posts = [];
    try {
      const r = await fetch(AV + "app.bsky.feed.getPosts?" + chunk.map((c) => "uris=" + encodeURIComponent(c.uri)).join("&"));
      if (!r.ok) throw new Error("AppView " + r.status);
      posts = (await r.json()).posts;
    } catch (e) {
      status("some posts couldn't be fetched: " + e.message, true);
    }
    const likedAt = new Map(chunk.map((c) => [c.uri, c.likedAt]));
    for (const p of posts) {
      const item = classify(p, likedAt.get(p.uri));
      if (item) state.found.push(item);
    }
    render();
  }
  status(`${state.totalLikes} likes read, ${state.totalLikes - state.queue.length} checked back to ${batch.length ? ago(batch[batch.length - 1].likedAt) : "—"} ago.`);
}

// A liked post counts as "almost replied" unless I already answered somewhere
// in its thread. The score is a nudge, not a measurement.
function classify(p, likedAt) {
  const rec = p.record || {};
  const root = rec.reply?.root?.uri || p.uri;
  if (state.repliedRoots.has(root) && root !== p.uri) return null;
  const tags = [];
  let score = 1;
  if (likedAt) { tags.push(["you liked it", true]); score += 2; }
  const aff = state.affinity.get(p.author.did) || 0;
  if (aff >= 3) { tags.push(["you engage with them", false]); score += Math.min(3, aff / 3 | 0); }
  // Engagement: a post lots of people liked but few answered is the easy one to join.
  if ((p.likeCount || 0) >= 20 && (p.replyCount || 0) < (p.likeCount || 0) / 4) { tags.push(["popular, thin replies", false]); score += 1; }
  if (rec.reply?.parent?.uri && didOf(rec.reply.parent.uri) === state.did) { tags.push(["replied to you", true]); score += 3; }
  if ((rec.text || "").includes("?")) { tags.push(["asks something", true]); score += 2; }
  if ((rec.facets || []).some((f) => f.features?.some((x) => x.did === state.did))) { tags.push(["mentions you", true]); score += 2; }
  if (p.replyCount === 0) { tags.push(["nobody replied yet", false]); score += 1; }
  return { p, likedAt, tags, score };
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; } };
const postUrl = (author, uri) => postPath(author.handle, uri);
const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n || 0));

// Post text with facets (links, mentions, hashtags). Facet offsets are UTF-8 byte
// ranges, so slice the encoded bytes rather than the JS string.
function richText(rec) {
  const box = el("div", "text");
  const text = rec.text || "";
  const facets = (rec.facets || []).filter((f) => f.index && f.features?.length).sort((a, b) => a.index.byteStart - b.index.byteStart);
  if (!facets.length) { box.textContent = text || "(no text)"; return box; }
  const enc = new TextEncoder(), dec = new TextDecoder();
  const bytes = enc.encode(text);
  let pos = 0;
  for (const f of facets) {
    if (f.index.byteStart < pos || f.index.byteEnd > bytes.length) continue;
    box.append(dec.decode(bytes.slice(pos, f.index.byteStart)));
    const label = dec.decode(bytes.slice(f.index.byteStart, f.index.byteEnd));
    const ft = f.features[0];
    let href = null;
    if (ft.$type === "app.bsky.richtext.facet#link") href = safeUrl(ft.uri);
    else if (ft.$type === "app.bsky.richtext.facet#mention") href = profileUrl(ft.did);
    else if (ft.$type === "app.bsky.richtext.facet#tag") href = "https://bsky.app/hashtag/" + encodeURIComponent(ft.tag);
    if (href) { const a = el("a", "rt", label); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; box.append(a); }
    else box.append(label);
    pos = f.index.byteEnd;
  }
  box.append(dec.decode(bytes.slice(pos)));
  return box;
}

function avatar(author) {
  const a = el("div", "av");
  const u = safeUrl(author.avatar || "");
  if (u) { const i = el("img"); i.src = u; i.alt = ""; i.loading = "lazy"; a.append(i); }
  else a.textContent = (author.displayName || author.handle || "?")[0].toUpperCase();
  return a;
}

function imagesGrid(images) {
  const g = el("div", "imgs n" + Math.min(images.length, 4));
  images.forEach((im, idx) => {
    const b = el("button", "img"); b.type = "button";
    const i = el("img"); i.src = im.thumb; i.alt = im.alt || ""; i.loading = "lazy";
    if (images.length === 1 && im.aspectRatio) b.style.aspectRatio = `${im.aspectRatio.width} / ${im.aspectRatio.height}`;
    b.append(i);
    if (im.alt) b.append(el("span", "alt", "ALT"));
    b.onclick = () => openLightbox(images, idx);
    g.append(b);
  });
  return g;
}

function externalCard(x) {
  const href = safeUrl(x.uri);
  if (!href) return null;
  const a = el("a", "ext"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
  if (x.thumb) { const i = el("img"); i.src = x.thumb; i.alt = ""; i.loading = "lazy"; a.append(i); }
  const t = el("div", "extt");
  t.append(el("div", "host", new URL(href).hostname.replace(/^www\./, "")), el("div", "extti", x.title || href));
  if (x.description) t.append(el("div", "extd", x.description));
  a.append(t);
  return a;
}

function quoteCard(r) {
  if (!r || !r.uri) return null;
  const q = el("a", "quote"); q.target = "_blank"; q.rel = "noopener";
  if (r.$type?.endsWith("viewNotFound") || r.$type?.endsWith("viewBlocked") || !r.author) {
    q.textContent = r.$type?.endsWith("viewBlocked") ? "quoted post is blocked" : "quoted post unavailable";
    q.classList.add("gone");
    return q;
  }
  q.href = postUrl(r.author, r.uri);
  const h = el("div", "qh");
  const av = avatar(r.author); av.classList.add("sm");
  h.append(av, el("b", null, r.author.displayName || r.author.handle), el("span", "when", " @" + r.author.handle));
  q.append(h, richText(r.value || {}));
  const emb = (r.embeds || [])[0];
  if (emb) { const m = embedView(emb, true); if (m) q.append(m); }
  return q;
}

// Renders an AppView embed view. `nested` skips quotes inside quotes.
function embedView(e, nested) {
  if (!e) return null;
  const t = e.$type || "";
  if (t.startsWith("app.bsky.embed.images")) return imagesGrid(e.images || []);
  if (t.startsWith("app.bsky.embed.external")) return externalCard(e.external);
  if (t.startsWith("app.bsky.embed.video")) {
    const box = el("div", "vidbox");
    if (e.thumbnail) { const i = el("img"); i.src = e.thumbnail; i.alt = e.alt || ""; i.loading = "lazy"; box.append(i); }
    box.append(el("span", "play", "▶"));
    box.onclick = () => playVideo(box, e);
    return box;
  }
  if (t.startsWith("app.bsky.embed.recordWithMedia")) {
    const wrap = el("div");
    const m = embedView(e.media, nested); if (m) wrap.append(m);
    const q = nested ? null : quoteCard(e.record?.record); if (q) wrap.append(q);
    return wrap;
  }
  if (t.startsWith("app.bsky.embed.record")) {
    const r = e.record;
    if (r?.$type?.includes("generator") || r?.$type?.includes("list") || r?.$type?.includes("starterpack")) {
      return el("div", "quote gone", (r.displayName || r.name || "a feed/list") + " · shared by " + (r.creator?.handle ? "@" + r.creator.handle : "someone"));
    }
    return nested ? el("div", "quote gone", "quoted post") : quoteCard(r);
  }
  return null;
}

// HLS playlists play natively in Safari; elsewhere fall back to the post.
function playVideo(box, e) {
  const v = document.createElement("video");
  v.controls = true; v.autoplay = true; v.playsInline = true; v.poster = e.thumbnail || "";
  if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = e.playlist; box.replaceChildren(v); }
  else { box.querySelector(".play").textContent = "open on bsky.app to watch"; box.onclick = null; box.classList.add("nohls"); }
}

let lb = null;
function openLightbox(images, idx) {
  if (!lb) {
    lb = el("div", "lb"); lb.hidden = true;
    lb.innerHTML = '<button class="x" aria-label="close">×</button><button class="pv" aria-label="previous">‹</button><img alt=""><button class="nx" aria-label="next">›</button><div class="cap"></div>';
    document.body.append(lb);
    lb.addEventListener("click", (ev) => { if (ev.target === lb || ev.target.classList.contains("x")) lb.hidden = true; });
    document.addEventListener("keydown", (ev) => {
      if (lb.hidden) return;
      if (ev.key === "Escape") lb.hidden = true;
      if (ev.key === "ArrowLeft") lb.querySelector(".pv").click();
      if (ev.key === "ArrowRight") lb.querySelector(".nx").click();
    });
  }
  let i = idx;
  const show = () => { lb.querySelector("img").src = images[i].fullsize; lb.querySelector("img").alt = images[i].alt || ""; lb.querySelector(".cap").textContent = images[i].alt || ""; };
  lb.querySelector(".pv").onclick = (ev) => { ev.stopPropagation(); i = (i + images.length - 1) % images.length; show(); };
  lb.querySelector(".nx").onclick = (ev) => { ev.stopPropagation(); i = (i + 1) % images.length; show(); };
  lb.querySelector(".pv").hidden = lb.querySelector(".nx").hidden = images.length < 2;
  show();
  lb.hidden = false;
}

// "Magic" suggestions: posts you never saw or liked that people with your taste
// did like. Collaborative filtering over public data: take your latest likes, find
// who else liked them (getLikes), read those co-likers' own latest likes from
// their PDSes, and keep what several of them liked that you haven't touched.
// All three sizes are request-pacing choices, not limits on the data: SEEDS
// getLikes calls, COLIKERS PDS reads (listRecords' own max is 100), and POOL
// posts hydrated (4 getPosts calls) out of however many candidates turn up.
const MAGIC_SEEDS = 12;
const MAGIC_COLIKERS = 10;
const MAGIC_LIKES_EACH = 100;
const MAGIC_POOL = 100;

async function loadMagic(run) {
  const seeds = [...run.likedAt.keys()].filter((u) => didOf(u) !== run.did).slice(0, MAGIC_SEEDS);
  const overlap = new Map(); // co-liker did -> how many of my seeds they liked
  await Promise.all(seeds.map(async (uri) => {
    try {
      const r = await fetch(AV + "app.bsky.feed.getLikes?limit=100&uri=" + encodeURIComponent(uri));
      if (!r.ok) return;
      for (const l of (await r.json()).likes || []) if (l.actor.did !== run.did) overlap.set(l.actor.did, (overlap.get(l.actor.did) || 0) + 1);
    } catch {}
  }));
  const colikers = [...overlap].sort((a, b) => b[1] - a[1]).slice(0, MAGIC_COLIKERS);
  const votes = new Map(); // candidate post uri -> co-likers (weighted by overlap) who liked it
  await Promise.all(colikers.map(async ([did, w]) => {
    try {
      const pds = await resolvePds(did);
      if (!pds) return;
      const r = await fetch(`${pds}/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(did)}&collection=app.bsky.feed.like&limit=${MAGIC_LIKES_EACH}`);
      if (!r.ok) return;
      for (const { value: v } of (await r.json()).records || []) {
        const u = v.subject?.uri;
        if (u && u.includes("/app.bsky.feed.post/")) votes.set(u, (votes.get(u) || 0) + w);
      }
    } catch {}
  }));
  const seen = new Set(run.found.map((i) => i.p.uri));
  const cands = [...votes].filter(([u]) => !run.likedAt.has(u) && !seen.has(u) && didOf(u) !== run.did && !run.repliedTo.has(u) && !colikers.some(([d]) => d === didOf(u)))
    .sort((a, b) => b[1] - a[1]).slice(0, MAGIC_POOL);
  const out = [];
  for (let i = 0; i < cands.length; i += HYDRATE_BATCH) {
    const chunk = cands.slice(i, i + HYDRATE_BATCH);
    try {
      const r = await fetch(AV + "app.bsky.feed.getPosts?" + chunk.map(([u]) => "uris=" + encodeURIComponent(u)).join("&"));
      if (!r.ok) continue;
      const w = new Map(chunk);
      for (const p of (await r.json()).posts) {
        const it = run === state ? classify(p, null) : null;
        if (it) out.push({ ...it, magic: true, votes: w.get(p.uri), score: it.score + Math.min(6, w.get(p.uri)) });
      }
    } catch {}
  }
  run.magic = out.sort((a, b) => b.score - a.score);
  run.magicDone = true;
}

// One suggestion in the top three cards, a second further down the page when
// the list is long enough. Slots are [index in the shown list, item].
function pickMagic(n) {
  const pool = state.magic.filter((m) => !hidden.has(m.p.uri) && !state.found.some((i) => i.p.uri === m.p.uri) && FILTERS[$("filter").value](m));
  const slots = [];
  if (pool[0]) slots.push([Math.min(1, n), pool[0]]);
  if (pool[1] && n >= 8) slots.push([7, pool[1]]);
  return slots;
}

function magicBanner(it) {
  const d = el("div", "magicnote");
  d.append(el("span", "wand", "🪄✨"), " you didn't see or like this skeet, but it's really similar to what you do like — surfacing it here");
  return d;
}

const hasMedia = (p) => /images|video|external|recordWithMedia/.test(p.embed?.$type || "");
const FILTERS = {
  all: () => true,
  asks: (i) => i.tags.some(([t]) => t === "asks something"),
  mentions: (i) => i.tags.some(([t]) => t === "mentions you" || t === "replied to you"),
  media: (i) => hasMedia(i.p),
  unanswered: (i) => i.p.replyCount === 0,
};

function card(it) {
    const p = it.p, rec = p.record;
    const card = el("article", "item" + (it.magic ? " magic" : ""));
    card.append(avatar(p.author));
    const body = el("div", "body");
    const head = el("div", "head");
    const nm = el("a", "who", p.author.displayName || p.author.handle);
    nm.href = profileUrl(p.author.handle); nm.target = "_blank"; nm.rel = "noopener";
    const when = el("a", "when", " @" + p.author.handle + " · " + ago(rec.createdAt));
    when.href = postUrl(p.author, p.uri); when.target = "_blank"; when.rel = "noopener";
    head.append(nm, when);
    body.append(head);
    if (rec.reply?.parent?.uri) body.append(el("div", "replyto", "↪ in a thread" + (didOf(rec.reply.parent.uri) === state.did ? " (replying to you)" : "")));
    body.append(richText(rec));
    const emb = embedView(p.embed, false);
    if (emb) body.append(emb);
    const tags = el("div", "tags");
    if (it.likedAt) tags.append(el("span", "tag hot", "you liked it " + ago(it.likedAt) + " ago"));
    for (const [t, hot] of it.tags) if (t !== "you liked it") tags.append(el("span", "tag" + (hot ? " hot" : ""), t));
    body.append(tags);
    const acts = el("div", "acts");
    acts.append(el("span", "stat", "💬 " + compact(p.replyCount)), el("span", "stat", "🔁 " + compact((p.repostCount || 0) + (p.quoteCount || 0))), el("span", "stat", "♥ " + compact(p.likeCount)));
    const a = el("a", "reply", "finally reply →"); a.href = postUrl(p.author, p.uri); a.target = "_blank"; a.rel = "noopener";
    const b = el("button", null, "I didn't almost");
    b.onclick = () => { hidden.add(p.uri); localStorage.setItem(HIDE_KEY, JSON.stringify([...hidden])); render(); };
    acts.append(a, b);
    body.append(acts);
    card.append(body);
  if (!it.magic) return card;
  const w = el("div", "magicwrap");
  w.append(magicBanner(it), card);
  return w;
}

function render() {
  const sort = $("sort").value;
  const shown = state.found.filter((i) => !hidden.has(i.p.uri) && FILTERS[$("filter").value](i));
  shown.sort(sort === "score" ? (a, b) => b.score - a.score || (a.likedAt < b.likedAt ? 1 : -1) : sort === "posted" ? (a, b) => (a.p.record.createdAt < b.p.record.createdAt ? 1 : -1) : (a, b) => ((a.likedAt || "") < (b.likedAt || "") ? 1 : -1));
  $("bar").hidden = false;
  $("count").textContent = shown.length + " almost-replies";
  const list = $("list");
  list.innerHTML = "";
  if (!shown.length && state.found.length) list.append(el("div", "empty", "nothing matches this filter."));
  const magic = pickMagic(shown.length);
  shown.forEach((it, i) => {
    for (const [at, m] of magic) if (at === i) list.append(card(m));
    list.append(card(it));
  });
  // A short list still gets its one top-three suggestion, after the last card.
  for (const [at, m] of magic) if (at >= shown.length) list.append(card(m));
  const share = $("share");
  share.hidden = false;
  share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(`${shown.length} posts I almost replied to (and liked instead).\n\nhttps://almostfeed.bisks.net`);
}

// Sign-in gate: the feed is built from the signed-in account's own likes and
// follows, so you can only run it for yourself. OAuth scope is the bare "atproto"
// (identity only, no repo access); the repo/AppView reads that follow are public.
let session = null;
try { session = (await completeLoginIfCallback()) || (await getSession()); }
catch (e) { status("sign-in failed: " + e.message, true); }

function renderAuth() {
  const on = !!session;
  $("handle").hidden = on;
  $("mode").hidden = !on;
  $("go").textContent = on ? "Find them" : "Sign in with Bluesky";
  $("who").hidden = !on;
  if (on) $("whoName").textContent = "@" + session.handle;
}
renderAuth();

$("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (session) return start(session.handle);
  const h = cleanHandle($("handle").value);
  if (!h) return;
  $("go").disabled = true;
  status("redirecting to Bluesky…");
  try { await login(h); } // redirects away
  catch (err) { $("go").disabled = false; status(err.message, true); }
});
$("signout").addEventListener("click", async () => {
  await clearSession();
  session = null; state = null;
  localStorage.removeItem(LAST_KEY);
  $("list").innerHTML = ""; $("bar").hidden = true; $("more").hidden = true;
  status("");
  renderAuth();
});
$("refetch").addEventListener("click", () => session && start(session.handle, true));

// Reload: restore the signed-in account's cached run.
if (session) {
  try {
    const last = JSON.parse(localStorage.getItem(LAST_KEY) || "null");
    if (last?.mode) $("mode").value = last.mode;
  } catch {}
  start(session.handle);
}
$("mode").addEventListener("change", () => { if (session) start(session.handle); });
$("sort").addEventListener("change", () => state && render());
$("client").value = client;
$("client").addEventListener("change", () => { client = $("client").value; localStorage.setItem(CLIENT_KEY, client); if (state) render(); });
$("more").addEventListener("click", () => more());

$("filter").addEventListener("change", () => state && render());
