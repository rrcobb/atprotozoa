// app.js — norvidity UI. Downloads norvid-studies' repo, builds the model
// (lib/model.js), then scores pasted text and scans other handles' repos.

import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";
import { buildModel, rawScore, calibrate, norvidity, passages, MIN_CHARS, normalize } from "./lib/model.js";

const PUB = "https://public.api.bsky.app/xrpc";
const NORVID = "norvid-studies.bsky.social";
const BOARD_KEY = "norvidity.board.v1";
const $ = (id) => document.getElementById(id);

let model = null;
let norvidDid = null;

async function resolveHandle(h) {
  const handle = String(h || "").trim().replace(/^@/, "").toLowerCase();
  if (!handle) throw new Error("enter a handle");
  if (handle.startsWith("did:")) return { did: handle, handle };
  const r = await fetch(`${PUB}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`);
  if (!r.ok) throw new Error(`couldn't resolve @${handle}`);
  return { did: (await r.json()).did, handle };
}

async function repoPosts(did, onStatus) {
  const pds = await resolvePds(did);
  if (!pds) throw new Error("couldn't find that account's PDS");
  const { records } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", onStatus);
  return records
    .filter((r) => typeof r.value.text === "string")
    .map((r) => ({ uri: r.uri, text: r.value.text }));
}

function postUrl(uri) {
  const [did, , rkey] = uri.replace("at://", "").split("/");
  return `https://bsky.app/profile/${did}/post/${rkey}`;
}

function intentUrl(text) {
  return "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---- model load
async function loadModel() {
  const status = $("modelStatus");
  try {
    const { did } = await resolveHandle(NORVID);
    norvidDid = did;
    const posts = await repoPosts(did, (m) => { status.textContent = m; });
    status.textContent = "learning from posts…";
    await new Promise((r) => setTimeout(r, 0)); // let the status paint before the CPU-heavy build
    model = buildModel(posts.map((p) => p.text));
    status.textContent = `model ready: trained on ${model.trainCount.toLocaleString()} of norvid's posts, calibrated on ${model.heldCount.toLocaleString()} held out.`;
    for (const id of ["text", "scoreBtn", "handle", "scanBtn"]) $(id).disabled = false;
  } catch (e) {
    status.textContent = "couldn't load norvid's repo: " + (e.message || e);
    status.classList.add("err");
  }
}

// ---- detect
function shade(pct) {
  // 0..100 -> background alpha on the accent colour
  return `rgba(86, 210, 194, ${(0.08 + (pct / 100) * 0.55).toFixed(2)})`;
}

function measure() {
  const text = $("text").value.trim();
  if (!text) return;
  const pct = norvidity(model, text);
  $("detectOut").hidden = false;
  $("pct").textContent = Math.round(pct);
  $("barFill").style.width = pct.toFixed(1) + "%";
  const box = $("breakdown");
  box.replaceChildren();
  const parts = passages(text);
  if (parts.length > 1) {
    for (const p of parts) {
      const s = norvidity(model, p);
      const span = el("span", "pass", p + " ");
      span.style.background = shade(s);
      span.title = Math.round(s) + "% norvid";
      const tag = el("sup", "ptag", Math.round(s) + "%");
      box.append(span, tag, " ");
    }
  }
  if (normalize(text).length < MIN_CHARS) box.textContent = "very short text — the score is noisy under " + MIN_CHARS + " characters.";
  $("shareText").href = intentUrl(`my text is ${Math.round(pct)}% norvid 🐟 https://norvidity.bisks.net/`);
}

// ---- board
function loadBoard() {
  try { return JSON.parse(localStorage.getItem(BOARD_KEY)) || {}; } catch { return {}; }
}
function saveBoard(b) {
  try { localStorage.setItem(BOARD_KEY, JSON.stringify(b)); } catch { /* storage unavailable: board just won't persist */ }
}
function renderBoard() {
  const rows = Object.values(loadBoard()).sort((a, b) => b.pct - a.pct);
  const ol = $("board");
  ol.replaceChildren();
  if (!rows.length) { ol.append(el("li", "empty", "nobody yet — scan a handle.")); return; }
  for (const r of rows) {
    const li = el("li");
    const head = el("div", "boardhead");
    head.append(el("b", "", `${Math.round(r.pct)}%`), el("span", "", ` @${r.handle}`));
    const a = el("a", "", " open ↗");
    a.href = postUrl(r.uri); a.target = "_blank"; a.rel = "noopener";
    head.append(a);
    li.append(head, el("div", "quote", r.text));
    ol.append(li);
  }
}

// ---- scan
async function scan(e) {
  e.preventDefault();
  const status = $("scanStatus");
  status.classList.remove("err");
  $("scanBtn").disabled = true;
  try {
    status.textContent = "resolving…";
    const { did, handle } = await resolveHandle($("handle").value);
    let posts = await repoPosts(did, (m) => { status.textContent = m; });
    // norvid's own training posts would score ~100% against themselves; only the held-out ones are fair game
    if (did === norvidDid) posts = posts.filter((p) => model.heldOut.has(p.text));
    posts = posts.filter((p) => normalize(p.text).length >= MIN_CHARS);
    if (!posts.length) throw new Error("no posts long enough to score");
    status.textContent = `scoring ${posts.length.toLocaleString()} posts…`;
    await new Promise((r) => setTimeout(r, 0));
    const scored = posts.map((p) => ({ ...p, pct: calibrate(model, rawScore(model, p.text)) }));
    scored.sort((a, b) => b.pct - a.pct);
    const mean = scored.reduce((s, p) => s + p.pct, 0) / scored.length;
    const best = scored[0];
    status.textContent = "";
    $("scanOut").hidden = false;
    $("scanSummary").textContent = `@${handle}: ${scored.length.toLocaleString()} posts scored, average ${Math.round(mean)}% norvid, best ${Math.round(best.pct)}%.`;
    const ol = $("topPosts");
    ol.replaceChildren();
    for (const p of scored.slice(0, 10)) { // a display length, not a data limit: every post was scored above
      const li = el("li");
      const head = el("div", "boardhead");
      head.append(el("b", "", `${Math.round(p.pct)}%`));
      const a = el("a", "", " open ↗");
      a.href = postUrl(p.uri); a.target = "_blank"; a.rel = "noopener";
      head.append(a);
      li.append(head, el("div", "quote", p.text));
      ol.append(li);
    }
    const share = $("shareBest");
    share.href = intentUrl(`my norvidest post is ${Math.round(best.pct)}% norvid 🐟 https://norvidity.bisks.net/`);
    const board = loadBoard();
    board[did] = { handle, pct: best.pct, text: best.text, uri: best.uri };
    saveBoard(board);
    renderBoard();
  } catch (err) {
    status.textContent = String((err && err.message) || err);
    status.classList.add("err");
  } finally {
    $("scanBtn").disabled = false;
  }
}

$("scoreBtn").addEventListener("click", measure);
$("scanForm").addEventListener("submit", scan);
$("clearBoard").addEventListener("click", () => { saveBoard({}); renderBoard(); });
$("secret").addEventListener("click", () => {
  const h = $("handle");
  h.value = "@cee.wtf";
  h.dispatchEvent(new Event("input", { bubbles: true }));
  h.dispatchEvent(new Event("change", { bubbles: true }));
  h.focus();
});
renderBoard();
loadModel();
