// Generates public/og.png.  npm install @resvg/resvg-js --no-save ; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const cards = [
  { x: 690, y: 90, r: -6, fill: "#f4efe1", ink: "#1b1a17" },
  { x: 740, y: 190, r: 4, fill: "#0c1220", ink: "#e7ecf5" },
  { x: 700, y: 330, r: -2, fill: "#031207", ink: "#7dff9b" },
].map((c) => `<g transform="rotate(${c.r} ${c.x + 190} ${c.y + 90})"><rect x="${c.x}" y="${c.y}" width="380" height="180" rx="14" fill="${c.fill}"/>
<circle cx="${c.x + 36}" cy="${c.y + 40}" r="20" fill="${c.ink}" opacity=".8"/>
<rect x="${c.x + 70}" y="${c.y + 28}" width="150" height="12" rx="6" fill="${c.ink}"/><rect x="${c.x + 70}" y="${c.y + 48}" width="100" height="9" rx="4" fill="${c.ink}" opacity=".5"/>
<rect x="${c.x + 24}" y="${c.y + 90}" width="320" height="12" rx="6" fill="${c.ink}" opacity=".8"/><rect x="${c.x + 24}" y="${c.y + 114}" width="250" height="12" rx="6" fill="${c.ink}" opacity=".8"/></g>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#0c0c0f"/>${cards}
  <text x="60" y="270" font-family="JetBrains Mono" font-weight="800" font-size="84" fill="#8ab4ff">post</text>
  <text x="60" y="355" font-family="JetBrains Mono" font-weight="800" font-size="84" fill="#f0f0f4">tile</text>
  <text x="60" y="425" font-family="JetBrains Mono" font-size="24" fill="#9a9aa8">a bluesky post, as a</text>
  <text x="60" y="458" font-family="JetBrains Mono" font-size="24" fill="#9a9aa8">downloadable web tile.</text>
  <text x="60" y="570" font-family="JetBrains Mono" font-weight="700" font-size="22" fill="#9a9aa8">posttile.bisks.net</text>
</svg>`;
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
writeFileSync(here("./public/og.png"), new Resvg(svg, { font: { fontFiles: [here("./fonts/JetBrainsMono.ttf")], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng());
