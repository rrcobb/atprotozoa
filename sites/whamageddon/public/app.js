// whamageddon tracker. Everything runs in the browser against the public AppView.
const SEARCH = "https://api.bsky.app/xrpc"; // public.api.bsky.app 403s searchPosts; api.bsky.app serves it with CORS *
const TAGS = ["whamageddon", "whammed", "whamhalla"];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Season: Dec 1 00:00 to Dec 25 00:00 (viewer's local clock). Jan–Oct shows the season just finished.
const now = new Date();
const Y = now.getMonth() >= 10 ? now.getFullYear() : now.getFullYear() - 1;
const START = new Date(Y, 11, 1), END = new Date(Y, 11, 25);
// Search is newest-first, so each tag's walk stops once it reaches posts older than this.
// Nov 15 is two weeks before the start: enough to catch early pledges, and nothing older can matter to the season.
const CUTOFF = new Date(Y, 10, 15).getTime();

const fmt = (d) => d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const inSeason = (ms) => ms >= START.getTime() && ms < END.getTime();

async function searchPage(tag, cursor) {
  const u = new URL(`${SEARCH}/app.bsky.feed.searchPosts`);
  u.searchParams.set("q", "#" + tag);
  u.searchParams.set("sort", "latest");
  u.searchParams.set("limit", "100");
  if (cursor) u.searchParams.set("cursor", cursor);
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(u);
      if (r.status === 200) return r.json();
      if (!(r.status === 429 || r.status === 403 || r.status >= 500)) return null;
    } catch {}
    await new Promise((res) => setTimeout(res, 600 * (i + 1) + 350 * i * i));
  }
  return null;
}

// Page to exhaustion: until the cursor runs out or posts fall before CUTOFF.
async function fetchTag(tag, onPosts) {
  let cursor = "";
  for (;;) {
    const d = await searchPage(tag, cursor);
    if (!d || !d.posts) return;
    let old = false;
    const keep = [];
    for (const p of d.posts) {
      const ms = Date.parse(p.record?.createdAt || p.indexedAt);
      if (ms < CUTOFF) { old = true; continue; }
      const text = p.record?.text || "";
      if (!new RegExp("#" + tag + "\\b", "i").test(text) &&
          !(p.record?.tags || []).some((t) => t.toLowerCase() === tag)) continue;
      keep.push({ tag, ms, text, handle: p.author.handle, did: p.author.did, uri: p.uri });
    }
    onPosts(keep);
    if (old || !d.cursor) return;
    cursor = d.cursor;
  }
}

const url = (p) => `https://bsky.app/profile/${p.did}/post/${p.uri.split("/").pop()}`;
let all = [];

function standings() {
  const by = new Map();
  for (const p of all) {
    let a = by.get(p.did);
    if (!a) by.set(p.did, (a = { did: p.did, handle: p.handle, pledge: null, wham: null, halla: null }));
    const slot = p.tag === "whamageddon" ? "pledge" : p.tag === "whammed" ? "wham" : "halla";
    if (slot === "wham" || slot === "halla") {
      if (!inSeason(p.ms)) continue;
      if (!a[slot] || p.ms < a[slot].ms) a[slot] = p;
    } else if (!a.pledge || p.ms < a.pledge.ms) a.pledge = p;
  }
  // whamhalla is where the whammed go; a whamhalla post means they fell even without a #whammed post
  for (const a of by.values()) a.fell = a.wham || a.halla;
  return [...by.values()];
}

function bars(el, lel, counts, labels, futureFrom) {
  const max = Math.max(1, ...counts);
  el.innerHTML = counts.map((c, i) =>
    `<div title="${labels[i]}: ${c}" class="${i >= futureFrom ? "future" : ""}" style="height:${(c / max) * 100}%"></div>`).join("");
  lel.innerHTML = labels.map((l, i) => `<span>${counts.length > 12 && i % 2 ? "" : l}</span>`).join("");
}

function render() {
  const people = standings();
  const fallen = people.filter((a) => a.fell).sort((a, b) => a.fell.ms - b.fell.ms);
  const standing = people.filter((a) => !a.fell && a.pledge);
  const halla = people.filter((a) => a.halla);
  $("t-all").textContent = people.filter((a) => a.fell || a.pledge).length;
  $("t-alive").textContent = standing.length;
  $("t-wham").textContent = fallen.length;
  $("t-halla").textContent = halla.length;

  const days = Array(24).fill(0), hours = Array(24).fill(0);
  for (const a of fallen) {
    const d = new Date(a.fell.ms);
    days[d.getDate() - 1]++; hours[d.getHours()]++;
  }
  const todayIdx = now >= END ? 24 : now < START ? 0 : now.getDate();
  bars($("days"), $("days-l"), days, days.map((_, i) => i + 1), todayIdx);
  bars($("hours"), $("hours-l"), hours, hours.map((_, i) => String(i)), 24);

  $("fallen").innerHTML = fallen.map((a, i) => {
    const d = new Date(a.fell.ms);
    return `<div class="row"><span class="when">${i + 1}. ${esc(fmt(d))}</span><a href="${url(a.fell)}" target="_blank" rel="noopener">@${esc(a.handle)}</a><span class="tag ${a.fell.tag}">${a.halla ? "whamhalla" : "whammed"}</span></div>`;
  }).join("") || '<div class="muted">nobody whammed yet.</div>';
  $("standing").innerHTML = standing.sort((a, b) => a.pledge.ms - b.pledge.ms).map((a) =>
    `<div class="row"><span class="when">pledged ${esc(fmt(new Date(a.pledge.ms)))}</span><a href="${url(a.pledge)}" target="_blank" rel="noopener">@${esc(a.handle)}</a></div>`).join("")
    || '<div class="muted">no pledges yet.</div>';
  $("feed").innerHTML = [...all].sort((a, b) => b.ms - a.ms).slice(0, 40).map((p) =>
    `<div class="row"><span class="when">${esc(fmt(new Date(p.ms)))}</span><a href="${url(p)}" target="_blank" rel="noopener">@${esc(p.handle)}</a><span class="tag ${p.tag}">#${p.tag}</span><span class="post">${esc(p.text)}</span></div>`).join("");
}

function phase() {
  const el = $("phase");
  const dayMs = 86400000;
  if (now < START) {
    const d = Math.ceil((START - now) / dayMs);
    el.textContent = `whamageddon ${Y} begins Dec 1 — ${d} day${d === 1 ? "" : "s"} to go. pledge with #whamageddon.`;
  } else if (now < END) {
    el.textContent = `day ${now.getDate()} of 24 — ${Math.ceil((END - now) / dayMs)} days until the survivors are crowned.`;
  } else {
    el.textContent = `whamageddon ${Y} is over. whoever is still standing survived.`;
  }
}

function compose(text) { window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank", "noopener"); }
function stamp() { return fmt(new Date()); }
$("b-wham").onclick = () => compose(`#whammed — Last Christmas got me on ${stamp()}. #whamageddon`);
$("b-alive").onclick = () => compose(`still standing as of ${stamp()}. #whamageddon`);
$("b-halla").onclick = () => compose(`welcome to the #whamhalla — ${stamp()}. #whammed`);

function lookup() {
  const h = $("handle").value.trim().replace(/^@/, "").toLowerCase();
  const out = $("me");
  if (!h) { out.textContent = ""; return; }
  const a = standings().find((x) => x.handle.toLowerCase() === h);
  if (!a) { out.textContent = `no #whamageddon, #whammed or #whamhalla posts from @${h} found for ${Y}.`; return; }
  out.innerHTML = a.fell
    ? `@${esc(a.handle)} fell ${esc(fmt(new Date(a.fell.ms)))} (<a href="${url(a.fell)}" target="_blank" rel="noopener">post</a>)${a.halla ? ", now in the whamhalla" : ""}.`
    : a.pledge ? `@${esc(a.handle)} is still standing — pledged ${esc(fmt(new Date(a.pledge.ms)))}.` : `@${esc(a.handle)} has only pre-season posts.`;
}
$("go").onclick = lookup;
$("handle").addEventListener("keydown", (e) => { if (e.key === "Enter") lookup(); });
if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));

phase();
let loaded = 0;
await Promise.all(TAGS.map((t) => fetchTag(t, (posts) => {
  all.push(...posts);
  loaded += posts.length;
  $("status").textContent = `loaded ${loaded} posts…`;
  $("out").hidden = false;
  render();
})));
const seen = new Set();
all = all.filter((p) => { const k = p.tag + p.uri; if (seen.has(k)) return false; seen.add(k); return true; });
$("status").textContent = `${all.length} posts read for ${Y}.`;
$("out").hidden = false;
render();
