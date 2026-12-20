import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";

const $ = (id) => document.getElementById(id);
const form = $("form"), statusEl = $("status"), results = $("results"), goBtn = $("go");

function setStatus(msg, err) { statusEl.textContent = msg; statusEl.className = err ? "err" : ""; }

const normHandle = (h) => h.trim().replace(/^@/, "").toLowerCase();

async function resolveDid(handle) {
  if (handle.startsWith("did:")) return handle;
  const r = await fetch("https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(handle));
  if (!r.ok) throw new Error(`couldn't resolve @${handle}`);
  return (await r.json()).did;
}

// Fallback when the repo CAR can't be fetched/parsed: page the PDS's
// listRecords until the cursor comes back empty (no page cap).
async function listAll(pds, did, onProgress) {
  const out = [];
  let cursor;
  do {
    const u = new URL(pds.replace(/\/$/, "") + "/xrpc/com.atproto.repo.listRecords");
    u.searchParams.set("repo", did);
    u.searchParams.set("collection", "app.bsky.feed.post");
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const r = await fetch(u);
    if (!r.ok) throw new Error("listRecords failed: " + r.status);
    const j = await r.json();
    for (const rec of j.records || []) out.push({ uri: rec.uri, value: rec.value });
    cursor = j.cursor;
    onProgress(`paging records... ${out.length}`);
  } while (cursor);
  return out;
}

function esc(s) { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function highlight(text, needle) {
  const lo = text.toLowerCase(), n = needle.toLowerCase();
  let out = "", i = 0;
  for (;;) {
    const j = lo.indexOf(n, i);
    if (j < 0) { out += esc(text.slice(i)); break; }
    out += esc(text.slice(i, j)) + "<mark>" + esc(text.slice(j, j + n.length)) + "</mark>";
    i = j + n.length;
  }
  return out;
}

async function run() {
  const handles = $("handles").value.split(/[\s,]+/).map(normHandle).filter(Boolean);
  const needle = $("needle").value.trim();
  if (!handles.length || !needle) { setStatus("need at least one handle and a substring", true); return; }
  history.replaceState(null, "", "?h=" + encodeURIComponent(handles.join(",")) + "&q=" + encodeURIComponent(needle));
  goBtn.disabled = true;
  results.innerHTML = "";
  const hits = [];
  const lowNeedle = needle.toLowerCase();
  let scanned = 0;
  const errors = [];
  for (const handle of handles) {
    try {
      setStatus(`resolving @${handle}...`);
      const did = await resolveDid(handle);
      const pds = await resolvePds(did);
      if (!pds) throw new Error("no PDS found");
      let recs;
      try {
        ({ records: recs } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", (m) => setStatus(`@${handle}: ${m}`)));
      } catch (e) {
        setStatus(`@${handle}: repo download failed (${e.message}), paging instead...`);
        recs = await listAll(pds, did, (m) => setStatus(`@${handle}: ${m}`));
      }
      scanned += recs.length;
      for (const r of recs) {
        const text = r.value.text || "";
        // also match image alt text, since that's part of what a post says
        const alts = [];
        const imgs = (r.value.embed && (r.value.embed.images || (r.value.embed.media && r.value.embed.media.images))) || [];
        for (const im of imgs) if (im.alt) alts.push(im.alt);
        const hay = text + "\n" + alts.join("\n");
        if (hay.toLowerCase().includes(lowNeedle)) {
          hits.push({ handle, did, uri: r.uri, text, alts, at: r.value.createdAt || "" });
        }
      }
    } catch (e) {
      errors.push(`@${handle}: ${e.message}`);
    }
  }
  hits.sort((a, b) => a.at.localeCompare(b.at));
  results.innerHTML = hits.map((h) => {
    const rkey = h.uri.split("/").pop();
    const url = `https://bsky.app/profile/${h.did}/post/${rkey}`;
    const alt = h.alts.filter((a) => a.toLowerCase().includes(lowNeedle)).map((a) => `<div class="text"><em>alt:</em> ${highlight(a, needle)}</div>`).join("");
    return `<div class="post"><div class="meta"><span>@${esc(h.handle)}</span><a href="${url}" target="_blank" rel="noopener">${esc(h.at.slice(0, 10) || "post")} ↗</a></div><div class="text">${highlight(h.text, needle)}</div>${alt}</div>`;
  }).join("");
  const summary = `${hits.length} post${hits.length === 1 ? "" : "s"} containing “${needle}” across ${scanned.toLocaleString()} posts`;
  setStatus(errors.length ? `${summary}. problems: ${errors.join("; ")}` : summary, errors.length > 0);
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(`${summary} — cukes.bisks.net`);
  goBtn.disabled = false;
}

form.addEventListener("submit", (e) => { e.preventDefault(); run(); });

const p = new URLSearchParams(location.search);
if (p.get("h")) $("handles").value = p.get("h").split(",").join(", ");
if (p.get("q")) $("needle").value = p.get("q");
run();
