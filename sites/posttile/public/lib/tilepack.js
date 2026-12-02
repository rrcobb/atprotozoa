// Packs a web tile (https://webtil.es, spec at https://dasl.ing/tiles.html) in the browser.
// A .tile is a CAR file: header = DRISL-encoded manifest + {version: 1, roots: []},
// then one block per resource, each addressed by a CIDv1 (raw codec, sha-256).
// Mirrors @dasl/tile-writer. No dependencies.

const enc = new TextEncoder();

export class CidLink { constructor(bytes) { this.bytes = bytes; } }

export async function cidRaw(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const cid = new Uint8Array(36);
  cid.set([0x01, 0x55, 0x12, 0x20]); // v1, raw, sha2-256, 32 bytes
  cid.set(hash, 4);
  return cid;
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
export function cidToString(cid) {
  let bits = 0, value = 0, out = "b";
  for (const byte of cid) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function varint(n) {
  const out = [];
  while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n = Math.floor(n / 128); }
  out.push(n);
  return Uint8Array.from(out);
}

export function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function head(major, n) {
  if (n < 24) return Uint8Array.of((major << 5) | n);
  if (n < 0x100) return Uint8Array.of((major << 5) | 24, n);
  if (n < 0x10000) return Uint8Array.of((major << 5) | 25, n >> 8, n & 255);
  return Uint8Array.of((major << 5) | 26, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
}

// DRISL / dag-cbor subset: ints, strings, bytes, arrays, maps (keys sorted by
// encoded length then bytewise), booleans, null, CID links (tag 42).
export function encodeCbor(v) {
  if (v === null) return Uint8Array.of(0xf6);
  if (v === true) return Uint8Array.of(0xf5);
  if (v === false) return Uint8Array.of(0xf4);
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new Error("floats are not supported");
    return v >= 0 ? head(0, v) : head(1, -1 - v);
  }
  if (typeof v === "string") { const b = enc.encode(v); return concat([head(3, b.length), b]); }
  if (v instanceof CidLink) {
    const b = concat([Uint8Array.of(0), v.bytes]);
    return concat([Uint8Array.of(0xd8, 42), head(2, b.length), b]);
  }
  if (v instanceof Uint8Array) return concat([head(2, v.length), v]);
  if (Array.isArray(v)) return concat([head(4, v.length), ...v.map(encodeCbor)]);
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).map((k) => [enc.encode(k), k]);
  keys.sort(([a], [b]) => a.length - b.length || cmp(a, b));
  return concat([head(5, keys.length), ...keys.flatMap(([kb, k]) => [head(3, kb.length), kb, encodeCbor(v[k])])]);
}
function cmp(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }

// files: [{ path: "/", type: "text/html", bytes }]; meta: { name, description, sizing, icons, ... }
export async function buildTile(meta, files) {
  const resources = {};
  const blocks = [];
  const seen = new Set();
  const ordered = [...files].sort((a, b) => (a.path === "/" ? -1 : b.path === "/" ? 1 : 0));
  for (const f of ordered) {
    const cid = await cidRaw(f.bytes);
    resources[f.path] = { "content-type": f.type, src: new CidLink(cid) };
    const key = cidToString(cid);
    if (seen.has(key)) continue;
    seen.add(key);
    blocks.push(varint(36 + f.bytes.length), cid, f.bytes);
  }
  const header = encodeCbor({ ...meta, resources, version: 1, roots: [] });
  return concat([varint(header.length), header, ...blocks]);
}

// The manifest.json for the folder form (atile / Blastile fill `resources` themselves).
export function manifestJson(meta) { return JSON.stringify(meta, null, 2) + "\n"; }

// ---- store-only zip, for the folder form (`atile publish -s ./folder`) ----
let crcTable;
export function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u16 = (n) => Uint8Array.of(n & 255, (n >> 8) & 255);
const u32 = (n) => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);

// entries: [{ name: "index.html", bytes }]
export function buildZip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name), crc = crc32(e.bytes), size = e.bytes.length;
    const lh = concat([u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size), u16(name.length), u16(0), name]);
    local.push(lh, e.bytes);
    central.push(concat([u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name]));
    offset += lh.length + size;
  }
  const cd = concat(central);
  return concat([...local, cd, u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cd.length), u32(offset), u16(0)]);
}
