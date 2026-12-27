// yearlikes — an account's most-liked posts of a year. The account's whole
// repo comes down in one getRepo CAR (lib/car.js, no page limit), posts are
// filtered to the year by createdAt, then like counts come from the AppView's
// getPosts, which takes 25 URIs per call (a hard API limit) — every post of the
// year gets counted, none sampled.
import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";

const PUB = "https://public.api.bsky.app/xrpc";
const GETPOSTS_BATCH = 25; // app.bsky.feed.getPosts maxes out at 25 uris
const CONCURRENCY = 4; // simultaneous getPosts calls, to stay polite to the AppView
const SHOW_STEP = 50; // rows rendered per "show more" click (render cost only; all are ranked)

const $ = (id) => document.getElementById(id);
const form = $("goForm"), handleIn = $("handle"), yearIn = $("year"), repliesIn = $("replies");
const goBtn = $("goBtn"), msg = $("msg"), result = $("result"), summary = $("summary");
const feed = $("feed"), moreBtn = $("more"), shareA = $("share");

let ranked = [], shown = 0, who = null;

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export function normalizeHandle(s) {
  return (s || "").trim().replace(/^@/, "").replace(/^at:\/\//, "")
    .replace(/^https?:\/\/(bsky\.app\/profile\/)?/, "").split("/")[0];
}

async function resolve(actor) {
  if (actor.startsWith("did:")) return actor;
  const d = await jget(`${PUB}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(actor)}`);
  if (!d.did) throw new Error(`couldn't resolve "${actor}"`);
  return d.did;
}

function setMsg(t, err) { msg.textContent = t; msg.classList.toggle("err", !!err); }

async function hydrate(uris, onProgress) {
  const batches = [];
  for (let i = 0; i < uris.length; i += GETPOSTS_BATCH) batches.push(uris.slice(i, i + GETPOSTS_BATCH));
  const out = new Map();
  let next = 0, done = 0;
  async function worker() {
    while (next < batches.length) {
      const b = batches[next++];
      const u = new URL(`${PUB}/app.bsky.feed.getPosts`);
      for (const x of b) u.searchParams.append("uris", x);
      try {
        const d = await jget(u.toString());
        for (const p of d.posts || []) out.set(p.uri, p);
      } catch (e) {
        // a failed batch leaves those posts at 0 likes rather than killing the run
        console.warn("getPosts batch failed", e);
      }
      done += b.length;
      onProgress(done, uris.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker));
  return out;
}

function imagesOf(post) {
  const e = post && post.embed;
  if (!e) return [];
  if (e.images) return e.images;
  if (e.media && e.media.images) return e.media.images;
  return [];
}

function render() {
  const end = Math.min(ranked.length, shown + SHOW_STEP);
  for (; shown < end; shown++) {
    const r = ranked[shown];
    const li = document.createElement("li");
    li.className = "card post";
    const rank = document.createElement("div");
    rank.className = "rank";
    rank.textContent = "#" + (shown + 1);
    const body = document.createElement("div");
    body.className = "body";
    const meta = document.createElement("div");
    meta.className = "meta";
    const likes = document.createElement("span");
    likes.className = "likes";
    likes.textContent = `♥ ${r.likes.toLocaleString()}`;
    const link = document.createElement("a");
    link.href = r.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = r.date + " · view on bsky ↗";
    meta.append(likes, link);
    const text = document.createElement("div");
    text.className = "text" + (r.gone ? " gone" : "");
    text.textContent = r.gone ? (r.text || "(post no longer on the AppView)") : r.text;
    body.append(meta, text);
    if (r.imgs.length) {
      const g = document.createElement("div");
      g.className = "imgs" + (r.imgs.length === 1 ? " one" : "");
      for (const im of r.imgs) {
        const img = document.createElement("img");
        img.loading = "lazy";
        img.src = im.thumb;
        img.alt = im.alt || "";
        g.append(img);
      }
      body.append(g);
    }
    li.append(rank, body);
    feed.append(li);
  }
  moreBtn.classList.toggle("hidden", shown >= ranked.length);
}

async function run() {
  const actor = normalizeHandle(handleIn.value);
  const year = parseInt(yearIn.value, 10);
  if (!actor) return setMsg("type a handle first", true);
  if (!(year >= 2022 && year <= 2100)) return setMsg("pick a year (bluesky starts in 2022)", true);
  goBtn.disabled = true;
  result.classList.add("hidden");
  feed.textContent = "";
  try {
    setMsg("resolving handle…");
    const did = await resolve(actor);
    const pds = await resolvePds(did);
    if (!pds) throw new Error("couldn't find that account's PDS");
    const prof = await jget(`${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`).catch(() => null);
    who = { did, handle: (prof && prof.handle) || actor };
    const { records } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", (t) => setMsg(t));
    const prefix = String(year) + "-";
    const mine = records.filter((r) => {
      if (!(r.value.createdAt || "").startsWith(prefix)) return false;
      return repliesIn.checked || !r.value.reply;
    });
    if (!mine.length) {
      setMsg(`no ${repliesIn.checked ? "" : "top-level "}posts from ${year} on @${who.handle}.`);
      return;
    }
    const hyd = await hydrate(mine.map((r) => r.uri), (d, n) => setMsg(`counting likes… ${d}/${n} posts`));
    ranked = mine.map((r) => {
      const p = hyd.get(r.uri);
      const rkey = r.uri.split("/").pop();
      return {
        likes: (p && p.likeCount) || 0,
        url: `https://bsky.app/profile/${did}/post/${rkey}`,
        date: (r.value.createdAt || "").slice(0, 10),
        text: (p && p.record && p.record.text) || r.value.text || "",
        gone: !p,
        imgs: imagesOf(p),
      };
    }).sort((a, b) => b.likes - a.likes || (a.date < b.date ? 1 : -1));
    shown = 0;
    const total = ranked.reduce((s, r) => s + r.likes, 0);
    summary.textContent = `@${who.handle} · ${ranked.length.toLocaleString()} posts in ${year} · ${total.toLocaleString()} likes total`;
    const top = ranked[0];
    const intent = `my most-liked bluesky post of ${year} got ${top.likes.toLocaleString()} likes:\n${top.url}\n\nfind yours: https://yearlikes.bisks.net/`;
    shareA.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(intent);
    result.classList.remove("hidden");
    render();
    setMsg("");
  } catch (e) {
    setMsg(String(e.message || e), true);
  } finally {
    goBtn.disabled = false;
  }
}

form.addEventListener("submit", (e) => { e.preventDefault(); run(); });
moreBtn.addEventListener("click", render);
if (window.attachHandleTypeahead) window.attachHandleTypeahead(handleIn);
