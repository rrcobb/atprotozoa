// app.js — labelalert: watch accounts, ask every public labeler about them on
// a timer, and notify when a label appears that wasn't there before.
//
// Everything runs in the browser (house rule: no cron, KV or Durable Objects),
// so "regularly" means every POLL_MS while this tab is open; the watch list
// lives in localStorage. Labeler roster + the 20-per-request
// atproto-accept-labelers batching follow sites/labelmuster/public/lib/identity.js.

const PUB = "https://public.api.bsky.app/xrpc";
const LABELLERS_URL = "https://blue.mackuba.eu/xrpc/blue.feeds.mod.getLabellers";
const LABEL_BATCH = 20; // the AppView's own accept-labelers header limit
const CONCURRENCY = 6; // courtesy to a public API, every batch still runs
const POLL_MS = 5 * 60 * 1000; // a product decision: labels change slowly, don't hammer the AppView
const KEY = "labelalert.v1";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// state: { watches: { [did]: { handle, labels: { key: {val,src,cts} }, checked } }, feed: [ {did,handle,val,src,cts,seen} ] }
let state = load();
let labellers = null;
let busy = false;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.watches && s.feed) return s;
  } catch {}
  return { watches: {}, feed: [] };
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

async function jget(url, headers) {
  const r = await fetch(url, headers ? { headers } : undefined);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function resolve(actor) {
  const a = (actor || "").trim().replace(/^@/, "").replace(/^at:\/\//, "")
    .replace(/^https?:\/\/(bsky\.app\/profile\/)?/, "").split("/")[0];
  if (!a) throw new Error("type a handle first");
  const p = await jget(`${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(a)}`);
  return { did: p.did, handle: p.handle };
}

async function loadLabellers() {
  if (!labellers) {
    const d = await jget(LABELLERS_URL);
    labellers = d.labellers || [];
  }
  return labellers;
}
function labelerName(src) {
  const l = (labellers || []).find((x) => x.did === src);
  return (l && (l.name || l.handle)) || `labeler ${src.slice(-8)}`;
}

async function pooled(items, limit, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

// All current labels on an account, from every labeler in the roster.
async function scan(did) {
  const roster = await loadLabellers();
  const found = new Map();
  const add = (labels) => {
    for (const l of labels || []) {
      if (l.neg) continue;
      if (l.exp && Date.parse(l.exp) < Date.now()) continue;
      // account-level labels only: the DID itself, or the profile record (self-applied)
      if (l.uri !== did && !l.uri.startsWith(`at://${did}/app.bsky.actor.profile/`)) continue;
      found.set(`${l.src}|${l.val}`, { val: l.val, src: l.src, cts: l.cts });
    }
  };
  const batches = [];
  for (let i = 0; i < roster.length; i += LABEL_BATCH) batches.push(roster.slice(i, i + LABEL_BATCH));
  let ok = 0;
  const url = `${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`;
  const run = async (headers) => {
    try { add((await jget(url, headers)).labels); ok++; } catch {}
  };
  await run(undefined); // default set + self-applied labels
  await pooled(batches, CONCURRENCY, (b) => run({ "atproto-accept-labelers": b.map((l) => l.did).join(",") }));
  if (!ok) throw new Error("the AppView didn't answer");
  return found;
}

async function checkAll(manual) {
  if (busy) return;
  const dids = Object.keys(state.watches);
  if (!dids.length) return;
  busy = true;
  setStatus(`checking ${dids.length} account${dids.length === 1 ? "" : "s"} against every labeler…`);
  try {
    await loadLabellers();
    for (const did of dids) {
      const w = state.watches[did];
      try {
        const found = await scan(did);
        if (w.labels) {
          for (const [k, l] of found) {
            if (w.labels[k]) continue;
            const item = { did, handle: w.handle, val: l.val, src: l.src, cts: l.cts || new Date().toISOString(), seen: Date.now() };
            state.feed.unshift(item);
            notify(item);
          }
        }
        // first scan only records a baseline: existing labels aren't "new"
        w.labels = Object.fromEntries(found);
        w.checked = Date.now();
      } catch (e) {
        setStatus(`couldn't check @${w.handle}: ${e.message}`, true);
      }
    }
    save();
    render();
    setStatus(`last checked ${new Date().toLocaleTimeString()} · next check in ${POLL_MS / 60000} min while this tab is open`);
  } finally {
    busy = false;
  }
}

function notify(item) {
  const text = `@${item.handle} was labeled “${item.val}” by ${labelerName(item.src)}`;
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification("labelalert", { body: text, icon: "./og.png" }); } catch {}
  }
}

function setStatus(msg, err) {
  const s = $("status");
  s.textContent = msg;
  s.className = "status" + (err ? " err" : "");
}

function render() {
  const dids = Object.keys(state.watches);
  $("watchlist").innerHTML = dids.map((d) => {
    const w = state.watches[d];
    const n = w.labels ? Object.keys(w.labels).length : 0;
    return `<li><a href="https://bsky.app/profile/${esc(d)}" target="_blank" rel="noopener">@${esc(w.handle)}</a>
      <span class="muted">${w.labels ? `${n} label${n === 1 ? "" : "s"} now` : "not checked yet"}</span>
      <button class="x" data-did="${esc(d)}" type="button" aria-label="stop watching @${esc(w.handle)}">✕</button></li>`;
  }).join("") || `<li class="muted">nobody yet — add your own handle above.</li>`;
  $("feed").innerHTML = state.feed.map((f) =>
    `<li><b>@${esc(f.handle)}</b> labeled <span class="chip">${esc(f.val)}</span> by ${esc(labelerName(f.src))}
     <span class="muted">${esc(new Date(f.cts).toLocaleString())}</span></li>`
  ).join("") || `<li class="muted">no new labels since you started watching.</li>`;
  $("shareBtn").hidden = !state.feed.length;
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  $("notifBtn").hidden = perm === "granted" || perm === "unsupported";
  $("notifBtn").textContent = perm === "denied" ? "notifications blocked in browser settings" : "enable browser notifications";
  $("notifBtn").disabled = perm === "denied";
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("handleInput");
  try {
    setStatus("looking up…");
    const { did, handle } = await resolve(input.value);
    if (!state.watches[did]) state.watches[did] = { handle, labels: null, checked: 0 };
    save();
    input.value = "";
    render();
    await checkAll(true);
  } catch (err) {
    setStatus(err.message, true);
  }
});

$("watchlist").addEventListener("click", (e) => {
  const b = e.target.closest("button.x");
  if (!b) return;
  delete state.watches[b.dataset.did];
  state.feed = state.feed.filter((f) => f.did !== b.dataset.did);
  save();
  render();
});

$("checkBtn").addEventListener("click", () => checkAll(true));
$("clearBtn").addEventListener("click", () => { state.feed = []; save(); render(); });
$("notifBtn").addEventListener("click", async () => {
  if ("Notification" in window) await Notification.requestPermission();
  render();
});
$("shareBtn").addEventListener("click", () => {
  const f = state.feed[0];
  const text = `@${f.handle} just got labeled “${f.val}” — caught by labelalert\nhttps://labelalert.bisks.net/`;
  window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank", "noopener");
});

if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handleInput"));
render();
loadLabellers().then(() => render()).catch(() => setStatus("couldn't load the labeler directory", true));
checkAll(false);
setInterval(() => checkAll(false), POLL_MS);
