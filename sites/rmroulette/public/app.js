// app.js — rmroulette. Fake mode runs in a simulated filesystem; live mode
// plays the same rules against decoy records in your own PDS (lib/live.js).

import { login, getSession, clearSession, completeLoginIfCallback, dpopFetch } from "./lib/oauth.js";
import { FILES, TIMEOUT_S, MAX_DAMAGE, rollSpeed, shoot, shuffled, fmtGb, fileFromRecord } from "./lib/game.js";
import { listFiles, restock, rmrf } from "./lib/live.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let session = null;
let mode = "fake"; // "fake" | "live"
let chambers = []; // fake: FILES left; live: { rkey, file } left
let streak = 0, damage = 0, over = false, busy = false;
let best = Number(localStorage.getItem("rmroulette.best") || 0);

function setStatus(msg, err) {
  const el = $("status");
  el.textContent = msg || "";
  el.classList.toggle("err", !!err);
}

function log(html, cls = "") {
  const d = document.createElement("div");
  d.className = "line " + cls;
  d.innerHTML = html;
  $("term").appendChild(d);
  $("term").scrollTop = $("term").scrollHeight;
}

function renderStats() {
  $("streak").textContent = streak;
  $("best").textContent = best;
  $("left").textContent = chambers.length;
  const hearts = Array.from({ length: MAX_DAMAGE }, (_, i) => (i < damage ? "💥" : "🩹")).join("");
  $("damage").textContent = hearts;
  $("pullBtn").disabled = busy || over || chambers.length === 0;
}

async function newGame() {
  streak = 0; damage = 0; over = false;
  $("term").innerHTML = "";
  $("shareRow").hidden = true;
  if (mode === "fake") {
    chambers = shuffled(FILES);
    log(`<span class="dim">simulated machine. ${FILES.length} paths. nothing here is real.</span>`);
  } else {
    setStatus("reading your decoy files from your PDS…");
    try {
      let recs = await listFiles(session);
      if (recs.length === 0) {
        setStatus("stocking your PDS with decoy files…");
        await restock(session, dpopFetch);
        recs = await listFiles(session);
      }
      chambers = shuffled(recs).map((r) => ({ rkey: r.rkey, file: fileFromRecord(r.value) }));
      setStatus("");
      log(`<span class="dim">live: ${chambers.length} decoy records in at://${esc(session.did)}/net.bisks.rmrf.file. deletes are real.</span>`);
    } catch (e) {
      setStatus(e.message || String(e), true);
      chambers = [];
    }
  }
  log(`<span class="prompt">$</span> <span class="dim">ready. pull the trigger.</span>`);
  renderStats();
}

async function pull() {
  if (busy || over || chambers.length === 0) return;
  busy = true; renderStats();
  const slot = chambers.pop();
  const file = mode === "fake" ? slot : slot.file;
  const speed = rollSpeed();
  const r = shoot(file, speed);

  log(`<span class="prompt">$</span> timeout ${TIMEOUT_S} rm -rf <b>${esc(file.p)}</b>`);
  let liveErr = null;
  const real = mode === "live" ? rmrf(session, dpopFetch, slot.rkey).catch((e) => { liveErr = e; }) : Promise.resolve();
  const steps = 5;
  for (let i = 1; i <= steps; i++) {
    await sleep(380);
    const pct = Math.round((r.fraction * i) / steps * 100);
    log(`<span class="dim">removed ${(pct < 1 && r.fraction > 0 ? "<1" : pct)}% of ${esc(file.p)} (${fmtGb(file.gb)}, ${speed.toFixed(1)} GB/s)</span>`, "tick");
  }
  await real;
  if (liveErr) {
    log(`<span class="bad">the PDS said no: ${esc(liveErr.message)}</span>`);
    chambers.push(slot); // the shot didn't fire; put the chamber back
    busy = false; renderStats();
    return;
  }
  if (r.timedOut) log(`<span class="dim">Terminated (timeout ${TIMEOUT_S}s). ${Math.round(r.fraction * 100 * 100) / 100}% gone.</span>`);
  else log(`<span class="dim">done in ${r.elapsed.toFixed(1)}s. all of it.</span>`);

  if (r.outcome === "dead") {
    over = true;
    log(`<span class="bad">💀 ${esc(file.quip)}.</span>`);
    log(`<span class="bad">kernel panic - not syncing. final streak: ${streak}.</span>`);
  } else if (r.outcome === "ouch") {
    damage++; streak++;
    log(`<span class="warn">🩹 survived, but: ${esc(file.quip)}.</span>`);
    if (damage >= MAX_DAMAGE) {
      over = true;
      log(`<span class="bad">💀 ${MAX_DAMAGE} wounds. the machine is technically up and spiritually dead. final streak: ${streak}.</span>`);
    }
  } else if (r.outcome === "lucky") {
    streak++;
    log(`<span class="good">😮‍💨 timeout got there first. ${esc(file.p)} is mostly fine. (${esc(file.quip)}, nearly.)</span>`);
  } else {
    streak++;
    log(`<span class="good">✓ survived. ${esc(file.quip)}.</span>`);
  }
  if (!over && chambers.length === 0) {
    over = true;
    log(`<span class="good">🏆 you emptied the chamber. the machine is alive. impressive and suspicious.</span>`);
  }
  if (streak > best) { best = streak; localStorage.setItem("rmroulette.best", String(best)); }
  if (over) showShare();
  busy = false; renderStats();
}

function showShare() {
  const text = `I survived ${streak} shot${streak === 1 ? "" : "s"} of rm -rf roulette (${mode} mode)${damage >= MAX_DAMAGE || streak === 0 ? " before the machine died" : ""}. timeout 30 rm -rf $randompath\nhttps://rmroulette.bisks.net/`;
  $("shareLink").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
  $("shareRow").hidden = false;
}

function setMode(m) {
  if (busy) return;
  if (m === "live" && !session) { setStatus("sign in first to play live.", true); return; }
  mode = m;
  $("modeFake").classList.toggle("on", m === "fake");
  $("modeLive").classList.toggle("on", m === "live");
  $("restockBtn").hidden = m !== "live";
  setStatus("");
  newGame();
}

function renderAuthBar() {
  if (session) {
    $("authBar").innerHTML = `signed in as <b>@${esc(session.handle)}</b> · <a class="linklike" id="signOutLink">sign out</a>`;
    $("signOutLink").onclick = async () => {
      await clearSession();
      session = null;
      renderAuthBar();
      if (mode === "live") setMode("fake");
    };
  } else {
    $("authBar").innerHTML = `
      live mode needs a sign-in (it can only touch one decoy collection) —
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
}

$("pullBtn").onclick = pull;
$("resetBtn").onclick = () => { if (!busy) newGame(); };
$("modeFake").onclick = () => setMode("fake");
$("modeLive").onclick = () => setMode("live");
$("restockBtn").onclick = async () => {
  if (busy || !session) return;
  busy = true; renderStats();
  try {
    setStatus("restocking decoys…");
    const n = await restock(session, dpopFetch);
    setStatus(`put back ${n} decoy file${n === 1 ? "" : "s"}.`);
  } catch (e) { setStatus(e.message || String(e), true); }
  busy = false;
  await newGame();
};
$("secret").onclick = () => {
  const i = $("signinHandle");
  if (!i) return;
  i.value = "@cee.wtf";
  i.dispatchEvent(new Event("input", { bubbles: true }));
  i.dispatchEvent(new Event("change", { bubbles: true }));
  i.focus();
};

async function boot() {
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    setStatus(e.message || String(e), true);
    session = await getSession();
  }
  renderAuthBar();
  await newGame();
}
boot();
