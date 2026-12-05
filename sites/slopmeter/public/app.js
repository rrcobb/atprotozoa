// Each answer is 0 (slop-leaning) .. 2 (curated). Every question weighs the same.
const QUESTIONS = [
  { id: "time", q: "How long did it take, start to shipped?", a: ["An afternoon or less", "A few days", "Weeks or more, with breaks to rethink"], fix: "Let it sit and come back with fresh eyes before shipping." },
  { id: "iter", q: "How many rounds of steering did the output go through?", a: ["Took the first output", "A handful of corrections", "Many rounds: cut, redirected, rewrote parts"], fix: "Treat the first output as a draft and push back on it." },
  { id: "read", q: "Has a human read the code (or text, or design) end to end?", a: ["No", "Skimmed the important parts", "Yes, and can explain it"], fix: "Read all of it once. If you can't explain a part, rewrite it until you can." },
  { id: "test", q: "Does it have tests or a repeatable check?", a: ["None", "Tried it by hand a few times", "Automated tests or a real checklist"], fix: "Add even a tiny smoke test for the one thing it exists to do." },
  { id: "edge", q: "What happens on bad input, errors, or an empty state?", a: ["Never tried", "Some cases handled", "Deliberately designed and tried"], fix: "Feed it garbage and an empty list; fix what breaks." },
  { id: "intent", q: "Is there a clear reason it exists and a person it's for?", a: ["It was fun to generate", "A vague use case", "A specific problem and audience"], fix: "Write one sentence: who is this for and what do they do with it?" },
  { id: "taste", q: "Do the design choices look chosen?", a: ["Default look, stock copy", "Some tweaks", "Distinct, consistent decisions throughout"], fix: "Change three defaults on purpose: copy, spacing, one visual idea." },
  { id: "own", q: "Does the author understand the tradeoffs and limits?", a: ["Not sure what they are", "Knows a few", "Documented them"], fix: "List what it doesn't do and why." },
  { id: "maint", q: "Is anyone maintaining it (fixing bugs, answering issues)?", a: ["Posted and left", "Fixes things if pressed", "Active upkeep"], fix: "Say who fixes it when it breaks, even if the answer is 'nobody'." },
  { id: "honest", q: "Is it honest about how it was made?", a: ["Hidden or misleading", "Not mentioned", "Open about the process and the tools"], fix: "Say how you used AI. People trust a clear account more than silence." },
  { id: "unique", q: "Is there something in it a prompt alone wouldn't have produced?", a: ["Nothing; anyone could regenerate it", "A bit of personal flavor", "Real knowledge, taste or data of the author's"], fix: "Put something in it that only you could: data, a quirk, a decision." },
  { id: "polish", q: "Do the small things work (links, mobile, loading, wording)?", a: ["Visibly rough", "Mostly fine", "Polished through the edges"], fix: "Click every link and open it on a phone." },
];

const VERDICTS = [
  [0.25, "Pure slop", "A one-shot with little shaping. It may still run, but nobody has made decisions about it yet."],
  [0.5, "Mostly slop, some promise", "There's a seed here that hasn't been worked. A few rounds of steering would change a lot."],
  [0.75, "Assisted, and getting there", "A human is clearly in the loop. The gaps below are what separate this from polished work."],
  [1.01, "Thoughtfully made", "Filtered, steered, tested and owned. How much AI was in the mix hardly matters at this point."],
];

const form = document.getElementById("form");
QUESTIONS.forEach((item, i) => {
  const box = document.createElement("div");
  box.className = "q";
  const p = document.createElement("p");
  p.textContent = `${i + 1}. ${item.q}`;
  box.appendChild(p);
  item.a.forEach((text, v) => {
    const l = document.createElement("label");
    const r = document.createElement("input");
    r.type = "radio"; r.name = item.id; r.value = v;
    const s = document.createElement("span");
    s.textContent = text;
    l.append(r, s);
    box.appendChild(l);
  });
  form.appendChild(box);
});

const result = document.getElementById("result");

document.getElementById("go").addEventListener("click", () => {
  const answers = QUESTIONS.map((it) => {
    const c = form.querySelector(`input[name="${it.id}"]:checked`);
    return c ? Number(c.value) : null;
  });
  const missing = answers.findIndex((a) => a === null);
  if (missing >= 0) {
    const el = form.children[missing];
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.style.borderColor = "#d9534f";
    setTimeout(() => (el.style.borderColor = ""), 1500);
    return;
  }
  const score = answers.reduce((s, a) => s + a, 0) / (QUESTIONS.length * 2);
  const [, title, blurb] = VERDICTS.find(([max]) => score < max);
  const pct = Math.round(score * 100);
  document.getElementById("verdict").textContent = `${title} (${pct}/100)`;
  document.getElementById("blurb").textContent = blurb;
  document.getElementById("pin").style.left = `${pct}%`;

  const fixes = QUESTIONS.filter((_, i) => answers[i] === 0).map((it) => it.fix);
  const box = document.getElementById("fixes");
  box.textContent = "";
  if (fixes.length) {
    const h = document.createElement("p");
    h.textContent = "Cheapest ways to move the needle:";
    const ul = document.createElement("ul");
    fixes.slice(0, 4).forEach((f) => {
      const li = document.createElement("li");
      li.textContent = f;
      ul.appendChild(li);
    });
    box.append(h, ul);
  }
  const text = `I put a project through slopmeter: ${pct}/100, "${title}". The scale measures process, not whether AI was involved.\nhttps://slopmeter.bisks.net/`;
  document.getElementById("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
  result.hidden = false;
  result.scrollIntoView({ behavior: "smooth" });
});

document.getElementById("reset").addEventListener("click", () => {
  form.querySelectorAll("input").forEach((i) => (i.checked = false));
  result.hidden = true;
  window.scrollTo({ top: 0, behavior: "smooth" });
});
