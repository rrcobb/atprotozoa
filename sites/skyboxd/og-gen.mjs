// Generates public/og.png, the Open Graph card. Needs @resvg/resvg-js
// (`npm install @resvg/resvg-js --no-save`); run `node og-gen.mjs`.
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const posters = [["#3a2a5c", "#1c1233"], ["#5c2a2a", "#2e1212"], ["#1f4d5c", "#0f2630"], ["#5c4a1f", "#2e260f"], ["#2a5c3a", "#12331c"]];
let cards = "", defs = "";
posters.forEach(([a, b], i) => {
  const x = 640 + i * 100, y = 120 + (i % 2) * 40, rot = (i - 2) * 4;
  defs += `<linearGradient id="p${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  cards += `<g transform="rotate(${rot} ${x + 70} ${y + 150})"><rect x="${x}" y="${y}" width="140" height="300" rx="8" fill="url(#p${i})" stroke="#2c3640" stroke-width="2"/><text x="${x + 70}" y="${y + 275}" font-size="26" fill="#ff8000" text-anchor="middle" font-family="sans-serif">★★★½</text></g>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>${defs}</defs>
<rect width="${W}" height="${H}" fill="#14181c"/>
${cards}
<text x="70" y="270" font-size="120" font-weight="800" fill="#e8eef2" font-family="sans-serif">skyboxd</text>
<circle cx="90" cy="320" r="18" fill="#ff8000"/><circle cx="138" cy="320" r="18" fill="#00e054"/><circle cx="186" cy="320" r="18" fill="#40bcf4"/>
<text x="70" y="410" font-size="36" fill="#8a98a5" font-family="sans-serif">a film diary on atproto</text>
<text x="70" y="460" font-size="28" fill="#8a98a5" font-family="sans-serif">your logs live in your own PDS</text>
<text x="70" y="570" font-size="26" fill="#40bcf4" font-family="sans-serif">skyboxd.bisks.net</text>
</svg>`;
const png = new Resvg(svg, { fitTo: { mode: "width", value: W }, font: { loadSystemFonts: true } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
