// Generates public/og.png (bricks + sound rings) with @resvg/resvg-js.
//   npm install @resvg/resvg-js --no-save; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const brick = (x, y, studs, c) => `<rect x="${x}" y="${y}" width="${studs*100}" height="84" rx="6" fill="${c}"/>` +
  Array.from({length: studs}, (_, i) => `<rect x="${x+i*100+22}" y="${y-16}" width="56" height="18" rx="5" fill="${c}" opacity=".8"/>`).join("");
const rings = [60, 110, 160, 210].map((r, i) => `<circle cx="760" cy="260" r="${r}" fill="none" stroke="#ffd23f" stroke-width="4" opacity="${.7 - i*.15}"/>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#14161c"/>${rings}
${brick(560,420,4,"#e3000b")}${brick(660,336,2,"#0055bf")}${brick(860,336,1,"#f2cd37")}${brick(100,500,3,"#237841")}
<text x="80" y="170" font-family="sans-serif" font-weight="700" font-size="96" fill="#f1f3f8">clickbrick</text>
<text x="80" y="235" font-family="sans-serif" font-size="36" fill="#9aa3b5">snap synthesized bricks together</text></svg>`;
const png = new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
