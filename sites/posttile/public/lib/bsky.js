// Resolve a pasted bluesky post link and normalize it for render.js.
const APPVIEW = "https://public.api.bsky.app/xrpc/";

// Accepts https://bsky.app/profile/<handle|did>/post/<rkey>, at://<did|handle>/app.bsky.feed.post/<rkey>
export function parsePostRef(input) {
  const s = String(input || "").trim();
  let m = s.match(/^at:\/\/([^/\s]+)\/app\.bsky\.feed\.post\/([a-z0-9]+)/i);
  if (!m) m = s.match(/\/profile\/@?([^/\s?#]+)\/post\/([a-z0-9]+)/i);
  if (!m) return null;
  return { actor: m[1].replace(/^@/, ""), rkey: m[2] };
}

async function getJson(path) {
  const r = await fetch(APPVIEW + path);
  if (!r.ok) throw new Error(`appview ${r.status}`);
  return r.json();
}

export async function fetchPost(input) {
  const ref = parsePostRef(input);
  if (!ref) throw new Error("that doesn't look like a bluesky post link");
  let did = ref.actor;
  if (!did.startsWith("did:")) did = (await getJson("com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(did))).did;
  const uri = `at://${did}/app.bsky.feed.post/${ref.rkey}`;
  const { posts } = await getJson("app.bsky.feed.getPosts?uris=" + encodeURIComponent(uri));
  if (!posts || !posts.length) throw new Error("post not found (deleted, or the account is private)");
  return posts[0];
}

// Image URLs to fetch as tile resources. `full` picks fullsize over thumbnails.
export function normalizePost(view, full) {
  const rec = view.record || {};
  const e = view.embed || {};
  const media = e.$type === "app.bsky.embed.recordWithMedia#view" ? e.media || {} : e;
  const recordView = e.$type === "app.bsky.embed.recordWithMedia#view" ? e.record && e.record.record : e.$type === "app.bsky.embed.record#view" ? e.record : null;
  const images = [];
  if (media.$type === "app.bsky.embed.images#view") {
    for (const i of media.images) images.push({ url: full ? i.fullsize : i.thumb, alt: i.alt || "" });
  } else if (media.$type === "app.bsky.embed.video#view" && media.thumbnail) {
    images.push({ url: media.thumbnail, alt: media.alt || "video thumbnail" });
  }
  const external = media.$type === "app.bsky.embed.external#view" ? media.external : null;
  let quote = null;
  if (recordView && recordView.author && recordView.value) {
    quote = { handle: recordView.author.handle, displayName: recordView.author.displayName, text: recordView.value.text || "" };
  }
  const rkey = view.uri.split("/").pop();
  return {
    handle: view.author.handle,
    displayName: view.author.displayName || "",
    avatarUrl: view.author.avatar || null,
    text: rec.text || "",
    facets: rec.facets || [],
    createdAt: rec.createdAt || view.indexedAt,
    url: `https://bsky.app/profile/${view.author.handle}/post/${rkey}`,
    images,
    external: external ? { uri: external.uri, title: external.title, description: external.description } : null,
    quote,
    counts: { likes: view.likeCount, reposts: view.repostCount, replies: view.replyCount, quotes: view.quoteCount },
  };
}

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

// Download an image as a tile resource; null if the CDN refuses (CORS) so the tile still builds.
export async function fetchImage(url, path) {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const type = (r.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
    const ext = EXT[type] || "jpg";
    return { path: `${path}.${ext}`, type, bytes: new Uint8Array(await r.arrayBuffer()) };
  } catch { return null; }
}
