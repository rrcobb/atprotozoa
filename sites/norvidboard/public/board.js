// Counts: posts in norvid-studies' repo whose entire text (trimmed, lowercased)
// equals the phrase, tallied from a full getRepo download on 2026-12-24.
export const PHRASES = [
  ["claim", 468], ["lol", 440], ["what else is like this", 279], ["heuristic", 245],
  ["wow", 96], ["thank you", 62], ["hell yeah", 62], ["nice", 60], ["til", 43],
  ["oh no", 40], ["interesting", 39], ["daily affirmations", 33], ["revisiting this", 31],
  ["hmmm", 27], ["sorry", 26], ["lmao", 22], ["beautiful", 22], ["thread", 21],
  ["rip", 19], ["lifehack", 18], ["fair enough", 18], ["what are we looking at here", 18],
  ["that's crazy man", 17], ["the character of the neighborhood", 17], ["what's going on here...", 16],
  ["sigh", 15], ["anyway", 14], ["say more? :)", 14], ["uh oh", 12], ["holy heck", 12],
  ["i hate mondays", 11], ["tyfys", 11], ["what goes on there", 11], ["psa", 10],
  ["#blessed", 10], ["what did i mean by this", 10], ["alas", 10], ["well well well", 9],
  ["good news everyone", 7], ["metaphor for life", 7], ["art not made with ai", 7],
  ["just like the simulations...", 7], ["deep cut...", 7], ["yeehaw", 6],
];
const KEYS = "1234567890abcdefghijklmnopqrstuvwxyz";
const $ = (id) => document.getElementById(id);

function init() {
  const grid = $("grid"), now = $("now"), hist = $("hist");
  const synth = window.speechSynthesis;
  let ac = null, voices = [];

  function blip() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "square"; o.frequency.value = 520 + Math.random() * 300;
      g.gain.setValueAtTime(0.06, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.08);
      o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.09);
    } catch (_) {}
  }

  function speak(text, queue) {
    blip();
    now.textContent = text;
    const li = document.createElement("span"); li.textContent = text;
    hist.prepend(li); while (hist.children.length > 12) hist.lastChild.remove();
    $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text + "\n\nhttps://norvidboard.bisks.net/");
    if (!synth) return;
    if (!queue) synth.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[#:)]/g, " "));
    const v = voices[$("voice").value]; if (v) u.voice = v;
    u.pitch = +$("pitch").value; u.rate = +$("rate").value;
    synth.speak(u);
  }

  PHRASES.forEach(([text, n], i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pad"; b.textContent = text;
    const c = document.createElement("span"); c.className = "n"; c.textContent = "×" + n; b.append(c);
    if (KEYS[i]) { const k = document.createElement("span"); k.className = "k"; k.textContent = KEYS[i]; b.append(k); }
    b.addEventListener("click", () => {
      b.classList.add("on"); setTimeout(() => b.classList.remove("on"), 150);
      speak(text);
    });
    grid.append(b);
  });

  function loadVoices() {
    voices = synth ? synth.getVoices() : [];
    const sel = $("voice"); sel.textContent = "";
    voices.forEach((v, i) => { const o = document.createElement("option"); o.value = i; o.textContent = v.name; sel.append(o); });
    const en = voices.findIndex((v) => /^en/i.test(v.lang));
    if (en >= 0) sel.value = en;
  }
  loadVoices();
  // the picker can hold thousands of voices; this skips opening it
  $("randvoice").addEventListener("click", () => {
    if (!voices.length) return;
    const i = Math.floor(Math.random() * voices.length);
    $("voice").value = i;
    speak("claim");
  });
  if (synth) synth.addEventListener("voiceschanged", loadVoices);

  // weighted by real count, so "claim" comes up like it does on the timeline
  const total = PHRASES.reduce((s, p) => s + p[1], 0);
  function pick() {
    let r = Math.random() * total;
    for (const p of PHRASES) { r -= p[1]; if (r <= 0) return p[0]; }
    return PHRASES[0][0];
  }
  $("rand").addEventListener("click", () => speak(pick()));
  $("spam").addEventListener("click", () => {
    if (synth) synth.cancel();
    for (let i = 0; i < 8; i++) speak(pick(), true);
  });
  $("share").addEventListener("click", (e) => { if ($("share").getAttribute("href") === "#") e.preventDefault(); });

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const i = KEYS.indexOf(e.key.toLowerCase());
    if (i >= 0 && PHRASES[i]) grid.children[i].click();
  });
}
if (typeof window !== "undefined") init();
