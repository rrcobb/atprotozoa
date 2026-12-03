// Generates public/og.png. Same recipe as sites/onlythelonely/og-gen.mjs.
//   npm install @resvg/resvg-js --no-save ; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const W = 1200, H = 630;
let wedges = "";
const cols = ["#ff5a5f", "#1f2937", "#ffd166", "#1f2937", "#06d6a0", "#1f2937", "#4cc9f0", "#1f2937"];
const cx = 900, cy = 315, R = 230;
for (let i = 0; i < 8; i++) {
  const a0 = (i / 8) * 2 * Math.PI, a1 = ((i + 1) / 8) * 2 * Math.PI;
  const p = (a) => `${(cx + R * Math.cos(a)).toFixed(1)} ${(cy + R * Math.sin(a)).toFixed(1)}`;
  wedges += `<path d="M${cx} ${cy} L${p(a0)} A${R} ${R} 0 0 1 ${p(a1)} Z" fill="${cols[i]}" stroke="#0b0b0d" stroke-width="4"/>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#0b0b0d"/>
  ${wedges}<circle cx="${cx}" cy="${cy}" r="34" fill="#0b0b0d"/>
  <path d="M${cx} ${cy - R - 14} l-18 -34 h36 z" fill="#f2f2f2"/>
  <text x="70" y="120" font-family="JetBrains Mono" font-weight="700" font-size="24" fill="#ffd166">singularity time capsule</text>
  <text x="70" y="290" font-family="JetBrains Mono" font-weight="700" font-size="76" fill="#f2f2f2">news cycle</text>
  <text x="70" y="375" font-family="JetBrains Mono" font-weight="700" font-size="76" fill="#f2f2f2">roulette</text>
  <text x="70" y="440" font-family="JetBrains Mono" font-size="26" fill="#9a9aa2">spin. get a week of 2026.</text>
  <text x="70" y="570" font-family="JetBrains Mono" font-size="26" fill="#4a4a52">newsroulette.bisks.net</text>
</svg>`;
const r = new Resvg(svg, { fitTo: { mode: "width", value: W }, font: { fontFiles: [fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url))], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } });
const png = r.render().asPng();
writeFileSync(new URL("./public/og.png", import.meta.url).pathname, png);
console.log("wrote og.png", png.length);
