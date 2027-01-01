// tinned posts: a tiny belt-and-press factory. Everything runs in the page.
(function () {
  "use strict";

  var W = 14, H = 9, CELL = 60;
  var TICK_MS = 380;

  // word classes: D determiner, A adjective, N noun, V verb, P preposition, E ending
  var CLASSES = {
    D: { name: "det", color: "#c9b8e8", cost: 18, words: ["the", "a", "this", "every", "one", "my"] },
    A: { name: "adj", color: "#e88f7a", cost: 18, words: ["smoked", "oily", "briny", "cursed", "tiny", "unhinged", "sustainable", "vintage", "feral"] },
    N: { name: "noun", color: "#7ac7e8", cost: 20, words: ["sardine", "mackerel", "anchovy", "feed", "discourse", "thread", "skeet", "pelican", "algorithm", "cannery", "moderator"] },
    V: { name: "verb", color: "#9be87a", cost: 22, words: ["posts", "floats", "ratios", "marinates", "quotes", "blocks", "swims", "follows", "reposts"] },
    P: { name: "prep", color: "#e8d97a", cost: 18, words: ["in", "with", "under", "beyond", "near", "inside"] },
    E: { name: "end", color: "#f0f0f0", cost: 15, words: [".", "!", "?", "lol", "...", "(derogatory)"] }
  };
  var ORDER = ["D", "A", "N", "V", "P", "E"];
  var PRESS_COST = 30, BELT_COST = 1;
  // a post that never gets an ending tin would clog the press forever, so it goes out as word salad at this length
  var MAX_WORDS = 16;

  var DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; // up right down left
  var ARROW = ["▲", "▶", "▼", "◀"];

  // grammar: optional det, adjectives, noun, optional verb + optional object, prepositional phrases, ending
  var NP = "D?A*N";
  var GRAMMAR = new RegExp("^" + NP + "(V(" + NP + ")?)?(P" + NP + ")*E$");

  var canvas = document.getElementById("c");
  var ctx = canvas.getContext("2d");
  var toolsEl = document.getElementById("tools");
  var moneyEl = document.getElementById("money");
  var bufEl = document.getElementById("buf");
  var feedEl = document.getElementById("feed");

  var state, tool = "belt", dir = 1, paused = false, tickN = 0;
  var drag = null;

  function idx(x, y) { return y * W + x; }
  function inb(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

  function newState() {
    var s = { money: 120, cells: [], posts: 0, buf: [], press: 0 };
    for (var i = 0; i < W * H; i++) s.cells.push(null);
    // starter line: a noun fishery and an end fishery feeding one press
    put(s, 1, 3, { t: "fish", c: "N", d: 1, n: 0 });
    put(s, 2, 3, { t: "belt", d: 1, can: null });
    put(s, 3, 3, { t: "belt", d: 1, can: null });
    put(s, 4, 3, { t: "belt", d: 1, can: null });
    put(s, 5, 3, { t: "belt", d: 1, can: null });
    put(s, 6, 3, { t: "press" });
    put(s, 6, 5, { t: "fish", c: "E", d: 0, n: 0 });
    put(s, 6, 4, { t: "belt", d: 0, can: null });
    return s;
  }
  function put(s, x, y, v) { s.cells[idx(x, y)] = v; }

  // ---- toolbar ----
  var TOOLS = [{ id: "belt", label: "belt (1)" }, { id: "press", label: "press (" + PRESS_COST + ")" }];
  ORDER.forEach(function (k) { TOOLS.push({ id: "fish" + k, label: CLASSES[k].name + " fishery (" + CLASSES[k].cost + ")", color: CLASSES[k].color }); });
  TOOLS.push({ id: "erase", label: "eraser" });
  TOOLS.forEach(function (t) {
    var b = document.createElement("button");
    b.type = "button"; b.textContent = t.label; b.dataset.tool = t.id;
    if (t.color) b.style.borderLeft = "8px solid " + t.color;
    b.addEventListener("click", function () { tool = t.id; syncTools(); });
    toolsEl.appendChild(b);
  });
  function syncTools() {
    Array.prototype.forEach.call(toolsEl.children, function (b) { b.classList.toggle("on", b.dataset.tool === tool); });
  }

  function costOf(t) {
    if (t === "belt") return BELT_COST;
    if (t === "press") return PRESS_COST;
    if (t.indexOf("fish") === 0) return CLASSES[t.slice(4)].cost;
    return 0;
  }
  function refund(c) {
    if (!c) return 0;
    return Math.floor(costOf(c.t === "fish" ? "fish" + c.c : c.t) / 2);
  }

  // ---- placing ----
  function cellAt(ev) {
    var r = canvas.getBoundingClientRect();
    var x = Math.floor((ev.clientX - r.left) / r.width * W);
    var y = Math.floor((ev.clientY - r.top) / r.height * H);
    return inb(x, y) ? { x: x, y: y } : null;
  }
  function apply(pos, erase, prev) {
    var i = idx(pos.x, pos.y), cur = state.cells[i];
    if (erase || tool === "erase") {
      if (cur) { state.money += refund(cur); state.cells[i] = null; }
      return;
    }
    if (tool === "belt") {
      // dragging lays belts along the drag direction, including turning the previous one
      if (prev && (prev.x !== pos.x || prev.y !== pos.y)) {
        var pc = state.cells[idx(prev.x, prev.y)];
        var dx = pos.x - prev.x, dy = pos.y - prev.y;
        for (var d = 0; d < 4; d++) if (DX[d] === dx && DY[d] === dy && pc && pc.t === "belt") { pc.d = d; dir = d; }
      }
      if (cur && cur.t === "belt") { if (!prev) cur.d = dir; return; }
      if (cur || state.money < BELT_COST) return;
      state.money -= BELT_COST;
      state.cells[i] = { t: "belt", d: dir, can: null };
      return;
    }
    if (cur) { // rotate an existing fishery by placing the same tool on it
      if (cur.t === "fish" && tool === "fish" + cur.c && !prev) cur.d = dir;
      return;
    }
    var c = costOf(tool);
    if (state.money < c) return;
    state.money -= c;
    state.cells[i] = tool === "press" ? { t: "press" } : { t: "fish", c: tool.slice(4), d: dir, n: 0 };
  }
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  canvas.addEventListener("pointerdown", function (e) {
    var p = cellAt(e); if (!p) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { erase: e.button === 2, prev: null };
    apply(p, drag.erase, null);
    drag.prev = p; draw(); updateHud();
  });
  canvas.addEventListener("pointermove", function (e) {
    if (!drag) return;
    var p = cellAt(e);
    if (!p || (drag.prev && p.x === drag.prev.x && p.y === drag.prev.y)) return;
    // only orthogonal steps lay belts; a fast diagonal swipe just lands
    var prev = drag.prev && Math.abs(p.x - drag.prev.x) + Math.abs(p.y - drag.prev.y) === 1 ? drag.prev : null;
    apply(p, drag.erase, prev);
    drag.prev = p; draw(); updateHud();
  });
  function endDrag() { drag = null; }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  function rotate() { dir = (dir + 1) % 4; draw(); }
  document.getElementById("rotate").addEventListener("click", rotate);
  document.addEventListener("keydown", function (e) {
    if (e.key === "r" || e.key === "R") rotate();
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= TOOLS.length) { tool = TOOLS[n - 1].id; syncTools(); }
  });
  var pauseBtn = document.getElementById("pause");
  pauseBtn.addEventListener("click", function () { paused = !paused; pauseBtn.textContent = paused ? "resume" : "pause"; });
  document.getElementById("reset").addEventListener("click", function () {
    if (window.confirm("Tear down the factory and start over?")) { state = newState(); updateHud(); draw(); }
  });

  // ---- simulation ----
  function tick() {
    tickN++;
    var cells = state.cells, moved = true, done = {}, guard = 0;
    // each can moves at most once per tick; repeat passes so a full line advances together
    while (moved && guard++ < W * H) {
      moved = false;
      for (var i = 0; i < cells.length; i++) {
        var c = cells[i];
        if (!c || c.t !== "belt" || !c.can || done[i]) continue;
        var x = i % W, y = (i / W) | 0, nx = x + DX[c.d], ny = y + DY[c.d];
        if (!inb(nx, ny)) continue;
        var ni = idx(nx, ny), n = cells[ni];
        if (!n) continue;
        if (n.t === "press") { absorb(c.can); c.can = null; moved = true; done[i] = true; }
        else if (n.t === "belt" && !n.can) { n.can = c.can; c.can = null; done[ni] = true; moved = true; }
      }
    }
    // fisheries pack a tin every few ticks, if the tile in front has room
    for (var j = 0; j < cells.length; j++) {
      var f = cells[j];
      if (!f || f.t !== "fish") continue;
      f.n++;
      if (f.n < 4) continue;
      var fx = j % W, fy = (j / W) | 0, tx = fx + DX[f.d], ty = fy + DY[f.d];
      if (!inb(tx, ty)) continue;
      var t = cells[idx(tx, ty)];
      var can = { c: f.c, w: pick(CLASSES[f.c].words) };
      if (t && t.t === "belt" && !t.can) { t.can = can; f.n = 0; }
      else if (t && t.t === "press") { absorb(can); f.n = 0; }
    }
  }

  function absorb(can) {
    state.buf.push(can);
    if (can.c === "E" || state.buf.length >= MAX_WORDS) publish();
    updateHud();
  }

  function publish() {
    var b = state.buf; state.buf = [];
    var codes = b.map(function (x) { return x.c; }).join("");
    var good = GRAMMAR.test(codes);
    var text = b.map(function (x) { return x.w; }).join(" ").replace(/ (\.|!|\?|\.\.\.)$/, "$1");
    // likes: every word counts; grammar multiplies; more clauses is better
    var likes = b.length;
    if (good) likes = Math.round(b.length * 2 + (codes.split("P").length - 1) * 6 + (codes.indexOf("V") >= 0 ? 8 : 0));
    else if (b.length >= MAX_WORDS) likes = 0;
    state.money += likes;
    state.posts++;
    addFeed(text, likes, good);
  }

  function addFeed(text, likes, good) {
    var li = document.createElement("li");
    li.className = good ? "good" : "bad";
    var t = document.createElement("span"); t.className = "t"; t.textContent = text;
    var l = document.createElement("span"); l.className = "l"; l.textContent = (good ? "♥ " : "✗ ") + likes;
    var a = document.createElement("a"); a.textContent = "post to bluesky";
    a.target = "_blank"; a.rel = "noopener";
    a.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + "\n\nmade in a fish cannery: https://tinned-posts.bisks.net/");
    li.appendChild(t); li.appendChild(l); li.appendChild(a);
    feedEl.insertBefore(li, feedEl.firstChild);
    // DOM size only; the game state keeps nothing from old posts
    while (feedEl.children.length > 40) feedEl.removeChild(feedEl.lastChild);
  }

  function updateHud() {
    moneyEl.textContent = "🥫 " + state.money + " · posts " + state.posts;
    bufEl.textContent = state.buf.length ? state.buf.map(function (x) { return x.w; }).join(" ") + " …" : "nothing yet";
    Array.prototype.forEach.call(toolsEl.children, function (b) {
      var c = costOf(b.dataset.tool);
      b.disabled = false;
      b.style.opacity = c > state.money ? 0.55 : "";
    });
  }

  // ---- drawing ----
  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawCan(cx, cy, can) {
    var w = 52, h = 26;
    ctx.fillStyle = "#c9ccd1"; rr(cx - w / 2, cy - h / 2, w, h, 6); ctx.fill();
    ctx.fillStyle = CLASSES[can.c].color; ctx.fillRect(cx - w / 2 + 4, cy - h / 2 + 4, w - 8, h - 8);
    ctx.fillStyle = "#1a1a1a"; ctx.font = "bold 11px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    var s = can.w.length > 8 ? can.w.slice(0, 7) + "…" : can.w;
    ctx.fillText(s, cx, cy + 1);
  }
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#17303f"; ctx.lineWidth = 1;
    for (var x = 0; x <= W; x++) { ctx.beginPath(); ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, H * CELL); ctx.stroke(); }
    for (var y = 0; y <= H; y++) { ctx.beginPath(); ctx.moveTo(0, y * CELL); ctx.lineTo(W * CELL, y * CELL); ctx.stroke(); }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (var i = 0; i < state.cells.length; i++) {
      var c = state.cells[i]; if (!c) continue;
      var px = (i % W) * CELL, py = ((i / W) | 0) * CELL, cx = px + CELL / 2, cy = py + CELL / 2;
      if (c.t === "belt") {
        ctx.fillStyle = "#33444f"; ctx.fillRect(px + 3, py + 3, CELL - 6, CELL - 6);
        ctx.fillStyle = "#5d7686"; ctx.font = "16px sans-serif"; ctx.fillText(ARROW[c.d], cx, cy);
      } else if (c.t === "press") {
        ctx.fillStyle = "#8a3b2e"; rr(px + 3, py + 3, CELL - 6, CELL - 6, 8); ctx.fill();
        ctx.fillStyle = "#f3e9d2"; ctx.font = "bold 13px ui-monospace, monospace"; ctx.fillText("PRESS", cx, cy);
      } else if (c.t === "fish") {
        ctx.fillStyle = CLASSES[c.c].color; rr(px + 3, py + 3, CELL - 6, CELL - 6, 10); ctx.fill();
        ctx.fillStyle = "#1a1a1a"; ctx.font = "bold 12px ui-monospace, monospace";
        ctx.fillText("🐟 " + CLASSES[c.c].name, cx, cy - 6);
        ctx.font = "16px sans-serif"; ctx.fillText(ARROW[c.d], cx, cy + 14);
      }
    }
    for (var k = 0; k < state.cells.length; k++) {
      var b = state.cells[k];
      if (b && b.t === "belt" && b.can) drawCan((k % W) * CELL + CELL / 2, ((k / W) | 0) * CELL + CELL / 2, b.can);
    }
    // brush preview: the direction the next belt or fishery will face
    ctx.fillStyle = "#d9a441"; ctx.font = "13px ui-monospace, monospace"; ctx.textAlign = "left"; ctx.textBaseline = "top";
    ctx.fillText("facing " + ARROW[dir] + " (R to rotate)", 6, 5);
  }

  state = newState();
  syncTools(); updateHud(); draw();
  setInterval(function () { if (!paused) { tick(); draw(); updateHud(); } }, TICK_MS);
})();
