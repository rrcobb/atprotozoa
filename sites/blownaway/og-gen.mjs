// Generates public/og.png: two bar rows (threads started / posts within).
//   npm install @resvg/resvg-js --no-save ; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
let bars = "";
for (let i = 0; i < 48; i++) {
  const a = rand() < 0.35 ? 20 + rand() * 60 : 0, b = rand() < 0.7 ? 15 + rand() * 120 : 0;
  bars += `<rect x="${60 + i * 23}" y="${350 - a}" width="18" height="${a}" fill="#9ad1ff"/><rect x="${60 + i * 23}" y="${560 - b}" width="18" height="${b}" fill="#f0b45a"/>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#0e1116"/>
<text x="60" y="110" font-family="monospace" font-size="72" font-weight="700" fill="#9ad1ff">blownaway</text>
<text x="60" y="170" font-family="monospace" font-size="28" fill="#8b97a8">"blown away by modern computing", charted</text>${bars}</svg>`;
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), new Resvg(svg).render().asPng());
