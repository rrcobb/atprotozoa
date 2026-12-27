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
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

if (typeof document !== "undefined") {
  for (const id of ["pile", "wpd", "stock"]) $(id).addEventListener("input", render);
  $("mLog").addEventListener("click", () => { linear = false; render(); });
  $("mLin").addEventListener("click", () => { linear = true; render(); });
  render();
}
