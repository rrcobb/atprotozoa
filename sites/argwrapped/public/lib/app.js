// app.js — argwrapped. Resolve handle -> PDS, download the whole repo as one
// CAR (no pagination), pull out every post, score reply threads, render.
import { fetchRepoRecordsWithKeys } from "./car.js";
import { resolvePds } from "./identity.js";
import { findArguments, lineHeat, verdict } from "./heat.js";

const PUB = "https://public.api.bsky.app/xrpc";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let ALL_ARGS = [], ME = null, PROFILES = new Map();

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url.split("?")[0].split("/").pop()}`);
  return r.json();
}

async function resolveDid(input) {
  const a = (input || "").trim().replace(/^@/, "").replace(/^at:\/\//, "")
    .replace(/^https?:\/\/(bsky\.app\/profile\/)?/, "").split("/")[0];
  if (!a) throw new Error("type a handle first");
  if (a.startsWith("did:")) return a;
  const d = await jget(`${PUB}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(a)}`);
  if (!d.did) throw new Error(`couldn't resolve "${a}"`);
  return d.did;
}

async function profiles(dids) {
  const need = [...new Set(dids)].filter((d) => !PROFILES.has(d));
  for (let i = 0; i < need.length; i += 25) { // getProfiles takes 25 actors per call
    try {
      const d = await jget(`${PUB}/app.bsky.actor.getProfiles?` + need.slice(i, i + 25).map((x) => "actors=" + encodeURIComponent(x)).join("&"));
      for (const p of d.profiles || []) PROFILES.set(p.did, p);
    } catch (_) {}
  }
}
const handleOf = (did) => (PROFILES.get(did) || {}).handle || did;

const postUrl = (uri) => { const [, , did, , rkey] = uri.split("/"); return `https://bsky.app/profile/${did}/post/${rkey}`; };

function setStatus(msg, err) { const m = $("goMsg"); m.textContent = msg; m.className = "msg" + (err ? " err" : ""); }

async function go(input) {
  $("goBtn").disabled = true;
  $("result").hidden = true;
  try {
    setStatus("resolving handle…");
    const did = await resolveDid(input);
    const pds = await resolvePds(did);
    if (!pds) throw new Error("couldn't find that account's PDS");
    const { records, bytes } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", (m) => setStatus(m));
    setStatus(`read ${records.length.toLocaleString()} posts (${(bytes / 1048576).toFixed(1)} MB). scoring the beef…`);
    const replies = [];
    for (const { uri, value } of records) {
      const rp = value.reply;
      if (!rp || !rp.root || !rp.parent) continue;
      replies.push({
        uri, text: value.text || "", createdAt: value.createdAt || "",
        rootUri: rp.root.uri, parentUri: rp.parent.uri, parentDid: rp.parent.uri.split("/")[2],
      });
    }
    ME = { did, total: records.length, replies: replies.length };
    ALL_ARGS = findArguments(replies, did);
    await profiles([did, ...ALL_ARGS.flatMap((a) => a.opponents.map((o) => o[0])), ...ALL_ARGS.slice(0, 5).map((a) => a.rootDid)]);
    fillYears(replies);
    render();
    setStatus("");
    $("result").hidden = false;
    $("result").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    setStatus(String(e.message || e), true);
  } finally {
    $("goBtn").disabled = false;
  }
}

function fillYears(replies) {
  const years = [...new Set(ALL_ARGS.map((a) => a.replies[0].createdAt.slice(0, 4)).filter(Boolean))].sort().reverse();
  const sel = $("year");
  sel.innerHTML = '<option value="all">all time</option>' + years.map((y) => `<option value="${y}">${y}</option>`).join("");
  sel.value = years.includes(String(new Date().getFullYear())) ? String(new Date().getFullYear()) : "all";
}

function card(label, big, body) {
  return `<section class="card"><div class="lbl">${esc(label)}</div><div class="big">${big}</div>${body ? `<div class="body">${body}</div>` : ""}</section>`;
}
const excerpt = (t, n = 160) => esc(t.length > n ? t.slice(0, n - 1) + "…" : t);
const dur = (ms) => {
  const m = ms / 60000;
  if (m < 90) return Math.max(1, Math.round(m)) + " minutes";
  if (m < 60 * 36) return Math.round(m / 60) + " hours";
  return Math.round(m / 1440) + " days";
};

function render() {
  const y = $("year").value;
  const args = ALL_ARGS.filter((a) => y === "all" || a.replies[0].createdAt.startsWith(y));
  const label = y === "all" ? "all time" : y;
  const html = [];
  const totalReplies = args.reduce((n, a) => n + a.replies.length, 0);
  const allLines = args.flatMap((a) => a.replies);
  let signature = null, lateNight = 0;
  if (allLines.length) {
    const counts = new Map();
    for (const w of ["actually", "literally", "clearly", "obviously", "honestly", "again", "source", "lol", "sorry", "wrong", "bad faith"]) {
      const re = new RegExp("\\b" + w + "\\b", "gi");
      counts.set(w, allLines.reduce((n, r) => n + ((r.text.match(re) || []).length), 0));
    }
    const [word, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n > 0) signature = { word, n };
    lateNight = allLines.filter((r) => { const h = new Date(r.createdAt).getHours(); return h >= 0 && h < 5; }).length / allLines.length;
  }
  const hottest = args[0];
  const v = verdict({ args: args.length, hottest, signature, lateNight });
  const me = handleOf(ME.did);

  html.push(`<section class="card hero"><div class="lbl">${esc(label)} · @${esc(me)}</div><div class="big">${esc(v.title)}</div><div class="body">${esc(v.sub)}</div></section>`);
  if (!args.length) {
    html.push(card("arguments entered", "0", `no thread in ${esc(label)} where you replied three or more times. go outside.`));
  } else {
    html.push(card("arguments entered", args.length.toLocaleString(), `threads where you replied three or more times: ${totalReplies.toLocaleString()} replies in ${esc(label)}.`));
    html.push(card("your worst argument", `${hottest.heat} heat`, threadHtml(hottest, true)));
    const longest = [...args].sort((a, b) => b.replies.length - a.replies.length)[0];
    html.push(card("longest argument", `${longest.replies.length} replies`, `${esc(dur(longest.spanMs))} from first reply to last. <a href="${esc(postUrl(longest.rootUri))}" target="_blank" rel="noopener">see the thread →</a>`));
    const opp = new Map();
    for (const a of args) for (const [d, n] of a.opponents) opp.set(d, (opp.get(d) || 0) + n);
    const top = [...opp.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (top.length) {
      html.push(card("your top sparring partner", "@" + esc(handleOf(top[0][0])), `${top[0][1]} replies aimed at them inside arguments.` +
        (top.length > 1 ? `<ol class="rank">${top.map(([d, n]) => `<li>@${esc(handleOf(d))} <span>${n}</span></li>`).join("")}</ol>` : "")));
    }
    if (signature) html.push(card("your signature move", `“${esc(signature.word)}”`, `said ${signature.n} times mid-argument.`));
    const hrs = new Array(24).fill(0);
    for (const r of allLines) { const h = new Date(r.createdAt).getHours(); if (h >= 0) hrs[h]++; }
    const peak = hrs.indexOf(Math.max(...hrs));
    html.push(card("peak beef hour", `${String(peak).padStart(2, "0")}:00`, `local time. ${(100 * lateNight).toFixed(0)}% of your argument replies land between midnight and 5am.`));
    const hot = args.slice(1, 5);
    if (hot.length) html.push(card("also in the hall of shame", "", hot.map((a) => threadHtml(a, false)).join("")));
  }
  $("cards").innerHTML = html.join("");
  const text = args.length
    ? `My ${label} in bad arguments: ${args.length} threads, worst one ${hottest.replies.length} replies deep. I am "${v.title}".`
    : `My ${label} in bad arguments: none. I am "${v.title}".`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + "\n\nhttps://argwrapped.bisks.net/");
  $("copy").onclick = async () => { try { await navigator.clipboard.writeText(text); $("copy").textContent = "copied"; } catch (_) {} };
}

function threadHtml(a, big) {
  const best = [...a.replies].sort((x, y) => (y.heat || 0) - (x.heat || 0))[0];
  const opps = a.opponents.slice(0, 2).map(([d]) => "@" + esc(handleOf(d))).join(", ") || "@" + esc(handleOf(a.rootDid));
  return `<div class="thread"><div class="meta">vs ${opps} · ${a.replies.length} replies · ${esc(a.replies[0].createdAt.slice(0, 10))}</div>
    <blockquote>${excerpt(best.text, big ? 280 : 140)}</blockquote>
    ${a.phrases.length ? `<div class="meta">tells: ${[...new Set(a.phrases)].slice(0, 5).map(esc).join(", ")}</div>` : ""}
    <a href="${esc(postUrl(a.rootUri))}" target="_blank" rel="noopener">open the thread →</a></div>`;
}

$("goForm").addEventListener("submit", (e) => { e.preventDefault(); go($("handle").value); });
$("year").addEventListener("change", render);
if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));
const q = new URLSearchParams(location.search).get("h");
if (q) { $("handle").value = q; go(q); }
