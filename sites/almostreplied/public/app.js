const KEY = "almostreplied.v1";
const AV = "https://public.api.bsky.app/xrpc/";
const REASONS = {
  spicy: ["🌶️", "too spicy"],
  nobody: ["🦗", "nobody asked"],
  misread: ["🫥", "they'd misread it"],
  mutual: ["😬", "it's a mutual's mutual"],
  later: ["💤", "future me can deal with it"],
  quip: ["🥁", "the joke wasn't that good"],
};
const TABS = [["all", "All"], ...Object.entries(REASONS).map(([k, v]) => [k, v[1]])];

const $ = (id) => document.getElementById(id);
let items = load();
let tab = "all";

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function save() { localStorage.setItem(KEY, JSON.stringify(items)); }

function ago(t) {
  const s = Math.max(1, (Date.now() - t) / 1000 | 0);
  if (s < 60) return s + "s";
  if (s < 3600) return (s / 60 | 0) + "m";
  if (s < 86400) return (s / 3600 | 0) + "h";
  return (s / 86400 | 0) + "d";
}

// Accepts bsky.app post URLs; handle may be typed with a leading @.
function parsePostUrl(s) {
  const m = s.trim().match(/bsky\.app\/profile\/@?([^/\s]+)\/post\/([a-z0-9]+)/i);
  return m ? { actor: m[1], rkey: m[2] } : null;
}

async function fetchPost({ actor, rkey }) {
  let did = actor;
  if (!actor.startsWith("did:")) {
    const r = await fetch(AV + "com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(actor));
    if (!r.ok) throw new Error("couldn't resolve " + actor);
    did = (await r.json()).did;
  }
  const uri = `at://${did}/app.bsky.feed.post/${rkey}`;
  const r = await fetch(AV + "app.bsky.feed.getPosts?uris=" + encodeURIComponent(uri));
  if (!r.ok) throw new Error("couldn't fetch the post");
  const p = (await r.json()).posts?.[0];
  if (!p) throw new Error("post not found");
  return { handle: p.author.handle, text: p.record.text || "" };
}

function render() {
  $("tabs").innerHTML = "";
  for (const [k, label] of TABS) {
    const b = document.createElement("button");
    b.className = "tab";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(k === tab));
    b.textContent = label;
    b.onclick = () => { tab = k; render(); };
    $("tabs").append(b);
  }
  const shown = items.filter((i) => tab === "all" || i.why === tab);
  $("empty").hidden = shown.length > 0;
  const list = $("list");
  list.innerHTML = "";
  for (const it of shown) {
    const el = document.createElement("div");
    el.className = "item" + (it.read ? "" : " unread");
    const [icon, label] = REASONS[it.why] || ["💭", it.why];
    const ic = document.createElement("div"); ic.className = "ic"; ic.textContent = icon;
    const body = document.createElement("div"); body.className = "body";
    const head = document.createElement("div");
    const who = document.createElement("span"); who.className = "who";
    who.textContent = "You almost replied" + (it.handle ? " to @" + it.handle : "");
    const when = document.createElement("span"); when.className = "when"; when.textContent = " · " + ago(it.at);
    head.append(who, when);
    body.append(head);
    if (it.orig) {
      const o = document.createElement("div"); o.className = "orig"; o.textContent = it.orig;
      body.append(o);
    }
    const d = document.createElement("div"); d.className = "draft"; d.textContent = it.draft;
    const why = document.createElement("div"); why.className = "why"; why.textContent = "stopped because: " + label;
    const acts = document.createElement("div"); acts.className = "acts";
    if (it.url) {
      const a = document.createElement("a"); a.href = it.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "open post";
      acts.append(a);
    }
    const del = document.createElement("button"); del.textContent = "let it go";
    del.onclick = () => { items = items.filter((x) => x.id !== it.id); save(); render(); };
    acts.append(del);
    body.append(d, why, acts);
    el.append(ic, body);
    list.append(el);
    if (!it.read) it.read = true;
  }
  save();
  const top = items[0];
  const msg = top ? `I almost replied: "${top.draft.slice(0, 200)}"\n\nalmostreplied.bisks.net` : "almostreplied.bisks.net";
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(msg);
}

$("why").innerHTML = Object.entries(REASONS).map(([k, v]) => `<option value="${k}">${v[0]} ${v[1]}</option>`).join("");

$("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("err"); err.hidden = true;
  const raw = $("url").value.trim();
  const draft = $("draft").value.trim();
  if (!draft) return;
  const item = { id: Date.now() + "" + Math.random().toString(36).slice(2, 6), at: Date.now(), draft, why: $("why").value, read: false };
  const p = parsePostUrl(raw);
  if (p) {
    item.url = "https://bsky.app/profile/" + p.actor + "/post/" + p.rkey;
    item.handle = p.actor.startsWith("did:") ? "" : p.actor;
    try {
      const post = await fetchPost(p);
      item.handle = post.handle;
      item.orig = post.text;
    } catch (x) {
      err.textContent = "Saved, but " + x.message + ".";
      err.hidden = false;
    }
  } else if (raw) {
    item.orig = raw;
  }
  items.unshift(item);
  $("f").reset();
  tab = "all";
  render();
});

render();
