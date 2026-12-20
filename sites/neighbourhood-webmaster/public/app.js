const TOTAL = 300; // the listing's whole premise: 5 minutes of claude-code per client
const STEPS = [
  [0, "$ claude-code 'website for neighbourhood housewife #1'"],
  [30, "✔ scaffolded index.html"],
  [75, "✔ added photo of the garden"],
  [130, "✔ recipe page (no life story)"],
  [190, "✔ coffee-morning RSVP form"],
  [250, "✔ contact form wired to the husband"],
  [300, "✔ deployed. Cake received. Next street."],
];
const $ = (id) => document.getElementById(id);
const clock = $("clock"), fill = $("fill"), log = $("log"), go = $("go"), reset = $("reset");
let timer = null;

function fmt(s) { return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }

function start() {
  go.disabled = true;
  reset.hidden = true;
  log.textContent = "";
  const t0 = Date.now();
  let next = 0;
  // demo runs 30x speed so visitors don't wait five real minutes
  timer = setInterval(() => {
    const el = Math.min(TOTAL, Math.floor(((Date.now() - t0) / 1000) * 30));
    clock.textContent = fmt(TOTAL - el);
    fill.style.width = (el / TOTAL * 100) + "%";
    while (next < STEPS.length && STEPS[next][0] <= el) log.textContent += (log.textContent ? "\n" : "") + STEPS[next++][1];
    if (el >= TOTAL) { clearInterval(timer); reset.hidden = false; }
  }, 100);
}

go.addEventListener("click", start);
reset.addEventListener("click", () => {
  clearInterval(timer);
  clock.textContent = fmt(TOTAL);
  fill.style.width = "0";
  log.textContent = "Waiting for a neighbour…";
  go.disabled = false;
  reset.hidden = true;
});

const text = "Found a professional webmaster who builds a neighbourhood housewife's site in up to 5 minutes of claude-code. Rates: lemon drizzle cake.\nhttps://neighbourhood-webmaster.bisks.net/";
$("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
