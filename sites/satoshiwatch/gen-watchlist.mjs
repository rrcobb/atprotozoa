// Builds public/data/watchlist.json: genesis + coinbase outputs of the first N blocks that are
// still unspent (spent_txo_count == 0 on the address, dust donations only ever fund it).
// Run: node gen-watchlist.mjs [blocks]; the checked-in list was built with 40 blocks (the public API rate-limits harder scans)
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
// p2pk outputs carry no address in the API; derive the legacy P2PKH address the explorers index them under
function p2pkAddress(spk) {
  const pub = Buffer.from(spk.slice(2, -2), "hex");
  const h160 = createHash("ripemd160").update(createHash("sha256").update(pub).digest()).digest();
  const v = Buffer.concat([Buffer.from([0]), h160]);
  const chk = createHash("sha256").update(createHash("sha256").update(v).digest()).digest().subarray(0, 4);
  const full = Buffer.concat([v, chk]);
  let n = BigInt("0x" + full.toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  return "1" + s;
}
const API = "https://mempool.space/api";
const N = Number(process.argv[2] || 120);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const t = async (u) => { for (let i = 0; i < 6; i++) { try { const r = await fetch(API + u, { signal: AbortSignal.timeout(15000) }); if (r.ok) return (await r.text()).trim(); } catch {} await sleep(1000 * (i + 1)); } throw new Error(u); };
const j = async (u) => JSON.parse(await t(u));
const out = new Map();
const g = (await j(`/block/${await t("/block-height/0")}/txs/0`))[0].vout[0];
out.set("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", { address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", label: "genesis block (block 0)", height: 0, spk: g.scriptpubkey });
for (let h = 1; h <= N; h++) {
  const hash = await t(`/block-height/${h}`);
  const txs = await j(`/block/${hash}/txs/0`);
  const cb = txs[0];
  const o = cb.vout[0];
  const a = o.scriptpubkey_address || (o.scriptpubkey_type === "p2pk" ? p2pkAddress(o.scriptpubkey) : null);
  if (!a || out.has(a)) continue;
  const st = await j(`/address/${a}`);
  if (st.chain_stats.spent_txo_count > 0) continue;
  out.set(a, { address: a, label: `block ${h} coinbase`, height: h, spk: o.scriptpubkey });
  process.stdout.write("."); await sleep(150);
}
writeFileSync("public/data/watchlist.json", JSON.stringify([...out.values()], null, 1));
console.log("\n", out.size, "addresses");
