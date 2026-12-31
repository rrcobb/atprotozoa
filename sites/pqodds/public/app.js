// pqodds: client-only play-money parimutuel board. No server state.
const KEY = "pqodds.v1";
const START = 1000;

// House seed is stakes in chips per outcome; it stands in for the thread's priors.
// eikopf's "4 months" lands in the 3-6 month bucket, so that one starts shortest.
const MARKETS = [
  {
    id: "first-break",
    title: "How long until the first PQ algorithm is retired after a cryptosystem break?",
    who: "the original thread bet: eikopf.com says 4 months",
    outcomes: [
      ["under 3 months", 60],
      ["3 to 6 months (eikopf)", 120],
      ["6 to 12 months", 100],
      ["1 to 2 years", 90],
      ["2 to 5 years", 70],
      ["5+ years or never", 60],
    ],
  },
  {
    id: "which-family",
    title: "Which family takes the first hit?",
    who: "side prop; SIKE and Rainbow already set the precedent",
    outcomes: [
      ["isogenies", 80],
      ["multivariate (UOV, MAYO)", 110],
      ["code-based (HQC, McEliece)", 60],
      ["lattice (ML-KEM, ML-DSA, Falcon)", 70],
      ["hash-based (SLH-DSA)", 20],
      ["implementation bug, not the math", 120],
    ],
  },
];

const load = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || { chips: START, bets: {} }; }
  catch { return { chips: START, bets: {} }; }
};
const save = () => localStorage.setItem(KEY, JSON.stringify(state));
let state = load();

// pool for outcome i = seed + my stakes (the only other bettor in this browser)
function pools(m) {
  const mine = state.bets[m.id] || {};
  return m.outcomes.map(([, seed], i) => seed + (mine[i] || 0));
}

function render() {
  document.getElementById("chips").textContent = state.chips;
  const root = document.getElementById("markets");
  root.textContent = "";
  for (const m of MARKETS) {
    const p = pools(m);
    const total = p.reduce((a, b) => a + b, 0);
    const mine = state.bets[m.id] || {};
    const box = document.createElement("section");
    box.className = "market";
    const h = document.createElement("h2"); h.textContent = m.title;
    const w = document.createElement("div"); w.className = "who"; w.textContent = m.who;
    const msg = document.createElement("div"); msg.className = "msg";
    box.append(h, w);
    m.outcomes.forEach(([label], i) => {
      const row = document.createElement("div"); row.className = "row";
      const name = document.createElement("div");
      name.textContent = label + " ";
      if (mine[i]) {
        const s = document.createElement("span"); s.className = "mine";
        s.textContent = "· you: " + mine[i];
        name.append(s);
      }
      const odds = document.createElement("div"); odds.className = "odds";
      odds.textContent = (total / p[i]).toFixed(2) + "x";
      const form = document.createElement("form");
      const inp = document.createElement("input");
      inp.type = "number"; inp.min = "1"; inp.step = "1"; inp.value = "50";
      inp.setAttribute("aria-label", "chips on " + label);
      const btn = document.createElement("button"); btn.textContent = "bet";
      form.append(inp, " ", btn);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const n = Math.floor(Number(inp.value));
        if (!(n >= 1)) { msg.textContent = "stake at least 1 chip"; return; }
        if (n > state.chips) { msg.textContent = "not enough chips"; return; }
        state.chips -= n;
        const b = (state.bets[m.id] = state.bets[m.id] || {});
        b[i] = (b[i] || 0) + n;
        save(); render();
      });
      const right = document.createElement("div"); right.append(form);
      const bar = document.createElement("div"); bar.className = "bar";
      const fill = document.createElement("i"); fill.style.width = (100 * p[i] / total).toFixed(1) + "%";
      bar.append(fill);
      row.append(name, odds, right, bar);
      box.append(row);
    });
    box.append(msg);
    root.append(box);
  }
  updateShare();
}

function updateShare() {
  const lines = [];
  for (const m of MARKETS) {
    const mine = state.bets[m.id] || {};
    const p = pools(m);
    const total = p.reduce((a, b) => a + b, 0);
    for (const i of Object.keys(mine)) {
      lines.push(`${mine[i]} chips on "${m.outcomes[i][0]}" at ${(total / p[i]).toFixed(2)}x`);
    }
  }
  const text = (lines.length ? "my bets on when the first PQ algo falls:\n" + lines.slice(0, 4).join("\n")
    : "place your bets: when does the first PQ algo fall?") + "\nhttps://pqodds.bisks.net/";
  document.getElementById("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

document.getElementById("reset").addEventListener("click", () => {
  state = { chips: START, bets: {} };
  save(); render();
});

render();
