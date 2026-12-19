// Generates public/og.png (1200x630) with @resvg/resvg-js. Run by hand:
//   npm install @resvg/resvg-js --no-save   # not a project dependency
//   node og-gen.mjs
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../receipts/"));
const { Resvg } = require("@resvg/resvg-js");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs>
  <radialGradient id="bg" cx="50%" cy="0%" r="90%"><stop offset="0" stop-color="#3a281b"/><stop offset="1" stop-color="#1b1410"/></radialGradient>
  <radialGradient id="pan" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="#3a3a40"/><stop offset="1" stop-color="#25252a"/></radialGradient>
  <radialGradient id="cake" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#e9b862"/><stop offset="1" stop-color="#d79a45"/></radialGradient>
</defs>
<rect width="1200" height="630" fill="url(#bg)"/>
<rect x="650" y="40" width="510" height="550" rx="28" fill="url(#pan)" stroke="#4a3626" stroke-width="4"/>
<circle cx="905" cy="315" r="205" fill="url(#cake)"/>
<circle cx="905" cy="315" r="205" fill="none" stroke="#c98a38" stroke-width="6"/>
<circle cx="840" cy="270" r="22" fill="#6b3c16"/>
<circle cx="970" cy="270" r="22" fill="#6b3c16"/>
<path d="M815 340 Q905 440 995 340" fill="none" stroke="#6b3c16" stroke-width="18" stroke-linecap="round"/>
<text x="60" y="260" font-family="JetBrains Mono" font-size="66" font-weight="700" fill="#f2e6d4">pancake</text>
<text x="60" y="345" font-family="JetBrains Mono" font-size="66" font-weight="700" fill="#f4c95d">art simulator</text>
<text x="60" y="430" font-family="JetBrains Mono" font-size="30" fill="#b9a07e">draw dark first. flip once.</text>
<text x="60" y="475" font-family="JetBrains Mono" font-size="30" fill="#b9a07e">everything comes out mirrored.</text>
<text x="60" y="570" font-family="JetBrains Mono" font-size="28" fill="#d9822b">pancakeart.bisks.net</text>
</svg>`;
const png = new Resvg(svg, {
  font: { fontFiles: [join(here, "../didscope/fonts/JetBrainsMono.ttf")], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" },
}).render().asPng();
writeFileSync(join(here, "public/og.png"), png);
console.log("wrote public/og.png", png.length);
