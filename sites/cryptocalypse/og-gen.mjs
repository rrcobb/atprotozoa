// Generates public/og.png. Needs @resvg/resvg-js (borrowed from sites/poastclock's node_modules).
import { createRequire } from "node:module";
import { writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const require = createRequire(new URL("../poastclock/", import.meta.url));
const { Resvg } = require("@resvg/resvg-js");
const font = fileURLToPath(new URL("../poastclock/fonts/JetBrainsMono.ttf", import.meta.url));
const ticks = Array.from({ length: 60 }, (_, i) => {
  const a = (i * 6 - 90) * Math.PI / 180, r1 = i % 5 ? 200 : 188, r2 = 212;
  return `<line x1="${(r1*Math.cos(a)).toFixed(1)}" y1="${(r1*Math.sin(a)).toFixed(1)}" x2="${(r2*Math.cos(a)).toFixed(1)}" y2="${(r2*Math.sin(a)).toFixed(1)}" stroke="${i%5?"#444":"#9a978c"}" stroke-width="${i%5?2:4}"/>`;
}).join("");
const a = (342 - 90) * Math.PI / 180;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="JetBrains Mono">
<rect width="1200" height="630" fill="#0c0c0e"/>
<g transform="translate(900 315)"><circle r="225" fill="#141417" stroke="#2a2a2e" stroke-width="4"/>${ticks}
<path d="M ${(220*Math.cos(a)).toFixed(1)} ${(220*Math.sin(a)).toFixed(1)} A 220 220 0 0 1 0 -220" fill="none" stroke="#ff4d4d" stroke-width="10" stroke-linecap="round"/>
<line x1="0" y1="0" x2="${(170*Math.cos(a)).toFixed(1)}" y2="${(170*Math.sin(a)).toFixed(1)}" stroke="#f2f0ea" stroke-width="7" stroke-linecap="round"/><circle r="10" fill="#f2f0ea"/></g>
<text x="60" y="230" font-size="72" font-weight="700" fill="#f2f0ea">cryptocalypse</text>
<text x="60" y="290" font-size="30" fill="#9a978c">a doomsday clock for</text>
<text x="60" y="330" font-size="30" fill="#9a978c">classical cryptography</text>
<text x="60" y="440" font-size="56" font-weight="700" fill="#ff4d4d">4 min to midnight</text>
<text x="60" y="500" font-size="24" fill="#9a978c">scored live from the bluesky firehose</text>
<text x="60" y="570" font-size="24" fill="#9a978c">cryptocalypse.bisks.net</text></svg>`;
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)),
  new Resvg(svg, { font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng());
