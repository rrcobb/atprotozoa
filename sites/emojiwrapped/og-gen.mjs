// Generates public/og.png (copy of the yearwrap recipe: SVG -> @resvg/resvg-js).
//   npm install @resvg/resvg-js --no-save && node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
// Emoji glyphs need a color font, which resvg doesn't ship, so the card draws faces as shapes.
const faces = ["#ff7ab8", "#7ad7ff", "#ffd166", "#9be564", "#b79cff", "#ff9f6b"].map((c, i) => {
  const cx = 700 + (i % 3) * 140, cy = 200 + Math.floor(i / 3) * 150;
  return `<circle cx="${cx}" cy="${cy}" r="55" fill="${c}"/><circle cx="${cx - 18}" cy="${cy - 12}" r="8" fill="#120f1f"/><circle cx="${cx + 18}" cy="${cy - 12}" r="8" fill="#120f1f"/><path d="M${cx - 25} ${cy + 18} q25 ${i % 2 ? 24 : -18} 50 0" stroke="#120f1f" stroke-width="7" fill="none" stroke-linecap="round"/>`;
}).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><defs><radialGradient id="g" cx="80%" cy="0%" r="100%"><stop offset="0" stop-color="#2a1d4d"/><stop offset="1" stop-color="#120f1f"/></radialGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/>
<text x="70" y="260" font-family="sans-serif" font-weight="800" font-size="96" fill="#eee8ff">emoji<tspan fill="#ff7ab8">wrapped</tspan></text>
<text x="74" y="330" font-family="sans-serif" font-size="34" fill="#9a90bd">your bluesky year,</text>
<text x="74" y="378" font-family="sans-serif" font-size="34" fill="#9a90bd">told entirely in emoji</text>
<text x="74" y="560" font-family="sans-serif" font-size="26" fill="#7ad7ff">emojiwrapped.bisks.net</text>${faces}</svg>`;
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), new Resvg(svg).render().asPng());
