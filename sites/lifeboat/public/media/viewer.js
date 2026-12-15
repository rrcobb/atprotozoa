// viewer.js — local gallery for a downloaded media folder / lifeboat zips.
// Everything stays in the browser: files are read through File handles and
// object URLs, never uploaded.
import { listZip, readEntry } from "./zip-read.js";

const $ = (id) => document.getElementById(id);
const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif", heic: "image/heic", bmp: "image/bmp", svg: "image/svg+xml", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4v: "video/mp4", mp3: "audio/mpeg" };
// Thumbnails decode in parallel up to this many at once so a screenful of
// 20 MP photos doesn't exhaust browser memory.
const THUMB_CONCURRENCY = 4;
const THUMB_PX = 360;

let items = [];     // every media item found
let shown = [];     // filtered + sorted
let kind = "all";
let lbIndex = -1;
let lbUrl = null;

function ext(name) { return (name.split(".").pop() || "").toLowerCase(); }
function mimeOf(name) { return MIME[ext(name)] || ""; }
function kindOf(mime, name) {
  if (mime === "image/gif") return "gif";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  return "";
}
function fmtBytes(n) { return n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB"; }
function say(t, err) { const m = $("msg"); m.textContent = t; m.className = "msg" + (err ? " err" : ""); }

// ---- ingest -----------------------------------------------------------------

async function ingest(files) {
  say("reading…");
  const found = [];
  for (const f of files) {
    const name = f.webkitRelativePath || f.name;
    if (ext(f.name) === "zip") {
      try {
        for (const e of await listZip(f)) {
          const mime = mimeOf(e.name);
          const k = kindOf(mime, e.name);
          if (k) found.push({ name: e.name, kind: k, mime, size: e.usize, date: f.lastModified, entry: e });
        }
      } catch (err) {
        say(`couldn't read ${f.name}: ${err.message}`, true);
      }
      continue;
    }
    const mime = f.type || mimeOf(f.name);
    const k = kindOf(mime, f.name);
    if (k) found.push({ name, kind: k, mime, size: f.size, date: f.lastModified, file: f });
  }
  if (!found.length) { say("no photos or videos found in that selection.", true); return; }
  items = found;
  say("");
  $("intro").classList.add("hidden");
  $("gallery").classList.remove("hidden");
  render();
}

// Folder drops: walk FileSystemEntry trees to files.
async function filesFromDrop(dt) {
  const out = [];
  async function walk(entry) {
    if (entry.isFile) {
      out.push(await new Promise((res, rej) => entry.file(res, rej)));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      // readEntries returns batches; keep reading until it returns empty.
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const c of batch) await walk(c);
      }
    }
  }
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (entries.length) for (const e of entries) await walk(e);
  else out.push(...dt.files);
  return out;
}

// ---- grid -------------------------------------------------------------------

function sortItems(list) {
  const s = $("sort").value;
  const by = { name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), newest: (a, b) => b.date - a.date, oldest: (a, b) => a.date - b.date, big: (a, b) => b.size - a.size };
  return list.sort(by[s]);
}

const queue = [];
let active = 0;
const io = new IntersectionObserver((ents) => {
  for (const e of ents) {
    if (!e.isIntersecting) continue;
    io.unobserve(e.target);
    queue.push(e.target);
  }
  pump();
}, { rootMargin: "600px" });

function pump() {
  while (active < THUMB_CONCURRENCY && queue.length) {
    const cell = queue.shift();
    if (!cell.isConnected) continue;
    active++;
    thumb(cell).catch(() => { cell.querySelector(".ph").textContent = "⚠"; }).finally(() => { active--; pump(); });
  }
}

async function blobOf(it) {
  return it.file ? it.file : readEntry(it.entry, it.mime);
}

async function thumb(cell) {
  const it = shown[+cell.dataset.i];
  const blob = await blobOf(it);
  let url;
  if (it.kind === "video") {
    url = await videoFrame(blob);
  } else if (it.kind === "gif" || !window.createImageBitmap) {
    url = URL.createObjectURL(blob);
  } else {
    const bmp = await createImageBitmap(blob);
    const sc = Math.min(1, THUMB_PX / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * sc));
    c.height = Math.max(1, Math.round(bmp.height * sc));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    url = await new Promise((r) => c.toBlob((b) => r(URL.createObjectURL(b)), "image/jpeg", 0.8));
  }
  if (!cell.isConnected) { URL.revokeObjectURL(url); return; }
  const img = new Image();
  img.alt = "";
  img.src = url;
  cell.dataset.url = url;
  cell.querySelector(".ph").replaceWith(img);
}

function videoFrame(blob) {
  return new Promise((resolve, reject) => {
    const u = URL.createObjectURL(blob);
    const v = document.createElement("video");
    v.muted = true; v.preload = "metadata"; v.src = u;
    v.onerror = () => { URL.revokeObjectURL(u); reject(new Error("video")); };
    v.onloadeddata = () => { v.currentTime = Math.min(0.1, (v.duration || 1) / 2); };
    v.onseeked = () => {
      const c = document.createElement("canvas");
      const sc = Math.min(1, THUMB_PX / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * sc); c.height = Math.round(v.videoHeight * sc);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      c.toBlob((b) => resolve(URL.createObjectURL(b)), "image/jpeg", 0.8);
    };
  });
}

function render() {
  for (const c of $("grid").children) if (c.dataset.url) URL.revokeObjectURL(c.dataset.url);
  queue.length = 0;
  shown = sortItems(items.filter((i) => kind === "all" || i.kind === kind));
  const total = items.reduce((n, i) => n + i.size, 0);
  $("count").textContent = `${shown.length.toLocaleString()} of ${items.length.toLocaleString()} · ${fmtBytes(total)}`;
  const frag = document.createDocumentFragment();
  shown.forEach((it, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cell";
    b.dataset.i = i;
    b.title = it.name;
    b.innerHTML = '<span class="ph">▢</span>';
    if (it.kind !== "image") {
      const t = document.createElement("span");
      t.className = "tag";
      t.textContent = it.kind === "video" ? "▶ video" : "gif";
      b.appendChild(t);
    }
    frag.appendChild(b);
    io.observe(b);
  });
  $("grid").replaceChildren(frag);
}

// ---- lightbox ---------------------------------------------------------------

async function openLb(i) {
  if (i < 0 || i >= shown.length) return;
  lbIndex = i;
  const it = shown[i];
  $("lb").classList.remove("hidden");
  $("lbCap").textContent = `${it.name} · ${fmtBytes(it.size)} · ${i + 1} / ${shown.length}`;
  $("lbStage").replaceChildren();
  if (lbUrl) { URL.revokeObjectURL(lbUrl); lbUrl = null; }
  try {
    const blob = await blobOf(it);
    if (lbIndex !== i) return; // user moved on while it was loading
    lbUrl = URL.createObjectURL(blob);
    const el = document.createElement(it.kind === "video" ? "video" : "img");
    if (it.kind === "video") { el.controls = true; el.autoplay = true; }
    el.src = lbUrl;
    $("lbStage").replaceChildren(el);
  } catch (err) {
    $("lbStage").textContent = "couldn't open this file: " + err.message;
  }
}
function closeLb() {
  $("lb").classList.add("hidden");
  $("lbStage").replaceChildren();
  if (lbUrl) { URL.revokeObjectURL(lbUrl); lbUrl = null; }
  lbIndex = -1;
}

// ---- wiring -----------------------------------------------------------------

$("pickDir").onclick = () => $("dirInput").click();
$("pickFiles").onclick = () => $("fileInput").click();
$("dirInput").onchange = (e) => ingest([...e.target.files]);
$("fileInput").onchange = (e) => ingest([...e.target.files]);
$("again").onclick = () => {
  items = []; shown = []; render();
  $("gallery").classList.add("hidden");
  $("intro").classList.remove("hidden");
  $("dirInput").value = ""; $("fileInput").value = "";
};
const drop = $("drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", async (e) => ingest(await filesFromDrop(e.dataTransfer)));

$("kinds").onclick = (e) => {
  const b = e.target.closest("button[data-k]");
  if (!b) return;
  kind = b.dataset.k;
  for (const x of $("kinds").children) x.classList.toggle("on", x === b);
  render();
};
$("sort").onchange = render;
$("zoom").oninput = (e) => $("grid").style.setProperty("--s", e.target.value + "px");
$("grid").onclick = (e) => {
  const c = e.target.closest(".cell");
  if (c) openLb(+c.dataset.i);
};
$("lbClose").onclick = closeLb;
$("lbPrev").onclick = () => openLb(lbIndex - 1);
$("lbNext").onclick = () => openLb(lbIndex + 1);
$("lb").onclick = (e) => { if (e.target === $("lb") || e.target === $("lbStage")) closeLb(); };
document.addEventListener("keydown", (e) => {
  if (lbIndex < 0) return;
  if (e.key === "Escape") closeLb();
  else if (e.key === "ArrowLeft") openLb(lbIndex - 1);
  else if (e.key === "ArrowRight") openLb(lbIndex + 1);
});
