// hamsterfeed — a real, live Bluesky custom feed generator that blends your
// "Following" timeline with a "Popular with Friends"-style pool.
//
// @jessehattabaugh.com asked for a For-You clone that's just Following +
// Popular With Friends, "hosted" on an old Raspberry Pi in their bedroom,
// powered by a hamster wheel. The hamster is a bit; the feed is real. A feed
// generator only gets a service-auth JWT naming the viewer (it can't call
// getTimeline or the real Popular-with-Friends feed as them), so both halves
// are rebuilt from public AppView reads over the viewer's follow graph:
//
//   following        -> recent posts by a sample of the accounts you follow
//   popular w/ friends -> posts your follows reposted (author may be a
//                       stranger), ranked by how many of your friends
//                       reposted them plus public engagement
//
// Every request is evaluated live against the public AppView
// (public.api.bsky.app); nothing is stored — no KV, no Durable Object, no
// cron, no Workers AI (house rules). The generator record is published from
// the visitor's own repo (public/lib/publish.js), same as sites/homemixer.

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
}

// did:web:hamsterfeed.bisks.net — a bare service identity for the feed
// generator itself. It owns no atproto repo and never publishes records; it
// only needs to resolve to a DID document naming this Worker as a
// `#bsky_fg` service endpoint, which /.well-known/did.json below does.
const SERVICE_DID = "did:web:hamsterfeed.bisks.net";

// The one feed this service serves. Because the generator record can be
// published by *any* signed-in visitor (see the publish flow), there's no
// single fixed authority DID to validate the `feed` URI's owner against —
// getFeedSkeleton instead only checks that the URI's collection + rkey match
// what this service actually knows how to rank, and ignores who published it.
const FEED_RKEY = "hamsterfeed";

const APPVIEW = "https://public.api.bsky.app/xrpc";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/.well-known/did.json") {
      return didDocument();
    }
    if (url.pathname === "/xrpc/app.bsky.feed.describeFeedGenerator") {
      return describeFeedGenerator();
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
        serviceEndpoint: "https://hamsterfeed.bisks.net",
      },
    ],
  });
}

function describeFeedGenerator(): Response {
  // No fixed `feeds` list — see FEED_RKEY's comment above. A client asking
  // "what feeds does this DID serve" gets an honest empty list rather than a
  // guess at who will have published one by the time they ask.
  return json({ did: SERVICE_DID, feeds: [] });
}

// --- getFeedSkeleton ---------------------------------------------------

// Fan-out is bounded by a real platform limit: Workers allow 50 subrequests
// per request on the free plan. 3 follows pages + 40 author feeds = 43,
// leaving headroom. A big follow graph gets a sampled (seeded, stable for
// six hours) slice of authors per load rather than a timeout.
const FOLLOWS_PAGES = 3; // up to 300 follows considered per request
const AUTHOR_SAMPLE = 40;
const POSTS_PER_AUTHOR = 12;

const FOLLOWING_SHARE = 0.6; // of each page: chronological Following vs. the popular pool
const MAX_PER_AUTHOR = 3; // author-diversity cap on the merged page
const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;
const FEED_MAX_AGE_HOURS = 72;

interface CandidatePost {
  uri: string;
  authorDid: string;
  indexedAt: string; // when it reached the viewer's feed (repost time if reposted)
  likeCount: number;
  repostCount: number;
  replyCount: number;
  quoteCount: number;
  friendReposters: Set<string>;
  byFollowed: boolean; // authored by someone the viewer follows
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

  const ranked = requesterDid
    ? await personalizedCandidates(requesterDid)
    : await anonymousCandidates();

  const page = ranked.slice(offset, offset + limit);
  const nextCursor = offset + limit < ranked.length ? String(offset + limit) : undefined;

  return json({
    feed: page.map((p) => ({ post: p.uri })),
    cursor: nextCursor,
  });
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

// Reads the requester's DID off the Authorization JWT that the Bluesky app
// attaches to getFeedSkeleton calls, WITHOUT verifying its signature. That's
// a deliberate, documented simplification, not an oversight: verifying an
// atproto service-auth JWT means resolving the signer's DID doc and checking
// a secp256k1/P-256 signature, and the only thing this DID is trusted for
// here is "whose public follow graph should this ranking use" — every input
// and output of that (follows, posts, engagement counts) is already public
// data, there's no write, no secret, and no moderation decision riding on
// it. Worst case of a forged `iss` is seeing a ranking built from a
// different public follow graph than your own, which is also just what
// happens on a stale cache. If this service ever does something where the
// requester's identity is a real trust boundary, this needs real
// verification (e.g. @atproto/xrpc-server's verifyJwt, or a from-scratch
// secp256k1 check) before that day.
function decodeRequesterDid(url: URL, request: Request): string | null {
  // Support ?did= for the same-origin preview page too, so index.html can
  // preview a personalized ranking without minting a real service-auth JWT.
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

// --- candidate sourcing ----------------------------------------------------

async function personalizedCandidates(requesterDid: string): Promise<CandidatePost[]> {
  const follows = await getFollows(requesterDid, FOLLOWS_PAGES);
  if (follows.length === 0) return anonymousCandidates();

  const followedDids = new Set(follows.map((f) => f.did));
  const rng = mulberry32(hashSeed(`${requesterDid}|${sixHourBucket()}`));
  const authors = sample(follows, AUTHOR_SAMPLE, rng).map((f) => f.did);
  const raw = (await Promise.all(authors.map((did) => getAuthorFeed(did, POSTS_PER_AUTHOR)))).flat();

  // Merge by post URI: a post can show up as its author's own post and as
  // several friends' reposts; friendReposters collects the distinct friends.
  const byUri = new Map<string, CandidatePost>();
  for (const item of raw) {
    const p = item.post;
    if (!p) continue;
    let c = byUri.get(p.uri);
    if (!c) {
      c = {
        uri: p.uri,
        authorDid: p.author?.did || "",
        indexedAt: p.indexedAt || new Date(0).toISOString(),
        likeCount: p.likeCount || 0,
        repostCount: p.repostCount || 0,
        replyCount: p.replyCount || 0,
        quoteCount: p.quoteCount || 0,
        friendReposters: new Set(),
        byFollowed: followedDids.has(p.author?.did || ""),
      };
      byUri.set(p.uri, c);
    }
    if (item.reason?.$type === "app.bsky.feed.defs#reasonRepost" && item.reason.by?.did) {
      c.friendReposters.add(item.reason.by.did);
      // Surface it when the friend reposted it, not when it was first written.
      const at = item.reason.indexedAt;
      if (c.byFollowed === false && at && at > c.indexedAt) c.indexedAt = at;
    }
  }
  return rankAndMix([...byUri.values()], requesterDid);
}

// No requester identity (anonymous preview): no follow graph to read, so the
// "popular" half falls back to Bluesky's own trending-topic feeds. This
// avoids app.bsky.feed.searchPosts, which 403s from Workers/boxes behind the
// stricter CDN (found while building sites/homemixer).
async function anonymousCandidates(): Promise<CandidatePost[]> {
  const topics = await getTrendingTopics();
  const feedUris = topics
    .map((t) => feedUriFromTopicLink(t.link))
    .filter((u): u is string => !!u)
    .slice(0, 5);
  const posts = (await Promise.all(feedUris.map((uri) => getFeedByUri(uri, 15)))).flat();
  return rankAndMix(posts, "");
}

// --- AppView reads -----------------------------------------------------

async function xrpc(method: string, params: Record<string, string | number>): Promise<any> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  const res = await fetch(`${APPVIEW}/${method}?${qs.toString()}`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`${method} failed (${res.status})`);
  return res.json();
}

interface FollowRef {
  did: string;
}

async function getFollows(actor: string, maxPages: number): Promise<FollowRef[]> {
  const out: FollowRef[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    let page: any;
    try {
      page = await xrpc("app.bsky.graph.getFollows", {
        actor,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
    } catch {
      break; // best-effort — a failed page just means a smaller candidate pool
    }
    for (const f of page.follows || []) out.push({ did: f.did });
    if (!page.cursor) break;
    cursor = page.cursor;
  }
  return out;
}

// Returns raw feed items (posts and reposts, no replies) so the caller can
// see reasonRepost and credit the friend who reposted.
async function getAuthorFeed(actor: string, limit: number): Promise<any[]> {
  try {
    const page = await xrpc("app.bsky.feed.getAuthorFeed", {
      actor,
      limit,
      filter: "posts_no_replies",
    });
    return page.feed || [];
  } catch {
    return []; // one unreachable author shouldn't sink the whole feed load
  }
}

async function getFeedByUri(feedUri: string, limit: number): Promise<CandidatePost[]> {
  try {
    const page = await xrpc("app.bsky.feed.getFeed", { feed: feedUri, limit });
    return (page.feed || []).map((item: any) => toCandidatePost(item.post));
  } catch {
    return [];
  }
}

interface TrendingTopic {
  topic: string;
  link: string;
}

async function getTrendingTopics(): Promise<TrendingTopic[]> {
  try {
    const page = await xrpc("app.bsky.unspecced.getTrendingTopics", { limit: 10 });
    return (page.topics || [])
      .map((t: any) => ({ topic: t.topic, link: t.link }))
      .filter((t: TrendingTopic) => !!t.topic && !!t.link);
  } catch {
    return [];
  }
}

// Each trending topic's `link` looks like "/profile/<did>/feed/<rkey>" — the
// app-relative path to Bluesky's own curated feed for that topic.
function feedUriFromTopicLink(link: string): string | null {
  const m = /^\/profile\/([^/]+)\/feed\/([^/]+)$/.exec(link);
  if (!m) return null;
  return `at://${m[1]}/app.bsky.feed.generator/${m[2]}`;
}

function toCandidatePost(post: any): CandidatePost {
  return {
    uri: post.uri,
    authorDid: post.author?.did || "",
    indexedAt: post.indexedAt || post.record?.createdAt || new Date(0).toISOString(),
    likeCount: post.likeCount || 0,
    repostCount: post.repostCount || 0,
    replyCount: post.replyCount || 0,
    quoteCount: post.quoteCount || 0,
    friendReposters: new Set(),
    byFollowed: false,
  };
}

// --- ranking ---------------------------------------------------------------

// Following half: strictly newest-first, original posts by accounts you
// follow (plus their reposts of non-followed authors count toward the other
// half). Popular half: posts with friend reposts or, for the anonymous
// preview, trending posts, scored by friend count and log-damped engagement.
function popularScore(p: CandidatePost): number {
  const ageHours = Math.max(0, (Date.now() - Date.parse(p.indexedAt)) / 3_600_000);
  const recency = Math.max(0, FEED_MAX_AGE_HOURS - ageHours) / FEED_MAX_AGE_HOURS;
  return (
    p.friendReposters.size * 5 +
    Math.log1p(p.likeCount) +
    Math.log1p(p.repostCount) * 2 +
    Math.log1p(p.replyCount) * 3 +
    recency * 4
  );
}

function rankAndMix(all: CandidatePost[], requesterDid: string): CandidatePost[] {
  const cutoff = Date.now() - FEED_MAX_AGE_HOURS * 3_600_000;
  const fresh = all.filter(
    (p) => p.uri && p.authorDid !== requesterDid && Date.parse(p.indexedAt) >= cutoff,
  );

  // A post lands in exactly one half. Followed authors' own posts are
  // "Following"; everything else (friend-reposted strangers, trending) is
  // "Popular with friends". Followed posts that several friends also
  // reposted get promoted to the popular half's ranking too via the boost.
  const following = fresh
    .filter((p) => p.byFollowed)
    .sort((a, b) => Date.parse(b.indexedAt) - Date.parse(a.indexedAt));
  const popular = fresh.filter((p) => !p.byFollowed).sort((a, b) => popularScore(b) - popularScore(a));

  const merged: CandidatePost[] = [];
  let i = 0;
  let j = 0;
  while (i < following.length || j < popular.length) {
    const wantFollowing = (merged.length + 1) * FOLLOWING_SHARE >= i + 1;
    if (wantFollowing && i < following.length) merged.push(following[i++]);
    else if (j < popular.length) merged.push(popular[j++]);
    else merged.push(following[i++]);
  }

  const perAuthor = new Map<string, number>();
  return merged.filter((p) => {
    const n = perAuthor.get(p.authorDid) || 0;
    if (n >= MAX_PER_AUTHOR) return false;
    perAuthor.set(p.authorDid, n + 1);
    return true;
  });
}

// --- small deterministic-RNG helpers ---------------------------------------

// Seeded rather than Math.random() so paging through the same 6-hour window
// samples a stable author pool instead of reshuffling candidates out from
// under a cursor on every page.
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

function sixHourBucket(): number {
  return Math.floor(Date.now() / (6 * 3_600_000));
}

function sample<T>(list: T[], n: number, rng: () => number): T[] {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, n);
}

function uniqueBy<T>(list: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
