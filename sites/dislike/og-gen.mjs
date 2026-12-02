// Generates public/og-card.png — the Open Graph card for dislike. Hand-drawn SVG at
// the canonical 1200x630, rasterised with @resvg/resvg-js (no system fonts on
// this box, so the font is bundled in ./fonts).
//
//   npm install @resvg/resvg-js --no-save   # one-time, not a project dependency
//   node og-gen.mjs                         # writes ./public/og-card.png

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

  <!-- a post, mid-dislike (kept right of the tagline's 690px reach) -->
  <g transform="rotate(4 930 300)">
    <rect x="760" y="120" width="360" height="240" rx="22" fill="${PANEL}" stroke="${LINE}" stroke-width="3"/>
    <circle cx="805" cy="165" r="20" fill="${LINE}"/>
    <rect x="840" y="154" width="140" height="13" rx="6" fill="${DIM}" opacity="0.7"/>
    <rect x="840" y="175" width="84" height="10" rx="5" fill="${LINE}"/>
    <rect x="786" y="214" width="308" height="13" rx="6" fill="${LINE}"/>
    <rect x="786" y="242" width="268" height="13" rx="6" fill="${LINE}"/>
    <rect x="786" y="270" width="160" height="13" rx="6" fill="${LINE}"/>
    <rect x="786" y="304" width="120" height="38" rx="19" fill="${ACCENT}"/>
    <text x="846" y="330" text-anchor="middle" font-family="JetBrains Mono" font-size="22" font-weight="700" fill="#1b0904">−1</text>
  </g>
  <!-- thumbs-down: a thumbs-up rotated half a turn -->
  <g transform="translate(930 410) scale(7)" fill="${ACCENT}">
    <path transform="rotate(180 12 12)" d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"/>
  </g>
</svg>`;

const r = new Resvg(svg, {
  fitTo: { mode: "width", value: W },
  font: { fontFiles: [new URL("./fonts/JetBrainsMono.ttf", import.meta.url).pathname], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" },
});
const png = r.render().asPng();
const out = new URL("./public/og-card.png", import.meta.url).pathname;
writeFileSync(out, png);
console.log("wrote", out, png.length, "bytes");
