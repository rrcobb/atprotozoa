import { LISTS } from "./lists.js";

const tabs = document.getElementById("tabs");
const out = document.getElementById("list");
const share = document.getElementById("share");

function show(id) {
  const l = LISTS.find((x) => x.id === id) || LISTS[0];
  for (const b of tabs.children) b.setAttribute("aria-pressed", String(b.dataset.id === l.id));
  out.textContent = "";
  const h = document.createElement("h2");
  h.textContent = l.name;
  const m = document.createElement("p");
  m.className = "mood";
  m.textContent = l.mood;
  const ol = document.createElement("ol");
  for (const [title, author, why] of l.books) {
    const li = document.createElement("li");
    const b = document.createElement("b");
    b.textContent = title;
    li.append(b, ` — ${author}`);
    const s = document.createElement("span");
    s.textContent = why;
    li.append(s);
    ol.append(li);
  }
  out.append(h, m, ol);
  history.replaceState(null, "", "#" + l.id);
  const text = `friendgroup library, "${l.name}": ${l.books.map((x) => x[0]).join(", ")}\nhttps://friendgroup-library.bisks.net/#${l.id}`;
  share.href = "https://bsky.app/intent/compose?text=" + encodeURIComponent(text);
}

for (const l of LISTS) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.id = l.id;
  b.textContent = l.name;
  b.addEventListener("click", () => show(l.id));
  tabs.append(b);
}
document.getElementById("surprise").addEventListener("click", () => {
  show(LISTS[Math.floor(Math.random() * LISTS.length)].id);
});
show(location.hash.slice(1));
