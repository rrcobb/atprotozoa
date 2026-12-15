// app.js — wires the page: gate -> working -> result. All logic is in lifeboat.js.
import {
  normalizeHandle, resolveAccount, downloadRepo, sha256Hex, liveState, listBlobs,
  downloadBlobsZipped, inspect, recordsJson, postsCsv, reminderIcs, loadLast, saveLast, fmtBytes,
} from "./lifeboat.js";
import { CAR_MAX_BYTES } from "./car.js";
import { wantedUris, hydratePosts, hydrateProfiles, buildPayload, buildViewerHtml } from "./viewer.js";

const $ = (id) => document.getElementById(id);
const screens = { gate: $("gate"), working: $("working"), result: $("result") };
function show(name) { for (const [k, el] of Object.entries(screens)) el.classList.toggle("hidden", k !== name); }
function setProgress(text, frac, sub) {
  $("statusLine").textContent = text;
  $("meterBar").style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + "%";
  $("subStat").textContent = sub || "";
}
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const today = () => new Date().toISOString().slice(0, 10);
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

let current = null; // { acct, blob, bytes, report, sha, name }

// Builds the checklist: each item {state: ok|bad|na, text, sub}
function buildChecks(acct, size, report, sha, live, blobCount, truncated) {
  const items = [];
  const add = (state, text, sub) => items.push({ state, text, sub });
  add("ok", `Downloaded ${fmtBytes(size)} from ${new URL(acct.pds).host}`);
  if (truncated || !report) {
    add("na", "Too big to inspect in this tab", `Files over ${fmtBytes(CAR_MAX_BYTES)} are saved but not opened here. The file is still a complete download.`);
  } else {
    add(report.missingBlocks === 0 && report.undecodable === 0 ? "ok" : "bad",
      report.missingBlocks === 0 && report.undecodable === 0
        ? `All ${report.blocks.toLocaleString()} blocks present and readable`
        : `${report.missingBlocks} missing and ${report.undecodable} unreadable blocks`,
      "Every record the repo's index points to is actually in the file.");
    add(report.did === acct.did ? "ok" : "bad",
      report.did === acct.did ? "Signed repo belongs to this account" : `File is for ${report.did}, not ${acct.did}`);
    add(report.hasSig ? "ok" : "bad", report.hasSig ? "Commit carries a signature" : "Commit has no signature",
      "Presence is checked; the signature itself isn't cryptographically verified here.");
    if (live.rev) {
      add(live.rev === report.rev ? "ok" : "na",
        live.rev === report.rev ? "Matches the server's latest commit" : "Account has changed since this file",
        live.rev === report.rev ? `rev ${report.rev}` : `file rev ${report.rev}, server now ${live.rev} — expected if posting happened since.`);
    } else {
      add("na", "Couldn't ask the server for its latest commit", live.error || "");
    }
    if (live.collections) {
      const have = new Set(Object.keys(report.collections));
      const missing = live.collections.filter((c) => !have.has(c));
      add(missing.length === 0 ? "ok" : "bad",
        missing.length === 0 ? `All ${live.collections.length} collections the server lists are in the file` : `Missing collections: ${missing.join(", ")}`);
    }
  }
  if (blobCount != null) add("ok", `${blobCount.toLocaleString()} media file${blobCount === 1 ? "" : "s"} listed on the server`, "Media isn't inside the .car; step 2 fetches it.");
  add("ok", "Fingerprint recorded (SHA-256)", "Compare it later to confirm the file hasn't changed or rotted.");
  return items;
}

function renderResult(acct, size, report, sha, live, blobCount, truncated, label) {
  const checks = buildChecks(acct, size, report, sha, live, blobCount, truncated);
  const bad = checks.filter((c) => c.state === "bad").length;
  const v = $("verdict");
  v.className = "score " + (bad ? "bad" : "ok");
  v.textContent = bad ? `✗ ${bad} problem${bad === 1 ? "" : "s"} with this copy` : "✓ this copy looks complete";
  $("verdictSub").textContent = `${label} · @${acct.handle}`;
  const posts = report ? (report.collections["app.bsky.feed.post"] || 0) : null;
  const stat = (n, l) => `<div class="stat"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
  $("stats").innerHTML = (report ? stat(report.records.length.toLocaleString(), "records") + stat(posts.toLocaleString(), "posts")
    + stat((report.collections["app.bsky.feed.like"] || 0).toLocaleString(), "likes")
    + stat((report.collections["app.bsky.graph.follow"] || 0).toLocaleString(), "follows") : "") + stat(fmtBytes(size), "file size");
  $("colls").innerHTML = report
    ? Object.entries(report.collections).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} <b>${n.toLocaleString()}</b>`).join("<br>")
    : "";
  const ul = document.createElement("ul");
  ul.className = "checks";
  ul.innerHTML = checks.map((c) => `<li class="${c.state}"><span class="ic">${c.state === "ok" ? "✓" : c.state === "bad" ? "✗" : "–"}</span><span>${esc(c.text)}${c.sub ? `<small>${esc(c.sub)}</small>` : ""}</span></li>`).join("");
  $("colls").parentElement.appendChild(ul);
  $("hash").textContent = "sha-256 " + sha;
}

async function runBackup(acctIn, preloaded) {
  show("working");
  try {
    let acct = acctIn;
    setProgress("finding the account…", 0.03);
    if (!acct.pds) acct = await resolveAccount(acct.handle);
    let blob, bytes, size, label;
    if (preloaded) {
      ({ blob, bytes, size } = preloaded);
      label = "file you checked";
    } else {
      setProgress("downloading your repo…", 0.05, `from ${new URL(acct.pds).host}`);
      ({ blob, bytes, size } = await downloadRepo(acct.pds, acct.did, (got, total) => {
        setProgress("downloading your repo…", total ? 0.05 + 0.6 * (got / total) : 0.3, `${fmtBytes(got)}${total ? " of " + fmtBytes(total) : ""}`);
      }));
      label = "backed up " + today();
    }
    setProgress("fingerprinting…", 0.68);
    const sha = await sha256Hex(blob);
    let report = null;
    if (bytes) {
      setProgress("opening the file and counting everything inside…", 0.75);
      await new Promise((r) => setTimeout(r, 30)); // let the bar paint before the synchronous parse
      report = inspect(bytes, (n) => { $("subStat").textContent = `${n.toLocaleString()} records read`; });
    }
    setProgress("asking the server what it has now…", 0.9);
    const live = await liveState(acct.pds, acct.did);
    let blobCount = null, blobCids = [];
    try { blobCids = await listBlobs(acct.pds, acct.did); blobCount = blobCids.length; } catch (_) {}

    current = { acct, blob, sha, report, blobCids, name: `${acct.handle}-${today()}` };
    $("verdict").parentElement.querySelector("ul.checks")?.remove();
    renderResult(acct, size, report, sha, live, blobCount, !bytes, label);
    $("dlCard").classList.toggle("hidden", !!preloaded);
    $("dlJson").disabled = $("dlCsv").disabled = !report;
    $("dlViewer").disabled = $("dlViewerLite").disabled = !report;
    $("viewerStat").textContent = report ? "" : "this file was too big to open in the tab, so the viewer can't be built from it.";
    $("mediaInfo").textContent = blobCount
      ? `${blobCount.toLocaleString()} uploaded file${blobCount === 1 ? "" : "s"}. They live next to the repo, not inside it, so they're fetched one by one and zipped.`
      : blobCount === 0 ? "No uploaded photos or video on this account." : "Couldn't list this account's media.";
    $("dlMedia").disabled = !blobCount;
    $("mediaStat").textContent = "";
    const msg = report ? `I just backed up my Bluesky account: ${report.records.length.toLocaleString()} records, ${(report.collections["app.bsky.feed.post"] || 0).toLocaleString()} posts, checked complete. Takes a minute 👉 https://lifeboat.bisks.net/` : "I just backed up my Bluesky account 👉 https://lifeboat.bisks.net/";
    $("shareLink").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(msg);
    if (!preloaded) saveLast({ handle: acct.handle, date: new Date().toISOString(), sha, records: report ? report.records.length : null });
    show("result");
  } catch (e) {
    show("gate");
    $("goMsg").className = "msg err";
    $("goMsg").textContent = e.message || String(e);
  }
}

$("goForm").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const h = normalizeHandle($("handle").value);
  $("goMsg").className = "msg";
  $("goMsg").textContent = "";
  if (!h) { $("goMsg").className = "msg err"; $("goMsg").textContent = "type a handle first"; return; }
  runBackup({ handle: h });
});

$("fileIn").addEventListener("change", async () => {
  const f = $("fileIn").files[0];
  if (!f) return;
  const msg = $("fileMsg");
  msg.className = "msg";
  const h = normalizeHandle($("fileHandle").value);
  try {
    msg.textContent = "reading…";
    let bytes = null;
    if (f.size <= CAR_MAX_BYTES) bytes = new Uint8Array(await f.arrayBuffer());
    // Without a handle, take the account from the file's own commit.
    let handle = h;
    if (!handle) {
      if (!bytes) throw new Error("this file is large — add the handle so it can be checked");
      handle = inspect(bytes).did;
    }
    await runBackup({ handle }, { blob: f, bytes, size: f.size });
  } catch (e) {
    msg.className = "msg err";
    msg.textContent = e.message || String(e);
  }
});

$("dlCar").addEventListener("click", () => current && download(current.blob, current.name + ".car"));
$("dlJson").addEventListener("click", () => current?.report && download(recordsJson(current.acct.did, current.report.rev, current.report.records), current.name + "-records.json"));
$("dlCsv").addEventListener("click", () => current?.report && download(postsCsv(current.acct.did, current.report.records).blob, current.name + "-posts.csv"));
$("dlIcs").addEventListener("click", () => current && download(reminderIcs(current.acct.handle), "lifeboat-monthly.ics"));
$("restart").addEventListener("click", () => { $("goMsg").textContent = ""; show("gate"); });

async function makeViewer(full) {
  if (!current || !current.report) return;
  const btns = [$("dlViewer"), $("dlViewerLite")];
  const stat = $("viewerStat");
  btns.forEach((b) => (b.disabled = true));
  try {
    const { acct, report } = current;
    let posts = new Map(), profiles = new Map();
    // Lite still looks up your own posts that carry photos, since records only hold raw blob refs.
    const uris = full ? wantedUris(acct.did, report.records)
      : wantedUris(acct.did, report.records.filter((r) => r.collection === "app.bsky.feed.post")).filter((u) => u.startsWith("at://" + acct.did + "/"));
    stat.textContent = `looking up ${uris.length.toLocaleString()} posts…`;
    posts = await hydratePosts(uris, (d, t) => { stat.textContent = `looking up posts: ${d.toLocaleString()} / ${t.toLocaleString()} batches`; });
    if (full) {
      const dids = report.records.filter((r) => r.collection === "app.bsky.graph.follow" && r.value && r.value.subject).map((r) => r.value.subject);
      profiles = await hydrateProfiles(dids, (d, t) => { stat.textContent = `looking up who you follow: ${d.toLocaleString()} / ${t.toLocaleString()} batches`; });
    }
    const payload = buildPayload({ did: acct.did, handle: acct.handle, rev: report.rev, records: report.records, posts, profiles });
    const blob = buildViewerHtml(payload);
    download(blob, current.name + "-viewer.html");
    const gone = Object.values(payload.refs).filter((v) => !v).length;
    stat.textContent = `saved ${fmtBytes(blob.size)} · ${payload.posts.length.toLocaleString()} posts, ${payload.likes.length.toLocaleString()} likes, ${payload.reposts.length.toLocaleString()} reposts` + (gone ? ` · ${gone.toLocaleString()} referenced posts are gone or unreachable (shown as links)` : "");
  } catch (e) {
    stat.textContent = "viewer failed: " + (e.message || e);
  }
  btns.forEach((b) => (b.disabled = false));
}
$("dlViewer").addEventListener("click", () => makeViewer(true));
$("dlViewerLite").addEventListener("click", () => makeViewer(false));

$("dlMedia").addEventListener("click", async () => {
  if (!current || !current.blobCids.length) return;
  const btn = $("dlMedia");
  btn.disabled = true;
  try {
    const { zips, failed, totalBytes } = await downloadBlobsZipped(current.acct.pds, current.acct.did, current.blobCids, (done, total, bytes) => {
      $("mediaStat").textContent = `${done.toLocaleString()} / ${total.toLocaleString()} files · ${fmtBytes(bytes)}`;
    });
    zips.forEach((z, i) => download(z, `${current.name}-media${zips.length > 1 ? "-" + (i + 1) + "of" + zips.length : ""}.zip`));
    $("mediaStat").textContent = `saved ${fmtBytes(totalBytes)} in ${zips.length} zip${zips.length === 1 ? "" : "s"}` + (failed.length ? ` · ${failed.length} file${failed.length === 1 ? "" : "s"} couldn't be fetched (the server refused them)` : " · every file fetched");
  } catch (e) {
    $("mediaStat").textContent = "media download failed: " + (e.message || e);
  }
  btn.disabled = false;
});

// A returning visitor gets a gentle nudge based on the last backup in this browser.
(function init() {
  const last = loadLast();
  const q = new URLSearchParams(location.search).get("h");
  if (q) $("handle").value = normalizeHandle(q);
  if (last && last.date) {
    const days = Math.floor((Date.now() - new Date(last.date).getTime()) / 86400000);
    const n = $("nudge");
    n.classList.remove("hidden");
    n.innerHTML = `<p>Last backup from this browser: <b>@${esc(last.handle)}</b>, ${days <= 0 ? "today" : days + " day" + (days === 1 ? "" : "s") + " ago"}${last.records ? ` (${last.records.toLocaleString()} records)` : ""}. ${days >= 30 ? "Time for a fresh one." : "You're in good shape."}</p>`;
    if (!$("handle").value) $("handle").value = last.handle;
  }
})();
