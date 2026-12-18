// Generates public/og.png — the Open Graph card for simpack. Hand-drawn SVG
// rasterised with @resvg/resvg-js (copied from sites/blockquorum/og-gen.mjs).
//   npm install @resvg/resvg-js --no-save
//   node og-gen.mjs

import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const BG = "#0d1217", FG = "#e6eef5", DIM = "#8aa0b3";
const ACCENT = "#4cc3a6", ACCENT2 = "#7fe3c9";
const CARD = "#141b22", BORDER = "#27333f", PANEL2 = "#1b242d";

const rows = ["@simcluster.one", "@simcluster.two", "@simcluster.three", "@simcluster.four"];
const rowsSvg = rows.map((h, i) => {
  const y = 128 + i * 76;
  return `
    <circle cx="702" cy="${y}" r="24" fill="${PANEL2}" stroke="${BORDER}" stroke-width="1.5"/>
    <text x="742" y="${y + 6}" font-family="JetBrains Mono" font-weight="700" font-size="19" fill="${FG}">${h}</text>
    <rect x="1000" y="${y - 16}" width="140" height="32" rx="8" fill="${ACCENT}22" stroke="${ACCENT}" stroke-width="1.3"/>
    <text x="1070" y="${y + 5}" text-anchor="middle" font-family="JetBrains Mono" font-weight="700" font-size="15" fill="${ACCENT}">simcluster</text>`;
}).join("");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="title" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${ACCENT}"/>
      <stop offset="1" stop-color="${ACCENT2}"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <text x="64" y="140" font-family="JetBrains Mono" font-weight="800" font-size="64" fill="url(#title)">simpack</text>
  <text x="64" y="196" font-family="JetBrains Mono" font-size="22" fill="${DIM}">everyone the mods.ver.ooo</text>
  <text x="64" y="226" font-family="JetBrains Mono" font-size="22" fill="${DIM}">labeler tags simcluster,</text>
  <text x="64" y="256" font-family="JetBrains Mono" font-size="22" fill="${DIM}">as Bluesky starter packs.</text>
  <text x="64" y="560" font-family="JetBrains Mono" font-weight="700" font-size="20" fill="${ACCENT}">simpack.bisks.net</text>
  <rect x="670" y="70" width="480" height="480" rx="18" fill="${CARD}" stroke="${BORDER}" stroke-width="1.5"/>
  ${rowsSvg}
</svg>`;

const fontPath = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const r = new Resvg(svg, {
  fitTo: { mode: "width", value: W },
  font: { fontFiles: [fontPath], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" },
});
const png = r.render().asPng();
const out = new URL("./public/og.png", import.meta.url).pathname;
writeFileSync(out, png);
console.log("wrote", out, png.length, "bytes");
