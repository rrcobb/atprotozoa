// typst.js — a small Typst-markup -> HTML renderer, for protoxiv.bisks.net.
//
// Typst's own HTML export is experimental and its compiler is a multi-megabyte
// WASM blob; a paper page only needs the document structure a paper actually
// uses. This handles the markup layer — headings, paragraphs, *strong*,
// _emph_, `raw`, ``` blocks, bullet/numbered/term lists, $math$, #link,
// #footnote, #figure captions, @refs and <labels> — and skips what it can't
// render (#set/#show/#import/#let rules, images, bibliography files) instead
// of failing. Everything it can't draw is reported in `notes` so a paper
// page can say so rather than silently dropping content.
//
// Output is built only from escaped text and a fixed set of tags; link hrefs
// are restricted to http(s)/mailto so a submitted paper can't smuggle script.

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function safeUrl(u) {
  const t = String(u).trim();
  return /^(https?:\/\/|mailto:)/i.test(t) ? t : null;
}

// Directives that are statements (consume to the end of the balanced line) and
// render nothing.
const STATEMENTS = new Set([
  "set", "show", "import", "let", "include", "bibliography", "pagebreak", "colbreak",
  "v", "h", "counter", "context", "outline", "page", "pad", "place", "metadata", "parbreak",
  "linebreak", "hide", "bib", "cite-style", "title", "grid", "table", "image", "line", "rect",
  "circle", "ellipse", "polygon", "path", "curve", "numbering", "heading-numbering",
]);

const GREEK = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ",
  tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ",
  Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const MATH_SYMBOLS = {
  sum: "∑", product: "∏", integral: "∫", infinity: "∞", partial: "∂", nabla: "∇", times: "×",
  dot: "·", pm: "±", mp: "∓", in: "∈", forall: "∀", exists: "∃", approx: "≈", equiv: "≡",
  prop: "∝", emptyset: "∅", subset: "⊂", union: "∪", sect: "∩", and: "∧", or: "∨", not: "¬",
  dots: "…", "dots.h": "…", "->": "→", "<-": "←", "=>": "⇒", "<=>": "⇔", "<=": "≤", ">=": "≥",
  "!=": "≠", "...": "…", "<<": "≪", ">>": "≫", arrow: "→", "arrow.r": "→", "arrow.l": "←",
  ...GREEK,
};

function isWordChar(c) {
  return !!c && /[\p{L}\p{N}]/u.test(c);
}

// Index just past the bracket matching s[p] (which is the opener), or -1.
// Inside (), "strings" are skipped; inside [] a backslash escapes.
function matchClose(s, p) {
  const open = s[p];
  const close = open === "(" ? ")" : open === "[" ? "]" : "}";
  let depth = 0;
  for (let i = p; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") { i++; continue; }
    if (c === '"' && open !== "[") {
      i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === "\\") i++; i++; }
      continue;
    }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return i + 1; }
  }
  return -1;
}

// Parse `#name(args)[content]...` starting at s[p] === "#".
// Returns { name, parens: [text], brackets: [text], end } — end is just past
// the whole call chain.
function readCall(s, p) {
  let i = p + 1;
  const m = /^[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*/.exec(s.slice(i, i + 80));
  if (!m) return null;
  let name = m[0];
  i += name.length;
  const parens = [];
  const brackets = [];
  for (;;) {
    const c = s[i];
    if (c === "(" || c === "[") {
      const e = matchClose(s, i);
      if (e < 0) { i = s.length; break; }
      (c === "(" ? parens : brackets).push(s.slice(i + 1, e - 1));
      i = e;
    } else if (c === "." && /^\.[A-Za-z_][\w-]*\(/.test(s.slice(i, i + 40))) {
      const mm = /^\.[A-Za-z_][\w-]*/.exec(s.slice(i, i + 40));
      i += mm[0].length; // method chain such as .with( ... )
    } else break;
  }
  return { name: name.split(".")[0], parens, brackets, end: i };
}

// A statement runs to the end of its line once every bracket is balanced.
function statementEnd(s, p) {
  let i = p;
  let depth = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") { i += 2; continue; }
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === "\\") i++; i++; }
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
    else if (c === "\n" && depth === 0) return i;
    i++;
  }
  return s.length;
}

function stripComments(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "`") {
      // raw text keeps its slashes
      const fence = /^`+/.exec(s.slice(i))[0];
      const close = s.indexOf(fence, i + fence.length);
      const e = close < 0 ? s.length : close + fence.length;
      out += s.slice(i, e);
      i = e - 1;
    } else if (c === "/" && s[i + 1] === "/" && s[i - 1] !== ":") {
      while (i < s.length && s[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && s[i + 1] === "*") {
      const e = s.indexOf("*/", i + 2);
      i = e < 0 ? s.length : e + 1;
    } else out += c;
  }
  return out;
}

function mathToHtml(src) {
  let t = src.trim();
  let out = "";
  const tokenRe = /("[^"]*")|([A-Za-z][A-Za-z0-9.]*)|(<=>|\.\.\.|->|<-|=>|<=|>=|!=|<<|>>)|(\^|_)|(\(|\))|([\s\S])/g;
  const toks = [];
  let m;
  while ((m = tokenRe.exec(t))) toks.push(m[0]);
  // Pull one operand for ^ / _: a parenthesised group or a single token.
  const operand = (i) => {
    while (toks[i] === " ") i++;
    if (toks[i] === "(") {
      let d = 0, j = i;
      for (; j < toks.length; j++) {
        if (toks[j] === "(") d++;
        else if (toks[j] === ")") { d--; if (d === 0) break; }
      }
      return { text: toks.slice(i + 1, j).join(""), next: j + 1 };
    }
    return { text: toks[i] ?? "", next: i + 1 };
  };
  const one = (tok) => {
    if (tok.startsWith('"')) return esc(tok.slice(1, -1));
    if (tok in MATH_SYMBOLS) return MATH_SYMBOLS[tok];
    return esc(tok);
  };
  for (let i = 0; i < toks.length; ) {
    const tok = toks[i];
    if (tok === "^" || tok === "_") {
      const { text, next } = operand(i + 1);
      out += `<${tok === "^" ? "sup" : "sub"}>${text.split(/(\s+)/).map(one).join("")}</${tok === "^" ? "sup" : "sub"}>`;
      i = next;
    } else if (tok === "sqrt" && toks[i + 1] === "(") {
      const { text, next } = operand(i + 1);
      out += `√(${text.split(/(\s+)/).map(one).join("")})`;
      i = next;
    } else if (/^[A-Za-z]$/.test(tok) && !(toks[i + 1] && /^[A-Za-z]/.test(toks[i + 1]))) {
      out += `<i>${esc(tok)}</i>`;
      i++;
    } else {
      out += one(tok);
      i++;
    }
  }
  return out;
}

// Inline markup -> HTML. `ctx` collects footnotes and notes.
function inline(s, ctx) {
  let out = "";
  let i = 0;
  const n = s.length;
  const call = (c) => {
    const text = (c.brackets[0] ?? "");
    switch (c.name) {
      case "link": {
        const url = /"([^"]*)"/.exec(c.parens[0] ?? "")?.[1];
        const href = url && safeUrl(url);
        const label = c.brackets.length ? inline(c.brackets[0], ctx) : esc(url ?? "");
        return href ? `<a href="${esc(href)}" rel="noopener nofollow">${label}</a>` : label;
      }
      case "strong": return `<strong>${inline(text, ctx)}</strong>`;
      case "emph": return `<em>${inline(text, ctx)}</em>`;
      case "underline": return `<u>${inline(text, ctx)}</u>`;
      case "smallcaps": return `<span class="sc">${inline(text, ctx)}</span>`;
      case "highlight": return `<mark>${inline(text, ctx)}</mark>`;
      case "super": return `<sup>${inline(text, ctx)}</sup>`;
      case "sub": return `<sub>${inline(text, ctx)}</sub>`;
      case "raw": return `<code>${esc(c.parens[0] ?? "")}</code>`;
      case "footnote": {
        ctx.footnotes.push(inline(text || (/"([^"]*)"/.exec(c.parens[0] ?? "")?.[1] ?? ""), ctx));
        const k = ctx.footnotes.length;
        return `<sup class="fn"><a id="fnref-${k}" href="#fn-${k}">${k}</a></sup>`;
      }
      case "cite": return `<span class="cite">[${esc((c.parens[0] ?? "").replace(/[<>]/g, "").trim())}]</span>`;
      case "ref": return `<span class="cite">[${esc((c.parens[0] ?? "").replace(/[<>]/g, "").trim())}]</span>`;
      case "sym": return "";
      default:
        // Unknown function: keep its content block, drop its arguments.
        if (c.brackets.length) return c.brackets.map((b) => inline(b, ctx)).join(" ");
        ctx.skipped.add(c.name);
        return "";
    }
  };
  while (i < n) {
    const c = s[i];
    if (c === "\\") {
      if (s[i + 1] === "\n" || i + 1 >= n) { out += "<br>"; i += 2; continue; }
      out += esc(s[i + 1]);
      i += 2;
    } else if (c === "`") {
      const fence = /^`+/.exec(s.slice(i))[0];
      const close = s.indexOf(fence, i + fence.length);
      if (close < 0) { out += esc(fence); i += fence.length; continue; }
      out += `<code>${esc(s.slice(i + fence.length, close).replace(/^\w*\n/, ""))}</code>`;
      i = close + fence.length;
    } else if (c === "$") {
      const close = s.indexOf("$", i + 1);
      if (close < 0) { out += "$"; i++; continue; }
      const body = s.slice(i + 1, close);
      const display = /^\s/.test(body) && /\s$/.test(body);
      out += `<span class="math${display ? " display" : ""}" data-typst="${esc(body.trim())}">${mathToHtml(body)}</span>`;
      i = close + 1;
    } else if (c === "#") {
      const call_ = readCall(s, i);
      if (!call_) { out += "#"; i++; continue; }
      if (STATEMENTS.has(call_.name)) {
        const e = statementEnd(s, i);
        ctx.skipped.add(call_.name);
        i = Math.max(e, call_.end);
        continue;
      }
      out += call(call_);
      i = call_.end;
    } else if ((c === "*" || c === "_") && !isWordChar(s[i - 1])) {
      let j = i + 1;
      let found = -1;
      while (j < n) {
        if (s[j] === "\\") { j += 2; continue; }
        if (s[j] === "`") {
          const e = s.indexOf("`", j + 1);
          if (e < 0) break;
          j = e + 1;
          continue;
        }
        if (s[j] === c && !isWordChar(s[j + 1]) && j > i + 1) { found = j; break; }
        if (s[j] === "\n" && s[j + 1] === "\n") break;
        j++;
      }
      if (found < 0) { out += c; i++; continue; }
      const tag = c === "*" ? "strong" : "em";
      out += `<${tag}>${inline(s.slice(i + 1, found), ctx)}</${tag}>`;
      i = found + 1;
    } else if (c === "@" && /^@[A-Za-z][\w:.-]*/.test(s.slice(i, i + 80)) && !isWordChar(s[i - 1])) {
      const key = /^@[A-Za-z][\w:.-]*[\w]/.exec(s.slice(i, i + 80))?.[0] ?? s.slice(i, i + 2);
      out += `<a class="cite" href="#lbl-${esc(key.slice(1))}">[${esc(key.slice(1))}]</a>`;
      i += key.length;
    } else if (c === "<" && /^<[A-Za-z][\w:.-]*>/.test(s.slice(i, i + 80))) {
      const lab = /^<([^>]+)>/.exec(s.slice(i))[1];
      out += `<span id="lbl-${esc(lab)}"></span>`;
      i += lab.length + 2;
    } else if (c === "h" && /^https?:\/\/[^\s<>"\])]+/.test(s.slice(i, i + 400)) && !isWordChar(s[i - 1])) {
      const url = /^https?:\/\/[^\s<>"\])]+/.exec(s.slice(i, i + 400))[0].replace(/[.,;:]+$/, "");
      out += `<a href="${esc(url)}" rel="noopener nofollow">${esc(url)}</a>`;
      i += url.length;
    } else if (c === "-" && s.startsWith("---", i)) { out += "—"; i += 3; }
    else if (c === "-" && s.startsWith("--", i)) { out += "–"; i += 2; }
    else if (c === "~") { out += "&nbsp;"; i++; }
    else { out += esc(c); i++; }
  }
  return out;
}

function renderBlocks(src, ctx) {
  const html = [];
  let para = [];
  const flush = () => {
    if (para.length) html.push(`<p>${inline(para.join("\n"), ctx)}</p>`);
    para = [];
  };
  let pos = 0;
  const len = src.length;
  while (pos < len) {
    let eol = src.indexOf("\n", pos);
    if (eol < 0) eol = len;
    const line = src.slice(pos, eol);
    const trimmed = line.trim();

    if (!trimmed) { flush(); pos = eol + 1; continue; }

    // fenced code
    const fence = /^(\s*)(`{3,})(\w*)/.exec(line);
    if (fence) {
      flush();
      const end = src.indexOf(fence[2], pos + line.indexOf(fence[2]) + fence[2].length);
      const stop = end < 0 ? len : end;
      const bodyStart = Math.min(eol + 1, len);
      const body = src.slice(bodyStart, Math.max(bodyStart, stop)).replace(/\n$/, "");
      html.push(`<pre><code${fence[3] ? ` class="lang-${esc(fence[3])}"` : ""}>${esc(body)}</code></pre>`);
      const after = end < 0 ? len : end + fence[2].length;
      const nl = src.indexOf("\n", after);
      pos = nl < 0 ? len : nl + 1;
      continue;
    }

    // display math on its own: "$ ... $"
    if (/^\s*\$\s/.test(line) && !/^\s*\$[^$]*\$\S/.test(line)) {
      const close = src.indexOf("$", src.indexOf("$", pos) + 1);
      if (close > 0) {
        flush();
        const body = src.slice(src.indexOf("$", pos) + 1, close);
        html.push(`<div class="math display" data-typst="${esc(body.trim())}">${mathToHtml(body)}</div>`);
        const nl = src.indexOf("\n", close);
        pos = nl < 0 ? len : nl + 1;
        continue;
      }
    }

    // heading
    const h = /^(=+)\s+(.*)$/.exec(trimmed);
    if (h && !para.length) {
      const level = Math.min(h[1].length, 6);
      let text = h[2];
      let id = "";
      const lab = /\s*<([A-Za-z][\w:.-]*)>\s*$/.exec(text);
      if (lab) { id = lab[1]; text = text.slice(0, lab.index); }
      html.push(`<h${level + 1}${id ? ` id="lbl-${esc(id)}"` : ""}>${inline(text, ctx)}</h${level + 1}>`);
      pos = eol + 1;
      continue;
    }
    if (h) { flush(); continue; }

    // lists: a run of "- ", "+ " or "/ " items with indented continuations
    const li = /^(\s*)([-+]|\d+\.)\s+/.exec(line);
    if (li && !para.length) {
      const ordered = li[2] !== "-";
      const items = [];
      let p = pos;
      const baseIndent = li[1].length;
      while (p < len) {
        let e = src.indexOf("\n", p);
        if (e < 0) e = len;
        const l = src.slice(p, e);
        const mm = /^(\s*)([-+]|\d+\.)\s+(.*)$/.exec(l);
        if (mm && mm[1].length === baseIndent) {
          items.push([mm[3]]);
        } else if (items.length && l.trim() && (l.length - l.trimStart().length) > baseIndent) {
          items[items.length - 1].push(l.slice(Math.min(l.length - l.trimStart().length, baseIndent + 2)));
        } else if (items.length && !l.trim() && /^\s+\S/.test(src.slice(e + 1, e + 200).split("\n")[0] ?? "")) {
          items[items.length - 1].push("");
        } else break;
        p = e + 1;
      }
      const tag = ordered ? "ol" : "ul";
      html.push(
        `<${tag}>` +
          items
            .map((it) => {
              // first line is the item's own text; the rest (nested lists,
              // continuation paragraphs) are blocks of their own
              const [first, ...rest] = it;
              const tail = rest.join("\n").trim() ? renderBlocks(rest.join("\n"), ctx) : "";
              return `<li>${inline(first, ctx)}${tail}</li>`;
            })
            .join("") +
          `</${tag}>`
      );
      pos = Math.min(p, len);
      continue;
    }

    // term list: "/ Term: description"
    const term = /^\/\s+([^:]+):\s*(.*)$/.exec(trimmed);
    if (term && !para.length) {
      flush();
      html.push(`<dl><dt>${inline(term[1], ctx)}</dt><dd>${inline(term[2], ctx)}</dd></dl>`);
      pos = eol + 1;
      continue;
    }

    // directive at the start of a line
    if (trimmed[0] === "#" && !para.length) {
      const at = pos + line.indexOf("#");
      const call = readCall(src, at);
      if (call) {
        if (STATEMENTS.has(call.name)) {
          // a #show/#set may span lines; #grid/#table/#image are drawn as a note
          ctx.skipped.add(call.name);
          const e = statementEnd(src, at);
          pos = Math.max(e, call.end) + 1;
          continue;
        }
        if (call.name === "figure") {
          const arg = call.parens[0] ?? "";
          const cap = /caption:\s*\[([\s\S]*?)\]\s*(?:,|$)/.exec(arg)?.[1] ?? call.brackets[0];
          ctx.skipped.add("figure");
          html.push(
            `<figure class="fig"><div class="fig-body">figure body not rendered here — see the typst source</div>` +
              (cap ? `<figcaption>${inline(cap, ctx)}</figcaption>` : "") +
              `</figure>`
          );
          pos = call.end;
          const nl = src.indexOf("\n", pos);
          pos = nl < 0 ? len : nl + 1;
          continue;
        }
        const blockLevel = new Set(["align", "block", "box", "quote", "rect", "par", "text", "columns", "stack"]);
        if (blockLevel.has(call.name)) {
          flush();
          if (call.name === "quote") {
            html.push(`<blockquote>${renderBlocks(call.brackets.join("\n\n"), ctx)}</blockquote>`);
          } else if (call.brackets.length) {
            html.push(renderBlocks(call.brackets.join("\n\n"), ctx));
          } else ctx.skipped.add(call.name);
          const rest = src.indexOf("\n", call.end);
          if (src.slice(call.end, rest < 0 ? len : rest).trim() === "") {
            pos = rest < 0 ? len : rest + 1;
            continue;
          }
          pos = call.end;
          continue;
        }
      }
    }

    para.push(line);
    pos = eol + 1;
  }
  flush();
  return html.join("\n");
}

// --- metadata ----------------------------------------------------------------

function namedArg(s, key) {
  // finds `key: "str"` or `key: [content]` at any depth in the source
  const re = new RegExp(`(?:^|[\\s,(])${key}\\s*:\\s*`, "g");
  let m;
  while ((m = re.exec(s))) {
    const p = m.index + m[0].length;
    if (s[p] === '"') {
      const mm = /^"((?:[^"\\]|\\.)*)"/.exec(s.slice(p));
      if (mm) return mm[1];
    }
    if (s[p] === "[") {
      const e = matchClose(s, p);
      if (e > 0) return s.slice(p + 1, e - 1);
    }
  }
  return null;
}

function plain(s) {
  return s.replace(/#\w+(\([^)]*\))?\[([^\]]*)\]/g, "$2").replace(/[*_#\\]/g, "").replace(/\s+/g, " ").trim();
}

// Best-effort title / abstract / authors from the common arxiv-style typst
// templates (`#show: template.with(title: ..., authors: ..., abstract: ...)`
// or `#set document(title: ..., author: ...)`).
export function extractMeta(src) {
  const s = stripComments(src);
  const title = namedArg(s, "title");
  const abstract = namedArg(s, "abstract");
  let authors = [];
  const at = /authors\s*:\s*\(/.exec(s);
  if (at) {
    const p = at.index + at[0].length - 1;
    const e = matchClose(s, p);
    const body = s.slice(p + 1, e > 0 ? e - 1 : s.length);
    const names = [...body.matchAll(/name\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    authors = names.length ? names : [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  } else {
    const a = namedArg(s, "author");
    if (a) authors = [a];
  }
  const firstHeading = /^=\s+(.+?)\s*$/m.exec(s)?.[1];
  return {
    title: plain(title ?? firstHeading ?? ""),
    abstract: plain(abstract ?? ""),
    authors: authors.map(plain).filter(Boolean),
  };
}

// typstToHtml(src) -> { html, notes }
export function typstToHtml(src) {
  const ctx = { footnotes: [], skipped: new Set() };
  const cleaned = stripComments(String(src ?? "").replace(/\r\n?/g, "\n"));
  let html = renderBlocks(cleaned, ctx);
  if (ctx.footnotes.length) {
    html +=
      `\n<section class="footnotes"><ol>` +
      ctx.footnotes.map((f, i) => `<li id="fn-${i + 1}">${f} <a href="#fnref-${i + 1}">↩</a></li>`).join("") +
      `</ol></section>`;
  }
  const notes = [...ctx.skipped].filter((n) => !["set", "show", "import", "let", "pagebreak", "v", "h"].includes(n));
  return { html, notes };
}
