import { backlinkCount, SOURCES } from "./lib/microcosm.js";

const APPVIEW = "https://public.api.bsky.app/xrpc";
const $ = (id) => document.getElementById(id);
const status = (msg, err) => { $("status").textContent = msg; $("status").className = err ? "err" : ""; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(nsid, params) {
  const u = new URL(`${APPVIEW}/${nsid}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${nsid} ${r.status}`);
  return r.json();
}

// Run fn over items, `n` at a time (browser connection politeness, not a data cap).
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const item = items[i++]; await fn(item); }
  }));
}

const normHandle = (s) => s.trim().replace(/^@+/, "").toLowerCase();

async function follows(actor, onStep) {
  const out = [];
  let cursor;
  // Page to exhaustion; 400 pages = 100k follows is a runaway backstop only.
  for (let p = 0; p < 400; p++) {
    const d = await api("app.bsky.graph.getFollows", { actor, limit: 100, ...(cursor ? { cursor } : {}) });
    out.push(...d.follows);
    onStep(out.length);
    cursor = d.cursor;
    if (!cursor || !d.follows.length) break;
  }
  return out;
}

async function profiles(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 25) out.push(ids.slice(i, i + 25));
  const got = [];
  await pool(out, 4, async (chunk) => {
    const u = new URL(`${APPVIEW}/app.bsky.actor.getProfiles`);
    for (const a of chunk) u.searchParams.append("actors", a);
    const r = await fetch(u);
    if (r.ok) got.push(...(await r.json()).profiles);
  });
  return got;
}

let rows = [];
let sortKey = "mentions", sortDir = -1;

async function run(e) {
  e.preventDefault();
  const handle = normHandle($("handle").value);
  const extra = $("extra").value.split(/[\s,]+/).map(normHandle).filter(Boolean);
  if (!handle && !extra.length) return status("enter a handle first", true);
  $("go").disabled = true;
  $("result").hidden = true;
  try {
    let base = [];
    if (handle) {
      status("reading who they follow…");
      const f = await follows(handle, (n) => status(`reading follows… ${n}`));
      base = f.map((x) => x.did);
    }
    const ids = [...new Set([...base, ...extra])];
    status(`fetching ${ids.length} profiles…`);
    const profs = await profiles(ids);
    let done = 0;
    rows = profs.map((p) => ({
      did: p.did, handle: p.handle, name: p.displayName || p.handle,
      followers: p.followersCount || 0, mentions: 0, blocks: 0, rel: 0,
    }));
    await pool(rows, 6, async (r) => {
      try {
        r.mentions = await backlinkCount(r.did, SOURCES.mentions);
        r.blocks = await backlinkCount(r.did, SOURCES.blockedBy);
      } catch { r.failed = true; }
      r.rel = r.followers ? (r.mentions / r.followers) * 1000 : 0;
      status(`counting mentions… ${++done}/${rows.length}`);
    });
    rows = rows.filter((r) => !r.failed);
    if (!rows.length) throw new Error("no counts came back from Constellation");
    status("");
    render(handle);
  } catch (err) {
    status(`couldn't map that: ${err.message}`, true);
  } finally {
    $("go").disabled = false;
  }
}

function render(handle) {
  $("result").hidden = false;
  const total = rows.reduce((s, r) => s + r.mentions, 0);
  const byLoad = [...rows].sort((a, b) => b.mentions - a.mentions);
  let acc = 0, k = 0;
  for (const r of byLoad) { if (acc >= total / 2) break; acc += r.mentions; k++; }
  const top10 = byLoad.slice(0, 10).reduce((s, r) => s + r.mentions, 0);
  const share10 = total ? Math.round((top10 / total) * 100) : 0;
  const worst = [...rows].filter((r) => r.followers >= 100).sort((a, b) => b.rel - a.rel)[0];
  $("stats").innerHTML = [
    [rows.length, "accounts measured"],
    [total.toLocaleString(), "total mentions carried"],
    [`${k}`, "accounts carry half of it"],
    [worst ? esc(worst.handle) : "—", "heaviest per follower (100+ followers)"],
  ].map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join("");
  const even = rows.length ? Math.round(total / Math.min(10, rows.length)).toLocaleString() : 0;
  $("balance").textContent = `The 10 most-mentioned accounts carry ${share10}% of the load. Spread evenly across 10 sin-eaters, each would take about ${even} mentions.`;
  const text = `I mapped the sin-eaters among ${handle ? "@" + handle + "'s follows" : "a list"}: ${k} accounts carry half the mentions, and the top 10 carry ${share10}%. https://sin-eaters.bisks.net/`;
  $("share").href = `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}`;
  plot();
  table();
}

function plot() {
  const W = 800, H = 420, L = 56, B = 36, T = 14, R = 14;
  const lx = (v) => Math.log10(v + 1), ly = (v) => Math.log10(v + 1);
  const mx = Math.max(1, ...rows.map((r) => lx(r.followers)));
  const my = Math.max(1, ...rows.map((r) => ly(r.mentions)));
  const X = (v) => L + (lx(v) / mx) * (W - L - R);
  const Y = (v) => H - B - (ly(v) / my) * (H - B - T);
  const maxRel = Math.max(1, ...rows.map((r) => r.rel));
  let s = "";
  for (let p = 0; p <= Math.ceil(mx); p++) {
    const x = L + (p / mx) * (W - L - R);
    if (x <= W - R) s += `<line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="#2e2822"/><text x="${x}" y="${H - 18}" text-anchor="middle">${p ? "10^" + p : "1"}</text>`;
  }
  for (let p = 0; p <= Math.ceil(my); p++) {
    const y = H - B - (p / my) * (H - B - T);
    if (y >= T) s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#2e2822"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${p ? "10^" + p : "1"}</text>`;
  }
  s += `<text x="${W / 2}" y="${H - 3}" text-anchor="middle">followers</text><text x="12" y="${H / 2}" transform="rotate(-90 12 ${H / 2})" text-anchor="middle">mentions</text>`;
  for (const r of rows) {
    const heat = Math.min(1, r.rel / maxRel);
    const col = heat > 0.5 ? "#d9534f" : "#e0a458";
    s += `<circle cx="${X(r.followers).toFixed(1)}" cy="${Y(r.mentions).toFixed(1)}" r="${3 + heat * 6}" fill="${col}" fill-opacity=".65"><title>${esc(r.handle)} — ${r.mentions.toLocaleString()} mentions, ${r.followers.toLocaleString()} followers</title></circle>`;
  }
  const label = [...rows].sort((a, b) => b.mentions - a.mentions).slice(0, 6);
  for (const r of label) s += `<text x="${X(r.followers) + 8}" y="${Y(r.mentions) + 4}">${esc(r.handle)}</text>`;
  $("plot").innerHTML = s;
}

function table() {
  const maxM = Math.max(1, ...rows.map((r) => r.mentions));
  const ranked = [...rows].sort((a, b) => b.mentions - a.mentions);
  ranked.forEach((r, i) => (r.rank = i + 1));
  const sorted = [...rows].sort((a, b) => {
    const va = sortKey === "name" ? a.name.toLowerCase() : a[sortKey];
    const vb = sortKey === "name" ? b.name.toLowerCase() : b[sortKey];
    return (va > vb ? 1 : va < vb ? -1 : 0) * sortDir;
  });
  $("tbl").tBodies[0].innerHTML = sorted.map((r) =>
    `<tr><td>${r.rank}</td><td><a href="https://bsky.app/profile/${esc(r.handle)}" target="_blank" rel="noopener">${esc(r.name)}</a></td>` +
    `<td>${r.mentions.toLocaleString()}</td><td>${r.followers.toLocaleString()}</td><td>${r.rel.toFixed(1)}</td><td>${r.blocks.toLocaleString()}</td>` +
    `<td><span class="bar${r.rel > 50 ? " hot" : ""}" style="width:${Math.max(2, (r.mentions / maxM) * 100)}px"></span></td></tr>`).join("");
}

document.querySelectorAll("th[data-k]").forEach((th) => th.addEventListener("click", () => {
  const k = th.dataset.k === "rank" ? "mentions" : th.dataset.k;
  if (k === sortKey) sortDir = -sortDir; else { sortKey = k; sortDir = k === "name" ? 1 : -1; }
  if (rows.length) table();
}));
$("form").addEventListener("submit", run);
if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));
