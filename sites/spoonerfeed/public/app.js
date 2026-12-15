import { parseDict, findSpoonerisms, makeChoices, bigrams } from "./spooner.js";

const JETSTREAM = "wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post";
// A word only counts as a "real word" result once this many posts in the live
// stream have used it. CMUdict is full of surnames and oddities ("beal", "cro");
// everyday usage in the feed is the cheapest dictionary of what people recognise.
const COMMON_AT = 6;
// Cards kept in the DOM: purely a browser-memory/scroll-length limit; older cards fall off the bottom.
const MAX_CARDS = 150;
// Spoonerisms waiting for their answer phrase to turn up in someone else's post.
// Browser-memory limit only; the oldest wait is dropped first (Map keeps insertion order).
const MAX_WAITING = 5000;
// Recent answers, used as plausible wrong choices in quiz cards.
const POOL_SIZE = 40;

const $ = (id) => document.getElementById(id);
const el = { feed: $("feed"), status: $("status"), scanned: $("scanned"), found: $("found"), learned: $("learned"),
  pause: $("pause"), kinds: $("kinds"), mode: $("mode"), waiting: $("waiting"), empty: $("empty") };

let dict = null;
let paused = false;
let ws = null;
let scanned = 0, found = 0;
const counts = new Map(); // dict word -> times seen in stream (bounded by dictionary size)
const seenHit = new Set();
const waiting = new Map(); // answer phrase ("nasal hut") -> { hit, post }
const pool = []; // recent answers for quiz decoys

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

function quote(post, hit) {
  const q = document.createElement("blockquote");
  q.append(document.createTextNode(post.text.slice(0, hit.start)));
  const m = document.createElement("mark");
  m.textContent = post.text.slice(hit.start, hit.end);
  q.append(m, document.createTextNode(post.text.slice(hit.end)));
  return q;
}

function postLink(post, label) {
  const link = document.createElement("a");
  link.href = `https://bsky.app/profile/${post.did}/post/${post.rkey}`;
  link.target = "_blank"; link.rel = "noopener";
  link.textContent = label;
  return link;
}

function shareLink(hit, post, extra) {
  const share = document.createElement("a");
  share.target = "_blank"; share.rel = "noopener";
  const line = hit.kind === "compound" ? `"${hit.from}" is a spoonerism of "${hit.to}"` : `"${hit.from}" → "${hit.to}"`;
  const urls = `https://bsky.app/profile/${post.did}/post/${post.rkey}` + (extra || "");
  share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(`${line} 🥄\n\n${urls}\n\nfound live on https://spoonerfeed.bisks.net`);
  share.textContent = "post this pair";
  return share;
}

function addCard(card) {
  found++;
  el.found.textContent = found;
  el.empty.hidden = true;
  el.feed.prepend(card);
  while (el.feed.children.length > MAX_CARDS) el.feed.lastElementChild.remove();
}

function newCard(kind) {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.kind = kind;
  return card;
}

// Quiz card: the swapped result stays hidden until a choice is made.
function showQuiz(post, hit) {
  const card = newCard(hit.kind);
  const pair = document.createElement("p");
  pair.className = "pair";
  const ask = document.createElement("span"); ask.className = "from"; ask.textContent = hit.from;
  const hint = document.createElement("span"); hint.className = "arrow"; hint.textContent = "  swap the opening sounds →  ?";
  pair.append(ask, hint);

  const choices = document.createElement("div");
  choices.className = "choices";
  const verdict = document.createElement("p");
  verdict.className = "meta verdict";
  const foot = document.createElement("p");
  foot.className = "meta";
  foot.append(postLink(post, "original post ↗"));
  for (const c of makeChoices(hit, pool)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = c;
    btn.addEventListener("click", () => {
      for (const b of choices.children) {
        b.disabled = true;
        if (b.textContent === hit.to) b.classList.add("right");
      }
      if (c !== hit.to) btn.classList.add("wrong");
      verdict.textContent = c === hit.to ? `yes: ${hit.from} ⇄ ${hit.to}` : `nope, it was ${hit.to}`;
      foot.append(" · ", shareLink(hit, post));
    });
    choices.append(btn);
  }
  card.append(pair, quote(post, hit), choices, verdict, foot);
  addCard(card);
}

function showReveal(post, hit) {
  const card = newCard(hit.kind);
  const pair = document.createElement("p");
  pair.className = "pair";
  const a = document.createElement("span"); a.className = "from"; a.textContent = hit.from;
  const arrow = document.createElement("span"); arrow.className = "arrow"; arrow.textContent = " ⇄ ";
  const b = document.createElement("span"); b.className = "to"; b.textContent = hit.to;
  pair.append(a, arrow, b);
  const foot = document.createElement("p");
  foot.className = "meta";
  foot.append(postLink(post, "original post ↗"), " · ", shareLink(hit, post));
  card.append(pair, quote(post, hit), foot);
  addCard(card);
}

// Wait mode: a card only appears once a second post actually says the swapped phrase.
function showMatch(first, hit, second, sStart, sEnd) {
  const card = newCard("match");
  const pair = document.createElement("p");
  pair.className = "pair";
  const a = document.createElement("span"); a.className = "from"; a.textContent = hit.from;
  const arrow = document.createElement("span"); arrow.className = "arrow"; arrow.textContent = " ⇄ ";
  const b = document.createElement("span"); b.className = "to"; b.textContent = hit.to;
  pair.append(a, arrow, b);
  const foot = document.createElement("p");
  foot.className = "meta";
  const link2 = postLink(second, "the matching post ↗");
  foot.append(postLink(first, "first post ↗"), " · ", link2, " · ", shareLink(hit, first, `\n${link2.href}`));
  card.append(pair, quote(first, hit), quote(second, { start: sStart, end: sEnd }), foot);
  addCard(card);
}

function showCard(post, hit) {
  const key = hit.from + "|" + post.did + post.rkey;
  if (seenHit.has(key)) return;
  seenHit.add(key);
  if (el.mode.value === "wait") {
    if (waiting.has(hit.to)) return;
    waiting.set(hit.to, { hit, post });
    if (waiting.size > MAX_WAITING) waiting.delete(waiting.keys().next().value);
    el.waiting.textContent = waiting.size;
    return;
  }
  pool.push(hit.to);
  if (pool.length > POOL_SIZE) pool.shift();
  (el.mode.value === "quiz" ? showQuiz : showReveal)(post, hit);
}

// Does this post contain the answer phrase of a waiting spoonerism?
function checkWaiting(did, rkey, text) {
  if (!waiting.size) return;
  const lower = text.toLowerCase();
  for (const bg of bigrams(text)) {
    const w = waiting.get(bg);
    if (!w || (w.post.did === did && w.post.rkey === rkey)) continue;
    waiting.delete(bg);
    el.waiting.textContent = waiting.size;
    const start = lower.indexOf(bg);
    showMatch(w.post, w.hit, { did, rkey, text }, start < 0 ? 0 : start, start < 0 ? 0 : start + bg.length);
  }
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
  checkWaiting(did, rkey, text);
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

function syncMode() {
  $("waitwrap").hidden = el.mode.value !== "wait";
}
el.mode.addEventListener("change", syncMode);
syncMode();

el.pause.addEventListener("click", () => {
  paused = !paused;
  el.pause.textContent = paused ? "resume" : "pause";
  el.status.textContent = paused ? "paused (still learning words)" : "listening to the live feed";
});

loadDict().then(connect).catch((err) => { el.status.textContent = "couldn't start: " + err.message; });
