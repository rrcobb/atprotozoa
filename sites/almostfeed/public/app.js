import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";

const AV = "https://public.api.bsky.app/xrpc/";
const HIDE_KEY = "almostfeed.hidden.v1";
// getPosts accepts at most 25 uris per call (AppView limit).
const HYDRATE_BATCH = 25;
// Likes hydrated per "look further back" press: a UI pacing choice (each press
// is 4 AppView calls), not a limit on how far back it can go.
const PAGE_LIKES = 100;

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
    const { records } = await fetchRepoRecordsWithKeys(pds, did, ["app.bsky.feed.like", "app.bsky.feed.post"], status);
    const repliedTo = new Set(), repliedRoots = new Set();
    const likes = [];
    for (const { uri, value: v } of records) {
      if (v.$type === "app.bsky.feed.post" && v.reply) {
        repliedTo.add(v.reply.parent?.uri);
        repliedRoots.add(v.reply.root?.uri);
      } else if (v.$type === "app.bsky.feed.like" && v.subject?.uri?.includes("/app.bsky.feed.post/")) {
        likes.push({ uri: v.subject.uri, likedAt: v.createdAt });
      }
    }
    // Newest like first; skip my own posts and anything I've already replied to directly.
    likes.sort((a, b) => (a.likedAt < b.likedAt ? 1 : -1));
    const queue = likes.filter((l) => didOf(l.uri) !== did && !repliedTo.has(l.uri));
    state = { did, handle: h, queue, found: [], repliedTo, repliedRoots, totalLikes: likes.length };
    status(`${likes.length} likes read; checking them for posts you never answered…`);
    await more();
  } catch (e) {
    status(e.message, true);
  } finally {
    $("go").disabled = false;
  }
}

async function more() {
  $("more").disabled = true;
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
  $("more").hidden = state.queue.length === 0;
  $("more").disabled = false;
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
    const when = document.createElement("span"); when.className = "when"; when.textContent = " · posted " + ago(it.p.record.createdAt) + " · you liked it " + ago(it.likedAt) + " ago";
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
$("sort").addEventListener("change", () => state && render());
$("more").addEventListener("click", () => more());
