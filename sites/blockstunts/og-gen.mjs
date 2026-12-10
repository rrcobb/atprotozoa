// Generates public/og.png: a headless render of the game's own view (og-frame.png,
// produced by running render.js under node) with a flat-shaded car and title on top.
//   npm install @resvg/resvg-js --no-save   # one-time
//   node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const frame = readFileSync(here("./og-frame.png")).toString("base64");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <image href="data:image/png;base64,${frame}" x="0" y="0" width="1200" height="675" preserveAspectRatio="xMidYMid slice"/>
  <polygon points="470,610 730,610 700,520 500,520" fill="#e8382c"/>
  <polygon points="530,520 670,520 650,470 550,470" fill="#b82a21"/>
  <polygon points="545,520 655,520 645,485 555,485" fill="#1e3246"/>
  <rect x="440" y="565" width="70" height="50" fill="#1a1a1e"/><rect x="690" y="565" width="70" height="50" fill="#1a1a1e"/>
  <rect x="505" y="455" width="190" height="14" fill="#8a1f18"/>
  <rect x="0" y="0" width="1200" height="150" fill="#000" opacity="0.55"/>
  <text x="48" y="92" font-family="JetBrains Mono" font-size="72" font-weight="bold" fill="#ffd23c">blockstunts</text>
  <text x="48" y="130" font-family="JetBrains Mono" font-size="28" fill="#e8f1ff">STUNTS (1991) on a 4x-res voxel world</text>
</svg>`;
const png = new Resvg(svg, { font: { fontFiles: [here("../spoton/fonts/JetBrainsMono.ttf")], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(here("./public/og.png"), png);
