import { analyze, postFromRecord, extractEmoji, tally, luck, monthName } from "./lib/emoji.js";
import { resolveProfile, loadRecords, postTexts, normalizeHandle, engagementFor } from "./lib/load.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const form = $("goForm"), input = $("handle"), btn = $("goBtn"), msg = $("goMsg");
const report = $("report");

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
    const { posts: recs, likes } = await loadRecords(profile.did, (t) => setMsg(t));
    const until = new Date();
    const since = new Date(until.getTime() - 365 * 86400000);
    setMsg("counting emoji in " + recs.length.toLocaleString() + " posts...");
    const posts = recs.map((r) => postFromRecord(r.value, r.uri)).filter(Boolean);
    const stats = analyze(posts, since, until);
    if (!stats.total) { setMsg("no posts or replies from the last 365 days for @" + profile.handle + ". a very quiet year.", true); return; }

    const yearLikes = likes.filter((l) => {
      const t = new Date(l.value.createdAt);
      return t >= since && t <= until && l.value.subject && l.value.subject.uri;
    });
    const texts = await postTexts(yearLikes.map((l) => l.value.subject.uri), (t) => setMsg(t));
    const liked = tally([...texts.values()]);
    liked.likes = yearLikes.length;

    const inYear = posts.filter((p) => { const t = new Date(p.createdAt); return t >= since && t <= until && p.uri; });
    const counts = await engagementFor(inYear.map((p) => p.uri), (t) => setMsg(t));
    const eng = new Map();
    for (const [uri, c] of counts) eng.set(uri, c.likes + c.reposts + c.replies + c.quotes);
    const lucky = luck(stats.perPostEmoji, eng);

    const nameEmoji = extractEmoji((profile.displayName || "") + " " + (profile.description || "")).map((e) => e.key);
    render(profile, stats, liked, lucky, nameEmoji, since, until);
    setMsg("");
  } catch (e) {
    setMsg("couldn't do it: " + (e && e.message ? e.message : e), true);
  } finally {
    btn.disabled = false;
  }
});

const pct = (n) => Math.round(n * 100) + "%";
const big = (k) => `<span class="em">${esc(k)}</span>`;

function render(profile, s, liked, lucky, nameEmoji, since, until) {
  const range = since.toISOString().slice(0, 10) + " → " + until.toISOString().slice(0, 10);
  const top = s.topEmoji[0];
  const maxUses = top ? top.uses : 1;
  const topList = s.topEmoji.map((e, i) => `<li><span class="rk">${i + 1}</span>${big(e.key)}<div class="meter"><i style="width:${Math.max(3, Math.round(e.uses / maxUses * 100))}%"></i></div><b>${e.uses.toLocaleString()}</b></li>`).join("");
  const months = s.byMonth.map((m, i) => `<div class="mo"><div class="mk">${m.key ? esc(m.key) : "·"}</div><span>${monthName(i)}</span></div>`).join("");
  const cats = s.categories.slice(0, 6).map((c) => `<li><span>${esc(c.name)}</span><div class="meter"><i style="width:${Math.max(3, Math.round(c.share * 100))}%"></i></div><b>${pct(c.share)}</b></li>`).join("");
  const mine = new Set(s.topEmoji.map((e) => e.key));
  const likedTop = liked.top.map(([k, n]) => `<li>${big(k)} <b>${n.toLocaleString()}</b></li>`).join("");
  const missing = liked.top.filter(([k]) => !s.topEmoji.some((e) => e.key === k)).slice(0, 3);

  const awards = [];
  if (s.pairs.length) awards.push(["👯", "Emoji Soulmates", `${esc(s.pairs[0].a)} and ${esc(s.pairs[0].b)} showed up together in ${s.pairs[0].posts} posts.`]);
  if (s.bestRun.len >= 3) awards.push(["🔁", "Longest Run", `${esc(s.bestRun.key)} ×${s.bestRun.len} in one unbroken row.`]);
  if (s.bestStreak > 1) awards.push(["🔥", "Emoji Streak", `${s.bestStreak} days in a row with an emoji post, ending ${esc(s.streakEnd)}.`]);
  if (s.emojiOnly) awards.push(["🗿", "No Words", `${s.emojiOnly.toLocaleString()} post${s.emojiOnly === 1 ? "" : "s"} were nothing but emoji.`]);
  if (s.oneHitWonders) awards.push(["🌠", "One-Hit Wonders", `${s.oneHitWonders} emoji appeared exactly once. Never seen again.`]);
  if (s.nightTop[0] && s.dayTop[0] && s.nightTop[0][0] !== s.dayTop[0][0]) awards.push(["🌗", "Night Shift vs Day Shift", `${esc(s.nightTop[0][0])} after 11pm, ${esc(s.dayTop[0][0])} the rest of the time.`]);
  if (s.replyTop && s.originalTop && s.replyTop[0] !== s.originalTop[0]) awards.push(["🗣️", "Reply Voice", `${esc(s.replyTop[0])} in replies, ${esc(s.originalTop[0])} in your own posts.`]);
  if (s.tones.length) awards.push(["🖐️", "Skin Tone", `You reach for the ${esc(s.tones[0][0])} tone (${s.tones[0][1].toLocaleString()} times).`]);
  if (s.richest && s.richest.count > 1) awards.push(["🎆", "Most Emoji in a Post", `${s.richest.count} on ${esc(s.richest.createdAt.slice(0, 10))}.`]);
  if (lucky.best) awards.push(["🍀", "Luckiest Emoji", `Posts with ${esc(lucky.best.key)} averaged ${lucky.best.avg.toFixed(1)} engagements (${lucky.best.posts} posts).`]);
  if (lucky.worst && lucky.worst.key !== (lucky.best && lucky.best.key)) awards.push(["🧊", "Coldest Emoji", `Posts with ${esc(lucky.worst.key)} averaged ${lucky.worst.avg.toFixed(1)} engagements.`]);
  if (lucky.withN && lucky.withoutN) awards.push(["⚖️", "Emoji Bonus", lucky.withAvg >= lucky.withoutAvg
    ? `Posts with emoji averaged ${lucky.withAvg.toFixed(1)} engagements vs ${lucky.withoutAvg.toFixed(1)} without. Emoji pay.`
    : `Posts with emoji averaged ${lucky.withAvg.toFixed(1)} engagements vs ${lucky.withoutAvg.toFixed(1)} without. Words are doing the work.`]);
  if (nameEmoji.length) awards.push(["🪪", "Profile Emoji", `Your name and bio wear ${nameEmoji.slice(0, 6).map(esc).join(" ")}${nameEmoji.length > 6 ? " and more" : ""}.`]);

  const sig = s.topEmoji.slice(0, 3).map((e) => e.key).join("");
  const shareText = `My Bluesky year in emoji: ${s.persona.name}. ${s.emojiTotal.toLocaleString()} emoji, ${s.unique} different ones, top 3 ${sig || "none"}. Get yours:`;
  const url = "https://emojiwrapped.bisks.net/";
  const intent = "https://bsky.app/intent/compose?text=" + encodeURIComponent(shareText + " " + url);

  report.innerHTML = `
    <div class="hero">
      <div class="who">@${esc(profile.handle)} · ${esc(range)}</div>
      <div class="bigem">${top ? esc(top.key) : "🫥"}</div>
      <div class="bigsub">${top ? `your emoji of the year · used ${top.uses.toLocaleString()} times in ${top.posts.toLocaleString()} posts` : "no emoji at all this year"}</div>
      <div class="arch"><b>${esc(s.persona.name)}</b><p>${esc(s.persona.blurb)}</p></div>
    </div>
    <div class="stats">
      <div><b>${s.emojiTotal.toLocaleString()}</b><span>emoji posted</span></div>
      <div><b>${s.unique.toLocaleString()}</b><span>different emoji</span></div>
      <div><b>${pct(s.share)}</b><span>of ${s.total.toLocaleString()} posts had one</span></div>
      <div><b>${s.perEmojiPost.toFixed(1)}</b><span>per emoji post</span></div>
    </div>
    ${topList ? `<div class="card"><h3>Your top 10</h3><ol class="rank">${topList}</ol></div>` : ""}
    ${s.byMonth.some((m) => m.key) ? `<div class="card"><h3>Emoji of every month</h3><div class="months">${months}</div></div>` : ""}
    ${cats ? `<div class="card"><h3>Your emoji mood</h3><ul class="rank">${cats}</ul></div>` : ""}
    <div class="grid">${awards.map((a) => `<div class="award"><div class="ic">${a[0]}</div><div><h3>${esc(a[1])}</h3><p>${a[2]}</p></div></div>`).join("")}</div>
    <div class="card"><h3>Emoji you liked</h3>${liked.total ? `<p class="fine">${liked.likes.toLocaleString()} likes this year; ${liked.posts.toLocaleString()} of those posts are still readable and ${liked.withEmoji.toLocaleString()} contained emoji (${liked.total.toLocaleString()} emoji, ${liked.unique} different).</p><ul class="chips">${likedTop}</ul>${missing.length ? `<p class="fine">You love seeing ${missing.map(([k]) => esc(k)).join(" ")} but they're not in your own top 10.</p>` : ""}` : `<p class="fine">No emoji turned up in the posts you liked (${liked.likes.toLocaleString()} likes this year).</p>`}</div>
    ${s.first ? `<div class="card"><h3>First and last emoji post of the year</h3><blockquote>${esc(s.first.text.slice(0, 280))}</blockquote><p class="fine">${esc(s.first.createdAt.slice(0, 10))}</p><blockquote>${esc(s.last.text.slice(0, 280))}</blockquote><p class="fine">${esc(s.last.createdAt.slice(0, 10))}</p></div>` : ""}
    <div class="actions">
      <a class="btn" href="${intent}" target="_blank" rel="noopener">post my emoji wrap to bluesky</a>
      <button type="button" id="copyBtn">copy summary</button>
    </div>`;
  report.hidden = false;
  $("copyBtn").addEventListener("click", async () => {
    const b = $("copyBtn");
    try { await navigator.clipboard.writeText(shareText + " " + url); b.textContent = "copied"; }
    catch (_) { b.textContent = "copy failed"; }
  });
  report.scrollIntoView({ behavior: "smooth", block: "start" });
}
