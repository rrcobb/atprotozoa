// Generates public/og.png for torquesurprise. Adapted from sites/spoton/og-gen.mjs.
//   npm install @resvg/resvg-js --no-save ; node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fa8d8"/><stop offset="1" stop-color="#d9e6f2"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#s)"/>
<rect y="300" width="1200" height="330" fill="#4d6b3a"/>
<polygon points="520,300 680,300 1100,630 140,630" fill="#40424a"/>
<polygon points="600,300 612,300 640,630 560,630" fill="#e6c229" opacity="0"/>
<polygon points="596,300 604,300 610,630 580,630" fill="#e6c229"/>
<polygon points="606,300 614,300 650,630 616,630" fill="#e6c229"/>
<polygon points="520,300 526,300 140,630 120,630" fill="#e8e8e8"/>
<rect x="640" y="268" width="22" height="32" fill="#d7d9dd"/><rect x="644" y="274" width="14" height="8" fill="#15171c"/>
<rect x="0" y="420" width="1200" height="210" fill="#0a0a0e" opacity="0.85"/>
<g transform="translate(600,640) rotate(-22)"><circle r="190" fill="none" stroke="#1c1d24" stroke-width="30"/><rect x="-190" y="-12" width="380" height="24" fill="#1c1d24"/><rect x="-12" y="0" width="24" height="190" fill="#1c1d24"/><rect x="-10" y="-215" width="20" height="44" fill="#ff5a4e"/></g>
<rect width="1200" height="250" fill="#0a0e14" opacity="0.8"/>
<text x="60" y="130" font-family="JetBrains Mono" font-weight="700" font-size="80" fill="#eaf2ff">TorqueSurpriseBench</text>
<text x="60" y="190" font-family="JetBrains Mono" font-size="34" fill="#43e5c5">hands-off · 75 mph · 0.5 s after the drop</text>
<text x="60" y="232" font-family="JetBrains Mono" font-size="26" fill="#9fb0c8">catch the wheel. don't overshoot. torquesurprise.bisks.net</text>
</svg>`;
const font = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const png = new Resvg(svg, { font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(fileURLToPath(new URL("./public/og.png", import.meta.url)), png);
console.log("wrote public/og.png", png.length, "bytes");
