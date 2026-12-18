// app.js — simpack: read the simcluster labels (lib/labels.js, via the Worker's
// /api/labels relay), let the user pick a month, and write starter packs to
// their own PDS (lib/pack.js). OAuth is lib/oauth.js, scoped to create-only on
// starterpack/list/listitem.

import { getProfilesBatch } from "./lib/identity.js";
import { login, getSession, clearSession, completeLoginIfCallback, dpopFetch } from "./lib/oauth.js";
import { fetchLabels, activeLabels, select, chunk, monthName, monthsPresent, LABEL_MEMBER, LABEL_FRIEND, PACK_SIZE } from "./lib/labels.js";
import { createStarterPacks } from "./lib/pack.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Rows drawn in the preview: a DOM-size limit only. Packs always get every match.
const PREVIEW_ROWS = 40;

let session = null;
let busy = false;
let active = null; // Map from activeLabels()
let rows = [];
let previewSeq = 0;
const nowMonth = new Date().toISOString().slice(0, 7);

function setStatus(text, isErr) {
  $("status").className = isErr ? "status err" : "status";
  $("status").textContent = text || "";
}

function renderAuthBar() {
  if (session) {
    $("authBar").innerHTML = `signed in as <b>@${esc(session.handle)}</b> · <a class="linklike" id="signOutLink">sign out</a>`;
    $("signOutLink").onclick = async () => { await clearSession(); session = null; renderAuthBar(); };
  } else {
    $("authBar").innerHTML = `
      sign in to create the pack —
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
  $("createBtn").disabled = !session || busy || !rows.length;
}

$("ceeHook").addEventListener("click", () => {
  const input = $("signinHandle");
  if (!input) return;
  input.value = "@cee.wtf";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.focus();
});

function vals() {
  return new Set($("friends").checked ? [LABEL_MEMBER, LABEL_FRIEND] : [LABEL_MEMBER]);
}

function packs() {
  const month = $("month").value;
  const title = month === "all" ? "all time" : monthName(month);
  const parts = chunk(rows.map((r) => r.did), PACK_SIZE);
  return parts.map((dids, i) => ({
    name: `simcluster · ${title}` + (parts.length > 1 ? ` · ${i + 1}/${parts.length}` : ""),
    description: `Accounts the mods.ver.ooo labeler marks as simcluster${$("friends").checked ? " or simcluster friends" : ""}, first labeled ${month === "all" ? "any time" : "in " + title}. Made with simpack.bisks.net.`,
    dids,
  }));
}

function refresh() {
  rows = select(active, vals(), $("month").value);
  $("count").textContent = rows.length.toLocaleString();
  $("countLabel").textContent = rows.length === 1 ? "account" : "accounts";
  const n = Math.ceil(rows.length / PACK_SIZE);
  $("packPlan").textContent = rows.length
    ? `${n} starter pack${n === 1 ? "" : "s"} of up to ${PACK_SIZE} accounts.`
    : "nobody was first labeled in that month.";
  $("createBtn").disabled = !session || busy || !rows.length;
  renderPreview();
}

async function renderPreview() {
  const seq = ++previewSeq;
  const shown = rows.slice(0, PREVIEW_ROWS);
  const profiles = await getProfilesBatch(shown.map((r) => r.did));
  if (seq !== previewSeq) return;
  $("preview").innerHTML = shown.map((r) => {
    const p = profiles.get(r.did);
    const name = p ? `${esc(p.displayName || p.handle)} <small>@${esc(p.handle)}</small>` : `<small>${esc(r.did)}</small>`;
    const av = p && p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" />` : `<i></i>`;
    return `<div class="person">${av}<span class="nm">${name}</span><span class="n">${esc(r.since.slice(0, 10))}${r.member ? "" : " · friend"}</span></div>`;
  }).join("") + (rows.length > shown.length ? `<div class="note">…and ${(rows.length - shown.length).toLocaleString()} more</div>` : "");
}

$("month").addEventListener("change", refresh);
$("friends").addEventListener("change", refresh);

$("createBtn").addEventListener("click", async () => {
  if (!session || busy || !rows.length) return;
  busy = true;
  $("createBtn").disabled = true;
  $("done").classList.remove("show");
  try {
    const made = await createStarterPacks(session, dpopFetch, packs(), (s) => setStatus(s));
    setStatus("");
    $("packLinks").innerHTML = made.map((m) => `<a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.name)} — ${m.count} accounts →</a>`).join("");
    const text = `made a simcluster starter pack from the mods.ver.ooo label with simpack.bisks.net\n${made[0].url}`;
    $("shareLink").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
    $("done").classList.add("show");
  } catch (e) {
    setStatus("couldn't create the pack: " + (e.message || String(e)), true);
  } finally {
    busy = false;
    $("createBtn").disabled = !session || !rows.length;
  }
});

async function boot() {
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    setStatus(e.message || String(e), true);
    session = await getSession();
  }
  renderAuthBar();
  try {
    const labels = await fetchLabels((pages, n) => setStatus(`reading the labeler… page ${pages}, ${n} simcluster labels`));
    active = activeLabels(labels);
    $("month").innerHTML = monthsPresent(active, nowMonth).map((m) => `<option value="${m}">${esc(monthName(m))}</option>`).join("") + `<option value="all">all time</option>`;
    $("month").value = nowMonth;
    setStatus("");
    $("results").classList.add("show");
    refresh();
  } catch (e) {
    setStatus("couldn't read the labeler: " + (e.message || String(e)), true);
  }
}
boot();
