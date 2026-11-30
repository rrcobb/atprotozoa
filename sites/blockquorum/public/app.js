// app.js — blockquorum: sign in, scan the block records of everyone the user
// follows (lib/scan.js), tally how many follows block each account, let the
// user pick the threshold N, then sync one moderation list (fixed rkey) to everyone at or
// above N (lib/modlist.js). OAuth is lib/oauth.js, forked from blocksweep and
// scoped to create/update on app.bsky.graph.list and create/delete on listitem.

import { getProfilesBatch } from "./lib/identity.js";
import { login, getSession, clearSession, completeLoginIfCallback, dpopFetch } from "./lib/oauth.js";
import { fetchFollows, scanBlocks, candidates, histogram, listTitle } from "./lib/scan.js";
import { syncModList, MAX_CREATES_PER_HOUR } from "./lib/modlist.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Rows drawn in the preview. This is a DOM-size limit only — the list that
// gets created always contains every matching account.
const PREVIEW_ROWS = 50;

let session = null;
let busy = false;
let follows = new Set();
let scan = null; // { counts, scanned, failed }
let previewSeq = 0;

function setStatus(text, isErr) {
  $("status").className = isErr ? "status err" : "status";
  $("status").textContent = text || "";
}
function progress(done, total, label) {
  $("progwrap").classList.add("show");
  $("progbarfill").style.width = (total ? (100 * done) / total : 0) + "%";
  $("proglabel").textContent = label;
}
function hideProgress() { $("progwrap").classList.remove("show"); }

function renderAuthBar() {
  if (session) {
    $("authBar").innerHTML = `signed in as <b>@${esc(session.handle)}</b> · <a class="linklike" id="signOutLink">sign out</a>`;
    $("signOutLink").onclick = async () => {
      await clearSession();
      session = null;
      scan = null;
      $("results").classList.remove("show");
      renderAuthBar();
    };
  } else {
    $("authBar").innerHTML = `
      sign in to scan your follows —
      <input id="signinHandle" placeholder="you.bsky.social" autocomplete="username" />
      <button class="btn ghost" id="signInBtn" type="button">sign in with bluesky</button>`;
    const input = $("signinHandle");
    if (window.attachHandleTypeahead) window.attachHandleTypeahead(input);
    const go = async () => {
      const h = input.value.trim().replace(/^@/, "");
      if (!h) return;
      setStatus("redirecting to your PDS…");
      try { await login(h); } catch (e) { setStatus(e.message || String(e), true); }
    };
    $("signInBtn").onclick = go;
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  }
  $("scanBtn").disabled = !session || busy;
}

$("ceeHook").addEventListener("click", () => {
  const input = $("signinHandle");
  if (!input) return;
  input.value = "@cee.wtf";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.focus();
});

// --- scan ----------------------------------------------------------------------

$("scanBtn").addEventListener("click", async () => {
  if (!session || busy) return;
  busy = true;
  $("scanBtn").disabled = true;
  $("results").classList.remove("show");
  $("done").classList.remove("show");
  try {
    setStatus("reading who you follow…");
    const list = await fetchFollows(session.did, (n) => progress(0, 0, `${n} follows…`));
    follows = new Set(list);
    if (!list.length) throw new Error("you don't follow anyone yet — nothing to scan");
    setStatus(`scanning the block lists of ${list.length} accounts…`);
    scan = await scanBlocks(list, (d, t) => progress(d, t, `${d} / ${t} follows scanned`));
    hideProgress();
    setStatus("");
    showResults();
  } catch (e) {
    hideProgress();
    setStatus("scan failed: " + (e.message || String(e)), true);
  } finally {
    busy = false;
    $("scanBtn").disabled = !session;
  }
});

// --- results -------------------------------------------------------------------

function excluded() {
  const ex = new Set([session.did]);
  if ($("skipFollowed").checked) for (const d of follows) ex.add(d);
  return ex;
}

function showResults() {
  const max = Math.max(1, ...histogram(scan.counts, excluded()).keys());
  for (const id of ["thresholdRange", "thresholdNum"]) {
    $(id).max = String(max);
    $(id).value = String(Math.min(2, max));
  }
  $("scanSummary").textContent = `${scan.scanned} of your ${follows.size} follows scanned` +
    (scan.failed ? `, ${scan.failed} unreadable and skipped` : "") + `.`;
  $("results").classList.add("show");
  refresh();
}

function currentN() {
  const n = parseInt($("thresholdNum").value, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function refresh() {
  if (!scan) return;
  const ex = excluded();
  const n = currentN();
  const hist = histogram(scan.counts, ex);
  const max = Number($("thresholdNum").max) || 1;
  const peak = Math.max(1, ...hist.values());
  let bars = "";
  for (let k = 1; k <= max; k++) {
    const h = hist.get(k) || 0;
    bars += `<span class="${k >= n ? "on" : ""}" style="height:${Math.max(2, (100 * Math.log1p(h)) / Math.log1p(peak))}%" title="${h} blocked by exactly ${k}"></span>`;
  }
  $("hist").innerHTML = bars;

  const list = candidates(scan.counts, n, ex);
  $("matchCount").textContent = list.length.toLocaleString();
  $("matchLabel").textContent = list.length === 1 ? "account is blocked by at least " + n + " of your follows" : "accounts are blocked by at least " + n + " of your follows";
  $("titlePrev").textContent = listTitle(n);
  const over = list.length > MAX_CREATES_PER_HOUR;
  $("rateWarn").hidden = !over;
  if (over) $("rateWarn").textContent = `⚠ Bluesky lets an account write about ${MAX_CREATES_PER_HOUR.toLocaleString()} new list items an hour (5,000 points, 3 per item). This list has ${list.length.toLocaleString()}, so one run adds the first ${MAX_CREATES_PER_HOUR.toLocaleString()} and stops short of the limit. Run it again an hour later for the next batch, or raise the threshold.`;
  $("createBtn").disabled = !session || busy || list.length === 0;
  renderPreview(list);
}

async function renderPreview(list) {
  const seq = ++previewSeq;
  const rows = list.slice(0, PREVIEW_ROWS);
  const profiles = await getProfilesBatch(rows.map((r) => r.did));
  if (seq !== previewSeq) return; // a newer slider position superseded this fetch
  const html = rows.map((r) => {
    const p = profiles.get(r.did);
    const name = p ? `${esc(p.displayName || p.handle)} <small>@${esc(p.handle)}</small>` : `<small>${esc(r.did)}</small>`;
    const av = p && p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" />` : `<i></i>`;
    return `<div class="person">${av}<span class="nm">${name}</span><span class="n">${r.n} blocks</span></div>`;
  }).join("");
  $("preview").innerHTML = html + (list.length > rows.length ? `<div class="note">…and ${(list.length - rows.length).toLocaleString()} more</div>` : "");
}

$("thresholdRange").addEventListener("input", () => { $("thresholdNum").value = $("thresholdRange").value; refresh(); });
$("thresholdNum").addEventListener("input", () => { $("thresholdRange").value = $("thresholdNum").value; refresh(); });
$("skipFollowed").addEventListener("change", refresh);

// --- create --------------------------------------------------------------------

$("createBtn").addEventListener("click", async () => {
  if (!session || busy || !scan) return;
  busy = true;
  $("createBtn").disabled = true;
  const n = currentN();
  const members = candidates(scan.counts, n, excluded()).map((c) => c.did);
  const now = new Date();
  const name = listTitle(n, now);
  try {
    const out = await syncModList(session, dpopFetch, {
      name,
      description: `Accounts blocked by at least ${n} of the ${scan.scanned} accounts I follow, made with blockquorum.bisks.net on ${now.toISOString()}.`,
      memberDids: members,
    }, (s) => setStatus(s));
    setStatus("");
    $("doneInfo").textContent = `“${name}” now has ${out.count.toLocaleString()} account${out.count === 1 ? "" : "s"}: ${out.added.toLocaleString()} added, ${out.removed.toLocaleString()} removed, ${out.kept.toLocaleString()} already there.` +
      (out.deferred ? ` ${out.deferred.toLocaleString()} more are waiting: Bluesky limits an account to about ${MAX_CREATES_PER_HOUR.toLocaleString()} new list items an hour, so run it again in an hour and it carries on from here.` : "");
    $("doneLink").href = out.url;
    $("done").classList.add("show");
  } catch (e) {
    setStatus("couldn't sync the list: " + (e.message || String(e)), true);
  } finally {
    busy = false;
    refresh();
  }
});

// --- boot ----------------------------------------------------------------------

async function boot() {
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    setStatus(e.message || String(e), true);
    session = await getSession();
  }
  renderAuthBar();
}
boot();
