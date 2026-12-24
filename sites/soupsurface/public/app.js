import * as S from "./lib/sim.js";
import { createRenderer } from "./lib/gpu.js";

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const $ = (id) => document.getElementById(id);
const canvas = $("view"), hud = $("hud"), msg = $("msg");

const params = new URLSearchParams(location.hash.slice(1));
let seed = parseInt(params.get("bowl"), 10) || 20260105;
let rig = S.RIGS.some((l) => l.id === params.get("light")) ? params.get("light") : "softbox";
let tilt = parseFloat(params.get("tilt"));
if (!Number.isFinite(tilt)) tilt = 45;
tilt = clamp(tilt, 0, 80);
let heat = 1, paused = false, sim, gpu, wantSave = false;
const coarse = matchMedia("(pointer: coarse)").matches;
const opt = () => ({
  zoom: +$("zoom").value, depth: +$("depth").value, dof: +$("dof").value, gain: +$("gain").value,
  rigElev: +$("elev").value, rigSwing: +$("swing").value,
});

$("light").innerHTML = S.RIGS.map((l) => `<option value="${l.id}">${l.name}</option>`).join("");
$("light").value = rig;
$("tilt").value = tilt;

function fail(text) {
  msg.textContent = text;
  msg.hidden = false;
}
function syncHash() {
  history.replaceState(null, "", `#bowl=${seed}&light=${rig}&tilt=${Math.round(tilt)}`);
}
function newBowl(s) {
  seed = s;
  gpu.bake(seed);
  sim = S.createSim(seed, +$("oil").value);
  syncHash();
}

// --- canvas size: fill the column; the frame's shape follows the window so the whole bowl fits ---
// A wide 8:5 frame on a phone held upright is a thin strip, and a tall window would push the
// canvas below the fold. The aspect is the column width over ~70% of the window height,
// kept between portrait 3:4 and the desktop 8:5. makeCamera's fit then frames the bowl in
// whatever shape that is.
let scale = coarse ? 0.7 : 1, slow = 0, fast = 0;
function resize() {
  const w = canvas.parentElement.clientWidth;
  const aspect = clamp(w / (window.innerHeight * 0.7), 0.75, 1.6);
  canvas.style.aspectRatio = aspect.toFixed(3);
  const dpr = Math.min(window.devicePixelRatio || 1, 2) * scale;
  const cw = Math.max(64, Math.round(w * dpr)), ch = Math.max(48, Math.round(cw / aspect));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
}
new ResizeObserver(resize).observe(canvas.parentElement);
window.addEventListener("resize", resize);

$("light").addEventListener("change", (e) => { rig = e.target.value; syncHash(); });
$("tilt").addEventListener("input", (e) => { if (gyroOn) gyroOff(); tilt = +e.target.value; });
$("tilt").addEventListener("change", syncHash);
$("heat").addEventListener("input", (e) => { heat = +e.target.value; });
$("oil").addEventListener("change", () => newBowl(seed));
$("fresh").addEventListener("click", () => newBowl((Math.random() * 1e9) | 0));
$("sprinkle").addEventListener("click", () => S.sprinkle(sim, 40));
$("pause").addEventListener("click", () => {
  paused = !paused;
  $("pause").textContent = paused ? "resume" : "pause";
});
$("save").addEventListener("click", () => { wantSave = true; });
$("share").addEventListener("click", () => {
  const name = S.RIGS.find((l) => l.id === rig).name, st = S.stats(sim);
  const text = `my soup surface 🍜 — ${name}, ${st.count} oil lenses, ${st.merges} merges\n\nhttps://soupsurface.bisks.net/#bowl=${seed}&light=${rig}&tilt=${Math.round(tilt)}`;
  window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank", "noopener");
});

// --- phone attitude: the phone is a window onto the bowl, so every rotation of it
// (pitch, roll, heading) moves the camera; the bowl itself stays level ---
let gyroOn = false, smooth = null, gotEvent = false, alpha0 = null, gyroCam = null;
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function onOrient(e) {
  if (e.beta == null || e.gamma == null) return;
  gotEvent = true;
  // alpha is relative to wherever the phone was pointing when gyro was switched on
  if (alpha0 === null) alpha0 = e.alpha || 0;
  const a = S.deviceCamera((e.alpha || 0) - alpha0, e.beta, e.gamma, screen.orientation ? screen.orientation.angle : (window.orientation || 0));
  smooth = smooth === null ? a : {
    fwd: unit(smooth.fwd.map((v, i) => v + (a.fwd[i] - v) * 0.25)),
    up: unit(smooth.up.map((v, i) => v + (a.up[i] - v) * 0.25)),
  };
  gyroCam = smooth;
}
function gyroOff() {
  window.removeEventListener("deviceorientation", onOrient);
  gyroOn = false; smooth = null; gotEvent = false; alpha0 = null; gyroCam = null;
  $("gyro").textContent = "gyro";
}
$("gyro").addEventListener("click", async () => {
  if (gyroOn) { gyroOff(); return; }
  if (typeof DeviceOrientationEvent === "undefined") { hud.textContent = "no orientation sensor here — use the tilt slider"; return; }
  try {
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== "granted") { hud.textContent = "gyro permission declined — use the tilt slider"; return; }
    }
  } catch (err) { hud.textContent = "gyro unavailable — use the tilt slider"; return; }
  window.addEventListener("deviceorientation", onOrient);
  gyroOn = true; $("gyro").textContent = "gyro on";
  // desktops expose the API but never fire it (or fire nulls)
  setTimeout(() => {
    if (gyroOn && !gotEvent) { gyroOff(); hud.textContent = "this device sent no orientation data — use the tilt slider"; }
  }, 1500);
});

// --- pointer: drag stirs with a spoon, a plain tap drips oil ---
let cam = S.makeCamera(tilt, 1, 1.6);
let down = null;
function pos(e) {
  const r = canvas.getBoundingClientRect();
  const p = S.screenToPlane(cam, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  return p && { x: p.x, y: p.y, t: performance.now() };
}
canvas.addEventListener("pointerdown", (e) => {
  const p = pos(e);
  if (!p) return;
  canvas.setPointerCapture(e.pointerId);
  down = { ...p, moved: 0, last: p };
});
canvas.addEventListener("pointermove", (e) => {
  if (!down) return;
  const p = pos(e), l = down.last;
  if (!p) return;
  const dt = Math.max((p.t - l.t) / 1000, 0.004);
  down.moved += Math.hypot(p.x - l.x, p.y - l.y);
  S.stir(sim, p.x, p.y, (p.x - l.x) / dt, (p.y - l.y) / dt, dt);
  down.last = p;
});
canvas.addEventListener("pointerup", () => {
  if (down && down.moved < 0.01) {
    S.drip(sim, down.x, down.y, 0.014);
    S.sprinkle(sim, 4, down.x, down.y, 0.03);
  }
  down = null;
});
canvas.addEventListener("pointercancel", () => { down = null; });

let last = performance.now(), hudT = 0, time = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  // adaptive resolution: a long run of slow frames costs pixels, a long run of fast ones gives them back
  if (dt > 0.032) { slow++; fast = 0; } else if (dt < 0.015) { fast++; slow = 0; } else { slow = fast = 0; }
  if (slow > 20 && scale > 0.4) { scale *= 0.8; slow = 0; resize(); }
  if (fast > 240 && scale < (coarse ? 0.7 : 1)) { scale = Math.min(scale * 1.15, coarse ? 0.7 : 1); fast = 0; resize(); }
  if (!paused) {
    const n = dt > 1 / 45 ? 2 : 1;
    for (let i = 0; i < n; i++) S.step(sim, dt / n, heat);
    time += dt;
  }
  const o = opt();
  const aspect = canvas.width / canvas.height;
  if (gyroCam) {
    cam = S.makeCameraBasis(gyroCam.fwd, gyroCam.up, o.zoom, aspect);
    tilt = (Math.acos(clamp(-cam.fwd[2], -1, 1)) * 180) / Math.PI;
    $("tilt").value = tilt;
  } else cam = S.makeCamera(tilt, o.zoom, aspect);
  gpu.render({
    sim, cam, time, theta: 0.16, dof: o.dof, depth: o.depth, gain: o.gain, heat,
    exposure: 1, rig, rigElev: o.rigElev, rigAz: o.rigSwing,
  });
  if (wantSave) {
    wantSave = false;
    // must run in the same task as the draw, before the canvas texture is presented
    canvas.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = "soupsurface.png"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  }
  hudT += dt;
  if (hudT > 0.25) {
    hudT = 0;
    const s = S.stats(sim);
    const drift = ((s.volume / s.expected - 1) * 100).toFixed(2);
    hud.textContent = `${s.count} lenses · ${s.merges} merges · ${s.splits} splits · ${(s.coverage * 100).toFixed(1)}% oil cover · oil volume ${(s.volume * 1e6).toFixed(1)} µ (${drift}% vs. poured)`;
  }
}

async function main() {
  resize();
  try {
    gpu = await createRenderer(canvas, { coarse });
  } catch (err) {
    fail(String(err.message || err));
    return;
  }
  gpu.onerror = fail;
  newBowl(seed);
  requestAnimationFrame(frame);
}
main();
