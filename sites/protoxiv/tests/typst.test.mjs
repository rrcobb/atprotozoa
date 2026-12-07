import { test } from "node:test";
import assert from "node:assert/strict";
import { typstToHtml, extractMeta, safeUrl } from "../public/lib/typst.js";

const h = (s) => typstToHtml(s).html;

test("headings and paragraphs", () => {
  const out = h("= Intro\nHello *bold* and _it_.\n\n== Sub\nmore");
  assert.match(out, /<h2>Intro<\/h2>/);
  assert.match(out, /<p>Hello <strong>bold<\/strong> and <em>it<\/em>\.<\/p>/);
  assert.match(out, /<h3>Sub<\/h3>/);
});

test("snake_case is not emphasis", () => {
  assert.match(h("use my_var_name here"), /my_var_name/);
  assert.doesNotMatch(h("use my_var_name here"), /<em>/);
});

test("escapes html", () => {
  const out = h("<script>alert(1)</script> & `<b>`");
  assert.doesNotMatch(out, /<script>/);
  assert.match(out, /&lt;b&gt;/);
});

test("links only allow http(s)", () => {
  assert.match(h('#link("https://x.org")[site]'), /<a href="https:\/\/x.org"[^>]*>site<\/a>/);
  assert.doesNotMatch(h('#link("javascript:alert(1)")[x]'), /href/);
  assert.equal(safeUrl("data:text/html,x"), null);
});

test("lists", () => {
  const out = h("- a\n- b\n  - nested\n- c");
  assert.match(out, /<ul><li>a<\/li><li>b<ul><li>nested<\/li><\/ul><\/li><li>c<\/li><\/ul>/);
  assert.match(h("+ one\n+ two"), /<ol><li>one<\/li><li>two<\/li><\/ol>/);
});

test("math", () => {
  const out = h("inline $x^2 + alpha$ and\n\n$ sum_(i=1)^n i $");
  assert.match(out, /<i>x<\/i><sup>2<\/sup>/);
  assert.match(out, /α/);
  assert.match(out, /class="math display"/);
  assert.match(out, /∑<sub>i=1<\/sub><sup>n<\/sup>/);
});

test("code fence", () => {
  const out = h("```py\nprint('<hi>')\n```\nafter");
  assert.match(out, /<pre><code class="lang-py">print\('&lt;hi&gt;'\)<\/code><\/pre>/);
  assert.match(out, /<p>after<\/p>/);
});

test("statements are skipped, template calls don't leak", () => {
  const src = `#import "@preview/x:0.1.0": tmpl
#set page(margin: 1in)
#show: tmpl.with(
  title: [A Paper],
  authors: ("Ada", "Bo"),
)
= Real heading
text`;
  const out = h(src);
  assert.doesNotMatch(out, /tmpl|margin|authors/);
  assert.match(out, /<h2>Real heading<\/h2>/);
});

test("footnotes and comments", () => {
  const out = h("hi#footnote[a note] // trailing\n/* gone */ there https://a.b/c.");
  assert.match(out, /<sup class="fn">/);
  assert.match(out, /<section class="footnotes">/);
  assert.doesNotMatch(out, /trailing|gone/);
  assert.match(out, /href="https:\/\/a.b\/c"/);
});

test("extractMeta from a template call", () => {
  const m = extractMeta(`#show: arxiv.with(
  title: "On Foo",
  authors: (
    (name: "Ada L", email: "a@b.c"),
    (name: "Bo K"),
  ),
  abstract: [We study *foo*.],
)`);
  assert.equal(m.title, "On Foo");
  assert.deepEqual(m.authors, ["Ada L", "Bo K"]);
  assert.equal(m.abstract, "We study foo.");
});

test("never throws on junk", () => {
  for (const s of ["#", "#foo(", "$", "`", "*", "_a", "@", "<", "= ", "- ", "#figure(", "\\", "#link(", "```"]) {
    typstToHtml(s);
    extractMeta(s);
  }
});
