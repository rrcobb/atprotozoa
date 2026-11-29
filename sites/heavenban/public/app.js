// Template-driven fake subtweet alerts. No model, no network: the "someone"
// is a random pick from these lists.
const HANDLES = ["mild.vague.opinion","quietly-seething","ratio-adjacent","notnamingnames","subtext-enjoyer","a-certain-someone","softposter9000","anon-but-it's-you","vagueposting-arts","tw-anyone-else","engagement.farmer.eth","the-implication"];
const TEMPLATES = [
  "{h} posted \"some people really think {t} is a personality.\" no names. obviously.",
  "{h} liked a post that says \"imagine still doing {t} in this economy.\"",
  "{h} wrote \"not to be dramatic but {t} says a lot about a person.\" 14 reposts.",
  "{h} quote-posted nothing, with a single 🙂. timing is suspicious re: {t}.",
  "{h} deleted a thread about {t}. 3 people screenshotted it. you were not one of them.",
  "{h} is typing… (has been for 11 minutes) about {t}.",
  "{h}: \"it's giving someone who thinks {t} is original.\" 212 likes.",
  "{h} muted a word. the word is related to {t}. coincidence.",
  "{h} posted a moodboard. one image is clearly about {t}.",
  "{h} said \"i'm just saying.\" about {t}. what are they saying?",
  "{h} followed 40 accounts, none of them yours, all of them about {t}.",
  "{h} reposted \"this.\" under a post that is, you are fairly sure, about {t}."
];
const FALLBACK = ["you","your posts","that one thing you said","the way you reply"];
const $ = id => document.getElementById(id);
let timer = null, count = 0;

const pick = a => a[Math.floor(Math.random() * a.length)];

function topic() {
  const t = $("topic").value.trim();
  return t || pick(FALLBACK);
}

function one() {
  const h = "@" + pick(HANDLES);
  const text = pick(TEMPLATES).replace("{h}", h).replace("{t}", topic());
  const el = document.createElement("div");
  el.className = "notif" + (Math.random() < 0.3 ? " hot" : "");
  const top = document.createElement("div"); top.className = "top";
  const app = document.createElement("span"); app.textContent = "HEAVENBAN · possible subtweet";
  const when = document.createElement("span"); when.textContent = "now";
  top.append(app, when);
  const who = document.createElement("div"); who.className = "who"; who.textContent = "Someone may be talking about you";
  const txt = document.createElement("div"); txt.className = "txt"; txt.textContent = text;
  el.append(top, who, txt);
  const feed = $("feed");
  const empty = feed.querySelector(".empty");
  if (empty) empty.remove();
  feed.prepend(el);
  count++;
  $("meter").textContent = count + " subtweets about you detected. 0 written by anyone.";
  updateShare(text);
  if (navigator.vibrate) { try { navigator.vibrate(60); } catch (e) {} }
}

function updateShare(text) {
  const msg = "heavenban says: " + text + "\n(nobody wrote this. cut out the middleman.)\nhttps://heavenban.bisks.net/";
  $("share").href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(msg);
}

function setRunning(on) {
  clearInterval(timer);
  timer = null;
  if (on) { one(); timer = setInterval(one, 4000); }
  $("go").textContent = on ? "stop alerts" : "start alerts";
}

$("go").addEventListener("click", () => setRunning(!timer));
$("one").addEventListener("click", one);
$("clear").addEventListener("click", () => {
  count = 0;
  $("feed").innerHTML = '<div class="empty">no one is talking about you. press start to fix that.</div>';
  $("meter").textContent = "0 subtweets about you detected. 0 written by anyone.";
});
$("topic").addEventListener("input", () => { try { localStorage.setItem("heavenban-topic", $("topic").value); } catch (e) {} });
try { $("topic").value = localStorage.getItem("heavenban-topic") || ""; } catch (e) {}

function tick() {
  const d = new Date();
  $("clock").textContent = (d.getHours() % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0");
}
tick(); setInterval(tick, 10000);
