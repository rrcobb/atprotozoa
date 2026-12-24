// Generates public/og.png (needs @resvg/resvg-js; see sites/receipts).
import { Resvg } from "../receipts/node_modules/@resvg/resvg-js/index.js";
import fs from "fs";
const pads = ["claim ×468", "lol ×440", "what else is like this ×279", "heuristic ×245", "wow ×96", "hell yeah ×62"];
const rects = pads.map((p, i) => { const x = 60 + (i % 3) * 360, y = 330 + Math.floor(i / 3) * 130;
  return `<rect x="${x}" y="${y}" width="340" height="110" rx="16" fill="#1d2026" stroke="#ffb347"/><text x="${x + 20}" y="${y + 65}" font-size="28" fill="#eef0f3" font-family="sans-serif" font-weight="700">${p}</text>`; }).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#14161a"/>
<text x="60" y="140" font-size="96" fill="#eef0f3" font-family="sans-serif" font-weight="800">norvidboard</text>
<text x="60" y="210" font-size="36" fill="#8e96a3" font-family="sans-serif">a soundboard of norvid's actual catchphrases</text>
<text x="60" y="270" font-size="30" fill="#ffb347" font-family="sans-serif">mined from ~73,000 posts</text>${rects}</svg>`;
fs.writeFileSync(new URL("./public/og.png", import.meta.url), new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng());
