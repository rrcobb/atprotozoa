// zip-read.js — lazy ZIP reader for the media zips lifeboat writes (and most
// other zips). Reads only the central directory up front; each entry's bytes
// are sliced out of the File on demand, so a multi-GB zip never sits in memory.
// Supports stored and deflate entries; no zip64 (lifeboat's parts stay < 4 GiB).

const td = new TextDecoder();

export async function listZip(file) {
  // End-of-central-directory record sits in the last 22 + up to 65535 bytes.
  const tailLen = Math.min(file.size, 22 + 65535);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOff = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const out = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const method = cd.getUint16(p + 10, true);
    const csize = cd.getUint32(p + 20, true);
    const usize = cd.getUint32(p + 24, true);
    const nlen = cd.getUint16(p + 28, true);
    const elen = cd.getUint16(p + 30, true);
    const clen = cd.getUint16(p + 32, true);
    const lho = cd.getUint32(p + 42, true);
    const name = td.decode(new Uint8Array(cd.buffer, p + 46, nlen));
    if (!name.endsWith("/")) out.push({ name, method, csize, usize, lho, zip: file });
    p += 46 + nlen + elen + clen;
  }
  return out;
}

// Returns a Blob (with the given mime type) for one zip entry.
export async function readEntry(e, type) {
  const head = new DataView(await e.zip.slice(e.lho, e.lho + 30).arrayBuffer());
  const start = e.lho + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = e.zip.slice(start, start + e.csize);
  if (e.method === 0) return new Blob([raw], { type });
  if (e.method !== 8) throw new Error("unsupported zip method " + e.method);
  const stream = raw.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).blob().then((b) => new Blob([b], { type }));
}
