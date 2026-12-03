// satoshiwatch: poll mempool.space for spends from a watchlist of early coinbase outputs.
// Two public mirrors with the same esplora API; a slow or failing one hands off to the other.
const APIS = ["https://mempool.space/api", "https://blockstream.info/api"];
// A full sweep is one request per watched address, so rechecks are spaced out to stay polite to the public API.
const RECHECK_MS = 600000;
// 6 matches the browser's per-host connection limit, so more would only queue (a connection limit, not a data cap).
const CONCURRENCY = 6;
// A request that has neither answered nor failed in 8s is treated as hung and retried elsewhere.
const TIMEOUT_MS = 8000;
const CACHE_KEY = "satoshiwatch:last";

const $ = (id) => document.getElementById(id);
const fmtBtc = (sats) => (sats / 1e8).toLocaleString(undefined, { maximumFractionDigits: 2 });
const short = (s) => s.slice(0, 10) + "…" + s.slice(-8);

let watch = [];
let busy = false;

// Why lookups fail, tallied per sweep so the page can say so instead of just "N failed".
let reasons = {};
const tally = (k) => { reasons[k] = (reasons[k] || 0) + 1; };
// An API that answered 429 (or was unreachable) sits out briefly so retries go to the other mirror
// instead of hammering a mirror that is already rate-limiting this IP.
const coolUntil = APIS.map(() => 0);
const ATTEMPTS = 6;

async function getJson(path) {
  let last = "failed";
  for (let i = 0; i < ATTEMPTS; i++) {
    // Prefer an API that isn't cooling down; if both are, take the one that recovers first.
    const now = Date.now();
    let k = (i + path.length) % APIS.length;
    if (coolUntil[k] > now) {
      const alt = APIS.findIndex((_, j) => coolUntil[j] <= now);
      k = alt >= 0 ? alt : coolUntil.indexOf(Math.min(...coolUntil));
    }
    try {
      const r = await fetch(APIS[k] + path, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.ok) return await r.json();
      if (r.status === 429 || r.status >= 500) {
        last = r.status === 429 ? "rate limited (429)" : "server error (" + r.status + ")";
        coolUntil[k] = Date.now() + (r.status === 429 ? 5000 : 2000);
      } else {
        tally("http " + r.status);
        throw Object.assign(new Error(path + " " + r.status), { fatal: true });
      }
    } catch (e) {
      if (e.fatal) throw e;
      // A 429 from mempool.space often carries no CORS headers, so the browser reports it as a bare network error.
      last = e.name === "TimeoutError" ? "timed out" : "blocked or rate limited";
      coolUntil[k] = Date.now() + 4000;
    }
    await new Promise((res) => setTimeout(res, 400 * 2 ** i));
  }
  tally(last);
  throw new Error(path + " " + last);
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const item = items[i++]; await fn(item); }
  }));
}

// A spend shows up as spent_txo_count > 0 on the address, confirmed or in the mempool.
async function checkAddress(w) {
  const st = await getJson(`/address/${w.address}`);
  const spent = st.chain_stats.spent_txo_count + st.mempool_stats.spent_txo_count;
  const balance = st.chain_stats.funded_txo_sum - st.chain_stats.spent_txo_sum
    + st.mempool_stats.funded_txo_sum - st.mempool_stats.spent_txo_sum;
  w.spent = spent > 0;
  w.balance = balance;
  return w;
}

// Find the transactions that actually spend the watched output (match by the output's script).
async function spendingTxs(w) {
  const [conf, pend] = await Promise.all([
    getJson(`/address/${w.address}/txs`),
    getJson(`/address/${w.address}/txs/mempool`),
  ]);
  const seen = new Set();
  const out = [];
  for (const tx of [...pend, ...conf]) {
    if (seen.has(tx.txid)) continue;
    seen.add(tx.txid);
    const mine = tx.vin.filter((v) => v.prevout && (v.prevout.scriptpubkey === w.spk || v.prevout.scriptpubkey_address === w.address));
    if (!mine.length) continue;
    out.push({ w, tx, sats: mine.reduce((a, v) => a + v.prevout.value, 0) });
  }
  return out;
}

function esc(s) { const d = document.createElement("div"); d.textContent = s; return d.innerHTML; }

function renderTxs(spends) {
  $("alert-list").innerHTML = spends.map(({ w, tx, sats }) => {
    const when = tx.status.confirmed
      ? `confirmed in block ${tx.status.block_height} · ${new Date(tx.status.block_time * 1000).toUTCString()}`
      : "in the mempool, unconfirmed";
    const to = tx.vout.map((o) => `${esc(o.scriptpubkey_address || o.scriptpubkey_type)} (${fmtBtc(o.value)} BTC)`).join("<br>");
    return `<div class="tx">
      <div><span class="k">from</span> ${esc(w.label)} — ${esc(w.address)}</div>
      <div><span class="k">spent</span> ${fmtBtc(sats)} BTC</div>
      <div><span class="k">txid</span> <a href="https://mempool.space/tx/${esc(tx.txid)}" target="_blank" rel="noopener">${esc(tx.txid)}</a></div>
      <div><span class="k">status</span> ${esc(when)}</div>
      <div><span class="k">to</span><br>${to}</div>
    </div>`;
  }).join("");
}

function renderList() {
  $("list").innerHTML = watch.map((w) =>
    `<li class="${w.spent ? "moved" : ""}">${esc(w.label)} — <a href="https://mempool.space/address/${esc(w.address)}" target="_blank" rel="noopener">${esc(w.address)}</a>${w.spent ? " — MOVED" : ""}</li>`).join("");
}

function shareLink(moved) {
  const text = moved
    ? "o fug. satoshi's coins moved. https://satoshiwatch.bisks.net/"
    : "satoshi hasn't moved yet. https://satoshiwatch.bisks.net/";
  return "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

// Paints the verdict from whatever has been checked so far, so a spend shows up the moment it is found.
let spendsFor = new Set();
async function paint(done, failed, final) {
  const checked = watch.filter((w) => w.checked);
  const moved = watch.filter((w) => w.spent);
  $("n-watched").textContent = watch.length;
  $("n-btc").textContent = fmtBtc(watch.reduce((a, w) => a + (w.balance || 0), 0));
  $("n-moved").textContent = moved.length;
  const v = $("verdict");
  document.body.classList.toggle("moved", moved.length > 0);
  if (moved.length) {
    v.textContent = "o fug";
    v.className = "verdict fug";
    $("sub").textContent = `${moved.length} watched ${moved.length === 1 ? "address has" : "addresses have"} spent coins.`;
    $("share").href = shareLink(true);
    const key = moved.map((w) => w.address).join();
    if (!spendsFor.has(key)) {
      spendsFor.add(key);
      const spends = (await Promise.all(moved.map((w) => spendingTxs(w).catch(() => [])))).flat();
      renderTxs(spends);
    }
    $("alert").hidden = false;
    document.title = "o fug — satoshiwatch";
  } else if (!final) {
    v.textContent = "checking…";
    v.className = "verdict checking";
    $("sub").textContent = `checked ${checked.length} of ${watch.length} addresses, none moved so far.`;
  } else if (failed === watch.length) {
    v.textContent = "can't tell";
    v.className = "verdict checking";
    $("sub").textContent = `couldn't reach mempool.space or blockstream.info (${Object.keys(reasons).join(", ") || "no answer"}). will retry.`;
  } else {
    v.textContent = "all quiet";
    v.className = "verdict quiet";
    $("sub").textContent = failed
      ? `no watched coins have moved (${failed} of ${watch.length} lookups failed: ${Object.entries(reasons).map(([k, n]) => n + " " + k).join(", ")}; retrying next round).`
      : "no watched coins have moved. it rechecks every ten minutes while this tab is open.";
    $("alert").hidden = true;
  }
  if (final) {
    $("last").textContent = new Date().toLocaleTimeString();
    if (checked.length) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(watch.map((w) => [w.address, w.spent, w.balance, w.checked]))); } catch {}
    }
  }
  renderList();
}

async function run() {
  if (busy) return;
  busy = true;
  $("recheck").disabled = true;
  let done = 0, failed = 0;
  reasons = {};
  try {
    await pool(watch, CONCURRENCY, async (w) => {
      w.checkedNow = false;
      try { await checkAddress(w); w.checked = true; w.checkedNow = true; } catch { failed++; }
      done++;
      $("bar-fill").style.width = (100 * done / watch.length) + "%";
      // Surface a spend immediately; otherwise repaint cheaply every few lookups.
      if (w.spent || done % 5 === 0) await paint(done, failed, false);
    });
    // Second pass over whatever failed, gently (2 at a time) after the mirrors have had a moment to cool off.
    const retry = watch.filter((w) => !w.checkedNow);
    if (retry.length) {
      await new Promise((res) => setTimeout(res, 3000));
      failed = 0;
      reasons = {};
      await pool(retry, 2, async (w) => {
        try { await checkAddress(w); w.checked = true; w.checkedNow = true; } catch { failed++; }
        if (w.spent) await paint(done, failed, false);
      });
    }
    await paint(done, failed, true);
  } finally {
    busy = false;
    $("recheck").disabled = false;
  }
}

async function main() {
  $("recheck").addEventListener("click", run);
  watch = await (await fetch("data/watchlist.json")).json();
  $("n-watched").textContent = watch.length;
  // Show the previous sweep's numbers straight away while the fresh one runs.
  try {
    const c = new Map(JSON.parse(localStorage.getItem(CACHE_KEY) || "[]").map((r) => [r[0], r]));
    for (const w of watch) { const r = c.get(w.address); if (r) { w.spent = r[1]; w.balance = r[2]; w.checked = r[3]; } }
  } catch {}
  renderList();
  if (watch.some((w) => w.checked)) await paint(0, 0, false);
  await run();
  setInterval(run, RECHECK_MS);
}
main().catch((e) => { $("verdict").textContent = "error"; $("sub").textContent = String(e); });
