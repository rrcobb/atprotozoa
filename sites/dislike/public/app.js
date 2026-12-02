import { login, completeLoginIfCallback, getSession, clearSession } from "./lib/oauth.js";
import { loadBoard } from "./lib/board.js";
import { loadPost, dislikePost, postShare, undislike, listDislikes } from "./lib/dislikes.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids) e.append(k);
  return e;
};

let session = null;
let current = null; // the post being previewed
let mineByUri = new Map(); // subject uri -> dislike record

function setStatus(msg, kind = "") {
  const s = $("#status");
  s.textContent = msg;
  s.className = "status " + kind;
}

const postLink = (uri) => {
  const [did, , rkey] = uri.slice(5).split("/");
  return `https://bsky.app/profile/${did}/post/${rkey}`;
};

function postCard(post, ...actions) {
  const who = post.author ? `${post.author.displayName || post.author.handle} · @${post.author.handle}` : post.uri;
  const card = el("div", { className: "post" },
    el("div", { className: "who", textContent: who }),
    el("div", { className: "text", textContent: post.record?.text || "(no text)" }),
  );
  const meta = el("div", { className: "meta" }, el("a", { href: postLink(post.uri), target: "_blank", rel: "noopener", textContent: "open on bluesky" }));
  for (const a of actions) meta.append(" · ", a);
  card.append(meta);
  return card;
}

function renderPreview() {
  const box = $("#preview");
  box.replaceChildren();
  if (!current) return;
  const existing = mineByUri.get(current.uri);
  let btn;
  if (existing) {
    btn = el("button", { type: "button", textContent: "👎 disliked — undo", className: "small" });
    btn.addEventListener("click", () => undo(existing));
  } else {
    btn = el("button", { type: "button", textContent: session ? "👎 dislike" : "sign in to dislike", className: "big", disabled: !session });
    btn.addEventListener("click", doDislike);
  }
  box.append(postCard(current), el("div", { className: "row" }, btn));
}

async function doDislike() {
  if (!session || !current) return;
  setStatus("writing to your PDS…");
  try {
    const rec = await dislikePost(session, current);
    mineByUri.set(current.uri, rec);
    setStatus("disliked. it's in your PDS now.", "ok");
    renderPreview();
    showShare(current);
    await renderMine();
  } catch (e) {
    setStatus("couldn't save that: " + e.message, "err");
  }
}

async function undo(rec) {
  setStatus("removing…");
  try {
    await undislike(session, rec.rkey);
    mineByUri.delete(rec.subject.uri);
    setStatus("dislike removed.", "ok");
    renderPreview();
    await renderMine();
  } catch (e) {
    setStatus("couldn't remove that: " + e.message, "err");
  }
}

function showShare(post) {
  // Posting from the session lets "disliked" carry the link inline and the
  // post ride along as a quote embed. The compose-intent fallback can only
  // carry the post URL (bluesky turns it into the quote).
  const text = `👎 disliked a post by @${post.author.handle}\n\n${postLink(post.uri)}`;
  const intent = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
  const row = el("div", { className: "row share" });
  const btn = el("button", { type: "button", className: "sharebtn", textContent: "post it to bluesky" });
  const fallback = el("a", { className: "small", href: intent, target: "_blank", rel: "noopener", textContent: "open in composer", hidden: true });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "posting…";
    try {
      const uri = await postShare(session, post);
      const [did, , rkey] = uri.slice(5).split("/");
      btn.replaceWith(el("a", { className: "sharebtn", href: `https://bsky.app/profile/${did}/post/${rkey}`, target: "_blank", rel: "noopener", textContent: "posted ✓ view it" }));
      fallback.remove();
    } catch (e) {
      btn.disabled = false;
      btn.textContent = "post it to bluesky";
      fallback.hidden = false;
      setStatus("couldn't post (sign out and back in to grant posting): " + e.message, "err");
    }
  });
  row.append(btn, fallback);
  $("#preview").querySelector(".share")?.remove();
  $("#preview").append(row);
}

async function renderMine() {
  const box = $("#mylist");
  try {
    const recs = await listDislikes(session);
    mineByUri = new Map(recs.map((r) => [r.subject.uri, r]));
    box.replaceChildren();
    if (!recs.length) box.append(el("p", { className: "dim", textContent: "nothing disliked yet." }));
    // getPosts takes up to 25 uris per call (AppView limit)
    const posts = new Map();
    for (let i = 0; i < recs.length; i += 25) {
      const uris = recs.slice(i, i + 25).map((r) => r.subject.uri);
      const q = uris.map((u) => "uris=" + encodeURIComponent(u)).join("&");
      try {
        const r = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${q}`);
        if (r.ok) for (const p of (await r.json()).posts || []) posts.set(p.uri, p);
      } catch {}
    }
    for (const rec of recs) {
      const post = posts.get(rec.subject.uri) || { uri: rec.subject.uri, record: { text: "(post unavailable)" } };
      const b = el("button", { type: "button", className: "small", textContent: "undo" });
      b.addEventListener("click", () => undo(rec));
      box.append(postCard(post, el("span", { textContent: new Date(rec.createdAt).toLocaleString() }), b));
    }
  } catch (e) {
    box.replaceChildren(el("p", { className: "status err", textContent: e.message }));
  }
}

async function findPost(input) {
  setStatus("looking…");
  current = null;
  renderPreview();
  try {
    current = await loadPost(input);
    setStatus("");
    renderPreview();
  } catch (e) {
    setStatus(e.message, "err");
  }
}

async function showBoard() {
  const btn = $("#loadboard"), st = $("#boardstatus"), box = $("#boardlist");
  btn.disabled = true;
  box.replaceChildren();
  try {
    const rows = await loadBoard((m) => { st.textContent = m; st.className = "status"; });
    st.textContent = rows.length ? `${rows.length} disliked posts.` : "nothing disliked yet.";
    rows.forEach((row, i) => {
      const post = row.post || { uri: row.uri, record: { text: "(post unavailable)" } };
      const rank = el("b", { textContent: `#${i + 1} · 👎 ${row.count}` });
      const dislikeIt = el("a", { href: "?post=" + encodeURIComponent(row.uri), textContent: "dislike it too" });
      box.append(postCard(post, rank, dislikeIt));
    });
  } catch (e) {
    st.textContent = "couldn't build the leaderboard: " + e.message;
    st.className = "status err";
  }
  btn.disabled = false;
}
$("#loadboard").addEventListener("click", showBoard);
showBoard();

function renderAuth() {
  $("#signed-out").hidden = !!session;
  $("#signed-in").hidden = !session;
  $("#mine").hidden = !session;
  if (session) {
    $("#who").textContent = "@" + session.handle;
    renderMine().then(renderPreview);
  }
}

$("#loginform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const h = $("#handle").value.trim().replace(/^@/, "");
  if (!h) return;
  setStatus("redirecting to your PDS…");
  try {
    await login(h);
  } catch (err) {
    setStatus("sign-in failed: " + err.message, "err");
  }
});
$("#logout").addEventListener("click", async () => {
  await clearSession();
  session = null;
  mineByUri = new Map();
  renderAuth();
  renderPreview();
});
$("#postform").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#posturl").value.trim();
  if (v) findPost(v);
});

(async () => {
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
  } catch (e) {
    setStatus(e.message, "err");
  }
  renderAuth();
  // deep link: dislike.bisks.net/?post=<bsky.app url or at:// uri>
  const p = new URLSearchParams(location.search).get("post");
  if (p) {
    $("#posturl").value = p;
    findPost(p);
  }
})();
