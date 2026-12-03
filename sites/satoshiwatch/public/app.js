// satoshiwatch: poll mempool.space for spends from a watchlist of early coinbase outputs.
const API = "https://mempool.space/api";
// A full sweep is one request per watched address, so rechecks are spaced out to stay polite to the public API.
const RECHECK_MS = 600000;
// Concurrency of 4 keeps us polite to the public API (a request-rate limit, not a data cap).
const CONCURRENCY = 4;

const $ = (id) => document.getElementById(id);
const fmtBtc = (sats) => (sats / 1e8).toLocaleString(undefined, { maximumFractionDigits: 2 });
const short = (s) => s.slice(0, 10) + "…" + s.slice(-8);

let watch = [];
let busy = false;

async function getJson(path) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(API + path);
    if (r.ok) return r.json();
    if (r.status !== 429 && r.status < 500) throw new Error(path + " " + r.status);
    await new Promise((res) => setTimeout(res, 1000 * (i + 1)));
  }
  throw new Error(path + " failed");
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

async function run() {
  if (busy) return;
  busy = true;
  $("recheck").disabled = true;
  let done = 0, failed = 0;
  try {
    await pool(watch, CONCURRENCY, async (w) => {
      try { await checkAddress(w); } catch { failed++; }
      done++;
      $("bar-fill").style.width = (100 * done / watch.length) + "%";
    });
    const moved = watch.filter((w) => w.spent);
    $("n-watched").textContent = watch.length;
    $("n-btc").textContent = fmtBtc(watch.reduce((a, w) => a + (w.balance || 0), 0));
    $("n-moved").textContent = moved.length;
    $("last").textContent = new Date().toLocaleTimeString();
    $("share").href = shareLink(moved.length > 0);
    const v = $("verdict");
    document.body.classList.toggle("moved", moved.length > 0);
    if (moved.length) {
      v.textContent = "o fug";
      v.className = "verdict fug";
      $("sub").textContent = `${moved.length} watched ${moved.length === 1 ? "address has" : "addresses have"} spent coins.`;
      const spends = (await Promise.all(moved.map((w) => spendingTxs(w).catch(() => [])))).flat();
      renderTxs(spends);
      $("alert").hidden = false;
      document.title = "o fug — satoshiwatch";
    } else if (failed === watch.length) {
      v.textContent = "can't tell";
      v.className = "verdict checking";
      $("sub").textContent = "couldn't reach mempool.space. will retry.";
    } else {
      v.textContent = "all quiet";
      v.className = "verdict quiet";
      $("sub").textContent = failed
        ? `no watched coins have moved (${failed} lookups failed; retrying next round).`
        : "no watched coins have moved. it rechecks every ten minutes while this tab is open.";
      $("alert").hidden = true;
    }
    renderList();
  } finally {
    busy = false;
    $("recheck").disabled = false;
  }
}

async function main() {
  $("recheck").addEventListener("click", run);
  watch = await (await fetch("data/watchlist.json")).json();
  $("n-watched").textContent = watch.length;
  renderList();
  await run();
  setInterval(run, RECHECK_MS);
}
main().catch((e) => { $("verdict").textContent = "error"; $("sub").textContent = String(e); });
