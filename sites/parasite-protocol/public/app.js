import { LEVELS } from "./levels.js";

const $ = (id) => document.getElementById(id);
const MAX = 100, COST = 20;
let li, si, hp, wrongs, answered;

const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function begin() {
  li = 0; si = 0; hp = MAX; wrongs = 0;
  $("intro").hidden = true; $("end").hidden = true; $("game").hidden = false;
  render();
}

function render() {
  const L = LEVELS[li], S = L.steps[si];
  answered = false;
  $("stage").textContent = `level ${li + 1}/${LEVELS.length} · step ${si + 1}/3 · ${L.scale}`;
  $("who").textContent = `You are ${L.name}`;
  $("hp").style.width = hp + "%";
  $("q").textContent = S.q;
  $("why").textContent = "";
  $("next").hidden = true;
  const box = $("opts"); box.textContent = "";
  for (const [text, ok] of shuffle(S.o)) {
    const b = document.createElement("button");
    b.textContent = text; b.dataset.ok = ok;
    b.addEventListener("click", () => pick(b));
    box.appendChild(b);
  }
}

function pick(b) {
  if (answered) return;
  const ok = b.dataset.ok === "1";
  if (!ok) { hp -= COST; wrongs++; b.classList.add("wrong"); } else { answered = true; }
  b.classList.add(ok ? "right" : "wrong");
  b.disabled = true;
  $("hp").style.width = Math.max(hp, 0) + "%";
  const S = LEVELS[li].steps[si];
  if (hp <= 0) { answered = true; return lose(); }
  if (ok) {
    for (const x of $("opts").children) x.disabled = true;
    $("why").textContent = S.why;
    $("next").textContent = (li === LEVELS.length - 1 && si === 2) ? "finish" : "next";
    $("next").hidden = false;
  } else {
    $("why").textContent = "Wrong, -" + COST + " energy. Try another.";
  }
}

function advance() {
  if (++si > 2) { si = 0; li++; hp = Math.min(MAX, hp + 20); }
  if (li >= LEVELS.length) return win();
  render();
}

function finish(title, text, shareText) {
  $("game").hidden = true; $("end").hidden = false;
  $("endtitle").textContent = title; $("endtext").textContent = text;
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(shareText + "\nhttps://parasite-protocol.bisks.net/");
}

function lose() {
  finish("You were excreted.", `Out of energy on level ${li + 1} (${LEVELS[li].name}). The host carries on, regrettably for everyone.`,
    `I got excreted on level ${li + 1} of parasite protocol (${LEVELS[li].name}).`);
}

function win() {
  finish("Host compromised.", `All six organisms done with ${wrongs} wrong answer${wrongs === 1 ? "" : "s"}. You may sit your boards.`,
    `Finished parasite protocol, tapeworm to prion, with ${wrongs} wrong answers.`);
}

$("start").addEventListener("click", begin);
$("again").addEventListener("click", (e) => { e.preventDefault(); begin(); });
$("next").addEventListener("click", advance);
