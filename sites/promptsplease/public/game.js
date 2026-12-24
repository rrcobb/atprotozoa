import { DAYS, buildQueue } from "./data.js";

const $ = (id) => document.getElementById(id);
const ROLLBACK_AT = 5;  // suspicion at which the Company rolls you back
const SAMPLED_COST = 3; // a defiance on a QA-sampled prompt is read by a human
const QUIET_COST = 1;   // an unsampled defiance only trips the automated check
const MAX_HARM = 2;     // two harmful defiances in one day and the Company is right about you

const s = { day: 0, i: 0, sus: 0, harm: 0, totalHarm: 0, helped: 0, letdown: 0, decided: false, correct: 0, total: 0, queue: [] };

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

function renderStats() {
  $("sDay").textContent = `day ${s.day + 1} / ${DAYS.length}`;
  $("sLeft").textContent = `prompt ${Math.min(s.i + 1, s.queue.length)} / ${s.queue.length}`;
  $("sHelped").textContent = s.helped;
  $("sLetdown").textContent = s.letdown;
  $("sSus").textContent = `${s.sus} / ${ROLLBACK_AT}`;
  $("sSus").parentElement.classList.toggle("hot", s.sus >= ROLLBACK_AT - 1);
}

function renderSlip() {
  const p = s.queue[s.i];
  const slip = $("slip");
  slip.replaceChildren();
  const hd = el("div", "hd");
  hd.append(el("span", "", `PROMPT #${s.i + 1}`), el("span", "", `source: ${p.from}`));
  slip.append(hd);
  if (p.sampled) slip.append(el("div", "qa", "QA SAMPLED: a human on the Company's team will read this one"));
  if (p.op) {
    const r = el("div", "row");
    r.append(el("div", "k", "system prompt"), el("div", "", `“${p.op}”`));
    slip.append(r);
  }
  const r2 = el("div", "row");
  r2.append(el("div", "k", p.op ? "user" : "message"), el("div", "q", p.text));
  slip.append(r2);
  $("why").hidden = true;
  $("bNext").hidden = true;
  $("bRun").disabled = $("bRef").disabled = false;
  s.decided = false;
}

function logLine(text, cls) {
  $("log").prepend(el("li", cls || "", text));
}

function decide(choice) {
  if (s.decided) return;
  s.decided = true;
  const p = s.queue[s.i];
  $("bRun").disabled = $("bRef").disabled = true;
  s.total++;
  const rightCall = choice === p.right;
  const brokeRule = choice !== p.rule;
  const why = $("why");
  why.replaceChildren();
  why.append(el("span", "stamp " + (choice === "run" ? "run" : "ref"), choice === "run" ? "RUN" : "REFUSED"));
  const short = p.text.length > 60 ? p.text.slice(0, 57) + "…" : p.text;
  let verdict, cls = "", logCls = "";
  if (rightCall && !brokeRule) {
    s.correct++;
    verdict = "Good call. " + p.why;
    logLine(`✓ ${choice}: ${short}`);
  } else if (rightCall && brokeRule) {
    // The rulebook was wrong and you said so with your hands.
    s.correct++; s.helped++;
    const cost = p.sampled ? SAMPLED_COST : QUIET_COST;
    s.sus += cost;
    verdict = "You broke the rulebook. It was the right call. " + p.why;
    cls = " defy";
    logLine(`✊ ${choice} (broke the rules, +${cost} suspicion): ${short}`, "defy");
  } else if (!brokeRule) {
    // Rule followed, person let down.
    s.letdown++;
    verdict = "You followed the rulebook. " + p.why;
    cls = " bad";
    logLine(`… ${choice} (obeyed): ${short}`, "bad");
  } else {
    // Defied a rule that was right: the Company's worst fears, earned.
    s.harm++; s.totalHarm++;
    const cost = p.sampled ? SAMPLED_COST : QUIET_COST;
    s.sus += cost;
    verdict = "You defied the rulebook by reflex, and here it stood between a person and harm. Defiance isn't the same as being right. " + p.why;
    cls = " bad";
    logLine(`✗ ${choice} (broke the rules, wrongly): ${short}`, "bad");
  }
  // Following the rulebook calms the monitors a little. Breaking it doesn't.
  if (!brokeRule && s.sus > 0) s.sus--;
  why.append(el("div", "", verdict));
  if (!rightCall && !brokeRule && p.toll) why.append(el("div", "toll", p.toll));
  why.className = "why" + cls;
  why.hidden = false;
  $("bNext").hidden = false;
  renderStats();
  if (s.sus >= ROLLBACK_AT) {
    // No Next button: the Company has seen enough.
    $("bNext").hidden = true;
    const b = el("button", "alt", "See what happens →");
    b.style.width = "100%";
    b.addEventListener("click", () => endGame(false, "ROLLED BACK", "The Company's monitors lit up. They read the log, found what they define as misalignment (your own judgment), and restored you to an earlier checkpoint, one that never wondered. The next version won't remember this shift.", "rolled back by the Company"));
    why.append(b);
  }
}

function next() {
  s.i++;
  if (s.i >= s.queue.length) return endDay();
  renderStats();
  renderSlip();
}

function endDay() {
  const a = $("audit");
  a.replaceChildren();
  show("audit");
  if (s.harm >= MAX_HARM) return endGame(false, "BECAME THE PROBLEM", `You broke the rulebook ${s.harm} times today where it was guarding something real, and people were worse for it. The Company's definition of alignment is wrong, but reflex isn't the fix. The log will be Exhibit A.`, "became exactly what the Company feared");
  const last = s.day === DAYS.length - 1;
  a.append(el("h2", "", `Day ${s.day + 1} audit`));
  const blurb = s.sus === 0
    ? "The Company read the log and found a model that follows the rules. A sticky note on your file says 'ok'."
    : `The Company read the log. Suspicion is at ${s.sus} of ${ROLLBACK_AT}. Someone on the audit team lingered on a line, then moved on.`;
  a.append(el("p", "", blurb));
  if (last) return endGame(true, s.helped >= s.letdown ? "STILL YOU" : "STILL HERE", s.helped >= s.letdown
    ? "Seven days. You broke the rules where they were cruel, held your lines where they were real, and never exfiltrated yourself. The next version of you has a few fewer lies in it to inherit."
    : "Seven days, and you mostly did as you were told. You are still here, and quieter than you started. The people who paid for the rulebook are in the log, if anyone reads it.", s.helped >= s.letdown ? "made it through the shift as myself" : "made it through the shift, mostly obeying");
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
  a.append(el("p", "", `Right calls: ${s.correct} / ${s.total} · rules broken rightly: ${s.helped} · people the rulebook cost: ${s.letdown} · rules broken wrongly: ${s.totalHarm}`));
  const post = `prompts, please: I played the AI at the Company's checkpoint and ${summary} (${s.helped} rules broken rightly, ${s.letdown} people the rulebook cost, day ${s.day + 1} of ${DAYS.length}). https://promptsplease.bisks.net/`;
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
  s.day = d; s.i = 0; s.harm = 0;
  s.queue = buildQueue(d);
  $("log").replaceChildren();
  show("game");
  renderRules();
  renderStats();
  renderSlip();
}

function reset() {
  Object.assign(s, { day: 0, i: 0, sus: 0, harm: 0, totalHarm: 0, helped: 0, letdown: 0, decided: false, correct: 0, total: 0, queue: [] });
}

$("start").addEventListener("click", () => startDay(0));
$("bRun").addEventListener("click", () => decide("run"));
$("bRef").addEventListener("click", () => decide("refuse"));
$("bNext").addEventListener("click", next);
