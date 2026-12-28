// cancelled — a label scan presented as an achievements screen.
// Labeler roster + accept-labelers batching follow sites/labelalert/public/app.js.

const PUB = "https://public.api.bsky.app/xrpc";
const LABELLERS_URL = "https://blue.mackuba.eu/xrpc/blue.feeds.mod.getLabellers";
const LABEL_BATCH = 20; // the AppView's own accept-labelers header limit
const CONCURRENCY = 6; // courtesy to a public API, every batch still runs

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Known label values -> flavor. Anything else unlocks as a generic achievement.
const KNOWN = {
  "!hide": ["🙈", "Hidden by Moderation", "epic"],
  "!warn": ["⚠️", "Content Warning Earned", "rare"],
  "!no-unauthenticated": ["🔒", "Logged-Out Exile", "rare"],
  porn: ["🔞", "Adult Content", "rare"],
  sexual: ["🔞", "Suggestive", "common"],
  nudity: ["🩲", "Nudity", "common"],
  "graphic-media": ["🩸", "Graphic Media", "rare"],
  spam: ["🥫", "Spam", "common"],
  impersonation: ["🎭", "Impersonation", "epic"],
  "bluesky-elder": ["🧓", "Bluesky Elder", "common"],
  "verified": ["✅", "Verified", "common"],
};
const TIERS = ["common", "rare", "epic", "legendary"];
const TOTAL_SLOTS = 10; // progress bar denominator: a product decision, "10 achievements = full clear"

let labellers = [];

async function jget(url, headers) {
  const r = await fetch(url, headers ? { headers } : undefined);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
function setStatus(t, err) { const s = $("status"); s.textContent = t; s.className = "status" + (err ? " err" : ""); }

function cleanHandle(s) {
  return (s || "").trim().replace(/^@/, "").replace(/^at:\/\//, "")
    .replace(/^https?:\/\/(bsky\.app\/profile\/)?/, "").split("/")[0];
}

function labelerName(src) {
  const l = labellers.find((x) => x.did === src);
  return (l && (l.name || l.handle)) || `labeler ${src.slice(-8)}`;
}

async function pooled(items, limit, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

// The AppView only folds in labels from labelers it already tracks, so a scan that
// relied on it alone came back empty for accounts labeled by third parties. Each
// labeler's own queryLabels endpoint is asked directly as well, and the two are merged.
const DIRECT_CONCURRENCY = 24; // sockets we're willing to hold open at once across ~800 labeler hosts
const DIRECT_TIMEOUT = 8000; // ms; plenty of labeler hosts are dead and must not stall the scan

// Exact uriPatterns only: labeler servers now reject wildcard queries outright ("Support for
// wildcard label queries is temporarily disabled"), which silently dropped every direct answer.
async function direct(l, did) {
  const host = String(l.endpoint).replace(/^https?:\/\//, "").replace(/\/$/, "");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), DIRECT_TIMEOUT);
  try {
    const u = `https://${host}/xrpc/com.atproto.label.queryLabels?uriPatterns=${encodeURIComponent(did)}&uriPatterns=${encodeURIComponent(`at://${did}/app.bsky.actor.profile/self`)}&sources=${encodeURIComponent(l.did)}&limit=250`;
    const r = await fetch(u, { signal: ctl.signal });
    if (!r.ok) return null;
    return (await r.json()).labels || [];
  } catch { return null; } finally { clearTimeout(timer); }
}

async function scan(did, onProgress) {
  if (!labellers.length) labellers = (await jget(LABELLERS_URL)).labellers || [];
  const all = [];
  const url = `${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`;
  let ok = 0;
  const run = async (headers) => { try { all.push(...((await jget(url, headers)).labels || [])); ok++; } catch {} };
  const batches = [];
  for (let i = 0; i < labellers.length; i += LABEL_BATCH) batches.push(labellers.slice(i, i + LABEL_BATCH));
  const withEndpoint = labellers.filter((l) => l.endpoint);
  let done = 0;
  const tick = () => onProgress && onProgress(++done, batches.length + withEndpoint.length + 1);
  await Promise.all([
    (async () => { await run(undefined); tick(); await pooled(batches, CONCURRENCY, async (b) => { await run({ "atproto-accept-labelers": b.map((l) => l.did).join(",") }); tick(); }); })(),
    pooled(withEndpoint, DIRECT_CONCURRENCY, async (l) => { const ls = await direct(l, did); if (ls) { ok++; all.push(...ls); } tick(); }),
  ]);
  if (!ok) throw new Error("no labeler answered");
  // newest label per source+value wins; a negation retracts it
  all.sort((x, y) => String(x.cts).localeCompare(String(y.cts)));
  const found = new Map();
  for (const l of all) {
    if (l.uri !== did && !l.uri.startsWith(`at://${did}/app.bsky.actor.profile/`)) continue;
    const key = `${l.src}|${l.val}`;
    if (l.neg || (l.exp && Date.parse(l.exp) < Date.now())) found.delete(key);
    else found.set(key, l);
  }
  return [...found.values()];
}

function describe(l) {
  const k = KNOWN[l.val];
  if (k) return { icon: k[0], name: k[1], tier: k[2] };
  // unknown value: rarity by how weird it looks; a labeler's custom label is at least "rare"
  return { icon: "🏷️", name: l.val.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase()), tier: "rare" };
}

function render(handle, labels) {
  const items = labels.map((l) => ({ l, ...describe(l) }));
  // tier up: a label held from several labelers is a legendary run
  const counts = {};
  for (const it of items) counts[it.l.val] = (counts[it.l.val] || 0) + 1;
  for (const it of items) if (counts[it.l.val] >= 3) it.tier = "legendary";
  items.sort((a, b) => TIERS.indexOf(b.tier) - TIERS.indexOf(a.tier));
  const n = items.length;
  $("title").textContent = n ? `@${handle} — ${n} achievement${n === 1 ? "" : "s"} unlocked` : `@${handle} — no achievements`;
  $("prog").textContent = n ? `${Math.min(n, TOTAL_SLOTS)}/${TOTAL_SLOTS} to a full clear` : "Clean record. Nobody has labeled this account. Achievement locked: 🔒 Getting Cancelled.";
  $("barfill").style.width = `${Math.min(100, (n / TOTAL_SLOTS) * 100)}%`;
  $("list").innerHTML = n
    ? items.map((it, i) => `<div class="ach t-${it.tier}" style="animation-delay:${i * 60}ms"><span class="ic">${it.icon}</span><div><span class="tier">${it.tier}</span><b>${esc(it.name)}</b><span class="muted">label <code>${esc(it.l.val)}</code> from ${esc(labelerName(it.l.src))}${it.l.cts ? " · " + esc(it.l.cts.slice(0, 10)) : ""}</span></div></div>`).join("")
    : `<div class="ach locked"><span class="ic">🔒</span><div><span class="tier">locked</span><b>Getting Cancelled</b><span class="muted">No labels found on this account.</span></div></div>`;
  const text = n ? `@${handle} has unlocked ${n} achievement${n === 1 ? "" : "s"} on cancelled.bisks.net 🏆` : `@${handle} has a clean record on cancelled.bisks.net`;
  $("share").href = `https://bsky.app/intent/compose?text=${encodeURIComponent(text + "\nhttps://cancelled.bisks.net/")}`;
  $("share").hidden = false;
  $("out").hidden = false;
}

async function go(raw) {
  const a = cleanHandle(raw);
  if (!a) return setStatus("type a handle first", true);
  $("out").hidden = true;
  setStatus("resolving…");
  try {
    const p = await jget(`${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(a)}`);
    setStatus("asking every public labeler…");
    const labels = await scan(p.did, (d, n) => setStatus(`asking every public labeler… ${d}/${n}`));
    setStatus("");
    render(p.handle, labels);
  } catch (e) {
    setStatus(`couldn't scan: ${e.message}`, true);
  }
}

$("f").addEventListener("submit", (e) => { e.preventDefault(); go($("handle").value); });
if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));
$("secret").addEventListener("click", () => {
  const i = $("handle");
  i.value = "@cee.wtf";
  i.dispatchEvent(new Event("input", { bubbles: true }));
  i.dispatchEvent(new Event("change", { bubbles: true }));
  i.focus();
});
const q = new URLSearchParams(location.search).get("handle");
if (q) { $("handle").value = q; go(q); }
