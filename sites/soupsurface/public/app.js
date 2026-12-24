import * as S from "./lib/sim.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const ctx = canvas.getContext("2d");
canvas.width = S.W; canvas.height = S.H;
const img = ctx.createImageData(S.W, S.H);

const params = new URLSearchParams(location.hash.slice(1));
let seed = parseInt(params.get("bowl"), 10) || 20260105;
let light = S.LIGHTS.some((l) => l.id === params.get("light")) ? params.get("light") : "softbox";
let gloss = 8, heat = 1, paused = false;
let under, base, sim;

$("light").innerHTML = S.LIGHTS.map((l) => `<option value="${l.id}">${l.name}</option>`).join("");
$("light").value = light;

function syncHash() {
  history.replaceState(null, "", `#bowl=${seed}&light=${light}`);
}
function rebuildWater() { base = S.renderWater(under, light, gloss); }
function newBowl(s) {
  seed = s;
  under = S.renderUnder(seed);
  rebuildWater();
  sim = S.createSim(seed, +$("oil").value);
  syncHash();
}

$("light").addEventListener("change", (e) => { light = e.target.value; rebuildWater(); syncHash(); });
$("gloss").addEventListener("input", (e) => { gloss = +e.target.value; });
$("gloss").addEventListener("change", rebuildWater);
$("heat").addEventListener("input", (e) => { heat = +e.target.value; });
$("oil").addEventListener("change", () => newBowl(seed));
$("fresh").addEventListener("click", () => newBowl((Math.random() * 1e9) | 0));
$("sprinkle").addEventListener("click", () => S.sprinkle(sim, 40));
$("pause").addEventListener("click", () => {
  paused = !paused;
  $("pause").textContent = paused ? "resume" : "pause";
});
$("save").addEventListener("click", () => {
  canvas.toBlob((b) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = "soupsurface.png"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
});
$("share").addEventListener("click", () => {
  const text = `my soup surface 🍜 — ${S.LIGHTS.find((l) => l.id === light).name}, ${sim.drops.length} droplets, ${sim.merges} merges\n\nhttps://soupsurface.bisks.net/#bowl=${seed}&light=${light}`;
  window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank", "noopener");
});

// pointer: drag stirs with a spoon, a plain tap drips oil
let down = null;
function pos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * S.W, y: ((e.clientY - r.top) / r.height) * S.H, t: performance.now() };
}
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  down = { ...pos(e), moved: 0 };
  down.last = down;
});
canvas.addEventListener("pointermove", (e) => {
  if (!down) return;
  const p = pos(e), l = down.last;
  const dt = Math.max((p.t - l.t) / 1000, 0.004);
  down.moved += Math.hypot(p.x - l.x, p.y - l.y);
  S.stir(sim, p.x, p.y, (p.x - l.x) / dt, (p.y - l.y) / dt, dt);
  down.last = p;
});
function release() {
  if (down && down.moved < 8) {
    S.drip(sim, down.x, down.y, 5 * (S.H / 560));
    S.sprinkle(sim, 5, down.x, down.y, 30);
  }
  down = null;
}
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", () => { down = null; });

const hud = $("hud");
let last = performance.now(), hudT = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!paused) S.step(sim, dt, heat);
  S.renderDrops(sim, img.data, base, light, gloss);
  ctx.putImageData(img, 0, 0);
  hudT += dt;
  if (hudT > 0.25) {
    hudT = 0;
    const s = S.stats(sim);
    hud.textContent = `${s.count} droplets · ${s.merges} merges · ${(s.coverage * 100).toFixed(1)}% oil cover`;
  }
  requestAnimationFrame(frame);
}
newBowl(seed);
requestAnimationFrame(frame);
