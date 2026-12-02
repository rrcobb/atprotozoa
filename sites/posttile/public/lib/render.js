// Turns a normalized post into the index.html of a web tile.
// Tiles can't touch the network, so the output has no remote URLs except
// links the reader clicks. Images are separate tile resources ("/img0.jpg").

export const STYLES = [
  { id: "card", label: "classic card", blurb: "clean and bluesky-ish" },
  { id: "midnight", label: "midnight", blurb: "dark mode, soft glow" },
  { id: "terminal", label: "terminal", blurb: "green phosphor, monospace" },
  { id: "newspaper", label: "newspaper", blurb: "broadsheet column" },
  { id: "polaroid", label: "polaroid", blurb: "taped-up instant photo" },
  { id: "postcard", label: "postcard", blurb: "wish you were here" },
  { id: "neon", label: "neon sign", blurb: "synthwave night" },
  { id: "win95", label: "win95 dialog", blurb: "it is now safe to read" },
  { id: "geocities", label: "geocities", blurb: "rolling banner, blinking, under construction" },
  { id: "ransom", label: "ransom note", blurb: "letters cut from magazines" },
];

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : null);

// Facet byte offsets are into the UTF-8 encoding of the text.
export function richText(text, facets) {
  const bytes = new TextEncoder().encode(text);
  const dec = new TextDecoder();
  const spans = (facets || [])
    .filter((f) => f.index && f.index.byteStart < f.index.byteEnd && f.index.byteEnd <= bytes.length)
    .sort((a, b) => a.index.byteStart - b.index.byteStart);
  let out = "", pos = 0;
  for (const f of spans) {
    if (f.index.byteStart < pos) continue;
    out += esc(dec.decode(bytes.slice(pos, f.index.byteStart)));
    const label = esc(dec.decode(bytes.slice(f.index.byteStart, f.index.byteEnd)));
    const feat = (f.features || [])[0] || {};
    let href = null;
    if (feat.$type === "app.bsky.richtext.facet#link") href = safeUrl(feat.uri);
    else if (feat.$type === "app.bsky.richtext.facet#mention") href = "https://bsky.app/profile/" + encodeURIComponent(feat.did);
    else if (feat.$type === "app.bsky.richtext.facet#tag") href = "https://bsky.app/hashtag/" + encodeURIComponent(feat.tag);
    out += href ? `<a href="${esc(href)}">${label}</a>` : label;
    pos = f.index.byteEnd;
  }
  out += esc(dec.decode(bytes.slice(pos)));
  return out.replace(/\n/g, "<br>");
}

const BASE = `
*{box-sizing:border-box}
html,body{margin:0}
body{padding:14px;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--page);color:var(--ink);min-height:100vh;display:flex;align-items:center;justify-content:center}
a{color:var(--accent);text-decoration:none;overflow-wrap:anywhere}
a:hover{text-decoration:underline}
.frame{width:100%;max-width:520px;position:relative}
.head{display:flex;gap:10px;align-items:center;margin-bottom:10px}
.av{width:44px;height:44px;border-radius:50%;object-fit:cover;flex:none;background:var(--accent);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700}
.names{min-width:0;line-height:1.25}
.dn{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hd{color:var(--dim);font-size:.85rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.text{font-size:1.05rem;overflow-wrap:anywhere;margin:0 0 10px}
.media{display:grid;gap:4px;margin:0 0 10px}
.media.n1{grid-template-columns:1fr}.media.n2,.media.n4{grid-template-columns:1fr 1fr}.media.n3{grid-template-columns:1fr 1fr}.media.n3 img:first-child{grid-column:1/3}
.media img{width:100%;display:block;object-fit:cover;max-height:420px;border-radius:var(--img-r,8px)}
.media.n1 img{object-fit:contain;background:rgba(0,0,0,.06)}
.ext,.quote{border:1px solid var(--line);border-radius:var(--img-r,8px);padding:8px 10px;margin:0 0 10px;font-size:.9rem}
.ext b,.quote b{display:block}
.ext span,.quote span{color:var(--dim);display:block;overflow-wrap:anywhere}
.meta{display:flex;gap:14px;flex-wrap:wrap;color:var(--dim);font-size:.82rem;align-items:center}
.meta .when{margin-left:auto}
.src{display:block;margin-top:10px;font-size:.78rem;color:var(--dim)}
`;

const THEMES = {
  card: `:root{--page:#e9eff6;--ink:#0b0f14;--dim:#667b99;--accent:#1083fe;--line:#d4dbe2}
.frame{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px;box-shadow:0 4px 18px rgba(16,40,80,.1)}`,
  midnight: `:root{--page:#05070d;--ink:#e7ecf5;--dim:#7e8aa3;--accent:#6aa9ff;--line:#26304a}
body{background:radial-gradient(ellipse at 30% 0,#13204a 0,var(--page) 60%)}
.frame{background:#0c1220;border:1px solid var(--line);border-radius:16px;padding:18px;box-shadow:0 0 40px rgba(106,169,255,.18)}`,
  terminal: `:root{--page:#020a04;--ink:#7dff9b;--dim:#3fae5a;--accent:#b6ffc8;--line:#1d6b32}
body,.frame{font-family:ui-monospace,Menlo,Consolas,monospace}
body{text-shadow:0 0 6px rgba(125,255,155,.45)}
.frame{border:1px solid var(--line);padding:16px;background:#031207}
.frame:before{content:"$ cat post.txt";display:block;color:var(--dim);margin-bottom:10px}
.av{border-radius:0;background:var(--line);color:var(--ink)}
.media img{filter:grayscale(1) sepia(1) hue-rotate(60deg) saturate(2.5);border-radius:0}
.ext,.quote{border-radius:0;border-style:dashed}`,
  newspaper: `:root{--page:#d9d2c0;--ink:#1b1a17;--dim:#6c6656;--accent:#7a1f1f;--line:#1b1a17}
body,.frame{font-family:Georgia,"Times New Roman",serif}
.frame{background:#f4efe1;padding:20px 22px;border-top:6px double var(--ink);border-bottom:6px double var(--ink);box-shadow:0 3px 12px rgba(0,0,0,.25)}
.frame:before{content:"THE DAILY SKEET";display:block;text-align:center;font:900 1.7rem Georgia,serif;letter-spacing:.06em;border-bottom:1px solid var(--ink);padding-bottom:6px;margin-bottom:12px}
.head{border-bottom:1px solid var(--line);padding-bottom:8px}
.av{border-radius:0;filter:grayscale(1);width:52px;height:52px}
.dn{font-variant:small-caps;letter-spacing:.04em}
.text{font-size:1.1rem;text-align:justify;hyphens:auto}
.text:first-letter{font-size:2.6rem;float:left;line-height:.9;padding:4px 6px 0 0;font-weight:900}
.media img{filter:grayscale(1) contrast(1.15);border-radius:0}
.ext,.quote{border-radius:0}`,
  polaroid: `:root{--page:#b9a98f;--ink:#26221c;--dim:#6f665a;--accent:#b4472b;--line:#ddd}
body{background:repeating-linear-gradient(45deg,#b9a98f 0 12px,#b3a389 12px 24px)}
.frame{background:#fffefa;padding:16px 16px 22px;transform:rotate(-1.6deg);box-shadow:0 10px 24px rgba(0,0,0,.35);font-family:"Comic Sans MS","Segoe Print","Bradley Hand",cursive}
.frame:before{content:"";position:absolute;top:-14px;left:50%;width:110px;height:28px;margin-left:-55px;background:rgba(240,225,150,.75);transform:rotate(3deg);box-shadow:0 1px 3px rgba(0,0,0,.2)}
.media img{border-radius:0}
.media.n1 img{background:#eee}
.ext,.quote{border-radius:0;border-style:dashed}`,
  postcard: `:root{--page:#2f6f73;--ink:#2a2017;--dim:#7a6a58;--accent:#c0392b;--line:#b9a58a}
body{background:linear-gradient(135deg,#2f6f73,#e0a458)}
.frame{background:#f6ecd6;padding:18px 18px 16px;border:3px solid #fff;outline:2px dashed var(--accent);outline-offset:-9px;box-shadow:0 8px 22px rgba(0,0,0,.3)}
.frame:before{content:"GREETINGS FROM BLUESKY";display:block;font:900 1.15rem Georgia,serif;letter-spacing:.14em;color:var(--accent);text-align:center;margin-bottom:12px}
.text{font-family:"Segoe Script","Bradley Hand",cursive;font-size:1.15rem}
.media img{border:4px solid #fff;border-radius:0;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.meta{border-top:1px solid var(--line);padding-top:8px}`,
  neon: `:root{--page:#0b0214;--ink:#ffe8ff;--dim:#c07ad6;--accent:#25f4ee;--line:#ff2bd6}
body{background:linear-gradient(#0b0214 55%,#2a0a44)}
.frame{border:2px solid var(--line);border-radius:18px;padding:18px;background:rgba(30,4,50,.7);box-shadow:0 0 12px var(--line),inset 0 0 14px rgba(255,43,214,.35)}
.dn{text-shadow:0 0 8px var(--accent);color:var(--accent)}
.text{text-shadow:0 0 6px rgba(255,43,214,.7)}
.av{box-shadow:0 0 10px var(--accent)}
.media img{border:1px solid var(--accent);box-shadow:0 0 10px var(--accent)}`,
  win95: `:root{--page:#008080;--ink:#000;--dim:#404040;--accent:#0000c8;--line:#808080}
body,.frame{font-family:"MS Sans Serif",Tahoma,Verdana,sans-serif}
.frame{background:#c0c0c0;padding:3px;border:2px solid;border-color:#fff #404040 #404040 #fff;box-shadow:1px 1px 0 #000}
.frame:before{content:"post.exe";display:block;background:linear-gradient(90deg,#000080,#1084d0);color:#fff;font-weight:700;padding:3px 6px;margin-bottom:10px}
.frame>*{margin-left:10px;margin-right:10px}
.frame>.src{margin-bottom:8px}
.av{border-radius:0;border:2px inset #fff}
.media img,.ext,.quote{border-radius:0}
.ext,.quote{border:2px inset #fff;background:#fff}
.media img{border:2px inset #fff}`,
  geocities: `:root{--page:#000080;--ink:#ffff66;--dim:#99ffff;--accent:#ff66ff;--line:#00ff00}
body{font-family:"Comic Sans MS","Chalkboard SE",cursive;background:#000080 repeating-conic-gradient(#000080 0 25%,#1a1ab0 0 50%) 0 0/28px 28px}
.frame{background:#000;border:6px ridge #c0c0c0;padding:10px 14px 14px}
.banner{overflow:hidden;white-space:nowrap;background:linear-gradient(90deg,#ff0000,#ff9900,#ffff00,#00cc00,#0099ff,#9900ff);border:3px outset #fff;margin:0 0 12px;padding:4px 0}
.banner span{display:inline-block;padding-left:100%;font:900 1.15rem Impact,"Arial Black",sans-serif;color:#fff;text-shadow:2px 2px 0 #000;animation:roll 9s linear infinite}
.blink{animation:blink 1s steps(1) infinite;color:#ff3333;font-weight:700;text-align:center;margin:0 0 10px}
.dn{color:#00ff00;text-shadow:0 0 4px #00ff00}
.av{border-radius:0;border:3px ridge #ff66ff}
.text{font-size:1.1rem}
.media img,.ext,.quote{border-radius:0}
.media img{border:3px ridge #c0c0c0}
.ext,.quote{border:2px dotted var(--line)}
.counter{display:block;margin-top:12px;text-align:center;color:var(--dim);font-size:.8rem}
.counter b{background:#000;border:2px inset #888;color:#0f0;font:700 .9rem monospace;letter-spacing:.2em;padding:1px 6px}
.under{text-align:center;margin-top:8px;font-size:.8rem;color:#ffcc00;letter-spacing:.1em}
@keyframes roll{to{transform:translateX(-100%)}}
@keyframes blink{50%{visibility:hidden}}
@media (prefers-reduced-motion:reduce){.banner span{animation:none;padding-left:0}.blink{animation:none}}`,
  ransom: `:root{--page:#7a6a58;--ink:#111;--dim:#5a5248;--accent:#8a1c1c;--line:#999}
body{background:#8b7b66 repeating-linear-gradient(90deg,rgba(0,0,0,.04) 0 2px,transparent 2px 6px);font-family:Georgia,serif}
.frame{background:#f3efe4;padding:22px 20px;transform:rotate(.8deg);box-shadow:0 8px 20px rgba(0,0,0,.4);background-image:linear-gradient(#f3efe4,#e7e0cf)}
.frame:before{content:"";position:absolute;top:-10px;left:30px;width:90px;height:24px;background:rgba(220,200,120,.7);transform:rotate(-4deg)}
.dn,.hd{font-family:"Courier New",monospace}
.text{line-height:2.1;font-size:1.15rem;margin-bottom:14px}
.l{display:inline-block;padding:0 .12em;margin:.04em .01em;line-height:1.15;box-shadow:1px 2px 3px rgba(0,0,0,.35)}
.l0{background:#fff;color:#111;font-family:Georgia,serif;transform:rotate(-4deg)}
.l1{background:#111;color:#f5f5f5;font-family:"Courier New",monospace;font-weight:700;transform:rotate(3deg)}
.l2{background:#d9322b;color:#fff;font-family:Impact,"Arial Black",sans-serif;transform:rotate(-2deg);font-size:1.15em}
.l3{background:#f2d64b;color:#222;font-family:"Times New Roman",serif;font-style:italic;font-weight:700;transform:rotate(5deg)}
.l4{background:#2b5fa8;color:#fff;font-family:Verdana,sans-serif;transform:rotate(-6deg);font-size:.95em}
.l5{background:#e9e4d6;color:#3a2a1a;font-family:"Brush Script MT",cursive;font-size:1.2em;transform:rotate(2deg)}
.l6{background:#fff;color:#111;font-family:"Courier New",monospace;font-weight:700;transform:rotate(-1deg);font-size:1.05em}
.l7{background:#1e7a46;color:#fff;font-family:Georgia,serif;font-weight:900;transform:rotate(4deg)}
.text a{text-decoration:none}
.media img{filter:grayscale(1) contrast(1.4);border-radius:0;clip-path:polygon(0 3%,6% 0,100% 2%,98% 100%,4% 97%)}
.ext,.quote{border-radius:0;border-style:dashed}`,
};

// Wraps each letter/digit of a text run in a "cut from a magazine" span.
// Works on rendered HTML: only text outside tags (and entities) is touched.
// The look cycles by position, so output is stable between renders.
export function ransomize(html) {
  let n = 0;
  return html.split(/(<[^>]*>|&[a-z#0-9]+;)/i).map((part, idx) => {
    if (idx % 2) return part;
    return part.replace(/[\p{L}\p{N}]/gu, (ch) => {
      const k = (n * 5 + (n >> 2) * 3) % 8;
      n++;
      return n % 7 === 0 ? ch : `<span class="l l${k}">${ch}</span>`;
    });
  }).join("");
}

// post: { handle, displayName, avatarPath, text, facets, createdAt, url,
//         images: [{path, alt}], external, quote: {handle,text}, counts }
// opts: { style, accent, showStats, showDate, showImages, showSource }
export function renderTileHtml(post, opts, ref = (p) => p) {
  const o = { showStats: true, showDate: true, showImages: true, showSource: true, ...opts };
  const css = BASE + (THEMES[o.style] || THEMES.card) + (o.accent ? `:root{--accent:${/^#[0-9a-f]{6}$/i.test(o.accent) ? o.accent : "#1083fe"}}` : "");
  const name = post.displayName || post.handle;
  const initial = esc([...name][0] || "?").toUpperCase();
  const av = post.avatarPath
    ? `<img class="av" src="${esc(ref(post.avatarPath))}" alt="">`
    : `<div class="av">${initial}</div>`;
  const imgs = o.showImages && post.images.length
    ? `<div class="media n${Math.min(post.images.length, 4)}">${post.images.slice(0, 4).map((i) => `<img src="${esc(ref(i.path))}" alt="${esc(i.alt || "")}">`).join("")}</div>`
    : "";
  const ext = post.external
    ? `<div class="ext"><b>${esc(post.external.title || post.external.uri)}</b>${post.external.description ? `<span>${esc(post.external.description)}</span>` : ""}${safeUrl(post.external.uri) ? `<a href="${esc(post.external.uri)}">${esc(post.external.uri)}</a>` : ""}</div>`
    : "";
  const quote = post.quote
    ? `<div class="quote"><b>${esc(post.quote.displayName || post.quote.handle)} <span style="display:inline">@${esc(post.quote.handle)}</span></b>${esc(post.quote.text)}</div>`
    : "";
  const c = post.counts || {};
  const stats = o.showStats ? `<span>💬 ${c.replies || 0}</span><span>🔁 ${(c.reposts || 0) + (c.quotes || 0)}</span><span>♥ ${c.likes || 0}</span>` : "";
  const when = o.showDate && post.createdAt
    ? `<span class="when">${esc(new Date(post.createdAt).toISOString().slice(0, 10))}</span>` : "";
  const src = o.showSource && post.url ? `<a class="src" href="${esc(post.url)}">view the original post →</a>` : "";
  const desc = post.text.replace(/\s+/g, " ").slice(0, 300);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(`${name}: ${post.text.replace(/\s+/g, " ").slice(0, 60)}`)}</title>
<meta name="description" content="${esc(desc)}">
<style>${css}</style></head>
<body><article class="frame">
${o.style === "geocities" ? `<div class="banner"><span>★ ~*~ WELCOME TO MY HOMEPAGE ~*~ ★ you are reading a skeet by ${esc(name)} ★ SIGN MY GUESTBOOK ★</span></div><div class="blink">NEW!!! NEW!!! NEW!!!</div>` : ""}<div class="head">${av}<div class="names"><div class="dn">${esc(name)}</div><div class="hd">@${esc(post.handle)}</div></div></div>
<p class="text">${o.style === "ransom" ? ransomize(richText(post.text, post.facets)) : richText(post.text, post.facets)}</p>
${imgs}${ext}${quote}
<div class="meta">${stats}${when}</div>
${src}
${o.style === "geocities" ? `<span class="counter">you are visitor number <b>${String((c.likes || 0) * 7 + (c.reposts || 0) * 3 + 1337).padStart(6, "0")}</b></span><div class="under">🚧 UNDER CONSTRUCTION 🚧</div>` : ""}
</article>
<script type="module">try{const s=await import("/.well-known/"+"web-tiles/size.js");if(s.fitContent)s.fitContent()}catch{}</script>
</body></html>
`;
}
