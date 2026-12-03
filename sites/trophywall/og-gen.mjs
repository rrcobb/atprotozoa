// Generates public/og.png (needs @resvg/resvg-js from sites/receipts/node_modules).
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const { Resvg } = createRequire(import.meta.url)("../receipts/node_modules/@resvg/resvg-js");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="#14100c"/>
<text x="600" y="150" text-anchor="middle" font-family="monospace" font-weight="700" font-size="64" fill="#ffc83d">trophywall</text>
<text x="600" y="330" text-anchor="middle" font-family="monospace" font-weight="800" font-size="150" fill="#ffc83d">🏆 42</text>
<text x="600" y="420" text-anchor="middle" font-family="monospace" font-size="34" fill="#f4ead8">spam bots you got taken down</text>
<text x="600" y="520" text-anchor="middle" font-family="monospace" font-size="26" fill="#a8977c">trophywall.bisks.net</text></svg>`;
writeFileSync(new URL("./public/og.png", import.meta.url), new Resvg(svg).render().asPng());
