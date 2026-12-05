// Generates public/og.png, the link preview card. Run by hand after changing it:
//   npm install @resvg/resvg-js --no-save && node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PAL = ["#ffb347", "#7be0ff", "#ff7bb0", "#9dff7b"];
// a hand-placed little roll: [row, start step, length]
const notes = [[0,0,1],[0,3,1],[0,6,1],[1,2,1],[1,5,1],[2,0,8],[3,1,2],[3,4,2],[3,7,1],[4,0,1],[4,2,1],[4,4,1],[4,6,1]];
let rows = "";
notes.forEach(([r, s, l], i) => {
  rows += `<rect x="${120 + s * 120}" y="${300 + r * 52}" width="${l * 120 - 8}" height="40" rx="6" fill="${PAL[r % 4]}" opacity="${0.55 + (i % 3) * 0.15}"/>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="#12101a"/>
${rows}
<rect x="600" y="280" width="4" height="290" fill="#fff"/>
<text x="60" y="130" font-size="84" font-weight="700" fill="#ece8f5">strudelish</text>
<text x="60" y="190" font-size="30" fill="#9a93b0">patterns → sound → picture → anonymous MCP</text>
<text x="60" y="596" font-size="26" fill="#ffb347">strudelish.bisks.net/mcp</text>
</svg>`;
const png = new Resvg(svg, { font: { fontFiles: [fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url))], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
console.log("og.png", png.length);
