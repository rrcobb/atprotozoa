// Generates public/og.png — laser-show preview card (SVG rasterised by resvg).
//   node og-gen.mjs   (resvg is borrowed from ../lasercats/node_modules)
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(new URL("../lasercats/", import.meta.url));
const { Resvg } = require("@resvg/resvg-js");
const cols = ["#ff3b6b", "#ffb13b", "#7dff3b", "#3bffd9", "#3b7dff", "#c63bff"];
const beams = cols.map((c, i) => {
  const x = 80 + i * 210, y = i % 2 ? 40 : 0;
  return `<line x1="${x}" y1="${y}" x2="600" y2="300" stroke="${c}" stroke-width="5" opacity=".9" filter="url(#g)"/>
  <line x1="600" y1="300" x2="${1200 - x}" y2="${520 + (i % 3) * 40}" stroke="${c}" stroke-width="3" opacity=".6" filter="url(#g)"/>`;
}).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><filter id="g"><feGaussianBlur stdDeviation="3"/></filter>
<linearGradient id="fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a1230"/><stop offset="1" stop-color="#05030a"/></linearGradient></defs>
<rect width="1200" height="630" fill="#05030a"/><rect y="360" width="1200" height="270" fill="url(#fl)"/>
${beams}
<rect x="520" y="220" width="130" height="130" fill="#10101a" stroke="#fff" stroke-width="3" transform="rotate(-8 585 285)"/>
<circle cx="640" cy="290" r="78" fill="#10101a" stroke="#9ff" stroke-width="3"/>
<text x="600" y="560" text-anchor="middle" font-family="JetBrains Mono" font-weight="800" font-size="64" fill="#fff">AI DEMOSCENE</text>
<text x="600" y="600" text-anchor="middle" font-family="JetBrains Mono" font-size="22" fill="#b8a9c9">demoscene.bisks.net</text>
</svg>`;
const png = new Resvg(svg, { font: { fontFiles: [new URL("../lasercats/fonts/JetBrainsMono.ttf", import.meta.url).pathname], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(new URL("./public/og.png", import.meta.url), png);
