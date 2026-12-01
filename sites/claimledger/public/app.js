// claimledger: all state is in the browser (localStorage + URL fragment).
const KEY = "claimledger.v1";
const $ = (id) => document.getElementById(id);
let state = { subject: "", claims: [] };

const enc = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
const dec = (s) => JSON.parse(decodeURIComponent(escape(atob(s))));

function load() {
  try {
    if (location.hash.length > 1) {
      const s = dec(location.hash.slice(1));
      if (s && Array.isArray(s.claims)) { state = s; return; }
    }
  } catch {}
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.claims)) state = s;
  } catch {}
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
}

function stats() {
  const c = { right: 0, partly: 0, wrong: 0, open: 0 };
  for (const x of state.claims) c[x.status] = (c[x.status] || 0) + 1;
  const resolved = c.right + c.partly + c.wrong;
  return { c, resolved, rate: resolved ? (c.right + c.partly / 2) / resolved : null };
}

function safeUrl(u) {
  try { const p = new URL(u); return /^https?:$/.test(p.protocol) ? p.href : ""; } catch { return ""; }
}

function render() {
  $("subject").value = state.subject;
  const { c, resolved, rate } = stats();
  $("summary").hidden = state.claims.length === 0;
  $("rate").textContent = rate === null ? "–" : Math.round(rate * 100) + "%";
  $("rate-sub").textContent = `${resolved} resolved · ${c.open} open`;
  const bar = $("bar");
  bar.textContent = "";
  for (const k of ["right", "partly", "wrong", "open"]) {
    if (!c[k]) continue;
    const s = document.createElement("span");
    s.style.width = (100 * c[k] / state.claims.length) + "%";
    s.style.background = `var(--${k === "partly" ? "part" : k})`;
    s.title = `${k}: ${c[k]}`;
    bar.append(s);
  }
  const list = $("list");
  list.textContent = "";
  state.claims.forEach((x, i) => {
    const d = document.createElement("div");
    d.className = "claim";
    const p = document.createElement("div");
    const pill = document.createElement("span");
    pill.className = "pill " + x.status;
    pill.textContent = x.status;
    p.append(pill, x.text);
    const m = document.createElement("div");
    m.className = "meta";
    m.append(x.made ? x.made + " " : "");
    const href = safeUrl(x.src);
    if (href) { const a = document.createElement("a"); a.href = href; a.rel = "noopener noreferrer"; a.textContent = "source"; m.append(a, " "); }
    if (x.note) m.append("· " + x.note + " ");
    const sel = document.createElement("select");
    for (const k of ["open", "right", "partly", "wrong"]) {
      const o = document.createElement("option");
      o.value = k; o.textContent = k; o.selected = k === x.status;
      sel.append(o);
    }
    sel.onchange = () => { x.status = sel.value; save(); render(); };
    const del = document.createElement("button");
    del.className = "ghost";
    del.textContent = "remove";
    del.onclick = () => { state.claims.splice(i, 1); save(); render(); };
    m.append(sel, del);
    d.append(p, m);
    list.append(d);
  });
}

function shareUrl() {
  return location.origin + location.pathname + "#" + enc(state);
}
function say(t) { $("msg").textContent = t; }

$("subject").addEventListener("input", (e) => { state.subject = e.target.value; save(); });
$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("text").value.trim();
  if (!text) return;
  state.claims.push({ text, made: $("made").value, status: $("status").value, src: $("src").value.trim(), note: $("note").value.trim() });
  save();
  e.target.reset();
  render();
});
$("share").onclick = async () => {
  const u = shareUrl();
  history.replaceState(null, "", u);
  try { await navigator.clipboard.writeText(u); say("share link copied."); } catch { say("link is in the address bar; copy it from there."); }
};
$("post").onclick = () => {
  const { resolved, rate } = stats();
  const who = state.subject || "someone";
  const t = resolved
    ? `${who}'s track record: ${Math.round(rate * 100)}% across ${resolved} resolved claims, ${state.claims.length} logged.`
    : `${who}'s track record: ${state.claims.length} claims logged, none resolved yet.`;
  const u = "https://bsky.app/intent/compose?text=" + encodeURIComponent(t + "\n" + shareUrl());
  window.open(u, "_blank", "noopener");
};
$("clear").onclick = () => {
  if (!state.claims.length || confirm("clear the whole ledger?")) {
    state = { subject: "", claims: [] };
    save();
    history.replaceState(null, "", location.pathname);
    render();
  }
};

load();
render();
