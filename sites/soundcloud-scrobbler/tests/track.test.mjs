import test from "node:test";
import assert from "node:assert/strict";
import { parseTrack, thresholdMs, Listen, tealRecord, rockskyRecord } from "../public/lib/track.js";

const s = { title: "Boards of Canada - Roygbiv", user: { username: "warp" }, duration: 150000, permalink_url: "https://soundcloud.com/x/y", created_at: "2019/03/01 10:00:00 +0000" };

test("parseTrack splits Artist - Title", () => {
  assert.deepEqual(parseTrack(s), { artist: "Boards of Canada", track: "Roygbiv", uploader: "warp", split: true });
  assert.equal(parseTrack(s, false).artist, "warp");
  assert.equal(parseTrack({ title: "plain", user: { username: "u" } }).artist, "u");
});
test("thresholdMs", () => {
  assert.equal(thresholdMs(150000), 75000);
  assert.equal(thresholdMs(1200000), 240000);
  assert.equal(thresholdMs(20000), Infinity);
});
test("Listen counts only continuous listening", () => {
  const l = new Listen(s);
  let due = false;
  for (let p = 0; p <= 74000; p += 500) due = l.progress(p);
  assert.equal(due, false);
  assert.equal(l.progress(74500) || l.progress(75000), true);
  const j = new Listen(s);
  j.progress(0); j.progress(100000); // seek
  assert.equal(j.listenedMs, 0);
});
test("records", () => {
  const t = tealRecord(s, { startedAt: 0 });
  assert.equal(t.trackName, "Roygbiv");
  assert.equal(t.artists[0].artistName, "Boards of Canada");
  assert.equal(t.playedTime, "1970-01-01T00:00:00.000Z");
  assert.equal(t.duration, 150);
  const r = rockskyRecord(s, { startedAt: 0 });
  assert.equal(r.title, "Roygbiv");
  assert.equal(r.year, 2019);
  assert.equal(r.duration, 150);
});
