// Generates public/og.png — the Open Graph card for dislike. Hand-drawn SVG at
// the canonical 1200x630, rasterised with @resvg/resvg-js (no system fonts on
// this box, so the font is bundled in ./fonts).
//
//   npm install @resvg/resvg-js --no-save   # one-time, not a project dependency
//   node og-gen.mjs                         # writes ./public/og.png

import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";

const W = 1200, H = 630;
const BG = "#14100f", PANEL = "#1e1816", INK = "#ece6e3", DIM = "#9a8f8a", ACCENT = "#ff6b4a", LINE = "#352b28";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glow" cx="0.78" cy="0.45" r="0.6">
      <stop offset="0" stop-color="${ACCENT}" stop-opacity="0.22"/>
      <stop offset="1" stop-color="${ACCENT}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>

  <text x="70" y="250" font-family="JetBrains Mono" font-size="150" font-weight="700" fill="${INK}" letter-spacing="-6">dis<tspan fill="${ACCENT}">like</tspan></text>
  <text x="74" y="325" font-family="JetBrains Mono" font-size="34" fill="${INK}">the missing button for bluesky</text>
  <text x="74" y="390" font-family="JetBrains Mono" font-size="25" fill="${DIM}">paste a post. dislike it.</text>
  <text x="74" y="428" font-family="JetBrains Mono" font-size="25" fill="${DIM}">saved as a record in your own PDS.</text>
  <text x="74" y="556" font-family="JetBrains Mono" font-size="28" fill="${ACCENT}">dislike.bisks.net</text>

  <!-- a post, mid-dislike -->
  <g transform="rotate(4 880 330)">
    <rect x="690" y="150" width="400" height="260" rx="22" fill="${PANEL}" stroke="${LINE}" stroke-width="3"/>
    <circle cx="738" cy="200" r="22" fill="${LINE}"/>
    <rect x="776" y="188" width="150" height="14" rx="7" fill="${DIM}" opacity="0.7"/>
    <rect x="776" y="210" width="90" height="10" rx="5" fill="${LINE}"/>
    <rect x="718" y="252" width="344" height="14" rx="7" fill="${LINE}"/>
    <rect x="718" y="282" width="300" height="14" rx="7" fill="${LINE}"/>
    <rect x="718" y="312" width="180" height="14" rx="7" fill="${LINE}"/>
    <rect x="718" y="352" width="132" height="40" rx="20" fill="${ACCENT}"/>
    <text x="784" y="380" text-anchor="middle" font-family="JetBrains Mono" font-size="22" font-weight="700" fill="#1b0904">−1</text>
  </g>
  <!-- thumbs-down -->
  <g transform="translate(1000 400) scale(5) rotate(0)" fill="${ACCENT}">
    <path d="M12 2h4v11h-4z"/>
    <path d="M10 2H4.6c-.7 0-1.3.4-1.6 1l-2.2 5.2C.7 8.5.7 8.800.7 9.100V11c0 1.100.9 2 2 2h4.200l-.6 3c-.1.400 0 .8.300 1.100L7.700 18l5.100-5.300c.3-.3.5-.7.5-1.100V4c0-1.100-.9-2-2-2z" transform="translate(0 -2) scale(0.9) translate(0 1)"/>
  </g>
</svg>`;

const r = new Resvg(svg, {
  fitTo: { mode: "width", value: W },
  font: { fontFiles: [new URL("./fonts/JetBrainsMono.ttf", import.meta.url).pathname], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" },
});
const png = r.render().asPng();
const out = new URL("./public/og.png", import.meta.url).pathname;
writeFileSync(out, png);
console.log("wrote", out, png.length, "bytes");
