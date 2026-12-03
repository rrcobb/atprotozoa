// Weeks run Monday..Sunday from the first Monday of June 2026 up to the current week.
// Every day of a landed week is fetched from Wikipedia's current-events portal (one
// request per day, 7 total) and rendered in full — no headline limit.
const START = Date.UTC(2026, 5, 1); // Mon 2026-06-01
const DAY = 86400000;
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const COLORS = ["#ff5a5f", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff", "#ff9f1c"];

const $ = (id) => document.getElementById(id);
const wheel = $("wheel"), spinBtn = $("spin"), statusEl = $("status"), result = $("result");

const todayUTC = (() => { const n = new Date(); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()); })();
const weeks = [];
for (let s = START; s <= todayUTC; s += 7 * DAY) weeks.push(s);

const fmt = (ms) => { const d = new Date(ms); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const fmtFull = (ms) => `${fmt(ms)}, ${new Date(ms).getUTCFullYear()}`;
const weekLabel = (s) => `${fmt(s)} – ${fmt(s + 6 * DAY)}`;

// Wheel: one wedge per week, drawn clockwise from 12 o'clock.
const NS = "http://www.w3.org/2000/svg";
function drawWheel() {
  const n = weeks.length, R = 100;
  weeks.forEach((s, i) => {
    const a0 = (i / n) * 2 * Math.PI - Math.PI / 2, a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2;
    const p = (a, r) => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", n === 1 ? `M0 -${R} A${R} ${R} 0 1 1 0 ${R} A${R} ${R} 0 1 1 0 -${R}Z` : `M0 0 L${p(a0, R)} A${R} ${R} 0 0 1 ${p(a1, R)} Z`);
    path.setAttribute("fill", COLORS[i % COLORS.length]);
    path.setAttribute("stroke", "#0b0b0d");
    path.setAttribute("stroke-width", "0.6");
    wheel.appendChild(path);
    const mid = (a0 + a1) / 2;
    const t = document.createElementNS(NS, "text");
    t.setAttribute("transform", `rotate(${(mid * 180 / Math.PI).toFixed(2)}) translate(${R - 4} 0)`);
    t.setAttribute("text-anchor", "end");
    t.setAttribute("dominant-baseline", "middle");
    t.setAttribute("font-size", n > 30 ? "3.2" : "4");
    t.setAttribute("fill", "#111");
    t.setAttribute("font-weight", "700");
    t.textContent = fmt(s);
    wheel.appendChild(t);
  });
  const hub = document.createElementNS(NS, "circle");
  hub.setAttribute("r", "9"); hub.setAttribute("fill", "#0b0b0d");
  wheel.appendChild(hub);
}

// Wikipedia pages are named like Portal:Current_events/2026_July_6.
async function fetchDay(ms) {
  const d = new Date(ms);
  const page = `Portal:Current_events/${d.getUTCFullYear()}_${MONTHS[d.getUTCMonth()]}_${d.getUTCDate()}`;
  const url = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=text&format=json&origin=*&formatversion=2`;
  const r = await fetch(url);
  const j = await r.json();
  if (!j.parse) return null;
  return new DOMParser().parseFromString(j.parse.text, "text/html").querySelector(".current-events-content");
}

// Copy an <li> keeping only text, <b>/<i> and links (made absolute, new tab).
function cleanInto(src, dst) {
  for (const node of src.childNodes) {
    if (node.nodeType === 3) dst.appendChild(document.createTextNode(node.textContent));
    else if (node.nodeType === 1) {
      const tag = node.tagName.toLowerCase();
      if (tag === "ul") {
        const ul = document.createElement("ul");
        for (const li of node.children) if (li.tagName === "LI") { const l = document.createElement("li"); cleanInto(li, l); ul.appendChild(l); }
        dst.appendChild(ul);
      } else if (tag === "a") {
        const href = node.getAttribute("href") || "";
        const a = document.createElement("a");
        if (href.startsWith("/wiki/")) a.href = "https://en.wikipedia.org" + href;
        else if (/^https?:\/\//.test(href)) a.href = href;
        a.target = "_blank"; a.rel = "noopener";
        cleanInto(node, a); dst.appendChild(a);
      } else if (tag === "style" || tag === "sup" || tag === "script") {
        // skip
      } else cleanInto(node, dst);
    }
  }
}

function renderDay(ms, content) {
  const sec = document.createElement("div");
  sec.className = "day";
  const h = document.createElement("h3");
  h.textContent = `${["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][new Date(ms).getUTCDay()]} ${fmtFull(ms)}`;
  sec.appendChild(h);
  if (!content) {
    const p = document.createElement("p"); p.className = "status"; p.textContent = "no news page for this day.";
    sec.appendChild(p); return sec;
  }
  // Content is a flat run: <p><b>Category</b></p><ul>…</ul> repeated.
  for (const el of content.children) {
    if (el.tagName === "P") {
      const t = el.textContent.trim();
      if (t) { const h4 = document.createElement("h4"); h4.textContent = t; sec.appendChild(h4); }
    } else if (el.tagName === "UL") {
      const ul = document.createElement("ul");
      for (const li of el.children) if (li.tagName === "LI") { const l = document.createElement("li"); cleanInto(li, l); ul.appendChild(l); }
      sec.appendChild(ul);
    }
  }
  return sec;
}

async function showWeek(start) {
  statusEl.className = "status";
  statusEl.textContent = `opening the capsule for ${weekLabel(start)}…`;
  const days = [];
  for (let i = 0; i < 7; i++) if (start + i * DAY <= todayUTC) days.push(start + i * DAY);
  try {
    const contents = await Promise.all(days.map((d) => fetchDay(d).catch(() => null)));
    $("weektitle").textContent = `week of ${weekLabel(start)}, ${new Date(start).getUTCFullYear()}`;
    const box = $("days");
    box.replaceChildren(...days.map((d, i) => renderDay(d, contents[i])));
    const text = `I spun the news cycle roulette and landed on the week of ${weekLabel(start)}, 2026.`;
    $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + " https://newsroulette.bisks.net/");
    result.hidden = false;
    statusEl.textContent = "";
    result.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    statusEl.className = "status err";
    statusEl.textContent = "couldn't open the capsule: " + e.message;
  }
}

let rot = 0;
spinBtn.addEventListener("click", () => {
  spinBtn.disabled = true;
  result.hidden = true;
  statusEl.textContent = "spinning…";
  const n = weeks.length, idx = Math.floor(Math.random() * n);
  // Wedge idx centre sits at (idx+.5)/n of a turn clockwise from the pointer; rotate it back to 0.
  const jitter = (Math.random() - 0.5) * 0.7 / n;
  const target = 360 * (1 - ((idx + 0.5) / n + jitter));
  rot += 360 * 5 + ((target - (rot % 360)) + 360) % 360;
  wheel.style.transform = `rotate(${rot}deg)`;
  let done = false;
  const finish = () => { if (done) return; done = true; spinBtn.disabled = false; showWeek(weeks[idx]); };
  wheel.addEventListener("transitionend", finish, { once: true });
  setTimeout(finish, 4600);
});

drawWheel();
