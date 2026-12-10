const NS = "http://www.w3.org/2000/svg";
const svg = document.getElementById("c");
const KEY = "protofigma.v1";
let shapes = [];
let tool = "select";
let sel = null;
let drag = null;

try { shapes = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { shapes = []; }
if (!Array.isArray(shapes)) shapes = [];

const save = () => localStorage.setItem(KEY, JSON.stringify(shapes));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);

function pt(e) {
  const r = svg.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function el(tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
}

function render() {
  svg.replaceChildren();
  for (const s of shapes) {
    let n;
    if (s.type === "rect") n = el("rect", { x: s.x, y: s.y, width: s.w, height: s.h, fill: s.fill });
    else if (s.type === "ellipse") n = el("ellipse", { cx: s.x + s.w / 2, cy: s.y + s.h / 2, rx: s.w / 2, ry: s.h / 2, fill: s.fill });
    else n = el("text", { x: s.x, y: s.y + s.h, fill: s.fill, "font-size": s.h, "font-family": "system-ui,sans-serif" }, s.text);
    n.dataset.id = s.id;
    n.style.cursor = tool === "select" ? "move" : "crosshair";
    svg.appendChild(n);
    if (s.id === sel) {
      svg.appendChild(el("rect", { x: s.x, y: s.y, width: s.w, height: s.h, fill: "none", stroke: "#4c6ef5", "stroke-dasharray": "4", "pointer-events": "none" }));
      const h = el("circle", { cx: s.x + s.w, cy: s.y + s.h, r: 6, fill: "#4c6ef5" });
      h.dataset.handle = "1";
      h.style.cursor = "nwse-resize";
      svg.appendChild(h);
    }
  }
  save();
}

svg.addEventListener("pointerdown", e => {
  const p = pt(e);
  svg.setPointerCapture(e.pointerId);
  if (e.target.dataset.handle) { drag = { mode: "resize", s: shapes.find(s => s.id === sel) }; return; }
  const id = e.target.dataset && e.target.dataset.id;
  if (tool === "select") {
    sel = id || null;
    const s = shapes.find(s => s.id === sel);
    if (s) drag = { mode: "move", s, dx: p.x - s.x, dy: p.y - s.y };
    render();
    return;
  }
  const fill = document.getElementById("fill").value;
  if (tool === "text") {
    const text = prompt("text?");
    if (!text) return;
    const s = { id: uid(), type: "text", x: p.x, y: p.y, h: 28, w: text.length * 16, fill, text };
    shapes.push(s); sel = s.id; setTool("select"); render();
    return;
  }
  const s = { id: uid(), type: tool, x: p.x, y: p.y, w: 1, h: 1, fill, ox: p.x, oy: p.y };
  shapes.push(s); sel = s.id;
  drag = { mode: "draw", s };
  render();
});

svg.addEventListener("pointermove", e => {
  if (!drag) return;
  const p = pt(e), s = drag.s;
  if (drag.mode === "move") { s.x = p.x - drag.dx; s.y = p.y - drag.dy; }
  else if (drag.mode === "resize") { s.w = Math.max(4, p.x - s.x); s.h = Math.max(4, p.y - s.y); if (s.type === "text") s.w = s.text.length * s.h * 0.55; }
  else { s.x = Math.min(p.x, s.ox); s.y = Math.min(p.y, s.oy); s.w = Math.max(1, Math.abs(p.x - s.ox)); s.h = Math.max(1, Math.abs(p.y - s.oy)); }
  render();
});

const end = () => {
  if (drag && drag.mode === "draw") {
    delete drag.s.ox; delete drag.s.oy;
    if (drag.s.w < 4 && drag.s.h < 4) { drag.s.w = 80; drag.s.h = 60; }
    setTool("select");
    render();
  }
  drag = null;
};
svg.addEventListener("pointerup", end);
svg.addEventListener("pointercancel", end);

function setTool(t) {
  tool = t;
  document.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("on", b.dataset.tool === t));
}
document.querySelectorAll("[data-tool]").forEach(b => b.addEventListener("click", () => setTool(b.dataset.tool)));

function del() { shapes = shapes.filter(s => s.id !== sel); sel = null; render(); }
document.getElementById("del").addEventListener("click", del);
document.addEventListener("keydown", e => { if ((e.key === "Delete" || e.key === "Backspace") && sel) del(); });
document.getElementById("clear").addEventListener("click", () => { if (confirm("clear the canvas?")) { shapes = []; sel = null; render(); } });
document.getElementById("fill").addEventListener("input", e => {
  const s = shapes.find(s => s.id === sel);
  if (s) { s.fill = e.target.value; render(); }
});

function toSvg() {
  const w = svg.clientWidth, h = svg.clientHeight;
  const body = shapes.map(s => {
    if (s.type === "rect") return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="${esc(s.fill)}"/>`;
    if (s.type === "ellipse") return `<ellipse cx="${s.x + s.w / 2}" cy="${s.y + s.h / 2}" rx="${s.w / 2}" ry="${s.h / 2}" fill="${esc(s.fill)}"/>`;
    return `<text x="${s.x}" y="${s.y + s.h}" font-size="${s.h}" font-family="system-ui,sans-serif" fill="${esc(s.fill)}">${esc(s.text)}</text>`;
  }).join("\n");
  return `<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n<rect width="100%" height="100%" fill="#fff"/>\n${body}\n</svg>\n`;
}

function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
document.getElementById("svg").addEventListener("click", () => download("protofigma.svg", toSvg(), "image/svg+xml"));
document.getElementById("json").addEventListener("click", () => download("protofigma.json", JSON.stringify(shapes, null, 2), "application/json"));
document.getElementById("imp").addEventListener("click", () => document.getElementById("file").click());
document.getElementById("file").addEventListener("change", async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d)) throw new Error("not an array");
    shapes = d.filter(s => s && ["rect", "ellipse", "text"].includes(s.type)).map(s => ({ ...s, id: uid() }));
    sel = null; render();
  } catch (err) { alert("couldn't read that file: " + err.message); }
  e.target.value = "";
});
document.getElementById("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent("sketching on protofigma, a tiny vector canvas https://protofigma.bisks.net/");

render();
