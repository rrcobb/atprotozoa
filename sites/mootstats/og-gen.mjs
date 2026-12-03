// Generates public/og.png. Needs @resvg/resvg-js (npm install @resvg/resvg-js --no-save)
// and a font in ../kevinmoot/fonts.
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const years = [["2023", 120], ["2024", 260], ["2025", 340], ["2026", 190]];
let bars = "";
years.forEach(([y, n], i) => {
  const yy = 290 + i * 54;
  bars += `<text x="80" y="${yy + 28}" font-family="JetBrains Mono" font-size="26" fill="#8b949e">${y}</text><rect x="180" y="${yy}" width="${n * 2}" height="38" rx="4" fill="#388bfd"/>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="#0d1117"/>
<text x="80" y="150" font-family="JetBrains Mono" font-size="84" font-weight="700" fill="#e6edf3">mootstats</text>
<text x="80" y="215" font-family="JetBrains Mono" font-size="32" fill="#8b949e">your moots, by the numbers</text>
${bars}
<text x="80" y="580" font-family="JetBrains Mono" font-size="26" fill="#79c0ff">mootstats.bisks.net</text>
</svg>`;
const font = fileURLToPath(new URL("../kevinmoot/fonts/JetBrainsMono.ttf", import.meta.url));
const png = new Resvg(svg, { font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
