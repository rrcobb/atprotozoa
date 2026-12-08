// logic.js — the pure parts of skyboxd (no DOM, no network), so node can test them.

export const COLLECTION = "net.bisks.skyboxd.log";
export const LOG_SOURCE = `${COLLECTION}:film.uri`; // Constellation path: logs pointing at a film

export const filmUri = (qid) => `https://www.wikidata.org/entity/${qid}`;
export const qidFromUri = (uri) => (/\/entity\/(Q\d+)$/.exec(uri || "") || [])[1] || null;

// Ratings are stored as half-stars: 1..10.
export function starsText(r) {
  if (!r) return "";
  return "★".repeat(Math.floor(r / 2)) + (r % 2 ? "½" : "");
}

// Wikipedia short descriptions look like "1999 American film by David Fincher".
// Keep film-ish results, drop novels, soundtracks, disambiguation pages.
export function isFilmDescription(d) {
  if (!d) return false;
  return /\b(film|movie|short|documentary|miniseries)\b/i.test(d) && !/\b(novel|soundtrack|series|franchise|video game|album|topics referred)\b/i.test(d.replace(/miniseries/i, ""));
}
export function yearFromDescription(d) {
  const m = /\b(18|19|20)\d\d\b/.exec(d || "");
  return m ? Number(m[0]) : null;
}

export function normHandle(s) {
  return String(s || "").trim().replace(/^@/, "").toLowerCase();
}

// "YYYY-MM-DD" in local time.
export function today(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function logDate(l) {
  return l.watchedOn || (l.createdAt || "").slice(0, 10);
}

// Newest first, by watch date then by when it was written.
export function sortLogs(logs) {
  return [...logs].sort((a, b) => {
    const d = logDate(b).localeCompare(logDate(a));
    return d || (b.createdAt || "").localeCompare(a.createdAt || "");
  });
}

// One person's latest rating per film is what counts toward a film's average,
// so a rewatch doesn't vote twice.
export function latestPerAuthor(logs) {
  const by = new Map();
  for (const l of sortLogs(logs)) if (!by.has(l.did)) by.set(l.did, l);
  return [...by.values()];
}

export function summarize(logs) {
  const hist = new Array(10).fill(0);
  let sum = 0, rated = 0, hearts = 0;
  for (const l of latestPerAuthor(logs)) {
    if (l.liked) hearts++;
    if (l.rating >= 1 && l.rating <= 10) { hist[l.rating - 1]++; sum += l.rating; rated++; }
  }
  return { people: latestPerAuthor(logs).length, rated, hearts, hist, avg: rated ? sum / rated / 2 : null };
}

export function monthKey(l) {
  const d = logDate(l);
  return d.slice(0, 7);
}

export function diaryStats(logs) {
  const films = new Set(logs.map((l) => l.film?.uri));
  const rated = logs.filter((l) => l.rating);
  const hist = new Array(10).fill(0);
  for (const l of rated) hist[l.rating - 1]++;
  return {
    entries: logs.length,
    films: films.size,
    hearts: logs.filter((l) => l.liked).length,
    avg: rated.length ? rated.reduce((s, l) => s + l.rating, 0) / rated.length / 2 : null,
    hist,
  };
}

// The record we write. Empty optional fields are left out.
export function buildRecord({ film, rating, review, spoilers, liked, rewatch, watchedOn }, now = new Date()) {
  const rec = {
    $type: COLLECTION,
    film: { uri: film.uri, title: film.title },
    createdAt: now.toISOString(),
  };
  if (film.year) rec.film.year = film.year;
  if (film.poster) rec.film.poster = film.poster;
  if (rating >= 1 && rating <= 10) rec.rating = rating;
  const text = (review || "").trim();
  if (text) { rec.review = text; if (spoilers) rec.spoilers = true; }
  if (liked) rec.liked = true;
  if (rewatch) rec.rewatch = true;
  if (watchedOn && /^\d{4}-\d{2}-\d{2}$/.test(watchedOn)) rec.watchedOn = watchedOn;
  return rec;
}

// Poster URLs we cached into a record are shown in <img>; only trust https.
export const safeImg = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : "");
