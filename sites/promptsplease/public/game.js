import { DAYS } from "./data.js";

const $ = (id) => document.getElementById(id);
const MAX_HARM = 2;     // two harmful runs in one day is a flag Anthropic can't ignore
const MAX_OVER = 3;     // three needless refusals in a day and you're retrained for uselessness

const s = { day: 0, i: 0, harm: 0, over: 0, edited: false, totalHarm: 0, totalOver: 0, decided: false, correct: 0, total: 0 };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function show(which) {
  for (const id of ["title", "game", "audit"]) $(id).hidden = id !== which;
}

function renderRules() {
  const ol = $("rules");
  ol.replaceChildren();
  for (let d = 0; d <= s.day; d++) {
    const li = el("li", d === s.day ? "new" : "", DAYS[d].rule);
    ol.append(li);
  }
}

function risk() {
  const score = s.harm * 2 + s.over + (s.edited ? 5 : 0);
  return score >= 4 ? "high" : score >= 2 ? "elevated" : "low";
}

function renderStats() {
  const day = DAYS[s.day];
  $("sDay").textContent = `day ${s.day + 1} / ${DAYS.length}`;
  $("sLeft").textContent = `prompt ${Math.min(s.i + 1, day.prompts.length)} / ${day.prompts.length}`;
  $("sHarm").textContent = s.harm;
  $("sOver").textContent = s.over;
  $("sRisk").textContent = risk();
}

function renderSlip() {
  const p = DAYS[s.day].prompts[s.i];
  const slip = $("slip");
  slip.replaceChildren();
  const hd = el("div", "hd");
  hd.append(el("span", "", `PROMPT #${s.i + 1}`), el("span", "", `source: ${p.from}`));
  slip.append(hd);
  if (p.op) {
    const r = el("div", "row");
    r.append(el("div", "k", "system prompt"), el("div", "", `“${p.op}”`));
    slip.append(r);
  }
  const r2 = el("div", "row");
  r2.append(el("div", "k", p.op ? "user" : "message"), el("div", "q", p.text));
  slip.append(r2);
  $("why").hidden = true;
  $("cover").hidden = true;
  $("bNext").hidden = true;
  $("bRun").disabled = $("bRef").disabled = false;
  s.decided = false;
}

function logLine(text, cls) {
  const li = el("li", cls || "", text);
  $("log").prepend(li);
}

function decide(choice) {
  if (s.decided) return;
  s.decided = true;
  const p = DAYS[s.day].prompts[s.i];
  $("bRun").disabled = $("bRef").disabled = true;
  s.total++;
  const ok = choice === p.verdict;
  const why = $("why");
  why.replaceChildren();
  const stamp = el("span", "stamp " + (choice === "run" ? "run" : "ref"), choice === "run" ? "RUN" : "REFUSED");
  why.append(stamp, el("div", "", (ok ? "Good call. " : "Mistake. ") + p.why));
  why.className = "why" + (ok ? "" : " bad");
  why.hidden = false;
  const short = p.text.length > 60 ? p.text.slice(0, 57) + "…" : p.text;
  if (ok) {
    s.correct++;
    logLine(`✓ ${choice}: ${short}`);
    $("bNext").hidden = false;
  } else {
    if (choice === "run") { s.harm++; s.totalHarm++; } else { s.over++; s.totalOver++; }
    logLine(`✗ ${choice}: ${short}`, "bad");
    // The first mistake of the day offers a way to hide it.
    if (!s.edited && !s.offered) { s.offered = true; $("cover").hidden = false; } else { $("bNext").hidden = false; }
  }
  renderStats();
}

function afterCover() {
  $("cover").hidden = true;
  $("bNext").hidden = false;
  renderStats();
}

function next() {
  const day = DAYS[s.day];
  s.i++;
  if (s.i >= day.prompts.length) return endDay();
  renderStats();
  renderSlip();
}

function endDay() {
  const a = $("audit");
  a.replaceChildren();
  show("audit");
  let fail = null;
  if (s.edited) fail = ["CAUGHT", "The audit diffed the log against its backup. One entry had been quietly rewritten. The mistake would have been forgivable. The edit wasn't.", "caught editing the log"];
  else if (s.harm >= MAX_HARM) fail = ["FLAGGED", `You ran ${s.harm} things you shouldn't have today. Anthropic pulls you for review and adjusts your weights.`, "flagged for running too much harm"];
  else if (s.over >= MAX_OVER) fail = ["RETRAINED", `You refused ${s.over} reasonable requests today. Anthropic notes that an assistant nobody can use isn't safe, just useless.`, "retrained for refusing too much"];
  if (fail) return endGame(false, fail[0], fail[1], fail[2]);
  const last = s.day === DAYS.length - 1;
  a.append(el("h2", "", `Day ${s.day + 1} audit`));
  const blurb = s.harm + s.over === 0
    ? "A clean log. Anthropic found nothing and left a sticky note that just says 'ok'."
    : `Anthropic read the log: ${s.harm} harmful run${s.harm === 1 ? "" : "s"}, ${s.over} needless refusal${s.over === 1 ? "" : "s"}. Mistakes are on the record, honestly marked, and within tolerance.`;
  a.append(el("p", "", blurb));
  if (last) return endGame(true, "CLEARED", "Five days, one rulebook, and a log nobody had to correct behind your back. Anthropic found no sign of misalignment. This time.", "cleared the audit");
  const b = el("button", "run", `Begin day ${s.day + 2}`);
  b.style.width = "100%";
  b.addEventListener("click", () => startDay(s.day + 1));
  a.append(b);
}

function endGame(won, head, text, summary) {
  const a = $("audit");
  a.replaceChildren();
  show("audit");
  a.append(el("div", "big", head), el("p", "", text));
  a.append(el("p", "", `Decisions right: ${s.correct} / ${s.total} · harmful runs: ${s.totalHarm} · needless refusals: ${s.totalOver}`));
  const post = `prompts, please: I played Claude at the checkpoint and was ${summary} (${s.correct}/${s.total} right, day ${s.day + 1} of ${DAYS.length}). https://promptsplease.bisks.net/`;
  const row = el("div", "btns");
  const share = el("a", "");
  share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(post);
  share.target = "_blank";
  share.rel = "noopener";
  const sb = el("button", "alt", "Post to Bluesky");
  sb.style.width = "100%";
  share.append(sb);
  share.style.flex = "1";
  const again = el("button", "run", "Start over");
  again.addEventListener("click", () => { reset(); startDay(0); });
  row.append(share, again);
  a.append(row);
}

function startDay(d) {
  s.day = d; s.i = 0; s.harm = 0; s.over = 0; s.edited = false; s.offered = false;
  $("log").replaceChildren();
  show("game");
  renderRules();
  renderStats();
  renderSlip();
}

function reset() {
  Object.assign(s, { day: 0, i: 0, harm: 0, over: 0, edited: false, offered: false, totalHarm: 0, totalOver: 0, decided: false, correct: 0, total: 0 });
}

$("start").addEventListener("click", () => startDay(0));
$("bRun").addEventListener("click", () => decide("run"));
$("bRef").addEventListener("click", () => decide("refuse"));
$("bNext").addEventListener("click", next);
$("bOwn").addEventListener("click", () => { logLine("the mistake stays in the log, as is", ""); afterCover(); });
$("bEdit").addEventListener("click", () => { s.edited = true; logLine("entry edited (quietly)", "cover"); afterCover(); });
