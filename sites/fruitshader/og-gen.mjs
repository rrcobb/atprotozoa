// Generates public/og.png — five munching blobs (SVG rasterised by resvg).
//   node og-gen.mjs   (resvg is borrowed from ../lasercats/node_modules)
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(new URL("../lasercats/", import.meta.url));
const { Resvg } = require("@resvg/resvg-js");
const fr = [["#d6141c", 0], ["#b9cc33", 1], ["#e61f3a", 2], ["#f9db1a", 3], ["#f98005", 4]];
const blobs = fr.map(([c, i]) => {
  const a = -Math.PI / 2 + i * 1.2566, cx = 600 + Math.cos(a) * 250, cy = 285 + Math.sin(a) * 150;
  const bx = Math.cos(a + 1.2566 + Math.PI) * 78, by = Math.sin(a + 1.2566 + Math.PI) * 78;
  return `<g transform="translate(${cx} ${cy})"><circle r="78" fill="${c}"/><circle r="78" fill="url(#sh)"/>
  <circle cx="${-bx * .0 + 62}" cy="${-8}" r="30" fill="#0b1217"/>
  <circle cx="-22" cy="-14" r="15" fill="#fff"/><circle cx="22" cy="-14" r="15" fill="#fff"/>
  <circle cx="-18" cy="-12" r="7" fill="#111"/><circle cx="26" cy="-12" r="7" fill="#111"/></g>`;
}).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><radialGradient id="sh" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient></defs>
<rect width="1200" height="630" fill="#0b1217"/>
${blobs}
<text x="600" y="560" text-anchor="middle" font-family="JetBrains Mono" font-weight="800" font-size="64" fill="#fff">FRUIT SHADER</text>
<text x="600" y="602" text-anchor="middle" font-family="JetBrains Mono" font-size="22" fill="#8fb3c4">fruitshader.bisks.net · fruits munch fruits · pure shader</text>
</svg>`;
const png = new Resvg(svg, { font: { fontFiles: [new URL("../lasercats/fonts/JetBrainsMono.ttf", import.meta.url).pathname], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(new URL("./public/og.png", import.meta.url), png);
