// app.js — simpack: a live roster of the simcluster label (lib/labels.js, via
// the Worker's /api/labels relay). The page's canonical pack links are static
// HTML; starter-pack creation is disabled because every minted pack notifies
// the accounts added to it.

import { getProfilesBatch } from "./lib/identity.js";
import { fetchLabels, activeLabels, select, monthName, monthsPresent, LABEL_MEMBER, LABEL_FRIEND } from "./lib/labels.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Rows drawn in the preview: a DOM-size limit only; the count above is the full total.
const PREVIEW_ROWS = 40;

let active = null; // Map from activeLabels()
let rows = [];
let previewSeq = 0;
const nowMonth = new Date().toISOString().slice(0, 7);

function setStatus(text, isErr) {
  $("status").className = isErr ? "status err" : "status";
  $("status").textContent = text || "";
}

const withFriends = () => $("friends").checked;

function vals() {
  return new Set(withFriends() ? [LABEL_MEMBER, LABEL_FRIEND] : [LABEL_MEMBER]);
}

function refresh() {
  rows = select(active, vals(), $("month").value);
  $("count").textContent = rows.length.toLocaleString();
  $("countLabel").textContent = rows.length === 1 ? "account" : "accounts";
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

async function boot() {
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
