import * as K from "./lib/ks-crypto.js";
import { drawQR } from "./lib/qr.js";

const $ = (id) => document.getElementById(id);
const KEY = "keyswap.v1";
let state = null;   // { me: {name,pub,jwk}, contacts: { id: contact } }
let current = null; // selected contact id

const save = () => localStorage.setItem(KEY, JSON.stringify(state));
const say = (id, text, kind = "") => { const el = $(id); el.textContent = text; el.className = "status " + kind; };
const here = () => location.origin + location.pathname;
const keyLink = () => `${here()}#add=${K.keyCode(state.me)}`;

async function boot() {
  try { state = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { state = null; }
  if (!state) {
    state = { me: await K.newIdentity(""), contacts: {} };
    save();
  }
  $("my-name").value = state.me.name;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(
    "keyswap: scan a friend's phone to swap keys, then send e2e encrypted messages over any channel. no server, no account. https://keyswap.bisks.net/");
  renderMe(); renderContacts();
  await handleHash();
}

function renderMe() {
  try { drawQR($("my-qr"), keyLink(), 4); say("me-status", ""); }
  catch (e) { say("me-status", "name too long for a QR — shorten it. " + e.message, "err"); }
}

$("my-name").addEventListener("input", () => {
  state.me.name = K.cleanName($("my-name").value);
  save(); renderMe();
});
$("copy-key").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(keyLink()); say("me-status", "copied — send it or show the QR", "ok"); }
  catch { prompt("copy this:", keyLink()); }
});

// ---- adding contacts --------------------------------------------------
async function addFromText(text) {
  const info = K.parseKeyCode(text);
  if (!info) { say("add-status", "that doesn't look like a keyswap key code", "err"); return false; }
  if (info.pub === state.me.pub) { say("add-status", "that's your own code", "err"); return false; }
  const id = b64short(info.pub);
  if (state.contacts[id]) { say("add-status", `${state.contacts[id].name} is already in your contacts`, "ok"); select(id); return true; }
  const chains = await K.pair(state.me, info.pub);
  state.contacts[id] = K.newContact(info, chains);
  save(); renderContacts(); select(id);
  say("add-status", `added ${info.name || "contact"} — now have them add you back`, "ok");
  return true;
}
const b64short = (pub) => pub.slice(-16);

$("add-btn").addEventListener("click", async () => {
  if (await addFromText($("paste-key").value)) $("paste-key").value = "";
});
$("paste-key").addEventListener("keydown", (e) => { if (e.key === "Enter") $("add-btn").click(); });

async function handleHash() {
  const h = location.hash;
  if (!h) return;
  history.replaceState(null, "", location.pathname + location.search);
  if (h.startsWith("#add=")) await addFromText(h.slice(5));
  else if (h.startsWith("#msg=")) {
    const msg = decodeURIComponent(h.slice(5));
    const parsed = K.parseMessage(msg);
    const found = parsed && await K.findSender(state.contacts, parsed);
    if (found) { select(found.id); $("incoming").value = msg; $("decrypt-btn").click(); }
    else say("add-status", "that message is from someone you haven't added yet — scan their code first, then open the link again", "err");
  }
}

// ---- scanning -----------------------------------------------------------
let stream = null, scanTimer = null;
const detector = () => ("BarcodeDetector" in window) ? new BarcodeDetector({ formats: ["qr_code"] }) : null;

function stopScan() {
  clearInterval(scanTimer); scanTimer = null;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; $("scan-video").hidden = true; $("scan-btn").textContent = "scan their QR with camera";
}
$("scan-btn").addEventListener("click", async () => {
  if (stream) return stopScan();
  const det = detector();
  if (!det) return say("add-status", "this browser can't scan QR codes itself — scan with your phone's camera app (it opens a link), or paste the code", "err");
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch (e) { return say("add-status", "couldn't open the camera: " + e.message, "err"); }
  const v = $("scan-video");
  v.srcObject = stream; v.hidden = false; await v.play();
  $("scan-btn").textContent = "stop camera";
  say("add-status", "point it at their code…");
  scanTimer = setInterval(async () => {
    try {
      const codes = await det.detect(v);
      for (const c of codes) if (K.parseKeyCode(c.rawValue)) { stopScan(); await addFromText(c.rawValue); return; }
    } catch { /* frame not ready yet */ }
  }, 300);
});
$("photo-btn").addEventListener("click", () => $("photo-file").click());
$("photo-file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  const det = detector();
  if (!det) return say("add-status", "this browser can't read QR codes from photos — paste the code instead", "err");
  try {
    const codes = await det.detect(await createImageBitmap(f));
    const hit = codes.find((c) => K.parseKeyCode(c.rawValue));
    if (hit) await addFromText(hit.rawValue); else say("add-status", "no keyswap code found in that photo", "err");
  } catch (err) { say("add-status", "couldn't read that image: " + err.message, "err"); }
});

// ---- contacts & chat ----------------------------------------------------
function renderContacts() {
  const ids = Object.keys(state.contacts);
  $("chat-card").hidden = ids.length === 0;
  const box = $("contacts"); box.textContent = "";
  for (const id of ids) {
    const b = document.createElement("button");
    b.textContent = (state.contacts[id].verified ? "✓ " : "") + state.contacts[id].name;
    if (id === current) b.className = "sel";
    b.addEventListener("click", () => select(id));
    box.appendChild(b);
  }
  $("chat").hidden = !(current && state.contacts[current]);
}

function select(id) {
  current = id;
  const c = state.contacts[id];
  $("safety").textContent = c.safety;
  $("verified").checked = !!c.verified;
  $("out").hidden = true; say("chat-status", "");
  renderContacts(); renderLog();
}
function renderLog() {
  const log = $("log"); log.textContent = "";
  for (const m of state.contacts[current].log) {
    const d = document.createElement("div");
    d.className = "msg " + m.dir;
    d.textContent = m.text;
    const t = document.createElement("small");
    t.textContent = new Date(m.t).toLocaleString();
    d.appendChild(t);
    log.appendChild(d);
  }
  log.scrollTop = log.scrollHeight;
}
$("verified").addEventListener("change", () => {
  state.contacts[current].verified = $("verified").checked; save(); renderContacts();
});
$("forget-btn").addEventListener("click", () => {
  if (!confirm(`remove ${state.contacts[current].name} and your message history with them?`)) return;
  delete state.contacts[current]; current = null; save(); renderContacts();
});

let lastMsg = "";
$("encrypt-btn").addEventListener("click", async () => {
  const text = $("compose").value;
  if (!text.trim()) return say("chat-status", "write something first", "err");
  const c = state.contacts[current];
  try {
    lastMsg = await K.encrypt(state.me, c, text);
    c.log.push({ dir: "out", t: Date.now(), text });
    save(); renderLog();
    $("compose").value = "";
    $("out-blob").textContent = lastMsg;
    $("out").hidden = false;
    const q = $("msg-qr");
    try { drawQR(q, lastMsg, 4); q.hidden = false; } catch { q.hidden = true; }
    say("chat-status", "encrypted — copy it and send it anywhere", "ok");
  } catch (e) { say("chat-status", "couldn't encrypt: " + e.message, "err"); }
});
const copy = async (text) => {
  try { await navigator.clipboard.writeText(text); say("chat-status", "copied", "ok"); }
  catch { prompt("copy this:", text); }
};
$("copy-msg").addEventListener("click", () => copy(lastMsg));
$("copy-msg-link").addEventListener("click", () => copy(`${here()}#msg=${lastMsg}`));

$("decrypt-btn").addEventListener("click", async () => {
  const text = $("incoming").value.trim();
  if (K.parseKeyCode(text)) { await addFromText(text); $("incoming").value = ""; return; }
  const msg = K.parseMessage(text);
  if (!msg) return say("chat-status", "that doesn't look like a keyswap message", "err");
  const found = await K.findSender(state.contacts, msg);
  if (!found) return say("chat-status", "that's from someone you haven't added — scan their code first", "err");
  try {
    const plain = await K.decrypt(state.me, found.contact, msg);
    found.contact.log.push({ dir: "in", t: Date.now(), text: plain });
    save(); select(found.id);
    $("incoming").value = "";
    say("chat-status", `message from ${found.contact.name} decrypted`, "ok");
  } catch (e) { say("chat-status", e.message, "err"); }
});

$("wipe").addEventListener("click", () => {
  if (!confirm("delete your key, every contact and every message on this device? this can't be undone.")) return;
  localStorage.removeItem(KEY); location.reload();
});

window.addEventListener("hashchange", handleHash);
boot().catch((e) => say("me-status", "startup failed: " + e.message, "err"));
