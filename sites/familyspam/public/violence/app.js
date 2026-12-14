// familyspam/violence — Jetstream firehose of posts that mix a positive word with a
// violent word, each with a report-as-"glorifying violence" button wired to
// com.atproto.moderation.createReport.
import { login, completeLoginIfCallback, getSession, clearSession, dpopFetch } from "../lib/oauth.js";

const JETSTREAM = "wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post";
const PUBLIC_API = "https://public.api.bsky.app";
// Bluesky's moderation service; the PDS proxies createReport to its #atproto_labeler endpoint.
const MOD_DID = "did:plc:ar7c4by46qjdydhdevvrndac";
// Browser-memory limit on rendered rows, not on data read: older rows fall off the bottom of the page.
const MAX_ROWS = 300;

// A post matches when it has at least one word from each list. Matching is on whole words
// (plus common endings) so "good" doesn't fire on "goodbye" or "die" on "diet".
const POSITIVE = ["good", "glad", "happy", "love", "great", "awesome", "yay", "enjoy", "celebrate", "wonderful", "fun", "deserve", "finally", "best", "proud", "nice", "hell yeah"];
const VIOLENT = ["dead", "kill", "die", "murder", "stab", "shoot", "slaughter", "execute", "hang", "beat up", "burn", "hurt", "destroy"];
const wordRe = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map((w) => w.replace(/ /g, "\\s+")).join("|")})(?:s|ed|ing|er|ers|d)?(?![\\p{L}\\p{N}])`, "giu");
const POS_RE = wordRe(POSITIVE);
const VIO_RE = wordRe(VIOLENT);
const hasMatch = (re, text) => { re.lastIndex = 0; return re.test(text); };

const $ = (id) => document.getElementById(id);
const els = { auth: $("authBar"), msg: $("msg"), feed: $("feed"), status: $("status"), pause: $("pauseBtn") };

let session = null;
let paused = false;
let seen = 0;
let reported = new Set();
let blocked = new Set(); // DIDs this signed-in user blocked from here

const reportedKey = () => `familyspam:violence:reported:${session ? session.did : "anon"}`;
function loadReported() {
  try { reported = new Set(JSON.parse(localStorage.getItem(reportedKey()) || "[]")); } catch { reported = new Set(); }
}
function saveReported() {
  localStorage.setItem(reportedKey(), JSON.stringify([...reported]));
}

const blockedKey = () => `familyspam:blocked:${session ? session.did : "anon"}`;
function loadBlocked() {
  try { blocked = new Set(JSON.parse(localStorage.getItem(blockedKey()) || "[]")); } catch { blocked = new Set(); }
}
function saveBlocked() {
  localStorage.setItem(blockedKey(), JSON.stringify([...blocked]));
}

function showMsg(t) { els.msg.textContent = t || ""; }

// --- handle lookups (batched, cached) ----------------------------------------
const handles = new Map(); // did -> handle
const waiting = new Map(); // did -> [span]
let flushTimer = null;
function wantHandle(did, span) {
  if (handles.has(did)) { span.textContent = "@" + handles.get(did); return; }
  if (!waiting.has(did)) waiting.set(did, []);
  waiting.get(did).push(span);
  if (!flushTimer) flushTimer = setTimeout(flushHandles, 800);
}
async function flushHandles() {
  flushTimer = null;
  const dids = [...waiting.keys()].slice(0, 25);
  if (!dids.length) return;
  try {
    const qs = dids.map((d) => "actors=" + encodeURIComponent(d)).join("&");
    const r = await fetch(`${PUBLIC_API}/xrpc/app.bsky.actor.getProfiles?${qs}`);
    if (r.ok) for (const p of (await r.json()).profiles || []) handles.set(p.did, p.handle);
  } catch {}
  for (const d of dids) {
    const spans = waiting.get(d) || [];
    waiting.delete(d);
    for (const s of spans) s.textContent = handles.has(d) ? "@" + handles.get(d) : d;
  }
  if (waiting.size) flushTimer = setTimeout(flushHandles, 800);
}

// --- rendering ---------------------------------------------------------------
function highlight(text) {
  const frag = document.createDocumentFragment();
  const spans = [];
  for (const [re, cls] of [[POS_RE, "pos"], [VIO_RE, "vio"]]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) spans.push({ start: m.index, end: m.index + m[0].length, cls });
  }
  spans.sort((x, y) => x.start - y.start);
  let last = 0;
  for (const s of spans) {
    if (s.start < last) continue;
    frag.append(text.slice(last, s.start));
    const mk = document.createElement("mark");
    mk.className = s.cls;
    mk.textContent = text.slice(s.start, s.end);
    frag.append(mk);
    last = s.end;
  }
  frag.append(text.slice(last));
  return frag;
}

function setReportState(btn, row, state) {
  if (state === "done") {
    btn.disabled = true;
    btn.classList.add("done");
    btn.textContent = "reported ✓";
    row.classList.add("done");
  } else if (state === "busy") {
    btn.disabled = true;
    btn.textContent = "reporting…";
  } else {
    btn.disabled = false;
    btn.textContent = session ? "report violence" : "sign in to report";
  }
}

function setBlockState(btn, state) {
  if (state === "done") {
    btn.disabled = true;
    btn.classList.add("done");
    btn.textContent = "blocked ✓";
  } else if (state === "busy") {
    btn.disabled = true;
    btn.textContent = "blocking…";
  } else {
    btn.disabled = false;
    btn.classList.remove("done");
    btn.textContent = session ? "block poster" : "sign in to block";
  }
}

function addPost(did, rkey, cid, text) {
  const uri = `at://${did}/app.bsky.feed.post/${rkey}`;
  const row = document.createElement("div");
  row.className = "post";
  const body = document.createElement("div");
  body.className = "body";
  const who = document.createElement("div");
  who.className = "who";
  const a = document.createElement("a");
  a.href = `https://bsky.app/profile/${did}/post/${rkey}`;
  a.target = "_blank";
  a.rel = "noopener";
  const hs = document.createElement("span");
  hs.textContent = did;
  a.append(hs);
  who.append(a);
  const t = document.createElement("div");
  t.className = "text";
  t.append(highlight(text));
  body.append(who, t);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "report";
  setReportState(btn, row, reported.has(uri) ? "done" : "idle");
  btn.addEventListener("click", () => reportPost(uri, cid, btn, row));
  const bbtn = document.createElement("button");
  bbtn.type = "button";
  bbtn.className = "report block";
  setBlockState(bbtn, blocked.has(did) ? "done" : "idle");
  bbtn.addEventListener("click", () => blockPoster(did, bbtn));
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(btn, bbtn);
  row.append(body, actions);
  row.dataset.uri = uri;
  row.dataset.did = did;
  els.feed.prepend(row);
  while (els.feed.children.length > MAX_ROWS) els.feed.lastChild.remove();
  wantHandle(did, hs);
}

async function reportPost(uri, cid, btn, row) {
  showMsg("");
  if (!session) { showMsg("Sign in with Bluesky first (top of page) to report posts."); return; }
  setReportState(btn, row, "busy");
  try {
    const res = await dpopFetch(session, `${session.pdsUrl.replace(/\/$/, "")}/xrpc/com.atproto.moderation.createReport`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "atproto-proxy": `${MOD_DID}#atproto_labeler` },
      body: JSON.stringify({
        reasonType: "tools.ozone.report.defs#reasonViolenceGlorification",
        reason: "Reported via familyspam.bisks.net/violence",
        subject: { $type: "com.atproto.repo.strongRef", uri, cid },
      }),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      throw new Error(`report failed (${res.status}) ${err.slice(0, 200)}`);
    }
    reported.add(uri);
    saveReported();
    setReportState(btn, row, "done");
  } catch (e) {
    setReportState(btn, row, "idle");
    showMsg(String(e.message || e));
  }
}

async function blockPoster(did, btn) {
  showMsg("");
  if (!session) { showMsg("Sign in with Bluesky first (top of page) to block posters."); return; }
  setBlockState(btn, "busy");
  try {
    const res = await dpopFetch(session, `${session.pdsUrl.replace(/\/$/, "")}/xrpc/com.atproto.repo.createRecord`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repo: session.did,
        collection: "app.bsky.graph.block",
        record: { $type: "app.bsky.graph.block", subject: did, createdAt: new Date().toISOString() },
      }),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      const hint = res.status === 403 || /scope/i.test(err) ? " — sign out and back in to grant block permission" : "";
      throw new Error(`block failed (${res.status}) ${err.slice(0, 200)}${hint}`);
    }
    blocked.add(did);
    saveBlocked();
    // lock every row from this poster, not just the one clicked
    for (const r of els.feed.children) {
      if (r.dataset.did === did) setBlockState(r.querySelector("button.block"), "done");
    }
  } catch (e) {
    setBlockState(btn, "idle");
    showMsg(String(e.message || e));
  }
}

// --- firehose ----------------------------------------------------------------
let ws = null;
function connect() {
  ws = new WebSocket(JETSTREAM);
  ws.onopen = () => { els.status.textContent = `live · ${seen} matched`; };
  ws.onmessage = (ev) => {
    if (paused) return;
    let x;
    try { x = JSON.parse(ev.data); } catch { return; }
    const c = x.commit;
    if (x.kind !== "commit" || !c || c.operation !== "create" || c.collection !== "app.bsky.feed.post") return;
    const r = c.record;
    if (!r || typeof r.text !== "string") return;
    if (!hasMatch(POS_RE, r.text) || !hasMatch(VIO_RE, r.text)) return;
    seen++;
    els.status.textContent = `live · ${seen} matched`;
    addPost(x.did, c.rkey, c.cid, r.text);
  };
  ws.onclose = () => {
    els.status.textContent = "disconnected, retrying…";
    setTimeout(connect, 2000);
  };
  ws.onerror = () => ws.close();
}

els.pause.addEventListener("click", () => {
  paused = !paused;
  els.pause.textContent = paused ? "resume" : "pause";
  els.status.textContent = paused ? "paused" : `live · ${seen} matched`;
});

// --- auth bar ----------------------------------------------------------------
function renderAuth() {
  els.auth.textContent = "";
  if (session) {
    const s = document.createElement("span");
    s.textContent = `signed in as @${session.handle} · `;
    const out = document.createElement("button");
    out.className = "ghost";
    out.type = "button";
    out.textContent = "sign out";
    out.addEventListener("click", async () => {
      await clearSession();
      session = null;
      loadReported();
      loadBlocked();
      renderAuth();
      for (const r of els.feed.children) {
        r.classList.remove("done");
        setReportState(r.querySelector("button.report:not(.block)"), r, "idle");
        setBlockState(r.querySelector("button.block"), "idle");
      }
    });
    els.auth.append(s, out);
  } else {
    const f = document.createElement("form");
    const i = document.createElement("input");
    i.id = "handleInput";
    i.placeholder = "you.bsky.social";
    i.autocomplete = "off";
    i.autocapitalize = "none";
    const b = document.createElement("button");
    b.type = "submit";
    b.textContent = "sign in to report";
    f.append(i, b);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const h = i.value.trim().replace(/^@/, "");
      if (!h) return;
      showMsg("");
      b.disabled = true;
      try { await login(h); } catch (err) { showMsg(String(err.message || err)); b.disabled = false; }
    });
    els.auth.append(f);
    if (window.attachHandleTypeahead) window.attachHandleTypeahead(i);
  }
}

$("ceeHook").addEventListener("click", () => {
  const i = $("handleInput");
  if (!i) return;
  i.value = "@cee.wtf";
  i.dispatchEvent(new Event("input", { bubbles: true }));
  i.dispatchEvent(new Event("change", { bubbles: true }));
  i.focus();
});

(async () => {
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    showMsg(String(e.message || e));
  }
  loadReported();
  loadBlocked();
  renderAuth();
  connect();
})();
