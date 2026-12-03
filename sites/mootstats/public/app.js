import { fetchRepoRecordsWithKeys } from "./lib/car.js";
import { backlinkRecords, SOURCES } from "./lib/microcosm.js";
import { tidToMs, computeMoots, mootSummary, replyThreads, commonMoots, humanSpan, daysBetween, cleanHandle } from "./stats.js";

const PUB = "https://public.api.bsky.app/xrpc";
const $ = (id) => document.getElementById(id);
const els = { form: $("form"), a: $("handle"), b: $("other"), go: $("go"), status: $("status"), out: $("out"), share: $("share"), note: $("note") };

function setStatus(msg, err) { els.status.textContent = msg || ""; els.status.className = err ? "err" : ""; }

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
const profileLink = (did, handle) => {
  const a = h("a", null, "@" + (handle || did));
  a.href = "https://bsky.app/profile/" + did; a.target = "_blank"; a.rel = "noopener";
  return a;
};

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

async function resolveDid(x) {
  if (x.startsWith("did:")) return x;
  return (await jget(`${PUB}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(x)}`)).did;
}

async function resolvePds(did) {
  const doc = did.startsWith("did:web:")
    ? await jget(`https://${decodeURIComponent(did.slice(8))}/.well-known/did.json`)
    : await jget(`https://plc.directory/${encodeURIComponent(did)}`);
  const svc = (doc.service || []).find((s) => s.id === "#atproto_pds" || s.type === "AtprotoPersonalDataServer");
  if (!svc) throw new Error("no PDS in DID document");
  return svc.serviceEndpoint;
}

// Paginate to exhaustion (cursor comes back empty). 400 pages x 100 = 40,000
// is an unreachable backstop for a runaway cursor, not a budget.
async function graphAll(endpoint, key, did, onStep) {
  const out = [];
  let cursor = "";
  for (let p = 0; p < 400; p++) {
    const u = new URL(`${PUB}/${endpoint}`);
    u.searchParams.set("actor", did);
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const d = await jget(u);
    out.push(...(d[key] || []));
    if (onStep) onStep(out.length);
    cursor = d.cursor;
    if (!cursor) break;
  }
  return out;
}

async function listRecordsAll(pds, did, collection) {
  const out = [];
  let cursor = "";
  for (let p = 0; p < 400; p++) { // 400 x 100 = 40,000 records: unreachable backstop, not a budget
    const u = new URL(pds.replace(/\/$/, "") + "/xrpc/com.atproto.repo.listRecords");
    u.searchParams.set("repo", did);
    u.searchParams.set("collection", collection);
    u.searchParams.set("limit", "100");
    if (cursor) u.searchParams.set("cursor", cursor);
    const d = await jget(u);
    out.push(...(d.records || []));
    cursor = d.cursor;
    if (!cursor) break;
  }
  return out;
}

// One repo download gives both the follow records and every post. If the CAR
// can't be read, follows come from listRecords and posts are reported missing.
async function repoRecords(pds, did, label) {
  try {
    const { records } = await fetchRepoRecordsWithKeys(pds, did, ["app.bsky.graph.follow", "app.bsky.feed.post"], (m) => setStatus(label + ": " + m));
    return { follows: records.filter((r) => r.value.$type === "app.bsky.graph.follow"), posts: records.filter((r) => r.value.$type === "app.bsky.feed.post") };
  } catch (e) {
    setStatus(label + ": repo download failed (" + e.message + "), paging through follows…");
    return { follows: await listRecordsAll(pds, did, "app.bsky.graph.follow"), posts: null };
  }
}

async function loadPerson(input, label) {
  const did = await resolveDid(input);
  const pds = await resolvePds(did);
  const profile = await jget(`${PUB}/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`).catch(() => ({ handle: input }));

  setStatus(`${label}: reading followers…`);
  const followersList = await graphAll("app.bsky.graph.getFollowers", "followers", did, (n) => setStatus(`${label}: reading followers… ${n}`));
  const followers = new Set(followersList.map((f) => f.did));
  const handles = new Map(followersList.map((f) => [f.did, f.handle]));

  const { follows, posts } = await repoRecords(pds, did, label);
  const mine = new Map();
  for (const r of follows) {
    let ms = r.value.createdAt ? Date.parse(r.value.createdAt) : NaN;
    if (!Number.isFinite(ms)) ms = tidToMs(r.uri.split("/").pop());
    if (r.value.subject && ms != null) mine.set(r.value.subject, ms);
  }

  // When each follower followed back: the rkey of their follow record is a TID.
  setStatus(`${label}: dating when followers followed…`);
  const theirs = new Map();
  try {
    const recs = await backlinkRecords(did, SOURCES.followers, { onStep: (n) => setStatus(`${label}: dating followers… ${n}`) });
    for (const r of recs) {
      const ms = tidToMs(r.rkey);
      if (ms != null) theirs.set(r.did, ms);
    }
  } catch (e) { /* moots fall back to the day I followed them; flagged approx */ }

  const moots = computeMoots(mine, followers, theirs).map((m) => ({ ...m, handle: handles.get(m.did) || m.did }));
  return { did, profile, moots, mootMap: new Map(moots.map((m) => [m.did, m])), handles, posts };
}

// Handles for arbitrary dids, 25 per getProfiles call.
async function hydrate(dids, into) {
  const need = [...new Set(dids)].filter((d) => !into.has(d));
  for (let i = 0; i < need.length; i += 25) {
    try {
      const d = await jget(`${PUB}/app.bsky.actor.getProfiles?` + need.slice(i, i + 25).map((x) => "actors=" + encodeURIComponent(x)).join("&"));
      for (const p of d.profiles || []) into.set(p.did, p.handle);
    } catch { /* link falls back to the DID */ }
  }
}

function statTile(v, l) {
  const d = h("div", "stat");
  d.append(h("b", null, v), h("span", null, l));
  return d;
}

function card(title) {
  const c = h("section", "card");
  c.append(h("h2", null, title));
  return c;
}

function mootRow(m, extra) {
  const li = h("li");
  li.append(profileLink(m.did, m.handle), h("span", "dim", " — " + extra));
  return li;
}

function bars(perYear) {
  const wrap = h("div", "bars");
  const max = Math.max(...perYear.map(([, n]) => n));
  for (const [y, n] of perYear) {
    const row = h("div", "bar");
    const fill = h("i");
    fill.style.width = Math.max(2, (n / max) * 100) + "%";
    row.append(h("span", "yr", String(y)), fill, h("span", "n", String(n)));
    wrap.append(row);
  }
  return wrap;
}

async function personSection(p, now) {
  const root = h("div", "person");
  const name = h("h2", "who");
  name.append(profileLink(p.did, p.profile.handle));
  root.append(name);
  const s = mootSummary(p.moots, now);
  if (!s.count) {
    root.append(h("p", "note", `@${p.profile.handle} has no moots yet.`));
    return root;
  }

  const tiles = h("div", "summary");
  tiles.append(
    statTile(s.count, "moots"),
    statTile(humanSpan(s.median), "median time as moots"),
    statTile(humanSpan(s.mean), "average time as moots"),
    statTile(humanSpan(s.oldest.days), "longest moot"),
  );
  root.append(tiles);

  const when = card("when you became moots");
  when.append(bars(s.perYear));
  const lists = h("div", "two");
  const old = h("div"); old.append(h("h3", null, "longest-standing"));
  const ol = h("ol");
  for (const m of s.byAge.slice(0, 10)) ol.append(mootRow(m, `${fmtDate(m.ms)} · ${humanSpan(m.days)}${m.approx ? " (~)" : ""}`));
  old.append(ol);
  const nw = h("div"); nw.append(h("h3", null, "newest"));
  const nl = h("ol");
  for (const m of s.byAge.slice(-10).reverse()) nl.append(mootRow(m, `${fmtDate(m.ms)} · ${humanSpan(m.days)}${m.approx ? " (~)" : ""}`));
  nw.append(nl);
  lists.append(old, nw);
  when.append(lists);
  root.append(when);

  const th = card("longest reply threads");
  if (!p.posts) {
    th.append(h("p", "note", "this account's repo couldn't be downloaded, so its posts weren't read."));
  } else {
    const threads = replyThreads(p.posts);
    if (!threads.length) th.append(h("p", "note", "no replies found."));
    else {
      th.append(h("p", "note", `${threads.length.toLocaleString()} threads replied in, across ${p.posts.length.toLocaleString()} posts. ranked by how many replies @${p.profile.handle} wrote in one thread.`));
      const top = threads.slice(0, 10);
      const names = new Map(p.handles);
      names.set(p.did, p.profile.handle);
      await hydrate(top.flatMap((t) => [t.rootDid, ...t.partners]), names);
      const ol2 = h("ol");
      for (const t of top) {
        const li = h("li");
        const a = h("a", null, `${t.replies} repl${t.replies === 1 ? "y" : "ies"}`);
        const rkey = t.root.split("/").pop();
        a.href = `https://bsky.app/profile/${t.rootDid}/post/${rkey}`; a.target = "_blank"; a.rel = "noopener";
        li.append(a, " in a thread by ", profileLink(t.rootDid, names.get(t.rootDid)));
        const others = [...t.partners].filter((d) => d !== p.did);
        const mootIn = others.filter((d) => p.mootMap.has(d)).length;
        const span = Number.isFinite(t.first) && t.last > t.first ? ` over ${humanSpan(daysBetween(t.first, t.last))}` : "";
        li.append(h("span", "dim", `${span}${others.length ? ` · talking with ${others.length} ${others.length === 1 ? "person" : "people"}${mootIn ? ` (${mootIn} moot${mootIn === 1 ? "" : "s"})` : ""}` : ""}`));
        ol2.append(li);
      }
      th.append(ol2);
    }
  }
  root.append(th);
  return root;
}

let running = false;

async function run(rawA, rawB) {
  if (running) return;
  const a = cleanHandle(rawA), b = cleanHandle(rawB);
  if (!a) { setStatus("enter a handle first", true); return; }
  running = true;
  els.go.disabled = true;
  els.out.hidden = true;
  try {
    const A = await loadPerson(a, "@" + a);
    const B = b ? await loadPerson(b, "@" + b) : null;
    const now = Date.now();
    els.out.textContent = "";

    els.out.append(await personSection(A, now));

    if (B) {
      els.out.append(await personSection(B, now));
      const common = commonMoots(A.mootMap, B.mootMap);
      const c = card(`moots in common · ${common.length}`);
      if (!common.length) c.append(h("p", "note", "no one is a moot of both."));
      else {
        const names = new Map([...A.handles, ...B.handles]);
        const ul = h("ul", "common");
        for (const m of common) {
          const li = h("li");
          li.append(profileLink(m.did, names.get(m.did)), h("span", "dim", ` — moots with @${A.profile.handle} since ${fmtDate(m.msA)}, with @${B.profile.handle} since ${fmtDate(m.msB)}${m.approx ? " (~)" : ""}`));
          ul.append(li);
        }
        c.append(ul);
      }
      els.out.append(c);
    }

    const approx = [A, B].filter(Boolean).reduce((n, p) => n + p.moots.filter((m) => m.approx).length, 0);
    els.note.textContent = approx ? `(~) ${approx} moot${approx === 1 ? "" : "s"} are dated by the day the account followed them, because the day they followed back couldn't be looked up.` : "";

    const text = B
      ? `@${A.profile.handle} and @${B.profile.handle} have ${A.moots.length} and ${B.moots.length} moots, ${commonMoots(A.mootMap, B.mootMap).length} in common`
      : `I have ${A.moots.length} moots on Bluesky`;
    els.share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + "\nhttps://mootstats.bisks.net/#" + A.profile.handle + (B ? "/" + B.profile.handle : ""));
    els.share.hidden = false;
    els.out.hidden = false;
    setStatus("");
    history.replaceState(null, "", "#" + A.profile.handle + (B ? "/" + B.profile.handle : ""));
  } catch (e) {
    setStatus("couldn't load that: " + e.message, true);
  } finally {
    els.go.disabled = false;
    running = false;
  }
}

els.form.addEventListener("submit", (e) => { e.preventDefault(); run(els.a.value, els.b.value); });

if (window.attachHandleTypeahead) {
  window.attachHandleTypeahead(els.a, { onSelect: () => {} });
  window.attachHandleTypeahead(els.b, { onSelect: () => {} });
}

const [ia, ib] = decodeURIComponent(location.hash.slice(1)).split("/");
if (ia) { els.a.value = ia; els.b.value = ib || ""; run(ia, ib || ""); }
