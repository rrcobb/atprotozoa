// slowdragula: a shared clock for playing a song at 1/1000th speed so a
// moment in it lands at midnight, plus a live Jetstream feed of posts about it.
// Times are fixed to New Year's Eve in US Eastern (EST = UTC-5).
const START = Date.parse("2026-12-31T15:17:00Z"); // 10:17am ET
const END = Date.parse("2027-01-01T05:00:00Z"); // midnight ET
const RATE = 1 / 1000;
const MATCH = /dragula|rob zombie|slowdragula|1\/1000(th)?\s+speed/i;
const MAX_ITEMS = 100; // DOM size only: the feed is a live ticker, old posts scroll off

const $ = (id) => document.getElementById(id);

function fmtSong(sec) {
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return m + ":" + s.toFixed(3).padStart(6, "0");
}
function fmtDur(ms) {
  ms = Math.max(0, ms);
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

const fmtET = (ms) =>
  new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET";

$("startLabel").textContent = fmtET(START);
const slamSong = ((END - START) / 1000) * RATE;
$("slampos").textContent = fmtSong(slamSong);

function tick() {
  const now = Date.now();
  if (now < START) {
    $("status").textContent = "starts in " + fmtDur(START - now);
    $("pos").textContent = fmtSong(0);
    $("left").textContent = fmtDur(END - now);
    $("bar").style.width = "0%";
    $("pct").textContent = "0.00%";
  } else if (now < END) {
    const frac = (now - START) / (END - START);
    $("status").textContent = "playing at 0.001× — slam at midnight";
    $("pos").textContent = fmtSong(((now - START) / 1000) * RATE);
    $("left").textContent = fmtDur(END - now);
    $("bar").style.width = (frac * 100).toFixed(3) + "%";
    $("pct").textContent = (frac * 100).toFixed(2) + "% of the way to the slam";
  } else {
    $("status").textContent = "SLAM. happy new year 🤘";
    $("pos").textContent = fmtSong(slamSong);
    $("left").textContent = "00:00:00";
    $("bar").style.width = "100%";
    $("pct").textContent = "100%";
  }
}
tick();
setInterval(tick, 50);

$("share").addEventListener("click", () => {
  const text = "playing dragula at 1/1000th speed from 10:17am ET so the slam lands at midnight. sync up: https://slowdragula.bisks.net/";
  window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank", "noopener");
});

// ---- live feed ----
const handles = new Map();
async function handleFor(did) {
  if (handles.has(did)) return handles.get(did);
  let h = did;
  try {
    const r = await fetch("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=" + encodeURIComponent(did));
    if (r.ok) h = "@" + (await r.json()).handle;
  } catch {}
  handles.set(did, h);
  return h;
}

async function addPost(did, rkey, text) {
  $("empty").hidden = true;
  const li = document.createElement("li");
  const a = document.createElement("a");
  a.className = "who";
  a.target = "_blank";
  a.rel = "noopener";
  a.href = "https://bsky.app/profile/" + did + "/post/" + rkey;
  a.textContent = did.slice(0, 20) + "…";
  const p = document.createElement("div");
  p.className = "txt";
  p.textContent = text;
  li.append(a, p);
  $("feed").prepend(li);
  while ($("feed").children.length > MAX_ITEMS) $("feed").lastChild.remove();
  a.textContent = await handleFor(did);
}

function connect() {
  const ws = new WebSocket("wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post");
  ws.onmessage = (e) => {
    try {
      const x = JSON.parse(e.data);
      const c = x.commit;
      if (x.kind !== "commit" || !c || c.operation !== "create" || !c.record) return;
      const t = String(c.record.text || "");
      if (MATCH.test(t)) addPost(x.did, c.rkey, t);
    } catch {}
  };
  ws.onclose = () => setTimeout(connect, 2000);
}
connect();
