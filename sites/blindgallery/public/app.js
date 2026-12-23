// blindgallery: show one image with no context, collect a guess, then reveal.
// Sources are lazy: each one hands out items on demand, so nothing is fetched
// until the quiz actually needs another image.

const KINDS = {
  human: "talented human",
  copy: "human copying a style",
  assist: "LLM-assisted",
  llm: "pure LLM",
};
const KEYS = Object.keys(KINDS);
const APPVIEW = "https://public.api.bsky.app/xrpc/";
const MET = "https://collectionapi.metmuseum.org/public/collection/v1/";
const STORE = "blindgallery:v1";

const $ = (id) => document.getElementById(id);
const el = {
  srcMet: $("srcMet"), handle: $("handle"), addHandle: $("addHandle"), files: $("files"),
  chips: $("chips"), status: $("status"), start: $("start"), stage: $("stage"),
  frame: $("frame"), guesses: $("guesses"), reveal: $("reveal"), verdict: $("verdict"),
  srcline: $("srcline"), txt: $("txt"), truthRow: $("truthRow"), truthBtns: $("truthBtns"),
  next: $("next"), skip: $("skip"), scorePanel: $("scorePanel"), score: $("score"),
  share: $("share"), reset: $("reset"), secret: $("secret"),
};

// ---------- small helpers ----------
function setStatus(msg, bad) {
  el.status.textContent = msg || "";
  el.status.style.color = bad ? "var(--bad)" : "";
}
function cleanHandle(raw) {
  return String(raw || "").trim().replace(/^@+/, "").trim().toLowerCase();
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " → " + r.status);
  return r.json();
}

// ---------- sources ----------
// A source is { label, next() } where next() resolves to an item or null once
// exhausted. Items: { url, text, link, credit, truth? }.

function metSource() {
  let ids = null;
  return {
    label: "the Met",
    async next() {
      if (!ids) {
        const j = await getJson(MET + "search?hasImages=true&isPublicDomain=true&q=" + encodeURIComponent("painting"));
        ids = shuffle((j.objectIDs || []).slice());
      }
      // Some objects have no image or fail to load; keep drawing until one works.
      while (ids.length) {
        const id = ids.pop();
        try {
          const o = await getJson(MET + "objects/" + id);
          if (!o.primaryImageSmall) continue;
          const who = o.artistDisplayName || "unknown artist";
          return {
            url: o.primaryImageSmall,
            text: `${o.title || "untitled"} — ${who}${o.objectDate ? ", " + o.objectDate : ""}`,
            link: o.objectURL,
            credit: "The Metropolitan Museum of Art, public domain",
            truth: "human",
          };
        } catch { /* skip this object */ }
      }
      return null;
    },
  };
}

async function bskySource(rawHandle) {
  const actor = cleanHandle(rawHandle);
  const prof = await getJson(APPVIEW + "app.bsky.actor.getProfile?actor=" + encodeURIComponent(actor));
  let cursor = undefined, done = false;
  let buf = [];
  return {
    label: "@" + prof.handle,
    async next() {
      // Page until the cursor runs out; a page of media posts can hold no
      // usable images (reposts, videos), so keep going until the buffer fills.
      while (!buf.length && !done) {
        const u = APPVIEW + "app.bsky.feed.getAuthorFeed?filter=posts_with_media&limit=100&actor=" +
          encodeURIComponent(prof.did) + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
        const j = await getJson(u);
        cursor = j.cursor;
        if (!cursor) done = true;
        for (const f of j.feed || []) {
          if (f.reason || f.post.author.did !== prof.did) continue; // reposts aren't theirs
          const imgs = f.post.embed && f.post.embed.images;
          if (!imgs) continue;
          const rkey = f.post.uri.split("/").pop();
          for (const im of imgs) {
            buf.push({
              url: im.fullsize || im.thumb,
              text: (f.post.record && f.post.record.text || "") + (im.alt ? "\n[alt] " + im.alt : ""),
              link: `https://bsky.app/profile/${prof.handle}/post/${rkey}`,
              credit: "@" + prof.handle,
            });
          }
        }
        shuffle(buf);
      }
      return buf.pop() || null;
    },
  };
}

function fileSource(files) {
  const items = shuffle(Array.from(files).map((f) => ({
    url: URL.createObjectURL(f), text: f.name, link: null, credit: "your upload",
  })));
  return { label: items.length + " file" + (items.length === 1 ? "" : "s"), next: async () => items.pop() || null };
}

const sources = []; // { id, src }
let sourceSeq = 0;

function renderChips() {
  el.chips.innerHTML = "";
  for (const s of sources) {
    const c = document.createElement("span");
    c.className = "chip";
    c.textContent = s.src.label;
    const x = document.createElement("b");
    x.textContent = "×";
    x.onclick = () => { sources.splice(sources.indexOf(s), 1); renderChips(); };
    c.appendChild(x);
    el.chips.appendChild(c);
  }
}
function addSource(src) { sources.push({ id: ++sourceSeq, src }); renderChips(); }

// ---------- stats ----------
function loadStats() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
let stats = loadStats(); // { "<truth|unknown>": { "<guess>": n } }
function bump(truth, guess, d) {
  const row = (stats[truth] = stats[truth] || {});
  row[guess] = Math.max(0, (row[guess] || 0) + d);
  localStorage.setItem(STORE, JSON.stringify(stats));
}
function totals() {
  let right = 0, known = 0, all = 0;
  for (const [t, row] of Object.entries(stats)) {
    for (const [g, n] of Object.entries(row)) {
      all += n;
      if (t !== "unknown") { known += n; if (t === g) right += n; }
    }
  }
  return { right, known, all };
}
function renderScore() {
  const { right, known, all } = totals();
  el.scorePanel.hidden = all === 0;
  if (!all) return;
  const head = known
    ? `<p>${right} of ${known} right against known answers (${Math.round((100 * right) / known)}%).` +
      ` ${all - known ? all - known + " more with no known answer." : ""}</p>`
    : `<p>${all} guesses, none with a known answer yet. Museum paintings are always human; for the rest, mark what it really was after the reveal.</p>`;
  const rows = [...KEYS, "unknown"].filter((t) => stats[t] && Object.values(stats[t]).some((n) => n));
  let tbl = "<table><tr><th>actually ↓ / you said →</th>" + KEYS.map((k) => `<th>${KINDS[k]}</th>`).join("") + "</tr>";
  for (const t of rows) {
    tbl += `<tr><th>${t === "unknown" ? "not known" : KINDS[t]}</th>` +
      KEYS.map((g) => `<td class="${t === g ? "diag" : ""}">${(stats[t] && stats[t][g]) || 0}</td>`).join("") + "</tr>";
  }
  el.score.innerHTML = head + tbl + "</table>";
  const text = known
    ? `I got ${right}/${known} right guessing human vs. AI art blind on blindgallery.`
    : `I've been guessing human vs. AI art blind on blindgallery.`;
  el.share.href = "https://bsky.app/intent/compose?text=" +
    encodeURIComponent(text + "\nhttps://blindgallery.bisks.net/");
}

// ---------- quiz loop ----------
let cur = null; // { item, guess, truth }

async function drawItem() {
  const order = shuffle(sources.slice());
  for (const s of order) {
    try {
      const it = await s.src.next();
      if (it) return it;
    } catch (e) { setStatus("a source failed: " + e.message, true); }
    // exhausted or failing: drop it from the pool so we don't keep retrying
    sources.splice(sources.indexOf(s), 1);
    renderChips();
  }
  return null;
}

async function nextRound() {
  cur = null;
  el.reveal.hidden = true;
  el.txt.hidden = true;
  el.truthRow.hidden = true;
  for (const b of el.guesses.children) { b.disabled = true; b.className = ""; }
  el.frame.innerHTML = '<div class="ph">loading…</div>';
  const item = await drawItem();
  if (!item) {
    el.frame.innerHTML = '<div class="ph">the pool is empty. add a source above.</div>';
    el.stage.hidden = false;
    return;
  }
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.alt = ""; // alt text would give the game away; it's shown after the guess
  img.onload = () => {
    el.frame.innerHTML = "";
    el.frame.appendChild(img);
    cur = { item, guess: null, truth: item.truth || "unknown" };
    for (const b of el.guesses.children) b.disabled = false;
  };
  img.onerror = () => nextRound(); // dead image: just draw another
  img.src = item.url;
}

function showReveal() {
  const { item, guess, truth } = cur;
  for (const b of el.guesses.children) {
    b.disabled = true;
    b.classList.toggle("picked", b.dataset.k === guess);
    b.classList.toggle("truth", truth !== "unknown" && b.dataset.k === truth);
  }
  el.reveal.hidden = false;
  if (truth === "unknown") {
    el.verdict.className = "verdict";
    el.verdict.textContent = `you said ${KINDS[guess]}.`;
  } else if (truth === guess) {
    el.verdict.className = "verdict ok";
    el.verdict.textContent = `right: ${KINDS[truth]}.`;
  } else {
    el.verdict.className = "verdict bad";
    el.verdict.textContent = `you said ${KINDS[guess]}; it's ${KINDS[truth]}.`;
  }
  el.srcline.textContent = "";
  el.srcline.append(item.credit + " ");
  if (item.link) {
    const a = document.createElement("a");
    a.href = item.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = "original ↗";
    el.srcline.appendChild(a);
  }
  el.txt.textContent = item.text || "";
  el.txt.hidden = !item.text;
  // Only offer "what was it really" when the source didn't already know.
  el.truthRow.hidden = !!item.truth;
  el.truthBtns.innerHTML = "";
  if (!item.truth) {
    for (const k of KEYS) {
      const b = document.createElement("button");
      b.textContent = KINDS[k];
      b.onclick = () => {
        bump(cur.truth, cur.guess, -1);
        cur.truth = k;
        bump(cur.truth, cur.guess, +1);
        showReveal();
        renderScore();
      };
      el.truthBtns.appendChild(b);
    }
  }
}

el.guesses.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-k]");
  if (!b || !cur || cur.guess) return;
  cur.guess = b.dataset.k;
  bump(cur.truth, cur.guess, +1);
  showReveal();
  renderScore();
});
el.next.onclick = nextRound;
el.skip.onclick = () => {
  if (cur && cur.guess) { bump(cur.truth, cur.guess, -1); renderScore(); }
  nextRound();
};

// ---------- setup wiring ----------
let metAdded = null;
function syncMet() {
  const idx = sources.findIndex((s) => s === metAdded);
  if (el.srcMet.checked && idx < 0) { metAdded = { id: ++sourceSeq, src: metSource() }; sources.push(metAdded); }
  if (!el.srcMet.checked && idx >= 0) sources.splice(idx, 1);
  renderChips();
}
el.srcMet.onchange = syncMet;

async function addHandleFromInput() {
  const h = cleanHandle(el.handle.value);
  if (!h) { setStatus("type a handle first.", true); return; }
  setStatus("looking up " + h + " …");
  try {
    addSource(await bskySource(h));
    el.handle.value = "";
    setStatus("");
  } catch (e) { setStatus("couldn't find " + h + ".", true); }
}
el.addHandle.onclick = addHandleFromInput;
el.handle.addEventListener("keydown", (e) => { if (e.key === "Enter") addHandleFromInput(); });
el.files.onchange = () => { if (el.files.files.length) addSource(fileSource(el.files.files)); el.files.value = ""; };

el.start.onclick = () => {
  if (!sources.length) { setStatus("pick at least one source.", true); return; }
  setStatus("");
  el.stage.hidden = false;
  nextRound();
};
el.reset.onclick = () => {
  if (!confirm("clear your record?")) return;
  stats = {};
  localStorage.removeItem(STORE);
  renderScore();
};
el.secret.onclick = () => {
  el.handle.value = "@cee.wtf";
  el.handle.dispatchEvent(new Event("input", { bubbles: true }));
  el.handle.dispatchEvent(new Event("change", { bubbles: true }));
  el.handle.focus();
};
if (window.attachHandleTypeahead) window.attachHandleTypeahead(el.handle);

syncMet();
renderScore();
