// Generates public/og.png (copy of the sibling og-gen recipe: SVG -> @resvg/resvg-js).
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
let rows = "";
[[1,"412"],[2,"301"],[3,"188"],[4,"97"],[5,"64"]].forEach(([i,n],k)=>{
  const y=250+k*70, w=720-k*110;
  rows += `<rect x="120" y="${y}" width="${w}" height="46" rx="10" fill="#171d24" stroke="#263040"/><text x="140" y="${y+31}" font-size="24" fill="#5d6b7c" font-family="sans-serif">#${i}</text><text x="${120+w-20}" y="${y+31}" font-size="24" fill="#ff6b8b" text-anchor="end" font-family="sans-serif">♥ ${n}</text>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#101418"/><text x="120" y="130" font-size="84" font-weight="700" fill="#dde4ec" font-family="sans-serif">yearlikes</text><text x="120" y="190" font-size="32" fill="#8a97a6" font-family="sans-serif">a year's most-liked bluesky posts</text>${rows}</svg>`;
const png = new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
