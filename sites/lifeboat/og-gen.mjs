// Generates public/og.png — the Open Graph card for lifeboat. Same recipe as
// sites/backscroll/og-gen.mjs: hand-drawn SVG rasterised with @resvg/resvg-js.
//   npm install @resvg/resvg-js --no-save && node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const BG = "#0e1a22", FG = "#e4f1f6", DIM = "#8aa9b6", ACCENT = "#ff8a4c", OK = "#6fd49a";
let stack = "";
for (let i = 0; i < 6; i++) {
  stack += `<rect x="${760 + i * 6}" y="${120 + i * 38}" width="340" height="30" rx="8" fill="#13242e" stroke="#78c8e6" stroke-opacity="0.35"/>
  <rect x="${776 + i * 6}" y="${131 + i * 38}" width="${180 + ((i * 53) % 110)}" height="8" rx="4" fill="${DIM}" opacity="0.6"/>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <path d="M0 520 Q150 490 300 520 T600 520 T900 520 T1200 520 V630 H0Z" fill="#13242e"/>
  ${stack}
  <path d="M700 440 H980 L940 500 H740Z" fill="${ACCENT}"/>
  <path d="M840 440 V360 L900 440Z" fill="${FG}" opacity="0.9"/>
  <circle cx="1060" cy="470" r="26" fill="${OK}"/>
  <path d="M1048 470 l9 9 l16 -18" stroke="${BG}" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="64" y="188" font-family="JetBrains Mono" font-weight="800" font-size="72" fill="${FG}">lifeboat</text>
  <text x="64" y="232" font-family="JetBrains Mono" font-size="22" fill="${ACCENT}">back up your Bluesky account</text>
  <text x="64" y="304" font-family="JetBrains Mono" font-size="19" fill="${DIM}">One file with every post, like and follow,</text>
  <text x="64" y="332" font-family="JetBrains Mono" font-size="19" fill="${DIM}">plus a checklist that proves the copy is</text>
  <text x="64" y="360" font-family="JetBrains Mono" font-size="19" fill="${DIM}">complete. Nothing leaves your browser.</text>
  <text x="64" y="560" font-family="JetBrains Mono" font-weight="700" font-size="22" fill="${FG}">lifeboat.bisks.net</text>
</svg>`;
const fontPath = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const png = new Resvg(svg, { fitTo: { mode: "width", value: W }, font: { fontFiles: [fontPath], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(new URL("./public/og.png", import.meta.url), png);
console.log("wrote og.png", png.length);
