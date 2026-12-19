// Generates public/og.png (1200x630) with @resvg/resvg-js; font bundled in ./fonts.
//   node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#56d2c2"/><stop offset="1" stop-color="#ff8a5c"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="#0d1117"/>
  <text x="70" y="130" font-family="JetBrains Mono" font-weight="700" font-size="84" fill="url(#t)">norvidity</text>
  <text x="70" y="180" font-family="JetBrains Mono" font-size="26" fill="#8b96a5">how much does your text read like norvid-studies?</text>
  <rect x="70" y="230" width="1060" height="300" rx="16" fill="#151b23" stroke="#2a3441"/>
  <text x="110" y="360" font-family="JetBrains Mono" font-weight="700" font-size="130" fill="#56d2c2">96%</text>
  <text x="440" y="340" font-family="JetBrains Mono" font-size="26" fill="#e6edf3">do you think this is different than</text>
  <text x="440" y="380" font-family="JetBrains Mono" font-size="26" fill="#e6edf3">lacking the terminology to express</text>
  <rect x="110" y="440" width="980" height="14" rx="7" fill="#1c2430"/>
  <rect x="110" y="440" width="940" height="14" rx="7" fill="url(#t)"/>
  <text x="110" y="500" font-family="JetBrains Mono" font-size="22" fill="#8b96a5">scan any handle · find their norvidest post · climb the board</text>
  <text x="70" y="590" font-family="JetBrains Mono" font-size="24" fill="#8b96a5">norvidity.bisks.net</text>
</svg>`;
const font = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const png = new Resvg(svg, { font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
