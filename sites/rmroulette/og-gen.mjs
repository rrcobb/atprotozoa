// Generates public/og.png (copied from sites/blockquorum/og-gen.mjs, adapted).
//   npm install @resvg/resvg-js --no-save ; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const BG = "#0b0f0b", FG = "#d7ecd7", DIM = "#7f9a7f", RED = "#ff5a4a", GREEN = "#7fe08a", PANEL = "#111812", EDGE = "#233023";
const lines = [
  [GREEN, "$ timeout 30 rm -rf /tmp/scratch"], [FG, "removed 100% (400 MB)"], [GREEN, "✓ survived."],
  [GREEN, "$ timeout 30 rm -rf ~/Documents"], [FG, "removed 54% (55 GB)"], [DIM, "🩹 taxes, 2019 through 2025."],
  [GREEN, "$ timeout 30 rm -rf /lib"], [RED, "kernel panic - not syncing."],
];
const body = lines.map(([c, t], i) => `<text x="70" y="${290 + i * 36}" font-family="JetBrains Mono" font-size="22" fill="${c}">${t.replace(/&/g, "&amp;")}</text>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <text x="64" y="130" font-family="JetBrains Mono" font-weight="800" font-size="72" fill="${RED}">rm<tspan fill="${FG}">roulette</tspan></text>
  <text x="64" y="185" font-family="JetBrains Mono" font-size="26" fill="${DIM}">timeout 30 rm -rf $randompath</text>
  <text x="64" y="225" font-family="JetBrains Mono" font-size="22" fill="${DIM}">fake mode, or live mode on your own PDS</text>
  <rect x="40" y="250" width="1120" height="330" rx="14" fill="${PANEL}" stroke="${EDGE}" stroke-width="2"/>
  ${body}
  <text x="1130" y="610" text-anchor="end" font-family="JetBrains Mono" font-weight="700" font-size="20" fill="${GREEN}">rmroulette.bisks.net</text>
</svg>`;
const fontPath = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const png = new Resvg(svg, { fitTo: { mode: "width", value: W }, font: { fontFiles: [fontPath], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
const out = new URL("./public/og.png", import.meta.url).pathname;
writeFileSync(out, png);
console.log("wrote", out, png.length);
