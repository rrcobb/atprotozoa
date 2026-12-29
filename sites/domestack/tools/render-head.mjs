// Renders the head via a fake canvas that emits SVG, then rasterises with resvg.
//   node tools/render-head.mjs [out.png]
import "../public/head.js";
import { Resvg } from "../../../node_modules/.pnpm/@resvg+resvg-js@2.6.2/node_modules/@resvg/resvg-js/index.js";
import { writeFileSync } from "node:fs";
const { drawHead, headPoly } = globalThis.DomeHead;
const W = 800, H = 720;
let defs = "", body = "", gid = 0;
const f = n => +n.toFixed(2);
function fake() {
  let d = "", st = [], cur = { fillStyle: "#000", strokeStyle: "#000", lineWidth: 1, globalAlpha: 1, lineCap: "butt" };
  const paint = (v) => {
    if (typeof v === "string") return v;
    return `url(#${v.id})`;
  };
  const add = (s) => { d += s; };
  const ell = (x, y, rx, ry, rot, a0, a1) => {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = a0 + (a1 - a0) * i / 40, px = Math.cos(t) * rx, py = Math.sin(t) * ry;
      pts.push([x + px * Math.cos(rot) - py * Math.sin(rot), y + px * Math.sin(rot) + py * Math.cos(rot)]);
    }
    return pts;
  };
  const c = {
    get fillStyle() { return cur.fillStyle; }, set fillStyle(v) { cur.fillStyle = v; },
    get strokeStyle() { return cur.strokeStyle; }, set strokeStyle(v) { cur.strokeStyle = v; },
    get lineWidth() { return cur.lineWidth; }, set lineWidth(v) { cur.lineWidth = v; },
    get lineCap() { return cur.lineCap; }, set lineCap(v) { cur.lineCap = v; },
    get globalAlpha() { return cur.globalAlpha; }, set globalAlpha(v) { cur.globalAlpha = v; },
    save() { st.push({ ...cur }); }, restore() { cur = st.pop(); },
    beginPath() { d = ""; }, closePath() { add("Z"); },
    moveTo(x, y) { add(`M${f(x)} ${f(y)}`); }, lineTo(x, y) { add(`L${f(x)} ${f(y)}`); },
    quadraticCurveTo(a, b, x, y) { add(`Q${f(a)} ${f(b)} ${f(x)} ${f(y)}`); },
    arc(x, y, r, a0, a1) { c.ellipse(x, y, r, r, 0, a0, a1); },
    ellipse(x, y, rx, ry, rot, a0, a1) { add(ell(x, y, rx, ry, rot, a0, a1).map((p, i) => `${i ? "L" : "M"}${f(p[0])} ${f(p[1])}`).join("") + "Z"); },
    createLinearGradient(x0, y0, x1, y1) {
      const g = { id: "g" + gid++, stops: [], addColorStop(o, col) { this.stops.push([o, col]); } };
      g.def = () => `<linearGradient id="${g.id}" gradientUnits="userSpaceOnUse" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}">${g.stops.map(s => `<stop offset="${s[0]}" stop-color="${s[1]}"/>`).join("")}</linearGradient>`;
      return g;
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const g = { id: "g" + gid++, stops: [], addColorStop(o, col) { this.stops.push([o, col]); } };
      g.def = () => `<radialGradient id="${g.id}" gradientUnits="userSpaceOnUse" cx="${x1}" cy="${y1}" r="${r1}" fx="${x0}" fy="${y0}">${g.stops.map(s => `<stop offset="${s[0]}" stop-color="${s[1]}"/>`).join("")}</radialGradient>`;
      return g;
    },
    fill() { if (typeof cur.fillStyle !== "string") defs += cur.fillStyle.def(); body += `<path d="${d}" fill="${paint(cur.fillStyle)}" opacity="${cur.globalAlpha}"/>`; },
    stroke() { body += `<path d="${d}" fill="none" stroke="${paint(cur.strokeStyle)}" stroke-width="${cur.lineWidth}" stroke-linecap="${cur.lineCap}" opacity="${cur.globalAlpha}"/>`; },
  };
  return c;
}
const ctx = fake();
body += `<rect width="${W}" height="${H}" fill="#8ec9e8"/>`;
drawHead(ctx);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${defs}</defs>${body}</svg>`;
const out = process.argv[2] || "/tmp/head.png";
writeFileSync(out, new Resvg(svg).render().asPng());
console.log("wrote", out, "poly pts", headPoly().length);
