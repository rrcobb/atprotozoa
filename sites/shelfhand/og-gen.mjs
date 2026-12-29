// Writes public/og.png (needs: npm install @resvg/resvg-js --no-save).
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
const cols = ["#e0a95a", "#b5543c", "#5c7c6a", "#c9b38a", "#7a5c8a", "#e0a95a", "#4f6d8f"];
let books = "", x = 120;
cols.forEach((c, i) => { const h = 200 + ((i * 53) % 90), w = 54 + ((i * 17) % 24); books += `<rect x="${x}" y="${470 - h}" width="${w}" height="${h}" fill="${c}"/>`; x += w + 6; });
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#14100c"/>${books}<rect x="100" y="470" width="620" height="10" fill="#9a8468"/><text x="760" y="270" font-family="Georgia,serif" font-size="96" fill="#f2e9dc">shelfhand</text><text x="760" y="330" font-family="Georgia,serif" font-size="30" fill="#9a8468">3–5 books that are</text><text x="760" y="370" font-family="Georgia,serif" font-size="30" fill="#9a8468">actually in stock</text></svg>`;
writeFileSync(new URL("./public/og.png", import.meta.url), new Resvg(svg).render().asPng());
