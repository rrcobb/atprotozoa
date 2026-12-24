import * as S from "./lib/sim.js";

function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
const $ = (id) => document.getElementById(id);
const canvas = $("view");
const ctx = canvas.getContext("2d");
canvas.width = S.W; canvas.height = S.H;
const img = ctx.createImageData(S.W, S.H);

const params = new URLSearchParams(location.hash.slice(1));
let seed = parseInt(params.get("bowl"), 10) || 20260105;
let light = S.LIGHTS.some((l) => l.id === params.get("light")) ? params.get("light") : "softbox";
let gloss = 8, heat = 1, paused = false;
let tilt = clamp(parseFloat(params.get("tilt")), 0, 75);
if (!Number.isFinite(tilt)) tilt = 45;
let sim;
const scene = S.createScene();
let viewDirty = true, viewAt = 0;

$("light").innerHTML = S.LIGHTS.map((l) => `<option value="${l.id}">${l.name}</option>`).join("");
$("light").value = light;
$("tilt").value = tilt;

function syncHash() {
  history.replaceState(null, "", `#bowl=${seed}&light=${light}&tilt=${Math.round(tilt)}`);
}
function rebuildWater() { viewDirty = true; }
function newBowl(s) {
  seed = s;
  S.setBowl(scene, S.renderUnder(seed));
  rebuildWater();
  sim = S.createSim(seed, +$("oil").value);
  syncHash();
}

$("light").addEventListener("change", (e) => { light = e.target.value; rebuildWater(); syncHash(); });
$("gloss").addEventListener("input", (e) => { gloss = +e.target.value; });
$("gloss").addEventListener("change", rebuildWater);
$("tilt").addEventListener("input", (e) => { tilt = +e.target.value; viewDirty = true; });
$("tilt").addEventListener("change", syncHash);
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
  const text = `my soup surface 🍜 — ${S.LIGHTS.find((l) => l.id === light).name}, ${sim.drops.length} droplets, ${sim.merges} merges\n\nhttps://soupsurface.bisks.net/#bowl=${seed}&light=${light}&tilt=${Math.round(tilt)}`;
  window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank", "noopener");
});

// gyro: hold the phone like a camera over the bowl. Flat = looking straight down,
// tipped up = a grazing view. iOS needs a permission prompt from a user gesture.
let gyroOn = false, gyroTilt = null;
function onOrient(e) {
  if (e.beta == null) return;
  const target = clamp(e.beta, 0, 75);
  gyroTilt = gyroTilt === null ? target : gyroTilt + (target - gyroTilt) * 0.25;
  tilt = gyroTilt;
  $("tilt").value = tilt;
  viewDirty = true;
}
$("gyro").addEventListener("click", async () => {
  if (gyroOn) {
    window.removeEventListener("deviceorientation", onOrient);
    gyroOn = false; gyroTilt = null; $("gyro").textContent = "gyro";
    return;
  }
  if (typeof DeviceOrientationEvent === "undefined") { $("hud").textContent = "no orientation sensor here — use the tilt slider"; return; }
  try {
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== "granted") { $("hud").textContent = "gyro permission declined — use the tilt slider"; return; }
    }
  } catch (err) { $("hud").textContent = "gyro unavailable — use the tilt slider"; return; }
  window.addEventListener("deviceorientation", onOrient);
  gyroOn = true; $("gyro").textContent = "gyro on";
});

// pointer: drag stirs with a spoon, a plain tap drips oil
let down = null;
function pos(e) {
  const r = canvas.getBoundingClientRect();
  const sx = ((e.clientX - r.left) / r.width) * S.W, sy = ((e.clientY - r.top) / r.height) * S.H;
  const p = scene.cam && S.screenToPlane(scene.cam, sx, sy) || { x: S.W / 2, y: S.H / 2 };
  return { x: p.x, y: p.y, t: performance.now() };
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
  // re-aiming the camera re-renders the water reflection, so do it at most ~10x/s
  if (viewDirty && (!scene.cam || now - viewAt > 100)) {
    viewDirty = false; viewAt = now;
    S.setView(scene, tilt, light, gloss);
  }
  if (!paused) S.step(sim, dt, heat);
  S.renderScene(sim, scene, img.data);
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
