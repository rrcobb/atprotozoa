import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";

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
const webUrl = (p) => `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split("/").pop()}`;

async function resolve(h) {
  if (h.startsWith("did:")) return h;
  const r = await fetch(AV + "com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(h));
  if (!r.ok) throw new Error("couldn't resolve " + h);
  return (await r.json()).did;
}

async function start(raw) {
  const h = cleanHandle(raw);
  if (!h) return;
  $("go").disabled = true;
  $("list").innerHTML = ""; $("bar").hidden = true; $("more").hidden = true;
  try {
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
    state = { did, handle: h, queue, followQueue, totalFollows: followQueue.length, found: [], seen: new Set(), likedAt, affinity, repliedTo, repliedRoots, totalLikes: likes.length, mode: $("mode").value };
    await more();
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

function render() {
  const sort = $("sort").value;
  const shown = state.found.filter((i) => !hidden.has(i.p.uri));
  shown.sort(sort === "score" ? (a, b) => b.score - a.score || (a.likedAt < b.likedAt ? 1 : -1) : (a, b) => (a.likedAt < b.likedAt ? 1 : -1));
  $("bar").hidden = false;
  $("count").textContent = shown.length + " almost-replies";
  const list = $("list");
  list.innerHTML = "";
  for (const it of shown) {
    const el = document.createElement("div"); el.className = "item";
    const head = document.createElement("div");
    const who = document.createElement("span"); who.className = "who"; who.textContent = (it.p.author.displayName || it.p.author.handle) + " @" + it.p.author.handle;
    const when = document.createElement("span"); when.className = "when"; when.textContent = " · posted " + ago(it.p.record.createdAt) + (it.likedAt ? " · you liked it " + ago(it.likedAt) + " ago" : "");
    head.append(who, when);
    const text = document.createElement("div"); text.className = "text"; text.textContent = it.p.record.text || "(no text)";
    const tags = document.createElement("div"); tags.className = "tags";
    for (const [t, hot] of it.tags) { const s = document.createElement("span"); s.className = "tag" + (hot ? " hot" : ""); s.textContent = t; tags.append(s); }
    const acts = document.createElement("div"); acts.className = "acts";
    const a = document.createElement("a"); a.href = webUrl(it.p); a.target = "_blank"; a.rel = "noopener"; a.textContent = "finally reply";
    const b = document.createElement("button"); b.textContent = "I didn't almost";
    b.onclick = () => { hidden.add(it.p.uri); localStorage.setItem(HIDE_KEY, JSON.stringify([...hidden])); render(); };
    acts.append(a, b);
    el.append(head, text, tags, acts);
    list.append(el);
  }
  const share = $("share");
  share.hidden = false;
  share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(`${shown.length} posts I almost replied to (and liked instead).\n\nhttps://almostfeed.bisks.net`);
}

$("f").addEventListener("submit", (e) => { e.preventDefault(); start($("handle").value); });
$("mode").addEventListener("change", () => { if ($("handle").value.trim()) start($("handle").value); });
$("sort").addEventListener("change", () => state && render());
$("more").addEventListener("click", () => more());
