// Pure logic for the draw: no DOM, so tests can import it.

const B32 = "234567abcdefghijklmnopqrstuvwxyz";

// A TID rkey is 13 base32-sortable chars: 64 bits, top bit 0, then 53 bits of
// microseconds since epoch and a 10-bit clock id. Returns ms, or null.
export function tidToMs(rkey) {
  if (!/^[2-7a-z]{13}$/.test(rkey)) return null;
  let v = 0n;
  for (const c of rkey) v = (v << 5n) | BigInt(B32.indexOf(c));
  return Number((v >> 10n) / 1000n);
}

// 32-bit string hash (cyrb53-style) -> seed for the PRNG.
function hashSeed(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  return (h1 >>> 0);
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One big cycle: shuffle the (sorted) DIDs with a seeded PRNG, each person
// makes art of the next in the ring. A single cycle means nobody draws
// themselves, and everyone gives exactly one portrait and gets exactly one.
// Anyone can re-run it from the same inputs and get the same ring.
// Returns Map<giverDid, receiverDid>; empty if fewer than 2 people.
export function draw(dids, seedText) {
  const list = [...new Set(dids)].sort();
  const out = new Map();
  if (list.length < 2) return out;
  const rnd = mulberry32(hashSeed(seedText));
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  list.forEach((d, i) => out.set(d, list[(i + 1) % list.length]));
  return out;
}

// bsky.app post URL or at:// URI -> { actor, rkey } (actor is a handle or DID).
export function parsePostRef(input) {
  const s = String(input || "").trim();
  let m = s.match(/^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/?#]+)/);
  if (m) return { actor: m[1], rkey: m[2] };
  m = s.match(/bsky\.app\/profile\/([^/]+)\/post\/([^/?#]+)/);
  if (m) return { actor: decodeURIComponent(m[1]), rkey: m[2] };
  return null;
}

export const cleanHandle = (s) => String(s || "").trim().replace(/^@+/, "").toLowerCase();
