import { makeGalaxy, compat, paint, rng } from "./galaxy.js";

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== id; };

const params = new URLSearchParams(location.search);
let mySeed = params.get("g") || Math.random().toString(36).slice(2, 8);
let me = makeGalaxy(mySeed);
let pool = 0;           // candidate counter
let cand = null;
const matches = [];     // { g, score }
const pct = (v) => Math.round(v * 100);

function bar(v) { return `<div class="bar"><i style="width:${pct(v)}%"></i></div>`; }
function info(g, withBio = true) {
  return `<p class="name">${esc(g.name)}</p>
    <p class="type">${esc(g.type.name)} · z=${g.z}${g.agn ? " · active nucleus" : ""}</p>
    ${withBio ? `<p class="bio">${esc(g.type.blurb)}<br><em>vibe: ${esc(g.mood)}.</em></p>` : ""}
    <dl>
      <dt>stellar mass</dt><dd>10<sup>${g.mass.toFixed(1)}</sup> M☉</dd>
      <dt>black hole</dt><dd>10<sup>${g.bh.toFixed(1)}</sup> M☉</dd>
      <dt>star formation</dt>${bar(g.sfr)}
      <dt>gas fraction</dt>${bar(g.gas)}
      <dt>stellar age</dt>${bar(g.age)}
      <dt>metallicity</dt>${bar(g.metal)}
      <dt>into</dt><dd>${esc(g.likes.join(", "))}</dd>
      <dt>dealbreaker</dt><dd>${esc(g.dealbreaker)}</dd>
    </dl>`;
}
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function renderMe() {
  paint($("me-canvas").getContext("2d"), me, 480, 480);
  $("me-info").innerHTML = info(me);
  history.replaceState(null, "", "?g=" + encodeURIComponent(me.seed));
}

function nextCandidate() {
  cand = makeGalaxy(me.seed + ":cand:" + pool++);
  paint($("cand-canvas").getContext("2d"), cand, 480, 480);
  $("cand-info").innerHTML = info(cand);
  $("matches").innerHTML = matches.length ? "matches: " + matches.map((m) => `<span>${esc(m.g.name)}</span>`).join("") : "";
}

$("reroll").onclick = () => { mySeed = Math.random().toString(36).slice(2, 8); me = makeGalaxy(mySeed); renderMe(); };
$("enter").onclick = () => { show("s-swipe"); $("swipe-msg").textContent = "swipe right on gravity."; nextCandidate(); };
$("back").onclick = () => show("s-profile");
$("pass").onclick = () => { $("swipe-msg").textContent = "you drifted on."; nextCandidate(); };
$("like").onclick = () => {
  const c = compat(me, cand);
  // They like you back with probability tied to compatibility, drawn from a seed so the same candidate always answers the same way.
  const roll = rng(me.seed + ":roll:" + cand.seed)();
  if (roll < (c.score / 100) * 1.15) {
    matches.push({ g: cand, score: c.score, notes: c.notes });
    startDate(cand, c);
  } else {
    $("swipe-msg").textContent = cand.name + " left you on read (their light hasn't reached you yet).";
    nextCandidate();
  }
};

// ---- the date: three rounds of choices; each choice is tilted by both galaxies' traits ----
const ROUNDS = [
  {
    prompt: "first stop. where do you take them?",
    options: [
      { label: "a quiet void", fn: (a, b) => 1 - (a.sfr + b.sfr) / 2, line: "you float in a cosmic void. so quiet. so dark." },
      { label: "a cluster mixer", fn: (a, b) => (a.mass + b.mass) / 26 + 0.2, line: "the cluster mixer is loud; someone brings up the intracluster medium." },
      { label: "a filament stroll", fn: (a, b) => 0.5 + (a.gas + b.gas) / 2, line: "you drift along a filament of the cosmic web and gas streams in." },
    ],
  },
  {
    prompt: "the conversation turns to your cores.",
    options: [
      { label: "talk about your black hole", fn: (a, b) => (a.agn || b.agn ? 0.35 : 0.8), line: "you open up about the thing at your center. mass 10^" + "x" + " solar masses and a whole accretion disk of feelings." },
      { label: "talk about star formation", fn: (a, b) => (a.sfr + b.sfr) / 2 + 0.2, line: "you swap stories about nurseries and HII regions." },
      { label: "talk about dark matter", fn: (a, b) => 0.55 + Math.abs(a.mass - b.mass) * 0.05, line: "you both agree it's most of you and nobody's seen it." },
    ],
  },
  {
    prompt: "closing time. the gravitational pull is real.",
    options: [
      { label: "a gentle flyby", fn: (a, b) => 0.5, line: "you pass by at a polite 50 kpc. tidal tails start to curl.", end: "flyby" },
      { label: "go for the merger", fn: (a, b) => Math.min(1, 0.3 + (a.gas + b.gas) * 1.2 + (1 - Math.abs(a.mass - b.mass) * 0.3)), line: "you fall toward each other. there will be a lot of star formation.", end: "merge" },
      { label: "orbit as friends", fn: (a, b) => 0.6, line: "you settle into a long, stable orbit. your barycenter is a good place to be.", end: "orbit" },
    ],
  },
];

let date = null;
function startDate(g, c) {
  date = { g, c, round: 0, chem: c.score / 100 * 1.4, log: [] };
  show("s-date");
  $("date-title").textContent = "a date with " + g.name;
  $("date-log").innerHTML = "";
  paintPair($("date-canvas"), me, g, 0.5);
  say(`"${g.name}" matched with you. compatibility ${c.score}%: ${c.notes[0]}.`, false);
  askRound();
}
function say(text, mine) {
  const li = document.createElement("li");
  if (mine) li.className = "me";
  li.textContent = text;
  $("date-log").appendChild(li);
}
function paintPair(canvas, a, b, closeness) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = "#05060f"; ctx.fillRect(0, 0, w, h);
  const s = h;
  const gap = (1 - closeness) * (w - s * 1.1);
  const off = document.createElement("canvas"); off.width = off.height = s;
  const octx = off.getContext("2d");
  paint(octx, a, s, s, { stars: 1500 });
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(off, (w - s) / 2 - gap / 2 - s * 0.05 * closeness, 0);
  paint(octx, b, s, s, { stars: 1500 });
  ctx.drawImage(off, (w - s) / 2 + gap / 2 + s * 0.05 * closeness, 0);
  ctx.globalCompositeOperation = "source-over";
}
function askRound() {
  const rd = ROUNDS[date.round];
  const box = $("date-choices");
  box.innerHTML = `<p style="width:100%;margin:0">${esc(rd.prompt)}</p>`;
  rd.options.forEach((o) => {
    const b = document.createElement("button");
    b.textContent = o.label;
    b.onclick = () => choose(o);
    box.appendChild(b);
  });
}
function choose(o) {
  const fit = o.fn(me, date.g);
  say(`you: ${o.label}. ${o.line.replace("10^x", "10^" + me.bh.toFixed(1))}`, true);
  date.chem = date.chem * 0.6 + fit * 0.4 * 1.4;
  date.round++;
  if (o.end) return finish(o.end);
  paintPair($("date-canvas"), me, date.g, 0.5 + date.round * 0.2);
  askRound();
}
function finish(kind) {
  const g = date.g;
  const chem = Math.max(0, Math.min(1, date.chem));
  const score = Math.round(chem * 100);
  let title, text;
  const bigGap = Math.abs(me.mass - g.mass) > 1.3;
  if (kind === "merge") {
    if (chem > 0.55 && !bigGap) { title = "💥 you merged!"; text = `${me.name} + ${g.name} → one big elliptical in a few billion years. star formation spikes. a quasar flickers on. the Antennae would be proud.`; }
    else if (bigGap) { title = "🍽 cannibalized"; text = `${me.mass > g.mass ? me.name + " ate " + g.name : g.name + " ate " + me.name}. astronomers call this a minor merger. you call it a Tuesday.`; }
    else { title = "💫 messy merger"; text = "the merger fizzled into a pile of tidal debris. a stellar stream is all that's left to remember it."; }
  } else if (kind === "flyby") {
    title = chem > 0.5 ? "✨ a perfect flyby" : "👋 a polite flyby";
    text = `you each pulled a tidal tail out of the other and kept going. you'll meet again in a few Gyr. ${chem > 0.5 ? "it'll be good." : "maybe."}`;
  } else {
    title = chem > 0.5 ? "🪐 binary orbit" : "🔭 friend zone, in orbit";
    text = `you orbit ${g.name} at a stable distance. a satellite-galaxy situationship.`;
  }
  $("end-title").textContent = title;
  $("end-score").textContent = score + "% chemistry";
  $("end-text").textContent = text;
  paintPair($("end-canvas"), me, g, kind === "merge" ? 1 : kind === "orbit" ? 0.75 : 0.55);
  const post = `I'm ${me.name}, a ${me.type.name}. I went on a date with ${g.name} (${g.type.name}) on plume for galaxies: ${title} (${score}% chemistry)\nhttps://plume-galaxies.bisks.net/?g=${encodeURIComponent(me.seed)}`;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(post);
  show("s-end");
}
$("again").onclick = () => { show("s-swipe"); $("swipe-msg").textContent = "back in the pool."; nextCandidate(); };

renderMe();
show("s-profile");
