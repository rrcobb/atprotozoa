// Rendering and controls for parasite protocol. Game rules live in sim.js; this file is a tiny
// software 3D engine (perspective projection onto a 2D canvas) plus RTS input.
import { LEVELS } from "./levels.js";
import {
  HALF, UNITS, ENEMIES, POP_CAP, GOAL_BIOMASS, SURVIVE_SECONDS, NEST_POS,
  createGame, step, train, order, popCount, byId,
} from "./sim.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const ctx = canvas.getContext("2d");

let li = 0, g = null, selected = new Set(), deaths = 0, startedAt = 0, last = 0, paused = true;
let toastUntil = 0;
const cam = { x: NEST_POS.x + 12, z: NEST_POS.z + 12, yaw: -Math.PI * 0.75, pitch: 0.95, dist: 78 };
const keys = new Set();
let W = 0, H = 0, F = 0;

// ---------- camera / projection ----------
let basis = null;
function setBasis() {
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const pos = [cam.x + cam.dist * cp * Math.sin(cam.yaw), cam.dist * sp, cam.z + cam.dist * cp * Math.cos(cam.yaw)];
  const f = norm([cam.x - pos[0], -pos[1], cam.z - pos[2]]);
  const right = norm([-f[2], 0, f[0]]);
  const up = cross(right, f);
  basis = { pos, f, right, up };
}
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// World (x, y, z) -> { x, y, z, s } screen px with s = px per world unit at that depth; null when behind the camera.
function project(x, y, z) {
  const v = [x - basis.pos[0], y - basis.pos[1], z - basis.pos[2]];
  const d = dot(v, basis.f);
  if (d < 1) return null;
  return { x: W / 2 + (dot(v, basis.right) / d) * F, y: H / 2 - (dot(v, basis.up) / d) * F, z: d, s: F / d };
}

// Screen px -> point on the ground plane (y = 0), or null if the ray points at the sky.
function unproject(sx, sy) {
  const a = (sx - W / 2) / F, b = (H / 2 - sy) / F;
  const dir = [0, 1, 2].map((i) => basis.f[i] + a * basis.right[i] + b * basis.up[i]);
  if (dir[1] >= -1e-4) return null;
  const t = -basis.pos[1] / dir[1];
  return { x: basis.pos[0] + dir[0] * t, z: basis.pos[2] + dir[2] * t };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight; F = H * 0.95;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);

// ---------- drawing ----------
function hue() { return (120 + li * 55) % 360; }

function drawGround() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#0d0908"); grad.addColorStop(1, "#1b1210");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  const corners = [[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]].map(([x, z]) => project(x, 0, z));
  if (corners.every(Boolean)) {
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = `hsl(${(hue() + 330) % 360} 38% 17%)`; ctx.fill();
    ctx.strokeStyle = `hsl(${(hue() + 330) % 360} 50% 34%)`; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.lineWidth = 1; ctx.strokeStyle = "#ffffff12";
  for (let v = -HALF; v <= HALF; v += 10) {
    for (const [a, b] of [[[v, -HALF], [v, HALF]], [[-HALF, v], [HALF, v]]]) {
      const p = project(a[0], 0, a[1]), q = project(b[0], 0, b[1]);
      if (!p || !q) continue;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
  }
}

// Villi along the gut wall: fixed decoration, so a deterministic ring of pillars.
const VILLI = [];
for (let i = 0; i < 52; i++) {
  const t = (i / 52) * 4, side = Math.floor(t), k = (t - side) * 2 * HALF - HALF;
  const e = HALF + 3;
  const [x, z] = [[k, -e], [e, k], [-k, e], [-e, -k]][side];
  VILLI.push({ x, z, h: 5 + ((i * 37) % 7) });
}

function sphere(p, r, color, hl) {
  const px = r * p.s;
  if (px < 0.5) return;
  const gr = ctx.createRadialGradient(p.x - px * 0.35, p.y - px * 0.4, px * 0.1, p.x, p.y, px);
  gr.addColorStop(0, hl || "#ffffffaa"); gr.addColorStop(0.35, color); gr.addColorStop(1, "#00000099");
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.arc(p.x, p.y, px, 0, Math.PI * 2); ctx.fill();
}

function shadow(e, r) {
  const p = project(e.x, 0, e.z);
  if (!p) return;
  ctx.fillStyle = "#00000055";
  ctx.beginPath(); ctx.ellipse(p.x, p.y, r * p.s * 1.1, r * p.s * 1.1 * Math.sin(cam.pitch), 0, 0, Math.PI * 2); ctx.fill();
}

function ring(e, color, extra = 0) {
  const p = project(e.x, 0, e.z);
  if (!p) return;
  ctx.strokeStyle = color; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, (e.r + 0.8 + extra) * p.s, (e.r + 0.8 + extra) * p.s * Math.sin(cam.pitch), 0, 0, Math.PI * 2); ctx.stroke();
}

function hpBar(p, e, lift) {
  if (e.hp >= e.maxhp) return;
  const w = Math.max(18, e.r * p.s * 2), y = p.y - lift - 8;
  ctx.fillStyle = "#000a"; ctx.fillRect(p.x - w / 2, y, w, 4);
  ctx.fillStyle = e.team === 0 ? "#7bc47f" : "#e0605a"; ctx.fillRect(p.x - w / 2, y, w * Math.max(0, e.hp / e.maxhp), 4);
}

function drawables(time) {
  const list = [];
  for (const v of VILLI) {
    const p = project(v.x, 0, v.z), top = project(v.x, v.h, v.z);
    if (p && top) list.push({ z: p.z, draw: () => {
      ctx.strokeStyle = `hsl(${(hue() + 340) % 360} 45% 30%)`; ctx.lineWidth = Math.max(2, 1.6 * p.s);
      ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    } });
  }
  for (const n of g.nodes) {
    if (n.amt <= 0) continue;
    const p = project(n.x, 1, n.z);
    if (!p) continue;
    list.push({ z: p.z, draw: () => {
      const q = Math.max(0.35, n.amt / 180);
      for (const [dx, dz, rr] of [[0, 0, 1.6], [1.4, 0.6, 1.1], [-1.1, 1, 1.2]]) {
        const pp = project(n.x + dx, rr * q, n.z + dz);
        if (pp) sphere(pp, rr * q * (n.r / 2.6), "#cfd45a", "#fffbb0");
      }
    } });
  }
  for (const e of g.ents) {
    const p = project(e.x, e.r, e.z);
    if (!p) continue;
    list.push({ z: p.z, draw: () => drawEnt(e, p, time) });
  }
  for (const f of g.fx) {
    const k = f.t / f.life;
    const p = project(f.x + (f.tx - f.x) * k, 1.4, f.z + (f.tz - f.z) * k);
    if (p) list.push({ z: p.z, draw: () => sphere(p, 0.7, f.team === 0 ? "#b6ff7a" : "#ff8a7a") });
  }
  return list;
}

function drawEnt(e, p, time) {
  shadow(e, e.r);
  const flash = e.hitT > 0;
  if (e.kind === "nest") {
    const pulse = 1 + Math.sin(time * 2) * 0.03;
    sphere(p, e.r * pulse, flash ? "#fff" : `hsl(${hue()} 45% 42%)`, "#e8ffd0");
    const top = project(e.x, e.r * 2.1, e.z);
    if (top) { ctx.fillStyle = "#e8e6df"; ctx.font = "12px system-ui"; ctx.textAlign = "center"; ctx.fillText("NEST", top.x, top.y); }
  } else if (e.kind === "organ") {
    const beat = 1 + Math.max(0, Math.sin(time * 3.2)) * 0.07;
    sphere(p, e.r * beat, flash ? "#fff" : e.invuln ? "#7a2f33" : "#b2323a", "#ffb0a8");
    const top = project(e.x, e.r * 2.2, e.z);
    if (top) {
      ctx.fillStyle = e.invuln ? "#a49c8f" : "#ff9a8f"; ctx.font = "12px system-ui"; ctx.textAlign = "center";
      ctx.fillText(e.invuln ? "HOST CORE (shielded)" : "HOST CORE", top.x, top.y);
    }
  } else if (e.kind === "lymph") {
    sphere(p, e.r, flash ? "#fff" : "#7d58b8", "#e0c8ff");
    const q = project(e.x + 2.4, e.r * 0.8, e.z - 1.5);
    if (q) sphere(q, e.r * 0.55, "#6a4aa3", "#d9c2ff");
  } else {
    const col = e.team === 0
      ? { drone: `hsl(${hue()} 55% 62%)`, warrior: `hsl(${(hue() + 30) % 360} 65% 45%)`, spitter: `hsl(${(hue() + 70) % 360} 60% 55%)` }[e.kind]
      : { neutrophil: "#e8e0e0", macrophage: "#d8cfe8" }[e.kind];
    sphere(p, e.r, flash ? "#fff" : col, "#ffffffcc");
    if (e.kind === "warrior" || e.kind === "macrophage") {
      // spikes, so unit types read at a glance
      ctx.strokeStyle = e.team === 0 ? "#2c0e08" : "#6a3b78"; ctx.lineWidth = Math.max(1, p.s * 0.3);
      for (let k = 0; k < 6; k++) {
        const a = k * 1.047 + (e.face || 0);
        ctx.beginPath(); ctx.moveTo(p.x + Math.cos(a) * e.r * p.s * 0.8, p.y + Math.sin(a) * e.r * p.s * 0.8);
        ctx.lineTo(p.x + Math.cos(a) * e.r * p.s * 1.35, p.y + Math.sin(a) * e.r * p.s * 1.35); ctx.stroke();
      }
    }
    if (e.kind === "spitter") {
      sphere({ x: p.x + Math.cos(e.face || 0) * e.r * p.s * 0.8, y: p.y, s: p.s }, 0.5, "#b6ff7a");
    }
    if (e.kind === "drone" && e.carry > 1) sphere({ x: p.x, y: p.y - e.r * p.s * 1.1, s: p.s }, 0.5, "#cfd45a", "#fffbb0");
  }
  if (selected.has(e.id)) ring(e, "#7bc47f");
  hpBar(p, e, e.r * p.s);
}

function render(time) {
  setBasis();
  drawGround();
  if (!g) return;
  const list = drawables(time);
  list.sort((a, b) => b.z - a.z);
  for (const d of list) d.draw();
  if (drag && drag.box) {
    ctx.strokeStyle = "#7bc47f"; ctx.fillStyle = "#7bc47f22"; ctx.lineWidth = 1;
    const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
    ctx.fillRect(x, y, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0));
    ctx.strokeRect(x, y, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0));
  }
  if (flashes.length) {
    const now = performance.now();
    for (const f of flashes) {
      const p = project(f.x, 0, f.z);
      if (!p) continue;
      const k = (now - f.t0) / 500;
      ctx.strokeStyle = f.color + Math.floor(255 * (1 - k)).toString(16).padStart(2, "0"); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, (1 + k * 3) * p.s, (1 + k * 3) * p.s * Math.sin(cam.pitch), 0, 0, Math.PI * 2); ctx.stroke();
    }
    while (flashes.length && now - flashes[0].t0 > 500) flashes.shift();
  }
}
const flashes = [];

// ---------- input ----------
let drag = null;

function pickEnt(sx, sy, filter) {
  let best = null, bd = Infinity;
  for (const e of g.ents) {
    if (!filter(e)) continue;
    const p = project(e.x, e.r, e.z);
    if (!p) continue;
    const d = Math.hypot(p.x - sx, p.y - sy), reach = Math.max(10, e.r * p.s) + 6;
    if (d < reach && d < bd) { bd = d; best = e; }
  }
  return best;
}
function pickNode(sx, sy) {
  const gp = unproject(sx, sy);
  if (!gp) return null;
  let best = null, bd = Infinity;
  for (const n of g.nodes) {
    const d = Math.hypot(n.x - gp.x, n.z - gp.z);
    if (n.amt > 0 && d < n.r + 2 && d < bd) { bd = d; best = n; }
  }
  return best;
}

function command(sx, sy) {
  const ids = [...selected].filter((id) => byId(g, id));
  if (!ids.length) return;
  const foe = pickEnt(sx, sy, (e) => e.team === 1 && !(e.invuln && e.isStatic));
  if (foe) {
    order(g, ids, { type: "attack", target: foe.id });
    flashes.push({ x: foe.x, z: foe.z, t0: performance.now(), color: "#e0605a" });
    return;
  }
  const node = pickNode(sx, sy);
  if (node) {
    order(g, ids, { type: "harvest", node: node.id, x: node.x, z: node.z });
    flashes.push({ x: node.x, z: node.z, t0: performance.now(), color: "#cfd45a" });
    return;
  }
  const gp = unproject(sx, sy);
  if (!gp) return;
  // spread the group around the click so the swarm doesn't stack on one point
  ids.forEach((id, i) => {
    const a = i * 2.4, rr = i === 0 ? 0 : 1.8 * Math.sqrt(i);
    order(g, [id], { type: "move", x: clampW(gp.x + Math.cos(a) * rr), z: clampW(gp.z + Math.sin(a) * rr) });
  });
  flashes.push({ x: gp.x, z: gp.z, t0: performance.now(), color: "#7bc47f" });
}
const clampW = (v) => Math.max(-HALF, Math.min(HALF, v));

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  if (paused || !g) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, btn: e.button, x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, box: false, orbit: false, yaw: cam.yaw, pitch: cam.pitch };
});
canvas.addEventListener("pointermove", (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  drag.x1 = e.clientX; drag.y1 = e.clientY;
  const moved = Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 6;
  if (drag.btn === 2 && moved) {
    drag.orbit = true;
    cam.yaw = drag.yaw - (drag.x1 - drag.x0) * 0.006;
    cam.pitch = Math.max(0.4, Math.min(1.4, drag.pitch + (drag.y1 - drag.y0) * 0.004));
  } else if (drag.btn === 0 && moved) drag.box = true;
});
canvas.addEventListener("pointerup", (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const d = drag; drag = null;
  if (paused || !g) return;
  if (d.btn === 2) { if (!d.orbit) command(e.clientX, e.clientY); return; }
  if (d.btn !== 0) return;
  if (d.box) {
    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
    if (!e.shiftKey) selected.clear();
    for (const u of g.ents) {
      if (u.team !== 0 || u.isStatic) continue;
      const p = project(u.x, u.r, u.z);
      if (p && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) selected.add(u.id);
    }
    return;
  }
  const own = pickEnt(e.clientX, e.clientY, (u) => u.team === 0 && !u.isStatic);
  if (own) {
    if (!e.shiftKey) selected.clear();
    selected.add(own.id);
  } else if (selected.size) command(e.clientX, e.clientY);
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  cam.dist = Math.max(30, Math.min(150, cam.dist * (1 + Math.sign(e.deltaY) * 0.1)));
}, { passive: false });

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey) return;
  const k = e.key.toLowerCase();
  keys.add(k);
  if (paused || !g) return;
  if (k === "1") buy("drone"); else if (k === "2") buy("warrior"); else if (k === "3") buy("spitter");
  else if (k === "f") selectArmy(); else if (k === "h") home();
  else if (k === "escape") selected.clear();
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));

function selectArmy() {
  selected = new Set(g.ents.filter((u) => u.team === 0 && !u.isStatic && u.kind !== "drone").map((u) => u.id));
}
function home() { cam.x = g.nest.x + 12; cam.z = g.nest.z + 12; }
function buy(kind) {
  const r = train(g, kind);
  if (r === "biomass") say("Not enough biomass.");
  else if (r === "pop") say(`Swarm is at its ${POP_CAP} cap.`);
  else if (r === "queue") say("Build queue is full.");
}

function say(html, ms = 2500) {
  $("toast").innerHTML = html; $("toast").hidden = false; toastUntil = performance.now() + ms;
}

function moveCamera(dt) {
  const f = [-Math.sin(cam.yaw), -Math.cos(cam.yaw)], r = [-f[1], f[0]];
  let mx = 0, mz = 0;
  if (keys.has("w") || keys.has("arrowup")) { mx += f[0]; mz += f[1]; }
  if (keys.has("s") || keys.has("arrowdown")) { mx -= f[0]; mz -= f[1]; }
  if (keys.has("d") || keys.has("arrowright")) { mx += r[0]; mz += r[1]; }
  if (keys.has("a") || keys.has("arrowleft")) { mx -= r[0]; mz -= r[1]; }
  const sp = cam.dist * 0.9 * dt;
  cam.x = clampW(cam.x + mx * sp); cam.z = clampW(cam.z + mz * sp);
  if (keys.has("q")) cam.yaw += dt * 1.5;
  if (keys.has("e")) cam.yaw -= dt * 1.5;
}

for (const [id, fn] of [
  ["b-drone", () => buy("drone")], ["b-warrior", () => buy("warrior")], ["b-spitter", () => buy("spitter")],
  ["b-army", () => selectArmy()], ["b-home", () => home()],
  ["b-left", () => (cam.yaw += 0.3)], ["b-right", () => (cam.yaw -= 0.3)],
  ["b-in", () => (cam.dist = Math.max(30, cam.dist * 0.85))], ["b-out", () => (cam.dist = Math.min(150, cam.dist * 1.15))],
]) $(id).addEventListener("click", () => { if (g && !paused) fn(); });

// ---------- HUD ----------
function correct(step) { return step.o.find((x) => x[1])[0]; }

function updateHud() {
  const L = LEVELS[li];
  $("res").textContent = Math.floor(g.res);
  $("pop").textContent = popCount(g);
  $("cap").textContent = POP_CAP;
  $("nesthp").textContent = Math.max(0, Math.ceil(g.nest.hp / g.nest.maxhp * 100)) + "%";
  let obj, sub, frac;
  if (g.phase === 1) {
    obj = "1 · ENTER — gather biomass"; sub = `${Math.floor(g.harvested)}/${GOAL_BIOMASS} · drones harvest on their own; right-click a nutrient cluster to send more`;
    frac = g.harvested / GOAL_BIOMASS;
  } else if (g.phase === 2) {
    const left = Math.max(0, Math.ceil(SURVIVE_SECONDS - g.phaseT));
    obj = "2 · SURVIVE — hold the nest against the immune response"; sub = `${left}s left · wave ${g.waveN}`;
    frac = g.phaseT / SURVIVE_SECONDS;
  } else {
    obj = "3 · DO DAMAGE — destroy the host core"; sub = `core ${Math.max(0, Math.ceil(g.organ.hp))} hp · select your army (F) and right-click the core`;
    frac = 1 - g.organ.hp / g.organ.maxhp;
  }
  $("obj").textContent = `${L.name} (${L.scale}) — ${obj}`;
  $("sub").textContent = sub;
  $("prog").style.width = Math.max(0, Math.min(1, frac)) * 100 + "%";
  for (const k of Object.keys(UNITS)) $("b-" + k).disabled = g.res < UNITS[k].cost;
  const q = g.nest.queue;
  $("queue").textContent = q.length ? "building: " + q.map((x) => UNITS[x.kind].name[0]).join(" ") : "";
}

function panel(html) { $("panel").innerHTML = html; $("overlay").hidden = false; }
function closePanel() { $("overlay").hidden = true; }

function briefing() {
  const L = LEVELS[li];
  paused = true; $("hud").hidden = true; $("cmd").hidden = true; $("toast").hidden = true;
  panel(`
    <div class="stage">level ${li + 1} of ${LEVELS.length}</div>
    <h1>${L.name}</h1>
    <p class="mut">${L.scale} · the host is the same one as ever.</p>
    <p>Your biology, as the three phases of this level:</p>
    <ul>
      <li><b>Enter</b> — ${correct(L.steps[0])}. <i>Gather biomass.</i></li>
      <li><b>Survive</b> — ${correct(L.steps[1])}. <i>Hold the nest.</i></li>
      <li><b>Do damage</b> — ${correct(L.steps[2])}. <i>Destroy the core.</i></li>
    </ul>
    <p class="mut"><b>Left-click / drag</b> select · <b>right-click</b> move, attack or harvest · <b>right-drag</b> or Q/E turn · <b>WASD</b> pan · <b>wheel</b> zoom · <b>1 2 3</b> breed · <b>F</b> select army</p>
    <button class="primary" id="go">${li === 0 ? "begin infection" : "next organism"}</button>
    <footer>riffed from @khakhalin.bsky.social's idea · educational-ish, not medical advice ·
      <a href="https://rateyourbuild.bisks.net/site/parasite-protocol">rate this on rateyourbuild →</a></footer>`);
  $("go").addEventListener("click", beginLevel);
}

function beginLevel() {
  g = createGame(li); selected = new Set(); flashes.length = 0;
  cam.x = g.nest.x + 12; cam.z = g.nest.z + 12; cam.dist = 78;
  closePanel(); $("hud").hidden = false; $("cmd").hidden = false;
  if (!startedAt) startedAt = performance.now();
  paused = false; last = performance.now();
  say("<b>Enter.</b> Your drones are already harvesting. Breed more with 1/2/3.", 5000);
}

function handleEvents() {
  for (const ev of g.events.splice(0)) {
    if (ev.type !== "phase") continue;
    const L = LEVELS[li], s = L.steps[ev.from - 1];
    const next = ev.to === 2 ? "Immune response incoming — defend the nest." : "The core's shield is down. Take your swarm to it (F, then right-click the core).";
    say(`<b>${["Entered", "Survived"][ev.from - 1]}.</b> ${s.why}<br><br>${next}`, 11000);
  }
}

function finishLevel() {
  paused = true; $("hud").hidden = true; $("cmd").hidden = true; $("toast").hidden = true;
  const L = LEVELS[li], secs = Math.round(g.t);
  if (g.over === "win") {
    const s = L.steps[2];
    if (li + 1 >= LEVELS.length) {
      const total = Math.round((performance.now() - startedAt) / 1000);
      const text = `Finished parasite protocol, tapeworm to prion, in ${Math.floor(total / 60)}m${total % 60}s with ${deaths} lost level${deaths === 1 ? "" : "s"}.`;
      panel(`<h1>Host compromised.</h1><p>${s.why}</p><p>All six organisms done in ${Math.floor(total / 60)}m${total % 60}s, ${deaths} lost level${deaths === 1 ? "" : "s"}. You may sit your boards.</p>
        <a target="_blank" rel="noopener" href="https://bsky.app/intent/compose?text=${encodeURIComponent(text + "\nhttps://parasite-protocol.bisks.net/")}">share on bluesky</a> · <a href="#" id="again">play again</a>`);
      $("again").addEventListener("click", (e) => { e.preventDefault(); li = 0; deaths = 0; startedAt = 0; briefing(); });
    } else {
      const text = `Cleared level ${li + 1} of parasite protocol (${L.name}) in ${secs}s.`;
      panel(`<div class="stage">level ${li + 1} cleared · ${secs}s</div><h2>${L.name}: host damaged.</h2><p>${s.why}</p>
        <button class="primary" id="nx">next organism</button> · <a target="_blank" rel="noopener" href="https://bsky.app/intent/compose?text=${encodeURIComponent(text + "\nhttps://parasite-protocol.bisks.net/")}">share on bluesky</a>`);
      $("nx").addEventListener("click", () => { li++; briefing(); });
    }
  } else {
    deaths++;
    panel(`<h2>You were excreted.</h2><p>The nest fell during level ${li + 1} (${L.name}). Breed warriors and spitters before the waves arrive, and keep them near the nest while the immune response is up.</p>
      <button class="primary" id="retry">try the level again</button>`);
    $("retry").addEventListener("click", beginLevel);
  }
}

// ---------- loop ----------
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  if (g && !paused) {
    moveCamera(dt);
    step(g, dt);
    for (const id of [...selected]) if (!byId(g, id)) selected.delete(id);
    handleEvents();
    updateHud();
    if (g.over) finishLevel();
  }
  if (!$("toast").hidden && now > toastUntil) $("toast").hidden = true;
  render(now / 1000);
}

resize();
briefing();
requestAnimationFrame(frame);
