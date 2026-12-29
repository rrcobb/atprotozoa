// game.js — the simzork engine: world generation + command parser. No DOM in
// here; the page hands in an `out(parts)` callback and a `fetchPosts(did)`
// function, so it also runs under node.
//
// World: the handle's mutuals (moots.js) are ROOMS laid out on a lattice by
// random growth, so every room is reachable and the map is a loose blob of
// n/s/e/w passages. Rooms are grouped into regions named after trigrams (the
// "simcluster"). A room's objects are its occupant's recent posts, fetched
// lazily when you first walk in.

import { TRIGRAMS } from "./trigrams.js";

// A room shows its occupant's latest posts and no more. This is a product
// decision, not a data-safety cap: a text adventure room has to fit on a
// screen, and the AppView returns at most 100 per call anyway.
export const ROOM_POSTS = 25;
// Zork's load limit, kept on purpose: you can't carry the whole timeline.
export const CARRY = 6;
const REGION_SIZE = 8;
const PLACES = ["timeline", "grotto", "study", "cellar", "attic", "reading room",
  "bunker", "greenhouse", "archive", "workshop", "lighthouse", "burrow"];
const REGION_TAILS = ["Caverns", "Annex", "Wing", "Maze", "Depths", "Gallery", "Reaches"];
const FLAVOR = [
  "Passages twist and turn here, all alike.",
  "A faint smell of old hot takes hangs in the air.",
  "Somewhere a notification chimes, then thinks better of it.",
  "The walls are papered with screenshots.",
  "A draft carries the distant sound of someone quote-posting.",
  "There is a suspicious absence of ratio.",
];
const STOP = new Set(("this that with have from they them what when your just like about there their would "
  + "which will been were more some than then into only also very much even over make know does dont "
  + "https http www com").split(" "));
const DIRS = { n: "north", s: "south", e: "east", w: "west" };
const DELTA = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
const OPP = { n: "s", s: "n", e: "w", w: "e" };

const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const title = (s) => s.replace(/\b\w/g, (m) => m.toUpperCase());
const flat = (s) => String(s || "").replace(/\s+/g, " ").trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

// Lay out profiles on a lattice. Returns rooms[] with exits {n,s,e,w → index}.
export function buildWorld(self, pool) {
  const people = [self, ...shuffle(pool)];
  const rooms = [];
  const at = new Map(); // "x,y" → room index
  const open = []; // rooms that may still have a free neighbour cell
  const place = (p, x, y) => {
    const i = rooms.length;
    const place = PLACES[hash(p.did) % PLACES.length];
    rooms.push({ i, p, x, y, exits: {}, items: [], loaded: false, dark: false, visited: false,
      region: Math.floor(i / REGION_SIZE), place });
    at.set(x + "," + y, i);
    open.push(i);
    return i;
  };
  place(people[0], 0, 0);
  for (let k = 1; k < people.length; k++) {
    for (;;) {
      const oi = Math.floor(Math.random() * open.length);
      const r = rooms[open[oi]];
      const free = Object.keys(DELTA).filter((d) => !at.has((r.x + DELTA[d][0]) + "," + (r.y + DELTA[d][1])));
      if (!free.length) { open[oi] = open[open.length - 1]; open.pop(); continue; }
      const d = pick(free);
      const j = place(people[k], r.x + DELTA[d][0], r.y + DELTA[d][1]);
      r.exits[d] = j;
      rooms[j].exits[OPP[d]] = r.i;
      break;
    }
  }
  // a few extra passages so the map has loops, not just a tree
  for (const r of rooms) {
    for (const d of ["e", "s"]) {
      const j = at.get((r.x + DELTA[d][0]) + "," + (r.y + DELTA[d][1]));
      if (j !== undefined && r.exits[d] === undefined && Math.random() < 0.3) {
        r.exits[d] = j;
        rooms[j].exits[OPP[d]] = r.i;
      }
    }
  }
  const regions = [];
  for (let g = 0; g <= Math.floor((rooms.length - 1) / REGION_SIZE); g++) {
    regions.push(title(pick(TRIGRAMS)) + " " + pick(REGION_TAILS));
  }
  // the start room is a fixed open field, with the lamp, a label and a case
  const home = rooms[0];
  home.region = 0;
  home.loaded = true;
  home.isHome = true;
  home.items = [
    { id: "lamp", kind: "thing", name: "a brass lantern (your phone's flashlight, spiritually)", kw: "lamp",
      alias: ["lantern", "light", "flashlight", "phone"], desc: "It's a lantern. It says LAMP on the side, in case you forgot." },
    { id: "label", kind: "thing", name: "a tiny label that reads SHITPOST", kw: "shitpost",
      alias: ["label", "tiny"], desc: "You turn it over. On the back, in smaller letters: SHITPOST.", value: 1 },
  ];
  return { rooms, regions };
}

export class Game {
  constructor(self, pool, { out, fetchPosts }) {
    this.out = out;
    this.fetchPosts = fetchPosts;
    this.self = self;
    const w = buildWorld(self, pool);
    this.rooms = w.rooms;
    this.regions = w.regions;
    this.cur = 0;
    this.inv = [];
    this.caseItems = [];
    this.lit = false;
    this.score = 0;
    this.moves = 0;
    this.deaths = 0;
    this.visitedCount = 0;
  }

  // ── output helpers ────────────────────────────────────────────────────
  say(...parts) { this.out(parts); }
  get room() { return this.rooms[this.cur]; }
  nameOf(r) {
    return r.isHome ? `West of ${this.self.displayName}` : `${r.p.displayName}'s ${title(r.place)}`;
  }

  // ── items ─────────────────────────────────────────────────────────────
  static makePost(view, used, n) {
    const rec = view.record || {};
    const text = flat(rec.text) || "(a post with no words, only vibes)";
    let best = "";
    for (const w of text.toLowerCase().match(/[a-z]{4,}/g) || []) {
      if (!STOP.has(w) && w.length > best.length && !used.has(w)) best = w;
    }
    const kw = best || "post" + n;
    used.add(kw);
    const rkey = String(view.uri).split("/").pop();
    return {
      id: view.uri, kind: "post", kw, alias: [], text,
      name: `a post about “${kw}”`,
      likes: view.likeCount || 0, reposts: view.repostCount || 0,
      replies: view.replyCount || 0, quotes: view.quoteCount || 0,
      at: rec.createdAt || view.indexedAt || "",
      url: `https://bsky.app/profile/${view.author.handle}/post/${rkey}`,
      media: !!view.embed, value: 1 + (view.likeCount || 0),
    };
  }

  async load(r) {
    if (r.loaded) return;
    let views = [];
    try { views = await this.fetchPosts(r.p.did); } catch { views = []; }
    const used = new Set();
    r.items = views.slice(0, ROOM_POSTS).map((v, n) => Game.makePost(v, used, n + 1)).concat(r.items);
    r.dark = views.length === 0;
    r.loaded = true;
  }

  // ── describing ────────────────────────────────────────────────────────
  canSee() { return this.lit || !this.room.dark; }

  describe(full = true) {
    const r = this.room;
    this.say({ b: this.nameOf(r) }, { dim: `   — ${this.regions[r.region]}` });
    if (!this.canSee()) {
      this.say("It is pitch black. You are likely to be eaten by a grue.");
      return;
    }
    if (!full && r.visited) { this.exits(); return; }
    if (r.isHome) {
      this.say(`You are standing in an open field west of your profile page, with a boarded front door. `
        + `A path leads off in every direction into the simcluster. There is a trophy case here`
        + (this.caseItems.length ? ` (it holds ${this.caseItems.length} item${this.caseItems.length > 1 ? "s" : ""}).` : "."));
      if (this.self.bio) this.say({ dim: `A small bio is nailed to the door: “${clip(this.self.bio, 160)}”` });
    } else {
      this.say(`You are in ${r.p.displayName}'s ${r.place}. ${FLAVOR[hash(r.p.did) % FLAVOR.length]}`);
      this.say(`${r.p.displayName} (@${r.p.handle}) is here.`
        + (r.p.bio ? ` They mutter: “${clip(r.p.bio, 160)}”` : " They don't say much."));
      if (r.dark) this.say({ dim: "Your lamp shows bare walls. Nothing has been posted here in a long time." });
    }
    this.listItems();
    this.exits();
  }

  listItems() {
    const items = this.room.items;
    if (!items.length) return;
    this.say("You can see:");
    items.forEach((it, n) => {
      if (it.kind === "post") {
        this.say({ pre: `  ${String(n + 1).padStart(2)}. ` }, { b: it.name }, { dim: ` — “${clip(it.text, 90)}”  ♥${it.likes}` });
      } else {
        this.say({ pre: `  ${String(n + 1).padStart(2)}. ` }, { b: it.name });
      }
    });
  }

  exits() {
    const ds = Object.keys(this.room.exits).map((d) => DIRS[d]);
    this.say({ dim: ds.length ? `Exits: ${ds.join(", ")}.` : "There are no obvious exits." });
  }

  // ── moving ────────────────────────────────────────────────────────────
  async go(d) {
    const r = this.room;
    if (!this.canSee() && Math.random() < 0.4) return this.eaten();
    const j = r.exits[d];
    if (j === undefined) {
      return this.say(this.canSee() ? "You can't go that way." : "You stumble into a wall in the dark. Oof.");
    }
    this.cur = j;
    this.moves++;
    const nr = this.room;
    if (!nr.loaded) {
      this.say({ dim: `(walking to ${nr.p.displayName}'s…)` });
      await this.load(nr);
    }
    this.describe(false);
    if (nr.dark && !this.lit) {
      this.say({ dim: "(Hint: a lamp would help.)" });
    }
    if (!nr.visited) {
      nr.visited = true;
      this.visitedCount++;
      this.score += 1;
    }
  }

  eaten() {
    this.deaths++;
    const r = this.room;
    this.say({ b: "Oh no! You have walked into the slavering fangs of a lurking grue!" });
    this.say("****  You have died  ****");
    r.items.push(...this.inv);
    this.inv = [];
    this.lit = false;
    this.score = Math.max(0, this.score - 10);
    this.cur = 0;
    this.say("Now, let's take a look here... a spectral hand returns you to the field.");
    this.say({ dim: "(Your possessions were left in the dark. −10 points.)" });
    this.describe(true);
  }

  // ── noun matching ─────────────────────────────────────────────────────
  find(noun, list) {
    const n = noun.replace(/\b(the|a|an|my|post|tweet|skeet|that|this|up|at|to|on|in|from)\b/g, " ").replace(/\s+/g, " ").trim();
    if (!n) return list[0] || null;
    if (/^\d+$/.test(n)) return list[parseInt(n, 10) - 1] || null;
    const ords = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4, last: -1 };
    if (Object.hasOwn(ords, n)) return list.at(ords[n]) || null;
    for (const it of list) {
      if (it.kw === n || (it.alias || []).includes(n)) return it;
    }
    for (const it of list) {
      if (it.kw.startsWith(n) || n.split(" ").some((w) => w === it.kw)) return it;
    }
    for (const it of list) {
      if (it.text && it.text.toLowerCase().includes(n)) return it;
    }
    return null;
  }

  occupant(noun) {
    const r = this.room;
    if (r.isHome || !this.canSee()) return false;
    const n = noun.toLowerCase().replace(/^@/, "").trim();
    if (!n) return false;
    return r.p.handle.toLowerCase().startsWith(n) || r.p.displayName.toLowerCase().includes(n)
      || ["them", "him", "her", "owner", "person", "resident", "occupant", "mutual"].includes(n);
  }

  // ── the parser ────────────────────────────────────────────────────────
  async command(line) {
    const raw = flat(line).toLowerCase().replace(/[.!?]+$/, "");
    if (!raw) return;
    this.say({ pre: "> " + raw, cls: "echo" });
    const words = raw.split(" ");
    let verb = words[0];
    let rest = words.slice(1).join(" ");
    if (verb === "pick" && words[1] === "up") { verb = "take"; rest = words.slice(2).join(" "); }
    if (verb === "turn" || verb === "switch") {
      const m = rest.match(/^(on|off)\b\s*(.*)$/) || rest.match(/^(.*)\s(on|off)$/);
      if (m) {
        const onoff = /^(on|off)$/.test(m[1]) ? m[1] : m[2];
        verb = "lamp";
        rest = onoff;
      }
    }
    if (verb === "light") { verb = "lamp"; rest = "on"; }
    if (verb === "talk" || verb === "speak") { verb = "talk"; }
    if (verb === "put" || verb === "place" || verb === "deposit" || verb === "stash") {
      const m = rest.match(/^(.*?)\s+(?:in|into|inside)\s+(?:the\s+)?(?:trophy\s+)?case$/);
      if (m) { verb = "deposit"; rest = m[1]; }
    }

    if (Object.hasOwn(DIRS, verb) || Object.values(DIRS).includes(verb)) {
      return this.go(Object.keys(DIRS).find((k) => k === verb || DIRS[k] === verb));
    }
    if (["go", "walk", "run", "head", "move"].includes(verb)) {
      const d = Object.keys(DIRS).find((k) => k === rest || DIRS[k] === rest);
      return d ? this.go(d) : this.say("Go where? Try north, south, east or west.");
    }

    switch (verb) {
      case "l": case "look": case "describe":
        if (rest) return this.examine(rest.replace(/^(at|in|into)\s+/, ""));
        return this.describe(true);
      case "x": case "examine": case "inspect": case "read": case "check":
        return this.examine(rest);
      case "take": case "get": case "grab": case "steal": case "carry":
        return this.take(rest);
      case "drop": case "discard": case "leave": case "toss": case "throw":
        return this.drop(rest);
      case "deposit":
        return this.deposit(rest);
      case "i": case "inv": case "inventory":
        return this.inventory();
      case "open": case "visit": case "link": case "url": case "browse":
        return this.openIt(rest);
      case "like": case "fav": case "heart": case "favorite":
        return this.engage(rest, "like");
      case "repost": case "rt": case "boost":
        return this.engage(rest, "repost");
      case "quote": case "qt":
        return this.engage(rest, "quote");
      case "reply": case "respond": case "answer":
        return this.engage(rest, "reply");
      case "lamp":
        return this.lamp(rest.includes("off") ? "off" : "on");
      case "talk": case "ask": case "greet": case "hello": case "hi": case "hey":
        return this.talk(rest);
      case "eat": case "taste": case "devour":
        return this.eat(rest);
      case "burn": case "delete":
        return this.say("Deleting is a permanent act and this cave is read-only. The post remains.");
      case "score":
        return this.say(`Your score is ${this.score} in ${this.moves} moves, with ${this.visitedCount} of ${this.rooms.length} rooms seen.`);
      case "map": case "where":
        return this.say(`You are in ${this.nameOf(this.room)}, ${this.regions[this.room.region]}. ${this.visitedCount} of ${this.rooms.length} rooms explored across ${this.regions.length} regions.`);
      case "z": case "wait":
        return this.say("Time passes. Someone, somewhere, posts.");
      case "help": case "?": case "hint": case "hints":
        return this.help();
      case "xyzzy": case "plugh":
        return this.magic(verb);
      case "zork":
        return this.say("At your service. (Zork is a trademark of its respective cave.)");
      case "sing": case "dance":
        return this.say("You do. Nobody is impressed except, possibly, a grue.");
      case "shout": case "yell": case "scream": case "post":
        return this.shout(rest);
      case "share":
        return this.shareLine();
      case "jump":
        return this.say("Wheeeeee! You land exactly where you were.");
      case "pray":
        return this.say("If you pray, the algorithm hears only engagement.");
      case "swear": case "fuck": case "shit": case "damn":
        return this.say("Such language in a high-bandwidth cave!");
      case "quit": case "q": case "restart":
        return this.say("There is no quit, only a refresh. (Or press “new game”.)");
      case "diagnose":
        return this.say(`You are in perfect health. You have died ${this.deaths} time${this.deaths === 1 ? "" : "s"}.`);
      default:
        return this.say(`I don't know the word “${verb}”. Try “help”.`);
    }
  }

  help() {
    this.say("Move: north / south / east / west (n s e w).");
    this.say("Look around: look, examine <thing>, read <post>, inventory, score.");
    this.say("Posts: take <post>, drop <post>, put <post> in case (at home, scores its ♥), open <post>.");
    this.say("Engage: like / reply / quote / repost <post> give you a real bsky.app link. talk to the person in the room.");
    this.say("Name a post by its number, its keyword, or “first”, “last”. “take all” grabs what fits.");
    this.say("Rooms with no posts are dark. Carry the lamp (lamp on) or risk the grue.");
    this.say("Also try: share, shout <text>, xyzzy.");
  }

  examine(noun) {
    if (!noun || /^(room|around|here)$/.test(noun)) return this.describe(true);
    if (/^(case|trophy case)$/.test(noun)) {
      if (!this.room.isHome) return this.say("You can't see any trophy case here.");
      if (!this.caseItems.length) return this.say("The trophy case is empty. It has the look of a thing that wants posts.");
      this.say("The trophy case holds:");
      this.caseItems.forEach((it) => this.say({ pre: "  • " }, { b: it.name }, { dim: ` — ${it.kind === "post" ? "♥" + it.likes : "a curio"}` }));
      return;
    }
    if (this.occupant(noun) && !this.find(noun, [...this.inv, ...this.room.items])) {
      const r = this.room;
      return this.say(`${r.p.displayName}, @${r.p.handle}. ${r.p.bio ? "“" + r.p.bio + "”" : "Mysterious, and not given to bios."}`,
        { a: `https://bsky.app/profile/${r.p.handle}`, t: " → profile" });
    }
    if (!this.canSee()) return this.say("It's too dark to see anything.");
    const it = this.find(noun, [...this.room.items, ...this.inv]);
    if (!it) return this.say("You can't see any such thing here.");
    if (it.kind !== "post") return this.say(it.desc);
    const when = it.at ? new Date(it.at).toISOString().slice(0, 10) : "some time ago";
    this.say({ q: it.text });
    this.say({ dim: `${when} · ♥${it.likes} ↻${it.reposts} 💬${it.replies} ❝${it.quotes}${it.media ? " · has an embed (image, link or quote)" : ""}` },
      { a: it.url, t: "  → open on bsky.app" });
  }

  take(noun) {
    if (!this.canSee()) return this.say("It's too dark to find anything. You grope at the void.");
    const r = this.room;
    if (/^all\b/.test(noun) || noun === "everything") {
      const grab = r.items.slice();
      if (!grab.length) return this.say("There's nothing here to take.");
      for (const it of grab) { if (!this.takeOne(it)) break; }
      return;
    }
    if (this.occupant(noun) && !this.find(noun, r.items)) {
      return this.say(`${r.p.displayName} gives you a look. People are not for taking.`);
    }
    if (!noun) return this.say("Take what?");
    const it = this.find(noun, r.items);
    if (!it) return this.say("You can't see any such thing here.");
    this.takeOne(it);
  }

  takeOne(it) {
    if (this.inv.length >= CARRY) {
      this.say("Your load is too heavy. Drop something, or put it in the trophy case.");
      return false;
    }
    this.room.items.splice(this.room.items.indexOf(it), 1);
    this.inv.push(it);
    this.say(`${it.kind === "post" ? "Taken: “" + it.kw + "”." : "Taken."}`);
    return true;
  }

  drop(noun) {
    if (/^all\b/.test(noun) || noun === "everything") {
      if (!this.inv.length) return this.say("You aren't carrying anything.");
      this.room.items.push(...this.inv);
      this.inv = [];
      return this.say("Dropped.");
    }
    const it = this.find(noun, this.inv);
    if (!it) return this.say("You aren't carrying that.");
    this.inv.splice(this.inv.indexOf(it), 1);
    this.room.items.push(it);
    if (it.id === "lamp" && this.lit && this.room.dark) this.say("The lamp stays lit on the floor.");
    this.say("Dropped.");
  }

  deposit(noun) {
    if (!this.room.isHome) return this.say("The trophy case is back at the open field, where you started.");
    if (/^all\b/.test(noun)) {
      if (!this.inv.length) return this.say("You aren't carrying anything.");
      for (const it of this.inv.slice()) this.depositOne(it);
      return;
    }
    const it = this.find(noun, this.inv);
    if (!it) return this.say("You aren't carrying that.");
    this.depositOne(it);
  }

  depositOne(it) {
    this.inv.splice(this.inv.indexOf(it), 1);
    if (it.id === "lamp") {
      this.lit = false;
      this.inv.push(it);
      return this.say("The lamp won't fit; you'll want it. Some treasures are tools.");
    }
    this.caseItems.push(it);
    this.score += it.value || 1;
    this.say(it.kind === "post"
      ? `Done. “${it.kw}” gleams in the trophy case. (+${it.value} for ${it.likes} ♥.)`
      : "Done. It gleams, a little. (+1)");
  }

  inventory() {
    if (!this.inv.length) return this.say("You are empty-handed.");
    this.say("You are carrying:");
    this.inv.forEach((it) => this.say({ pre: "  • " }, { b: it.name }, it.kind === "post" ? { dim: ` — “${clip(it.text, 70)}”` } : ""));
  }

  lamp(state) {
    const has = this.inv.some((i) => i.id === "lamp") || this.room.items.some((i) => i.id === "lamp");
    if (!has) return this.say("You don't have a lamp.");
    if (state === "off") {
      if (!this.lit) return this.say("It is already off.");
      this.lit = false;
      this.say("The lamp is now off.");
      if (!this.canSee()) this.say("It is now pitch black.");
      return;
    }
    if (this.lit) return this.say("It is already on.");
    this.lit = true;
    this.say("The lamp is now on.");
    this.describe(true);
  }

  talk(noun) {
    const r = this.room;
    if (r.isHome) return this.say("You talk to yourself. It goes about as well as ever.");
    if (!this.canSee()) return this.say("You talk into the dark. Something breathes back.");
    this.say(`${r.p.displayName} looks up. “Oh, hi. ${r.p.bio ? clip(r.p.bio, 140) : "I mostly lurk."}”`);
    if (r.items.some((i) => i.kind === "post")) this.say({ dim: "They gesture at the pile of posts and shrug: take what you like." });
  }

  eat(noun) {
    const it = this.find(noun, [...this.inv, ...this.room.items]);
    if (!it) return this.say("There's nothing like that to eat.");
    this.say(it.kind === "post" ? "Delicious. Slightly salty. You are still hungry for engagement." : "You can't eat that, and your dentist thanks you.");
  }

  openIt(noun) {
    const it = this.find(noun, [...this.inv, ...this.room.items]);
    if (it && it.kind === "post") return this.say({ a: it.url, t: "→ open this post on bsky.app" });
    if (this.occupant(noun) || !noun) {
      const r = this.room;
      if (r.isHome) return this.say({ a: `https://bsky.app/profile/${this.self.handle}`, t: "→ your own profile" });
      return this.say({ a: `https://bsky.app/profile/${r.p.handle}`, t: `→ @${r.p.handle} on bsky.app` });
    }
    this.say("You can't open that.");
  }

  engage(noun, kind) {
    const it = this.find(noun, [...this.inv, ...this.room.items]);
    if (!it || it.kind !== "post") return this.say("You'll need to name one of the posts.");
    const verbs = { like: "Tap the ♥ there", reply: "Reply there", repost: "Repost it there", quote: "Quote it there" };
    if (kind === "quote") {
      const t = `quoting a post I found in the simzork cave: ${it.url}`;
      return this.say("The post glows. Quoting needs your own account, which this cave doesn't hold:",
        { a: "https://bsky.app/intent/compose?text=" + encodeURIComponent(t), t: " → compose a quote" });
    }
    this.say(`The post hums. Interacting needs your account, which this cave doesn't hold. ${verbs[kind]}:`,
      { a: it.url, t: " → open on bsky.app" });
  }

  magic(word) {
    if (word === "plugh") return this.say("A hollow voice says “Fool.” (Wrong cave.)");
    if (this.rooms.length < 2) return this.say("Nothing happens.");
    const dest = this.rooms[Math.floor(Math.random() * this.rooms.length)];
    this.say("A hollow voice says “Fool.” and the cave rearranges you.");
    this.cur = dest.i;
    return this.load(dest).then(() => {
      if (!dest.visited) { dest.visited = true; this.visitedCount++; this.score += 1; }
      this.describe(false);
    });
  }

  shout(text) {
    const t = text ? flat(text) : "";
    if (!t) return this.say("Aaaarrrrgggghhhh! The cave is unmoved. (Try “shout <something>” to get a compose link.)");
    this.say(`Your words echo: “${t}”`, { a: "https://bsky.app/intent/compose?text=" + encodeURIComponent(t), t: "  → post it for real" });
  }

  shareLine() {
    const t = `I scored ${this.score} in simzork, exploring ${this.visitedCount} of ${this.rooms.length} rooms of @${this.self.handle}'s simcluster. Mind the grue.\n\nhttps://simzork.bisks.net/`;
    this.say("Your adventure so far, ready to tell the world:",
      { a: "https://bsky.app/intent/compose?text=" + encodeURIComponent(t), t: " → compose on bluesky" });
  }
}
