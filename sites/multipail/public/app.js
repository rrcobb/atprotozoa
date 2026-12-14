import * as THREE from "three";
import { createSim, setSections, addBalls, shake, step, R, H, BALL, MAX_BALLS } from "./sim.js";

const COLORS = [0xff5e5b, 0x4ecdc4, 0xffd166, 0x9b5de5, 0x6bd16b, 0xf78fb3];
const $ = id => document.getElementById(id);
const stage = $("stage");
const sim = createSim();
setSections(sim, 3);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true });
} catch (e) {
  $("err").hidden = false;
}

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x203040, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 6, 4); scene.add(sun);

  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshStandardMaterial({ color: 0x1a2b3b }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.01; scene.add(floor);

  // Pivot sits mid-bucket so tilting swings it about its centre.
  const pivot = new THREE.Group(); pivot.position.y = H / 2 + 0.05; scene.add(pivot);
  const bucket = new THREE.Group(); bucket.position.y = -H / 2; pivot.add(bucket);
  const balls = new THREE.Group(); bucket.add(balls);
  const dividers = new THREE.Group(); bucket.add(dividers);

  const shellMat = new THREE.MeshStandardMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
  const solid = new THREE.MeshStandardMaterial({ color: 0x3a8dde, roughness: 0.5 });
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.02, R + 0.02, H, 48, 1, true), shellMat);
  shell.position.y = H / 2; bucket.add(shell);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.04, 48), solid); base.position.y = -0.02; bucket.add(base);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R + 0.02, 0.035, 8, 64), solid);
  rim.rotation.x = Math.PI / 2; rim.position.y = H; bucket.add(rim);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(R + 0.02, 0.025, 8, 48, Math.PI), new THREE.MeshStandardMaterial({ color: 0xaab4be, metalness: .6, roughness: .35 }));
  handle.position.y = H; bucket.add(handle);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.04, R + 0.04, 0.05, 48), new THREE.MeshStandardMaterial({ color: 0xffb347, transparent: true, opacity: 0.85 }));
  lid.position.y = H + 0.03; lid.visible = false; bucket.add(lid);

  function buildDividers() {
    dividers.clear();
    const n = sim.n; if (n < 2) return;
    for (let k = 0; k < n; k++) {
      const a = k * Math.PI * 2 / n;
      const m = new THREE.Mesh(new THREE.BoxGeometry(R, H, 0.03), new THREE.MeshStandardMaterial({ color: COLORS[k], transparent: true, opacity: 0.55 }));
      // box is centred, so shift it out by R/2 along its own x, then spin about the axis
      const g = new THREE.Group(); m.position.set(R / 2, H / 2, 0); g.add(m);
      g.rotation.y = -a; // local z maps to sim z = sin(a), so rotate by -a about y
      dividers.add(g);
    }
  }

  const ballGeo = new THREE.SphereGeometry(BALL, 14, 10);
  const mats = COLORS.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 }));
  const meshes = new Map();
  function syncBalls() {
    for (const b of sim.balls) {
      let m = meshes.get(b);
      if (!m) { m = new THREE.Mesh(ballGeo, mats[b.sec % COLORS.length]); balls.add(m); meshes.set(b, m); }
      m.material = mats[b.sec % COLORS.length];
      m.position.set(b.p[0], b.p[1], b.p[2]);
    }
    for (const [b, m] of meshes) if (!sim.balls.includes(b)) { balls.remove(m); meshes.delete(b); }
  }

  // --- orbit camera ---
  let az = 0.6, pol = 1.15, dist = 6.5;
  function placeCamera() {
    camera.position.set(dist * Math.sin(pol) * Math.sin(az), dist * Math.cos(pol) + 0.8, dist * Math.sin(pol) * Math.cos(az));
    camera.lookAt(0, 0.9, 0);
  }
  let drag = null;
  stage.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY }; stage.setPointerCapture(e.pointerId); stage.style.cursor = "grabbing"; });
  stage.addEventListener("pointermove", e => {
    if (!drag) return;
    az -= (e.clientX - drag.x) * 0.008;
    pol = Math.min(1.55, Math.max(0.2, pol - (e.clientY - drag.y) * 0.008));
    drag = { x: e.clientX, y: e.clientY };
  });
  const endDrag = () => { drag = null; stage.style.cursor = "grab"; };
  stage.addEventListener("pointerup", endDrag); stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("wheel", e => { e.preventDefault(); dist = Math.min(14, Math.max(3.5, dist * (1 + e.deltaY * 0.001))); }, { passive: false });

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage); resize();

  // --- UI ---
  function renderButtons() {
    const box = $("fillbtns"); box.innerHTML = "";
    for (let k = 0; k < sim.n; k++) {
      const b = document.createElement("button");
      b.textContent = "#" + (k + 1);
      b.style.borderBottom = "4px solid #" + COLORS[k].toString(16).padStart(6, "0");
      b.addEventListener("click", () => fill(k));
      box.appendChild(b);
    }
  }
  function fill(k) {
    setLid(false); // balls are dropped in from above, so the lid has to come off
    addBalls(sim, k, 12);
  }
  function renderTally() {
    const t = $("tally"); t.innerHTML = "";
    sim.spilled.forEach((c, k) => {
      const s = document.createElement("span");
      s.style.background = "#" + COLORS[k].toString(16).padStart(6, "0");
      s.textContent = c; t.appendChild(s);
    });
  }
  function setLid(on) {
    sim.lid = on; lid.visible = on;
    $("lid").textContent = "Lid: " + (on ? "on" : "off"); $("lid").classList.toggle("on", on);
  }
  function setSecs(n) {
    setSections(sim, n); $("secsv").textContent = n;
    buildDividers(); renderButtons(); renderTally();
  }
  $("secs").addEventListener("input", e => setSecs(+e.target.value));
  $("tilt").addEventListener("input", e => { sim.tilt = +e.target.value; $("tiltv").textContent = sim.tilt + "°"; });
  $("lid").addEventListener("click", () => setLid(!sim.lid));
  $("shake").addEventListener("click", () => shake(sim));
  $("fillall").addEventListener("click", () => { for (let k = 0; k < sim.n; k++) fill(k); });
  $("empty").addEventListener("click", () => { sim.balls = []; sim.spilled = Array(sim.n).fill(0); renderTally(); });
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent("playing with the multipail 3D bucket sim https://multipail.bisks.net/");

  setSecs(3);
  for (let k = 0; k < 3; k++) addBalls(sim, k, 8);

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const steps = Math.max(1, Math.round(dt * 240));
    let out = false;
    for (let i = 0; i < steps; i++) if (step(sim, dt / steps).length) out = true;
    if (out) renderTally();
    pivot.rotation.x = sim.tilt * Math.PI / 180;
    syncBalls(); placeCamera();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
