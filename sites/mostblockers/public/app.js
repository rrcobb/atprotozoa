// app.js — mostblockers: type a handle, read everyone they follow, read each
// follow's block records (lib/scan.js), and rank the follows by how many of the
// OTHER follows they have blocked. No sign-in: block records are public.

import { resolveDid, getProfilesBatch } from "./lib/identity.js";
import { fetchFollows, scanBlocks, rank, rankBlocked } from "./lib/scan.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let busy = false;
let profiles = new Map();

function setStatus(text, isErr) {
  $("status").className = isErr ? "status err" : "status";
  $("status").textContent = text || "";
}
function progress(done, total, label) {
  $("progwrap").classList.add("show");
  $("progbarfill").style.width = (total ? (100 * done) / total : 0) + "%";
  $("proglabel").textContent = label;
}

const who = (did) => {
  const p = profiles.get(did);
  return p ? `@${p.handle}` : did;
};

function personRow(did, right, extra) {
  const p = profiles.get(did);
  const handle = p ? p.handle : did;
  const img = p && p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" />` : "<i></i>";
  return `<div class="person">${img}<span class="nm"><a href="https://bsky.app/profile/${esc(handle)}" target="_blank" rel="noopener">${esc(p && p.displayName ? p.displayName : handle)}</a> <small>@${esc(handle)}</small>${extra || ""}</span><span class="n">${right}</span></div>`;
}

// One avatar + screen name linked to the profile, for the expanded details.
function chip(did) {
  const p = profiles.get(did);
  const handle = p ? p.handle : did;
  const img = p && p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" />` : "<i></i>";
  return `<a class="chip" href="https://bsky.app/profile/${esc(p ? p.handle : did)}" target="_blank" rel="noopener">${img}<span>${esc(p && p.displayName ? p.displayName : handle)} <small>@${esc(handle)}</small></span></a>`;
}

function render(ranked, blockedRank, handle, followCount, failed) {
  const withBlocks = ranked.filter((r) => r.n > 0);
  $("summary").textContent = withBlocks.length
    ? `${withBlocks.length} of the ${followCount} accounts @${handle} follows have blocked at least one other account @${handle} follows.`
    : `none of the ${followCount} accounts @${handle} follows block each other.`;
  $("failNote").textContent = failed ? `${failed} follows couldn't be read (deactivated, or a PDS that refuses browser requests), so they're missing from the ranking.` : "";
  $("board").innerHTML = withBlocks
    .map((r, i) => {
      const names = r.blocked.map(chip).join("");
      return `<details class="entry"><summary>${personRow(r.did, `<b>${r.n}</b> blocked`, ` <small>· ${i + 1}</small>`)}</summary><div class="blocked">${names}</div></details>`;
    })
    .join("");
  $("blockedSummary").textContent = blockedRank.length
    ? `${blockedRank.length} of the ${followCount} accounts @${handle} follows are blocked by at least one other account @${handle} follows.`
    : `none of the accounts @${handle} follows are blocked by another of their follows.`;
  $("blockedBoard").innerHTML = blockedRank
    .map((r, i) => {
      const names = r.blockers.map(chip).join("");
      return `<details class="entry"><summary>${personRow(r.did, `blocked by <b>${r.n}</b>`, ` <small>· ${i + 1}</small>`)}</summary><div class="blocked">${names}</div></details>`;
    })
    .join("");
  $("results").classList.add("show");
  const top = withBlocks[0];
  const text = top
    ? `Of the ${followCount} accounts I follow on Bluesky, ${who(top.did)} has blocked the most other people I follow: ${top.n}. Check yours:`
    : `None of the accounts I follow on Bluesky block each other. Check yours:`;
  $("shareLink").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + " https://mostblockers.bisks.net/");
}

async function run() {
  if (busy) return;
  const raw = $("handle").value.trim().replace(/^@/, "");
  if (!raw) { setStatus("type a handle first", true); return; }
  busy = true;
  $("go").disabled = true;
  $("results").classList.remove("show");
  setStatus("resolving…");
  try {
    const did = await resolveDid(raw);
    setStatus("reading who they follow…");
    const follows = await fetchFollows(did, (n) => progress(0, 1, `${n} follows listed…`));
    if (!follows.length) { setStatus("that account follows nobody.", true); return; }
    setStatus(`reading ${follows.length} block lists…`);
    const { rows, failed } = await scanBlocks(follows, (d, t) => progress(d, t, `${d} / ${t} block lists read`));
    const ranked = rank(rows);
    setStatus("fetching profiles…");
    const blockedRank = rankBlocked(rows);
    const ids = [...ranked.filter((r) => r.n > 0).flatMap((r) => [r.did, ...r.blocked]), ...blockedRank.flatMap((r) => [r.did, ...r.blockers])];
    profiles = await getProfilesBatch([...new Set(ids)]);
    render(ranked, blockedRank, raw, follows.length, failed);
    setStatus("");
    $("progwrap").classList.remove("show");
  } catch (e) {
    setStatus(e && e.message ? e.message : String(e), true);
  } finally {
    busy = false;
    $("go").disabled = false;
  }
}

$("go").addEventListener("click", run);
$("handle").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));

$("ceeHook").addEventListener("click", () => {
  const input = $("handle");
  input.value = "@cee.wtf";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.focus();
});

const q = new URLSearchParams(location.search).get("handle");
if (q) { $("handle").value = q; run(); }
