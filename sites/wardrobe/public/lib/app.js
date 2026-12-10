// app.js — wardrobe UI: closet, rules, plan, laundry, logic. State lives in the
// signed-in person's PDS (store.js); signed out it's an in-memory sample closet.
import { login, completeLoginIfCallback, getSession, clearSession } from "./oauth.js";
import { load, commit, op, tid, sample, DEFAULT_CONFIG } from "./store.js";
import {
  SLOTS, WEEKDAYS, SLOT_PREFIX, DEFAULT_WASH_AFTER, washAfterOf, itemStatus, dirtyItems, plan,
  program, toICS, outfitLabel, dayNum, dateStr, todayStr,
} from "./logic.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SLOT_ONE = { top: "top", bottom: "bottom", dress: "dress", shoes: "pair of shoes", outer: "piece of outerwear", accessory: "accessory" };
const SLOT_LABEL = { top: "tops", bottom: "bottoms", dress: "dresses", shoes: "shoes", outer: "outerwear", accessory: "accessories" };

let session = null;
let data = sample();
let tab = "today";
let editing = null; // item id being edited
let planned = null; // last plan result (cleared on any data change)
let ruleKind = "requires";

// --- status line -----------------------------------------------------------------

function setStatus(msg, cls = "") {
  const el = $("status");
  el.textContent = msg || "";
  el.className = "status " + cls;
  el.hidden = !msg;
}

async function save(ops, okMsg) {
  try {
    await commit(session, ops);
    if (okMsg) setStatus(okMsg, "ok");
  } catch (e) {
    setStatus(e.message || "save failed", "err");
    return false;
  }
  return true;
}

// --- derived ---------------------------------------------------------------------

const itemById = () => new Map(data.items.map((i) => [i.id, i]));
const statusOf = () => itemStatus(data.items, data.wears, data.washes);
const nameOf = (id) => itemById().get(id)?.name || "(removed item)";
const changed = () => { planned = null; render(); };

function runPlan() {
  const cfg = { ...data.config, start: data.config.start || todayStr() };
  planned = plan({ items: data.items, rules: data.rules, status: statusOf(), config: cfg });
  return planned;
}

// a rule's subject: one garment, or a whole category ("slot:top")
const subjectText = (a) => (String(a).startsWith(SLOT_PREFIX) ? `every <b>${esc(SLOT_ONE[a.slice(SLOT_PREFIX.length)] || a.slice(SLOT_PREFIX.length))}</b>` : `<b>${esc(nameOf(a))}</b>`);

function ruleText(r) {
  const n = nameOf;
  switch (r.kind) {
    case "requires": return `wearing <b>${esc(n(r.a))}</b> means wearing <b>${esc(n(r.b))}</b>`;
    case "avoid": return `never <b>${esc(n(r.a))}</b> with <b>${esc(n(r.b))}</b>`;
    case "avoidColor": return `never <b>${esc(r.colorA)}</b> with <b>${esc(r.colorB)}</b>`;
    case "requiresSlot": return `${subjectText(r.a)} always comes with <b>${esc(SLOT_LABEL[r.slot] || r.slot)}</b>`;
    case "avoidSlot": return `${subjectText(r.a)} never has <b>${esc(SLOT_LABEL[r.slot] || r.slot)}</b>`;
    case "rest": return `<b>${esc(n(r.a))}</b> rests ${r.n} day${r.n === 1 ? "" : "s"} between wears`;
    case "notOn": return `<b>${esc(n(r.a))}</b> not on ${(r.days || []).map((d) => WEEKDAYS[d]).join(", ")}`;
    case "style": return `<b>${esc(n(r.a))}</b> goes <b>${esc(r.style)}</b>${r.b ? ` when worn with <b>${esc(n(r.b))}</b>` : ""}`;
  }
  return esc(r.kind);
}

const fmtDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

// --- render ----------------------------------------------------------------------

function render() {
  document.querySelectorAll("nav [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  document.querySelectorAll("main > section").forEach((s) => { s.hidden = s.id !== "tab-" + tab; });
  $("who").textContent = session ? `@${session.handle}` : "sample closet";
  $("login").hidden = !!session;
  $("logout").hidden = !session;
  $("guestNote").hidden = !!session;
  ({ today: renderToday, closet: renderCloset, rules: renderRules, plan: renderPlan, laundry: renderLaundry, logic: renderLogic })[tab]();
}

function renderToday() {
  const el = $("todayBody");
  if (!data.items.length) { el.innerHTML = `<p class="muted">the closet is empty — add a few garments first.</p>`; return; }
  const cfg = { ...data.config, start: todayStr(), mode: "indefinite", horizon: 7 };
  const r = plan({ items: data.items, rules: data.rules, status: statusOf(), config: cfg });
  const d = r.days[0], by = itemById();
  const worn = data.wears.filter((w) => w.date === todayStr());
  let h = `<div class="today-date">${esc(fmtDate(todayStr()))}</div>`;
  if (worn.length) {
    h += `<div class="outfit worn"><div class="label">worn today</div><ul>${worn.map((w) => `<li>${esc(nameOf(w.item))}${w.style ? ` <i>(${esc(w.style)})</i>` : ""}</li>`).join("")}</ul></div>`;
  } else if (d.items.length) {
    h += `<div class="outfit"><div class="label">suggested</div><ul>${d.items.map((id) => `<li>${esc(by.get(id).name)}${d.styles[id] ? ` <i>(${esc(d.styles[id])})</i>` : ""}</li>`).join("")}</ul>
      <button class="primary" data-act="wore-today">wore it</button> <button data-act="go-plan">see the whole plan</button></div>`;
  } else {
    h += `<div class="outfit"><div class="label">nothing fits today</div><p class="muted">${esc(d.problem || "no valid outfit")}. a wash, or a looser rule, would help.</p></div>`;
  }
  const dirty = dirtyItems(data.items, statusOf());
  h += `<p class="muted small">${dirty.length} garment${dirty.length === 1 ? "" : "s"} waiting on laundry · ${data.wears.length} wear${data.wears.length === 1 ? "" : "s"} logged</p>`;
  el.innerHTML = h;
}

function renderCloset() {
  const st = statusOf();
  const f = $("itemForm");
  const it = editing ? data.items.find((i) => i.id === editing) : null;
  $("itemFormTitle").textContent = it ? `edit ${it.name}` : "add a garment";
  if (it) { f.elements.gname.value = it.name; f.elements.gslot.value = it.slot; f.elements.color.value = it.color || ""; f.elements.gstyle.value = it.style || ""; f.elements.washAfter.value = Number.isInteger(it.washAfter) ? it.washAfter : ""; }
  $("itemCancel").hidden = !it;
  $("itemSubmit").textContent = it ? "save" : "add";
  $("slotPh").textContent = `wears before wash (blank = ${DEFAULT_WASH_AFTER[f.elements.gslot.value] ?? 1}, 0 = never)`;
  let h = "";
  for (const slot of SLOTS) {
    const rows = data.items.filter((i) => i.slot === slot);
    if (!rows.length) continue;
    h += `<h3>${SLOT_LABEL[slot]}</h3><ul class="items">`;
    for (const i of rows) {
      const s = st[i.id], cap = washAfterOf(i);
      h += `<li class="${i.active === false ? "retired" : ""}"><div class="main"><b>${esc(i.name)}</b>
        <span class="meta">${[i.color, i.style].filter(Boolean).map(esc).join(" · ")}</span>
        <span class="meta">${s.total} wear${s.total === 1 ? "" : "s"}${cap ? ` · ${s.since}/${cap} since wash` : ""}${s.last != null ? ` · last ${esc(dateStr(s.last))}` : ""}</span></div>
        <div class="btns"><button data-act="edit-item" data-id="${i.id}">edit</button>
        <button data-act="toggle-item" data-id="${i.id}">${i.active === false ? "bring back" : "retire"}</button>
        <button data-act="del-item" data-id="${i.id}" class="danger">delete</button></div></li>`;
    }
    h += "</ul>";
  }
  $("itemList").innerHTML = h || `<p class="muted">nothing here yet.</p>`;
  const colors = [...new Set(data.items.map((i) => i.color).filter(Boolean))];
  $("colorList").innerHTML = colors.map((c) => `<option value="${esc(c)}">`).join("");
}

function itemOptions(sel) {
  return data.items.slice().sort((a, b) => a.name.localeCompare(b.name))
    .map((i) => `<option value="${i.id}"${i.id === sel ? " selected" : ""}>${esc(i.name)}</option>`).join("");
}

function renderRules() {
  const box = $("ruleFields");
  const sig = ruleKind + ":" + data.items.map((i) => i.id + i.name).join(",");
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    const A = `<label>garment <select name="a">${itemOptions()}</select></label>`;
    const slotOpts = (sel) => SLOTS.map((k) => `<option value="${k}"${k === sel ? " selected" : ""}>${SLOT_LABEL[k]}</option>`).join("");
    const subject = `<label>garment or category <select name="a"><optgroup label="a category">${SLOTS.map((k) => `<option value="${SLOT_PREFIX}${k}">all ${SLOT_LABEL[k]}</option>`).join("")}</optgroup><optgroup label="one garment">${itemOptions()}</optgroup></select></label>`;
    const days = `<div class="days">${WEEKDAYS.map((w, i) => `<label><input type="checkbox" name="day" value="${i}"> ${w}</label>`).join("")}</div>`;
    box.innerHTML = {
      requires: `${A}<label>always comes with <select name="b">${itemOptions()}</select></label>`,
      avoid: `${A}<label>never with <select name="b">${itemOptions()}</select></label>`,
      avoidColor: `<label>color <input name="colorA" list="colorList" required></label><label>never with <input name="colorB" list="colorList" required></label>`,
      requiresSlot: `${subject}<label>always comes with <select name="slot">${slotOpts("outer")}</select></label>`,
      avoidSlot: `${subject}<label>never has <select name="slot">${slotOpts("shoes")}</select></label>`,
      rest: `${A}<label>days of rest between wears <input name="n" type="number" min="1" value="2" required></label>`,
      notOn: `${A}<label>not on</label>${days}`,
      style: `${A}<label>styled <input name="style" placeholder="french tuck, untucked, sleeves rolled…" required></label><label>only when worn with (optional) <select name="b"><option value="">anything</option>${itemOptions()}</select></label>`,
    }[ruleKind];
  }
  $("ruleList").innerHTML = data.rules.length
    ? data.rules.map((r) => `<li><span>${ruleText(r)}</span><button data-act="del-rule" data-id="${r.id}" class="danger">delete</button></li>`).join("")
    : `<li class="muted">no rules yet — everything goes with everything.</li>`;
  document.querySelectorAll("[data-kind-btn]").forEach((b) => b.classList.toggle("on", b.dataset.kindBtn === ruleKind));
}

function renderPlan() {
  const c = data.config, f = $("planForm");
  f.elements.mode.value = c.mode;
  f.elements.start.value = c.start || todayStr();
  f.elements.horizon.value = c.horizon;
  f.elements.rotationDays.value = c.rotationDays;
  f.elements.repeats.value = c.repeats;
  $("rowHorizon").hidden = c.mode !== "indefinite";
  $("rowRotation").hidden = c.mode !== "rotation";
  $("slotChecks").innerHTML = ["top", "bottom", "shoes", "outer", "accessory"].map((s) =>
    `<label><input type="checkbox" name="slot" value="${s}"${c.slots.includes(s) ? " checked" : ""}> ${s}</label>`).join("");
  $("laundryChecks").innerHTML = WEEKDAYS.map((w, i) =>
    `<label><input type="checkbox" name="laundry" value="${i}"${c.laundryDays.includes(i) ? " checked" : ""}> ${w}</label>`).join("");
  $("laundryRow").hidden = c.mode !== "indefinite";
  $("exportBtn").disabled = !planned;
  const out = $("planOut");
  if (!planned) { out.innerHTML = `<p class="muted">hit “plan it” to solve the schedule.</p>`; return; }
  const by = itemById();
  let h = planned.complete ? "" : `<p class="warn">no complete schedule satisfies every rule — days below that say why are left open. a bigger closet or a looser rule fixes it.</p>`;
  if (planned.cycle) h += `<p class="muted small">a ${planned.cycle}-day rotation, then laundry, then the same ${planned.cycle} days again.</p>`;
  h += `<ol class="days">`;
  for (const d of planned.days) {
    h += `<li><span class="date">${planned.cycle ? `day ${d.day + 1}` : esc(fmtDate(d.date))}</span><span class="fit">${
      d.items.length ? esc(outfitLabel(d, by)) : `<span class="warn">${esc(d.problem || "no outfit")}</span>`}${d.laundry ? ` <span class="wash">🧺 laundry</span>` : ""}</span></li>`;
  }
  out.innerHTML = h + "</ol>";
}

function renderLaundry() {
  const dirty = dirtyItems(data.items, statusOf());
  const st = statusOf();
  $("laundryList").innerHTML = dirty.length
    ? dirty.map((i) => `<li><label><input type="checkbox" name="wash" value="${i.id}" checked> ${esc(i.name)}</label><span class="meta">${st[i.id].since} wear${st[i.id].since === 1 ? "" : "s"} since wash</span></li>`).join("")
    : `<li class="muted">everything's clean.</li>`;
  $("washBtn").disabled = !dirty.length;
}

function renderLogic() {
  $("logicOut").textContent = program(data.items, data.rules, data.config);
}

// --- actions ---------------------------------------------------------------------

async function logOutfit(day) {
  const have = new Set(data.wears.map((w) => w.item + "@" + w.date));
  const ops = [];
  for (const id of day.items) {
    if (have.has(id + "@" + day.date)) continue;
    const w = { id: tid(), item: id, date: day.date, ...(day.styles[id] ? { style: day.styles[id] } : {}) };
    data.wears.push(w);
    ops.push(op.create("wear", w.id, strip(w)));
  }
  const ok = await save(ops, ops.length ? "logged — enjoy the outfit" : "");
  return ok;
}
const strip = ({ id, ...rest }) => rest;

async function washItems(ids) {
  const date = todayStr(), ops = [];
  for (const item of ids) {
    const w = { id: tid(), item, date };
    data.washes.push(w);
    ops.push(op.create("wash", w.id, strip(w)));
  }
  if (await save(ops, `washed ${ids.length} garment${ids.length === 1 ? "" : "s"}`)) changed();
}

async function onClick(e) {
  const t = e.target.closest("[data-act],[data-tab],[data-kind-btn]");
  if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; setStatus(""); return render(); }
  if (t.dataset.kindBtn) { ruleKind = t.dataset.kindBtn; return render(); }
  const id = t.dataset.id;
  switch (t.dataset.act) {
    case "go-plan": tab = "plan"; return render();
    case "wore-today": {
      const r = plan({ items: data.items, rules: data.rules, status: statusOf(), config: { ...data.config, start: todayStr(), mode: "indefinite", horizon: 7 } });
      await logOutfit(r.days[0]);
      return changed();
    }
    case "edit-item": editing = id; return render();
    case "cancel-edit": editing = null; $("itemForm").reset(); return render();
    case "toggle-item": {
      const it = data.items.find((i) => i.id === id);
      it.active = it.active === false;
      await save([op.update("item", id, strip(it))]);
      return changed();
    }
    case "del-item": {
      const it = data.items.find((i) => i.id === id);
      if (!confirm(`delete ${it.name}, its rules and its wear history?`)) return;
      const rules = data.rules.filter((r) => r.a === id || r.b === id);
      const wears = data.wears.filter((w) => w.item === id), washes = data.washes.filter((w) => w.item === id);
      data.items = data.items.filter((i) => i.id !== id);
      data.rules = data.rules.filter((r) => !rules.includes(r));
      data.wears = data.wears.filter((w) => !wears.includes(w));
      data.washes = data.washes.filter((w) => !washes.includes(w));
      await save([op.remove("item", id), ...rules.map((r) => op.remove("rule", r.id)),
        ...wears.map((w) => op.remove("wear", w.id)), ...washes.map((w) => op.remove("wash", w.id))], "deleted");
      return changed();
    }
    case "del-rule": {
      data.rules = data.rules.filter((r) => r.id !== id);
      await save([op.remove("rule", id)]);
      return changed();
    }
  }
}

async function onItemSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const name = f.elements.gname.value.trim();
  if (!name) return setStatus("give it a name", "err");
  const prev = editing ? data.items.find((i) => i.id === editing) : null;
  const rec = {
    name, slot: f.elements.gslot.value, color: f.elements.color.value.trim().toLowerCase(), style: f.elements.gstyle.value.trim(),
    active: prev ? prev.active !== false : true, createdAt: prev?.createdAt || new Date().toISOString(),
  };
  if (f.elements.washAfter.value !== "") rec.washAfter = Math.max(0, parseInt(f.elements.washAfter.value, 10) || 0);
  if (prev) { Object.assign(prev, rec); if (f.elements.washAfter.value === "") delete prev.washAfter; }
  else data.items.push({ id: tid(), ...rec });
  const id = prev ? prev.id : data.items[data.items.length - 1].id;
  const saved = prev ? { ...prev } : { ...rec };
  delete saved.id;
  await save([prev ? op.update("item", id, saved) : op.create("item", id, saved)], prev ? "saved" : "added");
  editing = null;
  f.reset();
  changed();
}

async function onRuleSubmit(e) {
  e.preventDefault();
  const f = e.target, v = (n) => f.elements[n]?.value;
  const r = { kind: ruleKind, createdAt: new Date().toISOString() };
  if (ruleKind === "requiresSlot" || ruleKind === "avoidSlot") {
    r.a = v("a"); r.slot = v("slot");
    if (r.a === SLOT_PREFIX + r.slot) return setStatus("pick a different category than the one it's about", "err");
    if (!r.a.startsWith(SLOT_PREFIX) && itemById().get(r.a)?.slot === r.slot) return setStatus("that garment is already in that category", "err");
  }
  if (["requires", "avoid", "rest", "notOn", "style"].includes(ruleKind)) {
    if (!data.items.length) return setStatus("add a garment first", "err");
    r.a = v("a");
  }
  if (ruleKind === "requires" || ruleKind === "avoid") { r.b = v("b"); if (r.a === r.b) return setStatus("pick two different garments", "err"); }
  if (ruleKind === "avoidColor") { r.colorA = v("colorA").trim().toLowerCase(); r.colorB = v("colorB").trim().toLowerCase(); }
  if (ruleKind === "rest") r.n = Math.max(1, parseInt(v("n"), 10) || 1);
  if (ruleKind === "notOn") {
    r.days = [...f.querySelectorAll("input[name=day]:checked")].map((x) => +x.value);
    if (!r.days.length) return setStatus("tick at least one weekday", "err");
  }
  if (ruleKind === "style") { r.style = v("style").trim(); if (v("b")) r.b = v("b"); }
  const rule = { id: tid(), ...r };
  data.rules.push(rule);
  await save([op.create("rule", rule.id, r)], "rule added");
  f.reset();
  box_reset();
  changed();
}
const box_reset = () => { $("ruleFields").dataset.sig = ""; };

function readPlanForm() {
  const f = $("planForm"), c = data.config;
  c.mode = f.elements.mode.value;
  c.start = f.elements.start.value || todayStr();
  c.horizon = Math.max(1, parseInt(f.elements.horizon.value, 10) || 28);
  c.rotationDays = Math.max(1, parseInt(f.elements.rotationDays.value, 10) || 7);
  c.repeats = Math.max(1, parseInt(f.elements.repeats.value, 10) || 12);
  c.slots = [...f.querySelectorAll("input[name=slot]:checked")].map((x) => x.value);
  if (!c.slots.length) c.slots = ["top", "bottom"];
  c.laundryDays = [...f.querySelectorAll("input[name=laundry]:checked")].map((x) => +x.value);
}

async function onPlanSubmit(e) {
  e.preventDefault();
  readPlanForm();
  if (!data.items.length) return setStatus("add a few garments first", "err");
  const { start: _start, ...persist } = data.config; // the start date is a per-run choice
  const write = data.hasConfig ? op.update : op.create;
  if (await save([write("config", "self", persist)], "")) data.hasConfig = true;
  runPlan();
  renderPlan();
}

function download() {
  if (!planned) return;
  const ics = toICS(planned, data.items, { repeats: data.config.repeats });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = "wardrobe.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setStatus("downloaded wardrobe.ics — import it into your calendar app", "ok");
}

// --- sign in ----------------------------------------------------------------------

const handleValue = () => $("handle").value.trim().replace(/^@/, "").trim();

async function signIn() {
  const h = handleValue();
  if (!h) return setStatus("type your handle first", "err");
  setStatus("sending you to your PDS…");
  try { await login(h); } catch (e) { setStatus(e.message || "sign-in failed", "err"); }
}

async function signOut() {
  await clearSession();
  session = null;
  data = sample();
  planned = null;
  setStatus("");
  render();
}

async function boot() {
  document.addEventListener("click", onClick);
  $("itemForm").addEventListener("submit", onItemSubmit);
  $("itemForm").elements.gslot.addEventListener("change", () => ($("slotPh").textContent = `wears before wash (blank = ${DEFAULT_WASH_AFTER[$("itemForm").elements.gslot.value] ?? 1}, 0 = never)`));
  $("ruleForm").addEventListener("submit", onRuleSubmit);
  $("planForm").addEventListener("submit", onPlanSubmit);
  $("planForm").elements.mode.forEach?.((r) => r.addEventListener("change", () => { readPlanForm(); renderPlan(); }));
  $("exportBtn").addEventListener("click", download);
  $("washBtn").addEventListener("click", () => {
    const ids = [...document.querySelectorAll("#laundryList input[name=wash]:checked")].map((x) => x.value);
    if (!ids.length) return setStatus("tick something to wash", "err");
    washItems(ids);
  });
  $("loginBtn").addEventListener("click", signIn);
  $("handle").addEventListener("keydown", (e) => { if (e.key === "Enter") signIn(); });
  $("logout").addEventListener("click", signOut);
  if (window.attachHandleTypeahead) window.attachHandleTypeahead($("handle"));
  render();
  try {
    session = (await completeLoginIfCallback()) || (await getSession());
    if (session) {
      setStatus("reading your closet…");
      data = await load(session);
      setStatus("");
      render();
    }
  } catch (e) {
    setStatus(e.message || "could not load your closet", "err");
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

boot();
