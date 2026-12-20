// Generates public/og.png: a strip of themed-week bars on a dark calendar.
//   npm install @resvg/resvg-js --no-save && node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const rows = [["catoid week", "#e6b566", 0], ["chimera vocal synth week", "#e6b566", 1], ["polyhedra week", "#e6b566", 2], ["riemann week", "#e6b566", 3], ["erosion week", "#8fb8de", 4], ["vulpoid week", "#e6b566", 5], ["fleshoid week", "#e6b566", 6], ["bosch week?", "#7fc29b", 7]];
let bars = "";
rows.forEach(([t, c, i]) => {
  const x = 60 + i * 62, y = 270 + i * 40;
  bars += `<rect x="${x}" y="${y}" width="360" height="30" rx="6" fill="${c}" opacity="${i === 7 ? 0.6 : 0.95}"/><text x="${x + 12}" y="${y + 21}" font-family="sans-serif" font-size="18" font-weight="700" fill="#12100f">${t}</text>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#12100f"/>
<text x="60" y="130" font-family="sans-serif" font-size="84" font-weight="800" fill="#e8e0d4">themeweeks</text>
<text x="60" y="190" font-family="sans-serif" font-size="30" fill="#9a8f80">whatever takes off becomes the theme of the week</text>
<text x="60" y="235" font-family="sans-serif" font-size="22" fill="#e6b566">themeweeks.bisks.net</text>${bars}</svg>`;
const png = new Resvg(svg).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
