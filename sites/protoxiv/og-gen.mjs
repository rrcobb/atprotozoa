// Generates public/og.png for protoxiv. Copied from sites/blockquorum/og-gen.mjs.
//   npm install @resvg/resvg-js --no-save ; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const BG = "#faf8f3", FG = "#1d1b18", DIM = "#6c675e", ACCENT = "#b31b1b", LINE = "#ddd6c8";
const lines = [96, 130, 164, 198, 232, 266].map((y, i) =>
  `<rect x="720" y="${y + 150}" width="${i === 5 ? 200 : 360}" height="10" rx="5" fill="${LINE}"/>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <rect x="0" y="0" width="${W}" height="14" fill="${ACCENT}"/>
  <text x="64" y="170" font-family="JetBrains Mono" font-weight="800" font-size="84" fill="${FG}">protoxiv</text>
  <text x="64" y="232" font-family="JetBrains Mono" font-size="26" fill="${DIM}">a machine-friendly preprint server</text>
  <text x="64" y="268" font-family="JetBrains Mono" font-size="26" fill="${DIM}">on atproto.</text>
  <text x="64" y="360" font-family="JetBrains Mono" font-size="20" fill="${DIM}">typst source in your own PDS,</text>
  <text x="64" y="390" font-family="JetBrains Mono" font-size="20" fill="${DIM}">rendered to html, found via the relay.</text>
  <text x="64" y="560" font-family="JetBrains Mono" font-weight="700" font-size="22" fill="${ACCENT}">protoxiv.bisks.net</text>
  <rect x="660" y="90" width="440" height="460" rx="10" fill="#fff" stroke="${LINE}" stroke-width="2"/>
  <text x="880" y="170" text-anchor="middle" font-family="JetBrains Mono" font-weight="700" font-size="26" fill="${FG}">On Foo, Bar</text>
  <text x="880" y="206" text-anchor="middle" font-family="JetBrains Mono" font-size="16" fill="${DIM}">at://did:plc:…/net.bisks.protoxiv.paper</text>
  ${lines}
</svg>`;
const fontPath = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const png = new Resvg(svg, { fitTo: { mode: "width", value: W },
  font: { fontFiles: [fontPath], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
const out = new URL("./public/og.png", import.meta.url).pathname;
writeFileSync(out, png);
console.log("wrote", out, png.length, "bytes");
