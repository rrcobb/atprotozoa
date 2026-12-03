// onlythelonely — a real Bluesky feed generator: posts from accounts you
// follow that nobody has liked yet. @bisks.net asked for "only the lonely".
//
// Same shape as sites/homemixer (a fork of it): this Worker serves
// /.well-known/did.json (did:web:onlythelonely.bisks.net),
// describeFeedGenerator, and getFeedSkeleton, and evaluates the feed live
// against the public AppView on every request. Nothing is stored — no KV, no
// Durable Object, no cron — per notes/ideas/feeds-and-labels.md.
//
// The feed itself: for the requester, list their follows, read recent posts
// from a slice of those accounts, keep the ones with likeCount === 0, newest
// first. Reposts and replies are skipped (an author's own top-level posts are
// the "lonely" ones). The declaration record is published from a visitor's own
// session via public/index.html, same as homemixer.

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
}

const SERVICE_DID = "did:web:onlythelonely.bisks.net";

// Anyone can publish the generator record, so there is no fixed owner DID to
// validate; getFeedSkeleton only checks the rkey.
const FEED_RKEY = "onlythelonely";

const APPVIEW = "https://public.api.bsky.app/xrpc";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/.well-known/did.json") return didDocument();
    if (url.pathname === "/xrpc/app.bsky.feed.describeFeedGenerator") {
      return json({ did: SERVICE_DID, feeds: [] });
    }
    if (url.pathname === "/xrpc/app.bsky.feed.getFeedSkeleton") {
      return getFeedSkeleton(url, request).catch((err) =>
        json({ error: "InternalError", message: String(err?.message || err) }, 500),
      );
    }
    return env.ASSETS.fetch(request);
  },
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
    },
  });
}

function didDocument(): Response {
  return json({
    "@context": ["https://www.w3.org/ns/did/v1"],
    id: SERVICE_DID,
    service: [
      {
        id: "#bsky_fg",
        type: "BskyFeedGenerator",
        serviceEndpoint: "https://onlythelonely.bisks.net",
      },
    ],
  });
}

// A Worker request has a hard subrequest ceiling (50 on the free plan), and
// getFeedSkeleton is a synchronous call the AppView gives a short timeout.
// Budget: up to FOLLOWS_PAGES follow-list pages + AUTHORS_PER_REQUEST
// getAuthorFeed calls stays under 50. A follow list bigger than
// FOLLOWS_PAGES * 100 is read only as far as that, and authors beyond
// AUTHORS_PER_REQUEST are sampled, with the sample rotating every
// ROTATE_MINUTES so every follow gets its turn over a day of refreshes.
const FOLLOWS_PAGES = 8; // 800 follows read per request
const AUTHORS_PER_REQUEST = 40;
const ROTATE_MINUTES = 15;
const POSTS_PER_AUTHOR = 30; // getAuthorFeed max is 100; 30 reaches back days for most accounts
const MAX_AGE_DAYS = 14; // older unliked posts are archaeology, not loneliness

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;

interface Candidate {
  uri: string;
  indexedAt: string;
}

async function getFeedSkeleton(url: URL, request: Request): Promise<Response> {
  const feedUri = url.searchParams.get("feed") || "";
  const rkey = feedUri.split("/").pop() || "";
  if (feedUri && rkey !== FEED_RKEY) {
    return json({ error: "UnknownFeed", message: `this service doesn't serve ${feedUri}` }, 400);
  }

  const limit = clamp(parseInt(url.searchParams.get("limit") || "", 10) || DEFAULT_LIMIT, 1, MAX_LIMIT);
  const offset = clamp(parseInt(url.searchParams.get("cursor") || "0", 10) || 0, 0, 100000);

  const requesterDid = decodeRequesterDid(url, request);
  if (!requesterDid) return json({ feed: [] });

  const posts = await lonelyPosts(requesterDid);
  const page = posts.slice(offset, offset + limit);
  return json({
    feed: page.map((p) => ({ post: p.uri })),
    cursor: offset + limit < posts.length ? String(offset + limit) : undefined,
  });
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

// Reads the requester's DID off the Authorization JWT the Bluesky app attaches
// to getFeedSkeleton, WITHOUT verifying its signature — same documented
// trade-off as sites/homemixer: the only thing the DID selects is whose
// public follow graph to read, every input and output is public, and nothing
// is written. Verify properly before this ever gates anything private.
// ?did= lets the same-origin preview on index.html ask without a JWT.
function decodeRequesterDid(url: URL, request: Request): string | null {
  const previewDid = url.searchParams.get("did");
  if (previewDid && previewDid.startsWith("did:")) return previewDid;

  const auth = request.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m) return null;
  const parts = m[1].split(".");
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(parts[1]));
    return typeof payload.iss === "string" && payload.iss.startsWith("did:") ? payload.iss : null;
  } catch {
    return null;
  }
}

function base64UrlDecode(s: string): string {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return atob(padded);
}

async function lonelyPosts(requesterDid: string): Promise<Candidate[]> {
  const follows = await getFollows(requesterDid);
  if (follows.length === 0) return [];

  // Deterministic within a rotation window so paging doesn't reshuffle.
  const rng = mulberry32(hashSeed(`${requesterDid}|${Math.floor(Date.now() / (ROTATE_MINUTES * 60_000))}`));
  const authors = sample(follows, AUTHORS_PER_REQUEST, rng);

  const cutoff = Date.now() - MAX_AGE_DAYS * 86_400_000;
  const lists = await Promise.all(authors.map((did) => getUnlikedPosts(did, cutoff)));
  return lists.flat().sort((a, b) => Date.parse(b.indexedAt) - Date.parse(a.indexedAt));
}

async function xrpc(method: string, params: Record<string, string | number>): Promise<any> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  const res = await fetch(`${APPVIEW}/${method}?${qs.toString()}`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${method} failed (${res.status})`);
  return res.json();
}

async function getFollows(actor: string): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < FOLLOWS_PAGES; i++) {
    let page: any;
    try {
      page = await xrpc("app.bsky.graph.getFollows", { actor, limit: 100, ...(cursor ? { cursor } : {}) });
    } catch {
      break; // best-effort: a failed page just means a smaller pool
    }
    for (const f of page.follows || []) out.push(f.did);
    if (!page.cursor) break;
    cursor = page.cursor;
  }
  return out;
}

async function getUnlikedPosts(actor: string, cutoffMs: number): Promise<Candidate[]> {
  try {
    const page = await xrpc("app.bsky.feed.getAuthorFeed", {
      actor,
      limit: POSTS_PER_AUTHOR,
      filter: "posts_no_replies",
    });
    const out: Candidate[] = [];
    for (const item of page.feed || []) {
      if (item.reason) continue; // a repost of someone else's post
      const p = item.post;
      if (!p || p.author?.did !== actor) continue;
      if ((p.likeCount || 0) !== 0) continue;
      const indexedAt = p.indexedAt || p.record?.createdAt;
      if (!indexedAt || Date.parse(indexedAt) < cutoffMs) continue;
      out.push({ uri: p.uri, indexedAt });
    }
    return out;
  } catch {
    return []; // one unreachable author shouldn't sink the feed
  }
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sample<T>(list: T[], n: number, rng: () => number): T[] {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, n);
}
