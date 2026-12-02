import { analyze, postFromRecord, topEngaging, hourLabel, monthName, DAYS } from "./lib/analyze.js";
import { resolveProfile, loadPostRecords, profilesFor, normalizeHandle, engagementFor } from "./lib/load.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const form = $("goForm"), input = $("handle"), btn = $("goBtn"), msg = $("goMsg");
const gate = $("gate"), report = $("report");

if (window.attachHandleTypeahead) window.attachHandleTypeahead(input);

function setMsg(t, bad) { msg.textContent = t; msg.className = "msg" + (bad ? " bad" : ""); }

form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const h = normalizeHandle(input.value);
  if (!h) { setMsg("type a handle first", true); return; }
  btn.disabled = true;
  report.hidden = true;
  try {
    setMsg("looking up " + h + "...");
    const profile = await resolveProfile(h);
    const recs = await loadPostRecords(profile.did, (t) => setMsg(t));
    const until = new Date();
    const since = new Date(until.getTime() - 365 * 86400000);
    setMsg("crunching " + recs.length.toLocaleString() + " posts...");
    const posts = recs.map((r) => postFromRecord(r.value, r.uri)).filter(Boolean);
    const stats = analyze(posts, since, until);
    if (!stats.total) { setMsg("no posts or replies from the last 365 days for @" + profile.handle + ". a very quiet year.", true); return; }
    const inYear = posts.filter((p) => { const t = new Date(p.createdAt); return t >= since && t <= until; });
    const counts = await engagementFor(inYear.filter((p) => p.uri).map((p) => p.uri), (t) => setMsg(t));
    stats.engaging = topEngaging(inYear, counts);
    const names = await profilesFor(stats.topReplies.map((r) => r[0]));
    render(profile, stats, names, since, until);
    setMsg("");
  } catch (e) {
    setMsg("couldn't do it: " + (e && e.message ? e.message : e), true);
  } finally {
    btn.disabled = false;
  }
});

function bars(values, labels, peak) {
  const max = Math.max(1, ...values);
  return `<div class="bars">${values.map((v, i) =>
    `<div class="bar${i === peak ? " peak" : ""}" title="${esc(labels[i])}: ${v}"><i style="height:${Math.max(2, Math.round((v / max) * 100))}%"></i><span>${esc(labels[i])}</span></div>`).join("")}</div>`;
}

function render(profile, s, names, since, until) {
  const range = since.toISOString().slice(0, 10) + " → " + until.toISOString().slice(0, 10);
  const hourLabels = s.byHour.map((_, h) => (h % 6 === 0 ? hourLabel(h) : ""));
  const dowLabels = DAYS.map((d) => d.slice(0, 3));
  const monthLabels = s.byMonth.map((_, i) => monthName(i));
  const who = s.topReplies.map(([did, n]) => {
    const p = names.get(did);
    const label = p ? "@" + p.handle : did;
    return `<li><a href="https://bsky.app/profile/${esc(did)}" target="_blank" rel="noopener">${esc(label)}</a> <b>${n}</b> repl${n === 1 ? "y" : "ies"}</li>`;
  }).join("");
  const top = s.topReplies[0] && names.get(s.topReplies[0][0]);
  const shareText = `My atproto year in review: ${s.archetype.name}. ${s.total.toLocaleString()} posts, ${Math.round(s.replyShare * 100)}% replies, peak hour ${hourLabel(s.peakHour)}, signature word "${s.topWords[0] ? s.topWords[0][0] : "…"}". Get yours:`;
  const intent = "https://bsky.app/intent/compose?text=" + encodeURIComponent(shareText + " https://yearwrap.bisks.net/");

  report.innerHTML = `
    <div class="hero">
      <div class="who">@${esc(profile.handle)} · ${esc(range)}</div>
      <div class="big">${s.total.toLocaleString()}</div>
      <div class="bigsub">posts & replies this year · ${s.originals.toLocaleString()} posts, ${s.replies.toLocaleString()} replies · ${s.activeDays} active days</div>
      <div class="arch"><b>${esc(s.archetype.name)}</b><p>${esc(s.archetype.blurb)}</p></div>
    </div>
    <div class="grid">${s.awards.map((a) => `<div class="award"><div class="ic">${esc(a.icon)}</div><div><h3>${esc(a.title)}</h3><p>${esc(a.line)}</p></div></div>`).join("")}</div>
    <div class="card"><h3>Posts by hour of day</h3>${bars(s.byHour, hourLabels, s.peakHour)}</div>
    <div class="card"><h3>Posts by weekday</h3>${bars(s.byDow, dowLabels, s.peakDow)}</div>
    <div class="card"><h3>Posts by month</h3>${bars(s.byMonth, monthLabels, s.peakMonth)}</div>
    ${who ? `<div class="card"><h3>Who you talked to most</h3><ol class="who">${who}</ol><p class="fine">${s.replyPeople.toLocaleString()} different people got a reply from you.${top ? " " + esc("@" + top.handle) + " is your top reply target." : ""}</p></div>` : ""}
    ${s.engaging && s.engaging.length ? `<div class="card"><h3>Most engaging posts of the year</h3><ol class="top">${s.engaging.map((x, i) => {
      const m = /^at:\/\/([^/]+)\/[^/]+\/(.+)$/.exec(x.post.uri);
      const link = m ? `https://bsky.app/profile/${esc(m[1])}/post/${esc(m[2])}` : "#";
      const t = x.post.text.length > 280 ? x.post.text.slice(0, 280) + "…" : x.post.text;
      return `<li><blockquote>${esc(t || "(no text)")}</blockquote><p class="fine">${i === 0 ? "🏆 " : ""}<b>${x.score.toLocaleString()}</b> engagements · ♥ ${x.counts.likes.toLocaleString()} · ↻ ${x.counts.reposts.toLocaleString()} · 💬 ${x.counts.replies.toLocaleString()} · ❝ ${x.counts.quotes.toLocaleString()} · ${esc(x.post.createdAt.slice(0, 10))} · <a href="${link}" target="_blank" rel="noopener">view</a></p></li>`;
    }).join("")}</ol></div>` : ""}
    ${s.longest ? `<div class="card"><h3>Longest post</h3><blockquote>${esc(s.longest.text.length > 600 ? s.longest.text.slice(0, 600) + "…" : s.longest.text)}</blockquote></div>` : ""}
    <div class="actions">
      <a class="btn" href="${intent}" target="_blank" rel="noopener">post my wrap-up to bluesky</a>
      <button type="button" id="copyBtn">copy summary</button>
    </div>`;
  report.hidden = false;
  $("copyBtn").addEventListener("click", async () => {
    const b = $("copyBtn");
    try { await navigator.clipboard.writeText(shareText + " https://yearwrap.bisks.net/"); b.textContent = "copied"; }
    catch (_) { b.textContent = "copy failed"; }
  });
  report.scrollIntoView({ behavior: "smooth", block: "start" });
}
