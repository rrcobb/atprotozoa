// Generates public/og.png (copy of the backscroll recipe: SVG -> @resvg/resvg-js).
//   npm install @resvg/resvg-js --no-save && node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const heights = [20,12,8,5,4,8,22,40,55,70,80,90,100,92,85,88,95,80,70,75,85,92,60,35];
const bars = heights.map((h, i) => `<rect x="${620 + i * 22}" y="${480 - h * 3.4}" width="16" height="${h * 3.4}" rx="4" fill="${i === 12 ? "#ff7ab8" : "#6a5bb0"}"/>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><defs><radialGradient id="g" cx="80%" cy="0%" r="100%"><stop offset="0" stop-color="#2a1d4d"/><stop offset="1" stop-color="#120f1f"/></radialGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/>
<text x="70" y="260" font-family="sans-serif" font-weight="800" font-size="110" fill="#eee8ff">year<tspan fill="#ff7ab8">wrap</tspan></text>
<text x="74" y="330" font-family="sans-serif" font-size="34" fill="#9a90bd">your atproto year in review,</text>
<text x="74" y="378" font-family="sans-serif" font-size="34" fill="#9a90bd">graded on several silly dimensions</text>
<text x="74" y="560" font-family="sans-serif" font-size="26" fill="#7ad7ff">yearwrap.bisks.net</text>${bars}</svg>`;
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), new Resvg(svg).render().asPng());
