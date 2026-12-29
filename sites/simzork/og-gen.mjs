// Generates public/og.png (1200x630). Needs @resvg/resvg-js, which is not a
// project dependency: `npm install @resvg/resvg-js --no-save`, then `node og-gen.mjs`.
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";

const lines = [
  ["#ffb84d", "SIMZORK: The Great Underground Mutual Graph"],
  ["#cfe8c8", ""],
  ["#cfe8c8", "West of Your Profile"],
  ["#cfe8c8", "You are standing in an open field. A path leads"],
  ["#cfe8c8", "into the simcluster. Every mutual is a room."],
  ["#cfe8c8", ""],
  ["#cfe8c8", "> take shitpost"],
  ["#7b9475", "Taken."],
  ["#cfe8c8", "> north"],
  ["#ffb84d", "It is pitch black. You are likely to be eaten by a grue."],
];
const text = lines.map(([c, t], i) =>
  `<text x="70" y="${130 + i * 46}" fill="${c}" font-size="30" font-family="DejaVu Sans Mono, monospace">${t.replace(/&/g, "&amp;").replace(/>/g, "&gt;")}</text>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#0d0f0c"/>${text}<text x="70" y="590" fill="#7b9475" font-size="26" font-family="DejaVu Sans Mono, monospace">simzork.bisks.net</text></svg>`;
writeFileSync(new URL("./public/og.png", import.meta.url), new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng());
