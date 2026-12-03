// Generates public/og.png (copy of the backscroll recipe: SVG -> @resvg/resvg-js).
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#170d0d"/>
<text x="80" y="260" font-family="monospace" font-size="110" font-weight="700" fill="#ff6a3c">argwrapped</text>
<text x="80" y="340" font-family="monospace" font-size="38" fill="#ffb89a">your year in bad arguments</text>
<text x="80" y="520" font-family="monospace" font-size="30" fill="#a07f72">worst thread · longest beef · signature move</text>
<g fill="#ff6a3c"><rect x="820" y="120" width="300" height="60" rx="30"/><rect x="900" y="200" width="220" height="60" rx="30" opacity=".7"/><rect x="780" y="280" width="340" height="60" rx="30" opacity=".5"/><rect x="940" y="360" width="180" height="60" rx="30" opacity=".35"/></g></svg>`;
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), new Resvg(svg).render().asPng());
