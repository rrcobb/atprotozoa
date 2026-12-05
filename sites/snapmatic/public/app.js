const $ = (id) => document.getElementById(id);
const canvas = $("stage");
const ctx = canvas.getContext("2d");
const APPVIEW = "https://public.api.bsky.app/xrpc/";
const STYLES = {
  classic: { bg: "#f7f7f4", ink: "#1b1b1b", dim: "#6b6b66" },
  night: { bg: "#14181f", ink: "#f1f3f6", dim: "#8c97a8" },
  sepia: { bg: "#efe2c6", ink: "#3b2a14", dim: "#7d6742" },
};
let photo = null;
let avatar = null;

const msg = (t) => { $("msg").textContent = t || ""; };
const cleanHandle = (s) => s.trim().replace(/^@+/, "");

function loadImg(src, cors) {
  return new Promise((res, rej) => {
    const im = new Image();
    if (cors) im.crossOrigin = "anonymous";
    im.onload = () => res(im);
    im.onerror = () => rej(new Error("image failed to load"));
    im.src = src;
  });
}

function draw() {
  const W = canvas.width, H = canvas.height;
  const st = STYLES[$("style").value] || STYLES.classic;
  ctx.fillStyle = st.bg;
  ctx.fillRect(0, 0, W, H);
  const pad = 36, bar = 130;
  const px = pad, py = pad, pw = W - pad * 2, ph = H - pad - bar;
  ctx.fillStyle = "#222";
  ctx.fillRect(px, py, pw, ph);
  if (photo) {
    // cover-fit the photo into the window
    const s = Math.max(pw / photo.width, ph / photo.height);
    const sw = pw / s, sh = ph / s;
    ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, px, py, pw, ph);
  } else {
    ctx.fillStyle = "#888";
    ctx.font = "32px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("choose a photo or load a post", W / 2, py + ph / 2);
  }
  const by = py + ph;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = st.ink;
  ctx.font = "600 40px system-ui, sans-serif";
  ctx.fillText($("caption").value || "Untitled", px, by + 62);
  const h = cleanHandle($("handle").value);
  const date = new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  ctx.fillStyle = st.dim;
  ctx.font = "24px system-ui, sans-serif";
  ctx.fillText(date, px, by + 100);
  ctx.textAlign = "right";
  let tx = W - pad;
  if (avatar) {
    const r = 28;
    ctx.save();
    ctx.beginPath();
    ctx.arc(W - pad - r, by + 52, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(avatar, W - pad - r * 2, by + 52 - r, r * 2, r * 2);
    ctx.restore();
    tx = W - pad - r * 2 - 14;
  }
  ctx.fillStyle = st.ink;
  ctx.font = "28px system-ui, sans-serif";
  ctx.fillText(h ? "@" + h : "", tx, by + 60);
  ctx.fillStyle = st.dim;
  ctx.font = "italic 600 20px system-ui, sans-serif";
  ctx.fillText("snapmatic", W - pad, by + 100);
}

$("file").addEventListener("change", async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  try { photo = await loadImg(url); msg(""); } catch (err) { msg(err.message); }
  draw();
});

async function fetchAvatar() {
  const h = cleanHandle($("handle").value);
  avatar = null;
  if (!h) return draw();
  try {
    const r = await fetch(APPVIEW + "app.bsky.actor.getProfile?actor=" + encodeURIComponent(h));
    if (!r.ok) throw new Error("no such handle");
    const p = await r.json();
    if (p.avatar) avatar = await loadImg(p.avatar, true);
    msg("");
  } catch (err) { msg("couldn't load avatar: " + err.message); }
  draw();
}

function parsePostUrl(u) {
  const m = u.trim().match(/bsky\.app\/profile\/([^/]+)\/post\/([^/?#]+)/);
  return m ? { actor: m[1], rkey: m[2] } : null;
}

$("loadpost").addEventListener("click", async () => {
  const p = parsePostUrl($("posturl").value);
  if (!p) return msg("paste a bsky.app post url");
  msg("loading…");
  try {
    let did = p.actor;
    if (!did.startsWith("did:")) {
      const r = await fetch(APPVIEW + "com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(did));
      if (!r.ok) throw new Error("couldn't resolve handle");
      did = (await r.json()).did;
    }
    const uri = `at://${did}/app.bsky.feed.post/${p.rkey}`;
    const r = await fetch(APPVIEW + "app.bsky.feed.getPosts?uris=" + encodeURIComponent(uri));
    if (!r.ok) throw new Error("couldn't fetch post");
    const post = (await r.json()).posts[0];
    const imgs = post && post.embed && (post.embed.images || (post.embed.media && post.embed.media.images));
    if (!imgs || !imgs.length) throw new Error("that post has no images");
    if (!$("handle").value) $("handle").value = post.author.handle;
    const picks = $("picks");
    picks.innerHTML = "";
    picks.hidden = imgs.length < 2;
    const pick = async (i) => {
      photo = await loadImg(imgs[i].fullsize, true);
      draw();
    };
    imgs.forEach((im, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "alt";
      b.textContent = "#" + (i + 1);
      b.addEventListener("click", () => pick(i).catch((e) => msg(e.message)));
      picks.appendChild(b);
    });
    await pick(0);
    msg("");
    fetchAvatar();
  } catch (err) { msg(err.message); }
});

function toBlob() {
  return new Promise((res, rej) => {
    try {
      canvas.toBlob((b) => (b ? res(b) : rej(new Error("export failed"))), "image/png");
    } catch (e) { rej(new Error("this image can't be exported (cross-origin)")); }
  });
}

$("save").addEventListener("click", async () => {
  try {
    const b = await toBlob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = "snapmatic.png";
    a.click();
  } catch (e) { msg(e.message); }
});

$("share").addEventListener("click", async () => {
  const text = `${$("caption").value || "Untitled"} — framed with snapmatic https://snapmatic.bisks.net/`;
  try {
    const b = await toBlob();
    const f = new File([b], "snapmatic.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      await navigator.share({ files: [f], text });
      return;
    }
  } catch (e) { /* fall through to intent link */ }
  window.open("https://bsky.app/intent/compose?text=" + encodeURIComponent(text), "_blank");
  msg("save the png and attach it to the post");
});

$("caption").addEventListener("input", draw);
$("style").addEventListener("change", draw);
$("handle").addEventListener("input", draw);
$("handle").addEventListener("change", fetchAvatar);
$("sec").addEventListener("click", () => {
  const i = $("handle");
  i.value = "@cee.wtf";
  i.dispatchEvent(new Event("input"));
  i.dispatchEvent(new Event("change"));
  i.focus();
});
draw();
