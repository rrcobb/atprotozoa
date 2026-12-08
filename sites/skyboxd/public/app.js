import { login, getSession, clearSession, completeLoginIfCallback } from "./lib/oauth.js";
import {
  starsText, qidFromUri, normHandle, today, sortLogs, latestPerAuthor, summarize, diaryStats,
  monthKey, logDate, buildRecord, safeImg,
} from "./lib/logic.js";
import {
  searchFilms, loadFilm, fetchFilmLogs, fetchDiary, resolveIdentity, getProfiles, getFollows,
  likeCount, findMyLike, createLog, deleteLog, createLike, deleteLike, watchLogs, pool,
} from "./lib/net.js";

const $ = (id) => document.getElementById(id);
const view = $("view");
let session = null;
let follows = new Set(); // DIDs the signed-in account follows
let stopLive = null;
let pendingQ = ""; // a search typed while on another page, run once home is mounted

// Tiny DOM builder. Text goes in as text nodes, never as HTML.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
}
const link = (href, text, cls) => h("a", { href, class: cls }, text);
const mount = (...nodes) => { view.replaceChildren(...nodes.flat()); window.scrollTo(0, 0); };
const note = (text, cls = "dim") => h("p", { class: cls }, text);

function poster(src, title, cls = "poster") {
  const s = safeImg(src);
  if (s) return h("img", { class: cls, src: s, alt: `${title} poster`, loading: "lazy" });
  return h("div", { class: `${cls} noposter`, "aria-hidden": "true" }, title);
}

function filmLink(film) {
  const q = qidFromUri(film.uri);
  return q ? `#/film/${q}` : "#/";
}

const profileName = (did, profs) => {
  const p = profs.get(did);
  return { name: p?.displayName || p?.handle || did, handle: p?.handle || did, avatar: p?.avatar || "" };
};

// --- header: account ----------------------------------------------------------

function renderAccount() {
  const box = $("account");
  if (session) {
    box.replaceChildren(
      link(`#/u/${session.handle || session.did}`, `@${session.handle || session.did}`, "me"),
      h("button", { class: "ghost", onclick: async () => { await clearSession(); location.hash = ""; location.reload(); } }, "sign out"),
    );
  } else {
    const input = h("input", { id: "handle", type: "text", placeholder: "you.bsky.social", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": "your handle" });
    const go = async (e) => {
      e?.preventDefault();
      const v = normHandle(input.value);
      if (!v) { input.focus(); return; }
      sessionStorage.setItem("skyboxd:return", location.hash);
      try { await login(v); } catch (err) { alert(`sign-in failed: ${err.message}`); }
    };
    box.replaceChildren(h("form", { class: "signin", onsubmit: go }, input, h("button", { type: "submit" }, "sign in")));
    window.attachHandleTypeahead?.(input);
  }
}

// --- search -------------------------------------------------------------------

function filmCard(f) {
  return h("a", { class: "fcard", href: `#/film/${f.qid}` },
    poster(f.poster, f.title),
    h("span", { class: "ft" }, f.title, f.year ? h("small", {}, ` ${f.year}`) : null),
  );
}

async function runSearch(q) {
  const out = $("results");
  out.replaceChildren(note("searching…"));
  try {
    const films = await searchFilms(q);
    out.replaceChildren(films.length ? h("div", { class: "grid" }, films.map(filmCard)) : note(`no films found for “${q}”`));
  } catch (e) {
    out.replaceChildren(note(`search failed: ${e.message}`, "err"));
  }
}

// --- logs ---------------------------------------------------------------------

function logEntry(l, profs, opts = {}) {
  const p = profileName(l.did, profs);
  const mine = session && session.did === l.did;
  const body = h("div", { class: "lbody" });
  const head = h("div", { class: "lhead" },
    p.avatar ? h("img", { class: "av", src: p.avatar, alt: "", loading: "lazy" }) : h("span", { class: "av" }),
    link(`#/u/${p.handle}`, p.name, "who"),
    follows.has(l.did) ? h("span", { class: "badge" }, "following") : null,
    l.rating ? h("span", { class: "stars" }, starsText(l.rating)) : null,
    l.liked ? h("span", { class: "heart", title: "liked" }, "♥") : null,
    l.rewatch ? h("span", { class: "dim small" }, "↻ rewatch") : null,
    h("span", { class: "dim small" }, logDate(l)),
  );
  body.append(head);
  if (opts.film) body.append(h("div", { class: "lfilm" }, link(filmLink(l.film), l.film.title, "ftitle"), l.film.year ? ` ${l.film.year}` : ""));
  if (l.review) {
    const text = h("p", { class: "review" }, l.review);
    if (l.spoilers) {
      text.hidden = true;
      body.append(h("button", { class: "ghost small", onclick: (e) => { text.hidden = false; e.target.remove(); } }, "⚠ contains spoilers — show"));
    }
    body.append(text);
  }
  const actions = h("div", { class: "lact" });
  const likeBtn = h("button", { class: "ghost small", title: "like this log", onclick: () => toggleLike(l, likeBtn) }, "♡ ", h("span", {}, ""));
  actions.append(likeBtn);
  likeCount(l.uri).then((n) => { likeBtn.lastChild.textContent = n || ""; likeBtn.dataset.n = n; });
  actions.append(link(shareHref(l), "share", "small"));
  if (mine) actions.append(h("button", { class: "ghost small", onclick: async (e) => {
    if (!confirm("delete this log?")) return;
    e.target.disabled = true;
    try { await deleteLog(session, l.rkey); e.target.closest("article").remove(); } catch (err) { alert(err.message); e.target.disabled = false; }
  } }, "delete"));
  body.append(actions);
  const wrap = h("article", { class: "log" }, opts.film ? poster(l.film.poster, l.film.title, "poster sm") : null, body);
  return wrap;
}

function shareHref(l) {
  const stars = l.rating ? ` ${starsText(l.rating)}` : "";
  const text = `${l.did === session?.did ? "I watched" : "Watched"} ${l.film.title}${l.film.year ? ` (${l.film.year})` : ""}${stars}\n\nhttps://skyboxd.bisks.net/${filmLink(l.film)}`;
  return `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}`;
}

async function toggleLike(l, btn) {
  if (!session) { alert("sign in to like logs"); return; }
  btn.disabled = true;
  try {
    const mineRef = await findMyLike(session.did, l.uri);
    const n = Number(btn.dataset.n) || 0;
    if (mineRef) {
      await deleteLike(session, mineRef.rkey);
      btn.dataset.n = Math.max(0, n - 1); btn.classList.remove("on"); btn.firstChild.textContent = "♡ ";
    } else {
      await createLike(session, l);
      btn.dataset.n = n + 1; btn.classList.add("on"); btn.firstChild.textContent = "♥ ";
    }
    btn.lastChild.textContent = Number(btn.dataset.n) || "";
  } catch (e) { alert(`couldn't update like: ${e.message}`); }
  btn.disabled = false;
}

// --- histogram ----------------------------------------------------------------

function histogram(hist) {
  const max = Math.max(1, ...hist);
  return h("div", { class: "hist", role: "img", "aria-label": "rating distribution" },
    hist.map((n, i) => h("div", { class: "bar", title: `${starsText(i + 1)}: ${n}` }, h("i", { style: `height:${Math.max(n ? 6 : 1, (n / max) * 100)}%` }))));
}

// --- film page ----------------------------------------------------------------

async function filmPage(qid) {
  mount(note("loading film…"));
  let film;
  try { film = await loadFilm(qid); } catch (e) { mount(note(`couldn't load that film: ${e.message}`, "err"), link("#/", "← home")); return; }
  document.title = `${film.title} — skyboxd`;

  const summary = h("div", { class: "summary" }, note("asking constellation who's logged this…"));
  const logsBox = h("div", { class: "logs" });
  const side = h("div", { class: "side" }, poster(film.poster, film.title, "poster lg"));
  const main = h("div", { class: "main" },
    h("h1", {}, film.title, film.year ? h("small", {}, ` ${film.year}`) : null),
    film.description ? h("p", { class: "dim" }, film.description) : null,
    film.extract ? h("p", { class: "extract" }, film.extract) : null,
    film.wikiUrl ? h("p", { class: "small" }, link(film.wikiUrl, "wikipedia ↗")) : null,
    summary,
    session ? logForm(film, (rec) => { allLogs.push(rec); paint(); }) : h("p", { class: "card dim" }, "sign in (top right) to log this film."),
    h("h2", {}, "logs from the network"),
    logsBox,
  );
  mount(h("div", { class: "film" }, side, main));

  let allLogs = [];
  const paint = async () => {
    await getProfiles(allLogs.map((l) => l.did));
    const profs = await getProfiles([]);
    const s = summarize(allLogs);
    summary.replaceChildren(allLogs.length ? h("div", { class: "sumrow" },
      h("div", { class: "avg" }, s.avg == null ? "–" : s.avg.toFixed(1), h("small", {}, s.avg == null ? " unrated" : " / 5")),
      histogram(s.hist),
      h("div", { class: "dim small" }, `${s.people} ${s.people === 1 ? "person" : "people"} logged · ${s.rated} rated · ${s.hearts} ♥`),
    ) : note("nobody has logged this one yet — be the first."));
    const sorted = sortLogs(allLogs).sort((a, b) => (follows.has(b.did) ? 1 : 0) - (follows.has(a.did) ? 1 : 0) || (b.review ? 1 : 0) - (a.review ? 1 : 0));
    logsBox.replaceChildren(...sorted.map((l) => logEntry(l, profs)));
  };
  try {
    allLogs = await fetchFilmLogs(film.uri, (n) => { summary.firstChild.textContent = `found ${n} log${n === 1 ? "" : "s"}…`; });
    await paint();
  } catch (e) {
    summary.replaceChildren(note(`couldn't reach constellation: ${e.message}`, "err"));
  }
}

function logForm(film, onSaved) {
  let rating = 0, liked = false;
  const starEls = [1, 2, 3, 4, 5].map((i) => h("span", { class: "star", "data-i": i }, "★"));
  const label = h("span", { class: "dim small" }, "no rating");
  const showStars = (r) => {
    starEls.forEach((el, k) => { const full = r >= (k + 1) * 2, half = r === (k + 1) * 2 - 1; el.className = `star${full ? " full" : half ? " half" : ""}`; });
    label.textContent = r ? starsText(r) : "no rating";
  };
  const starRow = h("span", { class: "starrow", onclick: (e) => {
    const el = e.target.closest(".star"); if (!el) return;
    const r = Number(el.dataset.i) * 2 - (e.offsetX < el.offsetWidth / 2 ? 1 : 0);
    rating = rating === r ? 0 : r; showStars(rating);
  } }, starEls);
  const heart = h("button", { type: "button", class: "ghost", "aria-pressed": "false", onclick: () => { liked = !liked; heart.setAttribute("aria-pressed", String(liked)); heart.textContent = liked ? "♥ liked" : "♡ like"; heart.classList.toggle("on", liked); } }, "♡ like");
  const review = h("textarea", { rows: "4", placeholder: "add a review…", maxlength: "5000" });
  const date = h("input", { type: "date", value: today(), max: today() });
  const rewatch = h("input", { type: "checkbox" });
  const spoil = h("input", { type: "checkbox" });
  const status = h("span", { class: "dim small" });
  const save = h("button", { type: "submit" }, "save to my diary");
  return h("form", { class: "card logform", onsubmit: async (e) => {
    e.preventDefault();
    save.disabled = true; status.textContent = "writing to your PDS…";
    try {
      const rec = buildRecord({ film: { uri: film.uri, title: film.title, year: film.year, poster: film.poster }, rating, review: review.value, spoilers: spoil.checked, liked, rewatch: rewatch.checked, watchedOn: date.value });
      const saved = await createLog(session, rec);
      status.textContent = "saved ✓";
      review.value = ""; rating = 0; showStars(0);
      onSaved(saved);
    } catch (err) { status.textContent = `couldn't save: ${err.message}`; status.className = "err small"; }
    save.disabled = false;
  } },
    h("h3", {}, "log this film"),
    h("div", { class: "frow" }, starRow, label, heart),
    review,
    h("div", { class: "frow" },
      h("label", {}, "watched on ", date),
      h("label", {}, rewatch, " rewatch"),
      h("label", {}, spoil, " spoilers"),
    ),
    h("div", { class: "frow" }, save, status),
  );
}

// --- profile page -------------------------------------------------------------

async function profilePage(idStr) {
  mount(note("loading diary…"));
  let ident, logs;
  try {
    ident = await resolveIdentity(decodeURIComponent(idStr));
    logs = sortLogs(await fetchDiary(ident));
  } catch (e) { mount(note(`couldn't load that diary: ${e.message}`, "err"), link("#/", "← home")); return; }
  document.title = `@${ident.handle} — skyboxd`;
  const profs = await getProfiles([ident.did]);
  const p = profileName(ident.did, profs);
  const st = diaryStats(logs);
  const head = h("div", { class: "phead" },
    p.avatar ? h("img", { class: "av lg", src: p.avatar, alt: "" }) : null,
    h("div", {}, h("h1", {}, p.name), h("div", { class: "dim" }, `@${ident.handle} · `, link(`https://bsky.app/profile/${ident.did}`, "bluesky ↗"))),
  );
  if (!logs.length) { mount(head, note("no films logged yet.")); return; }
  const stats = h("div", { class: "sumrow" },
    h("div", { class: "statbox" }, h("b", {}, st.films), " films"),
    h("div", { class: "statbox" }, h("b", {}, st.entries), " logs"),
    h("div", { class: "statbox" }, h("b", {}, st.avg == null ? "–" : st.avg.toFixed(1)), " avg ★"),
    h("div", { class: "statbox" }, h("b", {}, st.hearts), " ♥"),
    histogram(st.hist),
  );
  const rows = [];
  let month = "";
  for (const l of logs) {
    const m = monthKey(l);
    if (m !== month) { month = m; rows.push(h("h3", { class: "month" }, new Date(`${m}-15`).toLocaleDateString(undefined, { month: "long", year: "numeric" }))); }
    rows.push(logEntry(l, profs, { film: true }));
  }
  mount(head, stats, h("div", { class: "logs" }, rows));
}

// --- home ---------------------------------------------------------------------

function home() {
  document.title = "skyboxd — a film diary on atproto";
  const feed = h("div", { class: "logs" }, note("listening for new logs…"));
  const seen = new Set();
  const items = [];
  let paintTimer = 0;
  const repaint = () => {
    clearTimeout(paintTimer);
    paintTimer = setTimeout(async () => {
      const profs = await getProfiles(items.map((l) => l.did));
      feed.replaceChildren(...items.map((l) => logEntry(l, profs, { film: true })));
    }, 250);
  };
  stopLive = watchLogs((l) => {
    if (seen.has(l.uri)) return;
    seen.add(l.uri);
    items.unshift(l);
    items.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    if (items.length > 40) items.pop(); // the page shows the 40 newest; older ones are on each film's page
    repaint();
  });
  setTimeout(() => { if (!items.length) feed.replaceChildren(note("nothing logged in the last 12 hours — search a film and be the first.")); }, 6000);
  mount(
    h("section", { class: "hero" },
      h("h1", {}, "track films you’ve watched."),
      h("p", { class: "dim" }, "a film diary that lives in your own PDS. logs are ", h("code", {}, "net.bisks.skyboxd.log"), " records; every film page gathers everyone’s logs of it through constellation."),
    ),
    h("div", { id: "results" }),
    h("h2", {}, "just logged"),
    feed,
  );
  if (pendingQ) { runSearch(pendingQ); pendingQ = ""; }
}

// --- routing ------------------------------------------------------------------

function route() {
  stopLive?.(); stopLive = null;
  document.title = "skyboxd";
  const [, kind, arg] = location.hash.split("/");
  if (kind === "film" && /^Q\d+$/.test(arg || "")) return filmPage(arg);
  if (kind === "u" && arg) return profilePage(arg);
  return home();
}

$("searchform").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("q").value.trim();
  if (!q) return;
  if (location.hash && location.hash !== "#/") { pendingQ = q; location.hash = "#/"; } else runSearch(q);
});

$("secret").addEventListener("click", (e) => {
  const input = $("handle");
  if (!input) return;
  e.preventDefault();
  input.value = "@cee.wtf";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.focus();
});

window.addEventListener("hashchange", route);

(async () => {
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) { console.error(e); }
  if (session && new URLSearchParams(location.search).size === 0) {
    const back = sessionStorage.getItem("skyboxd:return");
    if (back) { sessionStorage.removeItem("skyboxd:return"); history.replaceState({}, "", location.pathname + back); }
  }
  renderAccount();
  if (session) {
    // Film pages float people you follow to the top, so give the follow list a
    // moment to arrive; it keeps loading in the background if it's slow.
    const loading = getFollows(session.did).then((f) => { follows = f; }).catch(() => {});
    await Promise.race([loading, new Promise((r) => setTimeout(r, 2500))]);
  }
  route();
})();
