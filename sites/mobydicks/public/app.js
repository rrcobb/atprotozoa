import { SERIES, WORDS_PER_TOKEN, STOCK_NOTES } from "./data.js";

// mobydicks: everything is in bytes internally; Moby Dick (Gutenberg plain text) ~ 1.2 MB.
export const MOBY = 1.2e6;
export const BYTES_PER_WORD = 6;

// Round-number reference sizes, in bytes. All are rough published estimates.
export const REFS = [
  { name: "The Bible (KJV)", bytes: 4.3e6 },
  { name: "Shakespeare, complete works", bytes: 5.5e6 },
  { name: "Harry Potter, all seven", bytes: 6.5e6 },
  { name: "English Wikipedia, article text (~25 GB)", bytes: 2.5e10 },
  { name: "Library of Congress books (~10 TB)", bytes: 1e13 },
];

export function fmtBytes(b) {
  const u = ["B", "KB", "MB", "GB", "TB", "PB", "EB"];
  let i = 0;
  while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; }
  return (b >= 100 ? b.toFixed(0) : b >= 10 ? b.toFixed(1) : b.toFixed(2)) + " " + u[i];
}
export function fmtNum(n) {
  if (n >= 1e12) return (n / 1e12).toFixed(n >= 1e13 ? 0 : 1) + " trillion";
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + " billion";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + " million";
  if (n >= 1e4) return Math.round(n).toLocaleString("en-US");
  if (n >= 100) return Math.round(n).toString();
  return n >= 10 ? n.toFixed(1) : n.toFixed(2);
}
export function fmtPct(x) {
  const p = x * 100;
  return (p >= 10 ? p.toFixed(0) : p >= 1 ? p.toFixed(1) : p.toFixed(2)) + "%";
}

export function compute(pileGB, wordsPerDay, stockWords) {
  const stockBytes = stockWords * BYTES_PER_WORD;
  const dayBytes = wordsPerDay * BYTES_PER_WORD;
  return {
    pileBytes: pileGB * 1e9,
    stockBytes,
    dayBytes,
    monthBytes: dayBytes * 30.4375,
    yearBytes: dayBytes * 365.25,
    perDayFrac: dayBytes / stockBytes,
    perMonthFrac: dayBytes * 30.4375 / stockBytes,
    perYearFrac: dayBytes * 365.25 / stockBytes,
    daysToMatch: stockBytes / dayBytes,
  };
}

const DAY = 86400000;
const YEARS = [2024, 2025, 2026];

// Tokens/day for a series at time t: log-linear between announced points; null outside the
// announced range (no extrapolating past the last announcement or before the first).
export function rateAt(series, t) {
  const p = series.points;
  // A lone announcement is held flat across its own calendar year (an annualized snapshot).
  if (p.length === 1) return new Date(t).getUTCFullYear() === new Date(p[0].t).getUTCFullYear() ? p[0].v : null;
  if (t < p[0].t || t > p[p.length - 1].t) return null;
  for (let i = 1; i < p.length; i++) {
    if (t <= p[i].t) {
      const f = (t - p[i - 1].t) / (p[i].t - p[i - 1].t);
      return Math.exp(Math.log(p[i - 1].v) * (1 - f) + Math.log(p[i].v) * f);
    }
  }
  return null;
}

// Tokens processed in calendar year y over the days the series actually covers.
export function yearTotal(series, y) {
  let tot = 0, days = 0;
  for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y + 1, 0, 1); t += DAY) {
    const r = rateAt(series, t);
    if (r != null) { tot += r; days++; }
  }
  return { tokens: tot, days };
}

const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs, text) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
};

function drawRate() {
  const svg = $("chartRate"); svg.replaceChildren();
  const W = 700, H = 320, L = 52, R = 14, T = 12, B = 28;
  const t0 = Date.UTC(2024, 0, 1), t1 = Date.UTC(2026, 11, 31);
  const lo = 10, hi = 16; // 1e10 .. 1e16 tokens/day covers every announced figure
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v) => T + (1 - (Math.log10(v) - lo) / (hi - lo)) * (H - T - B);
  for (let e = lo; e <= hi; e++) {
    svg.append(svgEl("line", { x1: L, x2: W - R, y1: y(10 ** e), y2: y(10 ** e), stroke: "#24323d" }));
    svg.append(svgEl("text", { x: L - 6, y: y(10 ** e) + 4, "text-anchor": "end" }, "1e" + e));
  }
  for (const yr of [2024, 2025, 2026]) {
    svg.append(svgEl("text", { x: x(Date.UTC(yr, 0, 1)) + 3, y: H - 8 }, String(yr)));
    svg.append(svgEl("line", { x1: x(Date.UTC(yr, 0, 1)), x2: x(Date.UTC(yr, 0, 1)), y1: T, y2: H - B, stroke: "#24323d" }));
  }
  for (const s of SERIES) {
    const pts = s.points.map((p) => [x(p.t), y(p.v)]);
    if (pts.length > 1) svg.append(svgEl("polyline", { points: pts.map((q) => q.join(",")).join(" "), fill: "none", stroke: s.color, "stroke-width": 2 }));
    for (const q of pts) svg.append(svgEl("circle", { cx: q[0], cy: q[1], r: 4, fill: s.color }));
  }
  $("legend").innerHTML = SERIES.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join("");
  $("sources").innerHTML = "<ul>" + SERIES.map((s) =>
    `<li><b>${s.name}.</b> ${s.note}<br>` + s.points.map((p) => `${new Date(p.t).toISOString().slice(0, 7)}: ${fmtNum(p.v)} tokens/day (${p.src})`).join("; ") + "</li>").join("") + "</ul>";
}

function drawYear(stockWords) {
  const svg = $("chartYear"); svg.replaceChildren();
  const s = SERIES.find((q) => q.id === $("src").value);
  const share = s.outputOnly ? 1 : +$("outShare").value;
  $("outOut").textContent = s.outputOnly ? "n/a (output-only source)" : Math.round(share * 100) + "%";
  const rows = YEARS.map((yr) => {
    const { tokens, days } = yearTotal(s, yr);
    const words = tokens * share * WORDS_PER_TOKEN;
    return { yr, days, words, frac: words / stockWords };
  });
  const W = 700, H = 280, L = 52, R = 14, T = 14, B = 40;
  const max = Math.max(1, ...rows.map((r) => r.frac), 0.001);
  const bw = (W - L - R) / rows.length;
  const y = (f) => T + (1 - f / max) * (H - T - B);
  rows.forEach((r, i) => {
    const bx = L + i * bw + bw * 0.2, h = H - B - y(r.frac);
    svg.append(svgEl("rect", { x: bx, y: y(r.frac), width: bw * 0.6, height: Math.max(h, 0), fill: r.days ? s.color : "#24323d" }));
    svg.append(svgEl("text", { x: bx + bw * 0.3, y: H - 22, "text-anchor": "middle" }, String(r.yr)));
    svg.append(svgEl("text", { x: bx + bw * 0.3, y: H - 8, "text-anchor": "middle" }, r.days ? (r.days < 365 ? r.days + " days covered" : "full year") : "no data"));
    if (r.days) svg.append(svgEl("text", { x: bx + bw * 0.3, y: y(r.frac) - 5, "text-anchor": "middle" }, fmtPct(r.frac)));
  });
  svg.append(svgEl("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: "#24323d" }));
  svg.append(svgEl("text", { x: L - 6, y: T + 4, "text-anchor": "end" }, fmtPct(max)));
  svg.append(svgEl("text", { x: L - 6, y: H - B, "text-anchor": "end" }, "0"));
  const last = rows.filter((r) => r.days).pop();
  $("yearNote").textContent = last
    ? `${s.name}: ${last.yr} output ≈ ${fmtNum(last.words)} words over the days announced figures cover, ${fmtPct(last.frac)} of the pre-ChatGPT human text stock. ${STOCK_NOTES} Years show only days between a source's first and last announcement; a source with one announcement is held flat for that calendar year.`
    : "This source has no announced figures in these years.";
  return last;
}

const $ = (id) => document.getElementById(id);
let linear = false;

function render() {
  const pileGB = Math.pow(10, +$("pile").value);
  const wpd = Math.pow(10, +$("wpd").value);
  const stockWords = Math.pow(10, +$("stock").value) * 1e12;
  const c = compute(pileGB, wpd, stockWords);

  $("pileOut").textContent = fmtBytes(c.pileBytes);
  $("pileBig").textContent = fmtNum(c.pileBytes / MOBY) + " Moby Dicks";
  $("pileNote").textContent = "≈ " + fmtNum(c.pileBytes / BYTES_PER_WORD) + " words, or " +
    fmtPct(c.pileBytes / c.stockBytes) + " of everything humans wrote before ChatGPT.";
  $("wpdOut").textContent = fmtNum(wpd) + " words/day";
  $("stockOut").textContent = fmtNum(stockWords) + " words (" + fmtBytes(c.stockBytes) + ")";
  $("mdSize").textContent = fmtBytes(MOBY);

  const hist = (f) => (f >= 1 ? fmtNum(f) + "×" : fmtPct(f));
  $("answers").innerHTML = [
    ["per day", c.perDayFrac, fmtBytes(c.dayBytes) + " · " + fmtNum(c.dayBytes / MOBY) + " Moby Dicks"],
    ["per month", c.perMonthFrac, fmtBytes(c.monthBytes) + " · " + fmtNum(c.monthBytes / MOBY) + " Moby Dicks"],
    ["per year", c.perYearFrac, fmtBytes(c.yearBytes) + " · " + fmtNum(c.yearBytes / MOBY) + " Moby Dicks"],
  ].map(([k, f, d]) => `<div class="ans"><div class="d">chatbot output ${k}</div><div class="n">${hist(f)}</div><div class="d">of all human text pre-ChatGPT<br>${d}</div></div>`).join("") +
    `<div class="ans"><div class="d">time to out-write all of human history</div><div class="n">${c.daysToMatch < 730 ? fmtNum(c.daysToMatch) + " days" : fmtNum(c.daysToMatch / 365.25) + " years"}</div><div class="d">at this rate</div></div>`;

  const items = [
    { name: "Moby Dick", bytes: MOBY, cls: "" },
    ...REFS.map((r) => ({ ...r, cls: "" })),
    { name: "your pile", bytes: c.pileBytes, cls: "you" },
    { name: "chatbot output, one year", bytes: c.yearBytes, cls: "ai" },
    { name: "all human text before ChatGPT", bytes: c.stockBytes, cls: "" },
  ].sort((a, b) => a.bytes - b.bytes);
  const max = Math.max(...items.map((i) => i.bytes));
  const lo = Math.log10(MOBY / 3), hi = Math.log10(max);
  $("bars").innerHTML = items.map((i) => {
    const w = linear ? (i.bytes / max) * 100 : ((Math.log10(i.bytes) - lo) / (hi - lo)) * 100;
    return `<div class="bar ${i.cls}"><div class="top"><span>${i.name}</span><span>${fmtNum(i.bytes / MOBY)} MD · ${fmtBytes(i.bytes)}</span></div><div class="track"><div class="fill" style="width:${Math.max(w, 0).toFixed(3)}%"></div></div></div>`;
  }).join("");
  $("mLog").className = linear ? "off" : "";
  $("mLin").className = linear ? "" : "off";

  const text = `my agent transcripts: ${fmtNum(c.pileBytes / MOBY)} Moby Dicks. chatbots write ${fmtPct(c.perYearFrac)} of everything humans wrote before ChatGPT, every year. https://mobydicks.bisks.net/`;
  drawYear(stockWords);
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

if (typeof document !== "undefined") {
  drawRate();
  $("src").innerHTML = SERIES.map((q) => `<option value="${q.id}">${q.name}</option>`).join("");
  $("src").value = "google";
  $("src").addEventListener("change", render);
  $("outShare").addEventListener("input", render);
  for (const id of ["pile", "wpd", "stock"]) $(id).addEventListener("input", render);
  $("mLog").addEventListener("click", () => { linear = false; render(); });
  $("mLin").addEventListener("click", () => { linear = true; render(); });
  render();
}
