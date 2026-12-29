// shelfhand: rank an in-stock list against your tastes using Open Library
// subject data. All client-side; no AI.
const $ = (id) => document.getElementById(id);
const OL = "https://openlibrary.org/search.json";
const FIELDS = "title,author_name,subject,first_publish_year";
// 4 at once is a politeness limit for the free Open Library API, not a data cap.
const CONCURRENCY = 4;
const STOP = new Set("a an the and or of in on to for with by from at is are i like love books book about into my me some any more most".split(" "));

export const words = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 2 && !STOP.has(w));

export function parseTastes(text) {
  return text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
}

export function parseStock(text) {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = line.split(/\s+(?:[-–—]|by)\s+/i);
    return { line, title: m[0].trim(), author: (m[1] || "").trim() };
  });
}

async function ol(q, limit) {
  const r = await fetch(`${OL}?q=${encodeURIComponent(q)}&limit=${limit}&fields=${FIELDS}`);
  if (!r.ok) throw new Error("Open Library " + r.status);
  return (await r.json()).docs || [];
}

async function pool(items, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = await fn(items[k], k); } catch { out[k] = null; }
    }
  }));
  return out;
}

// Learn subjects each taste lives in: top subjects across its best matches.
async function expandTastes(tastes) {
  const subj = new Map();
  await pool(tastes, async (t) => {
    const docs = await ol(t, 5);
    for (const d of docs) for (const s of (d.subject || []).slice(0, 25)) {
      const k = s.toLowerCase();
      subj.set(k, (subj.get(k) || 0) + 1);
    }
  });
  // keep subjects seen in 2+ results so one odd book doesn't steer everything
  return [...subj].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([s]) => s);
}

export function score(book, doc, tastes, subjects) {
  const reasons = [];
  let s = 0;
  const title = (doc?.title || book.title).toLowerCase();
  const author = ((doc?.author_name || [])[0] || book.author || "").toLowerCase();
  const bag = (doc?.subject || []).map((x) => x.toLowerCase());
  const tw = new Set(tastes.flatMap(words));
  for (const t of tastes) {
    const tl = t.toLowerCase();
    if (author && (tl.includes(author) || author.includes(tl))) { s += 6; reasons.push("by " + (doc?.author_name?.[0] || book.author)); }
    else if (title.includes(tl)) { s += 4; reasons.push(`"${t}" in the title`); }
  }
  for (const w of words(title)) if (tw.has(w)) { s += 2; reasons.push(`"${w}" in the title`); }
  for (const w of tw) if (bag.some((b) => b.split(/\W+/).includes(w))) { s += 2; reasons.push(`subject: ${w}`); }
  for (const sub of subjects) if (bag.includes(sub)) { s += 1; reasons.push(`shares "${sub}" with your picks`); }
  return { s, reasons: [...new Set(reasons)].slice(0, 3) };
}

function render(picks, note) {
  const ol_ = $("results");
  ol_.textContent = "";
  for (const p of picks) {
    const li = document.createElement("li");
    const t = document.createElement("span"); t.className = "t"; t.textContent = p.title;
    const a = document.createElement("span"); a.className = "a"; a.textContent = p.author ? " — " + p.author : "";
    const w = document.createElement("span"); w.className = "why"; w.textContent = p.reasons.join(" · ") || "closest thing on the shelf";
    li.append(t, a, w);
    ol_.append(li);
  }
  $("status").textContent = note;
  const share = $("share");
  share.hidden = !picks.length;
  const text = `Bookstore picks from shelfhand:\n` + picks.map((p) => "• " + p.title).join("\n") + "\nhttps://shelfhand.bisks.net/";
  $("sharelink").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

async function run(e) {
  e.preventDefault();
  const tastes = parseTastes($("tastes").value);
  const stock = parseStock($("stock").value);
  if (!tastes.length) { $("status").textContent = "Tell me something you like first."; return; }
  $("go").disabled = true;
  $("results").textContent = "";
  $("share").hidden = true;
  try {
    $("status").textContent = "reading your tastes…";
    const subjects = await expandTastes(tastes);
    if (!stock.length) {
      // browse mode: no shelf list, so suggest from Open Library directly
      const docs = (await pool(tastes, (t) => ol(t, 8))).flat().filter(Boolean);
      const seen = new Set(), picks = [];
      for (const d of docs) {
        const k = d.title.toLowerCase();
        if (seen.has(k) || tastes.some((t) => t.toLowerCase() === k)) continue;
        seen.add(k);
        picks.push({ title: d.title, author: (d.author_name || [])[0] || "", reasons: [] });
        if (picks.length === 5) break;
      }
      render(picks, "No shelf list, so these aren't stock-checked — ask a bookseller.");
      return;
    }
    let done = 0;
    const docs = await pool(stock, async (b) => {
      const d = (await ol(b.author ? `title:"${b.title}" author:"${b.author}"` : `title:"${b.title}"`, 1))[0];
      $("status").textContent = `checking the shelf… ${++done}/${stock.length}`;
      return d;
    });
    const ranked = stock.map((b, i) => ({ title: docs[i]?.title || b.title, author: (docs[i]?.author_name || [])[0] || b.author, ...score(b, docs[i], tastes, subjects), known: !!docs[i] }))
      .sort((a, b) => b.s - a.s);
    const good = ranked.filter((r) => r.s > 0).slice(0, 5);
    const picks = good.length >= 3 ? good : ranked.slice(0, Math.min(3, ranked.length));
    render(picks, good.length >= 3 ? `${picks.length} picks from ${stock.length} in stock.` : "Thin matches on this shelf — here are the closest.");
  } catch (err) {
    $("status").textContent = "Couldn't reach Open Library: " + err.message;
  } finally {
    $("go").disabled = false;
  }
}

if (typeof document !== "undefined") {
  $("form").addEventListener("submit", run);
  $("demo").addEventListener("click", () => {
    $("tastes").value = "Dune, mushrooms, Ursula K. Le Guin, medieval history";
    $("stock").value = "The Dispossessed - Ursula K. Le Guin\nEntangled Life - Merlin Sheldrake\nA Distant Mirror - Barbara Tuchman\nThe Da Vinci Code - Dan Brown\nThe Left Hand of Darkness - Ursula K. Le Guin\nThe Name of the Rose - Umberto Eco\nGone Girl - Gillian Flynn";
  });
}
