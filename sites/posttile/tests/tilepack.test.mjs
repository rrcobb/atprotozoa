import test from "node:test";
import assert from "node:assert/strict";
import { encodeCbor, cidRaw, cidToString, buildTile, buildZip, crc32, CidLink } from "../public/lib/tilepack.js";
import { renderTileHtml, richText } from "../public/lib/render.js";
import { parsePostRef } from "../public/lib/bsky.js";

test("cid of empty bytes matches the known raw sha-256 CID", async () => {
  assert.equal(cidToString(await cidRaw(new Uint8Array())), "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku");
});

test("cbor sorts keys by length then bytes and tags CIDs", () => {
  const out = encodeCbor({ bb: 1, a: 2, link: new CidLink(new Uint8Array(36)) });
  assert.deepEqual([...out.slice(0, 5)], [0xa3, 0x61, 0x61, 0x02, 0x62]);
  assert.ok(Buffer.from(out).includes(Buffer.from([0xd8, 0x2a, 0x58, 37, 0])));
});

test("buildTile writes header then one block per unique resource", async () => {
  const a = new TextEncoder().encode("<h1>hi</h1>");
  const car = await buildTile({ name: "t" }, [{ path: "/", type: "text/html", bytes: a }, { path: "/copy.html", type: "text/html", bytes: a }]);
  let i = 0, hlen = 0, shift = 0;
  while (car[i] & 0x80) { hlen |= (car[i++] & 0x7f) << shift; shift += 7; }
  hlen |= car[i++] << shift;
  const rest = car.slice(i + hlen);
  assert.equal(rest[0], 36 + a.length);
  assert.equal(rest.length, 1 + 36 + a.length); // duplicate content stored once
  assert.ok(Buffer.from(car.slice(i, i + hlen)).includes(Buffer.from("roots")));
});

test("zip has a valid end record and crc", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const z = buildZip([{ name: "index.html", bytes: new TextEncoder().encode("x") }]);
  assert.equal(Buffer.from(z.slice(-22, -18)).toString("hex"), "504b0506");
});

test("richText applies facets by utf-8 byte offsets and escapes", () => {
  const text = "héllo <b> link";
  const start = new TextEncoder().encode("héllo <b> ").length;
  const html = richText(text, [{ index: { byteStart: start, byteEnd: start + 4 }, features: [{ $type: "app.bsky.richtext.facet#link", uri: "https://x.test" }] }]);
  assert.equal(html, 'héllo &lt;b&gt; <a href="https://x.test">link</a>');
});

test("renders every style without remote resource URLs", async () => {
  const { STYLES } = await import("../public/lib/render.js");
  const post = { handle: "a.test", displayName: "A", text: "hi", facets: [], createdAt: "2026-01-01T00:00:00Z", url: "https://bsky.app/profile/a.test/post/x", images: [{ path: "/img0.jpg", alt: "pic" }], counts: {} };
  for (const s of STYLES) {
    const html = renderTileHtml(post, { style: s.id });
    assert.ok(html.includes('src="/img0.jpg"'));
    assert.ok(!/(src|href)=["']?http/.test(html.replace(/<a [^>]*>/g, "").replace(/<a class="src"[^>]*>/, "")));
  }
});

test("parsePostRef", () => {
  assert.deepEqual(parsePostRef("https://bsky.app/profile/@bob.test/post/3kabc"), { actor: "bob.test", rkey: "3kabc" });
  assert.deepEqual(parsePostRef("at://did:plc:abc/app.bsky.feed.post/3kabc"), { actor: "did:plc:abc", rkey: "3kabc" });
  assert.equal(parsePostRef("nope"), null);
});
