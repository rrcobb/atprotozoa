// dislikes.js — resolve a post, then create / list / delete net.bisks.dislike
// records in the signed-in user's PDS.

import { dpopFetch } from "./oauth.js";

export const COLLECTION = "net.bisks.dislike";
const APPVIEW = "https://public.api.bsky.app";

// Accepts a bsky.app post URL, an at:// URI, or "@handle/rkey"-less junk (throws).
export function parsePostRef(input) {
  const s = String(input || "").trim();
  let m = s.match(/^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/?#]+)/);
  if (m) return { actor: m[1], rkey: m[2] };
  m = s.match(/^https?:\/\/(?:www\.)?(?:bsky\.app|main\.bsky\.dev|bsky\.social)\/profile\/([^/]+)\/post\/([^/?#]+)/);
  if (m) return { actor: m[1], rkey: m[2] };
  throw new Error("paste a bsky.app post link or an at:// post URI");
}

export async function loadPost(input) {
  const { actor, rkey } = parsePostRef(input);
  let did = actor;
  if (!did.startsWith("did:")) {
    const r = await fetch(`${APPVIEW}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(actor.replace(/^@/, ""))}`);
    if (!r.ok) throw new Error(`couldn't find @${actor}`);
    did = (await r.json()).did;
  }
  const uri = `at://${did}/app.bsky.feed.post/${rkey}`;
  const r = await fetch(`${APPVIEW}/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`);
  if (!r.ok) throw new Error(`couldn't load that post (${r.status})`);
  const post = ((await r.json()).posts || [])[0];
  if (!post) throw new Error("that post isn't there (deleted, or not public)");
  return post; // { uri, cid, author, record, ... }
}

const base = (session) => session.pdsUrl.replace(/\/$/, "");

// Every dislike in the repo, paged until the cursor runs out.
export async function listDislikes(session) {
  const out = [];
  let cursor = "";
  do {
    const u = new URL(`${base(session)}/xrpc/com.atproto.repo.listRecords`);
    u.searchParams.set("repo", session.did);
    u.searchParams.set("collection", COLLECTION);
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const r = await fetch(u);
    if (!r.ok) throw new Error(`listRecords ${r.status}`);
    const d = await r.json();
    for (const rec of d.records || []) out.push({ uri: rec.uri, rkey: rec.uri.split("/").pop(), ...rec.value });
    cursor = d.cursor || "";
  } while (cursor);
  out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return out;
}

export async function dislikePost(session, post) {
  const record = {
    $type: COLLECTION,
    subject: { uri: post.uri, cid: post.cid },
    createdAt: new Date().toISOString(),
  };
  const res = await dpopFetch(session, `${base(session)}/xrpc/com.atproto.repo.createRecord`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repo: session.did, collection: COLLECTION, record }),
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
  const d = await res.json();
  return { uri: d.uri, rkey: d.uri.split("/").pop(), ...record };
}

export async function undislike(session, rkey) {
  const res = await dpopFetch(session, `${base(session)}/xrpc/com.atproto.repo.deleteRecord`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repo: session.did, collection: COLLECTION, rkey }),
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
}

// One-line share post: "👎 disliked a post by @handle" with "disliked" linked
// to the site (a link facet) and the disliked post as a quote embed.
export async function postShare(session, post) {
  const enc = new TextEncoder();
  const head = "👎 ";
  const text = `${head}disliked a post by @${post.author.handle}`;
  const start = enc.encode(head).length;
  const facets = [{
    index: { byteStart: start, byteEnd: start + enc.encode("disliked").length },
    features: [{ $type: "app.bsky.richtext.facet#link", uri: "https://dislike.bisks.net/" }],
  }];
  const mStart = enc.encode(text).length - enc.encode("@" + post.author.handle).length;
  if (post.author.did) facets.push({
    index: { byteStart: mStart, byteEnd: enc.encode(text).length },
    features: [{ $type: "app.bsky.richtext.facet#mention", did: post.author.did }],
  });
  const record = {
    $type: "app.bsky.feed.post",
    text,
    facets,
    embed: { $type: "app.bsky.embed.record", record: { uri: post.uri, cid: post.cid } },
    createdAt: new Date().toISOString(),
  };
  const res = await dpopFetch(session, `${base(session)}/xrpc/com.atproto.repo.createRecord`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repo: session.did, collection: "app.bsky.feed.post", record }),
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
  const d = await res.json();
  return d.uri;
}
