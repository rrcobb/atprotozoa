import * as THREE from "three";
import { createSim, addBalls, clear, shake, step, gallons, R, H, BALL, GALLONS, MAX_BALLS } from "./sim.js";

// Bucket colours seen on the real thing: Northern Tool yellow, plain white, and the
// pink one promised for charity. Paint colours are just ball colours.
const BUCKETS = { yellow: 0xe8a916, white: 0xf2f2ee, pink: 0xf06fa8, orange: 0xf26b1d, blue: 0x2f7fd1 };
const PAINTS = [0xff5e5b, 0x4ecdc4, 0xffd166, 0x9b5de5, 0x6bd16b, 0xffffff];
const hex = c => "#" + c.toString(16).padStart(6, "0");
const $ = id => document.getElementById(id);
const stage = $("stage");
const sim = createSim();

const FEATURES = [
  { id: "dustpan", name: "Dustpan", az: 0.2, pol: 1.45, dist: 5.2, text: "The wedge's flat front lip sits on the floor when the pail is laid on its side, so you can sweep debris straight into the bucket." },
  { id: "tray", name: "9″ paint roller tray", az: 0.9, pol: 0.55, dist: 5.2, text: "The same wedge, seen from above, has a sloped floor wide enough to load a 9″ roller. Paint runs back down into the pail." },
  { id: "spout", name: "Pour spout", az: 0.1, pol: 1.2, dist: 5.2, text: "The wedge narrows to a point, so a tipped pail pours a controlled stream through the tip. Tilt past ~100° and watch the pour/slop counters." },
  { id: "grip", name: "Bottom grip", az: 2.2, pol: 1.6, dist: 5.2, text: "A molded ledge near the base gives your other hand something to hold while you tip it." },
  { id: "marks", name: "Inside & outside measurement markings", az: 1.3, pol: 1.4, dist: 4.8, text: "Engraved gallon marks on both faces. The sim's readout counts balls against the same 5-gallon scale." },
  { id: "nest", name: "Non-vacuum nesting", az: 0.7, pol: 1.3, dist: 9, text: "Empty pails stack without sticking together. Toggle the stack view to see them nested." },
];

let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch (e) { $("err").hidden = false; }

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x203040, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 6, 4); scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshStandardMaterial({ color: 0x1a2b3b }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.01; scene.add(floor);

  // --- the bucket body (no balls), built once and cloned for the nested stack ---
  const plastic = new THREE.MeshStandardMaterial({ color: BUCKETS.yellow, roughness: 0.45, side: THREE.DoubleSide, transparent: true, opacity: 0.55 });
  const wedgeMat = plastic.clone(); // separate so a feature highlight can glow just the wedge
  const gripMat = plastic.clone();
  const markMat = new THREE.MeshBasicMaterial({ color: 0x222222 });
  const mats = [plastic, wedgeMat, gripMat];

  function makeBody() {
    const g = new THREE.Group();
    // Slightly flared: the real pail is wider at the rim.
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.06, R + 0.01, H, 48, 1, true), plastic);
    shell.position.y = H / 2; g.add(shell);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.01, R + 0.01, 0.05, 48), plastic); base.position.y = -0.02; g.add(base);
    for (const y of [H, H - 0.17]) { // rim and the stiffening ribs under it
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R + 0.06, 0.045, 8, 64), plastic);
      rim.rotation.x = Math.PI / 2; rim.position.y = y; g.add(rim);
    }
    const grip = new THREE.Mesh(new THREE.TorusGeometry(R + 0.05, 0.06, 8, 64), gripMat);
    grip.rotation.x = Math.PI / 2; grip.position.y = 0.16; grip.name = "grip"; g.add(grip);

    // The wedge: a floor sloping up from inside the rim to a point on +z, with side walls.
    const A = [-0.78, H - 0.3, 0.62], B = [0.78, H - 0.3, 0.62], C = [0, H + 0.08, 1.75];
    const up = 0.32, A2 = [A[0], A[1] + up, A[2]], B2 = [B[0], B[1] + up, B[2]], C2 = [C[0], C[1] + up, C[2]];
    const tri = (a, b, c) => [...a, ...b, ...c];
    const verts = new Float32Array([...tri(A, B, C), ...tri(A, C, C2), ...tri(A, C2, A2), ...tri(B, C2, C), ...tri(B, B2, C2)]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(verts, 3)); geo.computeVertexNormals();
    const wedge = new THREE.Mesh(geo, wedgeMat); wedge.name = "wedge"; g.add(wedge);
    // roller-tray ribs on the wedge floor
    for (let k = 1; k <= 4; k++) {
      const t = k / 5, z = A[2] + (C[2] - A[2]) * t, y = A[1] + (C[1] - A[1]) * t + 0.015, hw = 0.78 * (1 - t);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 * 0.9, 0.02, 0.03), wedgeMat);
      rib.position.set(0, y, z); rib.rotation.x = -Math.atan2(C[1] - A[1], C[2] - A[2]); g.add(rib);
    }
    // wire bail handle, ears on the x axis
    const handle = new THREE.Mesh(new THREE.TorusGeometry(R + 0.08, 0.022, 8, 48, Math.PI), new THREE.MeshStandardMaterial({ color: 0xaab4be, metalness: .6, roughness: .35 }));
    handle.position.y = H - 0.1; handle.name = "handle"; g.add(handle);
    // measurement marks: a ring line and a gallon number per gallon, on the +x face
    for (let k = 1; k <= GALLONS; k++) {
      const y = 0.12 + (H - 0.3) * k / GALLONS;
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.01), markMat);
      const ang = Math.PI / 2 - 0.35; // facing the default camera, left of the wedge
      line.position.set(Math.sin(ang) * (R + 0.04), y, Math.cos(ang) * (R + 0.04)); line.rotation.y = ang; line.name = "mark"; g.add(line);
      const cv = document.createElement("canvas"); cv.width = cv.height = 64;
      const cx = cv.getContext("2d"); cx.fillStyle = "#222"; cx.font = "bold 44px system-ui"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(String(k), 32, 34);
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true }));
      spr.scale.set(0.16, 0.16, 1); spr.position.set(Math.sin(ang) * (R + 0.06), y + 0.09, Math.cos(ang) * (R + 0.06)); spr.name = "mark"; g.add(spr);
    }
    return g;
  }

  // Pivot sits mid-bucket so tilting swings it about its centre.
  const pivot = new THREE.Group(); pivot.position.y = H / 2 + 0.05; scene.add(pivot);
  const bucket = new THREE.Group(); bucket.position.y = -H / 2; pivot.add(bucket);
  bucket.add(makeBody());
  const ballsGroup = new THREE.Group(); bucket.add(ballsGroup);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.1, R + 0.1, 0.06, 48), new THREE.MeshStandardMaterial({ color: 0xdddddd, transparent: true, opacity: 0.9 }));
  lid.position.y = H + 0.03; lid.visible = false; bucket.add(lid);

  // Nested stack: bodies only, each sitting 0.4 above the last (the wedges nest into each other).
  const stack = new THREE.Group(); stack.visible = false; scene.add(stack);
  for (let i = 0; i < 5; i++) {
    const body = makeBody(); body.position.y = i * 0.4;
    const h = body.getObjectByName("handle"); if (h && i < 4) h.visible = false;
    stack.add(body);
  }

  const ballGeo = new THREE.SphereGeometry(BALL, 14, 10);
  const ballMats = PAINTS.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 }));
  const meshes = new Map();
  function syncBalls() {
    for (const b of sim.balls) {
      let m = meshes.get(b);
      if (!m) { m = new THREE.Mesh(ballGeo, ballMats[b.color]); ballsGroup.add(m); meshes.set(b, m); }
      m.position.set(b.p[0], b.p[1], b.p[2]);
    }
    for (const [b, m] of meshes) if (!sim.balls.includes(b)) { ballsGroup.remove(m); meshes.delete(b); }
  }

  // --- orbit camera, eased toward a target when a feature is selected ---
  const cam = { az: 0.6, pol: 1.15, dist: 6.5, ty: 0.9 };
  let goal = null;
  function placeCamera() {
    if (goal) {
      for (const k of ["az", "pol", "dist", "ty"]) cam[k] += (goal[k] - cam[k]) * 0.08;
      if (["az", "pol", "dist", "ty"].every(k => Math.abs(goal[k] - cam[k]) < 0.01)) goal = null;
    }
    camera.position.set(cam.dist * Math.sin(cam.pol) * Math.sin(cam.az), cam.dist * Math.cos(cam.pol) + cam.ty, cam.dist * Math.sin(cam.pol) * Math.cos(cam.az));
    camera.lookAt(0, cam.ty, 0);
  }
  let drag = null;
  stage.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY }; goal = null; stage.setPointerCapture(e.pointerId); stage.style.cursor = "grabbing"; });
  stage.addEventListener("pointermove", e => {
    if (!drag) return;
    cam.az -= (e.clientX - drag.x) * 0.008;
    cam.pol = Math.min(1.55, Math.max(0.2, cam.pol - (e.clientY - drag.y) * 0.008));
    drag = { x: e.clientX, y: e.clientY };
  });
  const endDrag = () => { drag = null; stage.style.cursor = "grab"; };
  stage.addEventListener("pointerup", endDrag); stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("wheel", e => { e.preventDefault(); goal = null; cam.dist = Math.min(14, Math.max(3.5, cam.dist * (1 + e.deltaY * 0.001))); }, { passive: false });

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage); resize();

  // --- UI ---
  let paint = 0;
  function renderSwatches() {
    const box = $("paints"); box.innerHTML = "";
    PAINTS.forEach((c, k) => {
      const b = document.createElement("button");
      b.className = "sw" + (k === paint ? " on" : ""); b.style.background = hex(c); b.setAttribute("aria-label", "paint colour " + (k + 1));
      b.addEventListener("click", () => { paint = k; renderSwatches(); });
      box.appendChild(b);
    });
  }
  function renderBuckets() {
    const box = $("buckets"); box.innerHTML = "";
    for (const [name, c] of Object.entries(BUCKETS)) {
      const b = document.createElement("button");
      b.className = "sw"; b.style.background = hex(c); b.title = name; b.setAttribute("aria-label", name + " bucket");
      b.addEventListener("click", () => { for (const m of mats) m.color.setHex(c); });
      box.appendChild(b);
    }
  }
  function setLid(on) {
    sim.lid = on; lid.visible = on;
    $("lid").textContent = "Lid: " + (on ? "on" : "off"); $("lid").classList.toggle("on", on);
  }
  function setXray(on) {
    for (const m of mats) { m.opacity = on ? 0.55 : 1; m.transparent = on; m.needsUpdate = true; }
    $("xray").textContent = "X-ray: " + (on ? "on" : "off"); $("xray").classList.toggle("on", on);
  }
  function renderReadout() {
    $("gal").textContent = gallons(sim).toFixed(1);
    $("poured").textContent = sim.poured; $("slopped").textContent = sim.slopped;
  }
  function addGallon(n) { setLid(false); addBalls(sim, paint, Math.round(n * MAX_BALLS / GALLONS)); renderReadout(); }

  let xray = true;
  $("add").addEventListener("click", () => addGallon(0.5));
  $("fillall").addEventListener("click", () => addGallon(GALLONS));
  $("empty").addEventListener("click", () => { clear(sim); renderReadout(); });
  $("tilt").addEventListener("input", e => { sim.tilt = +e.target.value; $("tiltv").textContent = sim.tilt + "°"; });
  $("lid").addEventListener("click", () => setLid(!sim.lid));
  $("shake").addEventListener("click", () => shake(sim));
  $("xray").addEventListener("click", () => { xray = !xray; setXray(xray); });
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent("playing with the MultiPail 3D bucket sim https://multipail.bisks.net/");

  function showFeature(f) {
    $("featname").textContent = f.name; $("feattext").textContent = f.text;
    document.querySelectorAll("#feats button").forEach(b => b.classList.toggle("on", b.dataset.id === f.id));
    const nest = f.id === "nest";
    stack.visible = nest; pivot.visible = !nest;
    goal = { az: f.az, pol: f.pol, dist: f.dist, ty: nest ? 1.2 : 0.9 };
    glow = { id: f.id, t: 0 };
  }
  let glow = null;
  const featBox = $("feats");
  for (const f of FEATURES) {
    const b = document.createElement("button"); b.dataset.id = f.id; b.textContent = f.name;
    b.addEventListener("click", () => showFeature(f)); featBox.appendChild(b);
  }
  $("hidenest").addEventListener("click", () => { stack.visible = false; pivot.visible = true; goal = { az: 0.6, pol: 1.15, dist: 6.5, ty: 0.9 }; glow = null; document.querySelectorAll("#feats button").forEach(b => b.classList.remove("on")); $("featname").textContent = "Pick a feature"; $("feattext").textContent = "Tap one of the six to fly the camera to it."; });

  renderSwatches(); renderBuckets(); setXray(true);
  addBalls(sim, 1, 60); renderReadout();

  const glowTarget = { dustpan: wedgeMat, tray: wedgeMat, spout: wedgeMat, grip: gripMat, marks: null, nest: null };
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const steps = Math.max(1, Math.round(dt * 240));
    let out = false;
    for (let i = 0; i < steps; i++) if (step(sim, dt / steps).length) out = true;
    if (out) renderReadout();
    pivot.rotation.x = sim.tilt * Math.PI / 180;
    // a feature's part pulses for a couple of seconds
    for (const m of mats) m.emissive.setHex(0);
    if (glow) {
      glow.t += dt;
      const m = glowTarget[glow.id];
      if (m) m.emissive.setRGB(0.5 * Math.abs(Math.sin(glow.t * 5)), 0.35 * Math.abs(Math.sin(glow.t * 5)), 0);
      if (glow.id === "marks") markMat.color.setHex(Math.sin(glow.t * 5) > 0 ? 0xd40000 : 0x222222);
      if (glow.t > 2.5) { glow = null; markMat.color.setHex(0x222222); }
    }
    syncBalls(); placeCamera();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
