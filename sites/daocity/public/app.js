import { W, H, MAP, BUILDINGS, ELEMENTS, newState, build, demolish, qiAt, summarize, tick, title, terrainAt, multiplier } from "./sim.js";

const KEY = "daocity.v1";
let state = load() || newState();
let tool = "home";
let paused = false;
let hover = null;

const $ = (id) => document.getElementById(id);
const boardEl = $("board");

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.grid) && s.grid.length === W * H) return s;
  } catch {}
  return null;
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };

function renderTools() {
  const el = $("tools");
  el.innerHTML = "";
  for (const [k, b] of Object.entries(BUILDINGS)) {
    el.appendChild(toolBtn(k, b.icon, b.name, b.cost));
  }
  el.appendChild(toolBtn("clear", "🧹", "clear", "½ back"));
}
function toolBtn(k, icon, name, cost) {
  const btn = document.createElement("button");
  btn.dataset.tool = k;
  btn.className = k === tool ? "on" : "";
  btn.innerHTML = `${icon} ${name}<small>${cost}</small>`;
  btn.addEventListener("click", () => {
    tool = k;
    for (const b of $("tools").children) b.classList.toggle("on", b.dataset.tool === tool);
    $("info").textContent = k === "clear" ? "tap a building to clear it." : BUILDINGS[k].note + ` (${ELEMENTS[BUILDINGS[k].element].zh} ${BUILDINGS[k].element})`;
  });
  return btn;
}

function renderBoard() {
  boardEl.innerHTML = "";
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = document.createElement("div");
    const ter = terrainAt(x, y);
    const key = state.grid[y * W + x];
    d.className = "t" + (ter ? " " + ter.kind : "");
    if (ter) d.textContent = ter.kind === "mountain" ? "⛰️" : "🌊";
    if (key) {
      const { qi } = qiAt(state, x, y);
      d.textContent = BUILDINGS[key].icon;
      if (qi > 0) d.classList.add("good");
      else if (qi < 0) d.classList.add("bad");
      d.insertAdjacentHTML("beforeend", `<i>${qi > 0 ? "+" : ""}${qi}</i>`);
    }
    if (hover && hover[0] === x && hover[1] === y) d.classList.add("sel");
    d.addEventListener("click", () => onTile(x, y));
    d.addEventListener("mouseenter", () => { hover = [x, y]; showInfo(x, y); });
    boardEl.appendChild(d);
  }
}

function showInfo(x, y) {
  const ter = terrainAt(x, y);
  const key = state.grid[y * W + x];
  if (ter) { $("info").textContent = ter.kind === "mountain" ? "a mountain (earth). a home with one up to six tiles north gets +1 qi." : "a river (water). a home with water up to six tiles south gets +1 qi."; return; }
  if (!key) { $("info").textContent = "empty ground."; return; }
  const b = BUILDINGS[key];
  const { qi, why } = qiAt(state, x, y);
  const lines = why.map(([v, t]) => `<div class="${v > 0 ? "good" : "bad"}">${v > 0 ? "+" : "−"}1 ${t}</div>`).join("");
  $("info").innerHTML = `<b>${b.icon} ${b.name}</b> — ${ELEMENTS[b.element].zh} ${b.element}, qi ${qi} (×${multiplier(qi).toFixed(1)} output)${lines || "<div>no neighbours yet.</div>"}`;
}

function onTile(x, y) {
  hover = [x, y];
  const err = tool === "clear" ? demolish(state, x, y) : build(state, x, y, tool);
  $("msg").textContent = err || "";
  render();
  showInfo(x, y);
}

function render() {
  const s = summarize(state);
  $("s-coins").textContent = Math.floor(state.coins);
  $("s-income").textContent = (s.income >= 0 ? "+" : "") + s.income.toFixed(1);
  $("s-pop").textContent = s.pop;
  $("s-harmony").textContent = s.harmony + "%";
  $("s-title").textContent = title(s.pop, s.harmony);
  $("s-month").textContent = "month " + state.month;
  const text = `My Dao City is a ${title(s.pop, s.harmony)}: ${s.pop} people at ${s.harmony}% harmony after ${state.month} months. Keep the qi flowing 🏯☯`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + " https://daocity.bisks.net/");
  renderBoard();
  save();
}

$("pause").addEventListener("click", () => {
  paused = !paused;
  $("pause").textContent = paused ? "▶ resume" : "⏸ pause";
});
$("reset").addEventListener("click", () => {
  if (!confirm("abandon this city and start over?")) return;
  state = newState();
  render();
});
setInterval(() => { if (!paused) { tick(state); render(); } }, 2000);

renderTools();
render();
