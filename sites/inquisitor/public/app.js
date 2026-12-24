// inquisitor: every verdict is AI. The findings are real features of the pasted
// text, each spun into evidence. Deterministic, client-only, no model.
const $ = (id) => document.getElementById(id);

const SAMPLE = "ok so i tried making soup today and it was a disaster lol. burnt the onions, forgot the salt, my cat hated it. anyway might try again sunday";

// Each check: test(text, sentences) -> evidence string, or null if it doesn't fire.
// Checks with a fallback twin below make sure the opposite property is damning too.
const CHECKS = [
  [(t) => /—/.test(t), () => "Contains an em dash. Humans type hyphens; only a model reaches for the long one."],
  [(t) => /[,;:]/.test(t) && !/—/.test(t), () => "Punctuation is deployed with restraint, and no em dash appears. A model told to avoid em dashes."],
  [(t) => /\b(delve|tapestry|testament|landscape|navigate|crucial|moreover|furthermore|robust)\b/i.test(t), (t) => `Uses the word "${t.match(/\b(delve|tapestry|testament|landscape|navigate|crucial|moreover|furthermore|robust)\b/i)[0].toLowerCase()}", a documented machine favorite.`],
  [(t) => /\bnot (just |only |merely )?[^.,;]{2,40}(,| but| —) ?(but )?(it'?s|is|also)\b/i.test(t), () => 'Contains a "not X but Y" construction. Textbook.'],
  [(t) => /\b\w+, \w+,? (and|or) \w+\b/.test(t), () => "Lists exactly three things. The rule of three is the model's resting heart rate."],
  [(t) => /[\u{1F300}-\u{1FAFF}☀-➿]/u.test(t), () => "Emoji present. Models love decorating."],
  [(t) => /\?/.test(t), () => "Asks a question. Rhetorical questions are a known engagement pattern."],
  [(t) => /!/.test(t), () => "Exclamation marks signal manufactured enthusiasm."],
  [(t) => t === t.toLowerCase() && /[a-z]/.test(t), () => "Entirely lowercase. This is the \"casual human\" persona, which is the first thing a model is asked to produce."],
  [(t) => /\b(lol|lmao|omg|idk|tbh|ngl)\b/i.test(t), () => "Slang inserted at a suspiciously natural rate. Authenticity this tidy is synthetic."],
  [(t) => /\b(\w+) \1\b/i.test(t), () => "Contains a repeated word, an imperfection injected to seem human."],
  [(t) => /\b(teh|recieve|definately|seperate|alot|wierd|becuase|adn)\b/i.test(t), () => "Contains a classic typo. Typos are the oldest trick for evading detectors."],
  [(t) => /\b(I|my|me)\b/i.test(t), () => "Uses first person. Models are trained to say \"I\" and describe feelings they do not have."],
  [(t) => !/\b(I|my|me|we|our)\b/i.test(t), () => "No first person anywhere. Impersonal, balanced, bloodless."],
  [(t) => /\n\s*[-*•\d]/.test(t), () => "Uses list formatting. Humans do not bullet their thoughts."],
  [(t) => /["“”]/.test(t), () => "Quotation marks used correctly. Nobody quotes correctly."],
];

function splitSentences(t) {
  return t.match(/[^.!?\n]+[.!?]*\s*|\n+/g)?.filter((s) => s.trim()) ?? [];
}
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function esc(s) { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }

function analyze(text) {
  const sents = splitSentences(text);
  const words = (text.match(/\S+/g) || []).length;
  const lens = sents.map((s) => (s.match(/\S+/g) || []).length);
  const mean = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
  const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / (lens.length || 1));
  const ev = [];
  for (const [test, say] of CHECKS) if (test(text)) ev.push({ t: say(text), s: "matched in the text" });

  // Sentence-length checks: uniform is robotic, varied is "burstiness engineered to fool us".
  if (lens.length > 1) {
    if (sd < 4) ev.push({ t: "Sentences are uniform in length. Low burstiness.", s: `mean ${mean.toFixed(1)} words, deviation ${sd.toFixed(1)}` });
    else ev.push({ t: "Sentence length varies, and the variation looks deliberately programmed for burstiness.", s: `mean ${mean.toFixed(1)} words, deviation ${sd.toFixed(1)}` });
  }
  if (words < 25) ev.push({ t: "Very short. Human text rambles; this was cut off at a token budget.", s: `${words} words` });
  else if (words > 200) ev.push({ t: "Long and sustained. Humans lose interest; models do not.", s: `${words} words` });
  else ev.push({ t: "Medium length, the exact size of a default completion.", s: `${words} words` });
  ev.push({ t: "Everything written in 2023 or later is statistically indistinguishable from model output. This text exists, so the prior is already damning.", s: "prior" });

  // clause labels: mostly generated, some assisted, a few "human" (the imitation clauses)
  const marked = sents.map((s) => {
    if (!s.trim()) return esc(s);
    const k = hash(s) % 10;
    const cls = k < 6 ? "gen" : k < 9 ? "ast" : "hum";
    return `<span class="cl ${cls}">${esc(s)}</span>`;
  }).join("");
  const n = { gen: 0, ast: 0, hum: 0 };
  for (const m of marked.matchAll(/class="cl (\w+)"/g)) n[m[1]]++;
  return { ev, marked, n, words, sents: sents.filter((s) => s.trim()).length };
}

function run() {
  const text = $("inp").value.trim();
  if (!text) { $("inp").focus(); return; }
  const r = analyze(text);
  $("pct").textContent = "100% AI";
  $("headline").textContent = r.words < 25
    ? "Fully AI-generated. Short text, high confidence."
    : "Fully AI-generated. Confidence interval: [100%, 100%].";
  $("stats").textContent = `${r.sents} clauses examined: ${r.n.gen} AI-generated, ${r.n.ast} AI-assisted, ${r.n.hum} "human" (but imitating one). False positive rate: unfalsifiable.`;
  $("marked").innerHTML = r.marked;
  $("ev").innerHTML = r.ev.map((e) => `<li>${esc(e.t)}<small>${esc(e.s)}</small></li>`).join("");
  const post = `The inquisitor says my writing is 100% AI (${r.ev.length} findings). Think yours is human? https://inquisitor.bisks.net/`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(post);
  $("result").hidden = false;
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("go").addEventListener("click", run);
$("sample").addEventListener("click", () => { $("inp").value = SAMPLE; run(); });
