import { classify, postWeight, doomIndex, secondsToMidnight, label, mood } from "./doom.js";

const WS = "wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post";
// Sliding window length: long enough to smooth out single viral posts, short
// enough that the clock reacts within minutes. A product decision, not a data cap.
const WINDOW_MS = 15 * 60 * 1000;
const FEED_MAX = 40; // posts shown on the page; display only, scoring sees every post

const $ = (id) => document.getElementById(id);
const buckets = []; // one per second: { t, posts, weight, hits }
const feed = [];
const catCounts = {};
let totalPosts = 0, totalHits = 0;

function bucketFor(now) {
  const t = Math.floor(now / 1000);
  let b = buckets[buckets.length - 1];
  if (!b || b.t !== t) { b = { t, posts: 0, weight: 0, hits: 0, cats: {} }; buckets.push(b); }
  return b;
}

function onPost(did, rkey, text) {
  const b = bucketFor(Date.now());
  b.posts++; totalPosts++;
  const hits = classify(text);
  if (!hits.length) return;
  b.weight += postWeight(hits); b.hits++; totalHits++;
  for (const h of hits) { b.cats[h.cat] = (b.cats[h.cat] || 0) + 1; catCounts[h.cat] = (catCounts[h.cat] || 0) + 1; }
  feed.unshift({ did, rkey, text, cats: hits.map((h) => h.cat), at: Date.now() });
  if (feed.length > FEED_MAX) feed.pop();
  renderFeed();
}

function windowTotals() {
  const cutoff = Date.now() - WINDOW_MS;
  while (buckets.length && buckets[0].t * 1000 < cutoff) buckets.shift();
  let posts = 0, weight = 0, hits = 0;
  const cats = {};
  for (const b of buckets) {
    posts += b.posts; weight += b.weight; hits += b.hits;
    for (const k in b.cats) cats[k] = (cats[k] || 0) + b.cats[k];
  }
  return { posts, weight, hits, cats };
}

function polar(deg, r) {
  const a = (deg - 90) * Math.PI / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
}

function drawFace() {
  let s = "";
  for (let i = 0; i < 60; i++) {
    const [x1, y1] = polar(i * 6, i % 5 ? 84 : 78), [x2, y2] = polar(i * 6, 88);
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${i % 5 ? "#444" : "#9a978c"}" stroke-width="${i % 5 ? 1 : 2}"/>`;
  }
  $("ticks").innerHTML = s;
}

let current = secondsToMidnight(0);
function render() {
  const w = windowTotals();
  const idx = doomIndex(w.weight, w.posts);
  current = secondsToMidnight(idx);
  $("time").textContent = w.posts < 500 ? "calibrating…" : label(current) + " to midnight";
  $("mood").textContent = w.posts < 500 ? "reading the room" : mood(current);
  $("idx").textContent = idx.toFixed(1);
  $("scanned").textContent = totalPosts.toLocaleString();
  $("hits").textContent = totalHits.toLocaleString();
  // hand sits at (60 - minutes) on the dial: 10 min out = 300deg, midnight = 360deg
  const deg = 360 - (current / 60) * 6;
  $("hand").setAttribute("transform", `rotate(${deg})`);
  const [x0, y0] = polar(deg, 92), [x1, y1] = polar(360, 92);
  $("arc").setAttribute("d", `M ${x0.toFixed(2)} ${y0.toFixed(2)} A 92 92 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`);
  $("cats").innerHTML = Object.entries(w.cats).sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `<span class="chip">${k} <b>${n}</b></span>`).join("");
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(
    `the cryptocalypse clock reads ${label(current)} to midnight right now, going by the bluesky timeline\nhttps://cryptocalypse.bisks.net/`);
}

function renderFeed() {
  const ul = $("feed");
  ul.textContent = "";
  for (const p of feed) {
    const li = document.createElement("li");
    const t = document.createElement("div");
    t.textContent = p.text.length > 280 ? p.text.slice(0, 280) + "…" : p.text;
    const m = document.createElement("div");
    m.className = "meta";
    const a = document.createElement("a");
    a.href = `https://bsky.app/profile/${p.did}/post/${p.rkey}`;
    a.target = "_blank"; a.rel = "noopener";
    a.textContent = "open post";
    m.append(p.cats.join(" + ") + " · ", a);
    li.append(t, m);
    ul.append(li);
  }
}

function connect() {
  const ws = new WebSocket(WS);
  ws.onopen = () => { $("conn").textContent = "live"; };
  ws.onmessage = (e) => {
    try {
      const x = JSON.parse(e.data), c = x.commit;
      if (x.kind !== "commit" || !c || c.operation !== "create" || c.collection !== "app.bsky.feed.post") return;
      const text = c.record && c.record.text;
      if (typeof text === "string") onPost(x.did, c.rkey, text);
    } catch {}
  };
  ws.onclose = () => { $("conn").textContent = "reconnecting…"; setTimeout(connect, 2000); };
  ws.onerror = () => ws.close();
}

drawFace();
render();
setInterval(render, 1000);
connect();
