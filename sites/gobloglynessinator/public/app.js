// gobloglynessinator: download a repo, find self-reply threads longer than 4
// posts, render each as a blog post. All in the browser, nothing stored.
import { fetchRepoRecordsWithKeys } from "./lib/car.js";

const MIN_POSTS = 5; // "longer than 4 skeets" is the product ask, not a safety cap
const $ = (id) => document.getElementById(id);
const DEFAULT = "godoglyness.bsky.social";
let threads = [];
let current = null; // { did, handle }

export function cleanHandle(s) { return (s || "").trim().replace(/^@/, "").toLowerCase(); }

// Group posts into self-reply threads: root post by the author, every other
// post replying (transitively) to an author post within the same root.
export function buildThreads(records, did) {
  const byUri = new Map();
  for (const r of records) byUri.set(r.uri, r);
  const groups = new Map();
  for (const r of records) {
    const rep = r.value.reply;
    if (!rep) { if (!groups.has(r.uri)) groups.set(r.uri, []); continue; }
    // a reply only counts if its parent is also the author's own post
    if (!byUri.has(rep.parent.uri)) continue;
    const root = rep.root.uri;
    if (!byUri.has(root)) continue;
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(r);
  }
  const out = [];
  for (const [root, replies] of groups) {
    const posts = [byUri.get(root), ...replies].sort((a, b) =>
      (a.value.createdAt || "").localeCompare(b.value.createdAt || ""));
    if (posts.length >= MIN_POSTS) out.push({ root, did, posts, rkey: root.split("/").pop() });
  }
  out.sort((a, b) => (b.posts[0].value.createdAt || "").localeCompare(a.posts[0].value.createdAt || ""));
  return out;
}

export function titleOf(t) {
  const first = t.posts[0].value.text.split("\n").find((l) => l.trim()) || "untitled";
  return first.replace(/^[~\s]+|[~\s]+$/g, "") || "untitled";
}
function paragraphs(t) {
  // skip the first line of post 1 when it was used as the title
  const posts = t.posts.map((p) => ({ ...p, text: p.value.text }));
  const lines = posts[0].text.split("\n");
  const i = lines.findIndex((l) => l.trim());
  lines.splice(i, 1);
  posts[0].text = lines.join("\n").trim();
  return posts;
}

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) e[k] = v;
  for (const k of kids) e.append(k);
  return e;
}
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";

function imagesOf(p, did) {
  const emb = p.value.embed;
  const imgs = emb && (emb.images || (emb.media && emb.media.images));
  return (imgs || []).map((im) => ({
    alt: im.alt || "",
    src: im.image && im.image.ref && im.image.ref.$link
      ? `https://cdn.bsky.app/img/feed_fullsize/plain/${did}/${im.image.ref.$link}@jpeg` : null,
  }));
}

function renderIndex() {
  const box = $("index");
  box.replaceChildren();
  $("post").hidden = true;
  box.hidden = false;
  if (!threads.length) { $("status").textContent = "no threads longer than 4 skeets found."; return; }
  $("status").textContent = `${threads.length} blog post${threads.length === 1 ? "" : "s"}`;
  for (const t of threads) {
    const first = paragraphs(t)[0].text || paragraphs(t)[1].text;
    box.append(el("div", { className: "entry" },
      el("a", { className: "t", href: "#" + t.rkey, textContent: titleOf(t) }),
      el("div", { className: "meta", textContent: `${fmtDate(t.posts[0].value.createdAt)} · ${t.posts.length} skeets` }),
      el("p", { textContent: first.length > 200 ? first.slice(0, 200) + "…" : first })));
  }
}

function renderPost(t) {
  $("index").hidden = true;
  const box = $("post");
  box.replaceChildren();
  box.hidden = false;
  $("status").textContent = "";
  const url = location.origin + location.pathname + "#" + t.rkey;
  box.append(
    el("a", { href: "#", textContent: "← all posts" }),
    el("h2", { textContent: titleOf(t) }),
    el("div", { className: "meta", textContent: `${current.handle} · ${fmtDate(t.posts[0].value.createdAt)} · ${t.posts.length} skeets` }));
  for (const p of paragraphs(t)) {
    for (const im of imagesOf(p, t.did)) {
      if (im.alt) box.append(el("blockquote", { textContent: im.alt }));
      else if (im.src) box.append(el("figure", {}, el("img", { src: im.src, alt: "", loading: "lazy" })));
    }
    if (p.text) box.append(el("p", { textContent: p.text }));
  }
  const compose = "https://bsky.app/intent/compose?text=" +
    encodeURIComponent(`${titleOf(t)}\n${url}`);
  box.append(el("div", { className: "actions" },
    el("a", { className: "btn", href: compose, target: "_blank", rel: "noopener", textContent: "share on bluesky" }),
    el("a", { href: `https://bsky.app/profile/${t.did}/post/${t.rkey}`, target: "_blank", rel: "noopener", textContent: "original thread" })));
  document.title = titleOf(t) + " — gobloglynessinator";
  scrollTo(0, 0);
}

function route() {
  const key = location.hash.slice(1);
  const t = key && threads.find((x) => x.rkey === key);
  if (t) renderPost(t); else { document.title = "the gobloglynessinator"; renderIndex(); }
}

async function run(handleRaw) {
  const handle = cleanHandle(handleRaw);
  if (!handle) return;
  $("go").disabled = true;
  $("index").hidden = true; $("post").hidden = true;
  try {
    $("status").textContent = "resolving " + handle + " …";
    const r = await fetch("https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(handle));
    if (!r.ok) throw new Error("couldn't resolve that handle");
    const did = (await r.json()).did;
    const doc = await (did.startsWith("did:web:")
      ? fetch(`https://${did.slice(8)}/.well-known/did.json`)
      : fetch("https://plc.directory/" + did)).then((x) => x.json());
    const svc = (doc.service || []).find((s) => s.id === "#atproto_pds");
    if (!svc) throw new Error("no PDS in DID document");
    const { records } = await fetchRepoRecordsWithKeys(svc.serviceEndpoint, did, "app.bsky.feed.post",
      (m) => { $("status").textContent = m; });
    current = { did, handle };
    threads = buildThreads(records, did);
    $("who").textContent = handle;
    route();
  } catch (e) {
    $("status").textContent = "failed: " + e.message;
  } finally {
    $("go").disabled = false;
  }
}

if (typeof document !== "undefined") {
  $("form").addEventListener("submit", (e) => { e.preventDefault(); run($("handle").value); });
  $("secret").addEventListener("click", () => {
    const i = $("handle"); i.value = "@cee.wtf";
    i.dispatchEvent(new Event("input", { bubbles: true })); i.focus();
  });
  addEventListener("hashchange", route);
  run(DEFAULT);
}
