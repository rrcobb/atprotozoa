// Generates public/og.png, the Open Graph card. Same recipe as
// sites/duohaunt/og-gen.mjs (resvg + bundled font). Run: node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const COLORS = ["#ff5d73", "#ff9f43", "#ffd93d", "#6bcb77", "#38d6c4", "#4d96ff", "#9b6bff", "#ff6bd6"];
const names = [["aria", [0, 3, 5]], ["bo", [1]], ["cass", [2, 4, 6, 7]], ["dev", []]];

let cards = "";
names.forEach(([n, ds], i) => {
  const x = 80 + (i % 2) * 540, y = 250 + Math.floor(i / 2) * 170;
  cards += `<rect x="${x}" y="${y}" width="500" height="140" rx="20" fill="#1e1b2b" stroke="#332f47" stroke-width="2"/>
  <circle cx="${x + 60}" cy="${y + 50}" r="30" fill="${COLORS[(i * 3) % 8]}" opacity=".35"/>
  <text x="${x + 110}" y="${y + 62}" font-size="36" fill="#ece9f7" font-family="JetBrains Mono">@${n}</text>`;
  ds.forEach((d, j) => { cards += `<circle cx="${x + 44 + j * 44}" cy="${y + 105}" r="16" fill="${COLORS[d]}"/>`; });
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="#14121c"/>
<text x="80" y="130" font-size="92" font-weight="700" fill="#ece9f7" font-family="JetBrains Mono">pfpswap</text>
<text x="80" y="190" font-size="32" fill="#9a94b5" font-family="JetBrains Mono">add your name. drop a dot when you draw someone.</text>
${cards}
<text x="80" y="600" font-size="26" fill="#ffb84d" font-family="JetBrains Mono">pfpswap.bisks.net</text>
</svg>`;
const png = new Resvg(svg, { font: { fontFiles: [fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url))], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
