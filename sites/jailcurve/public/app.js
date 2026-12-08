import { simulate, scale, marginal, SAMPLE } from "./model.js";

const DEFAULTS = {
  pop: 100000, meanRate: 0.5, spread: 1.4, accuracy: 0.45, years: 2,
  costPerYear: 45000, replacement: 0.2, harm: 8000,
};
const KNOBS = [
  ["pop", "people in the screened group", 1000, 1000000, 1000, v => v.toLocaleString(), "everyone meeting criterion x"],
  ["meanRate", "average offenses / person / year", 0.05, 3, 0.05, v => v.toFixed(2), "across the whole group, including unreported ones you want counted"],
  ["spread", "concentration of offending", 0.2, 2.5, 0.05, v => v.toFixed(2), "higher = a small core does most of it"],
  ["accuracy", "risk tool accuracy", 0, 0.95, 0.01, v => v.toFixed(2), "correlation of score with true rate. 0 = coin flip"],
  ["years", "years jailed", 0.25, 10, 0.25, v => v + " y", "the window for crimes prevented"],
  ["costPerYear", "cost per person-year", 10000, 150000, 1000, v => "$" + v.toLocaleString(), "jail/prison operating cost"],
  ["replacement", "replacement rate", 0, 0.9, 0.05, v => Math.round(v * 100) + "%", "share of prevented crimes someone else commits instead (e.g. markets)"],
  ["harm", "harm per crime", 0, 100000, 500, v => "$" + v.toLocaleString(), "social cost of an average offense, for the net line"],
];

const $ = id => document.getElementById(id);
let state = { ...DEFAULTS };
let curve = null, simKey = "";
let frac = 10;

const fmt = n => !isFinite(n) ? "∞" : n >= 1e9 ? "$" + (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? "$" + (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? "$" + (n / 1e3).toFixed(0) + "k" : "$" + Math.round(n);
const num = n => Math.round(n).toLocaleString();

function buildKnobs() {
  const box = $("knobs");
  box.innerHTML = "";
  for (const [k, label, min, max, step, f, hint] of KNOBS) {
    const wrap = document.createElement("label");
    const v = document.createElement("span"); v.className = "v";
    const inp = document.createElement("input");
    inp.type = "range"; inp.min = min; inp.max = max; inp.step = step; inp.value = state[k]; inp.id = "k-" + k;
    v.textContent = f(state[k]);
    inp.addEventListener("input", () => { state[k] = +inp.value; v.textContent = f(state[k]); render(); });
    const h = document.createElement("span"); h.className = "h"; h.textContent = hint;
    wrap.append(label, v, inp, h);
    box.append(wrap);
  }
}

function render() {
  const key = [state.meanRate, state.spread, state.accuracy, state.years, state.costPerYear, state.replacement].join("|");
  if (key !== simKey) { curve = simulate(state); simKey = key; }
  const i = Math.round(frac / 100 * SAMPLE);
  const row = scale(curve[i], state.pop);
  const net = row.crimes * state.harm - row.cost;
  const marg = marginal(curve, i, state);

  $("fracOut").textContent = frac + "%";
  $("sentence").innerHTML = frac === 0 ? "Jail no one and nothing changes." :
    `Jail the riskiest <b>${frac}%</b> and you jail <b>${num(row.jailed)}</b> additional people for ${state.years} y at a cost of <b>${fmt(row.cost)}</b>, preventing about <b>${num(row.crimes)}</b> crimes. About <b>${Math.round(row.wrongShare * 100)}%</b> of them would not have offended in that window.`;

  const cards = [
    [num(row.jailed), "people jailed"],
    [fmt(row.cost), "total cost"],
    [num(row.crimes), "crimes prevented"],
    [row.crimes > 0 ? fmt(row.costPerCrime) : "—", "average $ per crime prevented"],
    [frac === 0 ? "—" : fmt(marg), "$ per crime prevented at the margin"],
    [frac === 0 ? "—" : Math.round(row.wrongShare * 100) + "%", "false-imprisonment share"],
    [fmt(net), "net of harm avoided (harm − cost)"],
  ];
  $("cards").innerHTML = cards.map(([n, l]) => `<div class="card"><div class="n">${n}</div><div class="l">${l}</div></div>`).join("");

  drawChart(i);
  const text = `jailcurve: jail the riskiest ${frac}% → ${num(row.jailed)} people, ${fmt(row.cost)}, ~${num(row.crimes)} crimes prevented, ~${Math.round(row.wrongShare * 100)}% wouldn't have offended. toy model, tune it yourself:`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + " https://jailcurve.bisks.net/");
}

// Chart: x = share jailed. Blue = share of all crimes (by this group) prevented; red = false-imprisonment share.
function drawChart(idx) {
  const W = 800, H = 340, L = 50, R = 20, T = 20, B = 40;
  const px = f => L + f * (W - L - R), py = v => T + (1 - v) * (H - T - B);
  const total = curve[SAMPLE].crimes || 1;
  const step = 100;
  let prev = "", wrong = "", s = "";
  for (let i = step; i <= SAMPLE; i += step) {
    const x = px(i / SAMPLE).toFixed(1);
    prev += `${prev ? "L" : "M"}${x},${py(curve[i].crimes / total).toFixed(1)}`;
    wrong += `${wrong ? "L" : "M"}${x},${py(curve[i].wrongShare).toFixed(1)}`;
  }
  for (let t = 0; t <= 4; t++) {
    const v = t / 4;
    s += `<line x1="${L}" x2="${W - R}" y1="${py(v)}" y2="${py(v)}" stroke="#eee"/><text x="${L - 6}" y="${py(v) + 4}" text-anchor="end" font-size="11" fill="#6b675e">${v * 100}%</text>`;
    s += `<text x="${px(v)}" y="${H - T + 10}" text-anchor="middle" font-size="11" fill="#6b675e">${v * 100}%</text>`;
  }
  s += `<path d="${prev}" fill="none" stroke="#1f5fb3" stroke-width="2.5"/><path d="${wrong}" fill="none" stroke="#b3361f" stroke-width="2.5"/>`;
  const x = px(idx / SAMPLE);
  s += `<line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="#1c1b19" stroke-dasharray="4 3"/>`;
  s += `<text x="${W - R - 4}" y="${py(curve[SAMPLE].crimes / total) + 16}" text-anchor="end" font-size="12" fill="#1f5fb3">share of this group's crimes prevented</text>`;
  s += `<text x="${W - R - 4}" y="${py(curve[SAMPLE].wrongShare) - 6}" text-anchor="end" font-size="12" fill="#b3361f">share jailed who wouldn't have offended</text>`;
  s += `<text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="#6b675e">share of the group jailed, riskiest first</text>`;
  $("chart").innerHTML = s;
}

$("frac").addEventListener("input", e => { frac = +e.target.value; render(); });
$("reset").addEventListener("click", () => { state = { ...DEFAULTS }; buildKnobs(); render(); });
buildKnobs();
render();
