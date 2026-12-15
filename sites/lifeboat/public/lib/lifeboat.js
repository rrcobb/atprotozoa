// lifeboat.js — everything the page does that isn't DOM: resolve an account,
// pull its whole repo as one CAR, inspect it, cross-check it against the
// live server, fetch media, and shape the readable exports.
import { resolvePds } from "./identity.js";
import { inspectCar, CAR_MAX_BYTES } from "./car.js";
import { makeZip } from "./zip.js";

const APPVIEW = "https://public.api.bsky.app";

// Media is zipped in parts this big. Two reasons it's a real number: classic
// ZIP can't exceed 4 GiB, and each part is held in tab memory until saved.
const PART_BYTES = 768 * 1024 * 1024;
const BLOB_CONCURRENCY = 4; // polite to a PDS, still much faster than serial

export function normalizeHandle(raw) {
  return String(raw || "").trim().replace(/^@+/, "").replace(/^at:\/\//, "").toLowerCase();
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).message || msg; } catch (_) {}
    throw new Error(msg || "request failed (" + res.status + ")");
  }
  return res.json();
}

// -> { did, handle, pds }
export async function resolveAccount(input) {
  const id = normalizeHandle(input);
  if (!id) throw new Error("type a handle first");
  let did = id;
  if (!id.startsWith("did:")) {
    if (!id.includes(".")) throw new Error("that doesn't look like a handle — try name.bsky.social");
    try {
      did = (await getJson(`${APPVIEW}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(id)}`)).did;
    } catch (e) {
      throw new Error(`couldn't find @${id} (${e.message})`);
    }
  }
  const pds = await resolvePds(did);
  if (!pds) throw new Error("couldn't find that account's home server (PDS)");
  let handle = id.startsWith("did:") ? did : id;
  if (id.startsWith("did:")) {
    try {
      const prof = await getJson(`${APPVIEW}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`);
      if (prof.handle) handle = prof.handle;
    } catch (_) {}
  }
  return { did, handle, pds: pds.replace(/\/$/, "") };
}

// Streams getRepo into chunks so progress can be shown; returns the whole
// file as a Blob (for saving) and, when small enough to parse in-tab, as
// bytes (for inspecting).
export async function downloadRepo(pds, did, onBytes) {
  const res = await fetch(`${pds}/xrpc/com.atproto.sync.getRepo?did=${encodeURIComponent(did)}`);
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).message || msg; } catch (_) {}
    throw new Error("the server wouldn't hand over the repo: " + (msg || res.status));
  }
  const total = Number(res.headers.get("content-length")) || 0;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(got, total);
  }
  const blob = new Blob(chunks, { type: "application/vnd.ipld.car" });
  let bytes = null;
  if (got <= CAR_MAX_BYTES) {
    bytes = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { bytes.set(c, o); o += c.length; }
  }
  return { blob, bytes, size: got };
}

export async function sha256Hex(blobOrBytes) {
  const buf = blobOrBytes instanceof Blob ? await blobOrBytes.arrayBuffer() : blobOrBytes;
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// What the server says right now, to hold the file up against.
export async function liveState(pds, did) {
  const out = { rev: null, collections: null, error: null };
  try {
    out.rev = (await getJson(`${pds}/xrpc/com.atproto.sync.getLatestCommit?did=${encodeURIComponent(did)}`)).rev;
  } catch (e) { out.error = e.message; }
  try {
    out.collections = (await getJson(`${pds}/xrpc/com.atproto.repo.describeRepo?repo=${encodeURIComponent(did)}`)).collections || [];
  } catch (e) { out.error = out.error || e.message; }
  return out;
}

// Every blob CID the server holds for this account, paged until the cursor
// comes back empty (no bulk equivalent exists for listBlobs).
export async function listBlobs(pds, did, onCount) {
  const cids = [];
  let cursor = "";
  do {
    const u = `${pds}/xrpc/com.atproto.sync.listBlobs?did=${encodeURIComponent(did)}&limit=1000` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
    const j = await getJson(u);
    cids.push(...(j.cids || []));
    cursor = j.cursor || "";
    if (onCount) onCount(cids.length);
  } while (cursor);
  return cids;
}

const EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/avif": ".avif", "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "audio/mpeg": ".mp3" };

// Downloads every blob and returns zip Blobs (several if the media is big)
// plus the CIDs that failed. onProgress(done, total, bytes).
export async function downloadBlobsZipped(pds, did, cids, onProgress) {
  const zips = [];
  const failed = [];
  let batch = [], batchBytes = 0, done = 0, totalBytes = 0;
  const flush = () => {
    if (!batch.length) return;
    zips.push(makeZip(batch));
    batch = []; batchBytes = 0;
  };
  let next = 0;
  async function worker() {
    while (next < cids.length) {
      const cid = cids[next++];
      try {
        const res = await fetch(`${pds}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`);
        if (!res.ok) throw new Error(String(res.status));
        const bytes = new Uint8Array(await res.arrayBuffer());
        const ext = EXT[(res.headers.get("content-type") || "").split(";")[0]] || "";
        if (batchBytes + bytes.length > PART_BYTES) flush();
        batch.push({ name: cid + ext, bytes });
        batchBytes += bytes.length;
        totalBytes += bytes.length;
      } catch (_) {
        failed.push(cid);
      }
      done++;
      onProgress(done, cids.length, totalBytes);
    }
  }
  await Promise.all(Array.from({ length: Math.min(BLOB_CONCURRENCY, cids.length) }, worker));
  flush();
  return { zips, failed, totalBytes };
}

export function inspect(bytes, onProgress) {
  return inspectCar(bytes, onProgress);
}

// ---- readable exports -------------------------------------------------------

function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function recordsJson(did, rev, records) {
  const body = JSON.stringify(
    { did, rev, exportedAt: new Date().toISOString(), records: records.map((r) => ({ uri: `at://${did}/${r.collection}/${r.rkey}`, value: r.value })) },
    (k, v) => (v instanceof Uint8Array ? { $bytes: b64(v) } : v),
    1,
  );
  return new Blob([body], { type: "application/json" });
}

function csvCell(s) {
  s = String(s == null ? "" : s);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function postsCsv(did, records) {
  const rows = [["created_at", "text", "reply", "images", "url"]];
  for (const r of records) {
    if (r.collection !== "app.bsky.feed.post") continue;
    const v = r.value;
    const imgs = v.embed && Array.isArray(v.embed.images) ? v.embed.images.length : 0;
    rows.push([v.createdAt || "", v.text || "", v.reply ? "yes" : "", imgs || "", `https://bsky.app/profile/${did}/post/${r.rkey}`]);
  }
  // BOM so Excel reads the emoji as UTF-8
  return { blob: new Blob(["﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" }), count: rows.length - 1 };
}

// A monthly all-day reminder that links back here — the page can't run on a
// schedule (nothing of yours is stored server-side), but your calendar can.
export function reminderIcs(handle) {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//lifeboat.bisks.net//EN",
    "BEGIN:VEVENT",
    `UID:lifeboat-${ymd}-${handle.replace(/[^a-z0-9.-]/gi, "")}@lifeboat.bisks.net`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART;VALUE=DATE:${ymd}`,
    "RRULE:FREQ=MONTHLY",
    "SUMMARY:Back up my Bluesky account",
    `DESCRIPTION:Two minutes: https://lifeboat.bisks.net/?h=${encodeURIComponent(handle)}`,
    "URL:https://lifeboat.bisks.net/",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return new Blob([lines.join("\r\n")], { type: "text/calendar" });
}

// ---- last-backup memory (this browser only) ---------------------------------

const KEY = "lifeboat.last";
export function loadLast() {
  try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) { return null; }
}
export function saveLast(o) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (_) {}
}

export function fmtBytes(n) {
  if (n < 1024) return n + " B";
  if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
  if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
  return (n / 1073741824).toFixed(2) + " GB";
}
