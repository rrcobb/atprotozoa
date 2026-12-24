// node og-gen.mjs [light] [out.png] — renders a still of the sim to a PNG (no deps).
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import * as sim from "./public/lib/sim.js";

const light = process.argv[2] || "softbox";
const out = process.argv[3] || new URL("./public/og.png", import.meta.url).pathname;
const [w, h] = out.endsWith("og.png") ? [1200, 630] : [800, 560];
sim.setSize(w, h);
const under = sim.renderUnder(20260105);
const scene = sim.createScene();
sim.setBowl(scene, under);
sim.setView(scene, Number(process.argv[4] ?? 45), light, 8);
const s = sim.createSim(20260105, 90);
for (let i = 0; i < 240; i++) sim.step(s, 1 / 30, 1);
const frame = new Uint8ClampedArray(w * h * 4);
sim.renderScene(s, scene, frame);

const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
const raw = Buffer.alloc((w * 3 + 1) * h);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) raw[y * (w * 3 + 1) + 1 + x * 3 + c] = frame[(y * w + x) * 4 + c];
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
console.log("wrote", out, w, h, sim.stats(s));
