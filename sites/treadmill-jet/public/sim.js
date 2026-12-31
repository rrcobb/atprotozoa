import * as THREE from "three";

const $ = (id) => document.getElementById(id);
const canvas = $("c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc9ee);
scene.fog = new THREE.Fog(0x9cc9ee, 200, 900);
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x556677, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(-60, 120, 80);
scene.add(sun);

// Ground (the air's frame of reference): grass with posts that make motion over the ground visible.
const grass = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5c9a52 }));
grass.rotation.x = -Math.PI / 2; grass.position.y = -0.6;
scene.add(grass);
const posts = new THREE.Group();
const postGeo = new THREE.CylinderGeometry(0.4, 0.4, 8), postMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
const POST_GAP = 60, NPOST = 40;
for (let i = 0; i < NPOST; i++) for (const z of [-40, 40]) {
  const p = new THREE.Mesh(postGeo, postMat); p.position.set(i * POST_GAP, 3.4, z); posts.add(p);
}
scene.add(posts);

// Treadmill belt: a long slab with stripes whose texture scrolls backward at belt speed.
const stripe = document.createElement("canvas"); stripe.width = 64; stripe.height = 8;
{ const g = stripe.getContext("2d"); g.fillStyle = "#2b2f36"; g.fillRect(0, 0, 64, 8); g.fillStyle = "#e8e8e8"; g.fillRect(0, 0, 8, 8); }
const beltTex = new THREE.CanvasTexture(stripe);
beltTex.wrapS = beltTex.wrapT = THREE.RepeatWrapping; beltTex.magFilter = THREE.NearestFilter;
const BELT_LEN = 3000, STRIPE_M = 6;
beltTex.repeat.set(BELT_LEN / (STRIPE_M * 8), 1);
const belt = new THREE.Mesh(new THREE.BoxGeometry(BELT_LEN, 0.5, 14),
  [0, 1, 2, 3, 4, 5].map((i) => new THREE.MeshLambertMaterial(i === 2 ? { map: beltTex } : { color: 0x222222 })));
belt.position.set(BELT_LEN / 2 - 200, -0.35, 0);
scene.add(belt);

// Jet, built from primitives, nose toward +x.
const jet = new THREE.Group();
const white = new THREE.MeshLambertMaterial({ color: 0xf2f4f7 }), red = new THREE.MeshLambertMaterial({ color: 0xc8342b });
const dark = new THREE.MeshLambertMaterial({ color: 0x1b1b1b });
const fus = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 24, 20), white); fus.rotation.z = Math.PI / 2; jet.add(fus);
const nose = new THREE.Mesh(new THREE.SphereGeometry(1.8, 20, 12), white); nose.scale.set(1.8, 1, 1); nose.position.x = 12; jet.add(nose);
const tail = new THREE.Mesh(new THREE.ConeGeometry(1.8, 6, 20), white); tail.rotation.z = Math.PI / 2; tail.position.x = -15; jet.add(tail);
const wingShape = new THREE.Shape(); wingShape.moveTo(3, 0); wingShape.lineTo(-3, 0); wingShape.lineTo(-8, 17); wingShape.lineTo(-5, 17); wingShape.lineTo(3, 0);
const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.4, bevelEnabled: false });
for (const s of [1, -1]) {
  const w = new THREE.Mesh(wingGeo, white); w.rotation.x = -Math.PI / 2; w.scale.z = 1; w.position.set(1, -0.8, 0);
  if (s < 0) { w.scale.y = -1; } jet.add(w);
  const e = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.1, 5, 14), dark); e.rotation.z = Math.PI / 2; e.position.set(2, -2, s * 6); jet.add(e);
}
const fin = new THREE.Mesh(new THREE.BoxGeometry(5, 6, 0.4), red); fin.position.set(-14, 4, 0); fin.rotation.z = 0.5; jet.add(fin);
const stab = new THREE.Mesh(new THREE.BoxGeometry(3, 0.3, 11), white); stab.position.set(-14, 1, 0); jet.add(stab);
const wheels = [];
for (const [x, z] of [[8, 0], [-3, 1.8], [-3, -1.8]]) {
  const strut = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.6, 0.3), dark); strut.position.set(x, -2.4, z); jet.add(strut);
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.8, 16), dark); wheel.rotation.x = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.02, 0.9), new THREE.MeshLambertMaterial({ color: 0xff9d2e }));
  const holder = new THREE.Group(); holder.add(wheel); holder.add(hub); holder.position.set(x, -3.6, z); jet.add(holder); wheels.push(holder);
}
const flame = new THREE.Mesh(new THREE.ConeGeometry(0.9, 6, 12), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
flame.rotation.z = Math.PI / 2; flame.position.set(-1.5, -2, 6); jet.add(flame);
const flame2 = flame.clone(); flame2.position.z = -6; jet.add(flame2);
const pitchGroup = new THREE.Group(); pitchGroup.add(jet); scene.add(pitchGroup);
const GEAR_Y = 3.6 + 1 + 0.1; // height of the jet origin above the belt top when the wheels touch it

// ---- Physics (SI units). x = position relative to the ground and air. ----
const M = 50000, G = 9.81, THRUST = 130000, RHO = 1.2;
const S_CL = 145;            // wing area * lift coefficient, tuned so ~75 m/s lifts 50 t
const CD_A = 3;              // drag area, m^2
const WHEEL_R = 1;           // wheel radius, m
const BEARING = 15;          // N per m/s of wheel surface speed: bearing friction, which is tiny
const BRAKE = 2e5;           // N per m/s of wheel surface speed with the brakes locked on
const VR = 70;               // rotation speed, m/s
const st = { x: 0, v: 0, y: 0, vy: 0, belt: 0, wheelAng: 0, thr: false, airborne: false, pitch: 0, t: 0, done: false, maxBelt: 0, travel: 0 };

function reset() {
  Object.assign(st, { x: 0, v: 0, y: 0, vy: 0, belt: 0, wheelAng: 0, thr: false, airborne: false, pitch: 0, t: 0, done: false, maxBelt: 0, travel: 0 });
  $("verdict").hidden = true;
}

function beltSpeed() { // speed at which the belt surface runs backward
  const m = $("mode").value;
  if (m === "match") return st.v;            // an ideal belt that always matches the plane's ground speed
  if (m === "fixed") return +$("fixed").value;
  return 0;
}

function step(dt) {
  st.t += dt;
  st.belt = beltSpeed();
  st.travel += st.belt * dt;
  const onBelt = !st.airborne;
  const wheelSurf = st.v + st.belt;           // wheel surface speed relative to the axle
  let F = st.thr ? THRUST : 0;
  F -= 0.5 * RHO * CD_A * st.v * Math.abs(st.v);
  if (onBelt) F -= ($("brakes").checked ? BRAKE : BEARING) * wheelSurf;
  st.v += (F / M) * dt;
  if (st.v < 0) st.v = 0;
  st.x += st.v * dt;
  st.wheelAng += (onBelt ? wheelSurf : st.v) / WHEEL_R * dt;
  const lift = 0.5 * RHO * S_CL * st.v * st.v * (st.v > VR ? 1 : 0.55 * (st.v / VR));
  if (!st.airborne && lift > M * G && st.v > VR) st.airborne = true;
  if (st.airborne) {
    st.vy += ((lift - M * G) / M - 0.0005 * st.vy * Math.abs(st.vy)) * dt;
    st.y += st.vy * dt;
    if (st.y <= 0) { st.y = 0; st.vy = 0; st.airborne = false; }
  }
  st.pitch += ((st.v > VR ? 0.2 : 0) - st.pitch) * Math.min(1, dt * 1.5);
  if (st.airborne && !st.done) { st.done = true; st.takeoff = st.t; verdict(); }
}

function verdict() {
  const v = $("verdict");
  v.hidden = false;
  v.innerHTML = `Airborne after ${st.t.toFixed(1)} s at ${st.v.toFixed(0)} m/s airspeed.<br>The belt hit ${st.maxBelt.toFixed(0)} m/s and the jet didn't care.`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(
    `I put a jet on a treadmill and it took off after ${st.t.toFixed(1)} s (belt hit ${st.maxBelt.toFixed(0)} m/s). Airplane on a treadmill: still takes off.\nhttps://treadmill-jet.bisks.net/`);
}
$("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent("An airplane on a treadmill still takes off. Try it: https://treadmill-jet.bisks.net/");

$("mode").onchange = () => { $("fixedRow").style.display = $("mode").value === "fixed" ? "" : "none"; reset(); };
$("fixed").oninput = () => { $("fixedVal").textContent = $("fixed").value; };
$("go").onclick = () => { reset(); st.thr = true; };
$("reset").onclick = reset;
$("brakes").onchange = reset;
$("fixedRow").style.display = "none";

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const n = 5;
  for (let i = 0; i < n; i++) { step(dt / n); st.maxBelt = Math.max(st.maxBelt, st.belt); }
  // Plane at origin of the camera rig; world scrolls by x. Plane position in world = st.x.
  pitchGroup.position.set(st.x, st.y + GEAR_Y, 0);
  pitchGroup.rotation.z = st.airborne ? st.pitch : st.pitch * 0.5;
  for (const w of wheels) w.rotation.z = -st.wheelAng;
  const f = st.thr ? 0.8 + Math.random() * 0.5 : 0.001;
  flame.scale.set(f, f, f); flame2.scale.set(f, f, f);
  beltTex.offset.x = ((st.x + st.travel) / (STRIPE_M * 8)) % 1;
  // wrap posts so the field of markers is endless
  const base = Math.floor(st.x / POST_GAP) - 6;
  posts.children.forEach((p, i) => { const k = Math.floor(i / 2); p.position.x = (base + ((k - base) % NPOST + NPOST) % NPOST) * POST_GAP; });
  camera.position.set(st.x - 10 + Math.sin(now / 3000) * 2, st.y * 0.7 + 14, 55);
  camera.lookAt(st.x + 15, st.y * 0.8 + 3, 0);
  belt.position.x = st.x - 200 + BELT_LEN / 2 - 1000;
  grass.position.x = st.x; grass.position.z = 0;
  sun.position.set(st.x - 60, 120, 80); sun.target.position.set(st.x, 0, 0); sun.target.updateMatrixWorld();
  $("read").innerHTML = `airspeed ${st.v.toFixed(1)} m/s<br>belt ${st.belt.toFixed(1)} m/s (backward)<br>wheel surface ${(st.v + st.belt).toFixed(1)} m/s<br>altitude ${st.y.toFixed(1)} m<br>` +
    (st.thr ? (st.airborne ? "airborne" : st.v >= VR ? "rotating" : "rolling") : "idle: press throttle");
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
