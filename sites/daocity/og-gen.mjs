// Generates public/og.png (needs: npm install @resvg/resvg-js --no-save).
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const els = ["#4fae5f", "#ef5b3c", "#c79a4a", "#b9c4d6", "#4aa3e0"];
let cells = "";
for (let i = 0; i < 5; i++) {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  const x = 860 + 170 * Math.cos(a), y = 315 + 170 * Math.sin(a);
  const b = -Math.PI / 2 + (((i + 1) % 5) * 2 * Math.PI) / 5;
  cells += `<line x1="${x}" y1="${y}" x2="${860 + 170 * Math.cos(b)}" y2="${315 + 170 * Math.sin(b)}" stroke="#e3b64f" stroke-width="4"/>`;
}
for (let i = 0; i < 5; i++) {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  cells += `<circle cx="${860 + 170 * Math.cos(a)}" cy="${315 + 170 * Math.sin(a)}" r="34" fill="${els[i]}"/>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="#14120e"/>
<polygon points="0,330 150,120 300,330" fill="#5a4c35"/><polygon points="120,330 330,170 520,330" fill="#6b5a3f"/>
<rect y="330" width="560" height="300" fill="#1d4a6b"/>
<rect x="150" y="270" width="60" height="60" fill="#e3b64f"/><rect x="230" y="285" width="50" height="45" fill="#ef5b3c"/>
<text x="60" y="440" font-family="sans-serif" font-size="110" font-weight="700" fill="#f1e8d2">☯ dao city</text>
<text x="60" y="510" font-family="sans-serif" font-size="38" fill="#a39a82">a feng shui city builder</text>
${cells}
</svg>`;
const png = new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
