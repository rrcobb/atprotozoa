// Generates public/og.png (1200x630) and the PNG app icons for wardrobe.
//   npm install @resvg/resvg-js --no-save   # one-time
//   node og-gen.mjs
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200, H = 630;
const days = [["mon", "white oxford + indigo jeans", "tucked"], ["tue", "navy tee + khaki chinos", "untucked"], ["wed", "grey henley + black trousers", ""], ["sun", "laundry day", ""]];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#f4efe6"/>
  <text x="70" y="190" font-family="JetBrains Mono" font-weight="800" font-size="104" fill="#2f2c27">wardrobe</text>
  <text x="70" y="262" font-family="JetBrains Mono" font-size="28" fill="#7a7366">a closet with rules, and a</text>
  <text x="70" y="302" font-family="JetBrains Mono" font-size="28" fill="#7a7366">calendar that follows them.</text>
  <rect x="70" y="360" width="470" height="64" rx="12" fill="#5d7a64"/>
  <text x="305" y="402" text-anchor="middle" font-family="JetBrains Mono" font-weight="800" font-size="26" fill="#f4efe6">plan my week</text>
  <text x="70" y="580" font-family="JetBrains Mono" font-weight="700" font-size="24" fill="#7a7366">wardrobe.bisks.net · saved in your PDS</text>
  <rect x="640" y="80" width="490" height="440" rx="18" fill="#fbf8f2" stroke="#e0d8c9" stroke-width="2"/>
  ${days.map((d, i) => `<text x="670" y="${150 + i * 100}" font-family="JetBrains Mono" font-size="22" fill="#7a7366">${d[0]}</text>
  <text x="740" y="${150 + i * 100}" font-family="JetBrains Mono" font-weight="700" font-size="22" fill="#2f2c27">${d[1]}</text>
  <text x="740" y="${182 + i * 100}" font-family="JetBrains Mono" font-size="19" fill="#5d7a64">${d[2] ? "(" + d[2] + ")" : ""}</text>`).join("")}
</svg>`;
const fontPath = fileURLToPath(new URL("./fonts/JetBrainsMono.ttf", import.meta.url));
const font = { fontFiles: [fontPath], loadSystemFonts: false, defaultFontFamily: "JetBrains Mono" };
const png = new Resvg(svg, { fitTo: { mode: "width", value: W }, font }).render().asPng();
writeFileSync(new URL("./public/og.png", import.meta.url), png);
const icon = readFileSync(new URL("./public/icon.svg", import.meta.url), "utf8");
for (const n of [180, 192, 512]) {
  writeFileSync(new URL(`./public/icon-${n}.png`, import.meta.url), new Resvg(icon, { fitTo: { mode: "width", value: n } }).render().asPng());
}
console.log("wrote og.png + icons");
