// Generates public/og.png (rocks and an egg on a dome) with @resvg/resvg-js.
//   npm install @resvg/resvg-js --no-save; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fb6e0"/><stop offset="1" stop-color="#cfe9f2"/></linearGradient>
<radialGradient id="h" cx=".4" cy=".25" r=".9"><stop offset="0" stop-color="#ffe3c9"/><stop offset=".5" stop-color="#f2bf9a"/><stop offset="1" stop-color="#d99a74"/></radialGradient></defs>
<rect width="1200" height="630" fill="url(#s)"/>
<path d="M600 630 m-380 0 a380 330 0 0 1 760 0 z" transform="translate(0,0)" fill="url(#h)"/>
<ellipse cx="500" cy="340" rx="80" ry="22" fill="#fff" opacity=".5" transform="rotate(-25 500 340)"/>
<polygon points="520,296 690,296 710,262 540,256" fill="#8a8f98" stroke="#3b3f45" stroke-width="4"/>
<polygon points="560,256 660,252 650,214 575,214" fill="#7b7468" stroke="#3b3f45" stroke-width="4"/>
<polygon points="590,214 640,214 635,180 596,182" fill="#9a8f80" stroke="#3b3f45" stroke-width="4"/>
<ellipse cx="615" cy="150" rx="26" ry="34" fill="#f6ead2" stroke="#c9b48a" stroke-width="4"/>
<text x="70" y="150" font-family="sans-serif" font-weight="700" font-size="104" fill="#10202b">domestack</text>
<text x="70" y="210" font-family="sans-serif" font-size="36" fill="#10202b">stack rocks on a very large forehead</text></svg>`;
const png = new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
