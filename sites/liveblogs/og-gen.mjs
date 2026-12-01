// Generates public/og.png (copied recipe from sites/backscroll/og-gen.mjs).
//   npm install @resvg/resvg-js --no-save && node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cards = [0, 1, 2, 3].map((i) => {
  const y = 90 + i * 120, crown = i === 1;
  return `<rect x="640" y="${y}" width="500" height="96" rx="14" fill="#1a1d26" stroke="${crown ? "#e8b64c" : "#2a2f3d"}" stroke-width="${crown ? 3 : 1.5}"/>
  <rect x="664" y="${y + 26}" width="${300 + (i * 53) % 120}" height="10" rx="5" fill="#343a4c"/>
  <rect x="664" y="${y + 50}" width="${200 + (i * 71) % 160}" height="10" rx="5" fill="#2a2f3d"/>
  ${crown ? `<text x="1100" y="${y + 36}" font-size="28" fill="#e8b64c" text-anchor="end">★</text>` : ""}`;
}).join("\n");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#12141a"/>
  ${cards}
  <text x="64" y="250" font-family="JetBrains Mono" font-weight="800" font-size="78" fill="#fff">liveblogs</text>
  <text x="64" y="300" font-family="JetBrains Mono" font-size="24" fill="#7fb4ff">every thread, crowned by likes</text>
  <text x="64" y="380" font-family="JetBrains Mono" font-size="20" fill="#8b93a7">All of an account's liveblog threads,</text>
  <text x="64" y="410" font-family="JetBrains Mono" font-size="20" fill="#8b93a7">with the most-liked post highlighted.</text>
  <text x="64" y="560" font-family="JetBrains Mono" font-weight="700" font-size="22" fill="#fff">liveblogs.bisks.net</text>
</svg>`;
const fontPath = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const png = new Resvg(svg, { fitTo: { mode: "width", value: 1200 }, font: { fontFiles: [fontPath], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" } }).render().asPng();
writeFileSync(new URL("./public/og.png", import.meta.url).pathname, png);
console.log("wrote og.png", png.length);
