// Renders public/og.png (1200x630) from an SVG. Needs @resvg/resvg-js (see sites/receipts/node_modules).
import { Resvg } from "/opt/atprotozoa/sites/receipts/node_modules/@resvg/resvg-js/index.js";
import { writeFileSync } from "node:fs";
let stars = "";
let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 700; i++) {
  const a = r() * 6.283 * 2 + Math.log(1 + (r() ** 0.7) * 6) * 2.2, rad = (r() ** 0.7) * 230;
  const arm = Math.floor(r() * 2) * Math.PI;
  const x = 850 + Math.cos(a + arm) * rad * 1.1, y = 315 + Math.sin(a + arm) * rad * 0.6;
  stars += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(0.6 + r() * 1.4).toFixed(1)}" fill="${r() < 0.6 ? "#9cc8ff" : "#ffd29a"}" opacity="${(0.4 + r() * 0.6).toFixed(2)}"/>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#070914"/>${stars}
<circle cx="850" cy="315" r="30" fill="#ffd29a" opacity=".8"/>
<text x="70" y="270" font-family="sans-serif" font-size="92" font-weight="800" fill="#e8e6f5">plume</text>
<text x="70" y="370" font-family="sans-serif" font-size="92" font-weight="800" fill="#ff7eb6">for galaxies</text>
<text x="70" y="450" font-family="sans-serif" font-size="32" fill="#9a97b8">be a galaxy. swipe galaxies. maybe merge.</text></svg>`;
writeFileSync(new URL("./public/og.png", import.meta.url), new Resvg(svg).render().asPng());
