import { STYLES, renderTileHtml } from "./lib/render.js";
import { fetchPost, normalizePost, fetchImage } from "./lib/bsky.js";
import { buildTile, buildZip, manifestJson } from "./lib/tilepack.js";

const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
const params = new URLSearchParams(location.search);

let view = null;        // raw post view from the appview
let loaded = null;      // { post, images: [{path,type,bytes}], avatar }
let style = params.get("style") && STYLES.some((s) => s.id === params.get("style")) ? params.get("style") : "card";
let accentTouched = false;
const blobUrls = [];

function setStatus(msg, err) { const s = $("status"); s.textContent = msg; s.classList.toggle("err", !!err); }

// style buttons
for (const s of STYLES) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "style"; b.dataset.id = s.id;
  b.innerHTML = `${s.label}<small>${s.blurb}</small>`;
  b.addEventListener("click", () => { style = s.id; refresh(); });
  $("styles").append(b);
}

function options() {
  return {
    style,
    accent: accentTouched ? $("oAccent").value : null,
    showImages: $("oImages").checked,
    showStats: $("oStats").checked,
    showDate: $("oDate").checked,
    showSource: $("oSource").checked,
  };
}

// Assemble the post with downloaded image resources attached. Re-run when
// the full-size toggle changes, since that changes which URLs we fetch.
async function load(full) {
  const post = normalizePost(view, full);
  const got = await Promise.all(post.images.map((img, i) => fetchImage(img.url, `/img${i}`)));
  post.images = post.images.map((img, i) => (got[i] ? { ...img, path: got[i].path } : null)).filter(Boolean);
  const files = got.filter(Boolean);
  const av = post.avatarUrl ? await fetchImage(post.avatarUrl, "/avatar") : null;
  if (av) { post.avatarPath = av.path; files.push(av); }
  loaded = { post, files, avatar: av, full };
}

function manifestFor(post, opts) {
  const text = post.text.replace(/\s+/g, " ").trim();
  const meta = {
    name: `${post.displayName || post.handle}: ${text}`.slice(0, 90) || post.handle,
    description: `A Bluesky post by @${post.handle}, as a ${STYLES.find((s) => s.id === opts.style).label} tile.`,
    sizing: { width: 520, height: Math.min(900, 230 + Math.ceil(text.length / 38) * 26 + (opts.showImages && post.images.length ? 300 : 0)) },
    categories: ["social"],
  };
  if (loaded.avatar) meta.icons = [{ src: loaded.avatar.path }];
  return meta;
}

function tileFiles(post, opts) {
  const html = renderTileHtml(post, opts);
  const files = [{ path: "/", type: "text/html", bytes: enc.encode(html) }];
  if (opts.showImages) for (const f of loaded.files) if (f.path.startsWith("/img")) files.push({ path: f.path, type: f.type, bytes: f.bytes });
  if (loaded.avatar) files.push({ path: loaded.avatar.path, type: loaded.avatar.type, bytes: loaded.avatar.bytes });
  return files;
}

function refresh() {
  if (!loaded) return;
  for (const b of $("styles").children) b.setAttribute("aria-pressed", String(b.dataset.id === style));
  const opts = options();
  blobUrls.splice(0).forEach(URL.revokeObjectURL);
  const map = {};
  for (const f of loaded.files) { const u = URL.createObjectURL(new Blob([f.bytes], { type: f.type })); blobUrls.push(u); map[f.path] = u; }
  $("preview").srcdoc = renderTileHtml(loaded.post, opts, (p) => map[p] || p);
  $("size").textContent = "· " + fmt(tileFiles(loaded.post, opts).reduce((n, f) => n + f.bytes.length, 0));
  $("intent").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(`turned this post into a web tile: ${loaded.post.url}\nvia https://posttile.bisks.net`);
}
const fmt = (n) => (n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(2) + " MB");

function download(bytes, name, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const slug = () => (loaded.post.handle + "-" + loaded.post.url.split("/").pop()).replace(/[^a-z0-9.-]+/gi, "-");

$("dlTile").addEventListener("click", async () => {
  const opts = options();
  download(await buildTile(manifestFor(loaded.post, opts), tileFiles(loaded.post, opts)), slug() + ".tile", "application/octet-stream");
});
$("dlZip").addEventListener("click", () => {
  const opts = options();
  const entries = tileFiles(loaded.post, opts).map((f) => ({ name: f.path === "/" ? "index.html" : f.path.slice(1), bytes: f.bytes }));
  entries.push({ name: "manifest.json", bytes: enc.encode(manifestJson(manifestFor(loaded.post, opts))) });
  download(buildZip(entries), slug() + ".zip", "application/zip");
});
$("dlHtml").addEventListener("click", () => {
  const opts = { ...options(), showImages: false };
  download(enc.encode(renderTileHtml(loaded.post, opts)), "index.html", "text/html");
});

for (const id of ["oImages", "oStats", "oDate", "oSource"]) $(id).addEventListener("change", refresh);
$("oAccent").addEventListener("input", () => { accentTouched = true; refresh(); });
$("accentReset").addEventListener("click", () => { accentTouched = false; refresh(); });
$("oFull").addEventListener("change", async () => {
  if (!view) return;
  setStatus("fetching images…");
  await load($("oFull").checked);
  setStatus("");
  refresh();
});

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("url").value.trim();
  if (!input) return;
  $("go").disabled = true;
  setStatus("fetching the post…");
  try {
    view = await fetchPost(input);
    setStatus("fetching images…");
    await load($("oFull").checked);
    $("studio").hidden = false;
    setStatus(`got @${loaded.post.handle}'s post — pick a look.`);
    history.replaceState(null, "", "?" + new URLSearchParams({ post: input, style }));
    refresh();
  } catch (err) {
    setStatus(err.message || String(err), true);
  } finally {
    $("go").disabled = false;
  }
});

if (params.get("post")) { $("url").value = params.get("post"); $("form").requestSubmit(); }
