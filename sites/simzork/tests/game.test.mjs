import test from "node:test";
import assert from "node:assert/strict";
import { Game, buildWorld } from "../public/lib/game.js";

const mk = (n) => ({ did: "did:plc:" + n, handle: n + ".bsky.social", displayName: "P" + n, avatar: "", bio: "bio " + n });
const pool = Array.from({ length: 40 }, (_, i) => mk("u" + i));
const post = (i) => ({ uri: "at://x/app.bsky.feed.post/" + i, author: { handle: "a.b" }, likeCount: i,
  record: { text: "Hello zebra number " + i, createdAt: "2026-01-01T00:00:00Z" } });

function make(posts = [post(1), post(2)]) {
  const lines = [];
  const g = new Game(mk("me"), pool, { out: (p) => lines.push(p.map((x) => typeof x === "string" ? x : x.b ?? x.dim ?? x.pre ?? x.q ?? x.t).join("")), fetchPosts: async () => posts });
  g.rooms[0].visited = true;
  return { g, lines };
}

test("world is connected", () => {
  const { rooms } = buildWorld(mk("me"), pool);
  const seen = new Set([0]); const q = [0];
  while (q.length) for (const j of Object.values(rooms[q.pop()].exits)) if (!seen.has(j)) { seen.add(j); q.push(j); }
  assert.equal(seen.size, rooms.length);
});

test("take, deposit and score", async () => {
  const { g, lines } = make();
  await g.command("take shitpost");
  assert.equal(g.inv.length, 1);
  await g.command("put shitpost in case");
  assert.equal(g.caseItems.length, 1);
  const d = Object.keys(g.room.exits)[0];
  await g.command(d);
  assert.notEqual(g.cur, 0);
  await g.command("take zebra");
  assert.equal(g.inv.length, 1);
  await g.command("open post");
  await g.command("quit");
  assert.ok(lines.some((l) => l.includes("bsky.app") || l.includes("→")));
});

test("dark rooms and grue", async () => {
  const { g } = make([]);
  const d = Object.keys(g.room.exits)[0];
  await g.command(d);
  assert.ok(g.room.dark);
  g.eaten();
  assert.equal(g.cur, 0);
});

test("odd words don't crash", async () => {
  const { g } = make();
  for (const c of ["constructor", "toString", "take", "go", "x all", "put in case", "turn on lamp", "xyzzy"]) await g.command(c);
});
