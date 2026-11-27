// keyswap crypto: P-256 ECDH identity -> HKDF -> two symmetric hash chains
// (one per direction) -> AES-256-GCM per message. All WebCrypto, no deps, no DOM,
// so tests/crypto.test.mjs runs it under node.
//
// Wire formats (both are plain text, safe to paste into anything):
//   key code  "ks1k." + b64url(65-byte raw P-256 public key) + "." + name
//   message   "ks1m." + b64url( 0x01 | senderId(8) | recipientId(8) | n(u32) | iv(12) | ciphertext )
// A key id is the first 8 bytes of SHA-256(public key).

const enc = new TextEncoder(), dec = new TextDecoder();
const subtle = globalThis.crypto.subtle;

// Messages are padded to a multiple of this many bytes so the ciphertext
// length only hints at the plaintext length.
const PAD = 32;
// A message may arrive ahead of earlier ones (copy-paste is not ordered); we
// derive and keep the skipped keys. Bounded because each skipped key is stored
// forever and an attacker-chosen counter would otherwise make us derive 2^32.
const MAX_SKIP = 1000;

export const b64u = {
  enc(bytes) {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec(str) {
    const s = str.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};

const cat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const sha256 = async (...parts) => new Uint8Array(await subtle.digest("SHA-256", cat(...parts)));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const cmp = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

export async function newIdentity(name = "") {
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  const jwk = await subtle.exportKey("jwk", kp.privateKey);
  return { name, pub: b64u.enc(pub), jwk };
}

export const keyId = async (pub) => (await sha256(pub)).slice(0, 8);

export function cleanName(name) {
  // Short on purpose: the whole key code has to fit in a QR code.
  return [...String(name || "").replace(/\s+/g, " ").trim()].slice(0, 20).join("");
}

export function keyCode(me) {
  return `ks1k.${me.pub}.${encodeURIComponent(cleanName(me.name))}`;
}

// Accepts a bare code, a link containing #add=<code>, or text with a code in it.
export function parseKeyCode(text) {
  const m = /ks1k\.([A-Za-z0-9_-]+)\.?([^\s&#]*)/.exec(String(text));
  if (!m) return null;
  try {
    const pub = b64u.dec(m[1]);
    if (pub.length !== 65 || pub[0] !== 4) return null;
    let name = "";
    try { name = decodeURIComponent(m[2] || ""); } catch { name = m[2] || ""; }
    return { pub: m[1], name: cleanName(name) };
  } catch { return null; }
}

export function looksLikeMessage(text) {
  return /ks1m\.[A-Za-z0-9_-]+/.test(String(text));
}

async function hmac(keyBytes, byte) {
  const k = await subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await subtle.sign("HMAC", k, Uint8Array.of(byte)));
}
// message key for this step, and the chain key for the next
const step = async (ck) => ({ mk: await hmac(ck, 1), next: await hmac(ck, 2) });

// Derive the shared chains. Both sides compute the same two chains; "low" is
// whichever public key sorts first, so no one has to decide who is initiator.
export async function pair(me, theirPubB64) {
  const mine = b64u.dec(me.pub), theirs = b64u.dec(theirPubB64);
  const priv = await subtle.importKey("jwk", me.jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const their = await subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = await subtle.deriveBits({ name: "ECDH", public: their }, priv, 256);
  const iAmLow = cmp(mine, theirs) < 0;
  const [low, high] = iAmLow ? [mine, theirs] : [theirs, mine];
  const salt = await sha256(low, high);
  const hk = await subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const derive = async (label) => new Uint8Array(await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info: enc.encode("keyswap v1 " + label) }, hk, 256));
  const lowToHigh = await derive("low->high"), highToLow = await derive("high->low");
  return {
    sendCK: b64u.enc(iAmLow ? lowToHigh : highToLow),
    recvCK: b64u.enc(iAmLow ? highToLow : lowToHigh),
    safety: await safetyNumber(low, high),
  };
}

// 30 digits both people can read aloud / compare. Same on both sides.
export async function safetyNumber(low, high) {
  const h = await sha256(enc.encode("keyswap safety"), low, high);
  const groups = [];
  for (let i = 0; i < 6; i++) groups.push(String(((h[i * 2] << 8) | h[i * 2 + 1]) % 100000).padStart(5, "0"));
  return groups.join(" ");
}

export function newContact(info, chains) {
  return {
    name: info.name || "unnamed", pub: info.pub, safety: chains.safety,
    sendCK: chains.sendCK, sendN: 0, recvCK: chains.recvCK, recvN: 0,
    skipped: {}, verified: false, log: [],
  };
}

const gcmKey = (mk) => subtle.importKey("raw", mk, "AES-GCM", false, ["encrypt", "decrypt"]);

// Mutates contact (advances the send chain). Caller persists.
export async function encrypt(me, contact, text) {
  const n = contact.sendN;
  const { mk, next } = await step(b64u.dec(contact.sendCK));
  const body = enc.encode(text);
  const padded = new Uint8Array(Math.ceil((body.length + 2) / PAD) * PAD);
  padded[0] = body.length >> 8; padded[1] = body.length & 255;
  padded.set(body, 2);
  const header = cat(
    Uint8Array.of(1), await keyId(b64u.dec(me.pub)), await keyId(b64u.dec(contact.pub)),
    Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv, additionalData: header }, await gcmKey(mk), padded));
  contact.sendCK = b64u.enc(next);
  contact.sendN = n + 1;
  return "ks1m." + b64u.enc(cat(header, iv, ct));
}

export function parseMessage(text) {
  const m = /ks1m\.([A-Za-z0-9_-]+)/.exec(String(text));
  if (!m) return null;
  let raw;
  try { raw = b64u.dec(m[1]); } catch { return null; }
  if (raw.length < 21 + 12 + 16 || raw[0] !== 1) return null;
  const header = raw.slice(0, 21);
  const n = ((header[17] << 24) | (header[18] << 16) | (header[19] << 8) | header[20]) >>> 0;
  return { header, sender: header.slice(1, 9), recipient: header.slice(9, 17), n, iv: raw.slice(21, 33), ct: raw.slice(33) };
}

// Find which contact sent this. Returns { id, contact } or null.
export async function findSender(contacts, msg) {
  for (const [id, c] of Object.entries(contacts)) {
    if (same(await keyId(b64u.dec(c.pub)), msg.sender)) return { id, contact: c };
  }
  return null;
}

// Decrypts and, only if it authenticates, commits the chain/skipped-key state.
// Throws a readable Error on replay, wrong recipient, or tampering.
export async function decrypt(me, contact, msg) {
  if (!same(msg.recipient, await keyId(b64u.dec(me.pub)))) throw new Error("this message was encrypted for someone else");
  let mk, recvCK = contact.recvCK, recvN = contact.recvN;
  const skipped = { ...contact.skipped };
  if (msg.n < recvN) {
    if (!skipped[msg.n]) throw new Error("already read, or a replay — every message key is used once");
    mk = b64u.dec(skipped[msg.n]);
    delete skipped[msg.n];
  } else {
    if (msg.n - recvN > MAX_SKIP) throw new Error("counter is too far ahead");
    let ck = b64u.dec(recvCK);
    for (let i = recvN; i <= msg.n; i++) {
      const s = await step(ck);
      if (i < msg.n) skipped[i] = b64u.enc(s.mk); else mk = s.mk;
      ck = s.next;
    }
    recvCK = b64u.enc(ck); recvN = msg.n + 1;
  }
  let plain;
  try {
    plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: msg.iv, additionalData: msg.header }, await gcmKey(mk), msg.ct));
  } catch { throw new Error("didn't authenticate — wrong sender, damaged, or tampered with"); }
  const len = (plain[0] << 8) | plain[1];
  contact.recvCK = recvCK; contact.recvN = recvN; contact.skipped = skipped;
  return dec.decode(plain.slice(2, 2 + len));
}
