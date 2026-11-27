// Generates public/og.png (Open Graph card) for keyswap. Same recipe as
// sites/humanbench/og-gen.mjs: hand-drawn SVG rasterised with @resvg/resvg-js.
//   npm install @resvg/resvg-js --no-save && node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encode } from "./public/lib/qr.js";

const W = 1200, H = 630;
const { size, modules } = encode("https://keyswap.bisks.net/");
const px = 11, ox = 760, oy = 150;
let cells = "";
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules[y][x]) cells += `<rect x="${ox + x * px}" y="${oy + y * px}" width="${px}" height="${px}"/>`;
const qrW = size * px;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="#0a0f0c"/>
<text x="70" y="250" font-family="JetBrains Mono" font-weight="800" font-size="110" fill="#e8f3ec">key<tspan fill="#7ee787">swap</tspan></text>
<text x="70" y="330" font-family="JetBrains Mono" font-size="32" fill="#8ba796">scan a friend's phone,</text>
<text x="70" y="376" font-family="JetBrains Mono" font-size="32" fill="#8ba796">then talk e2e over anything.</text>
<text x="70" y="520" font-family="JetBrains Mono" font-size="26" fill="#ffd166">ks1m.AQ7x9…  no server · no account</text>
<rect x="${ox - 30}" y="${oy - 30}" width="${qrW + 60}" height="${qrW + 60}" rx="20" fill="#fff"/>
<g fill="#000">${cells}</g>
</svg>`;
const png = new Resvg(svg, { font: { fontFiles: [fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url))], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
