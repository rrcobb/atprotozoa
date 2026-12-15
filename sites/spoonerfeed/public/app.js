import { parseDict, findSpoonerisms } from "./spooner.js";

const JETSTREAM = "wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post";
// A word only counts as a "real word" result once this many posts in the live
// stream have used it. CMUdict is full of surnames and oddities ("beal", "cro");
// everyday usage in the feed is the cheapest dictionary of what people recognise.
const COMMON_AT = 6;
// Cards kept in the DOM: purely a browser-memory/scroll-length limit; older cards fall off the bottom.
const MAX_CARDS = 150;

const $ = (id) => document.getElementById(id);
const el = { feed: $("feed"), status: $("status"), scanned: $("scanned"), found: $("found"), learned: $("learned"),
  pause: $("pause"), kinds: $("kinds"), empty: $("empty") };

let dict = null;
let paused = false;
let ws = null;
let scanned = 0, found = 0;
const counts = new Map(); // dict word -> times seen in stream (bounded by dictionary size)
const seenHit = new Set();

const common = (w) => (counts.get(w) || 0) >= COMMON_AT;
const rank = (w) => counts.get(w) || 0;

async function loadDict() {
  el.status.textContent = "loading pronunciation dictionary…";
  const res = await fetch("data/cmudict.txt.gz");
  if (!res.ok) throw new Error("dictionary " + res.status);
  const buf = new Uint8Array(await res.arrayBuffer());
  let text;
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    text = await new Response(s).text();
  } else text = new TextDecoder().decode(buf); // server already decoded it
  dict = parseDict(text);
}

function showCard(post, hit) {
  const key = hit.from + "|" + post.did + post.rkey;
  if (seenHit.has(key)) return;
  seenHit.add(key);
  found++;
  el.found.textContent = found;
  el.empty.hidden = true;

  const card = document.createElement("article");
  card.className = "card";
  card.dataset.kind = hit.kind;

  const pair = document.createElement("p");
  pair.className = "pair";
  const a = document.createElement("span"); a.className = "from"; a.textContent = hit.from;
  const arrow = document.createElement("span"); arrow.className = "arrow"; arrow.textContent = " ⇄ ";
  const b = document.createElement("span"); b.className = "to"; b.textContent = hit.to;
  pair.append(a, arrow, b);

  const q = document.createElement("blockquote");
  q.append(document.createTextNode(post.text.slice(0, hit.start)));
  const m = document.createElement("mark");
  m.textContent = post.text.slice(hit.start, hit.end);
  q.append(m, document.createTextNode(post.text.slice(hit.end)));

  const foot = document.createElement("p");
  foot.className = "meta";
  const link = document.createElement("a");
  link.href = `https://bsky.app/profile/${post.did}/post/${post.rkey}`;
  link.target = "_blank"; link.rel = "noopener";
  link.textContent = "original post ↗";
  const share = document.createElement("a");
  share.target = "_blank"; share.rel = "noopener";
  const line = hit.kind === "compound" ? `"${hit.from}" is a spoonerism of "${hit.to}"` : `"${hit.from}" → "${hit.to}"`;
  share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(`${line} 🥄\n\n${link.href}\n\nfound live on https://spoonerfeed.bisks.net`);
  share.textContent = "post this pair";
  foot.append(link, " · ", share);

  card.append(pair, q, foot);
  el.feed.prepend(card);
  while (el.feed.children.length > MAX_CARDS) el.feed.lastElementChild.remove();
}

function wantKind(k) { return el.kinds.value === "both" || el.kinds.value === k; }

function onPost(did, rkey, rec) {
  if (!rec || typeof rec.text !== "string" || !rec.text) return;
  if (rec.labels && rec.labels.values && rec.labels.values.length) return; // self-labelled content stays out of a feed nobody opted into
  if (rec.langs && !rec.langs.some((l) => l.startsWith("en"))) return; // the dictionary is English
  scanned++;
  const text = rec.text;
  for (const m of text.toLowerCase().matchAll(/[a-z]+/g)) {
    if (dict.prons.has(m[0])) counts.set(m[0], (counts.get(m[0]) || 0) + 1);
  }
  if (scanned % 25 === 0) {
    el.scanned.textContent = scanned;
    el.learned.textContent = [...counts.values()].filter((n) => n >= COMMON_AT).length;
  }
  if (paused) return;
  const hits = findSpoonerisms(dict, text, common, rank).filter((h) => wantKind(h.kind));
  if (hits.length) showCard({ did, rkey, text }, hits[0]);
}

function connect() {
  ws = new WebSocket(JETSTREAM);
  ws.onopen = () => { el.status.textContent = "listening to the live feed"; };
  ws.onmessage = (e) => {
    try {
      const x = JSON.parse(e.data);
      if (x.kind !== "commit" || x.commit.operation !== "create" || x.commit.collection !== "app.bsky.feed.post") return;
      onPost(x.did, x.commit.rkey, x.commit.record);
    } catch { /* a malformed frame shouldn't stop the stream */ }
  };
  ws.onclose = () => { el.status.textContent = "reconnecting…"; setTimeout(connect, 2000); };
  ws.onerror = () => ws.close();
}

el.pause.addEventListener("click", () => {
  paused = !paused;
  el.pause.textContent = paused ? "resume" : "pause";
  el.status.textContent = paused ? "paused (still learning words)" : "listening to the live feed";
});

loadDict().then(connect).catch((err) => { el.status.textContent = "couldn't start: " + err.message; });
