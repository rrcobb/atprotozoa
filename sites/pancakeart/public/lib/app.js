import { Griddle, N, cookRate, cookColor } from "./sim.js";
import { TEMPLATES, DISC, plan, rasterize } from "./templates.js";
import { judge } from "./judge.js";

const $ = (id) => document.getElementById(id);
const SIZE = 720; // backing-store pixels of the main canvas
const SITE = "https://pancakeart.bisks.net/";

// Squeeze-bottle tips: radius in grid cells. The flow rate scales with r^2 so a
// wider tip lays a proportionally fatter line at the same hand speed.
const TIPS = { fine: 0.8, medium: 1.1, wide: 1.6 };
const BOTTLE_FLOW = 12; // volume per second per cell^2 of tip area
const LADLE = { r: 9, flow: 1500 };
const WARPS = [1, 2, 4, 8, 16];

const g = new Griddle();
const state = {
  tpl: "smiley",
  tool: "bottle",
  tip: "medium",
  warp: 4,
  peek: false,
  guide: true,
  plated: false,
  busy: false, // flip animation in flight
  result: null,
  target: null,
};

const canvas = $("stage");
const ctx = canvas.getContext("2d");
canvas.width = canvas.height = SIZE;
const buf = document.createElement("canvas");
buf.width = buf.height = N;
const bctx = buf.getContext("2d");
const img = bctx.createImageData(N, N);

// ---------- rendering ----------

const rgb = [0, 0, 0];
const rgb2 = [0, 0, 0];
const mix = (a, b, f) => a + (b - a) * f;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (i) => { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// What is under the batter: dark steel griddle, or the serving plate.
function surface(x, y, out) {
  const dx = (x + 0.5) / N - 0.5, dy = (y + 0.5) / N - 0.5;
  const d = Math.hypot(dx, dy);
  if (state.plated) {
    const rim = smooth(0.46, 0.5, d);
    const v = 238 - rim * 40 - d * 20;
    out[0] = v; out[1] = v - 3; out[2] = v - 10;
    if (d > 0.5) { out[0] = 28; out[1] = 24; out[2] = 22; }
    return out;
  }
  const heat = Math.max(0, Math.min(1, (g.temp - 140) / 90));
  const v = 52 - d * 26;
  const grid = (x % 20 === 0 || y % 20 === 0) ? 4 : 0;
  out[0] = v + grid + heat * 22; out[1] = v + grid + heat * 4; out[2] = v + 3 + grid - heat * 6;
  return out;
}

function render() {
  const { thick: T, liquid: L, under: U, over: O } = g;
  const d = img.data;
  const topIsRaw = !g.flipped; // before a flip, the side facing up is still raw
  // bubbles on the raw top tell you the first side is set
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const o = i * 4;
      surface(x, y, rgb2);
      const t = T[i];
      let r = rgb2[0], gc = rgb2[1], b = rgb2[2];
      if (t > 0.03) {
        let c;
        if (state.peek && !state.plated) c = cookColor(U[i], rgb);
        else {
          c = cookColor(O[i], rgb);
          if (topIsRaw) {
            // a raw top still hints at the colour underneath, mostly where the batter is thin
            const hint = Math.min(1, U[i] * 1.2) * (0.08 + 0.3 * (1 - Math.min(1, t)));
            cookColor(U[i], rgb2);
            c[0] = mix(c[0], rgb2[0], hint); c[1] = mix(c[1], rgb2[1], hint); c[2] = mix(c[2], rgb2[2], hint);
            if (L[i] > 0.1) { c[0] += 6; c[1] += 6; c[2] += 8; } // wet gloss
            if (t > 0.4 && U[i] > 0.28 && L[i] < 0.05) {
              const bub = hash(i);
              const dens = Math.min(0.09, (U[i] - 0.28) * 0.5);
              if (bub < dens) { c[0] -= 38; c[1] -= 40; c[2] -= 36; }
              else if (bub < dens * 1.7) { c[0] += 8; c[1] += 8; c[2] += 6; }
            }
          }
        }
        const sh = 0.9 + 0.1 * Math.min(1, t);
        const a = smooth(0.03, 0.14, t);
        r = mix(r, c[0] * sh, a); gc = mix(gc, c[1] * sh, a); b = mix(b, c[2] * sh, a);
      }
      d[o] = r; d[o + 1] = gc; d[o + 2] = b; d[o + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(buf, 0, 0, SIZE, SIZE);
  drawGuide();
}

const STAGE_COLORS = ["#ff5a5f", "#ffb020", "#5ac8fa", "#a78bfa"];
function drawGuide() {
  const tpl = TEMPLATES[state.tpl];
  if (!tpl || !state.guide || state.plated) return;
  ctx.save();
  ctx.scale(SIZE / 100, SIZE / 100);
  // a flip reverses the pancake, so while the first side is down the guide is mirrored
  if (!g.flipped && g.flips === 0) { ctx.translate(100, 0); ctx.scale(-1, 1); }
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 0.45;
  ctx.setLineDash([1.2, 1.2]);
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.beginPath();
  ctx.arc(DISC.x, DISC.y, DISC.r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  tpl.stages.forEach((st, k) => {
    ctx.strokeStyle = STAGE_COLORS[k];
    ctx.lineWidth = 0.5;
    for (const s of st.shapes) {
      ctx.beginPath();
      if (s.k === "dot") ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      else {
        s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        if (s.k === "fill") ctx.closePath();
      }
      ctx.stroke();
    }
  });
  ctx.restore();
}

// ---------- input ----------

let pointer = null; // {x, y} in grid cells while the button is down
let last = null;

function cellAt(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: ((ev.clientX - r.left) / r.width) * N, y: ((ev.clientY - r.top) / r.height) * N };
}
canvas.addEventListener("pointerdown", (ev) => {
  if (!canUse()) return;
  canvas.setPointerCapture(ev.pointerId);
  pointer = cellAt(ev);
  last = { ...pointer };
  ev.preventDefault();
});
canvas.addEventListener("pointermove", (ev) => { if (pointer) pointer = cellAt(ev); });
const lift = () => { pointer = null; last = null; };
canvas.addEventListener("pointerup", lift);
canvas.addEventListener("pointercancel", lift);
canvas.addEventListener("lostpointercapture", lift);

function canUse() {
  return !state.busy && !state.plated && g.flips === 0;
}

function pour(dt) {
  if (!pointer || !canUse()) return;
  if (state.tool === "ladle") {
    g.deposit(pointer.x, pointer.y, LADLE.r, LADLE.flow * dt, true);
  } else {
    const r = TIPS[state.tip];
    const dist = Math.hypot(pointer.x - last.x, pointer.y - last.y);
    const ns = Math.max(1, Math.ceil(dist / (0.5 * r)));
    const vol = (BOTTLE_FLOW * r * r * dt) / ns;
    // a line is stamped along the path travelled this frame; slower hand = more batter per cell
    for (let s = 1; s <= ns; s++) {
      const f = s / ns;
      g.deposit(last.x + (pointer.x - last.x) * f, last.y + (pointer.y - last.y) * f, r, vol);
    }
  }
  last = { ...pointer };
}

// ---------- UI wiring ----------

const fmt = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const toF = (c) => Math.round((c * 9) / 5 + 32);

function heatNote(t) {
  if (t < 155) return "too cool: slow, pale, and the batter spreads thin before it sets";
  if (t < 165) return "gentle: pale and patient, forgiving for beginners";
  if (t <= 185) return "just right: ~350°F, the standard griddle temperature";
  if (t <= 205) return "hot: browns fast, sets before it spreads, little room to fix mistakes";
  return "scorching: lines burn before you finish drawing the next stage";
}

function buildTemplateButtons() {
  const box = $("tpls");
  const names = ["freestyle", ...Object.keys(TEMPLATES)];
  for (const n of names) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.tpl = n;
    b.textContent = n;
    b.addEventListener("click", () => { state.tpl = n; newPancake(); });
    box.appendChild(b);
  }
}
function buildWarpButtons() {
  const box = $("warp");
  for (const w of WARPS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.warp = w;
    b.textContent = `${w}×`;
    b.addEventListener("click", () => { state.warp = w; syncUI(); });
    box.appendChild(b);
  }
}

function syncUI() {
  for (const b of document.querySelectorAll("#tpls .chip")) b.classList.toggle("on", b.dataset.tpl === state.tpl);
  for (const b of document.querySelectorAll("#warp .chip")) b.classList.toggle("on", Number(b.dataset.warp) === state.warp);
  $("tool-bottle").classList.toggle("on", state.tool === "bottle");
  $("tool-ladle").classList.toggle("on", state.tool === "ladle");
  $("tip").hidden = state.tool !== "bottle";
  $("tip").value = state.tip;
  $("heatval").textContent = `${g.temp}°C / ${toF(g.temp)}°F`;
  $("heatnote").textContent = heatNote(g.temp);
  $("flip").disabled = state.plated || g.flips > 0 || g.t0 === null || state.busy;
  $("plate").disabled = state.plated || g.flips === 0;
  $("peek").disabled = state.plated;
  const tpl = TEMPLATES[state.tpl];
  $("tplblurb").textContent = tpl ? tpl.blurb : "no guide, no judge. draw whatever you like and plate it for the photo.";
  canvas.classList.toggle("locked", !canUse());
}

function updateCoach() {
  const tpl = TEMPLATES[state.tpl];
  const ol = $("coach");
  const clock = g.t0 === null ? 0 : g.t - g.t0;
  $("clock").textContent = g.t0 === null ? "0:00" : fmt(clock);
  let html = "";
  if (tpl) {
    const p = plan(tpl, cookRate(g.temp), 0.95);
    const stepsHtml = p.steps
      .slice()
      .sort((a, b) => a.at - b.at)
      .map((s) => {
        const cls = g.flips > 0 || clock > s.at + 6 ? "past" : clock >= s.at - 1 ? "now" : "";
        const eta = g.t0 === null && s.at > 0 ? `@ ${fmt(s.at)}` : s.at - clock > 1 ? `in ${fmt(s.at - clock)}` : "now";
        const what = s.label === "base" ? "pour the base layer with the ladle" : `draw the <b>${s.label}</b> stage`;
        return `<li class="${cls}">${what} <span>${g.t0 === null && s.at === 0 ? "first" : eta}</span></li>`;
      })
      .join("");
    html = stepsHtml + `<li class="${g.flips > 0 ? "past" : clock >= p.flipAt - 3 ? "now" : ""}">flip once <span>${g.t0 === null ? `@ ${fmt(p.flipAt)}` : g.flips ? "done" : clock >= p.flipAt ? "now" : `in ${fmt(p.flipAt - clock)}`}</span></li>`;
  } else {
    html = "<li>draw the darkest parts first: they cook longest</li><li>lighter details later, plain base layer last</li><li>flip once the top is set and bubbly</li>";
  }
  if (ol.dataset.last !== html) { ol.innerHTML = html; ol.dataset.last = html; }
  let msg;
  if (state.plated) msg = "plated. new pancake to go again.";
  else if (g.flips > 0) msg = "flipped — the art side is up. the second side only needs about a minute; plate it when it looks right.";
  else if (g.t0 === null) msg = state.tool === "bottle" ? "drag on the pan to squeeze batter. the clock starts at the first drop." : "hold the ladle down on the pan to pour batter.";
  else {
    let wet = 0, present = 0;
    for (let i = 0; i < g.thick.length; i++) if (g.thick[i] > 0.03) { present++; if (g.liquid[i] > 0.15) wet++; }
    msg = wet > present * 0.05 ? "batter is still runny — flipping now will smear it. hold peek to see the underside." : "set. flip when the top is matte with bubbles (hold peek to check the underside).";
  }
  if ($("status").textContent !== msg) $("status").textContent = msg;
}

function newPancake() {
  g.reset();
  g.temp = Number($("heat").value);
  state.plated = false;
  state.result = null;
  state.busy = false;
  state.target = TEMPLATES[state.tpl] ? rasterize(TEMPLATES[state.tpl], N) : null;
  $("result").hidden = true;
  pointer = null;
  syncUI();
}

function doFlip() {
  if (state.busy || g.flips > 0 || g.t0 === null) return;
  state.busy = true;
  pointer = null;
  canvas.classList.add("flipping");
  syncUI();
  setTimeout(() => { g.flip(); }, 220);
  setTimeout(() => { canvas.classList.remove("flipping"); state.busy = false; syncUI(); }, 440);
}

function doPlate() {
  if (state.plated || g.flips === 0) return;
  state.plated = true;
  const res = state.target ? judge(g, state.target) : null;
  state.result = res;
  showResult(res);
  syncUI();
}

function showResult(res) {
  const box = $("result");
  box.hidden = false;
  const tpl = TEMPLATES[state.tpl];
  if (res) {
    $("score").textContent = `${res.score}`;
    $("grade").textContent = res.grade;
    $("tips").innerHTML = res.tips.map((t) => `<li>${t.replace(/</g, "&lt;")}</li>`).join("");
    const p = res.parts;
    const bars = [["shape", Math.min(1, p.shape * 1.4)], ["shades", p.shade], ["base", p.base], ["round", Math.min(1, p.roundness * 1.3)]];
    $("bars").innerHTML = bars.map(([n, v]) => `<div class="bar"><span>${n}</span><i style="width:${Math.round(v * 100)}%"></i></div>`).join("");
  } else {
    $("score").textContent = "—";
    $("grade").textContent = "freestyle";
    $("tips").innerHTML = "<li>no template, no judge: that one's all yours.</li>";
    $("bars").innerHTML = "";
  }
  const txt = res
    ? `I made ${tpl.name} pancake art in the pancake art simulator: ${res.score}/100, "${res.grade}" 🥞`
    : "I made freestyle pancake art in the pancake art simulator 🥞";
  $("postlink").href = `https://bsky.app/intent/compose?text=${encodeURIComponent(`${txt}\n${SITE}`)}`;
  $("share").hidden = !(navigator.canShare && navigator.share);
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// Plated canvas plus a caption strip, as a PNG blob.
function exportCanvas() {
  const out = document.createElement("canvas");
  out.width = SIZE; out.height = SIZE + 70;
  const c = out.getContext("2d");
  c.fillStyle = "#1d1612";
  c.fillRect(0, 0, out.width, out.height);
  c.drawImage(canvas, 0, 0);
  c.fillStyle = "#f2e6d4";
  c.font = "600 26px ui-sans-serif, system-ui, sans-serif";
  const res = state.result;
  c.fillText(res ? `${TEMPLATES[state.tpl].name}: ${res.score}/100 · ${res.grade}` : "freestyle pancake art", 20, SIZE + 32);
  c.fillStyle = "#c9a56a";
  c.font = "18px ui-sans-serif, system-ui, sans-serif";
  c.fillText("pancakeart.bisks.net", 20, SIZE + 58);
  return out;
}
$("save").addEventListener("click", () => {
  exportCanvas().toBlob((blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pancake-art.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, "image/png");
});
$("share").addEventListener("click", () => {
  exportCanvas().toBlob(async (blob) => {
    const file = new File([blob], "pancake-art.png", { type: "image/png" });
    try {
      if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], text: "my pancake art 🥞", url: SITE });
    } catch { /* user dismissed the share sheet */ }
  }, "image/png");
});

$("tool-bottle").addEventListener("click", () => { state.tool = "bottle"; syncUI(); });
$("tool-ladle").addEventListener("click", () => { state.tool = "ladle"; syncUI(); });
$("tip").addEventListener("change", (e) => { state.tip = e.target.value; });
$("heat").addEventListener("input", (e) => { g.temp = Number(e.target.value); syncUI(); });
$("guide").addEventListener("change", (e) => { state.guide = e.target.checked; });
$("flip").addEventListener("click", doFlip);
$("plate").addEventListener("click", doPlate);
$("again").addEventListener("click", newPancake);
$("again2").addEventListener("click", newPancake);
const peekOn = (v) => () => { state.peek = v; };
for (const ev of ["pointerdown"]) $("peek").addEventListener(ev, peekOn(true));
for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) $("peek").addEventListener(ev, peekOn(false));
$("peek").addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") state.peek = true; });
$("peek").addEventListener("keyup", () => { state.peek = false; });

// ---------- main loop ----------

let prev = performance.now();
let uiTick = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (!state.plated && !state.busy) {
    // hands on the bottle run in real time; hands off, the clock can be sped up
    const drawing = !!pointer && canUse();
    pour(dt);
    if (g.t0 !== null) g.advance(drawing ? dt : dt * state.warp); // nothing on the pan yet: nothing cooks
  }
  render();
  if (now - uiTick > 150) { uiTick = now; updateCoach(); syncUI(); }
  requestAnimationFrame(frame);
}

buildTemplateButtons();
buildWarpButtons();
newPancake();
requestAnimationFrame(frame);
