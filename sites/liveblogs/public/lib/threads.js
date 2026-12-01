// threads.js — pure logic: turn an account's app.bsky.feed.post records into
// "liveblog" threads (a root post plus the author's own chained self-replies),
// then fold in like counts and pick the most-liked posts. No DOM, no fetch,
// so tests/threads.test.mjs can call it directly.

// records: [{ uri, value }] from the repo download. did: the author.
// minPosts: a thread needs at least this many of the author's own posts
// (root included) to count as a liveblog.
export function buildThreads(records, did, minPosts = 3) {
  const own = new Map(); // uri -> post
  for (const { uri, value } of records) {
    if (!uri.startsWith(`at://${did}/`) || !value) continue;
    own.set(uri, {
      uri,
      text: value.text || "",
      createdAt: value.createdAt || "",
      parent: value.reply?.parent?.uri || null,
      root: value.reply?.root?.uri || null,
      likes: 0,
      reposts: 0,
      replies: 0,
    });
  }
  const threads = new Map(); // root uri -> post[]
  for (const p of own.values()) {
    // A thread root is one of the author's posts that isn't a reply at all.
    // Replies belong to the thread only when their parent is also the
    // author's own post — replies into somebody else's thread aren't liveblog.
    let rootUri = null;
    if (!p.root) rootUri = p.uri;
    else if (own.has(p.root) && !own.get(p.root).root && p.parent && own.has(p.parent)) rootUri = p.root;
    if (!rootUri) continue;
    if (!threads.has(rootUri)) threads.set(rootUri, []);
    threads.get(rootUri).push(p);
  }
  const out = [];
  for (const [rootUri, posts] of threads) {
    if (posts.length < minPosts) continue;
    posts.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    out.push({ rootUri, posts, startedAt: posts[0].createdAt });
  }
  out.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)); // newest first
  return out;
}

// counts: Map uri -> { likes, reposts, replies } from the AppView.
export function applyCounts(threads, counts) {
  for (const t of threads) {
    for (const p of t.posts) {
      const c = counts.get(p.uri);
      if (c) { p.likes = c.likes; p.reposts = c.reposts; p.replies = c.replies; }
    }
    t.totalLikes = t.posts.reduce((n, p) => n + p.likes, 0);
    t.top = t.posts.reduce((best, p) => (p.likes > best.likes ? p : best), t.posts[0]);
  }
  return threads;
}

// The single most-liked post across every thread (ties go to the earliest).
export function topPost(threads) {
  let best = null, bestThread = null;
  for (const t of threads) {
    for (const p of t.posts) {
      if (!best || p.likes > best.likes) { best = p; bestThread = t; }
    }
  }
  return best ? { post: best, thread: bestThread } : null;
}

// Narrow to meeting-style liveblogs: keep a thread when any of its posts
// contains any of the comma-separated phrases. Blank phrases keep everything.
export function parseKeywords(s) {
  return (s || "").split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
}
export function keywordThreads(threads, keywords) {
  if (!keywords.length) return threads;
  return threads.filter((t) => t.posts.some((p) => { const x = p.text.toLowerCase(); return keywords.some((k) => x.includes(k)); }));
}

export function filterThreads(threads, query) {
  const q = (query || "").trim().toLowerCase();
  if (!q) return threads;
  return threads.filter((t) => t.posts.some((p) => p.text.toLowerCase().includes(q)));
}

export function normalizeHandle(s) {
  return (s || "").trim().replace(/^@/, "").replace(/^at:\/\//, "").replace(/^https?:\/\/(bsky\.app\/profile\/)?/, "").split("/")[0];
}

export function bskyUrl(uri, handle) {
  const rkey = uri.split("/").pop();
  return `https://bsky.app/profile/${handle}/post/${rkey}`;
}
