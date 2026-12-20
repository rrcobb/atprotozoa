import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { resolvePds } from "./lib/identity.js";
import { groupThemes } from "./lib/scan.js";

const COLORS = { declared: "#e6b566", contested: "#e07a5f", retroactive: "#8fb8de", rumored: "#b9a0e0", proposed: "#7fc29b", riff: "#9a8f80", outside: "#c7c0b3" };
const LABELS = {
  declared: "declared (someone said \"it's X week\")",
  retroactive: "named after the fact",
  contested: "contested",
  rumored: "rumored",
  proposed: "proposed",
  riff: "riff / aside",
  outside: "outside the simcluster",
};
const SOFT = new Set(["proposed", "rumored", "riff"]);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const parse = (s) => new Date(s + "T00:00:00Z");
const fmt = (s) => parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const postUrl = (h, rk) => `https://bsky.app/profile/${h}/post/${rk}`;

let weeks = [];

async function init() {
  // cee.wtf's secret handle prefill
  $("secret").onclick = () => {
    const e = $("handles");
    e.value = (e.value ? e.value + " " : "") + "@cee.wtf";
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.focus();
  };
  try {
    weeks = await (await fetch("data/weeks.json")).json();
  } catch (e) {
    $("now").textContent = "couldn't load the calendar data: " + e.message;
    return;
  }
  renderNow();
  renderLegend();
  renderCalendar();
  renderList();
  const first = weeks[0], last = weeks.filter((w) => w.status === "declared").at(-1);
  $("shareLink").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(
    `the simcluster's themed-week calendar: ${weeks.length} weeks so far, from ${first.name} to ${last.name}\nhttps://themeweeks.bisks.net/`);
  $("scanForm").addEventListener("submit", (e) => { e.preventDefault(); scan(); });
}

function renderNow() {
  const today = iso(new Date());
  const cur = weeks.filter((w) => w.start <= today && today <= w.end);
  const next = weeks.filter((w) => w.start > today);
  let h = "";
  if (cur.length) h += `<div>this week: ${cur.map((w) => `<b>${esc(w.name)}</b> <small>(${w.status})</small>`).join(" · ")}</div>`;
  else h += `<div>this week: <b>nothing slated</b>. Just yell something.</div>`;
  if (next.length) h += `<div class="meta">next up: ${next.map((w) => esc(w.name) + " (" + w.status + ")").join(", ")}</div>`;
  $("now").innerHTML = h;
}

function renderLegend() {
  $("legend").innerHTML = Object.keys(LABELS).map((k) => `<span><i style="background:${COLORS[k]}"></i>${esc(LABELS[k])}</span>`).join("");
}

function renderCalendar() {
  const min = parse(weeks.reduce((a, w) => (w.start < a ? w.start : a), "9999"));
  const max = parse(weeks.reduce((a, w) => (w.end > a ? w.end : a), "0000"));
  const today = iso(new Date());
  let out = "";
  for (let y = min.getUTCFullYear(), m = min.getUTCMonth(); y < max.getUTCFullYear() || (y === max.getUTCFullYear() && m <= max.getUTCMonth()); m++) {
    if (m > 11) { m = 0; y++; }
    const first = new Date(Date.UTC(y, m, 1));
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    let cells = ["S", "M", "T", "W", "T", "F", "S"].map((d) => `<div class="dow">${d}</div>`).join("");
    for (let i = 0; i < first.getUTCDay(); i++) cells += "<div></div>";
    for (let d = 1; d <= dim; d++) {
      const ds = iso(new Date(Date.UTC(y, m, d)));
      const bars = weeks.filter((w) => w.start <= ds && ds <= w.end).map((w) =>
        `<a class="bar${SOFT.has(w.status) ? " soft" : ""}" style="background:${COLORS[w.status]}" href="#w-${w.id}" title="${esc(w.name)} (${w.status})">${w.start === ds || d === 1 ? esc(w.name) : "&nbsp;"}</a>`).join("");
      cells += `<div class="day${ds === today ? " today" : ""}"><span class="n">${d}</span>${bars}</div>`;
    }
    out += `<div class="month"><h3>${first.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}</h3><div class="grid">${cells}</div></div>`;
  }
  $("cal").innerHTML = out;
  $("cal").addEventListener("click", (e) => {
    const a = e.target.closest("a.bar");
    if (!a) return;
    const el = document.getElementById(a.getAttribute("href").slice(1));
    if (el) { e.preventDefault(); el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1500); }
  });
}

function renderList() {
  const sorted = [...weeks].sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
  $("list").innerHTML = sorted.map((w) => `
    <article class="card" id="w-${w.id}" style="border-left-color:${COLORS[w.status]}">
      <h4>${esc(w.name)}</h4>
      <div class="meta">${fmt(w.start)} – ${fmt(w.end)} · ${w.status} · first said by @${esc(w.coinedBy)}</div>
      <p>${esc(w.note)}</p>
      <ul>${w.posts.map(([h, rk, t]) => `<li><a href="${postUrl(h, rk)}" target="_blank" rel="noopener">@${esc(h)}</a>: ${esc(t)}</li>`).join("")}</ul>
    </article>`).join("");
}

// ---- live scanner ----
const known = () => new Set(weeks.map((w) => w.name.toLowerCase().replace(/[^a-z0-9]/g, "")));

async function scan() {
  const raw = $("handles").value.split(/[\s,]+/).map((h) => h.trim().replace(/^@/, "")).filter(Boolean);
  if (!raw.length) { $("scanMsg").textContent = "enter at least one handle."; return; }
  $("scanBtn").disabled = true;
  $("scanOut").innerHTML = "";
  const posts = [];
  for (const h of raw) {
    try {
      $("scanMsg").textContent = `resolving ${h}…`;
      const r = await fetch("https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(h));
      if (!r.ok) throw new Error("couldn't resolve handle");
      const { did } = await r.json();
      const pds = await resolvePds(did);
      if (!pds) throw new Error("no PDS found");
      const { records } = await fetchRepoRecordsWithKeys(pds, did, "app.bsky.feed.post", (m) => { $("scanMsg").textContent = h + ": " + m; });
      for (const rec of records) {
        if (!rec.value.text) continue;
        posts.push({ uri: rec.uri, text: rec.value.text, at: (rec.value.createdAt || "").slice(0, 10), handle: h });
      }
    } catch (e) {
      $("scanMsg").textContent = `${h}: ${e.message}`;
      await new Promise((r) => setTimeout(r, 1200));
    }
  }
  const groups = groupThemes(posts).filter((g) => g.tagged > 0 || g.count >= 2).sort((a, b) => b.count - a.count);
  const k = known();
  $("scanMsg").textContent = `scanned ${posts.length} posts, ${groups.length} candidate themes (sorted by mentions).`;
  $("scanOut").innerHTML = groups.map((g) => {
    const p = g.posts[0];
    const rk = p.uri.split("/").pop();
    const isKnown = k.has(g.key);
    return `<div class="hit"><b>${esc(g.label)}</b>${isKnown ? '<span class="known">on the calendar</span>' : ""}
      <div class="meta">${g.count} mention${g.count === 1 ? "" : "s"} (${g.tagged} hashtag) · ${esc(g.first)} → ${esc(g.last)} · ${[...g.people].map(esc).join(", ")} · <a href="${postUrl(p.uri.split("/")[2], rk)}" target="_blank" rel="noopener">earliest post</a></div>
      <div class="meta">“${esc(p.text.replace(/\s+/g, " ").slice(0, 160))}”</div></div>`;
  }).join("") || "<p class='msg'>nothing themed turned up.</p>";
  $("scanBtn").disabled = false;
}

init();
